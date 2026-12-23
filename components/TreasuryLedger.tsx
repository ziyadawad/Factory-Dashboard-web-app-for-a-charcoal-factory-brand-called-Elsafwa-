"use client";

// 📒 كشف خزنة المندوب: صفحة A4 بيضا (نفس فكرة التقرير اليومي، صورة / PDF) متقسمة بالأيام، وفوقها "رصيد سابق قبل النظام".
// وملخص صغير لشاشات التصفير (رصيد بعد آخر تصفير + نقدي كل يوم من ساعتها = الرصيد دلوقتي)
// A rep's cash ledger: a white A4 page (like the daily report; image / PDF) grouped by day, with "رصيد سابق قبل النظام" on
// top. And a small summary for the settlement dialogs (balance after the last settlement + each day's cash since = now)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { LedgerKind, LedgerRange, RepLedger } from "@/lib/rep-ledger";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";
import { downloadPdf, downloadPng } from "./DayReport";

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
  settlement: "📤 تصفير",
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
  ["settle", "من آخر تصفير"],
];

// ===== الصفحة (ستايل inline عشان الصورة تطلع زي المعاينة) - the page (inline styles so the capture matches) =====
function LedgerPage({ l, pageRef }: { l: RepLedger; pageRef: React.Ref<HTMLDivElement> }) {
  const rangeName = RANGES.find(([r]) => r === l.range)?.[1] ?? "";
  const cell: React.CSSProperties = { padding: "4px 6px", borderBottom: `1px solid ${C.line}`, verticalAlign: "top" };
  return (
    <div ref={pageRef} dir="rtl" lang="ar" style={{ width: W, minHeight: 1123, background: "#fff", color: C.text, fontFamily: FONT, padding: "28px 32px", boxSizing: "border-box", fontSize: 13 }}>
      <div data-row style={{ display: "flex", alignItems: "baseline", gap: 12, borderBottom: `3px solid ${C.head}`, paddingBottom: 8 }}>
        <div style={{ fontSize: 24, fontWeight: 900 }}>📒 كشف خزنة {toEnglishDigits(l.rep.name)}</div>
        <div style={{ color: C.muted }}>{toEnglishDigits(l.account)}</div>
        <div style={{ marginInlineStart: "auto", color: C.muted }}>
          {rangeName} · {dmy(l.from)}
          {l.to !== l.from ? ` ← ${dmy(l.to)}` : ""}
        </div>
      </div>
      {/* الرصيد دلوقتي متكوّن من إيه - what the balance is made of */}
      <div data-row style={{ display: "flex", gap: 8, marginTop: 12 }}>
        {[
          [`رصيد سابق قبل النظام (قبل ${dmy(l.start)})`, n(l.preSystem), C.amber],
          [`حركة من ${dmy(l.start)}`, signed(l.sinceStart), l.sinceStart >= 0 ? C.green : C.red],
          ["= الرصيد دلوقتي", n(l.balance), C.head],
        ].map(([label, value, color]) => (
          <div key={label} style={{ flex: 1, border: `1px solid ${C.line}`, background: C.card, borderRadius: 10, padding: "6px 10px" }}>
            <div style={{ color: C.muted, fontSize: 12 }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 900, color }}>{value}</div>
          </div>
        ))}
      </div>
      {l.future !== 0 && (
        <div data-row style={{ marginTop: 6, color: C.amber, fontSize: 12 }}>
          ⚠ منها {n(l.future)} ج.م حركة بتاريخ بعد النهارده في ERPNext
        </div>
      )}
      <div data-row style={{ display: "flex", gap: 16, marginTop: 10, color: C.muted, flexWrap: "wrap" }}>
        <span>
          {l.range === "settle" ? (l.lastSettlement ? `الرصيد بعد آخر تصفير (${dmy(l.lastSettlement.date)} — ${n(l.lastSettlement.amount)})` : "رصيد أول النظام") : "رصيد أول الفترة"}:{" "}
          <b style={{ color: C.text }}>{n(l.opening)}</b>
        </span>
        <span>
          آخر الفترة: <b style={{ color: C.text }}>{n(l.closing)}</b>
        </span>
        {(Object.keys(l.totals) as LedgerKind[])
          .filter((k) => l.totals[k] !== 0)
          .map((k) => (
            <span key={k}>
              {KIND_LABEL[k]}: <b style={{ color: l.totals[k] >= 0 ? C.green : C.red }}>{signed(l.totals[k])}</b>
            </span>
          ))}
      </div>
      {l.days.length === 0 && <div style={{ marginTop: 24, color: C.muted, fontSize: 16 }}>مفيش حركة نقدي في الفترة دي</div>}
      {l.days.map((d) => (
        <table key={d.date} style={{ width: "100%", borderCollapse: "collapse", marginTop: 14 }}>
          <thead>
            <tr>
              <th colSpan={5} style={{ textAlign: "start", background: "#fff4ea", padding: "6px 8px", borderBottom: `2px solid ${C.head}`, fontSize: 14 }}>
                {dayName(d.date)} — أول اليوم <b>{n(d.opening)}</b> · داخل <span style={{ color: C.green }}>{n(d.in)}</span> · خارج <span style={{ color: C.red }}>{n(d.out)}</span> · آخر اليوم{" "}
                <b style={{ color: C.head }}>{n(d.closing)}</b>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.entries.map((e, i) => (
              <tr key={`${e.pe}-${i}`} data-row style={{ background: i % 2 ? C.zebra : "#fff", opacity: e.kind === "fix" ? 0.8 : 1 }}>
                <td style={{ ...cell, width: 74, color: C.muted, whiteSpace: "nowrap" }}>{e.time ? formatTime12(e.time, true) : ""}</td>
                <td style={{ ...cell, width: 130, fontWeight: 700 }}>{KIND_LABEL[e.kind]}</td>
                <td style={cell}>
                  {toEnglishDigits(e.party)}
                  {e.note && <div style={{ color: C.muted, fontSize: 11 }}>{toEnglishDigits(e.note)}</div>}
                </td>
                <td style={{ ...cell, width: 170, color: C.muted, fontSize: 11, direction: "ltr", textAlign: "right" }}>
                  {e.ref && e.ref !== e.pe && <div>{e.ref}</div>}
                  <div>{e.pe}</div>
                </td>
                <td style={{ ...cell, width: 90, textAlign: "left", fontWeight: 900, color: e.amount >= 0 ? C.green : C.red }}>{signed(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <div data-row style={{ marginTop: 16, color: C.muted, fontSize: 11 }}>
        من ERPNext (GL) — اتعمل {new Date(l.generatedAt).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo" })}
      </div>
    </div>
  );
}

// ===== الشيت: الفلتر + المعاينة + صورة / PDF - the sheet: the filter + the preview + image / PDF =====
export function LedgerSheet({ title, load, onClose, initialRange = "today" }: { title: string; load: (range: LedgerRange) => Promise<RepLedger>; onClose: () => void; initialRange?: LedgerRange }) {
  const [range, setRange] = useState<LedgerRange>(initialRange);
  const [data, setData] = useState<RepLedger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fit, setFit] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    loadRef
      .current(range)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
  }, [range]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setFit(Math.min(1, (el.clientWidth - 16) / W));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const save = async (kind: "png" | "pdf") => {
    if (!page.current || !data || busy) return;
    setBusy(kind);
    try {
      const name = `كشف-خزنة-${data.rep.name}-${data.from}${data.to !== data.from ? `-${data.to}` : ""}`.replace(/[\\/:*?"<>|]+/g, " ");
      await (kind === "png" ? downloadPng(page.current, name) : downloadPdf(page.current, name));
    } catch {
      setError("التحميل ما نفعش — جرب تاني");
    } finally {
      setBusy(null);
    }
  };
  const height = page.current ? page.current.offsetHeight * fit : 0;
  return (
    <div className="fixed inset-0 below-hdr z-[80] flex items-center justify-center bg-black/75 p-3" onClick={onClose} role="dialog" aria-modal="true" aria-label="كشف الخزنة">
      <div className="w-full max-w-[880px] h-full rounded-2xl border border-cardBorder bg-card flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-cardBorder px-4 py-2.5">
          <h2 className="text-[19px] font-extrabold text-white">📒 {title}</h2>
          <span className="flex-1" />
          <button type="button" disabled={!data || !!busy} onClick={() => save("png")} className="rounded-xl border border-cardBorder bg-background/70 px-3 py-1.5 font-bold text-gray-100 disabled:opacity-50">
            {busy === "png" ? "…" : "🖼️ صورة"}
          </button>
          <button type="button" disabled={!data || !!busy} onClick={() => save("pdf")} className="rounded-xl border border-cardBorder bg-background/70 px-3 py-1.5 font-bold text-gray-100 disabled:opacity-50">
            {busy === "pdf" ? "…" : "📄 PDF"}
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-1.5 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        <div className="shrink-0 flex flex-wrap gap-1.5 border-b border-cardBorder px-4 py-2">
          {RANGES.map(([r, label]) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              onClick={() => setRange(r)}
              className={`rounded-xl border px-3 py-1 font-bold ${range === r ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-300"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div ref={box} className="min-h-0 flex-1 overflow-auto p-2">
          {!data ? (
            <p className="p-6 text-center text-gray-400">{error ?? "جاري التحميل…"}</p>
          ) : (
            <div dir="ltr" style={{ height: height || undefined, width: W * fit, margin: "0 auto", overflow: "hidden" }}>
              <div style={{ width: W, transform: `scale(${fit})`, transformOrigin: "top left" }} dir="ltr">
                <LedgerPage l={data} pageRef={page} />
              </div>
            </div>
          )}
          {data && error && <p className="p-2 text-center font-bold text-statusRed">{error}</p>}
        </div>
      </div>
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
        رصيد سابق قبل النظام (قبل {dmy(l.start)}): <b className="font-numbers text-statusAmber">{n(l.preSystem)}</b>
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
