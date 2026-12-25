"use client";

// 💸 مصروفات مندوب (كارت المندوب ← «تفاصيل»): نفس فلاتر التحصيلات (النهارده / امبارح / الأسبوع / الشهر + شهر + يوم)، ملخص فوق
// (الإجمالي، العدد، كل نوع)، متجمعة باليوم بإجمالي كل يوم، وكل صرف: الوقت، النوع، السبب، المبلغ، صورة البون، الخزنة قبل ← بعد،
// رقم الإيصال، لينك القيد، والتصحيحات. ⬇️ صورة / PDF. ✏️ تصحيح النوع / المبلغ للأدمن بس (قيد تصحيح جديد بعد المعاينة وكتابة
// "تأكيد"). الإلغاء من سجل العمليات بس
// A rep's expenses: the collections' filters, a summary (total, count, per type), grouped by day; each with its reason,
// type, photo, box before → after, receipt no., JE link and corrections. Image / PDF. A type / amount correction for the
// admin only (a new correcting JE after a preview and typing "تأكيد"). Cancelling only from the admin log
import { useEffect, useMemo, useRef, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { ExternalLink, X } from "lucide-react";
import { DateButton } from "./DatePick";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatTime12, toEnglishDigits } from "@/lib/format";
import { cairoToday, lastMonths } from "@/lib/cairo-day";
import { useShareScope, useViewer } from "@/lib/share-context";
import type { RepExpenseRow } from "@/lib/rep-expenses";
// بيتحسب: اتنزل أو لسه مستني التنزيل - counts: posted or still pending
const live = (e: Pick<RepExpenseRow, "status">) => e.status === "posted" || e.status === "pending";
import { downloadPdf, downloadPng } from "./DayReport";
import { DateMoveButton } from "./DateMoveDialog";
import { ReceiptPrintButton } from "./ReceiptPrint";

type Range = "today" | "yesterday" | "week" | "month" | "day";
type ExpensesData = {
  available: boolean;
  enabled: boolean;
  range: Range;
  month: string;
  from: string;
  to: string;
  expenses: RepExpenseRow[];
  totals: { count: number; amount: number };
  byType: { type: string; label: string; amount: number; count: number }[];
};
const TYPES = dashboardConfig.sales.repApp.expenses.types;
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const QUICK: [Range, string][] = [
  ["today", "النهارده"],
  ["yesterday", "امبارح"],
  ["week", "الأسبوع"],
  ["month", "الشهر"],
];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const latin = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".").replace(/[^\d.]/g, "");

// ===== ✏️ تصحيح صرف (الأدمن بس): معاينة ← "تأكيد" - correcting an expense (admin only): preview → "تأكيد" =====
function FixDialog({ e, onClose, onDone }: { e: RepExpenseRow; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState(e.type);
  const [amount, setAmount] = useState(String(e.amount));
  const [preview, setPreview] = useState<{ summary: string; lines: [string, number, number][] } | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (action: "preview" | "apply") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sales/expense-edits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: e.id, type, amount: latin(amount), confirm }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      if (action === "preview") setPreview(body.edit);
      else {
        onDone();
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="تصحيح صرف">
      <div className="flex w-full max-w-[560px] flex-col gap-3 rounded-2xl border border-cardBorder bg-card p-5" onClick={(ev) => ev.stopPropagation()}>
        <h3 className="text-[21px] font-extrabold text-white">
          ✏️ تصحيح صرف <span dir="ltr" className="font-numbers text-gray-400">{e.receiptNo}</span>
        </h3>
        <p className="text-[14px] text-gray-400">التصحيح = قيد جديد في ERPNext (القيد الأصلي مش بيتلغي). للإلغاء: من سجل العمليات.</p>
        <div className="flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => (setType(t.id), setPreview(null))}
              className={`rounded-full border px-3 py-1 text-[15px] font-bold ${type === t.id ? "border-statusAmber bg-statusAmber/15 text-statusAmber" : "border-cardBorder text-gray-300"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/60 px-3">
          <span className="text-[15px] text-gray-300">المبلغ</span>
          <input value={amount} onChange={(ev) => (setAmount(latin(ev.target.value)), setPreview(null))} inputMode="decimal" dir="ltr" className="h-11 min-w-0 flex-1 bg-transparent text-end font-numbers text-[20px] font-extrabold text-white outline-none" />
          <span className="text-[14px] text-gray-400">ج.م</span>
        </label>
        {preview && (
          <div className="rounded-xl border border-sky-400/40 bg-sky-400/5 p-3 text-[14px]">
            <p className="font-bold text-sky-200">{toEnglishDigits(preview.summary)}</p>
            <table className="mt-2 w-full font-numbers text-[13px]">
              <tbody>
                {preview.lines.map(([acc, d, c]) => (
                  <tr key={acc}>
                    <td className="py-0.5 text-gray-200">{acc}</td>
                    <td className="py-0.5 text-end text-statusGreen">{d ? `مدين ${money(d)}` : ""}</td>
                    <td className="py-0.5 text-end text-statusAmber">{c ? `دائن ${money(c)}` : ""}</td>
                  </tr>
                ))}
                {preview.lines.length === 0 && (
                  <tr>
                    <td className="text-gray-400">نفس الحساب ونفس المبلغ — مفيش قيد</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {preview && <input value={confirm} onChange={(ev) => setConfirm(ev.target.value)} placeholder='اكتب "تأكيد"' className="h-11 rounded-xl border border-cardBorder bg-background/60 px-3 text-[17px] text-white outline-none focus:border-brandOrange" />}
        {error && <p className="text-[14px] font-bold text-statusRed">{error}</p>}
        <div className="flex gap-2">
          {!preview ? (
            <button type="button" disabled={busy} onClick={() => call("preview")} className="h-11 flex-1 rounded-xl bg-brandOrange text-[16px] font-extrabold text-black disabled:opacity-50">
              {busy ? "…" : "👁️ معاينة"}
            </button>
          ) : (
            <button type="button" disabled={busy || confirm.trim() !== "تأكيد"} onClick={() => call("apply")} className="h-11 flex-1 rounded-xl bg-statusRed text-[16px] font-extrabold text-white disabled:opacity-50">
              {busy ? "…" : "✅ سجّل التصحيح"}
            </button>
          )}
          <button type="button" onClick={onClose} className="h-11 rounded-xl border border-cardBorder px-4 text-[16px] font-bold text-gray-300">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

// ===== ⬇️ الصفحة البيضا للصورة / PDF - the white page for the image / PDF =====
function PrintPage({ rows, title, sub, byType, total, count, pageRef }: { rows: RepExpenseRow[]; title: string; sub: string; byType: ExpensesData["byType"]; total: number; count: number; pageRef: React.Ref<HTMLDivElement> }) {
  const td: React.CSSProperties = { fontSize: 12, padding: "3px 5px", borderBottom: "1px solid #e2ddd5", textAlign: "center", verticalAlign: "middle", lineHeight: 1.35 };
  const th: React.CSSProperties = { background: "#c9500a", color: "#fff", fontWeight: 800, fontSize: 11.5, padding: "3px 5px", whiteSpace: "nowrap" };
  const days = groupByDay(rows);
  return (
    <div ref={pageRef} dir="rtl" style={{ width: 794, minHeight: 1123, background: "#fff", color: "#1d2230", padding: 28, boxSizing: "border-box", fontFamily: "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "3px solid #e8700f", paddingBottom: 6 }}>
        <span style={{ fontSize: 22, fontWeight: 900 }}>💸 {title}</span>
        <span style={{ fontSize: 13, color: "#5b6577", fontWeight: 700 }}>{sub}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
        {[["الإجمالي", `${money(total)} ج.م`], ["العدد", String(count)], ...byType.map((t) => [t.label, money(t.amount)])].map(([k, v]) => (
          <div key={k} style={{ border: "1px solid #e2ddd5", borderRadius: 8, padding: "4px 10px", background: "#fbfaf8" }}>
            <div style={{ fontSize: 11, color: "#5b6577", fontWeight: 700 }}>{k}</div>
            <div style={{ fontSize: 16, fontWeight: 900 }}>{v}</div>
          </div>
        ))}
      </div>
      {days.map(([day, list]) => (
        <div key={day}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 900, margin: "10px 0 4px", borderBottom: "2px solid #e8700f" }}>
            <span>{day.split("-").reverse().join("-")}</span>
            <span style={{ color: "#b45309" }}>{money(list.filter(live).reduce((s, r) => s + r.amount, 0))} ج.م</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["الوقت", "النوع", "السبب", "المبلغ", "الخزنة قبل ← بعد", "الإيصال"].map((h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.id} data-row style={{ background: i % 2 ? "#f7f8fa" : "#fff", opacity: live(r) ? 1 : 0.55 }}>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{formatTime12(r.time, true)}</td>
                  <td style={{ ...td, fontWeight: 700, whiteSpace: "nowrap" }}>
                    {r.typeLabel}
                    {r.late ? <div style={{ fontSize: 10, color: "#b45309" }}>📅 متأخر — اتسجل {Number(r.enteredDate.slice(8, 10))}/{Number(r.enteredDate.slice(5, 7))}</div> : null}
                  </td>
                  <td style={{ ...td, textAlign: "start" }}>{toEnglishDigits(r.reason)}</td>
                  <td style={{ ...td, fontWeight: 800, color: "#b45309" }}>{money(r.amount)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {r.before === null ? "—" : money(r.before)} ← {r.after === null ? "—" : money(r.after)}
                  </td>
                  <td style={{ ...td, fontSize: 10.5, color: "#5b6577" }}>
                    {r.receiptNo}
                    {!live(r) && <div style={{ color: "#b91c1c" }}>{r.status === "cancelled" ? "اتلغى" : "ما اتسجلش"}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {rows.length === 0 && <p style={{ textAlign: "center", color: "#5b6577", marginTop: 30 }}>مفيش مصروفات</p>}
    </div>
  );
}
function groupByDay(rows: RepExpenseRow[]): [string, RepExpenseRow[]][] {
  const m = new Map<string, RepExpenseRow[]>();
  for (const r of rows) m.set(r.date, [...(m.get(r.date) ?? []), r]);
  return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
}

export default function ExpensesPanel({ repId, repName, onClose }: { repId: string; repName?: string; onClose: () => void }) {
  const viewer = useViewer();
  const share = useShareScope();
  const isAdmin = viewer.admin && !share;
  const [range, setRange] = useState<Range>("today");
  const [month, setMonth] = useState(() => cairoToday().slice(0, 7));
  const [day, setDay] = useState(() => cairoToday());
  const [data, setData] = useState<(ExpensesData & { q: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useRefreshSignal(() => setTick((t) => t + 1)); // 🔄 تحديث البيانات - refresh data
  const [fixing, setFixing] = useState<RepExpenseRow | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const query = `rep=${encodeURIComponent(repId)}&range=${range}${range === "month" ? `&month=${month}` : ""}${range === "day" ? `&day=${day}` : ""}`;
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError(null);
    fetch(`/api/sales/expenses?${query}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        if (!stopped) setData({ ...(body as ExpensesData), q: query });
      })
      .catch((e) => !stopped && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !stopped && setLoading(false));
    return () => {
      stopped = true;
    };
  }, [query, tick]);
  // 🔄 كل 30 ثانية والشيت مفتوح (والتاب ظاهر)، وأول ما التاب يرجع يظهر: اللي اتعمل من ثواني يبان من غير قفل وفتح
  // Every 30 s while the sheet is open (and the tab visible), and as soon as the tab shows again: what was made seconds ago
  // appears without closing and reopening
  useEffect(() => {
    const bump = () => document.visibilityState === "visible" && setTick((t) => t + 1);
    const id = window.setInterval(bump, 60_000);
    document.addEventListener("visibilitychange", bump);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", bump);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (photo !== null) setPhoto(null);
      else if (!fixing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, fixing, photo]);
  const shown = data?.q === query ? data : null;
  const rows = useMemo(() => shown?.expenses ?? [], [shown]);
  const total = shown?.totals.amount ?? 0;
  const count = shown?.totals.count ?? 0;
  const periodText =
    range === "day" ? day.split("-").reverse().join("-") : range === "month" ? monthLabel(month) : range === "week" ? "آخر 7 أيام" : range === "yesterday" ? "امبارح" : "النهارده";
  const title = `مصروفات ${repName ? toEnglishDigits(repName) : ""}`;
  const fileName = `مصروفات-${repName ?? repId}-${shown?.from ?? ""}${shown && shown.to !== shown.from ? `_${shown.to}` : ""}`.replace(/[\\/:*?"<>|]+/g, " ");
  const exportAs = async (kind: "png" | "pdf") => {
    if (!pageRef.current) return;
    setExporting(kind);
    try {
      await (kind === "png" ? downloadPng(pageRef.current, fileName) : downloadPdf(pageRef.current, fileName));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(null);
    }
  };
  const days = groupByDay(rows);
  const thisMonth = cairoToday().slice(0, 7);
  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-[15px] font-bold ${active ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300 hover:text-white"}`;

  return (
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="المصروفات">
      <div className="relative flex max-h-full w-full max-w-[1150px] flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2 border-b border-cardBorder px-4 py-3 sm:px-5">
          <h2 className="text-[22px] font-extrabold text-white sm:text-[24px]">💸 المصروفات{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === "month") setMonth(thisMonth);
                  setRange(id);
                }}
                className={chip(range === id && (id !== "month" || month === thisMonth))}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setRange("month");
            }}
            aria-label="الشهر"
            className="h-9 rounded-xl border border-cardBorder bg-background/70 px-2 text-[15px] font-bold text-white"
          >
            {lastMonths(12).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <DateButton
            value={day}
            max={cairoToday()}
            active={range === "day"}
            title="اختار اليوم"
            onChange={(d) => {
              if (!d) return;
              setDay(d);
              setRange("day");
            }}
          />
          <span className="flex-1" />
          {loading && <span className="text-[14px] text-gray-400">بيحمّل…</span>}
          <button type="button" disabled={!shown || !!exporting} onClick={() => exportAs("png")} className="rounded-xl border border-cardBorder px-3 py-1.5 text-[14px] font-bold text-gray-200 hover:text-white disabled:opacity-50">
            {exporting === "png" ? "…" : "🖼️ صورة"}
          </button>
          <button type="button" disabled={!shown || !!exporting} onClick={() => exportAs("pdf")} className="rounded-xl border border-cardBorder px-3 py-1.5 text-[14px] font-bold text-gray-200 hover:text-white disabled:opacity-50">
            {exporting === "pdf" ? "…" : "📄 PDF"}
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* الملخص - the summary */}
        <div className="flex flex-wrap gap-2 px-4 pt-3 sm:px-5">
          {(
            [
              [`الإجمالي — ${periodText}`, shown ? `${money(total)} ج.م` : "—", "text-statusAmber"],
              ["عدد المصروفات", shown ? String(count) : "—", "text-white"],
              ...(shown?.byType ?? []).map((t) => [t.label, money(t.amount), "text-gray-100"]),
            ] as [string, string, string][]
          ).map(([label, value, cls]) => (
            <div key={label} className="min-w-[130px] rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5">
              <p className="text-[13px] font-semibold text-gray-400">{label}</p>
              <p className={`font-numbers text-[21px] font-extrabold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>
        {shown && !shown.enabled && <p className="px-5 pt-2 text-[14px] font-bold text-statusAmber">⏳ الصرف من التطبيق مقفول لحد ما الإدارة تأكد حسابات المصروفات (config: sales.repApp.expenses.enabled)</p>}
        <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-5">
          {error && <p className="py-6 text-center text-lg text-statusRed">{error}</p>}
          {shown && !shown.available && <p className="py-6 text-center text-lg text-statusAmber">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {shown?.available && rows.length === 0 && <p className="py-6 text-center text-lg text-gray-400">مفيش مصروفات — {periodText}</p>}
          {days.map(([d, list]) => (
            <div key={d} className="mb-3">
              <p className="sticky top-0 z-[1] flex items-baseline justify-between border-b-2 border-brandOrange/60 bg-card py-1 text-[16px] font-extrabold text-white">
                <span dir="ltr" className="font-numbers">{d.split("-").reverse().join("-")}</span>
                <span>
                  <span className="font-numbers text-statusAmber">{money(list.filter(live).reduce((s, r) => s + r.amount, 0))}</span> ج.م · <span className="font-numbers">{list.length}</span>
                </span>
              </p>
              <table data-m-cards className="w-full min-w-[900px] border-separate border-spacing-y-1.5 text-[15px]">
                <thead>
                  <tr className="text-[13px] text-gray-400">
                    <th className="px-2 text-start font-semibold">الوقت / الإيصال</th>
                    <th className="px-2 text-start font-semibold">النوع / السبب</th>
                    <th className="px-2 text-start font-semibold">المبلغ</th>
                    <th className="px-2 text-start font-semibold">الخزنة قبل ← بعد</th>
                    <th className="px-2 text-start font-semibold">القيد / البون</th>
                    <th className="px-2 text-start font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e.id} className={`bg-background/50 align-top ${live(e) ? "" : "opacity-60"}`}>
                      <td className="rounded-s-xl px-2 py-2 font-numbers text-gray-300">
                        <span className="block whitespace-nowrap">{formatTime12(e.time, true)}</span>
                        <span dir="ltr" className="block text-[12px] text-gray-500">{e.receiptNo}</span>
                        <ReceiptPrintButton url={`/api/sales/expenses?receipt=${e.id}`} label="🖨️" className="mt-1 rounded-md border border-cardBorder px-1.5 text-[13px] text-gray-300 hover:text-white" />
                      </td>
                      <td className="px-2 py-2">
                        <span className="font-bold text-white">{e.typeLabel}</span>
                        {e.late && <span className="ms-2 rounded-full border border-statusAmber/60 px-1.5 text-[12px] font-bold text-statusAmber" title="اتسجل بعد يوم الصرف">{`📅 متأخر — اتسجل ${Number(e.enteredDate.slice(8, 10))}/${Number(e.enteredDate.slice(5, 7))} ${formatTime12(e.time, true)}`}</span>}
                        <span className="block text-[14px] text-gray-300">📝 {toEnglishDigits(e.reason)}</span>
                        {e.fixes.map((f) => (
                          <span key={f.n} className={`block text-[12px] ${f.state === "posted" && !f.gone ? "text-sky-300" : "text-statusRed"}`}>
                            ✏️ {toEnglishDigits(f.by)}: {f.fromLabel} {money(f.fromAmount)} ← {f.toLabel} {money(f.toAmount)}
                            {f.gone ? " (اتلغى)" : f.state === "failed" ? ` ⚠ ${f.error ?? ""}` : f.state === "posting" ? " ⏳" : ""}
                            {f.je && (f.jeUrl ? (
                              <a href={f.jeUrl} target="_blank" rel="noreferrer" dir="ltr" className="ms-1 font-numbers hover:underline">
                                {f.je} ↗
                              </a>
                            ) : (
                              <span dir="ltr" className="ms-1 font-numbers">{f.je}</span>
                            ))}
                          </span>
                        ))}
                      </td>
                      <td className="px-2 py-2 font-numbers text-[17px] font-extrabold text-statusAmber">{money(e.amount)}</td>
                      <td className="px-2 py-2 font-numbers whitespace-nowrap text-gray-300">
                        {e.before === null ? "—" : money(e.before)} ← <b className="text-white">{e.after === null ? "—" : money(e.after)}</b>
                      </td>
                      <td className="px-2 py-2">
                        <span className="flex flex-col items-start gap-1">
                          {e.je &&
                            (e.jeUrl ? (
                              <a href={e.jeUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-brandBlue/50 px-1.5 font-numbers text-[13px] text-sky-300 hover:bg-brandBlue/15" dir="ltr">
                                {e.je} <ExternalLink size={12} />
                              </a>
                            ) : (
                              <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{e.je}</span>
                            ))}
                          {e.photo && (
                            <button type="button" onClick={() => setPhoto(e.id)} className="rounded-md border border-cardBorder px-1.5 text-[13px] font-bold text-gray-200 hover:text-white">
                              📷 صورة البون
                            </button>
                          )}
                        </span>
                      </td>
                      <td className="rounded-e-xl px-2 py-2">
                        <span className="flex flex-col items-start gap-1.5">
                          <span
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-extrabold ${
                              e.status === "posted" ? "bg-statusGreen/15 text-statusGreen" : e.status === "pending" ? "bg-statusAmber/15 text-statusAmber" : e.status === "posting" ? "bg-sky-400/15 text-sky-300" : "bg-statusRed/15 text-statusRed"
                            }`}
                          >
                            {e.status === "posted" ? "✅ اتنزل" : e.status === "pending" ? "⏳ مستني التنزيل" : e.status === "posting" ? "بيتنزل…" : e.status === "cancelled" ? "🚫 اتلغى" : "⚠ ما اتسجلش"}
                          </span>
                          {e.status === "posted" && e.downBy && <span className="text-[12px] text-gray-400">⬇️ {e.downBy}{e.downAt ? ` · ${new Date(e.downAt).toLocaleDateString("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "numeric" })}` : ""}</span>}
                          {e.error && !live(e) && <span className="max-w-[220px] text-[12px] text-statusRed">{e.error}</span>}
                          {isAdmin && live(e) && (
                            <button type="button" onClick={() => setFixing(e)} className="whitespace-nowrap rounded-full border border-brandOrange/60 bg-brandOrange/10 px-2.5 text-[13px] font-extrabold text-brandOrange hover:bg-brandOrange/20">
                              ✏️ تصحيح
                            </button>
                          )}
                          {live(e) && <DateMoveButton target={{ kind: "expense", id: e.id }} className="rounded-full" />}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
      {/* الصفحة البيضا للتصدير (برّه الشاشة) - the white page for export (off screen) */}
      <div aria-hidden style={{ position: "fixed", left: -10000, top: 0 }}>
        <PrintPage rows={rows} title={title} sub={periodText} byType={shown?.byType ?? []} total={total} count={count} pageRef={pageRef} />
      </div>
      {photo !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4" onClick={(ev) => (ev.stopPropagation(), setPhoto(null))} role="dialog" aria-label="صورة البون">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/sales/expenses/photo?id=${photo}`} alt="صورة البون" className="max-h-full max-w-full rounded-xl object-contain" />
        </div>
      )}
      {fixing && <FixDialog e={fixing} onClose={() => setFixing(null)} onDone={() => setTick((t) => t + 1)} />}
    </div>
  );
}
