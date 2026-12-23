"use client";

// 💸 "صرف": مصروفات شغل المندوب. النوع (⛽ بنزين / 🚿 غسيل عربية / 🔧 صيانة وتصليح / 🅿️ ركنة ومواصلات / 📦 أخرى)، المبلغ (كيبورد،
// عربي أو إنجليزي) أكبر من صفر ومش أكتر من خزنته دلوقتي (فوق: "خزنتك دلوقتي")، سبب الصرف (لازم)، صورة البون (اختياري)، والدفع
// نقدي بس من خزنته (مفيش محافظ ولا آجل ولا تقسيم). «💾 حفظ الصرف» لوحده ← طباعة / من غير ورق. نفس الـ uuid لحد ما يخلص: الضغط
// مرتين أو الإعادة عمرها ما بتسجل مرتين (والسيرفر بيشيك كل حاجة تاني)
// Rep work expenses: the type, the amount (pad, Arabic or Latin) > 0 and not above his box now (shown on top), the
// required reason, an optional receipt photo; cash only from his own box (no wallets / credit / split). «💾 حفظ الصرف»
// alone → print / paperless. One uuid until done: a double tap or a retry never records twice (the server re-checks all)
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, X } from "lucide-react";
import Keypad from "../operator/Keypad";
import { dashboardConfig } from "@/config/dashboard.config";
import type { RepReceipt } from "@/lib/rep-types";
import { newUuid } from "@/lib/rep-queue";
import { printErrorText, printReceiptAsking, connectPrinterEarly, needsBluefy } from "@/lib/rep-print";
import { money, repFetch, RepFetchError } from "./api";
import PrinterBar from "./PrinterBar";
import { ExpenseHistory } from "./MyInvoices";
import { shrinkPhoto } from "./MyTransfers";
import { showActions, showMissing } from "./scrollTo";

const CFG = dashboardConfig.sales.repApp.expenses;
const TYPES = CFG.types;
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
const reasonLength = (t: string) => t.replace(/\s/g, "").length;
// 📅 تاريخ الصرف: النهارده (القاهرة)، ويرجع لحد editDays (نفس مهلة تعديل الفواتير). السيرفر بيفحص تاني
// The expense date: today (Cairo), back up to editDays (the invoice-edit window). The server checks again
const BACK_DAYS = Math.max(0, Number((dashboardConfig.sales.repApp as { editDays?: number }).editDays ?? 3));
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DAY_NAMES = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const dayLabel = (d: string) => `${DAY_NAMES[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

type Box = { account: string | null; balance: number | null; problem: string | null; enabled?: boolean };

export default function Expense({ onSaved, onSettings, onBusy, onDetails, refreshKey = 0 }: {
  onDetails?: (r: RepReceipt, invoice: string | null) => void; // 📜 مصروفاتي: التفاصيل على الشاشة - my expenses: details on screen
  refreshKey?: number;
  onSaved: () => void;
  onSettings: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const [uuid, setUuid] = useState(newUuid);
  const [box, setBox] = useState<Box | null | undefined>(undefined); // undefined = بيتجاب، null = مش معروفة - loading / unknown
  const [type, setType] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [day, setDay] = useState(cairoToday);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pad, setPad] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // مش متأكدين إنه اتسجل (مفيش رد): الفورم بيتقفل والحفظ تاني بنفس الـ uuid بس - unsure it was saved: locked, retry with the same uuid only
  const [unsure, setUnsure] = useState(false);
  // السيرفر عمل سجل للصرف ده (فشل): أي تعديل = صرف جديد (uuid جديد) - the server logged this one (failed): an edit = a new uuid
  const [logged, setLogged] = useState(false);
  const [saved, setSaved] = useState<RepReceipt | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = !!type || !!amount || !!reason.trim() || !!photo;
  useEffect(() => onBusy?.(saving || !!saved || unsure || dirty), [saving, saved, unsure, dirty, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);
  // 💼 خزنته دلوقتي (ERPNext) - his box now
  const loadBox = useCallback(() => {
    setBox(undefined);
    repFetch<Box>("/api/rep/expense?balance=1")
      .then(setBox)
      .catch(() => setBox(null));
  }, []);
  useEffect(loadBox, [loadBox]);

  const edited = () => {
    setError(null);
    if (logged) {
      setUuid(newUuid());
      setLogged(false);
    }
  };
  const total = amountOf(amount);
  const today = cairoToday();
  const minDay = addDays(today, -BACK_DAYS);
  const late = day < today;
  const lateNote = late ? `⚠️ هتتسجل بتاريخ ${dayLabel(day)}` : null;
  const balance = box?.balance ?? null;
  // الصرف مفتوح؟ (السيرفر هو اللي بيقرر، والكونفج لحد ما الرد ييجي) - open? (the server decides; the config until it answers)
  const enabled = box?.enabled ?? CFG.enabled;
  const over = balance !== null && total > balance + 0.009;
  const reasonShort = reasonLength(reason) < CFG.minReason;
  const blocked = (): string | null => {
    if (!enabled) return "💸 الصرف لسه مستني الإدارة تأكد الحسابات";
    if (box === undefined) return "بيجيب رصيد خزنتك…";
    if (box === null) return "رصيد خزنتك مش معروف — اضغط 🔄";
    if (!box.account) return box.problem ?? "ملكش خزنة";
    if (!type) return "اختار نوع الصرف";
    if (!(total > 0)) return "اكتب مبلغ الصرف";
    if (over) return `المبلغ أكبر من خزنتك (${money(balance ?? 0)})`;
    if (reasonShort) return "لازم تكتب سبب الصرف";
    return null;
  };
  const why = blocked();
  const canSave = !why && !saving && !saved;

  const reset = () => {
    setUuid(newUuid());
    setType(null);
    setAmount("");
    setReason("");
    setDay(cairoToday());
    setPhoto(null);
    setPhotoError(null);
    setPad(false);
    setError(null);
    setUnsure(false);
    setLogged(false);
    setSaved(null);
    setPrintError(null);
    loadBox();
  };
  const save = async () => {
    if (savingRef.current || saved) return; // 🔒 ضغطة تانية وهو بيسجل = بتتجاهل - a second tap while saving is ignored
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const r = await repFetch<{ receipt: RepReceipt; existing: boolean }>("/api/rep/expense", {
        json: { uuid, type, amount: total, reason: reason.trim(), date: day, ...(photo ? { photo } : {}) },
        timeoutMs: 25_000,
      });
      setSaved(r.receipt);
      setUnsure(false);
      setPad(false);
      if (!needsBluefy()) connectPrinterEarly();
      if (r.receipt.newBalance !== null) setBox((b) => (b ? { ...b, balance: r.receipt.newBalance } : b));
      setHistoryKey((k) => k + 1);
      onSaved();
    } catch (e) {
      const status = e instanceof RepFetchError ? e.status : 0;
      // مفيش رد / ERPNext مردش: ممكن يكون اتسجل — نفس الـ uuid بس - no answer: it may be saved — the same uuid only
      if (status === 0 || status === 504 || (status === 503 && e instanceof RepFetchError && e.body.retry) || (e instanceof RepFetchError && e.status === 409 && e.body.busy)) setUnsure(true);
      else if (e instanceof RepFetchError && e.body.retry) setLogged(true);
      if (e instanceof RepFetchError && typeof e.body.balance === "number") setBox((b) => (b ? { ...b, balance: e.body.balance as number } : b));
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
      await printReceiptAsking(saved);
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
  const barRef = useRef<HTMLDivElement>(null);
  const savedName = saved?.name ?? null;
  useEffect(() => {
    if (savedName) showActions(barRef.current);
  }, [savedName]);
  // الحفظ مقفول: الضغط بيروح للخانة الناقصة وينورها - a blocked save: the tap goes to the missing field and lights it up
  const needOf = (reason: string) => (reason === "اختار نوع الصرف" ? "type" : reason === "اكتب مبلغ الصرف" || reason.startsWith("المبلغ أكبر") ? "amount" : reason === "لازم تكتب سبب الصرف" ? "reason" : "box");
  const trySave = () => {
    if (saving || saved) return;
    if (unsure) return save(); // إعادة بنفس الـ uuid - a retry with the same uuid
    if (why) return showMissing(lockRef.current?.querySelector(`[data-need="${needOf(why)}"]`));
    save();
  };

  return (
    <div className="flex flex-col gap-4">
      {!enabled && (
        <p role="status" className="rounded-2xl border border-statusAmber/60 bg-statusAmber/10 px-4 py-3 text-center text-[16px] font-extrabold text-statusAmber">
          ⏳ الصرف لسه مستني الإدارة تأكد حسابات المصروفات — هيتفتح قريب
        </p>
      )}
      {/* 💼 خزنتك دلوقتي - your box now */}
      <div data-need="box" className={`${card} flex items-center justify-between gap-2 ${over ? "border-statusRed/70" : "border-statusGreen/40"}`}>
        <span className="text-[17px] font-bold text-gray-300">خزنتك دلوقتي</span>
        <span className="flex items-center gap-2">
          <span className="font-numbers text-[26px] font-extrabold text-statusGreen">
            {box === undefined ? <span className="text-gray-400">…</span> : box === null ? <span className="text-[16px] text-statusAmber">مش معروفة</span> : box.account ? money(box.balance ?? 0) : <span className="text-[15px] text-statusRed">{box.problem}</span>}
            {box?.account && <span className="text-[15px] text-gray-400"> ج.م</span>}
          </span>
          <button type="button" onClick={loadBox} disabled={locked} aria-label="تحديث الرصيد" className="rounded-lg border border-cardBorder px-2 py-1 text-[16px] disabled:opacity-40">
            🔄
          </button>
        </span>
      </div>

      <div ref={lockRef} className={`flex flex-col gap-4 ${locked ? "pointer-events-none opacity-60" : ""}`}>
        {/* النوع - the type */}
        <div data-need="type" className={`${card} flex flex-col gap-3`}>
          <p className="text-[17px] font-extrabold text-white">نوع الصرف</p>
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={type === t.id}
                onClick={() => (edited(), setType(t.id))}
                className={`min-h-12 rounded-full border px-4 text-[16px] font-extrabold ${type === t.id ? "border-statusAmber bg-statusAmber/15 text-statusAmber" : "border-cardBorder bg-background/60 text-gray-200"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* المبلغ - the amount */}
        <div data-need="amount" className={`${card} flex flex-col gap-3 ${over ? "border-statusRed/70" : ""}`}>
          <label className={`flex h-16 items-center gap-2 rounded-2xl border bg-background/60 px-3 ${pad ? "border-brandOrange" : "border-cardBorder"}`}>
            <span className="shrink-0 text-[15px] text-gray-300">المبلغ</span>
            <input
              value={amount}
              onChange={(e) => (edited(), setAmount(digits(e.target.value)))}
              onFocus={() => setPad(true)}
              inputMode="decimal"
              placeholder="0"
              dir="ltr"
              className="min-w-0 flex-1 bg-transparent text-end font-numbers text-[30px] font-extrabold text-white outline-none"
            />
            <span className="shrink-0 text-[15px] font-bold text-gray-400">ج.م</span>
          </label>
          {pad && <Keypad compact value={amount.replace(/\..*$/, "")} maxLength={7} onChange={(v) => (edited(), setAmount(v))} />}
          <p className="text-[14px] font-bold text-gray-400">💵 نقدي من خزنتك بس</p>
          {over && <p className="rounded-xl bg-statusRed/15 px-3 py-2 text-center text-[16px] font-extrabold text-statusRed">⚠ المبلغ أكبر من خزنتك</p>}
        </div>

        {/* 📅 تاريخ الصرف: النهارده، أو يوم فات (صرف نسيته) لحد BACK_DAYS - today, or a missed day up to BACK_DAYS back */}
        <label className={`${card} flex flex-col gap-2 ${late ? "border-statusAmber/70" : ""}`}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-[17px] font-extrabold text-white">📅 تاريخ الصرف</span>
            <input
              type="date"
              value={day}
              min={minDay}
              max={today}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                edited();
                setDay(v < minDay ? minDay : v > today ? today : v);
              }}
              onFocus={() => setPad(false)}
              className="h-12 rounded-xl border border-cardBorder bg-background/60 px-3 font-numbers text-[17px] font-bold text-white outline-none focus:border-brandOrange [color-scheme:dark]"
            />
          </span>
          {lateNote ? (
            <span className="rounded-xl bg-statusAmber/15 px-3 py-2 text-center text-[16px] font-extrabold text-statusAmber">{lateNote}</span>
          ) : (
            <span className="text-[13px] text-gray-400">النهارده — لو صرف نسيته تقدر ترجع لحد {BACK_DAYS} أيام</span>
          )}
        </label>

        {/* سبب الصرف (لازم) - the reason (required) */}
        <label data-need="reason" className={`${card} flex flex-col gap-2 ${reason && reasonShort ? "border-statusAmber/60" : ""}`}>
          <span className="text-[17px] font-extrabold text-white">
            سبب الصرف <span className="text-statusRed">*</span>
          </span>
          <textarea
            value={reason}
            onChange={(e) => (edited(), setReason(e.target.value.slice(0, 200)))}
            onFocus={() => setPad(false)}
            rows={2}
            placeholder="مثلا: بنزين 92 من بنزينة الطريق"
            className="resize-none rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[17px] text-white outline-none focus:border-brandOrange"
          />
          {reasonShort && <span className="text-[14px] font-bold text-statusAmber">لازم تكتب سبب الصرف</span>}
        </label>

        {/* 📷 صورة البون (اختياري) - the receipt photo (optional) */}
        <div className={`${card} flex flex-col gap-2`}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setPhotoError(null);
              try {
                edited();
                setPhoto(await shrinkPhoto(f));
              } catch (err) {
                setPhotoError(err instanceof Error ? err.message : "الصورة مش مقروءة");
              }
            }}
          />
          {photo ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo} alt="صورة البون" className="h-20 w-20 rounded-xl object-cover" />
              <span className="flex-1 text-[15px] font-bold text-statusGreen">📷 صورة البون جاهزة</span>
              <button type="button" onClick={() => (edited(), setPhoto(null))} aria-label="شيل الصورة" className="rounded-lg border border-cardBorder p-2 text-gray-300">
                <X size={18} />
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => fileRef.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-cardBorder text-[16px] font-bold text-gray-200">
              <Camera size={20} /> صوّر البون / الإيصال (اختياري)
            </button>
          )}
          {photoError && <p className="text-[14px] font-bold text-statusRed">{photoError}</p>}
        </div>

        {balance !== null && total > 0 && !over && (
          <div className={`${card} flex flex-col gap-1 text-[17px]`}>
            <p className="flex justify-between text-gray-400">
              <span>خزنتك قبل</span>
              <span className="font-numbers">{money(balance)}</span>
            </p>
            <p className="flex justify-between font-bold text-statusAmber">
              <span>الصرف</span>
              <span className="font-numbers">− {money(total)}</span>
            </p>
            <p className="flex justify-between text-[20px] font-extrabold text-white">
              <span>خزنتك بعد</span>
              <span className="font-numbers">{money(r2(balance - total))}</span>
            </p>
            {lateNote && <p className="mt-1 rounded-xl bg-statusAmber/15 px-3 py-2 text-center text-[16px] font-extrabold text-statusAmber">{lateNote}</p>}
          </div>
        )}
      </div>

      {/* الحفظ، وتحته طباعة / من غير ورق — في آخر الصفحة (مش مثبت تحت) - save, then print / no paper — at the page end */}
      <div ref={barRef} style={{ scrollMarginBottom: "calc(var(--rep-tabbar, 0px) + 1rem)" }}>
        <div className="flex flex-col gap-2">
          {saved && (
            <p role="status" className="text-center text-[16px] font-extrabold text-statusGreen">
              ✅ الصرف اتسجل <span dir="ltr" className="inline-block font-numbers">{saved.name}</span>
            </p>
          )}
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
              مش متأكدين إنه اتسجل — اضغط «حفظ الصرف» تاني (مش هيتسجل مرتين).{" "}
              <button type="button" onClick={reset} className="underline underline-offset-4">
                ابدأ من الأول
              </button>
            </p>
          )}
          <PrinterBar busy={printing} onSettings={onSettings} />
          <button
            type="button"
            // مقفول وهو بيسجل / بعد الحفظ / من غير سبب؛ لو ناقص حاجة تانية الضغط بيودي للخانة الناقصة
            // Disabled while saving / once saved / without a reason; any other missing field: a tap goes to it
            disabled={saving || !!saved || (!unsure && (reasonShort || !enabled))}
            aria-disabled={!(canSave || unsure)}
            onClick={trySave}
            className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-statusAmber to-orange-600 text-[21px] font-extrabold text-black shadow-[0_8px_30px_rgba(245,158,11,0.3)] disabled:opacity-45 ${canSave || unsure ? "" : "opacity-45"}`}
          >
            {saved ? (
              <>
                <Check size={24} /> اتسجل · {money(saved.total)}
              </>
            ) : saving ? (
              "بيسجل…"
            ) : (
              `💾 حفظ الصرف · ${money(total)}${late ? ` · 📅 ${dayLabel(day)}` : ""}`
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
              🌱 حافظ على البيئة
              <span className="text-[12px] font-bold leading-[1.3]">من غير ورق</span>
            </button>
          </div>
        </div>
      </div>

      {/* 📜 مصروفاتي: الشهر متجمع باليوم - my expenses: the month grouped by day */}
      {onDetails && <ExpenseHistory refreshKey={refreshKey + historyKey} onDetails={onDetails} onSettings={onSettings} />}
    </div>
  );
}
