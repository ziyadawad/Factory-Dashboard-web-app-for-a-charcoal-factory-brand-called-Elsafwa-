"use client";

// 🖨️ تقرير اليوم (سجل العمليات، للأدمن): يوم واحد A4 — إجماليات، قسم لكل تصنيف بترتيب الوقت، وفي الآخر المراجعة قدام ERPNext
// (فشل / اتلغى / نص عملية / ناقص / متكرر بالأحمر). معاينة ← صورة / PDF (كذا صفحة) / طباعة، بنفس أداة تقرير المندوب
// The daily audit report (operations log, admin): one day on A4 — totals, a section per category sorted by time, and at the
// end the reconciliation against ERPNext (failed / cancelled / half done / missing / duplicated in red). Preview → image / PDF
// (multi-page) / print, using the rep report's own export tools
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import PeriodChips, { dayOfPeriod, periodOfDay } from "../PeriodChips";
import { downloadPdf, downloadPng, printNode } from "../DayReport";
import { formatTime12 } from "@/lib/format";
import { CHECK_LABEL, MONEY_CATEGORIES, SOURCE_BADGE, STATUS_LABEL, TL_CATEGORIES, totalsOf, type Timeline, type TlCategory, type TlCheck, type TlDoc, type TlRow } from "@/lib/ops-timeline-types";

const W = 794; // A4 بـ 96dpi - A4 at 96 dpi
const H = 1123;
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const C = { text: "#1d2230", muted: "#5b6577", line: "#e2ddd5", zebra: "#f7f8fa", card: "#fbfaf8", head: "#c9500a", orange: "#e8700f", green: "#15803d", red: "#b91c1c", amber: "#b45309" };
const DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: true });
const time = (iso: string) => {
  const p = Object.fromEntries(TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute} ${String(p.dayPeriod).toLowerCase().startsWith("p") ? "م" : "ص"}`;
};
const BOXES: (TlCategory | "failed")[] = ["invoices", "collections", "deposits", "wallets", "edits", "cancels", "failed"];
const LABEL = Object.fromEntries([...TL_CATEGORIES, ["failed", "❌ فشل"]]) as Record<TlCategory | "failed", string>;
const statusColor = (s: TlRow["status"]) => (s === "failed" || s === "cancelled" ? C.red : s === "ok" || s === "done" ? C.green : C.amber);

function Docs({ docs }: { docs: TlDoc[] }) {
  return (
    <>
      {docs.map((d) => (
        <div key={d.name} dir="ltr" style={{ whiteSpace: "nowrap", color: d.docstatus === null ? C.red : d.docstatus === 2 ? C.muted : C.text, textDecoration: d.docstatus === 2 ? "line-through" : "none" }}>
          {d.name}
        </div>
      ))}
    </>
  );
}

export function AuditReportPage({ t, day, pageRef }: { t: Timeline; day: string; pageRef: React.Ref<HTMLDivElement> }) {
  const rows = t.rows.filter((r) => !r.system).slice().reverse(); // من أول اليوم - from the day's start
  const totals = totalsOf(rows);
  const reds = t.checks.filter((c) => c.level === "red");
  const ambers = t.checks.filter((c) => c.level === "amber");
  const failed = rows.filter((r) => r.status === "failed");
  const th: React.CSSProperties = { background: C.head, color: "#fff", fontWeight: 800, fontSize: 10.5, padding: "3px 4px", textAlign: "start", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 10, padding: "3px 4px", borderBottom: `1px solid ${C.line}`, verticalAlign: "top", lineHeight: 1.45, overflowWrap: "anywhere" };
  const section = (title: string, extra?: string, color = C.orange) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "12px 0 4px", borderBottom: `2px solid ${color}`, paddingBottom: 2 }}>
      <span style={{ fontSize: 15, fontWeight: 900, color: color === C.orange ? C.text : color }}>{title}</span>
      {extra && <span style={{ fontSize: 11.5, fontWeight: 700, color: C.muted }}>{extra}</span>}
    </div>
  );
  const table = (list: TlRow[], total: number | null) => (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <colgroup>
        {[52, 78, 100, 106, 0, 58, 142].map((w, i) => (
          <col key={i} style={w ? { width: w } : undefined} />
        ))}
      </colgroup>
      {/* tbody مش thead: عشان الصفحة متتقطعش بين العنوان وأول سطر - a tbody, not a thead: a page never breaks between it and the first row */}
      <tbody>
        <tr>
          {["الوقت", "مين", "العملية", "العميل / المندوب", "التفاصيل", "المبلغ", "المستند / الحالة"].map((h) => (
            <th key={h} style={th}>
              {h}
            </th>
          ))}
        </tr>
      </tbody>
      <tbody>
        {list.map((r, i) => (
          <tr key={r.key} data-row style={{ background: r.status === "failed" || r.status === "cancelled" ? "#fff1f1" : i % 2 ? C.zebra : "#fff" }}>
            <td style={{ ...td, whiteSpace: "nowrap", fontWeight: 700 }}>{time(r.at)}</td>
            <td style={td}>
              <b>{r.who}</b>
              <div style={{ fontSize: 9, color: C.muted, whiteSpace: "nowrap" }}>
                {SOURCE_BADGE[r.source].icon} {SOURCE_BADGE[r.source].short}
              </div>
            </td>
            <td style={{ ...td, fontWeight: 700 }}>{r.label}</td>
            <td style={td}>
              {r.customer && <b style={{ display: "block" }}>{r.customer}</b>}
              {r.rep && <span style={{ color: C.muted }}>🚚 {r.rep}</span>}
              {!r.customer && !r.rep && "—"}
            </td>
            <td style={td}>
              {r.details.map((d, k) => (
                <div key={k} style={{ color: k ? C.muted : C.text }}>
                  {d}
                </div>
              ))}
              {r.changes.map((c) => (
                <div key={c.key} style={{ color: C.amber, fontWeight: 700 }}>
                  {c.key}: {c.before} ← {c.after}
                </div>
              ))}
            </td>
            <td style={{ ...td, whiteSpace: "nowrap", fontWeight: 800 }}>{r.amount !== null ? n(r.amount) : "—"}</td>
            <td style={{ ...td, fontSize: 9 }}>
              <Docs docs={r.docs} />
              <div style={{ color: statusColor(r.status), fontWeight: 800 }}>{STATUS_LABEL[r.status]}</div>
              {r.statusNote && <div style={{ color: C.muted }}>{r.statusNote}</div>}
            </td>
          </tr>
        ))}
        {total !== null && (
          <tr data-row style={{ background: "#fdf0e4" }}>
            <td colSpan={5} style={{ ...td, fontWeight: 900, fontSize: 11.5 }}>
              الإجمالي ({list.length})
            </td>
            <td colSpan={2} style={{ ...td, fontWeight: 900, fontSize: 12.5, color: C.head }}>
              {n(total)} ج.م
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
  const check = (c: TlCheck, i: number) => (
    <div key={i} data-row style={{ display: "flex", gap: 8, padding: "5px 8px", marginBottom: 4, borderRadius: 8, border: `1.5px solid ${c.level === "red" ? C.red : C.line}`, background: c.level === "red" ? "#fff1f1" : C.card, fontSize: 10.5, lineHeight: 1.55 }}>
      <div style={{ width: 148, flexShrink: 0, fontWeight: 900, color: c.level === "red" ? C.red : C.amber }}>
        {CHECK_LABEL[c.kind]}
        <div style={{ fontWeight: 700, color: C.muted, fontSize: 9.5 }}>
          {time(c.at)} · {c.who}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        <b>{c.title}</b>
        <div style={{ color: C.muted }}>{c.detail}</div>
      </div>
      <div style={{ width: 124, flexShrink: 0, fontSize: 9 }}>
        {c.amount !== null && <b style={{ fontSize: 12 }}>{n(c.amount)} ج.م</b>}
        <Docs docs={c.docs.slice(0, 5)} />
      </div>
    </div>
  );
  const logins = rows.filter((r) => r.category === "logins" && r.status !== "failed");
  return (
    <div ref={pageRef} dir="rtl" lang="ar" style={{ width: W, minHeight: H, boxSizing: "border-box", padding: "22px 24px 18px", background: "#fff", color: C.text, fontFamily: FONT }}>
      <div data-row style={{ display: "flex", alignItems: "center", gap: 12, borderBottom: `3px solid ${C.orange}`, paddingBottom: 8 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" style={{ width: 58, height: 58, objectFit: "contain" }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 900 }}>
            مصنع الصفوة للفحم <span style={{ color: C.orange }}>· تقرير سجل العمليات</span>
          </div>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>🖥️ الداشبورد + 📱 أبلكيشن الفواتير + 🗂️ الشغل اليدوي في ERPNext</div>
        </div>
        <div style={{ textAlign: "end" }}>
          <div style={{ fontSize: 17, fontWeight: 900 }}>
            {DAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]} {day.split("-").reverse().join("/")}
          </div>
          <div style={{ fontSize: 10.5, color: C.muted, fontWeight: 700 }}>اتطبع {formatTime12(t.generatedAt, true)}</div>
        </div>
      </div>
      <div data-row style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, marginTop: 10 }}>
        {BOXES.map((c) => {
          const red = c === "failed" && totals[c].n > 0;
          return (
            <div key={c} style={{ border: `1.5px solid ${red ? C.red : C.line}`, background: red ? "#fff1f1" : C.card, borderRadius: 9, padding: "5px 8px" }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: red ? C.red : C.muted, whiteSpace: "nowrap" }}>{LABEL[c]}</div>
              <div style={{ fontSize: 22, fontWeight: 900, lineHeight: 1.25, color: red ? C.red : C.text }}>{totals[c].n}</div>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: C.muted, whiteSpace: "nowrap", minHeight: 15 }}>{MONEY_CATEGORIES.includes(c as TlCategory) ? `${n(totals[c].sum)} ج.م` : ""}</div>
            </div>
          );
        })}
      </div>
      <div data-row style={{ marginTop: 8, borderRadius: 9, padding: "6px 12px", fontSize: 13, fontWeight: 900, border: `2px solid ${reds.length ? C.red : C.green}`, color: reds.length ? C.red : C.green, background: reds.length ? "#fff1f1" : "#effaf3" }}>
        {reds.length ? `🔴 ${reds.length} حاجة محتاجة مراجعة — التفاصيل في آخر التقرير` : "🟢 كل العمليات ليها مستند موجود ومعتمد في ERPNext"}
      </div>
      {t.notes.map((x) => (
        <div key={x} data-row style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: C.amber }}>
          {x}
        </div>
      ))}

      {TL_CATEGORIES.filter(([c]) => c !== "logins").map(([c, label]) => {
        const list = rows.filter((r) => r.category === c && r.status !== "failed");
        if (!list.length) return null;
        const sum = MONEY_CATEGORIES.includes(c);
        return (
          <div key={c}>
            {section(label, `${list.length} عملية${sum ? ` · ${n(totals[c].sum)} ج.م${list.some((r) => r.status === "cancelled") ? " (من غير الملغي)" : ""}${list.some((r) => r.status === "draft") ? " (من غير المسودات)" : ""}` : ""}`)}
            {table(list, sum ? totals[c].sum : null)}
          </div>
        );
      })}
      {failed.length > 0 && (
        <div>
          {section("❌ عمليات فشلت", `${failed.length}`, C.red)}
          {table(failed, null)}
        </div>
      )}
      {logins.length > 0 && (
        <div data-row>
          {section("🔑 دخول وخروج", `${logins.length}`)}
          <div style={{ fontSize: 10.5, lineHeight: 1.8 }}>{logins.map((r) => `${time(r.at)} ${r.who} (${r.action === "logout" ? "خروج" : "دخول"}، ${SOURCE_BADGE[r.source].short})`).join(" · ")}</div>
        </div>
      )}

      {section("🔍 المراجعة قدام ERPNext", `${t.checked.writes} عملية من الداشبورد والأبلكيشن اتراجعت على ${t.checked.docs} مستند — ${t.checked.ok} سليم`, reds.length ? C.red : C.green)}
      {!t.checks.length && <div data-row style={{ fontSize: 12.5, fontWeight: 800, color: C.green }}>✅ مفيش فشل ولا إلغاء ولا نص عملية ولا تكرار النهارده</div>}
      {reds.map(check)}
      {ambers.length > 0 && <div data-row style={{ fontSize: 12, fontWeight: 900, color: C.amber, margin: "8px 0 4px" }}>للعلم ({ambers.length})</div>}
      {ambers.map(check)}
    </div>
  );
}

export default function AuditReport({ date: initial, onClose }: { date: string; onClose: () => void }) {
  const [day, setDay] = useState(initial);
  const [t, setT] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"png" | "pdf" | "print" | null>(null);
  const [fit, setFit] = useState(0.5);
  const [pageH, setPageH] = useState(H);
  const page = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setT(null);
    setError(null);
    setLoading(true);
    fetch(`/api/audit?from=${day}&to=${day}&fresh=1`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(body.error ?? "التقرير مش متاح دلوقتي");
        else setT(body as Timeline);
      })
      .catch(() => live && setError("غير متصل — جرب تاني بعد شوية"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [day, nonce]);
  useLayoutEffect(() => {
    if (page.current) setPageH(page.current.scrollHeight);
  }, [t]);
  useLayoutEffect(() => {
    const measure = () => box.current && setFit(Math.min(1.35, (box.current.clientWidth - 8) / W));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy]);
  const save = useCallback(
    (kind: "png" | "pdf" | "print") => {
      if (busy || !page.current) return;
      setBusy(kind);
      (kind === "png" ? downloadPng : kind === "pdf" ? downloadPdf : printNode)(page.current, `سجل-العمليات-${day}`)
        .catch((e) => {
          console.error("[audit-report] export failed:", e);
          alert("الملف ما اتعملش — جرب تاني");
        })
        .finally(() => setBusy(null));
    },
    [busy, day]
  );
  const btn = "h-11 rounded-xl px-4 text-[16px] font-extrabold whitespace-nowrap disabled:opacity-50";
  return (
    <div className="fixed inset-0 below-hdr z-[90] flex flex-col bg-black/85" onClick={onClose} role="dialog" aria-modal="true" aria-label="تقرير سجل العمليات" dir="rtl">
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 bg-card border-b border-cardBorder" onClick={(e) => e.stopPropagation()}>
        <p className="text-[18px] font-extrabold text-white">🖨️ تقرير اليوم — سجل العمليات</p>
        <PeriodChips value={periodOfDay(day)} ids={["today", "yesterday", "before", "day"]} onChange={(p) => setDay(dayOfPeriod(p) ?? day)} />
        <button type="button" disabled={loading || !!busy} onClick={() => setNonce((x) => x + 1)} className="h-11 rounded-xl px-3 text-[15px] font-extrabold whitespace-nowrap border border-cardBorder text-gray-200 hover:text-white disabled:opacity-50">
          {loading ? "جاري التحديث..." : "🔄 تحديث"}
        </button>
        <span className="flex-1" />
        {(
          [
            ["png", "🖼️ صورة", "border border-brandOrange/70 bg-brandOrange/15 text-brandOrange"],
            ["pdf", "📄 PDF", "bg-brandOrange text-white"],
            ["print", "🖨️ طباعة", "border border-cardBorder text-gray-200 hover:text-white"],
          ] as const
        ).map(([kind, label, look]) => (
          <button key={kind} type="button" disabled={!t || !!busy} onClick={() => save(kind)} className={`${btn} ${look}`}>
            {busy === kind ? "جاري التجهيز..." : label}
          </button>
        ))}
        <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white">
          <X size={24} />
        </button>
      </div>
      <div ref={box} className="flex-1 min-h-0 overflow-auto p-1 sm:p-4" onClick={(e) => e.stopPropagation()}>
        {error ? (
          <p className="text-center text-xl text-gray-300 mt-16">{error}</p>
        ) : !t ? (
          <p className="text-center text-xl text-gray-400 mt-16">بيراجع اليوم على ERPNext…</p>
        ) : (
          <div style={{ width: W * fit, height: pageH * fit, margin: "0 auto" }} dir="ltr">
            <div style={{ width: W, transform: `scale(${fit})`, transformOrigin: "top left", boxShadow: "0 4px 30px rgba(0,0,0,.5)" }}>
              <AuditReportPage t={t} day={day} pageRef={page} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
