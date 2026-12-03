"use client";

// تطبيق فواتير المناديب: "فاتورة جديدة" / "فواتيري النهارده" / "الإعدادات". الأصناف والعملاء بيتحفظوا على الموبايل
// (عشان يقدر يعمل فاتورة من غير نت)، والفاتورة اللي ERPNext ما ردش عليها بتستنى في الطابور وتتطبع "مؤقتة"
// The rep app: new invoice / today's invoices / settings. Items and customers are kept on the phone (so an invoice can
// be made offline); an invoice ERPNext didn't answer waits in the queue and prints as "مؤقتة"
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, LogOut, RefreshCw, Settings, X } from "lucide-react";
import RepShell from "./RepShell";
import { RepCustomer, RepInvoiceHit, RepOptions, RepReceipt, RepToday } from "@/lib/rep-types";
import MyCustomers from "./MyCustomers";
import { dropQueued, flushQueue, newUuid, putQueued, QueuedInvoice, queued } from "@/lib/rep-queue";
import InvoiceForm, { Draft, emptyDraft, methodText, reasonOf, totalsOf } from "./InvoiceForm";
import { PrinterSettings, ReceiptSheet } from "./Printing";
import MyProfile from "./MyProfile";
import RepAvatar from "../RepAvatar";
import { fetchProfile, forgetProfiles, money, repFetch, RepFetchError, withRecentEdits } from "./api";

const OPTIONS_KEY = "elsafwa:rep:options";
type Tab = "new" | "today" | "settings" | "profile";
type InstallEvent = Event & { prompt: () => Promise<void> };

const nowCairo = () => {
  const d = new Date();
  return {
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d),
    time: new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d),
  };
};

// 🔎 فواتيري القديمة: بالتاريخ (من / لحد) واسم العميل أو رقم الفاتورة، وكل واحدة «🖨️ إعادة طباعة» (نسخة)
// My older invoices: by date (from / to) and customer name or invoice number; each with a reprint (marked "نسخة")
function OldInvoices({ onReprint }: { onReprint: (r: RepReceipt) => void }) {
  const today = nowCairo().date;
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(weekAgo);
  const [to, setTo] = useState(today);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<RepInvoiceHit[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = async () => {
    setBusy("search");
    setError(null);
    try {
      const p = new URLSearchParams({ from, to, q: q.trim() });
      setHits((await repFetch<{ invoices: RepInvoiceHit[] }>(`/api/rep/invoices?${p}`)).invoices);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const reprint = async (name: string) => {
    setBusy(name);
    try {
      onReprint((await repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(name)}`)).receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const field = "h-12 w-full rounded-xl border border-cardBorder bg-background/60 px-3 text-[16px] text-white outline-none focus:border-brandOrange";
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-cardBorder bg-card/80 p-4">
      <p className="text-[18px] font-extrabold text-white">🔎 فواتير قديمة</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-400">
          من
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={`${field} font-numbers`} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-400">
          لحد
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={`${field} font-numbers`} />
        </label>
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && search()}
        placeholder="اسم العميل أو رقم الفاتورة (اختياري)"
        className={field}
      />
      <button type="button" disabled={busy === "search"} onClick={search} className="h-12 rounded-xl bg-brandBlue/90 text-[17px] font-extrabold text-white disabled:opacity-50">
        {busy === "search" ? "بيدوّر…" : "🔎 دوّر"}
      </button>
      {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
      {hits?.length === 0 && <p className="py-3 text-center text-gray-500">مفيش فواتير بالبحث ده</p>}
      {hits?.map((inv) => (
        <div key={inv.name} className={`flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2 ${inv.cancelled ? "opacity-50" : ""}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] font-bold text-white">{inv.customerName}</p>
            <p dir="ltr" className="text-end font-numbers text-[12px] text-gray-400">
              {inv.name} · {inv.date} {inv.time}
            </p>
          </div>
          <span className="font-numbers text-[16px] font-extrabold text-white">{money(inv.total)}</span>
          {inv.cancelled ? (
            <span className="text-[13px] font-bold text-statusRed">ملغية</span>
          ) : (
            <button type="button" disabled={busy === inv.name} onClick={() => reprint(inv.name)} className="h-10 shrink-0 rounded-lg border border-cardBorder px-2.5 text-[14px] font-bold text-gray-100 disabled:opacity-50">
              🖨️ إعادة طباعة
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function TodayTab({ queue, onReprint, onRetry, onDrop }: { queue: QueuedInvoice[]; onReprint: (r: RepReceipt) => void; onRetry: () => void; onDrop: (uuid: string) => void }) {
  const [data, setData] = useState<RepToday | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await repFetch<RepToday>("/api/rep/today"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const reprint = async (name: string) => {
    setBusy(name);
    try {
      onReprint((await repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(name)}`)).receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const cancel = async (name: string) => {
    setBusy(name);
    try {
      await repFetch("/api/rep/cancel", { json: { name } });
      setAsking(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };

  const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";
  return (
    <div className="flex flex-col gap-3">
      {queue.length > 0 && (
        <div className={`${card} border-statusAmber/50 flex flex-col gap-2`}>
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[18px] font-extrabold text-statusAmber">⏳ مستنية تتبعت ({queue.length})</p>
            <button type="button" onClick={onRetry} className="rounded-xl border border-cardBorder px-3 py-1.5 text-[15px] font-bold text-gray-200">
              ابعت دلوقتي
            </button>
          </div>
          {queue.map((q) => (
            <div key={q.uuid} className="rounded-xl bg-background/60 px-3 py-2 flex flex-col gap-1">
              <p className="flex justify-between gap-2 text-[16px] text-white">
                <span className="truncate font-bold">{q.receipt.customerName}</span>
                <span className="font-numbers">{money(q.receipt.total)}</span>
              </p>
              {q.status === "failed" ? (
                <p className="text-[14px] text-statusRed">
                  ⚠ ERPNext رفضها: {q.error}{" "}
                  <button type="button" onClick={() => onDrop(q.uuid)} className="underline underline-offset-2 font-bold">
                    امسحها
                  </button>
                </p>
              ) : (
                <p className="text-[14px] text-gray-400">هتتبعت لوحدها أول ما ERPNext يرد</p>
              )}
              <button type="button" onClick={() => onReprint(q.receipt)} className="self-start text-[14px] font-bold text-brandOrange underline underline-offset-2">
                اطبع المؤقتة تاني
              </button>
            </div>
          ))}
        </div>
      )}
      {data && (
        <div className={`${card} grid grid-cols-2 gap-2 text-center`}>
          <div>
            <p className="text-[14px] text-gray-400">فواتير</p>
            <p className="font-numbers text-[26px] font-extrabold text-white">{data.totals.count}</p>
          </div>
          <div>
            <p className="text-[14px] text-gray-400">الإجمالي</p>
            <p className="font-numbers text-[26px] font-extrabold text-brandOrange">{money(data.totals.total)}</p>
          </div>
          <div>
            <p className="text-[14px] text-gray-400">اتحصّل</p>
            <p className="font-numbers text-[22px] font-extrabold text-statusGreen">{money(data.totals.paid)}</p>
          </div>
          <div>
            <p className="text-[14px] text-gray-400">آجل</p>
            <p className="font-numbers text-[22px] font-extrabold text-statusAmber">{money(data.totals.remaining)}</p>
          </div>
        </div>
      )}
      {error && <p className="text-center text-[16px] font-bold text-statusRed">{error}</p>}
      {!data && !error && <p className="py-8 text-center text-gray-500">جاري التحميل…</p>}
      {data?.invoices.length === 0 && <p className="py-8 text-center text-gray-500">لسه مفيش فواتير النهارده</p>}
      {data?.invoices.map((inv) => (
        <div key={inv.name} className={`${card} flex flex-col gap-2 ${inv.cancelled ? "opacity-50" : ""}`}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[18px] font-extrabold text-white">{inv.customerName}</p>
              <p dir="ltr" className="text-end font-numbers text-[13px] text-gray-400">
                {inv.name} · {inv.time}
              </p>
            </div>
            <div className="text-end">
              <p className="font-numbers text-[20px] font-extrabold text-white">{money(inv.total)}</p>
              {inv.remaining > 0 && <p className="font-numbers text-[14px] text-statusAmber">باقي {money(inv.remaining)}</p>}
            </div>
          </div>
          {inv.cancelled ? (
            <p className="text-[15px] font-bold text-statusRed">ملغية</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy === inv.name} onClick={() => reprint(inv.name)} className="h-11 flex-1 rounded-xl border border-cardBorder bg-background/60 text-[16px] font-bold text-gray-100">
                🖨️ إعادة طباعة
              </button>
              {inv.cancelRequested ? (
                <span className="h-11 flex-1 rounded-xl bg-statusAmber/10 text-[15px] font-bold text-statusAmber flex items-center justify-center">طلب الإلغاء اتبعت</span>
              ) : asking === inv.name ? (
                <button type="button" disabled={busy === inv.name} onClick={() => cancel(inv.name)} className="h-11 flex-1 rounded-xl bg-statusRed text-[16px] font-extrabold text-white">
                  متأكد؟ ابعت الطلب
                </button>
              ) : (
                <button type="button" onClick={() => setAsking(inv.name)} className="h-11 flex-1 rounded-xl border border-statusRed/50 text-[16px] font-bold text-statusRed">
                  طلب إلغاء
                </button>
              )}
            </div>
          )}
        </div>
      ))}
      <OldInvoices onReprint={onReprint} />
    </div>
  );
}

export default function RepApp() {
  const [tab, setTab] = useState<Tab>("new");
  const [options, setOptions] = useState<RepOptions | null>(null);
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
  const [receipt, setReceipt] = useState<{ r: RepReceipt; auto: boolean } | null>(null);
  const [queue, setQueue] = useState<QueuedInvoice[]>([]);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  // شريط "ضيف التطبيق" اتقفل؟ (بيتفتكر على الموبايل) - the install banner dismissed? (remembered on the phone)
  const [installHidden, setInstallHidden] = useState(true);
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
    }
  }, []);
  const refreshQueue = useCallback(async () => setQueue(await queued()), []);
  const flush = useCallback(async () => {
    const r = await flushQueue();
    await refreshQueue();
    if (r.sent > 0) loadOptions();
  }, [refreshQueue, loadOptions]);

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
    refreshQueue().then(flush);
    setOnline(navigator.onLine);
    const onNet = () => setOnline(navigator.onLine);
    window.addEventListener("offline", onNet);
    window.addEventListener("online", onNet);
    const tick = setInterval(() => setClock(Date.now()), 60_000);
    navigator.serviceWorker?.register("/rep-sw.js", { scope: "/rep" }).catch(() => {});
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    const onOnline = () => flush();
    // تحديث في الخلفية: كل 5 دقايق ولما التطبيق يرجع قدامه - background refresh: every 5 min and when the app comes back
    const onVisible = () => document.visibilityState === "visible" && loadOptions();
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(flush, 30_000);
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
    setOptions((o) => (o ? { ...o, products: o.products.map((p) => ({ ...p, stock: Math.max(0, p.stock - (cart[p.code] ?? 0)) })) } : o));

  const save = async (confirmDuplicate = false, uuid?: string) => {
    if (!options || !draft.customer) return;
    const t = totalsOf(draft, options.products, options);
    const request = {
      uuid: uuid ?? newUuid(),
      customer: draft.customer.id,
      items: t.lines.map((l) => ({ code: l.code, qty: l.qty })),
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
      managerPin: draft.managerPin || null,
      confirmDuplicate,
      createdAt: new Date().toISOString(),
    };
    setSaving(true);
    setSaveError(null);
    try {
      const r = await repFetch<{ receipt: RepReceipt; existing: boolean }>("/api/rep/invoice", { json: request });
      takeStock(draft.cart);
      setReceipt({ r: r.receipt, auto: true });
      setDraft(emptyDraft());
      setBalance(undefined);
      loadOptions();
    } catch (e) {
      if (e instanceof RepFetchError && e.status === 409 && typeof e.body.duplicate === "string") {
        setDuplicate({ message: e.message, uuid: request.uuid });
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
          customerName: draft.customer.name,
          customerAddress: draft.customer.address ?? draft.customer.area ?? null,
          items: t.lines.map((l) => ({ name: l.name, qty: l.qty, rate: l.rate, amount: l.amount })),
          subtotal: t.subtotal,
          discount: t.discount,
          discountReason: t.discount > 0 ? reasonOf(draft) || null : null,
          total: t.total,
          paid: t.paid,
          remaining: t.remaining,
          paymentMethod: t.parts.map((p) => methodText(options, p.method, p.target, p.ref)).filter(Boolean).join(" + ") || null,
          paymentNumbers: t.parts.flatMap((p) => (p.method !== "cash" ? options.payTargets[p.method].find((w) => w.id === p.target)?.numbers ?? [] : [])),
          payments: t.parts.map((p) => ({
            text: methodText(options, p.method, p.target, p.ref) ?? "",
            amount: p.amount,
            numbers: p.method !== "cash" ? options.payTargets[p.method].find((w) => w.id === p.target)?.numbers ?? [] : [],
          })),
          previousBalance: typeof balance === "number" ? balance : null,
          newBalance: typeof balance === "number" ? Math.round((balance + t.remaining) * 100) / 100 : null,
          companyName: options.companyName,
          thanks: options.thanks,
        };
        await putQueued({ uuid: request.uuid, request: { ...request, confirmDuplicate: true }, receipt: temp, status: "waiting", tries: 0, createdAt: request.createdAt });
        await refreshQueue();
        takeStock(draft.cart);
        setReceipt({ r: temp, auto: true });
        setDraft(emptyDraft());
        setBalance(undefined);
      } else {
        setSaveError(e instanceof Error ? e.message : "حصلت مشكلة");
        if (e instanceof RepFetchError && e.status === 409) loadOptions();
      }
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    // عملائه متفضلش على الموبايل لمندوب تاني - his customers never stay on the phone for another rep
    try {
      window.localStorage.removeItem(OPTIONS_KEY);
      forgetProfiles();
    } catch {}
    await fetch("/api/rep/login", { method: "DELETE" }).catch(() => {});
    window.location.reload();
  };

  // يمين ← شمال (RTL). ⚙️ الإعدادات بقت زرار فوق - right → left (RTL); settings moved to a top button
  const tabs: [Tab, string, string][] = [
    ["profile", "👤", "بروفايلي"],
    ["new", "🧾", "فاتورة جديدة"],
    ["today", "📋", "فواتيري النهارده"],
  ];
  const iconBtn = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-card/80 text-gray-300 active:scale-95 transition-transform";

  return (
    <RepShell>
      <header className="flex items-center gap-2 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/rep/logo-round.png" alt="" className="h-9 w-9 shrink-0 rounded-full" />
        {/* اسمه وصورته بيفتحوا 👤 بروفايلي - his name and photo open My profile */}
        <button type="button" onClick={() => options && (setCustomerQuery(null), setTab("profile"))} className="flex min-w-0 flex-1 items-center gap-2 text-start" aria-label="بروفايلي">
          {options && <RepAvatar id={options.rep.id} name={options.rep.name} color={options.rep.color ?? "#FF7A00"} size={44} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[18px] font-extrabold leading-tight text-white">{options?.rep.name ?? "فواتير المناديب"}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-gray-400">
              {options?.rep.route && (
                <span className="shrink-0 whitespace-nowrap rounded-md border px-1 text-[11px] font-black leading-[17px]" style={{ color: options.rep.color, borderColor: `${options.rep.color}99`, background: `${options.rep.color}22` }}>
                  {options.rep.route}
                </span>
              )}
              <span className="truncate">{options ? `🚚 ${options.rep.van}` : "…"}</span>
            </span>
          </span>
        </button>
        {queue.length > 0 && (
          <button type="button" onClick={() => setTab("today")} className="rounded-full bg-statusAmber/15 px-2.5 py-1 text-[13px] font-bold text-statusAmber">
            ⏳ {queue.length}
          </button>
        )}
        <button type="button" onClick={() => (setCustomerQuery(null), setTab("settings"))} className={`${iconBtn} ${tab === "settings" ? "!border-brandOrange !text-brandOrange" : ""}`} aria-label="الإعدادات" title="الإعدادات">
          <Settings size={20} />
        </button>
        <button type="button" onClick={loadOptions} className={iconBtn} aria-label="تحديث" title="تحديث">
          <RefreshCw size={20} />
        </button>
        <button type="button" onClick={logout} className={iconBtn} aria-label="خروج" title="خروج">
          <LogOut size={20} />
        </button>
      </header>
      {install && !installHidden && (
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
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:sticky md:top-0 md:-mx-4 md:mb-4 md:border-t-0 md:border-b md:pb-0">
        <div className="mx-auto grid h-[68px] max-w-[560px] grid-cols-3 px-2">
          {tabs.map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => (setCustomerQuery(null), setTab(id))}
              className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${tab === id ? "text-brandOrange" : "text-gray-400"}`}
            >
              <span className={`text-[22px] leading-none transition-transform duration-200 ${tab === id ? "scale-110" : "opacity-80"}`}>{icon}</span>
              <span className="text-[12px] font-extrabold leading-tight">{label}</span>
              <span className={`rep-tab-line absolute bottom-1 h-[3px] rounded-full bg-brandOrange transition-all duration-300 md:bottom-0 ${tab === id ? "w-10 opacity-100" : "w-0 opacity-0"}`} />
            </button>
          ))}
        </div>
      </nav>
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
      <div key={tab} className="rep-tab-in">
      {tab === "new" &&
        (options ? (
          <InvoiceForm options={options} draft={draft} setDraft={setDraft} balance={draft.customer ? balance : undefined} onSave={() => save(false)} saving={saving} error={saveError} />
        ) : (
          <p className="py-16 text-center text-gray-500">{optionsError ? "مش قادر يجيب الأصناف دلوقتي — اضغط 🔄 تحديث" : "جاري التحميل…"}</p>
        ))}
      {tab === "today" && (
        <TodayTab
          queue={queue}
          onReprint={(r) => setReceipt({ r, auto: false })}
          onRetry={flush}
          onDrop={async (uuid) => {
            await dropQueued(uuid);
            await refreshQueue();
          }}
        />
      )}
      {tab === "profile" && customerQuery !== null && options && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setCustomerQuery(null)} className="flex items-center gap-2 self-start rounded-full border border-white/10 bg-card/80 py-2 ps-3 pe-4 text-[16px] font-extrabold text-gray-100">
            <ArrowRight size={20} /> 👥 عملائي <span className="font-numbers text-gray-400">({options.customers.length})</span>
          </button>
          <MyCustomers key={customerQuery} initialQuery={customerQuery} options={options} setCustomers={setCustomers} onToast={(text, tone = "ok", action) => setToast({ text, tone, action })} />
        </div>
      )}
      {/* البروفايل بيفضل موجود (مستخبي) تحت صفحة عملائي عشان الرجوع ميحملش تاني - stays mounted (hidden) under the sub-page */}
      {tab === "profile" && (
        <div className={customerQuery !== null ? "hidden" : ""}>
          <MyProfile customersCount={options?.customers.length ?? null} onOpenCustomers={(name = "") => setCustomerQuery(name)} />
        </div>
      )}
      {tab === "settings" && options && <PrinterSettings rep={options.rep} companyName={options.companyName} thanks={options.thanks} />}
      </div>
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
      {receipt && <ReceiptSheet receipt={receipt.r} autoPrint={receipt.auto} onClose={() => setReceipt(null)} onSettings={() => (setReceipt(null), setTab("settings"))} />}
    </RepShell>
  );
}
