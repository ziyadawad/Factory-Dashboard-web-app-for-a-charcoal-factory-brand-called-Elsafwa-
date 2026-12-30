"use client";

// 🖨️ تقرير يوم المندوب: صفحة A4 واحدة (فاتحة للطباعة، عربي RTL بخط Cairo) بتتعرض معاينة وبتتنزل صورة PNG أو PDF.
// الصفحة بتتصور في المتصفح (html-to-image، الخط متضمن) فالعربي بيطلع زي الشاشة بالظبط في الملفين. اليوم الطويل: الجداول
// بتفضل بمقاسها وبتكمل في صفحة تانية برأس الجدول (القطع بين الصفوف)، والصورة بتطلع أطول. قراية بس
// A rep's daily report: one A4 page (light, print-friendly, Arabic RTL in Cairo) shown as a preview and downloaded as a
// PNG or a PDF. The page is captured in the browser (html-to-image, the font embedded), so the Arabic reads exactly as on
// screen in both files. A long day: the tables keep their size and continue on page 2 with the header repeated (cut
// between rows); the image is taller. Read only
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { X } from "lucide-react";
import type { DayReport as Report, DayReportCheck } from "@/lib/day-report-types";
import { payText, selfCheck } from "@/lib/day-report-math";
import { sideText } from "@/lib/retail";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";
import { openExportPreview } from "./ExportPreview";
import { DeleteDialog } from "./InvoiceAmend";
import CollectionSheet from "./CollectionSheet";
import { useCan } from "@/lib/share-context";
import PeriodChips, { dayOfPeriod, periodOfDay } from "./PeriodChips";

const W = 794; // A4 بـ 96dpi - A4 at 96 dpi
const H = 1123;
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const COMPANY = "مصنع الصفوة للفحم";
// الجداول مقاسها ثابت (مقروءة دايمًا)؛ اللي حواليها بيصغر شوية لو ده يدخّلها صفحة واحدة، وإلا (آخر قيمة) كله بمقاسه وبيكمل في صفحة تانية
// The tables keep a fixed readable size; what surrounds them shrinks a little if that makes one page, else (the last value) everything is full size and continues on page 2
const DENSITIES = [1, 0.93, 0.86, 0.8, 1];
const C = {
  text: "#1d2230",
  muted: "#5b6577",
  line: "#e2ddd5",
  grid: "#c9ced6", // خطوط الجداول (رمادي فاتح يبان في الطباعة) - the tables' lines (a light gray that survives printing)
  sub: "#334155", // السطر الصغير تحت الأرقام - the small line under the figures
  zebra: "#f7f8fa",
  card: "#fbfaf8",
  head: "#c9500a",
  orange: "#e8700f",
  green: "#15803d",
  red: "#b91c1c",
  blue: "#1d4ed8",
  amber: "#b45309",
};
const WEEKDAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];

// السالب / الموجب جوه عزل LTR عشان العلامة متتنقلش في العربي - signs inside an LTR isolate so they stay put in RTL
const ltr = (text: string) => `\u2066${text}\u2069`;
const n = (v: number) => (v < 0 ? ltr(formatNumber(Math.round(v * 100) / 100)) : formatNumber(Math.round(v * 100) / 100));
const dmy = (date: string) => date.split("-").reverse().join("-");
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim();
export const reportFileName = (r: Pick<Report, "rep" | "date">) => safeName(`تقرير-${r.rep.name}-${r.date}`);

// ===== الصفحة نفسها (ستايل inline عشان الصورة تطلع زي المعاينة) - the page itself (inline styles so the capture matches) =====
// بالترتيب: الهيدر ← 🧮 الإجماليات ← 📦 الباكتات والجرد ← 👥 العملاء - in order: header → totals → packets & count → customers
// ⚠️ "📱 كاش أ. حمادة: الجدول 61,500 · الكارت 59,500 — فرق 2,000" - one difference in words
const checkText = (c: DayReportCheck) =>
  c.note && !c.diff ? `${c.label}: ${c.note}` : `${toEnglishDigits(c.label)}: الجدول ${n(c.table)} · ${c.against === "erp" ? "ERPNext" : "الكارت"} ${n(c.other)} — فرق ${n(Math.abs(c.diff))}${c.note ? ` (${c.note})` : ""}`;
// عرض مقترح لأعمدة العملاء (الرقم الأطول بياخد مكانه) - suggested widths of the customers columns (a longer figure still gets its room)
const COL_W: Record<string, string> = { العميل: "136px", الأصناف: "112px", السعر: "62px", "إجمالي المدفوع": "70px", "المديونية بعد": "80px" };
const COL = /^COL-\d+$/; // رقم إيصال التحصيل - a collection's receipt number
function Page({ r, density, pageRef, onCollection }: { r: Report; density: number; pageRef: React.Ref<HTMLDivElement>; onCollection?: (id: number) => void }) {
  const f = (px: number) => `${Math.round(px * density * 10) / 10}px`;
  const cellPad = "5px 5px";
  const th: React.CSSProperties = { background: C.head, color: "#fff", fontWeight: 800, fontSize: "15px", padding: cellPad, textAlign: "center", whiteSpace: "nowrap", border: `1px solid ${C.grid}` };
  const td: React.CSSProperties = { fontSize: "15px", padding: cellPad, textAlign: "center", border: `1px solid ${C.grid}`, verticalAlign: "middle", lineHeight: 1.35 };
  const tdStart: React.CSSProperties = { ...td, textAlign: "start" };
  const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "auto" };
  const totalRow: React.CSSProperties = { background: "#fdf0e4" };
  const sum: React.CSSProperties = { ...td, fontSize: "17px", fontWeight: 900 }; // صف الإجمالي - the totals row
  const section = (title: string, extra?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: f(8), margin: `${f(12)} 0 ${f(5)}`, borderBottom: `2px solid ${C.orange}`, paddingBottom: f(2) }}>
      <span style={{ fontSize: f(16), fontWeight: 900, color: C.text }}>{title}</span>
      {extra && <span style={{ fontSize: f(12), color: C.muted, fontWeight: 700 }}>{extra}</span>}
    </div>
  );
  const m = r.money;
  const t = r.totals;
  const dash = <span style={{ color: C.muted }}>—</span>;
  const box = (label: string, value: number, color: string, under?: React.ReactNode, unit = "ج.م") => (
    <div key={label} style={{ border: `1.5px solid ${C.line}`, background: C.card, borderRadius: f(10), padding: `${f(6)} ${f(12)}` }}>
      <div style={{ fontSize: f(13.5), color: C.muted, fontWeight: 800, whiteSpace: "nowrap" }}>{label}</div>
      <div style={{ fontSize: f(27), fontWeight: 900, color, lineHeight: 1.25, whiteSpace: "nowrap" }}>
        {n(value)} <span style={{ fontSize: f(13), fontWeight: 700, color: C.muted }}>{unit}</span>
      </div>
      {under}
    </div>
  );
  // 🧮 الإجماليات (نفس أرقام الجداول تحت، من نفس الحساب على السيرفر) - the totals (the same figures as the tables below)
  const small = (text: React.ReactNode) => <div style={{ fontSize: `${Math.max(11, Math.round(125 * density) / 10)}px`, color: C.sub, fontWeight: 700, lineHeight: 1.4 }}>{text}</div>;
  const col = m.collections ?? { total: 0, count: 0, cash: 0, vodafone: 0, instapay: 0, other: 0 };
  const disc = m.discounts ?? { total: 0, invoices: 0, collections: 0 };
  const salesCash = m.salesCash ?? 0;
  const cashIn = salesCash + col.cash;
  const debt = m.debt ?? null;
  // 🧮 نفس ترتيب عناوين شيت الإكسل: العدد · المبلغ · تحصيل نقدي · كل محفظة · آجل · مديونية · خصومات · (النقدي اللي
  // المفروض يسلّمه + إجمالي الفلوس اللي دخلت تحت) - the Excel sheet's header order
  const boxes = [
    box("📦 إجمالي العدد", t.packets, t.packets ? C.text : C.muted, small(`${t.invoices} فاتورة`), "باكت"),
    box("🧾 إجمالي المبلغ", t.amount, t.amount ? C.text : C.muted, small("بيع النهارده بعد الخصم")),
    box("💵 تحصيل نقدي", cashIn, cashIn ? C.green : C.muted, small(`بيع ${n(salesCash)} + تحصيل ${n(col.cash)}`)),
    // 📱 كل محفظة دخلها فلوس النهارده بوكس لوحدها (بيع + تحصيل) - each wallet with money today, its own box
    ...m.vodafone.wallets.filter((w) => w.amount > 0).map((w) => box(`📱 ${w.label}`, w.amount, C.text, small("بيع + تحصيل"))),
    ...(m.other ? [box("❓ حساب مش معروف", m.other, C.amber, small("دفعة على حساب مش محفظة ولا خزنة"))] : []),
    ...(m.instapay > 0 ? [box("🏦 انستاباي", m.instapay, C.text, small("بيع + تحصيل"))] : []),
    box("📒 آجل", m.credit, m.credit ? C.red : C.muted, small("الباقي من بيع النهارده بس")),
    box(
      "👥 مديونية",
      debt?.total ?? 0,
      debt?.total ? C.red : C.muted,
      small(debt ? `على ${debt.customers} عميل من عملاء التقرير بعد اليوم${debt.credit ? ` · رصيد لعملاء ${n(debt.credit)}` : ""}` : "مش متاحة دلوقتي")
    ),
    box(
      "🏷️ خصومات النهارده",
      disc.total,
      disc.total ? C.amber : C.muted,
      small(disc.total ? [disc.invoices ? `فواتير ${n(disc.invoices)}` : "", disc.collections ? `خصم تسوية ${n(disc.collections)}` : ""].filter(Boolean).join(" · ") + " (للعلم)" : "للعلم")
    ),
  ];
  // 💼 النقدي اللي المفروض يسلّمه (كبير ومتعلّم) + 💰 إجمالي الفلوس اللي دخلت - the cash he should hold (big) + all money in
  // 📦 «من امبارح» و«التفريغ» بيظهروا لما يبقى فيهم رقم بس - the leftover and unload columns show only when not 0
  const prevCol = !!r.stock?.rows.some((x) => x.prev);
  const unloadCol = !!r.stock?.rows.some((x) => x.unload);
  const held = (
    <div key="held" style={{ border: `2.5px solid ${C.orange}`, background: "#fff4ea", borderRadius: f(12), padding: `${f(7)} ${f(14)}` }}>
      <div style={{ fontSize: f(15), color: C.text, fontWeight: 900, whiteSpace: "nowrap" }}>{r.rep.factory ? "💼 النقدي اللي دخل" : "💼 النقدي اللي المفروض يسلّمه"}</div>
      <div style={{ fontSize: f(34), fontWeight: 900, color: C.amber, lineHeight: 1.2, whiteSpace: "nowrap" }}>
        {n(m.cash)} <span style={{ fontSize: f(14), fontWeight: 700, color: C.muted }}>ج.م</span>
      </div>
      {small(`${n(salesCash)} نقدي البيع + ${n(col.cash)} تحصيل نقدي`)}
    </div>
  );
  const totalIn = m.totalIn ?? 0;
  const allIn = box(
    "💰 إجمالي الفلوس اللي دخلت",
    totalIn,
    C.text,
    small(`نقدي ${n(salesCash + col.cash)} + فودافون ${n(m.vodafone.total)}${m.instapay ? ` + انستاباي ${n(m.instapay)}` : ""}${m.other ? ` + غيره ${n(m.other)}` : ""} (بيع + تحصيل)`)
  );
  const sales = r.rows.filter((x) => x.kind !== "collection");
  const cols = r.rows.filter((x) => x.kind === "collection");
  // ✏️ الفواتير اللي اتعدلت بعد اليوم: رقم صغير جنب العميل والتفاصيل تحت الجدول - invoices changed after the day: a mark + footnotes
  const editedRows = sales.filter((x) => x.edited?.length);
  const wrong = r.rows.filter((x) => x.check); // ⚠️ المبلغ ≠ المدفوع + آجل - amount ≠ paid + credit
  const checks = selfCheck(r); // 🛡️ الجدول = الكروت = ERPNext؟ - table = cards = ERPNext?
  const laterRows = sales.filter((x) => x.later?.length);
  // 💳 أكتر من طريقة دفع: التفصيل وتحته المجموع "= 1,450" - more than one method: the breakdown, then its sum
  const paidSum = (x: Report["rows"][number]) => payText(x.pays).includes(" + ") && <div style={{ fontWeight: 900, whiteSpace: "nowrap" }}>= {n(x.paid)}</div>;
  // كل طريقة في سطرها (الكلام الطويل زي ⚠️ بيتكسر عادي) - each method on its own line (long notes still wrap)
  const payLines = (x: Report["rows"][number]) =>
    x.payText.split(" + ").map((part, i) => (
      <div key={i} style={{ whiteSpace: /⚠️|—./.test(part) || part.length > 25 ? "normal" : "nowrap" }}>
        {i > 0 && "+ "}
        {part}
      </div>
    ));
  const paidCell = (x: Report["rows"][number]) => <td style={{ ...td, color: x.paid ? C.green : C.muted, fontWeight: 900 }}>{x.paid ? n(x.paid) : dash}</td>;
  const mark = (x: Report["rows"][number]) => editedRows.indexOf(x) + 1;

  return (
    <div
      ref={pageRef}
      dir="rtl"
      lang="ar"
      style={{ width: `${W}px`, minHeight: `${H}px`, boxSizing: "border-box", padding: `${f(22)} 18px ${f(18)}`, background: "#ffffff", color: C.text, fontFamily: FONT, display: "flex", flexDirection: "column" }}
    >
      {/* 1. الهيدر - header */}
      <div style={{ display: "flex", alignItems: "center", gap: f(12), borderBottom: `3px solid ${C.orange}`, paddingBottom: f(8) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" style={{ width: f(62), height: f(62), objectFit: "contain" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: f(21), fontWeight: 900, lineHeight: 1.2 }}>
            {COMPANY} <span style={{ color: C.orange }}>· تقرير يومي</span>
          </div>
          <div style={{ fontSize: f(16), fontWeight: 800, lineHeight: 1.5 }}>
            {r.rep.name}
            <span style={{ color: C.muted, fontWeight: 700 }}>
              {" "}
              · {r.rep.van}
              {r.rep.line ? ` · ${r.rep.line}` : ""}
            </span>
            {r.rep.phone && (
              <span style={{ color: C.muted, fontWeight: 700 }}>
                {" "}
                · 📞 <span dir="ltr">{toEnglishDigits(r.rep.phone)}</span>
              </span>
            )}
          </div>
        </div>
        <div style={{ textAlign: "end" }}>
          <div style={{ fontSize: f(18), fontWeight: 900, lineHeight: 1.25 }}>
            {weekday(r.date)} <span style={{ fontFamily: FONT }}>{dmy(r.date)}</span>
          </div>
          <div style={{ fontSize: f(11), color: C.muted }}>
            آخر تحديث {dmy(new Date(r.generatedAt).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }))} · {formatTime12(r.generatedAt, true)}
          </div>
        </div>
      </div>

      {/* 🛡️ الفحص: بيتطبع مع الصفحة، فمفيش تقرير بأرقام مختلفة بيطلع ساكت - the check: printed with the page, never silent */}
      {checks.length > 0 && (
        <div data-row data-check style={{ marginTop: f(8), border: `2.5px solid ${C.red}`, background: "#fff1f1", borderRadius: f(10), padding: `${f(6)} ${f(12)}`, color: C.red, lineHeight: 1.6 }}>
          <div style={{ fontSize: f(16), fontWeight: 900 }}>⚠️ الأرقام مش متطابقة</div>
          {checks.map((c, i) => (
            <div key={i} style={{ fontSize: f(12), fontWeight: 700 }}>
              {checkText(c)}
            </div>
          ))}
        </div>
      )}

      {/* 2. 🧮 الإجماليات (قبل الجداول) - the totals (before the tables) */}
      {section("🧮 الإجماليات")}
      <div data-row style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: f(8), alignItems: "start" }}>
        {boxes}
      </div>
      <div data-row style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: f(8), alignItems: "stretch", marginTop: f(8) }}>
        {held}
        {allIn}
      </div>

      {/* 3. 📦 الباكتات والجرد - packets & stock count */}
      {r.stock && (
        <>
          {section("📦 الباكتات والجرد", `${prevCol ? `من امبارح ${n(r.stock.total.prev)} · ` : ""}حمولة ${n(r.stock.total.load)} · مباع ${n(r.stock.total.sold)} · الجرد ${n(r.stock.total.count)}`)}
          {r.stock.rows.length === 0 ? (
            <p style={{ fontSize: f(12), color: C.muted, margin: 0 }}>العربية فاضية ومفيش حركة</p>
          ) : (
            <table data-repeat style={{ ...table, width: "62%" }}>
              <thead>
                <tr>
                  {["الصنف", ...(prevCol ? ["من امبارح"] : []), "الحمولة", ...(unloadCol ? ["التفريغ"] : []), "المباع", "الجرد"].map((h) => (
                    <th key={h} style={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.stock.rows.map((x, i) => (
                  <tr key={x.label} style={{ background: i % 2 ? C.zebra : "#fff" }} data-row>
                    <td style={{ ...tdStart, fontWeight: 800 }}>{x.label}</td>
                    {prevCol && <td style={{ ...td, fontWeight: 700 }}>{n(x.prev)}</td>}
                    <td style={{ ...td, fontWeight: 700 }}>{n(x.load)}</td>
                    {unloadCol && <td style={{ ...td, fontWeight: 700 }}>{n(x.unload)}</td>}
                    <td style={{ ...td, color: x.sold ? C.green : C.muted, fontWeight: 700 }}>{n(x.sold)}</td>
                    <td style={{ ...td, fontWeight: 900 }}>{n(x.count)}</td>
                  </tr>
                ))}
                <tr style={totalRow} data-row>
                  <td style={{ ...sum, textAlign: "start" }}>الإجمالي</td>
                  {prevCol && <td style={sum}>{n(r.stock.total.prev)}</td>}
                  <td style={sum}>{n(r.stock.total.load)}</td>
                  {unloadCol && <td style={sum}>{n(r.stock.total.unload)}</td>}
                  <td style={{ ...sum, color: C.green }}>{n(r.stock.total.sold)}</td>
                  <td style={{ ...sum, color: C.orange }}>{n(r.stock.total.count)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </>
      )}

      {/* 4. 👥 العملاء: البيع وتحته التحصيلات - customers: sales, then the collections */}
      {section("👥 العملاء", `${t.invoices} فاتورة${cols.length ? ` · ${cols.length} تحصيل` : ""}`)}
      {r.rows.length === 0 ? (
        <p style={{ fontSize: f(12), color: C.muted, margin: 0 }}>مفيش بيع ولا تحصيل اليوم ده</p>
      ) : (
        <table data-repeat style={table}>
          <thead>
            <tr>
              {["العميل", "الأصناف", "السعر", "باكت", "المبلغ", "المدفوع", "إجمالي المدفوع", "آجل", "المديونية بعد"].map((h) => (
                <th key={h} style={{ ...th, ...(/ /.test(h) ? { whiteSpace: "normal", lineHeight: 1.25 } : {}), width: COL_W[h] }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sales.map((x, i) => (
              <tr key={x.id} style={{ background: x.check || x.kind === "return" ? "#fff1f1" : x.addOnOf ? "#fff7ed" : i % 2 ? C.zebra : "#fff" }} data-row>
                <td style={{ ...tdStart, fontSize: "16px", fontWeight: 800 }}>
                  {x.addOnOf && <span style={{ color: C.orange, fontWeight: 900 }}>↳ </span>}
                  {x.check && <span style={{ color: C.red }}>⚠️ </span>}
                  {toEnglishDigits(x.customer)}
                  {x.kind === "return" && <span style={{ color: C.red, fontWeight: 900 }}> (مرتجع)</span>}
                  {!!x.edited?.length && (
                    <span title={x.edited.join("\n")} style={{ color: C.amber, fontWeight: 900, fontSize: "13px", whiteSpace: "nowrap" }}>
                      {" "}
                      ✏️ معدّلة <sup>{mark(x)}</sup>
                    </span>
                  )}
                </td>
                <td style={{ ...tdStart, fontWeight: 700 }}>{x.items ?? dash}</td>
                {/* 💲 السعر / الفئة - the price / tier */}
                <td style={{ ...tdStart, fontWeight: 700, color: x.price && /خاص/.test(x.price) ? C.amber : undefined }}>{x.price ?? dash}</td>
                <td style={{ ...td, fontWeight: 800 }}>{x.packets === null ? dash : n(x.packets)}</td>
                <td style={{ ...td, fontWeight: 800 }}>{x.amount === null ? dash : n(x.amount)}</td>
                <td style={{ ...tdStart, color: x.paid ? C.green : C.muted, fontWeight: 700 }}>
                  {payLines(x)}
                  {paidSum(x)}
                </td>
                {paidCell(x)}
                <td style={{ ...td, color: x.credit ? C.red : C.muted, fontWeight: x.credit ? 800 : 400 }}>{x.credit ? n(x.credit) : dash}</td>
                <td style={{ ...td, fontWeight: 700 }}>{x.debtAfter === null ? dash : n(x.debtAfter)}</td>
              </tr>
            ))}
            {cols.map((x) => (
              // 💵 الضغط على التحصيل بيفتح تفاصيله (في المعاينة) - tapping a collection opens its details (in the preview)
              <tr key={x.id} style={{ background: "#effaf3", cursor: onCollection && COL.test(x.id) ? "pointer" : undefined }} data-row onClick={() => COL.test(x.id) && onCollection?.(Number(x.id.slice(4)))}>
                <td style={{ ...tdStart, fontSize: "16px", fontWeight: 800 }}>
                  {!/⚠️ دفعة/.test(x.customer) && <span style={{ color: C.green, fontWeight: 900 }}>💵 تحصيل</span>} {x.check && <span style={{ color: C.red }}>⚠️ </span>}
                  {toEnglishDigits(x.customer)}
                </td>
                <td style={td}>{dash}</td>
                <td style={td}>{dash}</td>
                <td style={td}>{dash}</td>
                <td style={td}>{dash}</td>
                <td style={{ ...tdStart, color: C.green, fontWeight: 800 }}>
                  {payLines(x)}
                  {paidSum(x)}
                  {x.discount > 0 && <div style={{ color: C.amber }}>+ خصم تسوية {n(x.discount)}</div>}
                </td>
                {paidCell(x)}
                <td style={td}>{dash}</td>
                <td style={{ ...td, fontWeight: 700 }}>
                  {x.debtBefore === null ? "—" : n(x.debtBefore)} <span style={{ whiteSpace: "nowrap" }}>← <b>{x.debtAfter === null ? "—" : n(x.debtAfter)}</b></span>
                </td>
              </tr>
            ))}
            <tr style={totalRow} data-row>
              <td style={{ ...sum, textAlign: "start" }} colSpan={3}>
                الإجمالي
              </td>
              <td style={sum}>{n(t.packets)}</td>
              <td style={sum}>{n(t.amount)}</td>
              <td style={{ ...td, textAlign: "start", fontSize: "13px", color: C.sub, fontWeight: 700 }}>{t.collections > 0 && `منه تحصيل ${n(t.collections)}`}</td>
              <td style={{ ...sum, color: C.green }}>{n(t.paid)}</td>
              <td style={{ ...sum, color: C.red }}>{n(t.credit)}</td>
              <td style={td} />
            </tr>
          </tbody>
        </table>
      )}

      {wrong.length > 0 && (
        <div style={{ fontSize: f(11.5), color: C.red, fontWeight: 700, marginTop: f(6), lineHeight: 1.6 }} data-row>
          <b>⚠️ أرقام مش مظبوطة (المبلغ لازم = المدفوع + آجل):</b>
          {wrong.map((x) => (
            <div key={x.id}>
              {toEnglishDigits(x.customer)} ({x.id}): {x.check}
            </div>
          ))}
        </div>
      )}
      {editedRows.length > 0 && (
        <div style={{ fontSize: f(10.5), color: C.muted, marginTop: f(6), lineHeight: 1.6 }} data-row>
          <b style={{ color: C.amber }}>✏️ اتعدلت بعد اليوم ده (المبلغ فوق بعد التعديل):</b>
          {editedRows.map((x) => (
            <div key={x.id}>
              <sup style={{ color: C.amber, fontWeight: 900 }}>{mark(x)}</sup> {toEnglishDigits(x.customer)} ({x.id}): {x.edited!.join(" · ")}
            </div>
          ))}
        </div>
      )}
      {laterRows.length > 0 && (
        <div style={{ fontSize: f(10.5), color: C.muted, marginTop: f(6), lineHeight: 1.6 }} data-row>
          <b style={{ color: C.green }}>💵 اتدفع بعد كده (محسوب على يوم الدفع، مش في أرقام اليوم ده):</b>
          {laterRows.map((x) => (
            <div key={x.id}>
              {toEnglishDigits(x.customer)} ({x.id}): {x.later!.join(" · ")}
            </div>
          ))}
        </div>
      )}
      {r.sources && (
        <div data-row data-sources style={{ fontSize: f(12), marginTop: f(6), lineHeight: 1.7 }}>
          {([["🏪 قطاعي", r.sources.retail], ["🏭 المخزن الرئيسي", r.sources.main]] as const).map(([label, v]) => (
            <div key={label}><b>{label}:</b> {sideText(v)}</div>
          ))}
        </div>
      )}
      {r.notes.length > 0 && <p style={{ fontSize: f(10.5), color: C.red, marginTop: f(6) }}>⚠ {r.notes.join(" · ")}</p>}
      <div style={{ flex: 1, minHeight: f(8) }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: f(9.5), color: C.muted, marginTop: f(6) }}>
        <span>لوحة متابعة الصفوة — تقرير يومي</span>
        <span>
          {r.rep.name} · {dmy(r.date)}
        </span>
      </div>
    </div>
  );
}

// ===== الملفات - the files =====
async function capture(node: HTMLElement) {
  const { toCanvas, getFontEmbedCSS } = await import("html-to-image");
  await Promise.all([document.fonts.load(`400 16px 'Cairo Variable'`), document.fonts.load(`900 16px 'Cairo Variable'`)]).catch(() => undefined);
  await document.fonts.ready;
  await Promise.all(Array.from(node.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
  const fontEmbedCSS = await getFontEmbedCSS(node);
  const height = Math.max(H, node.scrollHeight);
  const canvas = await toCanvas(node, { pixelRatio: 2, fontEmbedCSS, backgroundColor: "#ffffff", width: W, height, canvasWidth: W, canvasHeight: height });
  return { canvas, height, scale: canvas.width / W };
}

// 📄 جدول data-repeat بيكمل في الصفحة اللي بعدها: القطع بين الصفوف بس، ورأس الجدول بيتكرر. null = التقرير ده مفيهوش (القطع العادي)
// A data-repeat table continues on the next page: cut between rows only, its header repeated. null = none here (the plain cuts)
type Slice = { from: number; to: number; head: { from: number; to: number } | null };
const NEXT_TOP = 22; // هامش فوق الصفحات اللي بعد الأولى - the top margin of later pages
function tableSlices(node: HTMLElement, height: number): Slice[] | null {
  const tables = Array.from(node.querySelectorAll<HTMLElement>("table[data-repeat]"));
  if (!tables.length) return null;
  if (height <= H + 1) return [{ from: 0, to: height, head: null }];
  const box = node.getBoundingClientRect();
  const scale = box.height / node.offsetHeight || 1;
  const span = (el: Element) => {
    const b = el.getBoundingClientRect();
    return { from: (b.top - box.top) / scale, to: (b.bottom - box.top) / scale };
  };
  const heads = tables.map((t) => ({ head: span(t.querySelector("thead")!), end: span(t).to }));
  const ends = Array.from(node.querySelectorAll("[data-row]"), (el) => span(el).to).sort((a, b) => a - b);
  const out: Slice[] = [];
  for (let from = 0; from < height - 1; ) {
    const head = heads.find((t) => t.head.to <= from + 1 && from < t.end - 1)?.head ?? null;
    const room = H - (from ? NEXT_TOP : 0) - (head ? head.to - head.from : 0);
    let to = height;
    if (height - from > room) {
      const fits = ends.filter((e) => e > from + 1 && e <= from + room - NEXT_TOP);
      to = fits.length ? fits[fits.length - 1] : from + room;
    }
    out.push({ from, to, head });
    from = to;
  }
  return out;
}
function sheets(canvas: HTMLCanvasElement, scale: number, slices: Slice[], type: "image/jpeg" | "image/png" = "image/jpeg", edge = 0): string[] {
  // edge: خط آخر صف قبل القطع يبان كامل - keeps the full line under the last row before a cut
  return slices.map((s) => {
    const page = document.createElement("canvas");
    page.width = Math.round(W * scale);
    page.height = Math.round(H * scale);
    const ctx = page.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    let y = s.from ? Math.round(NEXT_TOP * scale) : 0;
    for (const part of s.head ? [s.head, { from: s.from, to: s.to + edge }] : [{ from: s.from, to: s.to + edge }]) {
      const top = Math.round(part.from * scale);
      const h = Math.min(canvas.height, Math.round(part.to * scale)) - top;
      ctx.drawImage(canvas, 0, top, canvas.width, h, 0, y, canvas.width, h);
      y += h;
    }
    return page.toDataURL(type, 0.93);
  });
}

// أماكن القطع بين الصفوف (لو التقرير أطول من صفحة) - cut points between rows (when the report is taller than a page)
function pageCuts(node: HTMLElement, height: number): number[] {
  const top = node.getBoundingClientRect().top;
  const scale = node.getBoundingClientRect().height / node.offsetHeight || 1;
  const ends = Array.from(node.querySelectorAll<HTMLElement>("[data-row], thead"))
    .map((el) => (el.getBoundingClientRect().bottom - top) / scale)
    .sort((a, b) => a - b);
  const cuts = [0];
  while (height - cuts[cuts.length - 1] > H) {
    const start = cuts[cuts.length - 1];
    const fit = ends.filter((e) => e > start + 40 && e <= start + H);
    cuts.push(fit.length ? fit[fit.length - 1] : start + H);
  }
  cuts.push(height);
  return cuts;
}

// 👁️ كل التلاتة بيفتحوا المعاينة (components/ExportPreview) — مفيش تنزيل قبل "⬇️ تنزيل" جواها
// All three open the preview (components/ExportPreview) — nothing downloads before its "⬇️ تنزيل"
// fullPage: الطباعة بعرض A4 كله، صفحات مقطوعة بين الصفوف (تقرير اليوم) - prints the full A4 width, pages cut between rows (the daily report)
async function pngFile(node: HTMLElement, name: string, kind: "png" | "print", fullPage = false) {
  const { canvas, height, scale } = await capture(node);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("png");
  // 🖨️ أطول من صفحة: الطباعة بنفس صفحات الـ PDF (صورة واحدة كانت بتتقطع في نص صف) - longer than a page: print the PDF's own pages (one tall image was cut mid-row)
  if (fullPage) {
    const a4 = sheets(canvas, scale, tableSlices(node, height) ?? [{ from: 0, to: height, head: null }], "image/png", 1);
    openExportPreview({ kind, name: `${name}.png`, blob, pages: kind === "print" ? a4 : [URL.createObjectURL(blob)], fullPage: a4 });
    return;
  }
  const slices = kind === "print" ? tableSlices(node, height) : null;
  openExportPreview({ kind, name: `${name}.png`, blob, pages: slices && slices.length > 1 ? sheets(canvas, scale, slices) : [URL.createObjectURL(blob)] });
}
export const downloadPng = (node: HTMLElement, name: string, fullPage = false) => pngFile(node, name, "png", fullPage);
// 🖨️ طباعة: معاينة الصورة، والطباعة من جواها - print: the image's preview, printing from inside it
export const printNode = (node: HTMLElement, name: string, fullPage = false) => pngFile(node, name, "print", fullPage);

export async function downloadPdf(node: HTMLElement, name: string, fullPage = false) {
  const [{ canvas, height, scale }, { jsPDF }] = await Promise.all([capture(node), import("jspdf")]);
  const slices = tableSlices(node, height);
  const cuts = slices ? [] : pageCuts(node, height);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const pages: string[] = slices ? sheets(canvas, scale, slices, "image/jpeg", fullPage ? 1 : 0) : [];
  pages.forEach((jpeg, i) => {
    if (i > 0) pdf.addPage("a4", "portrait");
    pdf.addImage(jpeg, "JPEG", 0, 0, 210, 297);
  });
  for (let i = 0; i < cuts.length - 1; i++) {
    const page = document.createElement("canvas");
    page.width = Math.round(W * scale);
    page.height = Math.round(H * scale);
    const ctx = page.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    const y = Math.round(cuts[i] * scale);
    const h = Math.round((cuts[i + 1] - cuts[i]) * scale);
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (i > 0) pdf.addPage("a4", "portrait");
    const jpeg = page.toDataURL("image/jpeg", 0.93);
    pages.push(jpeg);
    pdf.addImage(jpeg, "JPEG", 0, 0, 210, 297);
  }
  pdf.setProperties({ title: name });
  openExportPreview({ kind: "pdf", name: `${name}.pdf`, blob: pdf.output("blob"), pages, ...(fullPage ? { fullPage: pages } : {}) });
}

// ===== المعاينة + الزرارين - the preview + the two buttons =====
// maxDate: الأيام لحد النهارده دايمًا (أزرار الفترة) - days up to today always (the period chips)
export function DayReportModal({ rep, date: initialDate, minDate, onClose }: { rep: string; date: string; minDate?: string; maxDate?: string; onClose: () => void }) {
  const [date, setDate] = useState(initialDate);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"png" | "pdf" | "print" | null>(null);
  const [nonce, setNonce] = useState(0); // 🔄 تحديث: نجيب التقرير تاني - refresh: fetch the report again
  useRefreshSignal(() => setNonce((x) => x + 1)); // 🔄 تحديث البيانات من الهيدر - the header's refresh
  const [loading, setLoading] = useState(false);
  const [fitted, setFitted] = useState(false); // الصفحة اتظبطت على الحجم - the page settled on its size
  const exportAfter = useRef<"png" | "pdf" | "print" | null>(null); // تحميل مستني التقرير الجديد - a download waiting for the fresh report
  const [density, setDensity] = useState(0);
  const canMoney = useCan("invoice_cancel");
  const [collection, setCollection] = useState<number | null>(null); // 💵 تفاصيل تحصيل من التقرير - a collection's details
  const [fixing, setFixing] = useState<string | null>(null); // 🧷 الفاتورة الملغية اللي سابت الدفعة - the gone invoice that left the payment
  const [fit, setFit] = useState(0.5);
  const [pageH, setPageH] = useState(H);
  const [pages, setPages] = useState(1);
  const page = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // لايف دايماً: كل فتح / تحديث / تحميل بيبني التقرير من ERPNext من جديد (مفيش كاش) - always live: every open / refresh /
  // download rebuilds the report from ERPNext (no cache)
  useEffect(() => {
    let live = true;
    setError(null);
    setLoading(true);
    fetch(`/api/sales/day-report?rep=${encodeURIComponent(rep)}&date=${date}&t=${Date.now()}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) {
          setError(body.error ?? "التقرير مش متاح دلوقتي");
          exportAfter.current = null;
          setBusy(null);
        } else {
          setFitted(false);
          setDensity(0);
          setReport(body as Report);
        }
      })
      .catch(() => {
        if (!live) return;
        setError("غير متصل — جرب تاني بعد شوية");
        exportAfter.current = null;
        setBusy(null);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [rep, date, nonce]);
  // يوم تاني: امسح القديم - another day: clear the old one
  useEffect(() => setReport(null), [rep, date]);

  // صفحة واحدة لو ينفع (الجداول مش بتصغر) - one page when possible (the tables never shrink)
  useLayoutEffect(() => {
    if (!report || !page.current) return;
    if (page.current.scrollHeight > H + 1 && density < DENSITIES.length - 1) setDensity(density + 1);
    else {
      setPageH(page.current.scrollHeight);
      setPages(tableSlices(page.current, page.current.scrollHeight)?.length ?? Math.ceil((page.current.scrollHeight - 1) / H));
      setFitted(true);
    }
  }, [report, density]);

  // المعاينة على قد الشاشة - the preview sized to the screen
  useLayoutEffect(() => {
    const measure = () => box.current && setFit(Math.min(1, (box.current.clientWidth - 8) / W));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !fixing && collection === null && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, fixing, collection]);

  // 👁️ صورة / PDF / طباعة: نجيب التقرير من جديد الأول، وبعد ما يترسم ويتظبط نفتح المعاينة (التنزيل من جواها)
  // Image / PDF / print: fetch the report again first, then once drawn and fitted open the preview (download from inside)
  const save = useCallback(
    (kind: "png" | "pdf" | "print") => {
      if (busy) return;
      setBusy(kind);
      exportAfter.current = kind;
      setNonce((x) => x + 1);
    },
    [busy]
  );
  useEffect(() => {
    const kind = exportAfter.current;
    if (!kind || !fitted || loading || !report || !page.current) return;
    exportAfter.current = null;
    const el = page.current;
    (kind === "png" ? downloadPng : kind === "pdf" ? downloadPdf : printNode)(el, reportFileName(report), true)
      .catch((e) => {
        console.error("[day-report] export failed:", e);
        alert("الملف ما اتعملش — جرب تاني");
      })
      .finally(() => setBusy(null));
  }, [fitted, loading, report]);

  const mismatch = report ? selfCheck(report) : [];
  const btn = "h-11 rounded-xl px-4 text-[16px] font-extrabold whitespace-nowrap disabled:opacity-50";
  // جوه لوحة المندوب زي باقي اللوحات (على الموبايل الصفحة كلها متصغرة) - inside the rep panel like the other overlays
  return (
    <div className="fixed inset-0 below-hdr z-[90] flex flex-col bg-black/85" onClick={onClose} role="dialog" aria-label="تقرير اليوم">
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 bg-card border-b border-cardBorder" onClick={(e) => e.stopPropagation()}>
        <p className="text-[18px] font-extrabold text-white">🖨️ تقرير اليوم</p>
        {/* 📅 نفس أزرار كشف الخزنة (أيام بس: التقرير ليوم واحد) - the statement's chips (days only: the report is for one day) */}
        <PeriodChips value={periodOfDay(date)} ids={["today", "yesterday", "before", "day"]} min={minDate} onChange={(p) => setDate(dayOfPeriod(p) ?? date)} />
        {report && (
          <span className="text-[13px] font-bold text-gray-400 whitespace-nowrap">
            آخر تحديث: <span className="font-numbers text-gray-200">{formatTime12(report.generatedAt, true)}</span>
          </span>
        )}
        <button
          type="button"
          disabled={loading || !!busy}
          onClick={() => setNonce((x) => x + 1)}
          className="h-10 rounded-xl px-3 text-[15px] font-extrabold whitespace-nowrap border border-cardBorder text-gray-200 hover:text-white disabled:opacity-50"
        >
          {loading && !busy ? "جاري التحديث..." : "🔄 تحديث"}
        </button>
        <span className="flex-1" />
        <button type="button" disabled={!report || !!busy} onClick={() => save("png")} className={`${btn} border border-brandOrange/70 bg-brandOrange/15 text-brandOrange`}>
          {busy === "png" ? "جاري التجهيز..." : "🖼️ صورة"}
        </button>
        <button type="button" disabled={!report || !!busy} onClick={() => save("pdf")} className={`${btn} bg-brandOrange text-white`}>
          {busy === "pdf" ? "جاري التجهيز..." : "📄 PDF"}
        </button>
        <button type="button" disabled={!report || !!busy} onClick={() => save("print")} className={`${btn} border border-cardBorder text-gray-200 hover:text-white`}>
          {busy === "print" ? "جاري التجهيز..." : "🖨️ طباعة"}
        </button>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder text-gray-300 hover:text-white">
          <X size={24} />
        </button>
      </div>
      {/* 🛡️ نفس التحذير فوق الصفحة (بيبان على الموبايل من غير تكبير) - the same warning above the page (readable on a phone) */}
      {mismatch.length > 0 && (
        <div className="shrink-0 bg-statusRed text-white px-3 py-2 text-center max-h-[30vh] overflow-y-auto" role="alert" onClick={(e) => e.stopPropagation()}>
          <p className="text-[18px] font-extrabold">⚠️ الأرقام مش متطابقة</p>
          {mismatch.map((c, i) => (
            <p key={i} className="text-[14px] font-bold leading-snug">
              {checkText(c)}
            </p>
          ))}
        </div>
      )}
      {/* 🧷 زرار التصليح بره الصفحة (عشان ميطلعش في الصورة / الـ PDF) - the fix button sits outside the page (never in the image / PDF) */}
      {canMoney &&
        report?.fixes.map((x) => (
            <div key={x.payment} className="shrink-0 flex flex-wrap items-center justify-center gap-2 bg-statusRed/15 px-3 py-2" onClick={(e) => e.stopPropagation()}>
              <span className="text-[15px] font-bold text-red-200">
                🧷 دفعة زيادة: {toEnglishDigits(x.customer)} · <span className="font-numbers">{x.amount.toLocaleString("en-US")}</span> · <span dir="ltr">{x.payment}</span>
                {!x.invoice && " — تتلغى من سجل العمليات"}
              </span>
              {x.invoice && <button type="button" disabled={loading || !!busy} onClick={() => setFixing(x.invoice)} className="h-10 rounded-xl bg-statusRed px-4 text-[15px] font-extrabold text-white disabled:opacity-50">
                🔧 صلّح
              </button>}
            </div>
          ))}
      {collection !== null && <CollectionSheet id={collection} onClose={() => setCollection(null)} />}
      {fixing && (
        <div onClick={(e) => e.stopPropagation()}>
          <DeleteDialog invoice={fixing} onlyGone onClose={() => setFixing(null)} onDone={() => setNonce((x) => x + 1)} />
        </div>
      )}
      {report && pages > 1 && (
        <p className="shrink-0 bg-amber-500/15 text-amber-300 text-center text-[14px] font-bold py-1" onClick={(e) => e.stopPropagation()}>
          اليوم طويل: الـ PDF هيطلع {pages} صفحات والصورة أطول
        </p>
      )}
      <div ref={box} className="flex-1 min-h-0 overflow-auto p-1 sm:p-4" onClick={(e) => e.stopPropagation()}>
        {error ? (
          <p className="text-center text-xl text-gray-300 mt-16">{error}</p>
        ) : !report || (loading && !busy) ? (
          <p className="text-center text-xl text-gray-400 mt-16">جاري تحضير التقرير...</p>
        ) : (
          <div style={{ width: W * fit, height: pageH * fit, margin: "0 auto" }} dir="ltr">
            <div style={{ width: W, transform: `scale(${fit})`, transformOrigin: "top left", boxShadow: "0 4px 30px rgba(0,0,0,.5)" }}>
              <Page r={report} density={DENSITIES[density]} pageRef={page} onCollection={setCollection} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
