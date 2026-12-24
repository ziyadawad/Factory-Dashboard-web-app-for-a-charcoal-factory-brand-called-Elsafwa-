"use client";

// 📒 كشف خزنة المندوب: شاشة لايف (من GL حساب خزنته، بتتبني من تاني كل مرة تتفتح) — فترة، 6 خانات بتفلتر الجدول، جدول بالأيام
// (أول اليوم · دخول · سحب · صرف · آخر اليوم)، لينكات ERPNext، وتفاصيلنا لما تدوس على السطر. الطباعة / الصورة / PDF = نفس
// المحتوى في صفحة بيضا نضيفة. تطبيق المناديب: نفس الشاشة، قراية بس، من غير لينكات ERPNext. وملخص صغير لشاشة التوريد
// A rep's cash statement: a live screen (from his box's GL, rebuilt on every open) — a period, 6 boxes that filter the
// table, a table by day (opening · in · drawn · spent · closing), ERPNext links, our details on a row click. Print / image
// / PDF = the same content on a clean white page. The reps' app: the same screen, read only, no ERPNext links. And a small
// summary for the deposit dialog
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { X } from "lucide-react";
import { DateButton } from "./DatePick";
import type { LedgerEntry, LedgerKind, LedgerRange, RepLedger } from "@/lib/rep-ledger";
import type { ActivityEvent } from "@/lib/types";
import type { RepReceipt } from "@/lib/rep-types";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";
import { downloadPdf, downloadPng, printNode } from "./DayReport";
import PeriodChips, { dayOfPeriod, periodOfDay } from "./PeriodChips";
import { DateMoveButton, type MoveTargetInput } from "./DateMoveDialog";

// تفاصيل المستند (الداشبورد بس — بتتحمل لما تتطلب) - document details (dashboard only — loaded on demand)
const ActivityDetailsPanel = dynamic(() => import("./ActivityDetailsPanel"), { ssr: false });

const W = 794;
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const C = { text: "#1d2230", muted: "#5b6577", line: "#e2ddd5", zebra: "#f7f8fa", card: "#fbfaf8", head: "#c9500a", green: "#15803d", red: "#b91c1c", blue: "#1d4ed8", amber: "#b45309" };
const WEEKDAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const ltr = (text: string) => `\u2066${text}\u2069`;
const n = (v: number) => (v < 0 ? ltr(formatNumber(Math.round(v * 100) / 100)) : formatNumber(Math.round(v * 100) / 100));
const signed = (v: number) => (v > 0 ? `+${n(v)}` : n(v));
const dmy = (date: string) => date.split("-").reverse().join("-");
const dayName = (date: string) => `${WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
export const KIND_LABEL: Record<LedgerKind, string> = {
  sale: "🧾 بيع نقدي",
  collection: "💵 تحصيل نقدي",
  fix: "↩️ تصحيح داخل",
  settlement: "⬆️ سحب الإدارة",
  change: "✏️ تغيير طريقة دفع",
  edit: "✏️ تعديل فاتورة",
  expense: "💸 صرف",
  in: "⬅️ داخل",
  out: "➡️ خارج",
};
export const RANGES: [LedgerRange, string][] = [
  ["today", "النهارده"],
  ["yesterday", "امبارح"],
  ["week", "الأسبوع"],
  ["month", "الشهر"],
  ["settle", "من آخر توريد"],
];

// ===== التصنيف والفلاتر - categories and filters =====
// in = كل اللي مش سحب ولا صرف (بيع / تحصيل / تصحيحات / حركات تانية) عشان الافتتاحي + الصافي = النهائي بالظبط
// in = everything but drawn / spent (sales / collections / corrections / other moves) so opening + net = final exactly
type Cat = "in" | "draw" | "expense";
const catOf = (e: LedgerEntry): Cat => (e.kind === "settlement" ? "draw" : e.kind === "expense" ? "expense" : "in");
type TypeFilter = "all" | "in" | "sale" | "collection" | "draw" | "expense" | "other";
const TYPE_CHIPS: [TypeFilter, string][] = [
  ["all", "الكل"],
  ["sale", "🧾 مبيعات"],
  ["collection", "💵 تحصيل"],
  ["draw", "⬆️ سحب الإدارة"],
  ["expense", "💸 صرف"],
  ["other", "↔️ تاني"],
];
const typeOf = (e: LedgerEntry): Exclude<TypeFilter, "all" | "in"> =>
  e.kind === "sale" ? "sale" : e.kind === "collection" ? "collection" : e.kind === "settlement" ? "draw" : e.kind === "expense" ? "expense" : "other";
const TYPE_LABEL: Record<TypeFilter, string> = { all: "الكل", in: "⬇️ دخول", sale: "🧾 مبيعات", collection: "💵 تحصيل", draw: "⬆️ سحب الإدارة", expense: "💸 صرف", other: "↔️ تاني" };
const sum = (list: LedgerEntry[]) => Math.round(list.reduce((s, e) => s + e.amount, 0) * 100) / 100;
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const when = (e: LedgerEntry) => `${dm(e.date)} ${e.time ? formatTime12(e.time, true) : ""}`;
// سحب الإدارة: مين عمله بدل "الخزينة الرئيسية" - a drawing: who did it instead of "the main treasury"
// 📅 السطر ده ينفع يتنقل ليوم تاني؟ (بيع / تحصيل / صرف، وتصحيح الفاتورة ليوم فاتورته؛ مش توريد) - can this row move to another day?
const moveTargetOf = (e: LedgerEntry): MoveTargetInput | null => {
  if (e.correction) {
    const doc = e.docs.find((x) => x.name === e.pe && (x.doctype === "Payment Entry" || x.doctype === "Journal Entry"));
    return doc ? { doctype: doc.doctype, name: doc.name } : null;
  }
  if (e.kind === "expense") return e.open && "expense" in e.open ? { kind: "expense", id: e.open.expense } : null;
  if (e.kind !== "sale" && e.kind !== "collection") return null;
  const doc = e.docs.find((x) => x.name === e.pe) ?? e.docs[0];
  return doc && (doc.doctype === "Payment Entry" || doc.doctype === "Sales Invoice") ? { doctype: doc.doctype, name: doc.name } : null;
};
const partyOf = (e: LedgerEntry) => (e.kind === "settlement" ? `⬆️ للخزينة الرئيسية — ${e.by}` : e.party);

type View = { type: TypeFilter; q: string; corrections: boolean };
function visible(l: RepLedger, v: View): LedgerEntry[] {
  const q = v.q.trim().toLowerCase();
  return l.days
    .flatMap((d) => d.entries)
    .filter((e) => {
      if (e.correction && !v.corrections) return false;
      if (v.type === "in" ? catOf(e) !== "in" : v.type !== "all" && typeOf(e) !== v.type) return false;
      if (q && ![e.party, e.ref, e.pe, e.note, e.by, ...e.docs.map((x) => x.name)].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
}
function boxesOf(l: RepLedger) {
  const all = l.days.flatMap((d) => d.entries);
  const inn = sum(all.filter((e) => catOf(e) === "in"));
  const corr = sum(all.filter((e) => catOf(e) === "in" && (e.correction || typeOf(e) === "other")));
  const draw = sum(all.filter((e) => catOf(e) === "draw"));
  const exp = sum(all.filter((e) => catOf(e) === "expense"));
  const net = Math.round((inn + draw + exp) * 100) / 100;
  return { opening: l.opening, inn, corr, draw, exp, net, final: Math.round((l.opening + net) * 100) / 100 };
}
const periodText = (l: RepLedger, custom: boolean) => `${custom ? "" : `${RANGES.find(([r]) => r === l.range)?.[1] ?? ""} · `}${dmy(l.from)}${l.to !== l.from ? ` ← ${dmy(l.to)}` : ""}`;

// ===== الصفحة البيضا للتصدير (ستايل inline عشان الصورة تطلع زي ما هي) - the white export page (inline styles) =====
function LedgerPage({ l, v, custom, pageRef }: { l: RepLedger; v: View; custom: boolean; pageRef: React.Ref<HTMLDivElement> }) {
  const b = boxesOf(l);
  const shown = new Set(visible(l, v));
  const cell: React.CSSProperties = { padding: "4px 6px", borderBottom: `1px solid ${C.line}`, verticalAlign: "top" };
  return (
    <div ref={pageRef} dir="rtl" lang="ar" style={{ width: W, minHeight: 1123, background: "#fff", color: C.text, fontFamily: FONT, padding: "28px 32px", boxSizing: "border-box", fontSize: 12.5 }}>
      <div data-row style={{ display: "flex", alignItems: "baseline", gap: 12, borderBottom: `3px solid ${C.head}`, paddingBottom: 8 }}>
        <div style={{ fontSize: 23, fontWeight: 900 }}>📒 كشف خزنة {toEnglishDigits(l.rep.name)}</div>
        <div style={{ color: C.muted }}>{toEnglishDigits(l.account)}</div>
        <div style={{ marginInlineStart: "auto", color: C.muted }}>{periodText(l, custom)}</div>
      </div>
      <div data-row style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6, marginTop: 12 }}>
        {[
          ["🏁 الافتتاحي", n(b.opening), C.text],
          ["⬇️ دخول", n(b.inn), C.green],
          ["⬆️ سحب الإدارة", n(b.draw), C.red],
          ["💸 صرف المندوب", n(b.exp), C.red],
          ["🟰 صافي الفترة", signed(b.net), b.net >= 0 ? C.green : C.red],
          ["💼 النهائي", n(b.final), C.head],
        ].map(([label, value, color]) => (
          <div key={label} style={{ border: `1px solid ${C.line}`, background: C.card, borderRadius: 8, padding: "5px 8px" }}>
            <div style={{ color: C.muted, fontSize: 11 }}>{label}</div>
            <div style={{ fontSize: 17, fontWeight: 900, color }}>{value}</div>
          </div>
        ))}
      </div>
      {(v.type !== "all" || v.q || v.corrections) && (
        <div data-row style={{ marginTop: 6, color: C.muted, fontSize: 11 }}>
          الفلتر: {TYPE_LABEL[v.type]}
          {v.q ? ` · بحث "${v.q}"` : ""}
          {v.corrections ? " · مع التصحيحات" : ""}
        </div>
      )}
      {l.days.length === 0 && <div style={{ marginTop: 24, color: C.muted, fontSize: 15 }}>مفيش حركة نقدي في الفترة دي</div>}
      {l.days.map((d) => {
        const rows = d.entries.filter((e) => shown.has(e));
        const c = (k: Cat) => sum(d.entries.filter((e) => catOf(e) === k));
        return (
          <table key={d.date} style={{ width: "100%", borderCollapse: "collapse", marginTop: 12 }}>
            <thead>
              <tr>
                <th colSpan={6} style={{ textAlign: "start", background: "#fff4ea", padding: "5px 8px", borderBottom: `2px solid ${C.head}`, fontSize: 13 }}>
                  {dayName(d.date)} — أول اليوم <b>{n(d.opening)}</b> · دخول <span style={{ color: C.green }}>{n(c("in"))}</span> · سحب <span style={{ color: C.red }}>{n(c("draw"))}</span> · صرف{" "}
                  <span style={{ color: C.red }}>{n(c("expense"))}</span> · آخر اليوم <b style={{ color: C.head }}>{n(d.closing)}</b>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e, i) => (
                <tr key={`${e.pe}-${i}`} data-row style={{ background: i % 2 ? C.zebra : "#fff" }}>
                  <td style={{ ...cell, width: 70, color: C.muted, whiteSpace: "nowrap" }}>{e.time ? formatTime12(e.time, true) : ""}</td>
                  <td style={{ ...cell, width: 96, fontWeight: 700 }}>{e.correction ? "✏️ تصحيح" : TYPE_LABEL[typeOf(e)]}</td>
                  <td style={cell}>
                    {toEnglishDigits(partyOf(e))}
                    {e.late && (
                      <span style={{ color: C.amber, fontSize: 10.5 }}>
                        {" "}
                        · 📅 متأخر (اتسجل {dm(e.enteredAt)} {formatTime12(e.enteredAt.slice(11, 16), true)})
                      </span>
                    )}
                    {e.note && <div style={{ color: C.muted, fontSize: 10.5 }}>{toEnglishDigits(e.note)}</div>}
                  </td>
                  <td style={{ ...cell, width: 88, color: C.muted, fontSize: 11 }}>{toEnglishDigits(e.by)}</td>
                  <td style={{ ...cell, width: 80, textAlign: "left", fontWeight: 900, color: e.amount >= 0 ? C.green : C.red }}>{signed(e.amount)}</td>
                  <td style={{ ...cell, width: 80, textAlign: "left" }}>{n(e.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
      <div data-row style={{ marginTop: 14, color: C.muted, fontSize: 10.5 }}>
        من ERPNext (GL) — اتعمل {new Date(l.generatedAt).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo" })}
      </div>
    </div>
  );
}

// ===== 💸 تفاصيل صرف (الإيصال + الصورة) - an expense's details (the receipt + the photo) =====
function ExpenseDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const [r, setR] = useState<RepReceipt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState(true);
  useEffect(() => {
    fetch(`/api/sales/expenses?receipt=${id}`, { cache: "no-store" })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
        setR(j.receipt as RepReceipt);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "مش متاح"));
  }, [id]);
  return (
    <div className="fixed inset-0 below-hdr z-[90] flex items-center justify-center bg-black/75 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="تفاصيل الصرف">
      <div className="w-full max-w-[520px] max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[19px] font-extrabold text-white">
            💸 {r?.expenseType ?? "صرف"}{" "}
            <span dir="ltr" className="font-numbers text-[14px] text-gray-400">
              {r?.name}
            </span>
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder p-1.5 text-gray-300 hover:text-white">
            <X size={20} />
          </button>
        </div>
        {!r ? (
          <p className="text-gray-400">{err ?? "جاري التحميل…"}</p>
        ) : (
          <>
            <p className="font-numbers text-[26px] font-extrabold text-statusAmber">{n(r.total)} ج.م</p>
            <p className="text-gray-200">📝 {toEnglishDigits(r.note ?? "")}</p>
            <p className="text-[14px] text-gray-400">
              📅 تاريخ الصرف: <b className="font-numbers text-gray-200">{r.expenseDate ? dm(r.expenseDate) : "—"}</b>
              {r.late ? <span className="text-statusAmber"> · متأخر</span> : null} — وقت التسجيل:{" "}
              <b className="font-numbers text-gray-200">{r.enteredAt ? `${dm(r.enteredAt)} ${r.enteredAt.slice(11, 16)}` : `${r.date} ${r.time}`}</b>
            </p>
            <p className="text-[14px] text-gray-400">
              الخزنة: <span className="font-numbers">{r.previousBalance === null ? "—" : n(r.previousBalance)}</span> ← <span className="font-numbers">{r.newBalance === null ? "—" : n(r.newBalance)}</span>
            </p>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/sales/expenses/photo?id=${id}`} alt="صورة البون" onError={() => setPhoto(false)} className="max-h-[50vh] w-full rounded-xl bg-black/30 object-contain" />
            ) : (
              <p className="text-[13px] text-gray-500">مفيش صورة بون</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// خانة فوق الجدول (الضغط بيفلتر) - a box above the table (a click filters)
function SummaryBox({ label, value, tone, sub, on, onClick }: { label: string; value: string; tone: string; sub?: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`min-w-0 rounded-xl border px-3 py-2 text-start transition-colors hover:border-brandOrange/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brandOrange ${on ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-background/60"}`}
    >
      <span className="block truncate text-[13px] font-semibold text-gray-400">{label}</span>
      <span dir="ltr" className={`block font-numbers text-[22px] font-extrabold leading-tight ${tone}`} style={{ textAlign: "right" }}>
        {value}
      </span>
      {sub && <span className="block truncate text-[11px] text-gray-500" title={sub}>{sub}</span>}
    </button>
  );
}

// ===== الشاشة: الفترة + الخانات + الجدول - the screen: the period + the boxes + the table =====
export type LedgerQuery = { range: LedgerRange } | { from: string; to: string };
export const ledgerQs = (q: LedgerQuery) => ("range" in q ? `range=${q.range}` : `from=${q.from}&to=${q.to}`);
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());

export function LedgerSheet({ title, load, onClose, initialRange = "today" }: { title: string; load: (q: LedgerQuery) => Promise<RepLedger>; onClose: () => void; initialRange?: LedgerRange }) {
  const [query, setQuery] = useState<LedgerQuery>({ range: initialRange });
  const [data, setData] = useState<RepLedger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<View>({ type: "all", q: "", corrections: false });
  const [from, setFrom] = useState(cairoToday());
  const [to, setTo] = useState(cairoToday());
  const [doc, setDoc] = useState<{ doctype: string; name: string; title: string } | null>(null);
  const [expense, setExpense] = useState<number | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const key = ledgerQs(query);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    loadRef
      .current(query)
      .then((d) => {
        if (!live) return;
        setData(d);
        setFrom(d.from);
        setTo(d.to);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const b = useMemo(() => (data ? boxesOf(data) : null), [data]);
  const shown = useMemo(() => new Set(data ? visible(data, view) : []), [data, view]);
  const corrCount = data ? data.days.flatMap((d) => d.entries).filter((e) => e.correction).length : 0;
  const custom = "from" in query;
  const save = async (kind: "png" | "pdf" | "print") => {
    if (!page.current || !data || busy) return;
    setBusy(kind);
    try {
      const name = `كشف-خزنة-${data.rep.name}-${data.from}${data.to !== data.from ? `-${data.to}` : ""}`.replace(/[\\/:*?"<>|]+/g, " ");
      await (kind === "png" ? downloadPng(page.current, name) : kind === "pdf" ? downloadPdf(page.current, name) : printNode(page.current, name));
    } catch {
      setError("التصدير ما نفعش — جرب تاني");
    } finally {
      setBusy(null);
    }
  };
  const openRow = (e: LedgerEntry) => {
    if (!e.open) return;
    if ("expense" in e.open) setExpense(e.open.expense);
    else setDoc({ ...e.open, title: `${e.correction ? "✏️ تصحيح" : TYPE_LABEL[typeOf(e)]} — ${toEnglishDigits(partyOf(e))}` });
  };
  const filterBy = (t: TypeFilter) => setView((v) => ({ ...v, type: v.type === t ? "all" : t }));
  const btn = "rounded-xl border border-cardBorder bg-background/70 px-3 py-1.5 font-bold text-gray-100 hover:text-white disabled:opacity-50";
  const cols = data?.forRep ? 6 : 7;

  return (
    <div className="fixed inset-0 below-hdr z-[80] flex items-center justify-center bg-black/75 p-2 sm:p-3" onClick={onClose} role="dialog" aria-modal="true" aria-label="كشف الخزنة">
      <div className="w-full max-w-[1500px] h-full rounded-2xl border border-cardBorder bg-card flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* A. الفترة + التصدير - the period + export */}
        <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-cardBorder px-3 py-2">
          <h2 className="text-[19px] font-extrabold text-white">📒 {title}</h2>
          {/* 📅 النهارده · امبارح · أول امبارح (بتواريخهم) · الأسبوع · الشهر · من آخر توريد · يوم تاني - the shared chips */}
          <PeriodChips
            value={!custom ? { id: query.range } : query.from === query.to ? periodOfDay(query.from) : null}
            onChange={(p) => {
              const day = p.id === "before" || p.id === "day" ? dayOfPeriod(p) : null;
              if (day) setQuery({ from: day, to: day });
              else if (p.id !== "before" && p.id !== "day") setQuery({ range: p.id });
            }}
          />
          <div className={`flex items-center gap-1 rounded-xl border px-2 py-0.5 text-[14px] ${custom && query.from !== query.to ? "border-brandOrange" : "border-cardBorder"}`}>
            <span className="text-gray-400">من</span>
            <DateButton value={from} max={to < cairoToday() ? to : cairoToday()} title="من" active={custom} onChange={(d) => d && setFrom(d)} className="!h-8" />
            <span className="text-gray-400">لحد</span>
            <DateButton value={to} min={from} max={cairoToday()} title="لحد" active={custom} onChange={(d) => d && setTo(d)} className="!h-8" />
            <button type="button" onClick={() => setQuery({ from, to })} className="rounded-lg bg-brandOrange/80 px-2 font-bold text-white hover:bg-brandOrange">
              عرض
            </button>
          </div>
          <span className="flex-1" />
          <button type="button" disabled={!data || !!busy} onClick={() => save("print")} className={btn}>
            {busy === "print" ? "…" : "🖨️ طباعة"}
          </button>
          <button type="button" disabled={!data || !!busy} onClick={() => save("png")} className={btn}>
            {busy === "png" ? "…" : "🖼️ صورة"}
          </button>
          <button type="button" disabled={!data || !!busy} onClick={() => save("pdf")} className={btn}>
            {busy === "pdf" ? "…" : "📄 PDF"}
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-1.5 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>

        {!data || !b ? (
          <p className="p-6 text-center text-gray-400">{error ?? "جاري التحميل من ERPNext…"}</p>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto p-3 flex flex-col gap-3">
            <p className="text-[13px] text-gray-500">
              {toEnglishDigits(data.account)} · {periodText(data, custom)}
            </p>
            {/* B. الخانات (الضغط بيفلتر الجدول) - the boxes (a click filters the table) */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              <SummaryBox label="🏁 الرصيد الافتتاحي" value={n(b.opening)} tone="text-white" sub={`قبل ${dmy(data.from)} (فيه الرصيد السابق قبل النظام)`} on={false} onClick={() => setView((v) => ({ ...v, type: "all" }))} />
              <SummaryBox label="⬇️ دخول" value={n(b.inn)} tone="text-statusGreen" sub={b.corr ? `منها تصحيحات / حركات تانية ${signed(b.corr)}` : "مبيعات + تحصيلات نقدي"} on={view.type === "in"} onClick={() => filterBy("in")} />
              <SummaryBox label="⬆️ سحب الإدارة" value={n(b.draw)} tone="text-statusRed" sub="للخزينة الرئيسية" on={view.type === "draw"} onClick={() => filterBy("draw")} />
              <SummaryBox label="💸 صرف المندوب" value={n(b.exp)} tone="text-statusRed" sub="من تاب الصرف" on={view.type === "expense"} onClick={() => filterBy("expense")} />
              <SummaryBox label="🟰 صافي الفترة" value={signed(b.net)} tone={b.net >= 0 ? "text-statusGreen" : "text-statusRed"} sub="دخول − سحب − صرف" on={false} onClick={() => setView((v) => ({ ...v, type: "all" }))} />
              <SummaryBox
                label="💼 الرصيد النهائي"
                value={n(b.final)}
                tone="text-brandOrange"
                sub={Math.abs(b.final - data.erpClosing) < 0.01 ? `= رصيد ERPNext يوم ${dm(data.to)} ✓` : `ERPNext يوم ${dm(data.to)}: ${n(data.erpClosing)} — الفرق تصحيحات اتسجلت بعدها ومحسوبة على يومها`}
                on={false}
                onClick={() => setView((v) => ({ ...v, type: "all" }))}
              />
            </div>
            {/* C. الفلاتر - the filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              {TYPE_CHIPS.map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={view.type === t}
                  onClick={() => setView((v) => ({ ...v, type: t }))}
                  className={`rounded-full border px-3 py-0.5 text-[14px] font-bold ${view.type === t ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`}
                >
                  {label}
                </button>
              ))}
              <input
                value={view.q}
                onChange={(e) => setView((v) => ({ ...v, q: e.target.value }))}
                placeholder="🔍 عميل / مستند / سبب"
                aria-label="بحث"
                className="min-w-[180px] flex-1 rounded-xl border border-cardBorder bg-background/60 px-3 py-1 text-[14px] text-white outline-none focus:border-brandOrange"
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-[14px] text-gray-300">
                <input type="checkbox" checked={view.corrections} onChange={(e) => setView((v) => ({ ...v, corrections: e.target.checked }))} />
                إظهار التصحيحات{corrCount ? ` (${corrCount})` : ""}
              </label>
            </div>
            {/* الجدول بالأيام - the table by day */}
            {data.days.length === 0 ? (
              <p className="p-6 text-center text-gray-500">مفيش حركة نقدي في الفترة دي</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-cardBorder">
                <table className="w-full min-w-[860px] text-[14px]">
                  <thead className="bg-card text-[13px] text-gray-400">
                    <tr>
                      <th className="px-2 py-1.5 text-start">التاريخ والوقت</th>
                      <th className="px-2 py-1.5 text-start">النوع</th>
                      <th className="px-2 py-1.5 text-start">العميل / السبب / مين</th>
                      <th className="px-2 py-1.5 text-start">المندوب / سجّلها</th>
                      <th className="px-2 py-1.5 text-left">المبلغ</th>
                      <th className="px-2 py-1.5 text-left">الرصيد بعدها</th>
                      {!data.forRep && <th className="px-2 py-1.5 text-start">ERPNext</th>}
                    </tr>
                  </thead>
                  {data.days.map((d) => {
                    const rows = d.entries.filter((e) => shown.has(e));
                    const c = (k: Cat) => sum(d.entries.filter((e) => catOf(e) === k));
                    return (
                      <tbody key={d.date}>
                        <tr className="bg-brandOrange/10">
                          <td colSpan={cols} className="px-2 py-1.5 text-[14px] font-bold text-gray-200">
                            {dayName(d.date)} — أول اليوم <span className="font-numbers text-white">{n(d.opening)}</span> · دخول <span className="font-numbers text-statusGreen">{n(c("in"))}</span> · سحب{" "}
                            <span className="font-numbers text-statusRed">{n(c("draw"))}</span> · صرف <span className="font-numbers text-statusRed">{n(c("expense"))}</span> · آخر اليوم{" "}
                            <span className="font-numbers text-brandOrange">{n(d.closing)}</span>
                          </td>
                        </tr>
                        {rows.map((e, i) => (
                          <tr
                            key={`${e.pe}-${i}`}
                            {...(e.open
                              ? {
                                  role: "button",
                                  tabIndex: 0,
                                  title: "اضغط للتفاصيل",
                                  onClick: () => openRow(e),
                                  onKeyDown: (ev: React.KeyboardEvent) => {
                                    if (ev.target !== ev.currentTarget) return;
                                    if (ev.key === "Enter" || ev.key === " ") {
                                      ev.preventDefault();
                                      openRow(e);
                                    }
                                  },
                                }
                              : {})}
                            className={`border-t border-cardBorder/50 align-top ${e.open ? "cursor-pointer hover:bg-white/5 focus:bg-white/5 focus:outline-none" : ""} ${e.correction ? "opacity-70" : ""}`}
                          >
                            <td className="whitespace-nowrap px-2 py-1.5 font-numbers text-gray-300">{when(e)}</td>
                            <td className="whitespace-nowrap px-2 py-1.5 font-bold text-gray-100">{e.correction ? "✏️ تصحيح" : TYPE_LABEL[typeOf(e)]}</td>
                            <td className="px-2 py-1.5 text-white">
                              {toEnglishDigits(partyOf(e))}
                              {e.late && (
                                <span className="ms-2 inline-block rounded-full border border-statusAmber/60 px-1.5 text-[12px] font-bold text-statusAmber">
                                  📅 متأخر · اتسجل {dm(e.enteredAt)} {formatTime12(e.enteredAt.slice(11, 16), true)}
                                </span>
                              )}
                              {e.note && <span className="block text-[12px] text-gray-400">{toEnglishDigits(e.note)}</span>}
                            </td>
                            <td className="px-2 py-1.5 text-gray-300">{toEnglishDigits(e.by)}</td>
                            <td dir="ltr" className={`whitespace-nowrap px-2 py-1.5 font-numbers font-extrabold ${e.amount >= 0 ? "text-statusGreen" : "text-statusRed"}`} style={{ textAlign: "left" }}>
                              {signed(e.amount)}
                            </td>
                            <td dir="ltr" className="whitespace-nowrap px-2 py-1.5 font-numbers text-gray-200" style={{ textAlign: "left" }}>
                              {n(e.balanceAfter)}
                            </td>
                            {!data.forRep && (
                              <td className="px-2 py-1.5">
                                {/* 📅 تغيير التاريخ (الأدمن بس): بيع / تحصيل / صرف - a date move (admin only): sale / collection / expense */}
                                {moveTargetOf(e) && <DateMoveButton target={moveTargetOf(e)!} compact className="float-end ms-1" />}
                                {e.docs.map((x) =>
                                  x.url ? (
                                    <a key={x.name} href={x.url} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()} dir="ltr" className="block font-numbers text-[12px] text-sky-300 hover:underline">
                                      {x.name}
                                    </a>
                                  ) : (
                                    <span key={x.name} dir="ltr" className="block font-numbers text-[12px] text-gray-400">
                                      {x.name}
                                    </span>
                                  )
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr>
                            <td colSpan={cols} className="px-2 py-1 text-[12px] text-gray-500">
                              — مفيش سطور بالفلتر ده في اليوم ده
                            </td>
                          </tr>
                        )}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            )}
            <p className="text-[12px] text-gray-500">من ERPNext (GL) — اتعمل {new Date(data.generatedAt).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo" })}</p>
            {error && <p className="text-center font-bold text-statusRed">{error}</p>}
            {/* الصفحة البيضا للتصدير (برّه الشاشة) - the white export page (off screen) */}
            <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, pointerEvents: "none" }}>
              <LedgerPage l={data} v={view} custom={custom} pageRef={page} />
            </div>
          </div>
        )}
      </div>
      {doc && (
        <div onClick={(e) => e.stopPropagation()}>
          <ActivityDetailsPanel
            event={{ id: `ledger:${doc.name}`, kind: "in", at: "", title: doc.title, details: "", amount: null, extra: null, badge: null, doctype: doc.doctype, docname: doc.name } as ActivityEvent}
            icon="📒"
            color="#FF7A00"
            onClose={() => setDoc(null)}
          />
        </div>
      )}
      {expense !== null && (
        <div onClick={(e) => e.stopPropagation()}>
          <ExpenseDetail id={expense} onClose={() => setExpense(null)} />
        </div>
      )}
    </div>
  );
}

// ===== ملخص للتصفير: رصيد بعد آخر تصفير + نقدي كل يوم من ساعتها = الرصيد دلوقتي =====
// The settlement summary: the balance after the last settlement + each day's cash since = the balance now
export function SettleSummary({ l, onDetails }: { l: RepLedger | null; onDetails?: () => void }) {
  if (!l) return <p className="text-[14px] text-gray-500">جاري تحميل الملخص…</p>;
  return (
    <div className="rounded-xl border border-cardBorder bg-background/60 p-3 text-[14px] flex flex-col gap-1">
      <p className="text-gray-400">
        {/* 🧾 الخزنة بدأت من صفر: اللي قبل البداية في التسوية - the box starts at zero: what came before is in the تسوية */}
        {Math.abs(l.preSystem) < 0.005 ? (
          <>الخزنة بدأت من صفر يوم {dmy(l.start)} — اللي كان قبلها في 🧾 التسوية</>
        ) : (
          <>
            رصيد سابق قبل النظام (قبل {dmy(l.start)}): <b className="font-numbers text-statusAmber">{n(l.preSystem)}</b>
          </>
        )}
      </p>
      <p className="text-gray-300">
        {l.lastSettlement ? `بعد آخر تصفير (${dmy(l.lastSettlement.date)} — ${n(l.lastSettlement.amount)})` : "من بداية النظام"}: <b className="font-numbers text-white">{n(l.opening)}</b>
      </p>
      {l.days.map((d) => (
        <p key={d.date} className="flex flex-wrap gap-x-3 text-gray-300">
          <span className="w-[92px] shrink-0 text-gray-400">{dayName(d.date)}</span>
          {d.entries.some((e) => e.kind === "sale") && <span>بيع {n(d.entries.filter((e) => e.kind === "sale").reduce((s, e) => s + e.amount, 0))}</span>}
          {d.entries.some((e) => e.kind === "collection") && <span>تحصيل {n(d.entries.filter((e) => e.kind === "collection").reduce((s, e) => s + e.amount, 0))}</span>}
          {d.entries.some((e) => !["sale", "collection"].includes(e.kind)) && (
            <span className="text-gray-400">تاني {signed(d.entries.filter((e) => !["sale", "collection"].includes(e.kind)).reduce((s, e) => s + e.amount, 0))}</span>
          )}
          <span className="ms-auto font-numbers font-bold text-statusGreen">{signed(d.closing - d.opening)}</span>
        </p>
      ))}
      <p className="border-t border-cardBorder pt-1 font-bold text-white">
        = الرصيد دلوقتي: <span className="font-numbers text-[17px] text-statusGreen">{n(l.balance)}</span> ج.م
        {l.future !== 0 && <span className="text-[12px] font-normal text-statusAmber"> (منها {n(l.future)} بتاريخ لقدام)</span>}
      </p>
      {onDetails && (
        <button type="button" onClick={onDetails} className="self-start font-bold text-brandOrange hover:underline">
          📒 الكشف بالتفصيل
        </button>
      )}
    </div>
  );
}

// 📋 الكشف بالتفصيل (جوه شاشة التوريد): كل يوم من بداية النظام — أول اليوم، كل بيع / تحصيل نقدي (العميل · المستند · المبلغ)،
// التصفير ومنه قد إيه فلوس قديمة اتحسبت على التسوية وقد إيه من نقدي الأيام دي، وآخر اليوم — عشان الرقم يبان جاي منين
// The detailed statement inside the deposit sheet: every day since the start — opening, each cash sale / collection
// (customer · document · amount), each deposit with its old-money (تسوية) part and its part from these days' cash, closing
export function SettleBreakdown({ l, onFull }: { l: RepLedger | null; onFull?: () => void }) {
  if (!l) return <p className="text-[14px] text-gray-500">جاري تحميل الكشف…</p>;
  const time = (e: LedgerEntry) => (e.enteredAt.slice(0, 10) !== e.date ? `${dayName(e.enteredAt.slice(0, 10))} ${e.time}` : e.time);
  return (
    <div className="rounded-xl border border-cardBorder bg-background/60 p-3 text-[14px] flex flex-col gap-2">
      <p className="text-gray-400">
        من {dmy(l.from)}: {Math.abs(l.opening) < 0.005 ? "الخزنة بدأت من صفر (اللي قبلها في 🧾 التسوية)" : <>أول الفترة <b className="font-numbers text-white">{n(l.opening)}</b></>}
      </p>
      {l.days.map((d) => {
        const sales = d.entries.filter((e) => e.kind === "sale").reduce((s, e) => s + e.amount, 0);
        const cols = d.entries.filter((e) => e.kind === "collection").reduce((s, e) => s + e.amount, 0);
        return (
          <div key={d.date} className="flex flex-col gap-0.5 border-t border-cardBorder pt-1.5">
            <p className="flex flex-wrap gap-x-3 font-bold text-white">
              <span>{dayName(d.date)}</span>
              <span className="font-normal text-gray-400">
                أول اليوم <b className="font-numbers text-gray-200">{n(d.opening)}</b>
              </span>
            </p>
            {d.entries.map((e, i) => {
              const total = e.tasweya ? Math.abs(e.amount) + Math.abs(e.tasweya) : 0;
              return (
                <div key={`${e.pe}-${i}`} className="flex flex-wrap items-baseline gap-x-2 text-gray-300">
                  <span className="w-[86px] shrink-0 font-numbers text-[12px] text-gray-500">{time(e)}</span>
                  <span className="shrink-0">{KIND_LABEL[e.kind]}</span>
                  <span className="min-w-0 truncate">{toEnglishDigits(e.party)}</span>
                  <span className="font-numbers text-[12px] text-gray-500" dir="ltr">
                    {e.ref || e.pe}
                  </span>
                  <span className={`ms-auto font-numbers font-bold ${e.amount < 0 ? "text-statusRed" : "text-statusGreen"}`}>{signed(e.amount)}</span>
                  {e.tasweya && e.tasweya > 0 && e.amount < 0 && (
                    <span className="basis-full ps-[94px] text-[12px] text-statusAmber">
                      التصفير كله <b className="font-numbers">{n(total)}</b> ({e.pe}): <b className="font-numbers">{n(e.tasweya)}</b> فلوس قديمة ← 🧾 التسوية ·{" "}
                      <b className="font-numbers">{n(-e.amount)}</b> من النقدي من {dmy(l.from)}
                    </span>
                  )}
                </div>
              );
            })}
            <p className="flex flex-wrap gap-x-3 text-[13px] text-gray-400">
              {sales !== 0 && <span>بيع نقدي {n(sales)}</span>}
              {cols !== 0 && <span>تحصيل نقدي {n(cols)}</span>}
              <span className="ms-auto font-bold text-white">
                آخر اليوم <b className="font-numbers text-statusGreen">{n(d.closing)}</b>
              </span>
            </p>
          </div>
        );
      })}
      <p className="border-t border-cardBorder pt-1 font-bold text-white">
        = الرصيد دلوقتي: <span className="font-numbers text-[17px] text-statusGreen">{n(l.balance)}</span> ج.م
        {Math.abs(l.erpClosing - l.closing) > 0.009 && <span className="text-[12px] font-normal text-statusAmber"> (ERPNext: {n(l.erpClosing)})</span>}
      </p>
      {onFull && (
        <button type="button" onClick={onFull} className="self-start text-[13px] font-bold text-brandOrange hover:underline">
          📒 افتح الكشف الكامل
        </button>
      )}
    </div>
  );
}
