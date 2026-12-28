"use client";

// 💵 "تحصيل": فلوس من عميل على مديونيته من غير بيع. العميل من خطه بس (اللي عليهم فلوس الأول بمديونيتهم، ومفيش عميل جديد)،
// المديونية الحالية من ERPNext، المبلغ (كيبورد + "كل المديونية" / "النص") ومش أكتر من المديونية، طريقة الدفع (فلوس دخلت بس:
// نقدي / فودافون كاش / انستاباي أو تقسيم منهم — مفيش تحويل مستني ولا آجل)، ملاحظة، وبعدين «💾 حفظ التحصيل» لوحده ← طباعة / من غير
// ورق. نفس الـ uuid لحد ما يخلص: الضغط مرتين أو الإعادة عمرها ما بتسجل مرتين (والسيرفر بيشيك كل حاجة تاني)
// "تحصيل": money from a customer against his debt, no sale. Route customers only (debtors first with their debt, no new
// customer), the live ERPNext debt, the amount (keypad + "all" / "half") never above the debt, the method (money received
// only: cash / Vodafone Cash / InstaPay or a split of them — no pending transfer, no credit), a note, then «💾 حفظ التحصيل»
// alone → print / paperless. One uuid until done: a double tap or a retry never records twice (the server re-checks all)
import { useEffect, useMemo, useRef, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { Check, Search, X } from "lucide-react";
import Keypad from "../operator/Keypad";
import type { RepCustomer, RepOptions, RepPayTarget, RepReceipt } from "@/lib/rep-types";
import { newUuid } from "@/lib/rep-queue";
import { loadPrintSettings } from "@/lib/factory-print";
import { printErrorText, printReceiptAsking, connectPrinterEarly, needsBluefy } from "@/lib/rep-print";
import { money, repFetch, RepFetchError } from "./api";
import PrinterBar from "./PrinterBar";
import { CollectionHistory } from "./MyInvoices";
import { showActions, showMissing } from "./scrollTo";

type Method = "cash" | "vodafone" | "instapay";
type Mode = Method | "part";
type Part = { method: Method; target: string | null; amount: string; ref: string };
const LABEL: Record<Method, string> = { cash: "💵 نقدي", vodafone: "📱 فودافون كاش", instapay: "🏦 انستاباي" };
const emptyPart = (method: Method = "cash"): Part => ({ method, target: null, amount: "", ref: "" });
const r2 = (n: number) => Math.round(n * 100) / 100;
// أرقام عربي ← إنجليزي، ونقطة عشرية واحدة - Arabic digits → Latin, one decimal point
const digits = (t: string) =>
  t
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٫,]/g, ".")
    .replace(/[^\d.]/g, "")
    .replace(/(\..*)\./g, "$1")
    .slice(0, 9);
const amountOf = (t: string) => r2(Math.max(0, Number(digits(t)) || 0));
const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "").toLowerCase();

// المبلغ: رقم كبير (بيتكتب بالكيبورد أو بكيبورد الموبايل، عربي أو إنجليزي) - the amount: typed with the pad or the phone keyboard
function AmountField({ value, onChange, open, onToggle, label, big = false }: { value: string; onChange: (v: string) => void; open: boolean; onToggle: () => void; label: string; big?: boolean }) {
  return (
    <>
      <label className={`flex items-center gap-2 rounded-2xl border bg-background/60 px-3 ${open ? "border-brandOrange" : "border-cardBorder"} ${big ? "h-16" : "h-12"}`}>
        <span className="shrink-0 text-[15px] text-gray-300">{label}</span>
        <input
          value={value}
          onChange={(e) => onChange(digits(e.target.value))}
          onFocus={() => !open && onToggle()}
          inputMode="decimal"
          placeholder="0"
          dir="ltr"
          className={`min-w-0 flex-1 bg-transparent text-end font-numbers font-extrabold text-white outline-none ${big ? "text-[30px]" : "text-[22px]"}`}
        />
        <span className="shrink-0 text-[15px] font-bold text-gray-400">ج.م</span>
      </label>
      {open && <Keypad compact value={value.replace(/\..*$/, "")} maxLength={7} onChange={onChange} />}
    </>
  );
}

// اختيار العميل: عملاء خطه بس، اللي عليهم فلوس الأول (الأكبر الأول) بالمديونية - route customers only, debtors first
function Picker({ options, balances, onPick, onClose }: { options: RepOptions; balances: Record<string, number> | null; onPick: (c: RepCustomer) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  // 🏭 المصنع: من غير بحث = عملاءه بس؛ البحث بيلاقي الكل - the factory: its own customers until a search, which finds everyone
  const factory = !!options.rep.factory;
  const mine = useMemo(() => (factory ? options.customers.filter((c) => c.own) : options.customers), [factory, options.customers]);
  const list = useMemo(() => {
    const key = norm(q);
    const hits = key
      ? options.customers.filter((c) => norm(c.name).includes(key) || norm(c.id).includes(key) || (c.phone ?? "").includes(q.trim()) || norm(c.address ?? c.area ?? "").includes(key))
      : mine;
    const owe = (c: RepCustomer) => balances?.[c.id] ?? 0;
    return [...hits].sort((a, b) => owe(b) - owe(a)).slice(0, key ? 80 : 120);
  }, [q, options.customers, mine, balances]);
  const debtors = balances ? mine.filter((c) => (balances[c.id] ?? 0) > 0).length : null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 min-h-0 flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">💵 تحصيل من مين؟</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>
        <label className="flex h-14 items-center gap-2 rounded-2xl border border-cardBorder bg-card px-4 focus-within:border-brandOrange">
          <Search size={20} className="text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر بالاسم أو الموبايل أو المنطقة" className="flex-1 bg-transparent text-[18px] text-white outline-none" autoFocus />
        </label>
        <p className="text-[14px] font-bold text-gray-400">
          {balances === null ? "بيجيب المديونيات…" : `عليهم فلوس: ${debtors} عميل — الأكبر الأول`}
        </p>
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pb-4">
          {list.length === 0 && <p className="py-6 text-center text-gray-400">مفيش عميل بالاسم ده في قايمتك</p>}
          {list.map((c) => {
            const owe = balances?.[c.id] ?? 0;
            return (
              <button key={c.id} type="button" onClick={() => onPick(c)} className="flex w-full items-center gap-3 rounded-xl border border-cardBorder bg-card/80 px-4 py-3 text-start active:bg-white/10">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[18px] font-bold text-white">{c.name}</span>
                  {(c.address || c.area) && <span className="line-clamp-1 text-[14px] text-gray-400">📍 {c.address ?? c.area}</span>}
                  {c.phone && <span dir="ltr" className="block text-end font-numbers text-[14px] text-gray-400">{c.phone}</span>}
                </span>
                {owe > 0 && (
                  <span className="shrink-0 text-end">
                    <span className="block font-numbers text-[18px] font-extrabold text-statusRed">{money(owe)}</span>
                    <span className="block text-[12px] text-gray-400">مديونية</span>
                  </span>
                )}
              </button>
            );
          })}
          {!q.trim() && options.customers.length > list.length && <p className="pt-2 text-center text-[14px] text-gray-400">اكتب في البحث عشان تلاقي باقي العملاء ({options.customers.length})</p>}
        </div>
      </div>
    </div>
  );
}

export default function Collect({ options, onSaved, onSettings, onBusy, preset, onDetails, refreshKey = 0, onPrint }: {
  onPrint?: (r: RepReceipt) => Promise<void>; // 🏭 المصنع: طباعة المتصفح بدل البلوتوث - the factory: browser printing instead of Bluetooth
  options: RepOptions;
  onDetails?: (r: RepReceipt, invoice: string | null) => void; // 📜 تحصيلاتي: التفاصيل على الشاشة - my collections: details on screen
  refreshKey?: number;
  onSaved: () => void;
  onSettings: () => void;
  onBusy?: (busy: boolean) => void;
  preset?: { customer: RepCustomer; at: number } | null; // 👥 من لوحة العميل: افتح على العميل ده - from the customer sheet: open on him
}) {
  const [uuid, setUuid] = useState(newUuid);
  const [customer, setCustomer] = useState<RepCustomer | null>(null);
  const [balance, setBalance] = useState<number | null | undefined>(undefined); // undefined = بيتجاب - loading
  const [balances, setBalances] = useState<Record<string, number> | null>(null);
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<Mode>("cash");
  const [target, setTarget] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [parts, setParts] = useState<Part[]>([emptyPart()]);
  const [note, setNote] = useState("");
  const [discount, setDiscount] = useState(""); // 🏷️ خصم تسوية (اختياري) - an optional settlement discount
  const [pad, setPad] = useState<number | "main" | "disc" | null>("main");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // مش متأكدين إنه اتسجل (مفيش رد): الفورم بيتقفل والحفظ تاني بنفس الـ uuid بس - unsure it was saved: locked, retry with the same uuid only
  const [unsure, setUnsure] = useState(false);
  // السيرفر عمل سجل للتحصيل ده (فشل): أي تعديل = تحصيل جديد (uuid جديد) - the server logged this one (failed): an edit = a new uuid
  const [logged, setLogged] = useState(false);
  const [saved, setSaved] = useState<RepReceipt | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  useEffect(() => onBusy?.(saving || !!saved || unsure || !!customer), [saving, saved, unsure, customer, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);
  const [balTick, setBalTick] = useState(0);
  useRefreshSignal(() => setBalTick((t) => t + 1)); // 🔄 زرار التحديث - the refresh button
  useEffect(() => {
    repFetch<{ balances: Record<string, number> }>("/api/rep/balances")
      .then((r) => setBalances(r.balances))
      .catch(() => setBalances((b) => (balTick ? b : {})));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balTick]);
  // المديونية الحالية (ERPNext) لما العميل يتختار - the live debt once a customer is picked
  const customerId = customer?.id ?? null;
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

  // أي تعديل بعد ما السيرفر سجّل محاولة فاشلة = تحصيل جديد - any edit after a logged failed attempt = a new collection
  const edited = () => {
    setError(null);
    if (logged) {
      setUuid(newUuid());
      setLogged(false);
    }
  };
  const total = amountOf(amount);
  const disc = amountOf(discount);
  const insta = options.payTargets.instapay[0] ?? null;
  const targetsOf = (m: Method): RepPayTarget[] => (m === "cash" ? [options.payTargets.cash] : m === "vodafone" ? options.payTargets.vodafone : insta ? [insta] : []);
  const targetFor = (m: Method, picked: string | null) => (m === "cash" ? null : m === "instapay" ? insta?.id ?? null : picked);
  const payParts = (mode === "part" ? parts : [{ method: mode, target, amount, ref }]).map((p) => ({
    method: p.method,
    target: targetFor(p.method, p.target),
    amount: mode === "part" ? amountOf(p.amount) : total,
    ref: p.ref.trim(),
  }));
  const partsSum = r2(payParts.reduce((s, p) => s + p.amount, 0));
  // ✂️ الباقي للتقسيم (لايف): لازم يبقى 0 عشان الحفظ يتفتح - the rest to split (live): must be 0 for Save to open
  const rest = r2(total - partsSum);
  const splitOpen = mode === "part" && total > 0 && Math.abs(rest) > 0.009;
  const problemOf = (p: (typeof payParts)[number]): string | null => {
    if (p.method === "cash") return options.payTargets.cash.problem ? `خزنة الكاش: ${options.payTargets.cash.problem}` : null;
    const t = targetsOf(p.method).find((x) => x.id === p.target);
    if (!t) return p.method === "instapay" ? "حساب انستاباي مش متظبط — كلم الإدارة" : "اختار محفظة فودافون كاش";
    return t.problem;
  };
  const blocked = (): string | null => {
    if (!customer) return "اختار العميل الأول";
    if (balance === undefined) return "بيجيب المديونية…";
    if (!(total > 0)) return "اكتب مبلغ التحصيل";
    if (typeof balance === "number" && total > balance + 0.009) return "المبلغ أكبر من المديونية";
    if (typeof balance === "number" && total + disc > balance + 0.009) return `التحصيل + خصم التسوية أكبر من المديونية (${money(balance)})`;
    if (typeof balance === "number" && balance <= 0) return "العميل ده ملوش مديونية";
    if (splitOpen) return rest > 0 ? `الباقي للتقسيم ${money(rest)} — وزّعه على الأجزاء` : `الأجزاء أكبر من المبلغ بـ ${money(-rest)} — قلّل جزء`;
    for (const p of payParts.filter((x) => x.amount > 0)) {
      const why = problemOf(p);
      if (why) return why;
    }
    return null;
  };
  const why = blocked();
  const canSave = !why && !saving && !saved;
  const over = typeof balance === "number" && total + disc > balance + 0.009;

  const reset = () => {
    setUuid(newUuid());
    setCustomer(null);
    setBalance(undefined);
    setAmount("");
    setMode("cash");
    setTarget(null);
    setRef("");
    setParts([emptyPart()]);
    setNote("");
    setDiscount("");
    setPad("main");
    setError(null);
    setUnsure(false);
    setLogged(false);
    setSaved(null);
    setPrintError(null);
  };
  // 👥 «تحصيل» من لوحة العميل: تحصيل جديد على العميل ده (إلا لو فيه تحصيل بيتسجل / مش متأكدين منه دلوقتي)
  // «تحصيل» from the customer sheet: a new collection on him (unless one is saving / unsure right now)
  const presetAt = preset?.at ?? 0;
  useEffect(() => {
    if (!preset || savingRef.current || unsure) return;
    reset();
    setCustomer(preset.customer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetAt]);
  const save = async () => {
    if (!customer || savingRef.current || saved) return; // 🔒 ضغطة تانية وهو بيسجل = بتتجاهل - a second tap while saving is ignored
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const r = await repFetch<{ receipt: RepReceipt; existing: boolean }>("/api/rep/collection", {
        json: { uuid, customer: customer.id, amount: total, payments: payParts.filter((p) => p.amount > 0), note: note.trim() || null, ...(disc > 0 ? { discount: disc } : {}) },
        timeoutMs: 20_000,
      });
      setSaved(r.receipt);
      setUnsure(false);
      setPad(null);
      if (onPrint) {
        if (loadPrintSettings().auto) onPrint(r.receipt).catch((err) => setPrintError(err instanceof Error ? err.message : "الطباعة ما فتحتش"));
      } else if (!needsBluefy()) connectPrinterEarly();
      setBalances((b) => (b && customer ? { ...b, [customer.id]: Math.max(0, r2((b[customer.id] ?? 0) - r.receipt.paid - (r.receipt.settlementDiscount ?? 0))) } : b));
      onSaved();
    } catch (e) {
      const status = e instanceof RepFetchError ? e.status : 0;
      // مفيش رد / ERPNext مردش: ممكن يكون اتسجل — نفس الـ uuid بس - no answer: it may be saved — the same uuid only
      if (status === 0 || status === 504 || status === 503 || (e instanceof RepFetchError && e.status === 409 && e.body.busy)) setUnsure(true);
      else if (e instanceof RepFetchError && e.body.retry) setLogged(true);
      if (e instanceof RepFetchError && typeof e.body.balance === "number") setBalance(e.body.balance as number);
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const print = async () => {
    if (!saved || printing) return;
    setPrinting(true);
    setPrintError(null);
    try {
      await (onPrint ?? printReceiptAsking)(saved);
      reset();
    } catch (e) {
      setPrintError(await printErrorText(e));
    } finally {
      setPrinting(false);
    }
  };

  const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";
  const locked = !!saved || unsure || saving;
  const lockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    lockRef.current?.toggleAttribute("inert", locked);
  }, [locked]);
  // زراير الحفظ / الطباعة في آخر الصفحة (مش مثبتة): بعد الحفظ بنروح لها - the save / print block at the page end (not pinned)
  const barRef = useRef<HTMLDivElement>(null);
  const savedName = saved?.name ?? null;
  useEffect(() => {
    if (savedName) showActions(barRef.current);
  }, [savedName]);
  // الحفظ مقفول: الضغط بيروح للخانة الناقصة وينورها - a blocked save: the tap goes to the missing field and lights it up
  const needOf = (reason: string) =>
    reason === "اختار العميل الأول" || reason === "العميل ده ملوش مديونية" || reason === "بيجيب المديونية…"
      ? "customer"
      : reason === "اكتب مبلغ التحصيل" || reason === "المبلغ أكبر من المديونية" || reason.startsWith("التحصيل + خصم")
        ? "amount"
        : "pay";
  const trySave = () => {
    if (saving || saved) return;
    if (unsure) return save(); // إعادة بنفس الـ uuid - a retry with the same uuid
    if (why) return showMissing(lockRef.current?.querySelector(`[data-need="${needOf(why)}"]`));
    save();
  };
  const setPart = (i: number, patch: Partial<Part>) => {
    edited();
    setParts((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  };

  // أزرار المحافظ / الحسابات لطريقة - the wallet / account buttons for a method
  const Targets = ({ m, value, onPick }: { m: Method; value: string | null; onPick: (id: string) => void }) =>
    m === "cash" ? (
      options.payTargets.cash.problem ? <p className="text-[14px] font-bold text-statusRed">⚠ {options.payTargets.cash.problem}</p> : null
    ) : m === "instapay" ? (
      insta ? (
        <p className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${insta.problem ? "border-statusRed/50 bg-statusRed/10 text-statusRed" : "border-statusGreen/50 bg-statusGreen/10 text-statusGreen"}`}>
          🏦 على حساب: {insta.label}
          {insta.problem && <span className="block text-[13px] font-normal">⚠ {insta.problem}</span>}
        </p>
      ) : null
    ) : (
      <div className="grid grid-cols-2 gap-2">
        {targetsOf(m).map((w) => (
          <button
            key={w.id}
            type="button"
            disabled={!!w.problem}
            onClick={() => onPick(w.id)}
            className={`min-h-12 rounded-xl border px-2 py-2 text-[15px] font-bold leading-tight disabled:opacity-40 ${value === w.id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`}
          >
            {w.label}
            {w.numbers?.length ? <span dir="ltr" className="mt-0.5 block font-numbers text-[12px] font-semibold text-gray-400">{w.numbers.join(" / ")}</span> : null}
            {w.problem && <span className="block text-[11px] font-normal text-statusRed">{w.problem}</span>}
          </button>
        ))}
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div ref={lockRef} className={`flex flex-col gap-4 ${locked ? "pointer-events-none opacity-60" : ""}`}>
        {/* العميل + المديونية الحالية - the customer + the live debt */}
        <button type="button" data-need="customer" onClick={() => setPicking(true)} className={`${card} flex items-center gap-3 text-start active:bg-white/5`}>
          <span className="text-[28px]">👤</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] text-gray-400">العميل</span>
            <span className={`block truncate text-[20px] font-extrabold ${customer ? "text-white" : "text-brandOrange"}`}>{customer?.name ?? "اضغط واختار العميل"}</span>
            {customer && (customer.area || customer.address) && <span className="line-clamp-2 text-[14px] text-gray-400">📍 {customer.address ?? customer.area}</span>}
            {customer?.phone && <span dir="ltr" className="block text-end font-numbers text-[14px] text-gray-400">{customer.phone}</span>}
          </span>
        </button>
        {customer && (
          <div className={`${card} flex items-center justify-between gap-2 ${typeof balance === "number" && balance > 0 ? "border-statusRed/50" : ""}`}>
            <span className="text-[17px] font-bold text-gray-300">المديونية الحالية</span>
            <span className="font-numbers text-[26px] font-extrabold">
              {balance === undefined ? <span className="text-gray-400">…</span> : balance === null ? <span className="text-[16px] text-statusAmber">مش معروفة — اضغط 🔄</span> : <span className={balance > 0 ? "text-statusRed" : "text-statusGreen"}>{money(balance)}</span>}
              {typeof balance === "number" && <span className="text-[15px] text-gray-400"> ج.م</span>}
            </span>
          </div>
        )}

        {/* المبلغ - the amount */}
        <div data-need="amount" className={`${card} flex flex-col gap-3 ${over ? "border-statusRed/70" : ""}`}>
          <AmountField label="مبلغ التحصيل" big value={amount} open={pad === "main"} onToggle={() => setPad(pad === "main" ? null : "main")} onChange={(v) => (edited(), setAmount(v))} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!(typeof balance === "number" && balance > 0)} onClick={() => (edited(), setAmount(String(balance)))} className="h-12 rounded-xl border border-brandOrange/60 bg-brandOrange/10 text-[16px] font-extrabold text-brandOrange disabled:opacity-40">
              كل المديونية
            </button>
            <button type="button" disabled={!(typeof balance === "number" && balance > 0)} onClick={() => (edited(), setAmount(String(r2((balance as number) / 2))))} className="h-12 rounded-xl border border-cardBorder bg-background/60 text-[16px] font-extrabold text-gray-200 disabled:opacity-40">
              النص
            </button>
          </div>
          {over && <p className="rounded-xl bg-statusRed/15 px-3 py-2 text-center text-[16px] font-extrabold text-statusRed">⚠ المبلغ أكبر من المديونية</p>}
        </div>

        {/* طريقة الدفع: فلوس دخلت بس (مفيش آجل) - the method: money received only (no credit) */}
        <div data-need="pay" className={`${card} flex flex-col gap-3`}>
          <p className="text-[17px] font-extrabold text-white">طريقة الدفع</p>
          {/* 4 أزرار 2×2 (فلوس دخلت بس) - 4 buttons, 2×2 (money received only) */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["cash", LABEL.cash],
                ["vodafone", LABEL.vodafone],
                ["instapay", LABEL.instapay],
                ["part", "✂️ تقسيم"],
              ] as [Mode, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  edited();
                  if (id !== mode) {
                    setTarget(null);
                    setRef("");
                  }
                  setMode(id);
                  if (id === "part") {
                    setParts((ps) => (ps.some((p) => p.amount) ? ps : [{ ...emptyPart(), amount: amount }]));
                    setPad(0);
                  }
                }}
                className={`h-14 rounded-xl border px-1 text-[16px] font-extrabold leading-tight ${mode === id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {mode !== "part" && mode !== "cash" && (
            <>
              {mode === "vodafone" && <p className="text-[15px] font-bold text-gray-300">أنهي محفظة؟</p>}
              <Targets m={mode} value={target} onPick={(id) => (edited(), setTarget(id))} />
              <input
                value={ref}
                onChange={(e) => (edited(), setRef(e.target.value.slice(0, 40)))}
                placeholder="📱 رقم المحوّل / العملية (اختياري)"
                className="h-12 rounded-xl border border-cardBorder bg-background/60 px-4 text-[17px] text-white outline-none focus:border-brandOrange"
              />
            </>
          )}
          {mode === "cash" && <Targets m="cash" value={null} onPick={() => {}} />}
          {mode === "part" && (
            <div className="flex flex-col gap-2">
              {parts.map((p, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-xl border border-cardBorder bg-background/40 p-3">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[14px] font-extrabold text-gray-400">جزء {i + 1}</span>
                    <div className="grid flex-1 grid-cols-3 gap-1.5">
                      {(["cash", "vodafone", "instapay"] as Method[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPart(i, { method: m, target: m === p.method ? p.target : null, ref: m === p.method ? p.ref : "" })}
                          className={`h-11 rounded-lg border px-0.5 text-[13px] font-bold leading-tight ${p.method === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-300"}`}
                        >
                          {LABEL[m]}
                        </button>
                      ))}
                    </div>
                    {parts.length > 1 && (
                      <button type="button" aria-label="شيل الجزء ده" onClick={() => (edited(), setParts((ps) => ps.filter((_, j) => j !== i)), setPad(null))} className="h-10 w-10 rounded-lg border border-cardBorder text-gray-400">
                        <X size={16} className="mx-auto" />
                      </button>
                    )}
                  </div>
                  {/* نفس كيبورد التقسيم بتاع الفاتورة - the invoice split's own keypad */}
                  <button type="button" onClick={() => setPad(pad === i ? null : i)} className={`flex items-center justify-between rounded-lg border bg-background/60 px-3 py-2 ${pad === i ? "border-brandOrange" : "border-cardBorder"}`}>
                    <span className="text-[15px] text-gray-300">المبلغ</span>
                    <span className="font-numbers text-[22px] font-extrabold text-white">{p.amount || "0"}</span>
                  </button>
                  {pad === i && <Keypad compact value={p.amount} maxLength={7} onChange={(v) => setPart(i, { amount: v })} />}
                  {p.method !== "cash" && <Targets m={p.method} value={p.target} onPick={(id) => setPart(i, { target: id })} />}
                  {p.method === "cash" && <Targets m="cash" value={null} onPick={() => {}} />}
                  {p.method !== "cash" && (
                    <input
                      value={p.ref}
                      onChange={(e) => setPart(i, { ref: e.target.value.slice(0, 40) })}
                      placeholder="📱 رقم المحوّل / العملية (اختياري)"
                      className="h-10 rounded-lg border border-cardBorder bg-background/60 px-3 text-[16px] text-white outline-none focus:border-brandOrange"
                    />
                  )}
                </div>
              ))}
              {parts.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    edited();
                    const rest = r2(Math.max(0, total - partsSum));
                    setParts((ps) => [...ps, { ...emptyPart(ps.some((x) => x.method === "cash") ? "vodafone" : "cash"), amount: rest > 0 ? String(rest) : "" }]);
                    setPad(null);
                  }}
                  className="h-11 rounded-xl border border-dashed border-brandOrange/60 text-[15px] font-extrabold text-brandOrange"
                >
                  ➕ جزء تاني
                </button>
              )}
              <p
                role="status"
                className={`flex justify-between rounded-lg px-3 py-2 text-[16px] font-extrabold ${
                  !(total > 0) ? "bg-background/40 text-gray-300" : rest < -0.009 ? "bg-statusRed/15 text-statusRed" : rest > 0.009 ? "bg-statusAmber/15 text-statusAmber" : "bg-statusGreen/15 text-statusGreen"
                }`}
              >
                <span>{rest < -0.009 ? "⚠ الأجزاء أكبر من المبلغ بـ" : Math.abs(rest) <= 0.009 && total > 0 ? "✓ الباقي للتقسيم" : "الباقي للتقسيم"}</span>
                <span className="font-numbers">{money(Math.abs(rest))}</span>
              </p>
              <p className="flex justify-between px-1 text-[13px] font-bold text-gray-400">
                <span>مجموع الأجزاء</span>
                <span className="font-numbers">
                  {money(partsSum)} / {money(total)}
                </span>
              </p>
            </div>
          )}
        </div>

        {/* ملاحظة (اختياري) - a note (optional) */}
        <input
          value={note}
          onChange={(e) => (edited(), setNote(e.target.value.slice(0, 200)))}
          placeholder="ملاحظة (اختياري)"
          className={`${card} h-14 py-0 text-[16px] text-white outline-none focus:border-brandOrange`}
        />

        {/* 🏷️ خصم تسوية (اختياري): يقفل الباقي على العميل — قيد بيتسجل في التعديلات - an optional settlement discount */}
        <div className={`${card} flex flex-col gap-2`}>
          <AmountField label="🏷️ خصم تسوية (اختياري)" value={discount} open={pad === "disc"} onToggle={() => setPad(pad === "disc" ? null : "disc")} onChange={(v) => (edited(), setDiscount(v))} />
          {typeof balance === "number" && total > 0 && balance - total > 0.009 && (
            <button type="button" onClick={() => (edited(), setDiscount(String(r2(balance - total))))} className="h-10 rounded-xl border border-statusAmber/50 text-[14px] font-bold text-statusAmber">
              اقفل الباقي بخصم ({money(r2(balance - total))})
            </button>
          )}
        </div>

        {customer && typeof balance === "number" && total > 0 && !over && (
          <div className={`${card} flex flex-col gap-1 text-[17px]`}>
            <p className="flex justify-between text-gray-400">
              <span>المديونية قبل</span>
              <span className="font-numbers">{money(balance)}</span>
            </p>
            <p className="flex justify-between font-bold text-statusGreen">
              <span>التحصيل</span>
              <span className="font-numbers">− {money(total)}</span>
            </p>
            {disc > 0 && (
              <p className="flex justify-between font-bold text-statusAmber">
                <span>🏷️ خصم تسوية</span>
                <span className="font-numbers">− {money(disc)}</span>
              </p>
            )}
            <p className="flex justify-between text-[20px] font-extrabold text-white">
              <span>الباقي بعد</span>
              <span className="font-numbers">{money(r2(balance - total - disc))}</span>
            </p>
          </div>
        )}
      </div>

      {/* الحفظ، وتحته طباعة / من غير ورق — في آخر الصفحة (مش مثبت تحت) - save, then print / no paper — at the page end (not pinned) */}
      <div ref={barRef} style={{ scrollMarginBottom: "calc(var(--rep-tabbar, 0px) + 1rem)" }}>
        <div className="flex flex-col gap-2">
          {saved && (
            <p role="status" className="text-center text-[16px] font-extrabold text-statusGreen">
              ✅ التحصيل اتسجل <span dir="ltr" className="inline-block font-numbers">{saved.name}</span>
            </p>
          )}
          {saved?.paymentError && <p className="text-center text-[15px] font-bold text-statusRed">⚠ {saved.paymentError}</p>}
          {printError && (
            <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-center text-[15px] font-bold text-statusRed">
              {printError}{" "}
              <button type="button" onClick={onSettings} className="underline underline-offset-4">
                الإعدادات
              </button>
            </p>
          )}
          {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
          {unsure && !saving && (
            <p className="text-center text-[14px] font-bold text-statusAmber">
              مش متأكدين إنه اتسجل — اضغط «حفظ التحصيل» تاني (مش هيتسجل مرتين).{" "}
              <button type="button" onClick={reset} className="underline underline-offset-4">
                ابدأ من الأول
              </button>
            </p>
          )}
          {!onPrint && <PrinterBar busy={printing} onSettings={onSettings} />}
          <button
            type="button"
            // مقفول بس وهو بيسجل / بعد الحفظ؛ لو ناقص حاجة بيفضل باهت والضغط بيودي للخانة الناقصة
            // Disabled only while saving / once saved; when something is missing it stays faded and a tap goes to that field
            // ✂️ التقسيم مش مقفول (الباقي ≠ 0) = الحفظ مقفول - an unbalanced split = Save disabled
            disabled={saving || !!saved || (splitOpen && !unsure)}
            aria-disabled={!(canSave || unsure)}
            onClick={trySave}
            className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-statusGreen to-emerald-600 text-[21px] font-extrabold text-black shadow-[0_8px_30px_rgba(34,197,94,0.3)] disabled:opacity-45 ${canSave || unsure ? "" : "opacity-45"}`}
          >
            {saved ? (
              <>
                <Check size={24} /> اتسجل · {money(saved.total)}
              </>
            ) : saving ? (
              "بيسجل…"
            ) : (
              `💾 حفظ التحصيل · ${money(total)}`
            )}
          </button>
          {why && !saving && !saved && !unsure && <p className="text-center text-[15px] font-bold text-statusAmber">☝️ {why}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!saved || printing} onClick={print} className={`h-[52px] rounded-2xl text-[18px] font-extrabold ${saved ? "rep-ready bg-brandBlue text-white disabled:opacity-50" : "bg-white/10 text-gray-500"}`}>
              {printing ? "بيطبع…" : "🖨️ طباعة"}
            </button>
            <button
              type="button"
              disabled={!saved || printing}
              onClick={reset}
              className={`flex h-[52px] flex-col items-center justify-center rounded-2xl text-[16px] font-extrabold leading-[1.45] ${saved ? "rep-ready bg-statusGreen text-black disabled:opacity-50" : "bg-white/10 text-gray-500"}`}
            >
              {onPrint ? "✓ تمام" : "🌱 حافظ على البيئة"}
              <span className="text-[12px] font-bold leading-[1.3]">من غير ورق</span>
            </button>
          </div>
        </div>
      </div>

      {/* 📜 تحصيلاتي: الشهر متجمع باليوم - my collections: the month grouped by day */}
      {onDetails && <CollectionHistory browser={!!onPrint} refreshKey={refreshKey} onDetails={onDetails} onSettings={onSettings} />}

      {picking && (
        <Picker
          options={options}
          balances={balances}
          onClose={() => setPicking(false)}
          onPick={(c) => {
            edited();
            setCustomer(c);
            setAmount("");
            setPicking(false);
            setPad("main");
          }}
        />
      )}
    </div>
  );
}
