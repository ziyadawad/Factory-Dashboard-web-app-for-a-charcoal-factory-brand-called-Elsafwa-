"use client";

// 💵 تحصيلات مندوب (كارت المندوب ← «تفاصيل»): فلاتر سريعة (النهارده / امبارح / الأسبوع / الشهر) + اختيار شهر + اختيار يوم،
// ملخص فوق (الإجمالي، العدد، كل طريقة: نقدي / كل محفظة فودافون كاش / انستاباي، خصم التسوية)، متجمعة باليوم بإجمالي كل يوم، وكل
// تحصيل: الوقت، العميل، المنطقة، المبلغ، الطرق (كل جزء بمبلغه والمحفظة)، المديونية قبل ← بعد، رقم الإيصال، لينكات الـ Payment
// Entry، سجل التعديلات. ⬇️ صورة / PDF زي التقرير اليومي. ✏️ تغيير طريقة الدفع / تعديل المبلغ / 🏷️ خصم تسوية لمستخدمين ALL بس
// (السيرفر بيمنع الباقي، وكله بيتسجل في التعديلات وسجل العمليات). الإلغاء من سجل العمليات بس (الأدمن)
// A rep's collections: quick filters + a month + a day; a summary (total, count, per method, settlement discounts); grouped
// by day with day totals; each one with all its details and edit log. Image / PDF like the daily report. Edits for ALL users
// only (server-enforced, logged). Cancelling only from the admin log
import { opActorLabel } from "@/lib/actor-label";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { ExternalLink, X } from "lucide-react";
import { DateButton } from "./DatePick";
import { formatTime12, toEnglishDigits } from "@/lib/format";
import { cairoToday, lastMonths } from "@/lib/cairo-day";
import { useCanMoveDates, useShareScope, useViewer, useCan } from "@/lib/share-context";
import type { RepCollectionRow } from "@/lib/rep-types";
import { downloadPdf, downloadPng } from "./DayReport";
import DateMoveDialog, { DateMoveButton, type MoveItem } from "./DateMoveDialog";
import { DeleteDialog, EditDialog, RestoreButton } from "./CollectionDialogs";
import CollectionSheet from "./CollectionSheet";
import { PickBox, PickedBar, togglePick } from "./CollectionPick";
import { ReceiptPrintButton } from "./ReceiptPrint";

type Range = "today" | "yesterday" | "week" | "month" | "day";
export type CollectionsData = {
  available: boolean;
  range: Range;
  month: string;
  from: string;
  to: string;
  collections: RepCollectionRow[];
  totals: { count: number; amount: number };
  byRep: Record<string, { count: number; amount: number }>;
};
export type CollectionsSummary = {
  available: boolean;
  month: string;
  byRep: Record<string, { month: number; monthCount: number; today: number; todayCount: number; pending?: number; pendingCount?: number }>;
  total: { month: number; count: number; today: number };
};
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const QUICK: [Range, string][] = [
  ["today", "النهارده"],
  ["yesterday", "امبارح"],
  ["week", "الأسبوع"],
  ["month", "الشهر"],
];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
// الطريقة للملخص: نقدي / كل محفظة لوحدها / انستاباي - the method for the summary: cash / each wallet / InstaPay
const methodKey = (p: RepCollectionRow["parts"][number]) => (p.method === "cash" ? "💵 نقدي" : p.label.split(" · ")[0]);

// ===== ⬇️ الصفحة البيضا للصورة / PDF (ستايل inline زي التقرير اليومي) - the white page for the image / PDF =====
function PrintPage({ rows, title, sub, methods, total, count, discount, pageRef }: { rows: RepCollectionRow[]; title: string; sub: string; methods: [string, number][]; total: number; count: number; discount: number; pageRef: React.Ref<HTMLDivElement> }) {
  const td: React.CSSProperties = { fontSize: 12, padding: "3px 5px", borderBottom: "1px solid #e2ddd5", textAlign: "center", verticalAlign: "middle", lineHeight: 1.35 };
  const th: React.CSSProperties = { background: "#c9500a", color: "#fff", fontWeight: 800, fontSize: 11.5, padding: "3px 5px", whiteSpace: "nowrap" };
  const days = groupByDay(rows);
  return (
    <div ref={pageRef} dir="rtl" style={{ width: 794, minHeight: 1123, background: "#fff", color: "#1d2230", padding: 28, boxSizing: "border-box", fontFamily: "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "3px solid #e8700f", paddingBottom: 6 }}>
        <span style={{ fontSize: 22, fontWeight: 900 }}>💵 {title}</span>
        <span style={{ fontSize: 13, color: "#5b6577", fontWeight: 700 }}>{sub}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
        {[["الإجمالي", `${money(total)} ج.م`], ["العدد", String(count)], ...methods.map(([k, v]) => [k, money(v)]), ...(discount > 0 ? [["🏷️ خصم تسوية", money(discount)]] : [])].map(([k, v]) => (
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
            <span style={{ color: "#15803d" }}>{money(list.reduce((s, r) => s + r.amount, 0))} ج.م</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["الوقت", "العميل", "المنطقة", "المبلغ", "الطريقة", "المديونية قبل ← بعد", "الإيصال"].map((h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.id} data-row style={{ background: i % 2 ? "#f7f8fa" : "#fff" }}>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{formatTime12(r.time, true)}</td>
                  <td style={{ ...td, textAlign: "start", fontWeight: 700 }}>{toEnglishDigits(r.customerName)}</td>
                  <td style={{ ...td, fontSize: 11 }}>{toEnglishDigits(r.area ?? "")}</td>
                  <td style={{ ...td, fontWeight: 800, color: "#15803d" }}>{money(r.amount)}</td>
                  <td style={{ ...td, textAlign: "start", fontSize: 11 }}>
                    {r.parts
                      .filter((p) => p.amount > 0 && p.state === "posted")
                      .map((p, j) => (
                        <div key={j}>
                          {p.label} <b>{money(p.amount)}</b>
                        </div>
                      ))}
                    {(r.discount ?? 0) > 0 && <div style={{ color: "#b45309" }}>🏷️ خصم تسوية {money(r.discount!)}</div>}
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {r.before === null || r.before === undefined ? "—" : money(r.before)} ← {r.after === null || r.after === undefined ? "—" : money(r.after)}
                  </td>
                  <td style={{ ...td, fontSize: 10.5, color: "#5b6577" }}>{r.receiptNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {rows.length === 0 && <p style={{ textAlign: "center", color: "#5b6577", marginTop: 30 }}>مفيش تحصيلات</p>}
    </div>
  );
}
function groupByDay(rows: RepCollectionRow[]): [string, RepCollectionRow[]][] {
  const m = new Map<string, RepCollectionRow[]>();
  for (const r of rows) m.set(r.date, [...(m.get(r.date) ?? []), r]);
  return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
}

export default function CollectionsPanel({ repId, repName, onClose }: { repId: string; repName?: string; onClose: () => void }) {
  const canMoney = useCan("collection_edit");
  const viewer = useViewer();
  const share = useShareScope();
  const isAdmin = viewer.admin && !share;
  const [deleting, setDeleting] = useState<RepCollectionRow | null>(null);
  const [opened, setOpened] = useState<RepCollectionRow | null>(null); // 💵 تفاصيل التحصيل - the collection's details
  // ☑️ كذا تحصيل من نفس اليوم بيتنقلوا مع بعض - several collections of one day move together
  const canMove = useCanMoveDates();
  const [picked, setPicked] = useState<{ day: string; ids: number[] }>({ day: "", ids: [] });
  const [moving, setMoving] = useState<MoveItem[] | null>(null);
  const [range, setRange] = useState<Range>("today");
  const [month, setMonth] = useState(() => cairoToday().slice(0, 7));
  const [day, setDay] = useState(() => cairoToday());
  const [data, setData] = useState<(CollectionsData & { q: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useRefreshSignal(() => setTick((t) => t + 1)); // 🔄 تحديث البيانات - refresh data
  const [editing, setEditing] = useState<RepCollectionRow | null>(null);
  const [openEdits, setOpenEdits] = useState<number | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const query = `rep=${encodeURIComponent(repId)}&range=${range}${range === "month" ? `&month=${month}` : ""}${range === "day" ? `&day=${day}` : ""}`;
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError(null);
    fetch(`/api/sales/collections?${query}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        if (!stopped) setData({ ...(body as CollectionsData), q: query });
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
  // Esc بيقفل النافذة اللي فوق بس (التفاصيل ونافذة التاريخ بيقفلوا نفسهم) - Esc closes only the top layer (the details and date dialogs handle their own)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || opened || document.querySelector("[data-date-move]")) return;
      e.stopPropagation();
      if (editing || deleting) {
        setEditing(null);
        setDeleting(null);
      } else onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose, editing, deleting, opened]);
  const shown = data?.q === query ? data : null;
  const rows = useMemo(() => (shown?.collections ?? []).filter((r) => r.amount > 0 || r.failed > 0 || !!r.gone), [shown]);
  const methods = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) for (const p of r.parts) if (p.state === "posted" && p.amount > 0) m.set(methodKey(p), (m.get(methodKey(p)) ?? 0) + p.amount);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const discount = rows.reduce((s, r) => s + (r.discount ?? 0), 0);
  const total = shown?.totals.amount ?? 0;
  const count = shown?.totals.count ?? 0;
  const periodText =
    range === "day" ? day.split("-").reverse().join("-") : range === "month" ? monthLabel(month) : range === "week" ? "آخر 7 أيام" : range === "yesterday" ? "امبارح" : "النهارده";
  const title = `تحصيلات ${repName ? toEnglishDigits(repName) : ""}`;
  const fileName = `تحصيلات-${repName ?? repId}-${shown?.from ?? ""}${shown && shown.to !== shown.from ? `_${shown.to}` : ""}`.replace(/[\\/:*?"<>|]+/g, " ");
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
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التحصيلات">
      <div className="relative flex max-h-full w-full max-w-[1150px] flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2 border-b border-cardBorder px-4 py-3 sm:px-5">
          <h2 className="text-[22px] font-extrabold text-white sm:text-[24px]">💵 التحصيلات{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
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
              [`الإجمالي — ${periodText}`, shown ? `${money(total)} ج.م` : "—", "text-statusGreen"],
              ["عدد التحصيلات", shown ? String(count) : "—", "text-white"],
              ...methods.map(([k, v]) => [toEnglishDigits(k), money(v), "text-gray-100"]),
              ...(discount > 0 ? [["🏷️ خصم تسوية", money(discount), "text-statusAmber"]] : []),
            ] as [string, string, string][]
          ).map(([label, value, cls]) => (
            <div key={label} className="min-w-[130px] rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5">
              <p className="text-[13px] font-semibold text-gray-400">{label}</p>
              <p className={`font-numbers text-[21px] font-extrabold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-5">
          {error && <p className="py-6 text-center text-lg text-statusRed">{error}</p>}
          {shown && !shown.available && <p className="py-6 text-center text-lg text-statusAmber">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {shown?.available && rows.length === 0 && <p className="py-6 text-center text-lg text-gray-400">مفيش تحصيلات — {periodText}</p>}
          {days.map(([d, list]) => (
            <div key={d} className="mb-3">
              <p className="sticky top-0 z-[1] flex items-baseline justify-between border-b-2 border-brandOrange/60 bg-card py-1 text-[16px] font-extrabold text-white">
                <span dir="ltr" className="font-numbers">{d.split("-").reverse().join("-")}</span>
                <span>
                  <span className="font-numbers text-statusGreen">{money(list.reduce((s, r) => s + r.amount, 0))}</span> ج.م · <span className="font-numbers">{list.length}</span>
                </span>
              </p>
              {canMove && picked.day === d && picked.ids.length > 0 && (
                <PickedBar rows={list.filter((c) => picked.ids.includes(c.id))} onMove={setMoving} onClear={() => setPicked({ day: "", ids: [] })} />
              )}
              <table data-m-cards className="w-full min-w-[900px] border-separate border-spacing-y-1.5 text-[15px]">
                <thead>
                  <tr className="text-[13px] text-gray-400">
                    <th className="px-2 text-start font-semibold">الوقت / الإيصال</th>
                    <th className="px-2 text-start font-semibold">العميل / المنطقة</th>
                    <th className="px-2 text-start font-semibold">المبلغ</th>
                    <th className="px-2 text-start font-semibold">الطريقة / Payment Entry</th>
                    <th className="px-2 text-start font-semibold">المديونية قبل ← بعد</th>
                    <th className="px-2 text-start font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr
                      key={c.id}
                      // الأزرار واللينكات اللي جوه السطر بتشتغل لوحدها - the row's own buttons and links keep working
                      onClick={(e) => !(e.target as HTMLElement).closest("button,a,input,label") && setOpened(c)}
                      className={`cursor-pointer align-top ${c.gone ? "bg-statusRed/15 hover:bg-statusRed/25" : "bg-background/50 hover:bg-white/5"}`}
                    >
                      <td className="rounded-s-xl px-2 py-2 font-numbers text-gray-300">
                        <span className="flex items-center gap-1.5 whitespace-nowrap">
                          {canMove && c.amount > 0 && !c.gone && c.status === "posted" && <PickBox checked={picked.day === d && picked.ids.includes(c.id)} name={c.customerName} onChange={() => setPicked((p) => togglePick(p, d, c.id))} />}
                          {formatTime12(c.time, true)}
                        </span>
                        <span dir="ltr" className="block text-[12px] text-gray-500">{c.receiptNo}</span>
                        <ReceiptPrintButton url={`/api/sales/collections?receipt=${c.id}`} label="🖨️" className="mt-1 rounded-md border border-cardBorder px-1.5 text-[13px] text-gray-300 hover:text-white" />
                      </td>
                      <td className="px-2 py-2">
                        <span className="font-bold text-white">{toEnglishDigits(c.customerName)}</span>
                        {c.area && <span className="block text-[13px] text-gray-400">📍 {toEnglishDigits(c.area)}</span>}
                        {c.note && <span className="block text-[13px] text-gray-400">📝 {c.note}</span>}
                      </td>
                      <td className="px-2 py-2 font-numbers text-[17px] font-extrabold text-statusGreen">
                        {c.gone && !c.amount ? <s className="text-statusRed">{money(c.gone)}</s> : money(c.amount > 0 ? c.amount : c.failed)}
                        {(c.discount ?? 0) > 0 && <span className="block text-[13px] font-bold text-statusAmber">🏷️ خصم {money(c.discount!)}</span>}
                        {(c.discountFailed ?? 0) > 0 && <span className="block text-[12px] font-bold text-statusRed">⚠ خصم {money(c.discountFailed!)} ما اتسجلش</span>}
                      </td>
                      <td className="px-2 py-2">
                        <span className="flex flex-col gap-1">
                          {c.parts.map((p, i) => (
                            <span key={i} className={`flex flex-wrap items-center gap-1.5 ${p.amount > 0 ? "" : "opacity-50"}`}>
                              <span className={p.state === "posted" ? "text-gray-200" : "text-statusRed"}>{toEnglishDigits(p.label)}</span>
                              <span className="font-numbers text-gray-400">{money(p.amount)}</span>
                              {p.via && <span className="text-[12px] text-sky-300">{p.via}</span>}
                              {p.reduced ? <span className="text-[12px] text-statusAmber">(اتشال {money(p.reduced)})</span> : null}
                              {p.pe &&
                                (p.peUrl ? (
                                  <a href={p.peUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-brandBlue/50 px-1.5 font-numbers text-[13px] text-sky-300 hover:bg-brandBlue/15" dir="ltr">
                                    {p.pe} <ExternalLink size={12} />
                                  </a>
                                ) : (
                                  <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{p.pe}</span>
                                ))}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="px-2 py-2 font-numbers whitespace-nowrap text-gray-300">
                        {c.before === null || c.before === undefined ? "—" : money(c.before)} ← <b className="text-white">{c.after === null || c.after === undefined ? "—" : money(c.after)}</b>
                      </td>
                      <td className="rounded-e-xl px-2 py-2">
                        <span className="flex flex-col items-start gap-1.5">
                          <span
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-extrabold ${
                              c.gone ? "bg-statusRed/25 text-statusRed" : c.status === "posted" ? "bg-statusGreen/15 text-statusGreen" : c.status === "posting" ? "bg-sky-400/15 text-sky-300" : "bg-statusRed/15 text-statusRed"
                            }`}
                          >
                            {c.gone ? "⚠️ ملغي من غير بديل" : c.status === "posted" ? "✅ اتسجل" : c.status === "posting" ? "بيتسجل…" : c.status === "partial" ? "⚠ جزء ما اتسجلش" : "⚠ ما اتسجلش"}
                          </span>
                          {(c.edits?.length ?? 0) > 0 && (
                            <button type="button" onClick={() => setOpenEdits(openEdits === c.id ? null : c.id)} className="whitespace-nowrap rounded-full border border-sky-400/50 px-2 text-[13px] font-bold text-sky-300">
                              ✏️ التعديلات ({c.edits!.length})
                            </button>
                          )}
                          <RestoreButton c={c} />
                          {isAdmin && (c.amount > 0 || !!c.gone) && (
                            <button type="button" onClick={() => setDeleting(c)} className="whitespace-nowrap rounded-full border border-statusRed/60 bg-statusRed/10 px-2.5 text-[13px] font-extrabold text-statusRed hover:bg-statusRed/20">
                              🗑️ حذف
                            </button>
                          )}
                          {c.amount > 0 && !c.gone && c.status === "posted" && <DateMoveButton target={{ kind: "collection", id: c.id }} className="rounded-full" />}
                          {canMoney && c.amount > 0 && !c.gone && (
                            <button type="button" onClick={() => setEditing(c)} className="whitespace-nowrap rounded-full border border-brandOrange/60 bg-brandOrange/10 px-2.5 text-[13px] font-extrabold text-brandOrange hover:bg-brandOrange/20">
                              ✏️ تعديل
                            </button>
                          )}
                        </span>
                        {openEdits === c.id && (
                          <ul className="mt-2 flex min-w-[260px] flex-col gap-1 text-[13px]">
                            {c.edits!.map((e) => (
                              <li key={e.id} className="rounded-lg border border-cardBorder bg-card px-2 py-1">
                                <span className={e.status === "done" ? "text-statusGreen" : e.status === "posting" ? "text-statusAmber" : "text-statusRed"}>
                                  {e.status === "done" ? "✅" : e.status === "posting" ? "⏳" : "⚠"}
                                </span>{" "}
                                <span className="text-gray-200">{toEnglishDigits(e.summary)}</span>
                                <span className="block text-gray-500">
                                  {opActorLabel(toEnglishDigits(e.by), e.byRole === "rep" ? "rep" : "user")} ·{" "}
                                  {new Date(e.at).toLocaleString("en-GB", { timeZone: "Africa/Cairo", hour12: true, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                                </span>
                                {e.docs.map((d) =>
                                  d.url ? (
                                    <a key={d.name} href={d.url} target="_blank" rel="noreferrer" dir="ltr" className="me-2 font-numbers text-sky-300 hover:underline">
                                      {d.name} ↗
                                    </a>
                                  ) : (
                                    <span key={d.name} dir="ltr" className="me-2 font-numbers text-gray-400">
                                      {d.name}
                                    </span>
                                  )
                                )}
                                {e.error && <span className="block text-statusRed">{e.error}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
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
        <PrintPage rows={rows} title={title} sub={periodText} methods={methods} total={total} count={count} discount={discount} pageRef={pageRef} />
      </div>
      {opened && <CollectionSheet id={opened.id} row={opened} onClose={() => setOpened(null)} />}
      {moving && (
        <DateMoveDialog
          many={moving}
          onClose={() => {
            setMoving(null);
            setPicked({ day: "", ids: [] });
          }}
        />
      )}
      {deleting && <DeleteDialog c={deleting} onClose={() => setDeleting(null)} onDone={() => setTick((t) => t + 1)} />}
      {editing && <EditDialog c={editing} onClose={() => setEditing(null)} onDone={() => setTick((t) => t + 1)} />}
    </div>
  );
}
