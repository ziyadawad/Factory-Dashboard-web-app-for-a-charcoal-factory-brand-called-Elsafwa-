"use client";

// 🧾 سجل العمليات: كل حركة مخزون في أي مخزن (الداشبورد + يدوي في ERPNext + أبلكيشن البيع)، بفلاتر المخزن والنوع والشخص والفترة. التعديل والإلغاء
// للأدمن بس، وبتحذير لو المستند يدوي
// The operations log: every stock movement in any warehouse (the dashboard, by hand in ERPNext, the sales app), filtered by warehouse, type,
// person and dates. Editing and cancelling for admins only, with a warning on hand-made documents
import { useState } from "react";
import { addDays } from "@/lib/cairo-day";
import type { MoveKind, StockMove, StockMoves, StockPayload } from "@/lib/stock-admin-types";
import { usePolling } from "@/lib/usePolling";
import { ChangeDialog } from "./StockDialogs";
import { GROUPS, matches, qtyText, shortTitle, warehousesIn } from "./stock-shared";
import { btnPlain, btnRed, card, errorText, field, getJson } from "./ui";

export const KIND_TEXT: Record<MoveKind, string> = {
  fill: "🏭 تعبئة", load: "🚚 تحميل", unload: "📤 تفريغ", issue: "➖ صرف", transfer: "🔁 تحويل", count: "⚖️ جرد", sale: "🧾 مبيعات", return: "↩️ مرتجع", receipt: "➕ إضافة", buy: "🛒 شراء", prep: "🔧 تجهيز خامات",
};
const SOURCE_AR: Record<StockMove["source"], string> = { page: "من الصفحة دي", van: "طلبات التحميل", app: "من التطبيق", manual: "يدوي في ERPNext" };
const ERP_AR: Record<string, string> = { "Stock Reconciliation": "", "Sales Invoice": "", "Purchase Invoice": "", "Material Receipt": "", "Material Issue": "", "Material Transfer": "", Manufacture: "", Repack: "", "Material Transfer for Manufacture": "" };
const dayText = (d: string) => d.split("-").reverse().join("/");
// من غير تواريخ = آخر 7 أيام (نفس طلب القايمة الرئيسية) - no dates = the last 7 days (the same request the menu makes)
export const movesUrl = (from = "", to = "") => `/api/control/stock?view=moves${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
const PAGE = 40;

export default function StockLog({ data, admin, active, first }: { data: StockPayload; admin: boolean; active: boolean; first: string }) {
  const [range, setRange] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const { data: list, error, isValidating } = usePolling<StockMoves>(movesUrl(range.from, range.to), getJson, 120_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [wh, setWh] = useState(first);
  const [who, setWho] = useState("");
  const [source, setSource] = useState("");
  const [count, setCount] = useState(PAGE);
  const [change, setChange] = useState<{ action: "edit" | "cancel"; move: StockMove } | null>(null);
  const today = data.today;
  const from = range.from || list?.from || today;
  const to = range.to || list?.to || today;
  // اللي قدامك فترة قديمة لسه بتتغير - what shows is the previous range, still being replaced
  const stale = !!list && isValidating && ((!!range.from && list.from !== range.from) || (!!range.to && list.to !== range.to));
  const moves = list?.moves ?? [];
  const picked = <T,>(set: (v: T) => void) => (v: T) => (set(v), setCount(PAGE));
  const inWh = new Set(!wh ? [] : wh.startsWith("group:") ? data.warehouses.filter((w) => w.group === wh.slice(6)).map((w) => w.name) : [wh]);
  const shown = moves.filter((m) => (!kind || m.kind === kind) && (!who || m.who === who) && (!source || m.source === source) && (!wh || m.lines.some((l) => inWh.has(l.from ?? "") || inWh.has(l.to ?? ""))) && matches(q, `${m.name} ${m.who} ${m.party ?? ""} ${m.note} ${m.lines.map((l) => l.name).join(" ")}`));
  const title = (w: string | null) => { const x = w ? data.warehouses.find((y) => y.name === w) : null; return x ? shortTitle(x) : (w ?? "").replace(/ - AC$/, ""); };
  const quick = [{ label: "النهارده", from: today }, { label: "7 أيام", from: addDays(today, -6) }, { label: "30 يوم", from: addDays(today, -29) }];
  const pick = (next: { from: string; to: string }) => (setRange(next), setCount(PAGE));
  // المسار على مستوى الحركة لو كل السطور زي بعض - the route once, when every line shares it
  const routeOf = (m: StockMove) => {
    const [f, t] = [Array.from(new Set(m.lines.map((l) => l.from))), Array.from(new Set(m.lines.map((l) => l.to)))];
    if (f.length !== 1 || t.length !== 1) return null;
    if (m.kind === "count") return title(t[0]);
    return `${f[0] ? title(f[0]) : m.party ?? (m.kind === "receipt" ? "إضافة" : "—")} ← ${t[0] ? title(t[0]) : m.party ?? "صرف"}`;
  };
  return (
    <section data-stock-log className={`${card} flex flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        {quick.map((r) => <button key={r.label} type="button" aria-pressed={from === r.from && to === today} onClick={() => pick({ from: r.from, to: "" })} className={`min-h-[42px] rounded-xl border px-3 text-[15px] font-bold max-[1023px]:min-h-[44px] max-sm:flex-1 ${from === r.from && to === today ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/50 text-gray-300 hover:bg-cardBorder"}`}>{r.label}</button>)}
        <label className="flex items-center gap-1.5 text-[14px] text-gray-400 max-sm:w-full">من <input type="date" aria-label="من يوم" value={from} max={to} onChange={(e) => e.target.value && pick({ from: e.target.value, to: range.to })} className={`${field} flex-1 font-numbers !text-[15px]`} /></label>
        <label className="flex items-center gap-1.5 text-[14px] text-gray-400 max-sm:w-full">لـ <input type="date" aria-label="لحد يوم" value={to} max={today} onChange={(e) => e.target.value && pick({ from, to: e.target.value })} className={`${field} flex-1 font-numbers !text-[15px]`} /></label>
        <span className="ms-auto text-[15px] text-gray-300">{stale ? "بيجيب الفترة…" : <><b className="font-numbers text-white">{shown.length.toLocaleString("en-US")}</b> حركة</>}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 min-[1024px]:grid-cols-5">
        <input value={q} onChange={(e) => picked(setQ)(e.target.value)} placeholder="🔎 صنف / رقم / عميل…" aria-label="بحث في الحركات" className={`${field} max-[1023px]:col-span-2`} />
        <select value={wh} onChange={(e) => picked(setWh)(e.target.value)} aria-label="مخزن الحركة" className={field}>
          <option value="">كل المخازن</option>
          {GROUPS.map((g) => {
            const of = warehousesIn(data, g.id);
            return of.length ? (
              <optgroup key={g.id} label={g.title}>
                {of.length > 1 && <option value={`group:${g.id}`}>كل {g.title}</option>}
                {of.map((w) => <option key={w.name} value={w.name}>{w.title}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
        <select value={kind} onChange={(e) => picked(setKind)(e.target.value)} aria-label="النوع" className={field}>
          <option value="">كل الأنواع</option>
          {(Object.keys(KIND_TEXT) as MoveKind[]).map((k) => <option key={k} value={k}>{KIND_TEXT[k]}</option>)}
        </select>
        <select value={who} onChange={(e) => picked(setWho)(e.target.value)} aria-label="مين" className={field}>
          <option value="">كل الناس</option>
          {Array.from(new Set([...moves.map((m) => m.who), ...(who ? [who] : [])])).sort((a, b) => a.localeCompare(b, "ar")).map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
        <select value={source} onChange={(e) => picked(setSource)(e.target.value)} aria-label="المصدر" className={field}>
          <option value="">أي مصدر</option>
          {(Object.keys(SOURCE_AR) as StockMove["source"][]).map((k) => <option key={k} value={k}>{SOURCE_AR[k]}</option>)}
        </select>
      </div>
      {error && <p className="py-2 text-center text-[15px] font-bold text-statusRed">{errorText(error)}</p>}
      {!list && !error && <p className="py-6 text-center text-gray-400">جاري التحميل…</p>}
      <ul className={`flex flex-col gap-2 ${stale ? "opacity-50" : ""}`}>
        {shown.slice(0, count).map((m) => {
          const dead = m.status === "cancelled";
          const stockDoc = m.doctype === "Stock Entry" || m.doctype === "Stock Reconciliation";
          const route = routeOf(m);
          return (
            <li key={m.name} data-move={m.kind} className={`rounded-xl border bg-background/40 p-3 ${dead ? "border-cardBorder/50 opacity-60" : "border-cardBorder"}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <b className="text-[16px] text-white">{KIND_TEXT[m.kind]}{m.type in ERP_AR ? "" : ` (${m.type})`}</b>
                {route && <span className="text-[15px] font-bold text-sky-200">{route}</span>}
                <span className="font-numbers text-[13px] text-gray-400">{dayText(m.date)} {m.time}</span>
                <span className="text-[14px] font-bold text-gray-200">👤 {m.who}</span>
                <span className={`rounded-full border px-2 text-[12px] font-bold ${m.source === "manual" ? "border-statusRed/50 text-statusRed" : "border-cardBorder text-gray-300"}`}>{SOURCE_AR[m.source]}</span>
                {dead && <span className="rounded-full bg-statusRed/15 px-2 text-[12px] font-bold text-statusRed">{m.replacedBy ? <>اتعدل ← <bdi>{m.replacedBy}</bdi></> : "ملغي"}</span>}
                <a href={m.url} target="_blank" rel="noreferrer" title={m.name} className="inline-flex items-center text-[13px] text-sky-300 hover:underline max-[1023px]:min-h-[44px]">↗ ERPNext&nbsp;<bdi className="font-numbers text-gray-500">{m.name}</bdi></a>
                {admin && !dead && stockDoc && (
                  <span className="ms-auto flex gap-2 max-[1023px]:ms-0 max-[1023px]:w-full">
                    <button type="button" disabled={!!m.noEdit} title={m.noEdit ?? undefined} onClick={() => setChange({ action: "edit", move: m })} className={`${btnPlain} max-[1023px]:flex-1`}>✏️ تعديل</button>
                    <button type="button" disabled={!!m.noCancel} title={m.noCancel ?? undefined} onClick={() => setChange({ action: "cancel", move: m })} className={`${btnRed} max-[1023px]:flex-1`}>🗑️ إلغاء</button>
                  </span>
                )}
              </div>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[14px] text-gray-300">
                {m.lines.map((l, i) => (
                  <span key={i}>{l.name} <b className={`font-numbers ${l.from && !l.to ? "text-statusRed" : l.to && !l.from ? "text-statusGreen" : "text-white"}`}>{l.from && !l.to ? "−" : l.to && !l.from && m.kind !== "count" ? "+" : ""}{qtyText(l.qty)}</b> <span className="text-[12px] text-gray-500">{l.uom}{route ? "" : ` · ${l.from && l.to ? `${title(l.from)} ← ${title(l.to)}` : title(l.from ?? l.to)}`}</span></span>
                ))}
              </p>
              {m.note && <p className="mt-1 whitespace-pre-line break-words text-[13px] text-gray-400">{m.note}</p>}
              {admin && !dead && stockDoc && (m.noEdit || m.noCancel) && <p className="mt-1 text-[12px] text-gray-500">🔒 {m.noCancel ?? `التعديل: ${m.noEdit}`}</p>}
            </li>
          );
        })}
      </ul>
      {list && !shown.length && <p className="py-6 text-center text-gray-400">مفيش حركات بالفلتر ده</p>}
      {shown.length > count && <button type="button" onClick={() => setCount((c) => c + PAGE)} className={btnPlain}>كمان ({shown.length - count})</button>}
      {list && <p className="text-[12px] text-gray-500">من {dayText(list.from)} لـ {dayText(list.to)} · أطول فترة {list.maxDays} يوم · الملغي والمتعدل بيبان باهت · الفواتير بتتعدل من صفحتها</p>}
      {change && <ChangeDialog action={change.action} move={change.move} data={data} onClose={() => setChange(null)} />}
    </section>
  );
}
