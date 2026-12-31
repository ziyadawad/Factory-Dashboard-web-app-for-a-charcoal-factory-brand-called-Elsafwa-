"use client";

// تطبيق "فواتير مصنع الصفوة" (المناديب + 🏭 المصنع): "فاتورة جديدة" / "فواتيري النهارده" / "الإعدادات". الأصناف والعملاء بيتحفظوا على الموبايل
// (عشان يقدر يعمل فاتورة من غير نت)، والفاتورة اللي ERPNext ما ردش عليها بتستنى في الطابور وتتطبع "مؤقتة"
// The rep app: new invoice / today's invoices / settings. Items and customers are kept on the phone (so an invoice can
// be made offline); an invoice ERPNext didn't answer waits in the queue and prints as "مؤقتة"
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refreshAll } from "@/lib/refresh-bus";
import { useCairoDay } from "@/lib/useCairoDay";
import { liveLocks } from "@/lib/wallet-lock";
import { ArrowRight, HandCoins, LogOut, RefreshCw, Settings, X } from "lucide-react";
import BackToDashboard from "./BackToDashboard";
import ProfileSheet from "../profile/ProfileSheet";
import RepShell from "./RepShell";
import { useWide } from "./useWide";
import { RepCustomer, RepOptions, RepProduct, RepReceipt, RepSaleKind } from "@/lib/rep-types";
import MyCustomers from "./MyCustomers";
import { dropQueued, flushQueue, newUuid, purgeTestInvoices, putQueued, QueuedInvoice, queued } from "@/lib/rep-queue";
import MyInvoices, { LIST_KEY } from "./MyInvoices";
import FactoryHome from "./FactoryHome";
import FullscreenButton from "./FullscreenButton";
import FactoryReceipt from "./FactoryReceipt";
import FactorySettings from "./FactorySettings";
import { loadPrintSettings } from "@/lib/factory-print";
import { printThermal, useFactoryPrinter } from "@/lib/factory-thermal";
import { bagKey, bagsPer, isWeight, plainKey, round6, SOURCE_TEXT, unitKey, unitOfKey, type SaleSource } from "@/lib/retail";
import { codeOfKey } from "@/lib/rep-item-key";
import InvoiceForm, { Draft, emptyDraft, formOptions, isMoney, methodText, numbersOf, reasonOf, totalsOf, typedRate } from "./InvoiceForm";
import { PrinterSettings, ReceiptSheet } from "./Printing";
import { connectPrinterEarly, needsBluefy, printErrorText, printReceiptAsking, warmUpPrinting } from "@/lib/rep-print";
import MyProfile from "./MyProfile";
import CustomerCard, { CardContext, type CardMode, type OpenCard } from "./CustomerCard";
import CustomerTile, { type TileId } from "./CustomerTile";
import MyTransfers, { openCount } from "./MyTransfers";
import MyLoads from "./MyLoads";
import Collect from "./Collect";
import type { RepTransfer } from "@/lib/rep-transfers";
import RepAvatar from "../RepAvatar";
import RepMessages, { useRepMessages } from "./RepMessages";
import type { MessageLink } from "@/lib/control-types";
import { fetchProfile, forgetProfiles, money, repFetch, RepFetchError, withRecentEdits } from "./api";
import { TreasuryCard, useRepTreasury } from "./MyTreasury";
import { cairoDate, invoicePriceDate, setExtraVersions } from "@/lib/price-book";
import { appKey } from "@/lib/rep-item-key";
import { inPreview } from "@/lib/view-as-client";

const OPTIONS_KEY = "elsafwa:rep:options";
type Tab = "new" | "today" | "transfers" | "settings" | "profile" | "loads" | "collect" | "home" | "customers"; // home / customers = 🏭 المصنع بس - the factory only
type InstallEvent = Event & { prompt: () => Promise<void> };

const nowCairo = () => {
  const d = new Date();
  return {
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d),
    time: new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d),
  };
};

// ✏️ فاتورة مستنية (لسه متبعتتش) ترجع للفورم زي ما اتعملت - an unsent invoice back into the form as it was made
function draftFromQueued(q: QueuedInvoice, options: RepOptions): Draft {
  const r = q.request;
  const customer =
    options.customers.find((c) => c.id === r.customer) ?? ({ id: r.customer, name: q.receipt.customerName, phone: null, address: q.receipt.customerAddress } as RepCustomer);
  // مفتاح قديم (فاتورة اتعملت قبل تغيير الأكواد) ← المفتاح الحالي - an old key (made before the code change) → the current one
  const cart = Object.fromEntries(r.items.map((it) => [unitKey(appKey(it.code), it.unit), it.qty]));
  // 🏭 المصنع من غير تحويل آجل: فاتورة قديمة بيه = آجل - the factory has no later transfers: an old one becomes credit
  const parts = (r.payments ?? []).filter((p) => p.amount > 0 && !(options.rep.factory && p.method === "transfer"));
  const base = {
    ...emptyDraft(), customer, cart,
    // 🏭 نوع الفاتورة ومخزن الشكاير والأسعار اللي اتكتبت - the factory: kind, sack warehouse and typed prices
    ...(r.source ? { source: r.source } : {}),
    // ⚖️ سطور الوزن بعدد شكايرها - the weight lines with their sacks
    weights: Object.fromEntries(r.items.flatMap((it) => (isWeight(it.unit) ? [[appKey(it.code), { unit: it.unit, sacks: it.sacks ? String(it.sacks) : "", amount: String(it.qty) }]] : []))),
    ...(r.kind ? { kind: r.kind, warehouse: r.warehouse ?? null, rates: Object.fromEntries(r.items.filter((it) => it.rate).map((it) => [unitKey(appKey(it.code), it.unit), String(it.rate)])) } : {}),
  };
  const discount = {
    discountMode: r.discountMode ?? "amount",
    discount: r.discountValue ? String(r.discountValue) : r.discount ? String(r.discount) : "",
    discountReason: "",
    discountNote: r.discountReason ?? "",
  } as const;
  if (parts.length === 0) return { ...base, ...discount, pay: "credit" };
  const total = q.receipt.total;
  if (parts.length === 1 && Math.abs(parts[0].amount - total) < 0.01)
    return { ...base, ...discount, pay: parts[0].method, partMethod: parts[0].method, target: parts[0].target ?? null, payRef: parts[0].ref ?? "" };
  return {
    ...base,
    ...discount,
    pay: "part",
    parts: parts.map((p) => ({ method: p.method, target: p.target ?? null, amount: String(p.amount), ref: p.ref ?? "" })),
  };
}

// factoryUser = 🏭 داخل بالمصنع (من السيرفر)، fromDashboard = اتفتح من «أبلكيشن البيع» - signed in as the factory (from the server); opened from the dashboard's sell tile with no PIN
export default function RepApp({ factoryUser = false, fromDashboard = false, opener = null }: { factoryUser?: boolean; fromDashboard?: boolean; opener?: string | null }) {
  const [sheet, setSheet] = useState(false); // 👤 بروفايلي (الصورة والاسم والرقم) - my profile (photo, name, phone)
  const wide = useWide(factoryUser);
  const [tab, setTab] = useState<Tab>("new");
  // 💬 رسايل الإدارة + صورته المرفوعة - the management's messages + his uploaded photo
  const messages = useRepMessages(true);
  const repPhoto = messages.data?.photo ? `/api/rep/photo?r=2&v=${messages.data.photo}` : null;
  const [loaded, setOptions] = useState<RepOptions | null>(null);
  const today = useCairoDay();
  const options = useMemo(() => liveLocks(loaded, today), [loaded, today]); // 🔒 محفظة ليها يوم بداية بتفتح لوحدها - a wallet with a start day opens by itself
  // 🏭 المصنع بيفتح على شاشته الرئيسية (مرة واحدة أول ما نعرف مين) - the factory opens on its own home (once, as soon as we know who it is)
  const isFactoryApp = !!options?.rep.factory;
  useFactoryPrinter(isFactoryApp); // 🏭🖨️ الطابعة المحفوظة بترجع لوحدها - the saved printer reconnects by itself
  // 🏪🏭 الصندوق المفتوح (null = الرئيسية): المخزن ثابت جواه. pick = عميل جاي من صفحته مستني يختار المخزن
  // The open box (null = home); its warehouse is fixed inside. pick = a customer from his page, waiting for the warehouse to be chosen
  const [box, setBox] = useState<SaleSource | null>(null);
  const [pick, setPick] = useState<{ customer: RepCustomer; kind: RepSaleKind } | null>(null);
  const landed = useRef(false);
  useEffect(() => {
    if (!options || landed.current) return;
    landed.current = true;
    if (options.rep.factory) setTab((t) => (t === "new" ? "home" : t));
  }, [options]);
  const factoryOptions = useMemo(() => (options?.rep.factory ? { ...options, customers: options.customers.filter((c) => c.own) } : null), [options]);
  setExtraVersions(options?.priceVersions); // 💲 أسعار صفحة الإدارة قبل أي حساب على الشاشة - the control page's prices, before any math on screen
  const [optionsError, setOptionsError] = useState<string | null>(null);
  // تحديث الخلفية: كام مرة فشل ورا بعض، والموبايل متصل ولا لأ، والوقت (عشان "آخر تحديث من X دقيقة")
  // Background refresh: failures in a row, whether the phone is online, and the clock (for "last updated X min ago")
  const [failures, setFailures] = useState(0);
  const [online, setOnline] = useState(true);
  const [clock, setClock] = useState(() => Date.now());
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [balance, setBalance] = useState<number | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // فاتورة شبهها: نفس الـ uuid لو قال "أيوه" - a similar invoice: the same uuid if he says yes
  const [duplicate, setDuplicate] = useState<{ message: string; uuid: string } | null>(null);
  // details = 📄 على الشاشة بس (عمرها ما بتطبع) - on screen only (never prints)
  const [receipt, setReceipt] = useState<{ r: RepReceipt; auto: boolean; details?: boolean; invoice?: string | null } | null>(null);
  const openDetails = useCallback((r: RepReceipt, invoice: string | null) => setReceipt({ r, auto: false, details: true, invoice }), []);
  // الفاتورة اللي لسه متسجلة: الفورم مقفول عليها لحد ما يطبع أو يختار من غير ورق. options = نسخة وقت الحفظ (المخزن بعدها اتغير)
  // The invoice just saved: the form stays locked on it until he prints or goes paperless. options = the copy at saving
  const [saved, setSaved] = useState<{ uuid: string; receipt: RepReceipt; options: RepOptions; priceDate: string } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueuedInvoice[]>([]);
  // ✏️ بيعدل فاتورة مستنية (نفس الـ uuid = مفيش نسختين) - editing a waiting invoice (the same uuid = never two copies)
  const [editing, setEditing] = useState<QueuedInvoice | null>(null);
  const [deleting, setDeleting] = useState<QueuedInvoice | null>(null);
  // 💰 أسعار أنهي يوم: النهارده (القاهرة) من ساعة الموبايل، ولو السيرفر قال يوم تاني (ساعة الموبايل غلط) بنمشي وراه. فاتورة مستنية
  // بتتعدل = بأسعار يومها طول المهلة، زي السيرفر - which day's prices: today (Cairo) by the phone's clock; when the server says another
  // day (a wrong phone clock) it wins. A waiting invoice being edited keeps its own day's prices within the limit, like the server
  const [dateFix, setDateFix] = useState<{ phone: string; server: string } | null>(null);
  const priceDateAt = (now: number) => {
    const phone = cairoDate(now);
    const today = dateFix?.phone === phone ? dateFix.server : phone;
    return editing ? invoicePriceDate(editing.createdAt, today, now) : today;
  };
  const [listVersion, setListVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  // 🔄 بيحدّث تبويب التحميل كمان (حمولة العربية) - 🔄 also refreshes the load tab (the van load)
  const [loadsVersion, setLoadsVersion] = useState(0);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  // شريط "ضيف التطبيق" اتقفل؟ (بيتفتكر على الموبايل) - the install banner dismissed? (remembered on the phone)
  const [installHidden, setInstallHidden] = useState(true);
  // ملف 4Barcode يجهز بسرعة بعد الحفظ (jsPDF + الخط + اللوجو متحملين من الأول) - the 4Barcode file is ready fast after saving
  useEffect(() => warmUpPrinting(), []);
  useEffect(() => {
    try {
      setInstallHidden(window.localStorage.getItem("elsafwa:rep:install-hidden") === "1");
    } catch {
      setInstallHidden(false);
    }
  }, []);
  const hideInstall = () => {
    setInstallHidden(true);
    try {
      window.localStorage.setItem("elsafwa:rep:install-hidden", "1");
    } catch {}
  };
  // action = زرار في التوست (زي «↶ تراجع») - a button in the toast (e.g. undo)
  // 👥 عملائي = صفحة جوه 👤 بروفايلي: null = مقفولة، "" = مفتوحة، اسم = مفتوحة متدوّر عليه (من أكبر المديونين)
  // My customers = a sub-page inside My profile: null = closed, "" = open, a name = open searched for him (top debtors)
  const [customerQuery, setCustomerQuery] = useState<string | null>(null);
  // 👤 كارت العميل (من أي صفحة) وقايمة مربع من البروفايل؛ people بيزيد مع كل تعديل / شيل عشان القوايم تتحدث
  // The customer card (from any page) and a profile tile's list; `people` grows on every edit / removal so the lists reload
  const [card, setCard] = useState<{ id: string; name: string; mode: CardMode } | null>(null);
  const [tile, setTile] = useState<{ id: TileId; month: string; monthLabel: string } | null>(null);
  const [people, setPeople] = useState(0);
  const openCard = useCallback<OpenCard>((c, mode = "view") => setCard({ id: c.id, name: c.name, mode }), []);
  // 💵 «تحصيل» من لوحة العميل: التاب بيفتح على العميل ده - «تحصيل» from the customer sheet: the tab opens on him
  const [collectFor, setCollectFor] = useState<{ customer: RepCustomer; at: number } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "err"; action?: { label: string; run: () => void } } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.tone === "err" ? 6000 : toast.action ? 7000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);
  // عملائي اتغيروا على الموبايل (جديد / تعديل / شيل): على طول + في النسخة المحفوظة - my customers changed: at once + in the saved copy
  const setCustomers = useCallback((update: (list: RepCustomer[]) => RepCustomer[]) => {
    setOptions((o) => {
      if (!o) return o;
      const next = { ...o, customers: update(o.customers) };
      try {
        window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // 🔄 تحديث لوحده: لما الأبلكيشن يرجع قدام وكل 5 دقايق بنسأل عن النسخة الشغالة؛ لو اتغيرت بيعمل reload — بس لما مفيش
  // فاتورة بتتكتب / بتتحفظ / بتتعدل ولا فاتورة مفتوحة للطباعة (الطابور في IndexedDB، مش بيضيع)
  // Self-update: on returning to the foreground and every 5 minutes ask for the live version; when it changed, reload —
  // only when no invoice is being written / saved / edited and no receipt is open (the queue lives in IndexedDB)
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    const mine = process.env.NEXT_PUBLIC_BUILD_ID;
    if (!mine || mine === "dev") return;
    const check = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const res = await fetch("/api/rep/version", { cache: "no-store" });
        const { version } = (await res.json()) as { version?: string };
        // مرة واحدة بس لكل نسخة (لو الصفحة الجديدة لسه ما وصلتش، مفيش reload ورا بعض) - once per version (no reload loop)
        if (version && version !== "dev" && version !== mine && sessionStorage.getItem("elsafwa:rep:reloaded-for") !== version) {
          sessionStorage.setItem("elsafwa:rep:reloaded-for", version);
          setUpdateReady(true);
        }
      } catch {}
    };
    check();
    const id = setInterval(check, 5 * 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  // 💵 تحصيل مفتوح / بيتسجل / مستني الطباعة: التحديث يستنى - a collection open / saving / awaiting print: the update waits
  const [collectBusy, setCollectBusy] = useState(false);
  const busyWithInvoice = collectBusy || saving || !!saved || !!receipt || !!editing || !!duplicate || !!deleting || !!draft.customer || Object.values(draft.cart).some((q) => q > 0);
  useEffect(() => {
    if (updateReady && !busyWithInvoice) window.location.reload();
  }, [updateReady, busyWithInvoice]);

  // ⏳ التحويلات المستنية (الشارة على التاب): أول ما التطبيق يفتح، كل 60 ثانية، لما يرجع قدام، وبعد كل فاتورة
  // Pending transfers (the tab badge): on open, every 60 s, when the app comes back to the foreground, after each invoice
  const [transfers, setTransfers] = useState<RepTransfer[] | null>(null);
  // 💼 خزنتي (المناديب بس، مش المصنع): الرصيد في الهيدر والكارت في بروفايلي - my box (reps only): the header balance + the profile card
  const treasury = useRepTreasury(!!options && !options.rep.factory);
  // 🏭 المصنع من غير تحويلات مستنية خالص - the factory has no pending transfers at all
  const noTransfers = factoryUser || isFactoryApp;
  const loadTransfers = useCallback(async () => {
    if (noTransfers) return;
    try {
      setTransfers((await repFetch<{ transfers: RepTransfer[] }>("/api/rep/transfers")).transfers);
    } catch {
      setTransfers((t) => t ?? []);
    }
  }, [noTransfers]);
  useEffect(() => {
    loadTransfers();
    const id = setInterval(() => document.visibilityState === "visible" && loadTransfers(), 60_000);
    const onShow = () => document.visibilityState === "visible" && loadTransfers();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [loadTransfers]);

  const loadOptions = useCallback(async () => {
    try {
      const fetched = await repFetch<RepOptions>("/api/rep/options");
      const o = { ...fetched, customers: withRecentEdits(fetched.customers) };
      setOptions(o);
      setOptionsError(null);
      setFailures(0);
      setClock(Date.now());
      try {
        window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
      } catch {}
      return true;
    } catch (e) {
      // من غير نت: آخر أصناف وعملاء اتحفظوا - offline: the last saved items and customers
      try {
        const saved = window.localStorage.getItem(OPTIONS_KEY);
        const old = saved ? (JSON.parse(saved) as RepOptions) : null;
        // نسخة قديمة من قبل طرق الدفع متتستخدمش - a copy saved before payment methods existed is ignored
        if (old?.payTargets && old.areas && old.customerTypes && old.rep?.discount) setOptions((cur) => cur ?? old);
      } catch {}
      // تحديث فشل مرة = عادي (الشاشة فيها آخر نسخة)؛ الغلط بيبان بس لو مفيش أصناف خالص
      // A failed refresh is fine (the screen has the last copy); the error only matters with no items at all
      setFailures((n) => n + 1);
      setOptionsError(e instanceof Error ? e.message : "حصلت مشكلة");
      return false;
    }
  }, []);
  // 🔄 زرار التحديث: كل حاجة من جديد من غير reload (الكاش بيتعدّى) - the refresh button: everything anew, no reload (caches skipped)
  const refreshEverything = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const signal = refreshAll(); // الكاش بيتعدّى + كل تاب بيحمّل تاني - caches skipped + every tab reloads
      const [ok] = await Promise.all([loadOptions(), loadTransfers(), signal]);
      setLoadsVersion((v) => v + 1);
      setListVersion((v) => v + 1);
      const at = new Date();
      const t = `${at.getHours() % 12 || 12}:${String(at.getMinutes()).padStart(2, "0")} ${at.getHours() < 12 ? "ص" : "م"}`;
      setRefreshedAt(t);
      setToast(ok ? { text: `اتحدّث ✓ ${t}`, tone: "ok" } : { text: "⚠️ التحديث ما نفعش — النت أو ERPNext، جرب تاني", tone: "err" });
    } finally {
      setRefreshing(false);
    }
  };
  const refreshQueue = useCallback(async () => setQueue(await queued()), []);
  // الطابور: لوحده = المستنية بس (لما النت يرجع / كل 30 ثانية)، "ابعت" = حتى اللي اترفضت
  // The queue: on its own = waiting ones only (back online / every 30 s); "send" = refused ones too
  const flush = useCallback(
    async (manual?: { only?: string }) => {
      const r = await flushQueue(manual ? { retryFailed: true, only: manual.only } : {});
      await refreshQueue();
      if (r.sent > 0) {
        loadOptions();
        setListVersion((v) => v + 1);
      }
      if (manual) {
        if (r.sent > 0) setToast({ text: r.sent === 1 ? "✓ الفاتورة اتسجلت في ERPNext" : `✓ ${r.sent} فواتير اتسجلوا في ERPNext`, tone: "ok" });
        else if (r.failed > 0) setToast({ text: "ERPNext رفضها — السبب مكتوب على الفاتورة", tone: "err" });
        else if (r.left > 0) setToast({ text: "مفيش نت دلوقتي — هتتبعت لوحدها أول ما يرجع", tone: "err" });
      }
    },
    [refreshQueue, loadOptions]
  );

  useEffect(() => {
    // ⚡ فوري: آخر نسخة على الموبايل (العملاء والأسعار والمخزن) بتظهر على طول، والجديدة بتتجاب في الخلفية
    // Instant: the phone's last copy (customers, prices, stock) shows at once; the fresh one loads in the background
    try {
      const saved = window.localStorage.getItem(OPTIONS_KEY);
      const old = saved ? (JSON.parse(saved) as RepOptions) : null;
      if (old?.payTargets && old.areas && old.customerTypes && old.rep?.discount) setOptions((cur) => cur ?? old);
    } catch {}
    loadOptions();
    // البروفايل بيتجاب من بدري عشان يفتح على طول - the profile is prefetched so it opens at once
    fetchProfile("").catch(() => {});
    // 🧪 فواتير التجربة بتتمسح من الطابور الأول (مش بتتبعت أبدا) - test invoices are dropped first (never sent)
    purgeTestInvoices()
      .catch(() => 0)
      .then(() => refreshQueue())
      .then(() => flush());
    setOnline(navigator.onLine);
    const onNet = () => setOnline(navigator.onLine);
    window.addEventListener("offline", onNet);
    window.addEventListener("online", onNet);
    const tick = setInterval(() => setClock(Date.now()), 60_000);
    if (!inPreview()) navigator.serviceWorker?.register("/rep-sw.js", { scope: "/rep" }).catch(() => {});
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    const onOnline = () => flush();
    const onTimer = () => flush();
    // تحديث في الخلفية: كل 5 دقايق ولما التطبيق يرجع قدامه - background refresh: every 5 min and when the app comes back
    const onVisible = () => document.visibilityState === "visible" && loadOptions();
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(onTimer, 30_000);
    const refresh = setInterval(loadOptions, 5 * 60_000);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
      clearInterval(refresh);
      clearInterval(tick);
      window.removeEventListener("offline", onNet);
      window.removeEventListener("online", onNet);
    };
  }, [loadOptions, refreshQueue, flush]);

  // رصيد العميل لما يتختار - the customer's balance once picked
  const customerId = draft.customer?.id ?? null;
  useEffect(() => {
    if (!customerId) return;
    let stopped = false;
    setBalance(undefined);
    repFetch<{ balance: number }>(`/api/rep/customer?id=${encodeURIComponent(customerId)}`)
      .then((r) => !stopped && setBalance(r.balance))
      .catch(() => !stopped && setBalance(null));
    return () => {
      stopped = true;
    };
  }, [customerId]);

  // بعد الحفظ: الرصيد في العربية بيقل على الموبايل لحد التحديث الجاي - after saving: lower the van stock locally
  const takeStock = (cart: Record<string, number>) =>
    draft.source === "retail"
      ? setOptions((o) => {
          if (!o?.retail) return o;
          const less = (p: RepProduct) => ({ ...p, stock: p.units ? Math.max(0, p.stock - p.units.reduce((s, u) => s + (cart[unitKey(p.code, u.unit)] ?? 0) * u.factor, 0)) : Math.max(0, p.stock - (cart[p.code] ?? 0) - (cart[bagKey(p.code)] ?? 0) / (bagsPer(codeOfKey(p.code)) ?? 1)) });
          return { ...o, retail: { ...o.retail, products: o.retail.products.map(less), sacks: o.retail.sacks.map(less) } };
        })
      : draft.kind !== "sacks" && setOptions((o) => (o ? { ...o, products: o.products.map((p) => ({ ...p, stock: Math.max(0, p.stock - (cart[p.code] ?? 0)) })) } : o));

  // 🏭 الفاتورة على طابعة المصنع؛ الشاشة بتفضل عشان لو عايز نسخة تانية - on the factory's printer; the screen stays in case of a second copy
  const printForFactory = async (r: RepReceipt) => {
    setPrinting(true);
    setPrintError(null);
    try {
      await printThermal(r);
      setToast({ text: "✓ الفاتورة اتطبعت", tone: "ok" });
    } catch (e) {
      setPrintError(await printErrorText(e));
    } finally {
      setPrinting(false);
    }
  };
  // اتحفظت: الطباعة اختياره، والطابعة بتتوصل من دلوقتي - saved: printing is his choice; the printer connects meanwhile
  const markSaved = (uuid: string, r: RepReceipt, at: RepOptions, priceDate: string) => {
    setSaved({ uuid, receipt: r, options: at, priceDate });
    setPrintError(null);
    // 🏭 على الطابعة الحرارية على طول لو متفعّل في الإعدادات - the factory: straight to the thermal printer when set
    if (at.rep.factory) {
      if (loadPrintSettings().auto) void printForFactory(r);
      return;
    }
    if (!needsBluefy()) connectPrinterEarly();
  };
  // خلص: فاتورة جديدة فاضية - done: a new empty invoice
  const finishInvoice = () => {
    setSaved(null);
    setPrintError(null);
    setSaveError(null);
    setDraft(emptyDraft());
    setBalance(undefined);
  };
  // 🛍️ / 📦 المصنع: فاتورة جديدة بالنوع ده. نفس النوع مفتوح = بيكمّلها - the factory: a new invoice of this kind; the same kind open = carry on
  const startKind = (kind: RepSaleKind, source: SaleSource, customer?: RepCustomer) => {
    if (editing) return setToast({ text: "خلّص تعديل الفاتورة المستنية الأول (أو الغيه)", tone: "err" });
    if (saving || printing) return;
    const same = !saved && !draft.addTo && (draft.kind ?? "packets") === kind && (draft.source ?? "main") === source;
    const items = !saved && Object.values(draft.cart).some((q) => q > 0);
    if (!same && items && !window.confirm("فيه فاتورة لسه مكملتهاش — تسيبها وتبدأ واحدة جديدة؟")) return;
    setBox(source);
    setPick(null);
    if (saved) finishInvoice();
    setDraft((d) => (same ? { ...d, kind, source, ...(customer ? { customer } : {}) } : { ...emptyDraft(), kind, source, customer: customer ?? null }));
    setSaveError(null);
    setTab("new");
  };
  // خلصت: المصنع بيرجع لقايمة نفس المخزن، والمندوب على فاتورة جديدة - done: the factory returns to that warehouse's menu, a rep gets a new invoice
  const toBox = () => {
    setBox(draft.source ?? "main");
    setTab("home");
  };
  const leaveInvoice = () => {
    finishInvoice();
    if (isFactoryApp) toBox();
  };
  // 🧾 «فاتورة جديدة» من لوحة العميل: تاب الفاتورة بالعميل ده (الأصناف اللي اتختارت بتفضل) - a new invoice for him (the cart stays)
  const invoiceFor = (c: RepCustomer, kind?: RepSaleKind) => {
    // 🏭 المخزن الأول، وبعده الفاتورة بتفتح بالعميل ده - the warehouse first, then the invoice opens with him
    if (kind) {
      setPick({ customer: c, kind });
      setBox(null);
      setCustomerQuery(null);
      return setTab("home");
    }
    if (editing) return setToast({ text: "خلّص تعديل الفاتورة المستنية الأول (أو الغيه)", tone: "err" });
    if (saving || printing) return;
    if (saved) finishInvoice();
    setDraft((d) => (saved || d.addTo ? { ...emptyDraft(), customer: c } : { ...d, customer: c }));
    setSaveError(null);
    setCustomerQuery(null);
    setTile(null);
    setTab("new");
  };
  const collectFrom = (c: RepCustomer) => {
    setCollectFor({ customer: c, at: Date.now() });
    setCustomerQuery(null);
    setTile(null);
    setTab("collect");
  };
  // ➕ «إضافة على الفاتورة» من فواتيري النهارده: فاتورة جديدة لنفس العميل مربوطة بالأصلية - a new invoice linked to the original
  const addToInvoice = (inv: { name: string; customer?: string; customerName: string; total: number; saleKind?: RepSaleKind; source?: SaleSource }) => {
    if (!options) return;
    if (editing) return setToast({ text: "خلّص تعديل الفاتورة المستنية الأول (أو الغيه)", tone: "err" });
    if (saving || printing) return;
    const busy = !saved && (draft.customer || Object.values(draft.cart).some((q) => q > 0)) && draft.addTo?.name !== inv.name;
    if (busy && !window.confirm("فيه فاتورة لسه مكملتهاش — تسيبها وتعمل الإضافة؟")) return;
    const c = options.customers.find((x) => x.id === inv.customer) ?? (inv.customer ? { id: inv.customer, name: inv.customerName, phone: null } : null);
    if (!c) return setToast({ text: "مش لاقي عميل الفاتورة دي — حدّث التطبيق وجرب تاني", tone: "err" });
    if (saved) finishInvoice();
    setDraft({ ...emptyDraft(), customer: c, addTo: { name: inv.name, total: inv.total }, ...(inv.saleKind ? { kind: inv.saleKind } : {}), ...(inv.source ? { source: inv.source } : {}) });
    setSaveError(null);
    setTab("new");
  };
  // الطباعة بس (الفاتورة متسجلة خلاص، عمرها ما بتتحفظ تاني) - printing only (already saved, never saved again)
  const printSaved = async () => {
    if (!saved || printing) return;
    if (isFactoryApp) return printForFactory(saved.receipt);
    setPrinting(true);
    setPrintError(null);
    try {
      await printReceiptAsking(saved.receipt);
      finishInvoice();
      setToast({ text: "✓ الفاتورة اتطبعت", tone: "ok" });
    } catch (e) {
      setPrintError(await printErrorText(e));
    } finally {
      setPrinting(false);
    }
  };

  const save = async (confirmDuplicate = false, uuid?: string) => {
    if (!options || !draft.customer || saved) return;
    const edit = editing;
    const now = Date.now();
    const priceDate = priceDateAt(now);
    const sale = formOptions(options, draft); // 🛍️ أصناف الشكاير لو فاتورة شكاير - the sack items on a sack invoice
    const t = totalsOf(draft, sale.products, sale, priceDate);
    // اليوم اتغير والفورم مفتوح: المندوب يشوف الإجمالي الجديد الأول - the day changed with the form open: the rep sees the new total first
    if (t.total !== totalsOf(draft, sale.products, sale, priceDateAt(clock)).total) {
      setClock(now);
      setSaveError(`الأسعار الجديدة بدأت — الإجمالي بقى ${money(t.total)} ج.م. راجع الفاتورة واحفظ تاني`);
      return;
    }
    const request = {
      uuid: uuid ?? edit?.uuid ?? newUuid(),
      customer: draft.customer.id,
      items: t.lines.map((l) => ({ code: plainKey(l.code), qty: l.qty, ...(unitOfKey(l.code) ? { unit: unitOfKey(l.code)! } : {}), ...(l.sacks ? { sacks: l.sacks } : {}), ...(draft.kind === "sacks" && typedRate(draft, l.code) !== null ? { rate: typedRate(draft, l.code) ?? undefined } : {}) })),
      paid: t.paid,
      payMethod: t.method ?? undefined,
      payTarget: t.method && t.method !== "cash" ? t.parts[0]?.target ?? null : null,
      payRef: t.method && t.method !== "cash" ? draft.payRef.trim() || null : null,
      // كل جزء من الدفع لوحده (كاش + فودافون كاش + انستاباي...) - every payment part on its own
      payments: t.parts.map((p) => ({ method: p.method, target: p.target, amount: p.amount, ref: p.ref || null })),
      discount: t.discount,
      discountMode: draft.discountMode,
      discountValue: t.discountValue,
      discountReason: t.discount > 0 ? reasonOf(draft) || null : null,
      managerPin: null, // الخصم من غير حد: مفيش موافقة مدير - no limit, no manager approval
      confirmDuplicate,
      createdAt: edit?.createdAt ?? new Date(now).toISOString(),
      total: t.total,
      ...(edit ? { queued: true } : {}),
      // ➕ إضافة على فاتورة متسجلة - an add-on to a saved invoice
      ...(draft.addTo ? { addTo: draft.addTo.name } : {}),
      ...(isFactoryApp ? { kind: draft.kind ?? ("packets" as const), ...(draft.source === "retail" ? { source: "retail" as const } : draft.kind === "sacks" ? { warehouse: draft.warehouse ?? null } : {}) } : {}),
    };
    setSaving(true);
    setSaveError(null);
    try {
      // ابعت دلوقتي: طلب واحد، مهلة 15 ثانية - send now: one request, 15 s
      const r = await repFetch<{ receipt: RepReceipt; existing: boolean }>("/api/rep/invoice", { json: request, timeoutMs: 15_000 });
      if (edit) {
        await dropQueued(edit.uuid);
        await refreshQueue();
        setEditing(null);
        // كانت اتسجلت قبل كده (الرد كان ضاع): التعديل ما اتطبقش - it was already saved (the reply got lost): edit not applied
        if (r.existing) setToast({ text: "الفاتورة دي كانت اتسجلت قبل كده — التعديل ما اتطبقش، اطلب تعديل من فواتيري", tone: "err" });
      }
      setListVersion((v) => v + 1);
      if (!edit) takeStock(draft.cart);
      markSaved(request.uuid, r.receipt, options, priceDate);
      if ((r.receipt.transfer ?? 0) > 0) loadTransfers();
      treasury.load();
      loadOptions();
    } catch (e) {
      if (e instanceof RepFetchError && e.status === 409 && typeof e.body.duplicate === "string") {
        setDuplicate({ message: e.message, uuid: request.uuid });
      } else if (e instanceof RepFetchError && e.queueable && draft.addTo) {
        // الإضافة بتتشيك على الفاتورة الأصلية دلوقتي (نفس اليوم) فمبتستناش في الطابور - an add-on is checked now (same day), never queued
        setSaveError("الإضافة على الفاتورة محتاجة نت — جرب تاني لما النت يرجع");
      } else if (e instanceof RepFetchError && e.queueable && request.managerPin) {
        // موافقة المدير لازم تتشيك على السيرفر دلوقتي (رقمه مش بيتحفظ على الموبايل) - the manager PIN is never queued
        setSaveError("موافقة المدير على الخصم محتاجة نت — جرب تاني لما النت يرجع");
      } else if (e instanceof RepFetchError && e.queueable) {
        // ERPNext مش بيرد: نحفظها على الموبايل ونطبع مؤقتة - ERPNext down: keep it on the phone and print a temporary one
        const { date, time } = nowCairo();
        const temp: RepReceipt = {
          name: `مؤقتة-${request.uuid.slice(0, 6).toUpperCase()}`,
          temporary: true,
          date,
          time,
          repName: options.rep.name,
          van: options.rep.van,
          ...(options.rep.factory ? { factory: true, saleKind: draft.kind ?? ("packets" as const), source: draft.source ?? ("main" as const), customerPhone: draft.customer.phone ?? null } : {}),
          customerName: draft.customer.name,
          customerAddress: draft.customer.address ?? draft.customer.area ?? null,
          // ⚖️ الوزن بالكيلو وسعر الكيلو زي إيصال السيرفر - weights in kilos at the kilo price, as on the server's receipt
          items: t.lines.map((l) => (l.kg !== undefined ? { name: l.name, qty: l.kg, rate: round6(l.unit === "طن" ? l.rate / 1000 : l.rate), amount: l.amount, unit: "كيلو", ...(l.sacks ? { sacks: l.sacks } : {}) } : { name: l.name, qty: l.qty, rate: l.rate, amount: l.amount, ...(l.unit ? { unit: l.unit } : t.lines.some((x) => x.kg !== undefined) ? { unit: "شيكارة" } : {}) })),
          subtotal: t.subtotal,
          discount: t.discount,
          discountReason: t.discount > 0 ? reasonOf(draft) || null : null,
          total: t.total,
          paid: t.paid,
          remaining: t.remaining,
          // الفلوس اللي دخلت بس؛ التحويل الآجل سطر لوحده (transfer) - only money received; the later transfer is its own line
          paymentMethod: t.parts.filter((p) => isMoney(p.method)).map((p) => methodText(options, p.method, p.target, p.ref)).filter(Boolean).join(" + ") || null,
          paymentNumbers: t.parts.flatMap((p) => numbersOf(options, p.method, p.target)),
          payments: t.parts
            .filter((p) => isMoney(p.method))
            .map((p) => ({ text: methodText(options, p.method, p.target, p.ref) ?? "", amount: p.amount, numbers: numbersOf(options, p.method, p.target) })),
          transfer: t.transfer,
          previousBalance: typeof balance === "number" ? balance : null,
          newBalance: typeof balance === "number" ? Math.round((balance + t.remaining) * 100) / 100 : null,
          companyName: options.companyName,
          thanks: options.thanks,
        };
        await putQueued({ uuid: request.uuid, request: { ...request, confirmDuplicate: true }, receipt: temp, status: "waiting", tries: edit?.tries ?? 0, createdAt: request.createdAt });
        await refreshQueue();
        setEditing(null);
        if (!edit) takeStock(draft.cart);
        markSaved(request.uuid, temp, options, priceDate);
      } else {
        // ERPNext رد ورفض: السبب الحقيقي بالعربي، والفاتورة فاضلة في الفورم يصلحها. لو بيعدل مستنية = السبب بيتحفظ عليها
        // ERPNext answered and refused: the real reason in Arabic; the invoice stays in the form to fix
        const reason = e instanceof Error ? e.message : "حصلت مشكلة";
        setSaveError(reason);
        if (edit) {
          await putQueued({ ...edit, request: { ...request, confirmDuplicate: true }, status: "failed", error: reason, tries: edit.tries + 1 }).catch(() => {});
          await refreshQueue();
        }
        const fixed = e instanceof RepFetchError ? (e.body.prices as Record<string, number | null> | undefined) : undefined;
        if (fixed && draft.kind === "sacks") loadOptions();
        else if (fixed) {
          // السيرفر حسب إجمالي تاني: أسعاره ويومه بيتحطوا على طول - the server's total differs: its prices and day are applied at once
          setOptions((o) => (o ? { ...o, products: o.products.map((p) => (p.code in fixed ? { ...p, rate: fixed[p.code] } : p)) } : o));
          const versions = (e as RepFetchError).body.priceVersions as RepOptions["priceVersions"];
          if (Array.isArray(versions)) setOptions((o) => (o ? { ...o, priceVersions: versions } : o));
          const server = (e as RepFetchError).body.priceDate;
          if (!edit && typeof server === "string") setDateFix({ phone: cairoDate(Date.now()), server });
          setClock(Date.now());
        } else if (e instanceof RepFetchError && e.status === 409) loadOptions();
      }
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    if (opener && queue.length && !window.confirm(`فيه ${queue.length} فاتورة لسه متبعتتش — لو خرجت هتستنى لحد ما تدخل تاني باسم ${options?.rep.name ?? "نفس اليوزر"}. تخرج؟`)) return;
    if (inPreview()) return void fetch("/api/rep/login", { method: "DELETE" }); // 👁️ الرسالة بس - the message only
    // عملائه متفضلش على الموبايل لمندوب تاني - his customers never stay on the phone for another rep
    try {
      window.localStorage.removeItem(OPTIONS_KEY);
      for (const k of Object.keys(window.localStorage)) if (k.startsWith(LIST_KEY)) window.localStorage.removeItem(k);
      forgetProfiles();
    } catch {}
    await fetch("/api/rep/login", { method: "DELETE" }).catch(() => {});
    if (fromDashboard) window.location.assign("/?page=home");
    else window.location.reload();
  };

  // يمين ← شمال (RTL). ⚙️ الإعدادات و💸 التحويلات بقوا زراير فوق - right → left (RTL); settings and transfers are top buttons
  const tabs: [Tab, string, string][] = [
    ["profile", "👤", "بروفايلي"],
    ["new", "🧾", "فاتورة جديدة"],
    ["today", "📋", "فواتيري النهارده"],
    ["loads", "🚚", "تحميل"],
    ["collect", "💵", "تحصيل"],
  ];
  // 🏭 المصنع ملوش عربية ولا خزنة مندوب: من غير "تحميل" - the factory has no van and no rep box: no loads
  const factory = options ? !!options.rep.factory : factoryUser; // من السيرفر لحد ما البيانات توصل - from the server until the data arrives
  const shownTabs: typeof tabs = factory
    ? [
        ["home", "🏠", "الرئيسية"],
        ["today", "📋", "فواتير النهارده"],
        ["collect", "💵", "تحصيل"],
        ["customers", "👥", "العملاء"],
        ["settings", "⚙️", "الإعدادات"],
      ]
    : tabs;
  const transferBadge = openCount(transfers);
  // تحت 440 عرض: الزراير 36 والمسافات أصغر وشارة ⏳ أصغر، وتحت 480 اللوجو بيستخبى، عشان الاسم والصورة يفضلوا مقروءين
  // Under 440 wide: 36 px buttons, tighter gaps and a smaller ⏳ chip; under 480 no logo, so the name and photo stay readable
  const iconBtn = "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-card/80 text-gray-300 active:scale-95 transition-transform min-[440px]:h-10 min-[440px]:w-10" + (wide ? " min-[1280px]:h-12 min-[1280px]:w-12" : "");

  // 💬 لينك في رسالة: فاتورته / عميله (بصلاحياته هو) - a link in a message: his invoice / customer (with his own access)
  const openMessageLink = (l: MessageLink) => {
    if (l.type === "invoice") {
      repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(l.id)}`)
        .then((r) => openDetails(r.receipt, l.id))
        .catch((e) => setToast({ text: e instanceof Error ? e.message : "الفاتورة مفتحتش", tone: "err" }));
      return;
    }
    if (l.type === "customer") {
      setCustomerQuery(l.label);
      setTab(factory ? "customers" : "profile");
      return;
    }
    setToast({ text: `${l.label}: الصفحة دي على الداشبورد بس`, tone: "err" });
  };

  const shownName = options ? messages.data?.display ?? options.rep.name : null;
  const openFigures = () => (setSheet(false), setCustomerQuery(null), setTile(null), setTab("profile"));
  // 💻 المصنع على لابتوب: التابات جوه الهيدر - the factory on a laptop: the tabs sit in the header
  const nav = (
    <nav className={wide ? "min-w-0 flex-1" : `fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:sticky md:top-0 md:-mx-4 md:mb-4 md:border-t-0 md:border-b md:pb-0`}>
      <div className={wide ? "mx-auto grid h-[62px] max-w-[860px] grid-cols-5 gap-1.5" : "mx-auto grid h-[68px] max-w-[560px] px-1 grid-cols-5"}>
        {shownTabs.map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            data-tab={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => (setCustomerQuery(null), setTile(null), setBox(null), setPick(null), setTab(id))}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${wide ? "rounded-xl hover:bg-white/5" : ""} ${tab === id ? "text-brandOrange" : "text-gray-400"}`}
          >
            <span className={`text-[22px] leading-none transition-transform duration-200 ${tab === id ? "scale-110" : "opacity-80"}`}>{icon}</span>
            <span className={`font-extrabold leading-tight ${factory ? "whitespace-nowrap text-[12px] max-[380px]:text-[10.5px] min-[1024px]:text-[14px]" : "text-[12px]"}`}>{label}</span>
            <span className={`rep-tab-line absolute bottom-1 h-[3px] rounded-full bg-brandOrange transition-all duration-300 md:bottom-0 ${tab === id ? "w-10 opacity-100" : "w-0 opacity-0"}`} />
          </button>
        ))}
      </div>
    </nav>
  );
  // الصفحة تحت الهيدر بتتزحلق لوحدها (والفاتورة: كل عمود لوحده) - the page under the header scrolls on its own (the invoice: each column)
  const pane = (id: Tab) =>
    !wide ? "" : id === "new" ? "flex min-h-0 flex-1 flex-col" : id === "home" ? "min-h-0 flex-1 overflow-y-auto pe-1" : `min-h-0 flex-1 overflow-y-auto pe-1 [&>*]:mx-auto [&>*]:w-full ${id === "collect" ? "[&>*]:max-w-[820px]" : "[&>*]:max-w-[1000px]"}`;
  return (
    <CardContext.Provider value={openCard}>
    <RepShell wide={wide}>
      {sheet && <ProfileSheet api="/api/rep/my-profile" onClose={() => setSheet(false)} onSaved={() => void messages.mutate()}><button type="button" onClick={openFigures} className="min-h-[44px] text-[16px] font-extrabold text-brandOrange">📊 مبيعاتي والتارجت ←</button></ProfileSheet>}
      {fromDashboard && !opener && !wide && <BackToDashboard className="mb-3 w-full" />}
      <header className={wide ? "flex shrink-0 items-center gap-2 pb-3" : "flex items-center gap-1.5 pb-4 min-[440px]:gap-2"}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/rep/logo-round.png" alt="" className="h-9 w-9 shrink-0 rounded-full max-[479px]:hidden" />
        {/* الاسم والصورة بيفتحوا شيت البروفايل، واللي فاتحها من الداشبورد بيروح لصفحة الأرقام - the name and photo open the profile sheet; opened from the dashboard: the figures page */}
        <button type="button" data-user-pill onClick={() => options && (opener && !factory ? openFigures() : setSheet(true))} className={`flex min-w-0 items-center gap-2 text-start ${wide ? "w-[190px] shrink-0 min-[1280px]:w-[260px]" : "flex-1"}`} aria-label="بروفايلي">
          {options &&
            (factory ? (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-brandOrange/70 bg-brandOrange/15 text-[24px]" data-factory-avatar aria-hidden>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {repPhoto ? <img src={repPhoto} alt="" className="h-full w-full bg-white object-contain p-1" /> : "🏭"}
              </span>
            ) : (
              <RepAvatar id={options.rep.id} name={options.rep.name} color={options.rep.color ?? "#FF7A00"} size={44} photo={repPhoto} waiting={!messages.data && !messages.error} />
            ))}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[18px] font-extrabold leading-tight text-white">{shownName ?? "فواتير مصنع الصفوة"}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-gray-400">
              {options?.rep.route && (
                <span className={`shrink-0 whitespace-nowrap rounded-md border px-1 text-[11px] font-black leading-[17px] ${messages.data?.messages.length ? "max-[439px]:hidden" : ""}`} style={{ color: options.rep.color, borderColor: `${options.rep.color}99`, background: `${options.rep.color}22` }}>
                  {options.rep.route}
                </span>
              )}
              <span className="truncate">{options ? (factory ? `🏭 ${options.rep.subtitle ?? options.rep.van}` : `🚚 ${options.rep.van}`) : "…"}</span>
              {/* 💼 رصيد خزنته (الضغط على الاسم بيفتح بروفايلي وفيه الكارت) - his box balance (the name opens My profile with the card) */}
              {!factory && treasury.data?.available && treasury.data.balance !== null && (
                <span className="shrink-0 whitespace-nowrap rounded-md border border-statusGreen/50 bg-statusGreen/10 px-1 font-numbers text-[11px] font-black leading-[17px] text-statusGreen" aria-label="رصيد خزنتي">
                  💼 {money(treasury.data.balance)}
                </span>
              )}
            </span>
          </span>
        </button>
        {wide && nav}
        {queue.length > 0 && (
          <button type="button" onClick={() => setTab("today")} className="shrink-0 whitespace-nowrap rounded-full bg-statusAmber/15 px-1.5 py-1 text-[12px] font-bold text-statusAmber min-[440px]:px-2.5 min-[440px]:text-[13px]">
            ⏳ {queue.length}
          </button>
        )}
        {fromDashboard && !opener && wide && <BackToDashboard className="max-[1279px]:px-2.5 max-[1279px]:text-[12px]" />}
        <RepMessages swr={messages} busy={busyWithInvoice} className={iconBtn} onOpen={openMessageLink} />
        {/* 💸 التحويلات (كانت تاب تحت): الشارة الحمرا = اللي لسه مستني يتسجل، ومستخبية لو صفر
            Transfers (was a bottom tab): the red badge = what still waits to be registered, hidden at zero */}
        {!factory && <button
          type="button"
          onClick={() => (setCustomerQuery(null), setTile(null), setTab("transfers"))}
          className={`relative ${iconBtn} ${tab === "transfers" ? "!border-brandOrange !text-brandOrange" : ""}`}
          aria-label={transferBadge > 0 ? `التحويلات (${transferBadge} مستنية)` : "التحويلات"}
          title="التحويلات"
        >
          <HandCoins size={20} />
          {transferBadge > 0 && (
            <span dir="ltr" className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[11px] font-extrabold leading-none text-white ring-2 ring-background">
              {transferBadge > 9 ? "9+" : transferBadge}
            </span>
          )}
        </button>}
        {/* المصنع: الإعدادات تاب تحت - the factory: settings is a bottom tab */}
        {!factory && <button type="button" onClick={() => (setCustomerQuery(null), setTile(null), setTab("settings"))} className={`${iconBtn} ${tab === "settings" ? "!border-brandOrange !text-brandOrange" : ""}`} aria-label="الإعدادات" title="الإعدادات">
          <Settings size={20} />
        </button>}
        {/* 🔄 تحديث كل حاجة من غير reload: الكاش بيتعدّى (السيرفر + ERPNext)، الأصناف والتحويلات والحمولة والفواتير والخزنة والبروفايل
            Refresh everything without a reload: caches skipped (server + ERPNext), items, transfers, load, invoices, box, profile */}
        <button type="button" onClick={refreshEverything} disabled={refreshing} className={iconBtn} aria-label="تحديث" title={refreshedAt ? `اتحدّث ✓ ${refreshedAt}` : "تحديث"}>
          <RefreshCw size={20} className={refreshing ? "animate-spin" : ""} />
        </button>
        {factory && <FullscreenButton className={iconBtn} />}
        {/* اتفتح من الداشبورد: الرجوع = الخروج (نفس الزرار) - opened from the dashboard: going back = signing out (one button) */}
        {opener ? (
          <BackToDashboard compact={!wide} onLeave={() => void logout()} className={wide ? "max-[1279px]:px-2.5 max-[1279px]:text-[12px]" : ""} />
        ) : (
          <button type="button" onClick={logout} className={iconBtn} aria-label="خروج" title="خروج">
            <LogOut size={20} />
          </button>
        )}
      </header>
      {updateReady && busyWithInvoice && (
        <p className="mb-3 rounded-full border border-sky-400/40 bg-sky-400/10 px-3 py-1.5 text-center text-[13px] font-bold text-sky-300">
          🔄 فيه تحديث جاهز — هيتحمل لوحده أول ما تخلص الفاتورة
        </p>
      )}
      {install && !installHidden && !factory && (
        <div className="mb-3 flex items-center gap-1 rounded-full border border-brandOrange/40 bg-brandOrange/10 ps-3 pe-1 text-[13px] font-bold text-brandOrange">
          <button type="button" onClick={() => install.prompt().then(() => setInstall(null))} className="flex-1 py-1.5 text-start">
            📲 ضيف التطبيق على الشاشة الرئيسية
          </button>
          <button type="button" onClick={hideInstall} aria-label="اقفل" className="flex h-7 w-7 items-center justify-center rounded-full text-brandOrange/80">
            <X size={15} />
          </button>
        </div>
      )}
      {/* التابات: تحت ثابتة على الموبايل (للصباع)، وفوق على الشاشات الواسعة - bottom bar on phones, top on wide screens */}
      {!wide && nav}
      {/* "آخر تحديث من X دقيقة": بس لو البيانات أقدم من 10 دقايق والموبايل فعلا من غير نت أو آخر 3 تحديثات فشلت
          "Last updated X min ago": only if the data is older than 10 min and the phone is really offline or the last 3
          refreshes failed */}
      {(() => {
        const age = options ? Math.floor((clock - (Date.parse(options.loadedAt) || clock)) / 60_000) : 0;
        if (!options || age <= 10 || (online && failures < 3)) return null;
        return (
          <p className="mb-3 flex justify-center">
            <button type="button" onClick={loadOptions} className="rounded-full border border-white/10 bg-card/80 px-3 py-1 text-[12px] font-bold text-gray-400">
              🕓 آخر تحديث من {age < 60 ? `${age} دقيقة` : `${Math.floor(age / 60)} ساعة`}{!online && " · من غير نت"}
            </button>
          </p>
        );
      })()}

      {/* التاب بيظهر بهدوء (opacity بس عشان الحاجات الثابتة جواه) - the tab fades in (opacity only: fixed children) */}
      <div key={tab} className={`rep-tab-in ${wide && tab === "collect" ? "hidden" : pane(tab)}`}>
      {tab === "home" && options && (
        <FactoryHome wide={wide} options={options} refreshKey={listVersion} waiting={queue.length} box={box} pick={pick} onBox={(b) => (b && pick ? startKind(pick.kind, b, pick.customer) : (setBox(b), setPick(null)))} onNew={startKind} onDetails={openDetails} onWaiting={() => setTab("today")} />
      )}
      {tab === "customers" && factoryOptions && (
        <MyCustomers key={customerQuery ?? ""} initialQuery={customerQuery ?? ""} options={factoryOptions} setCustomers={setCustomers} onToast={(text, tone = "ok", action) => setToast({ text, tone, action })} version={people} />
      )}
      {tab === "new" &&
        (options ? (
          <>
            {factory && (
              <div className={`mb-3 flex items-center gap-2 ${wide ? "" : "flex-wrap"}`}>
                <button type="button" onClick={() => (saved ? leaveInvoice() : toBox())} aria-label="ارجع لقايمة المخزن" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-card/80 text-gray-200">
                  <ArrowRight size={20} />
                </button>
                <h1 data-kind={draft.kind ?? "packets"} className={`text-[22px] font-black ${draft.kind === "sacks" ? "text-emerald-300" : "text-brandOrange"}`}>{draft.kind === "sacks" ? "🛍️ فاتورة شكاير" : "📦 فاتورة باكتات"}</h1>
                {/* المخزن ثابت جوه الفاتورة، والتغيير من الرئيسية - the warehouse is fixed inside an invoice; switch from home */}
                <span data-source={draft.source ?? "main"} className={`whitespace-nowrap rounded-full border px-3 py-1 text-[14px] font-extrabold ${draft.source === "retail" ? "border-sky-400/60 bg-sky-400/10 text-sky-300" : "border-violet-400/60 bg-violet-400/10 text-violet-300"}`}>{SOURCE_TEXT[draft.source ?? "main"]}</span>
              </div>
            )}
            {editing && (
              <div className="mb-3 flex items-center gap-2 rounded-2xl border border-brandBlue/60 bg-brandBlue/10 px-3 py-2">
                <p className="flex-1 text-[15px] font-extrabold text-sky-300">✏️ بتعدّل فاتورة مستنية — {editing.receipt.customerName}. «حفظ» = تتبعت</p>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setDraft(emptyDraft());
                    setSaveError(null);
                    setTab("today");
                  }}
                  className="rounded-xl border border-cardBorder px-3 py-1.5 text-[14px] font-bold text-gray-200"
                >
                  إلغاء التعديل
                </button>
              </div>
            )}
            <InvoiceForm
              wide={wide}
              lift={wide && !editing}
              options={saved?.options ?? options}
              priceDate={saved?.priceDate ?? priceDateAt(clock)}
              draft={draft}
              setDraft={(d) => {
                setDraft(d);
                setSaveError(null); // الرسالة كانت على الفاتورة قبل التغيير ده - the message was about the invoice before this change
              }}
              balance={draft.customer ? balance : undefined}
              onSave={() => save(false)}
              saving={saving}
              error={saveError}
              saved={saved?.receipt ?? null}
              printing={printing}
              printError={printError}
              onPrint={printSaved}
              onFinish={leaveInvoice}
              onSettings={() => setTab("settings")}
            />
          </>
        ) : (
          <p className="py-16 text-center text-gray-400">{optionsError ? "مش قادر يجيب الأصناف دلوقتي — اضغط 🔄 تحديث" : "جاري التحميل…"}</p>
        ))}
      {/* 🚚 طلبات التحميل (طلب بس، الإدارة بتعتمد) - load requests (a request only; the office approves) */}
      {tab === "loads" && !factory && <MyLoads options={options} refreshKey={loadsVersion} onVanChanged={loadOptions} />}
      {tab === "transfers" && !factory && (
        <MyTransfers
          options={options}
          list={transfers}
          onReload={loadTransfers}
          onSubmitted={(id) => setTransfers((ts) => ts?.map((t) => (t.id === id ? { ...t, status: "submitted_by_rep" } : t)) ?? ts)}
        />
      )}
      {tab === "today" && (
        <MyInvoices
          options={options}
          queue={queue}
          refreshKey={listVersion}
          onReprint={(r) => setReceipt({ r, auto: true })}
          onDetails={openDetails}
          onSettings={() => setTab("settings")}
          onSend={(uuid) => flush({ only: uuid })}
          onEdit={(q) => {
            if (!options || printing) return;
            finishInvoice(); // اللي اتحفظت قبلها خلصت - the one saved before it is done
            setEditing(q);
            setDraft(draftFromQueued(q, options));
            setSaveError(q.status === "failed" ? q.error ?? null : null);
            setTab("new");
          }}
          onDelete={setDeleting}
          onAddTo={addToInvoice}
        />
      )}
      {tab === "profile" && customerQuery !== null && options && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setCustomerQuery(null)} className="flex items-center gap-2 self-start rounded-full border border-white/10 bg-card/80 py-2 ps-3 pe-4 text-[16px] font-extrabold text-gray-100">
            <ArrowRight size={20} /> 👥 عملائي <span className="font-numbers text-gray-400">({options.customers.length})</span>
          </button>
          <MyCustomers
            key={customerQuery}
            initialQuery={customerQuery}
            options={options}
            setCustomers={setCustomers}
            onToast={(text, tone = "ok", action) => setToast({ text, tone, action })}
            version={people}
          />
        </div>
      )}
      {tab === "profile" && customerQuery === null && tile && options && (
        <CustomerTile key={`${tile.id}|${tile.month}`} tile={tile.id} month={tile.month} monthLabel={tile.monthLabel} version={people} onBack={() => setTile(null)} />
      )}
      {/* البروفايل بيفضل موجود (مستخبي) تحت صفحة عملائي عشان الرجوع ميحملش تاني - stays mounted (hidden) under the sub-page */}
      {tab === "profile" && (
        <div className={customerQuery !== null || tile ? "hidden" : ""}>
          <MyProfile
            photo={repPhoto}
            onEditPhoto={opener && !factory ? undefined : () => setSheet(true)}
            customersCount={options?.customers.length ?? null}
            onOpenCustomers={(name = "") => (setCustomerQuery(name), factory && setTab("customers"))}
            onOpenTile={(id, month, monthLabel) => (setTile({ id, month, monthLabel }), window.scrollTo(0, 0))}
            version={people}
            treasury={factory ? null : <TreasuryCard data={treasury.data} error={treasury.error} onReload={treasury.load} />}
          />
        </div>
      )}
      {tab === "settings" && factory && options && <FactorySettings options={options} />}
      {tab === "settings" && !factory && options && <PrinterSettings rep={options.rep} companyName={options.companyName} thanks={options.thanks} />}
      </div>
      {/* 💵 تحصيل (من غير بيع): برّه التاب المتغير عشان التحصيل اللي مفتوح ميضيعش لما يروح تاب تاني (مستخبي بس)
          A collection (no sale): outside the keyed tab so an open collection survives a tab switch (only hidden) */}
      {options ? (
        <div className={tab === "collect" ? `rep-tab-in ${pane("collect")}` : "hidden"}>
          <Collect
            options={options}
            onBusy={setCollectBusy}
            preset={collectFor}
            onSettings={() => setTab("settings")}
            onDetails={openDetails}
            onPrint={factory ? printThermal : undefined}
            refreshKey={listVersion}
            onSaved={() => {
              setListVersion((v) => v + 1);
              loadTransfers();
              treasury.load();
            }}
          />
        </div>
      ) : (
        tab === "collect" && <p className="py-16 text-center text-gray-400">{optionsError ? "مش قادر يجيب العملاء دلوقتي — اضغط 🔄 تحديث" : "جاري التحميل…"}</p>
      )}
      {card && options && (
        <CustomerCard
          key={`${card.id}|${card.mode}`}
          target={card}
          mode={card.mode}
          options={options}
          onClose={() => setCard(null)}
          onInvoice={invoiceFor}
          onCollect={collectFrom}
          onChanged={(c) => (setCustomers((l) => l.map((x) => (x.id === c.id ? { ...x, ...c } : x))), setPeople((n) => n + 1))}
          onRemoved={(id) => (setCustomers((l) => l.filter((x) => x.id !== id)), setPeople((n) => n + 1))}
          onRestored={(c) => (setCustomers((l) => (l.some((x) => x.id === c.id) ? l : [c, ...l])), setPeople((n) => n + 1))}
          onToast={(text, tone, action) => setToast({ text, tone, action })}
        />
      )}
      {toast && (
        <div role="status" className={`fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 z-[60] w-[min(92vw,420px)] -translate-x-1/2 rounded-2xl border bg-card px-4 py-3 text-center text-[16px] font-extrabold shadow-2xl ${toast.tone === "err" ? "border-statusRed/60 text-statusRed" : "border-statusGreen/50 text-statusGreen"}`}>
          {toast.text}
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.run();
                setToast(null);
              }}
              className="ms-3 rounded-xl border border-cardBorder bg-background/70 px-3 py-1 text-[15px] font-extrabold text-white"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}

      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-[460px] rounded-2xl border border-statusRed/60 bg-card p-5 flex flex-col gap-4">
            <p className="text-[19px] font-extrabold text-white">🗑️ تمسح الفاتورة دي؟</p>
            <p className="text-[17px] text-gray-200">
              {deleting.receipt.customerName} — <b className="font-numbers">{money(deleting.receipt.total)}</b> ج.م
              <br />
              <span className="text-[15px] text-gray-400">لسه متبعتتش لـ ERPNext، وهتتمسح من الموبايل خالص ومش هتتبعت.</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="h-14 rounded-2xl border border-cardBorder text-[18px] font-bold text-gray-200">
                لأ
              </button>
              <button
                type="button"
                onClick={async () => {
                  const d = deleting;
                  setDeleting(null);
                  await dropQueued(d.uuid);
                  if (saved?.uuid === d.uuid) finishInvoice();
                  if (editing?.uuid === d.uuid) {
                    setEditing(null);
                    setDraft(emptyDraft());
                  }
                  await refreshQueue();
                  setToast({ text: "🗑️ الفاتورة اتمسحت", tone: "ok" });
                }}
                className="h-14 rounded-2xl bg-statusRed text-white text-[18px] font-extrabold"
              >
                أيوه، امسحها
              </button>
            </div>
          </div>
        </div>
      )}
      {duplicate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-[460px] rounded-2xl border border-statusAmber/60 bg-card p-5 flex flex-col gap-4">
            <p className="text-[19px] font-extrabold text-white">⚠ فاتورة شبهها</p>
            <p className="text-[17px] text-gray-200">{duplicate.message}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDuplicate(null)} className="h-14 rounded-2xl border border-cardBorder text-[18px] font-bold text-gray-200">
                لأ
              </button>
              <button
                type="button"
                onClick={() => {
                  const again = duplicate.uuid;
                  setDuplicate(null);
                  save(true, again);
                }}
                className="h-14 rounded-2xl bg-statusAmber text-black text-[18px] font-extrabold"
              >
                أيوه، جديدة
              </button>
            </div>
          </div>
        </div>
      )}
      {receipt && factory && <FactoryReceipt receipt={receipt.r} invoice={receipt.invoice ?? null} onClose={() => setReceipt(null)} onError={(text) => setToast({ text, tone: "err" })} onSettings={() => (setReceipt(null), setTab("settings"))} />}
      {receipt && !factory && <ReceiptSheet receipt={receipt.r} autoPrint={receipt.auto} details={!!receipt.details} invoice={receipt.invoice ?? null} onClose={() => setReceipt(null)} onSettings={() => (setReceipt(null), setTab("settings"))} />}
    </RepShell>
    </CardContext.Provider>
  );
}
