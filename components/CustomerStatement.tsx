"use client";

// 📄 كشف حساب عميل (قراية بس): فترة بالضغط ← معاينة صفحات A4 حقيقية (رأس الجدول ورقم الصفحة على كل صفحة) ← PDF / Excel / الاتنين /
// طباعة / صورة / مشاركة. الصفحات بتتصور في المتصفح زي ما هي (العربي مظبوط)، والإكسيل بيتعمل على السيرفر من نفس الأرقام
// A customer's account statement (read only): a tapped period → a preview of real A4 pages (table header and page number on each)
// → PDF / Excel / both / print / image / share. The pages are captured in the browser as shown (correct Arabic); the Excel
// file is built on the server from the same numbers
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cairoToday, lastMonths, monthLastDay, prevMonth } from "@/lib/cairo-day";
import { formatTime12, toEnglishDigits } from "@/lib/format";
import { useAccess } from "@/lib/share-context";
import { STATEMENT_KIND_LABEL, statementFileName, type Statement, type StatementKind, type StatementRow } from "@/lib/statement-types";
import { DateButton } from "./DatePick";
import { printImages, saveBlob } from "./ExportPreview";

const W = 794; // A4 بـ 96dpi - A4 at 96 dpi
const H = 1123;
const PAD_X = 28;
const PAD_TOP = 24;
const FOOT = 34; // آخر الصفحة: رقم الصفحة - the footer with the page number
const ROOM = H - PAD_TOP - FOOT - 8;
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const C = { text: "#1d2230", muted: "#5b6577", line: "#e2ddd5", zebra: "#f7f8fa", card: "#fbfaf8", head: "#c9500a", orange: "#e8700f", green: "#15803d", red: "#b91c1c", amber: "#b45309", navy: "#1d2230", soft: "#fdf0e4" };
const KIND_COLOR: Record<StatementKind, string> = { opening: C.muted, invoice: C.text, return: C.red, payment: C.green, refund: C.red, discount: C.amber, settlement: C.amber };
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

const n = (v: number) => {
  const text = (Math.round(v * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return v < 0 ? `\u2066${text}\u2069` : text; // العلامة متتنقلش في العربي - keeps the sign in place in RTL
};
const dmy = (d: string) => d.split("-").reverse().join("/");
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

// ===== الزرار (اللي يقدر يفتح صفحة العملاء بس) - the button (only for whoever can open the customers page) =====
export function StatementButton({ onClick, small = false }: { onClick: () => void; small?: boolean }) {
  const access = useAccess();
  if (access && !access.routes.includes("/customers")) return null;
  return (
    <button
      type="button"
      title="كشف حساب العميل — PDF أو Excel"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`rounded-xl border border-sky-400/60 bg-sky-400/10 font-extrabold text-sky-200 whitespace-nowrap hover:bg-sky-400/20 max-[1023px]:min-h-[44px] ${small ? "ms-2 px-2 text-[13px] leading-[1.9]" : "px-3 py-1 text-[14px]"}`}
    >
      📄 كشف حساب
    </button>
  );
}

// ===== الفترة - the period =====
type PeriodId = "month" | "last" | "three" | "year" | "all" | "pick" | "range";
const CHIPS: [PeriodId, string][] = [
  ["month", "الشهر ده"],
  ["last", "الشهر اللي فات"],
  ["three", "آخر 3 شهور"],
  ["year", "من أول السنة"],
  ["all", "من الأول"],
  ["pick", "شهر معيّن"],
  ["range", "من تاريخ ← لتاريخ"],
];
function rangeOf(id: PeriodId, month: string, from: string, to: string): { from: string; to: string } {
  const today = cairoToday();
  const now = today.slice(0, 7);
  if (id === "month") return { from: `${now}-01`, to: today };
  if (id === "last") return { from: `${prevMonth(now)}-01`, to: monthLastDay(prevMonth(now)) };
  if (id === "three") return { from: `${prevMonth(prevMonth(now))}-01`, to: today };
  if (id === "year") return { from: `${now.slice(0, 4)}-01-01`, to: today };
  if (id === "pick") return { from: `${month}-01`, to: month === now ? today : monthLastDay(month) };
  if (id === "range") return { from, to };
  return { from: "", to: today };
}

// ===== الورقة - the paper =====
// أجزاء الكشف بالترتيب: كل جزء بيتقاس لوحده وبعدين بيتوزعوا على الصفحات - the statement's pieces in order: measured one by one, then paged
type Piece = { key: string; row: boolean; node: ReactNode; keep?: boolean };
const COLS = [70, 62, 128, 0, 78, 78, 84];
const th: CSSProperties = { background: C.head, color: "#fff", fontWeight: 800, fontSize: 11.5, padding: "5px 5px", textAlign: "center", whiteSpace: "nowrap" };
const td: CSSProperties = { fontSize: 11.5, padding: "4px 5px", borderBottom: `1px solid ${C.line}`, verticalAlign: "middle", lineHeight: 1.45, textAlign: "center" };
const cash: CSSProperties = { ...td, whiteSpace: "nowrap", fontWeight: 700 };

function Table({ head, children }: { head: boolean; children: ReactNode }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <colgroup>
        {COLS.map((w, i) => (
          <col key={i} style={w ? { width: w } : undefined} />
        ))}
      </colgroup>
      {head && (
        <thead>
          <tr data-head>
            {["التاريخ", "النوع", "رقم المستند", "البيان", "مدين (عليه)", "دائن (دفع)", "الرصيد بعده"].map((x) => (
              <th key={x} style={{ ...th, fontSize: x.length > 10 ? 10.5 : 11.5 }}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>{children}</tbody>
    </table>
  );
}

function Box({ label, value, color, strong }: { label: string; value: ReactNode; color?: string; strong?: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0, border: `1.5px solid ${strong ? C.orange : C.line}`, background: strong ? C.soft : C.card, borderRadius: 9, padding: "6px 8px", textAlign: "center" }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: C.muted, whiteSpace: "nowrap" }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 900, color: color ?? C.text, lineHeight: 1.35, whiteSpace: "nowrap" }}>{value}</div>
    </div>
  );
}

const side = (v: number) => (v > 0.004 ? "عليه" : v < -0.004 ? "له" : "خالص");

function piecesOf(s: Statement, logo: string, details: boolean): Piece[] {
  const t = s.totals;
  const c = s.customer;
  const out: Piece[] = [];
  const block = (key: string, node: ReactNode) => out.push({ key, row: false, node });
  const info: [string, string][] = s.debtor ? [["الحساب", "مدينون متنوعون"]] : [
    ["الكود", c.id],
    ["التليفون", c.phone ?? "—"],
    ["المندوب", c.rep ?? "—"],
    ["المنطقة", c.area ?? "—"],
    ["العنوان", c.address ?? "—"],
  ];
  block(
    "head",
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, borderBottom: `3px solid ${C.orange}`, paddingBottom: 8 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="" style={{ width: 64, height: 78, objectFit: "contain" }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 23, fontWeight: 900, lineHeight: 1.4 }}>مصنع الصفوة للفحم</div>
          <div style={{ fontSize: 16, fontWeight: 900, color: C.orange }}>{s.debtor ? "كشف حساب — مدينون متنوعون" : "كشف حساب عميل"}</div>
        </div>
        <div style={{ textAlign: "end", fontSize: 12, fontWeight: 700, color: C.muted, lineHeight: 1.7 }}>
          <div style={{ fontSize: 14.5, fontWeight: 900, color: C.text }}>
            من {dmy(s.from)} لحد {dmy(s.to)}
          </div>
          <div>اتطبع {formatTime12(s.generatedAt, true)}{" "}{dmy(s.today)}</div>
        </div>
      </div>
      <div style={{ marginTop: 9, border: `1.5px solid ${C.line}`, borderRadius: 9, background: C.card, padding: "7px 12px" }}>
        <div style={{ fontSize: 19, fontWeight: 900, lineHeight: 1.5 }}>{toEnglishDigits(c.name)}</div>
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 18, fontSize: 12, lineHeight: 1.8 }}>
          {info.map(([k, v]) => (
            <span key={k}>
              <span style={{ color: C.muted, fontWeight: 700 }}>{k}: </span>
              <b>{toEnglishDigits(v)}</b>
            </span>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 7, margin: "8px 0 9px" }}>
        <Box label="رصيد أول المدة" value={n(s.opening)} />
        <Box label="مدين (عليه)" value={n(t.debit)} />
        <Box label="دائن (دفع)" value={n(t.credit)} color={C.green} />
        <Box label={`رصيد آخر المدة (${side(s.closing)})`} value={`${n(Math.abs(s.closing))} ج.م`} color={s.closing > 0.004 ? C.head : C.green} strong />
      </div>
      {!s.check.ok && <div style={{ marginBottom: 8, border: `2px solid ${C.red}`, borderRadius: 9, background: "#fff1f1", color: C.red, padding: "6px 12px", fontSize: 13, fontWeight: 900 }}>⚠️ الكشف مش مطابق — {s.check.problem}</div>}
    </div>
  );
  const row = (key: string, node: ReactNode, keep = false) => out.push({ key, row: true, node, keep });
  row(
    "opening",
    <tr style={{ background: C.soft }}>
      <td style={{ ...td, fontWeight: 800 }}>{dmy(s.from)}</td>
      <td colSpan={5} style={{ ...td, textAlign: "start", fontWeight: 900 }}>
        رصيد أول المدة
      </td>
      <td style={{ ...cash, fontWeight: 900 }}>{n(s.opening)}</td>
    </tr>
  );
  s.rows.forEach((r: StatementRow, i) => {
    const bg = i % 2 ? C.zebra : "#fff";
    const lines = details ? r.items : [];
    row(
      r.key,
      <tr style={{ background: bg }}>
        <td style={{ ...td, whiteSpace: "nowrap", fontWeight: 700 }}>{dmy(r.date)}</td>
        <td style={{ ...td, fontWeight: 900, color: KIND_COLOR[r.kind], whiteSpace: "nowrap", fontSize: r.kind === "opening" ? 9 : 11.5 }}>{r.label ?? STATEMENT_KIND_LABEL[r.kind]}</td>
        <td dir="ltr" style={{ ...td, fontSize: 10, whiteSpace: "nowrap", color: C.muted, fontWeight: 700 }}>
          {r.doc}
        </td>
        <td style={{ ...td, textAlign: "start", overflowWrap: "anywhere" }}>{toEnglishDigits(r.text)}</td>
        <td style={cash}>{r.debit ? n(r.debit) : ""}</td>
        <td style={{ ...cash, color: C.green }}>{r.credit ? n(r.credit) : ""}</td>
        <td style={{ ...cash, fontWeight: 900 }}>{n(r.balance)}</td>
      </tr>,
      lines.length > 0
    );
    lines.forEach((x, k) => {
      const last = k === lines.length - 1 && !r.itemsDiscount;
      const cell: CSSProperties = { ...td, fontSize: 10.5, padding: "2px 5px", color: C.muted, borderBottom: last ? `1px solid ${C.line}` : "none" };
      row(
        `${r.key}-${k}`,
        <tr style={{ background: bg }}>
          <td colSpan={2} style={cell} />
          <td colSpan={2} style={{ ...cell, textAlign: "start" }}>
            ▪ {toEnglishDigits(x.code)}
          </td>
          <td style={{ ...cell, whiteSpace: "nowrap" }}>
            {n(x.qty)} {x.unit}
          </td>
          <td style={{ ...cell, whiteSpace: "nowrap" }}>× {n(x.price)}</td>
          <td style={{ ...cell, whiteSpace: "nowrap", fontWeight: 700 }}>= {n(x.total)}</td>
        </tr>,
        !last
      );
    });
    if (lines.length && r.itemsDiscount)
      row(
        `${r.key}-d`,
        <tr style={{ background: bg }}>
          <td colSpan={2} style={{ ...td, padding: "2px 5px" }} />
          <td colSpan={4} style={{ ...td, fontSize: 10.5, padding: "2px 5px", textAlign: "start", color: C.amber, fontWeight: 700 }}>
            ▪ خصم على الفاتورة
          </td>
          <td style={{ ...td, fontSize: 10.5, padding: "2px 5px", color: C.amber, fontWeight: 700, whiteSpace: "nowrap" }}>= {n(r.kind === "return" ? r.itemsDiscount : -r.itemsDiscount)}</td>
        </tr>
      );
  });
  if (!s.rows.length)
    row(
      "none",
      <tr>
        <td colSpan={7} style={{ ...td, padding: 18, fontSize: 14, fontWeight: 800, color: C.muted }}>
          مفيش حركات في الفترة دي
        </td>
      </tr>
    );
  row(
    "closing",
    <tr style={{ background: C.navy }}>
      <td style={{ ...td, color: "#fff", fontWeight: 800 }}>{dmy(s.to)}</td>
      <td colSpan={3} style={{ ...td, color: "#fff", textAlign: "start", fontWeight: 900, fontSize: 13 }}>
        رصيد آخر المدة ({side(s.closing)})
      </td>
      <td style={{ ...cash, color: "#fff", fontWeight: 900 }}>{n(t.debit)}</td>
      <td style={{ ...cash, color: "#fff", fontWeight: 900 }}>{n(t.credit)}</td>
      <td style={{ ...cash, color: "#ffd9a8", fontWeight: 900, fontSize: 13 }}>{n(s.closing)}</td>
    </tr>
  );
  const line = (label: string, value: string, sub = false, color?: string) => (
    <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: sub ? "2px 14px 2px 0" : "3px 0", borderBottom: `1px solid ${C.line}`, fontSize: sub ? 11.5 : 12.5, fontWeight: sub ? 700 : 900, color: sub ? C.muted : color ?? C.text }}>
      <span>{label}</span>
      <span style={{ whiteSpace: "nowrap" }}>{value}</span>
    </div>
  );
  const card: CSSProperties = { flex: 1, minWidth: 0, border: `1.5px solid ${C.line}`, borderRadius: 9, background: C.card, padding: "6px 12px 8px" };
  if (s.debtor) {
    block(
      "totals",
      <div style={{ paddingTop: 12 }}>
        <div style={card}>
          {line("إجمالي اللي اتصرفله", `${n(t.sales)} ج.م`)}
          {line("إجمالي اللي دفعه", `${n(t.paid)} ج.م`, false, C.green)}
          {t.settlements !== 0 && line(`تسويات (${t.settlements > 0 ? "عليه" : "له"})`, `${n(Math.abs(t.settlements))} ج.م`, false, C.amber)}
        </div>
      </div>
    );
    return out;
  }
  block(
    "totals",
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", paddingTop: 12 }}>
      <div style={card}>
        {line(`إجمالي المبيعات (${n(t.invoices)} فاتورة)`, `${n(t.sales)} ج.م`)}
        {t.invoiceDiscounts > 0 && line("بعد خصم على الفواتير", n(t.invoiceDiscounts), true)}
        {line("إجمالي الباكتات", `${n(t.packets)} باكت`)}
        {t.returnedPackets > 0 && line("بعد طرح المرتجع", `${n(t.returnedPackets)} باكت`, true)}
        {t.otherUnits.map((u) => line(`إجمالي ${u.unit === "شيكارة" ? "الشكاير" : u.unit}`, `${n(u.qty)} ${u.unit}`))}
        {line("المرتجعات", `${n(t.returns)} ج.م`, false, t.returns ? C.red : undefined)}
        {line("الخصومات", `${n(t.discounts)} ج.م`, false, t.discounts ? C.amber : undefined)}
        {t.settlements !== 0 && line(`تسويات (${t.settlements > 0 ? "عليه" : "له"})`, `${n(Math.abs(t.settlements))} ج.م`, false, C.amber)}
      </div>
      <div style={card}>
        {line("إجمالي المدفوع", `${n(t.paid)} ج.م`, false, C.green)}
        {t.methods.map((m) => line(m.label, n(m.amount), true))}
        <div style={{ marginTop: 8, borderRadius: 8, background: C.navy, color: "#fff", display: "flex", justifyContent: "space-between", padding: "6px 10px", fontWeight: 900, fontSize: 14 }}>
          <span>رصيد آخر المدة ({side(s.closing)})</span>
          <span style={{ color: "#ffd9a8", whiteSpace: "nowrap" }}>{n(Math.abs(s.closing))} ج.م</span>
        </div>
      </div>
    </div>
  );
  return out;
}

// التوزيع على الصفحات: رأس الجدول على كل صفحة فيها سطور، والفاتورة مع أول أصنافها - paging: the table header on every page with rows; an invoice stays with its first items
function paginate(pieces: Piece[], heights: number[], headH: number): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  pieces.forEach((p, i) => {
    const page = pages[pages.length - 1];
    const lastRow = page.length > 0 && pieces[page[page.length - 1]].row;
    const need = heights[i] + (p.row && !lastRow ? headH : 0);
    let ahead = 0;
    if (p.keep && pieces[i + 1]) ahead = heights[i + 1];
    if (page.length && used + need + ahead > ROOM) {
      pages.push([i]);
      used = CONT + heights[i] + (p.row ? headH : 0);
    } else {
      page.push(i);
      used += need;
    }
  });
  return pages;
}
const CONT = 30; // سطر «تابع كشف حساب …» في الصفحات اللي بعد الأولى - the "continued" line on later pages

function Paper({ s, pieces, indexes, page, pages, pageRef }: { s: Statement; pieces: Piece[]; indexes: number[]; page: number; pages: number; pageRef: (el: HTMLDivElement | null) => void }) {
  const groups: { row: boolean; items: Piece[] }[] = [];
  for (const i of indexes) {
    const p = pieces[i];
    const last = groups[groups.length - 1];
    if (last && last.row && p.row) last.items.push(p);
    else groups.push({ row: p.row, items: [p] });
  }
  return (
    <div ref={pageRef} data-page dir="rtl" lang="ar" style={{ position: "relative", width: W, height: H, boxSizing: "border-box", padding: `${PAD_TOP}px ${PAD_X}px 0`, background: "#fff", color: C.text, fontFamily: FONT, fontSize: 16, fontWeight: 400, lineHeight: 1.5, overflow: "hidden" }}>
      {page > 1 && (
        <div style={{ height: CONT - 6, marginBottom: 6, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, fontWeight: 800, color: C.muted, borderBottom: `2px solid ${C.orange}`, boxSizing: "border-box" }}>
          <span>تابع كشف حساب: {toEnglishDigits(s.customer.name)}</span>
          <span>
            من {dmy(s.from)} لحد {dmy(s.to)}
          </span>
        </div>
      )}
      {groups.map((g) => (g.row ? <Table key={g.items[0].key} head>{g.items.map((p) => <Row key={p.key} p={p} />)}</Table> : g.items.map((p) => <div key={p.key}>{p.node}</div>)))}
      <div style={{ position: "absolute", insetInline: PAD_X, bottom: 10, height: FOOT - 12, display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${C.line}`, fontSize: 10.5, fontWeight: 700, color: C.muted }}>
        <span>مصنع الصفوة للفحم</span>
        <span>
          صفحة {page} من {pages}
        </span>
      </div>
    </div>
  );
}
const Row = ({ p }: { p: Piece }) => <>{p.node}</>;

// ===== الملفات - the files =====
const decode = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => no(new Error("image"));
    img.src = src;
  });
// الورقة كلها ستايل inline، فبتترسم على طول من غير نسخ ستايل كل خانة (أسرع بكتير من html-to-image في الكشف الطويل)
// The paper is all inline styles, so it is drawn directly without copying every cell's computed style (far faster on long statements)
const RESET = "*{box-sizing:border-box;margin:0;border:0 solid}table{border-collapse:collapse;text-indent:0}b{font-weight:bolder}img{display:block;max-width:100%}";
async function shoot(nodes: HTMLElement[], onPage: (i: number) => void): Promise<string[]> {
  const { getFontEmbedCSS } = await import("html-to-image");
  await document.fonts.ready;
  const css = RESET + (await getFontEmbedCSS(nodes[0]));
  // كشف طويل: دقة أقل شوية عشان الملف والموبايل - a long statement: slightly lower density for the file size and phones
  const ratio = nodes.length > 15 ? 1.6 : 2;
  const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iPhone|iPad/.test(navigator.userAgent);
  const out: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    onPage(i + 1);
    const wrap = document.createElement("div");
    const style = document.createElement("style");
    style.textContent = css;
    wrap.append(style, nodes[i].cloneNode(true));
    const html = new XMLSerializer().serializeToString(wrap);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * ratio}" height="${H * ratio}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}">${html}</foreignObject></svg>`;
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    let img = await decode(url);
    if (safari) {
      // سفاري بيرسم أول مرة قبل ما الخط واللوجو يجهزوا - Safari paints before the embedded font and logo are ready
      await new Promise((ok) => setTimeout(ok, i ? 80 : 500));
      img = await decode(url);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    out.push(canvas.toDataURL("image/jpeg", 0.92));
    canvas.width = canvas.height = 0; // ذاكرة الموبايل - frees phone memory
    await new Promise((ok) => setTimeout(ok, 0)); // العداد يتحدث - lets the counter repaint
  }
  return out;
}
async function pdfOf(shots: string[], title: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  shots.forEach((x, i) => {
    if (i) pdf.addPage("a4", "portrait");
    pdf.addImage(x, "JPEG", 0, 0, 210, 297);
  });
  pdf.setProperties({ title });
  return pdf.output("blob");
}
// صورة واحدة بالطول؛ أكتر من 8 صفحات = كذا صورة (حد الموبايل) - one tall image; over 8 pages = several (phone canvas limit)
async function imagesOf(shots: string[]): Promise<Blob[]> {
  const out: Blob[] = [];
  for (let at = 0; at < shots.length; at += 8) {
    const imgs = await Promise.all(shots.slice(at, at + 8).map(decode));
    const scale = Math.min(1, Math.sqrt(16_000_000 / imgs.reduce((s, i) => s + i.width * i.height, 0)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(imgs[0].width * scale);
    const h = Math.floor(imgs[0].height * scale);
    canvas.height = h * imgs.length;
    const ctx = canvas.getContext("2d")!;
    imgs.forEach((img, i) => ctx.drawImage(img, 0, h * i, canvas.width, h));
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
    if (!blob) throw new Error("png");
    out.push(blob);
  }
  return out;
}

type Kind = "pdf" | "xlsx" | "both" | "png" | "print" | "share-pdf" | "share-png" | "share-xlsx";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export default function CustomerStatement({ who, name, onClose }: { who: { id: string } | { invoice: string } | { debtor: string }; name: string; onClose: () => void }) {
  const today = cairoToday();
  const [period, setPeriod] = useState<PeriodId>("month");
  const [month, setMonth] = useState(prevMonth(today.slice(0, 7)));
  const [range, setRange] = useState({ from: `${today.slice(0, 7)}-01`, to: today });
  const [details, setDetails] = useState(false);
  const [s, setS] = useState<Statement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [logo, setLogo] = useState<string | null>(null);
  const [layout, setLayout] = useState<{ pieces: Piece[]; pages: number[][] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [ready, setReady] = useState<File[] | null>(null); // 📤 ملف جاهز مستني لمسة - a file ready, waiting for a tap
  const [shareOpen, setShareOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [fit, setFit] = useState(0);
  const [mounted, setMounted] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const papers = useRef<(HTMLDivElement | null)[]>([]);
  const shots = useRef<{ of: unknown; list: Promise<string[]> } | null>(null);
  useEffect(() => setMounted(true), []);

  const { from, to } = rangeOf(period, month, range.from, range.to);
  const api = "debtor" in who ? "/api/debtors/statement" : "/api/customers/statement";
  const query = `${"debtor" in who ? `party=${encodeURIComponent(who.debtor)}` : "id" in who ? `id=${encodeURIComponent(who.id)}` : `invoice=${encodeURIComponent(who.invoice)}`}&from=${from}&to=${to}`;
  useEffect(() => {
    const ctl = new AbortController();
    setS(null);
    setLayout(null);
    setError(null);
    setNote(null);
    setReady(null);
    fetch(`${api}?${query}`, { cache: "no-store", signal: ctl.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "الكشف مش متاح دلوقتي — جرب تاني");
        if (!ctl.signal.aborted) setS(body as Statement);
      })
      .catch((e) => !ctl.signal.aborted && setError(e instanceof TypeError ? "غير متصل — جرب تاني بعد شوية" : e.message));
    return () => ctl.abort();
  }, [api, query, nonce]);

  // اللوجو كـ data URL عشان الآيفون يصوره من أول مرة - the logo as a data URL so iPhones capture it the first time
  useEffect(() => {
    fetch("/logo.png")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo"))))
      .then(
        (b) =>
          new Promise<string>((ok, no) => {
            const f = new FileReader();
            f.onload = () => ok(String(f.result));
            f.onerror = no;
            f.readAsDataURL(b);
          })
      )
      .then(setLogo)
      .catch(() => setLogo("/logo.png"));
  }, []);

  const pieces = useMemo(() => (s && logo ? piecesOf(s, logo, details) : null), [s, logo, details]);
  useLayoutEffect(() => {
    if (!pieces) return;
    let live = true;
    setLayout(null);
    setReady(null);
    // القياس بعد ما خط Cairo يحمل، وإلا السطور بتتقاس غلط - measured after Cairo loads, else the rows measure wrong
    Promise.all([400, 700, 800, 900].map((w) => document.fonts.load(`${w} 12px 'Cairo Variable'`)))
      .catch(() => undefined)
      .then(() => document.fonts.ready)
      .then(() => new Promise((ok) => requestAnimationFrame(ok)))
      .then(() => {
        const root = measure.current;
        if (!live || !root) return;
        const blocks = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-block]")).map((el) => [el.dataset.block, el.getBoundingClientRect().height]));
        const trs = Array.from(root.querySelectorAll<HTMLElement>("tbody > tr")).map((el) => el.getBoundingClientRect().height);
        let r = 0;
        const heights = pieces.map((p) => (p.row ? trs[r++] : blocks.get(p.key) ?? 0));
        const headH = root.querySelector<HTMLElement>("[data-head]")?.getBoundingClientRect().height ?? 30;
        papers.current = [];
        setLayout({ pieces, pages: paginate(pieces, heights, headH) });
      });
    return () => {
      live = false;
    };
  }, [pieces]);

  useLayoutEffect(() => {
    const size = () => {
      if (!box.current) return;
      const pad = getComputedStyle(box.current);
      setFit(Math.min(1.3, (box.current.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)) / W));
    };
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [mounted]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // التقويم المفتوح بيقفل نفسه الأول - an open calendar closes itself first
      if (e.key !== "Escape" || busy || document.querySelector(".m-keep[role=dialog]:not([data-statement])")) return;
      if (shareOpen) setShareOpen(false);
      else onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, busy, shareOpen]);

  const pictures = useCallback(() => {
    if (!layout) throw new Error("not ready");
    if (shots.current?.of !== layout) {
      const nodes = papers.current.slice(0, layout.pages.length).filter((x): x is HTMLDivElement => !!x);
      const list = shoot(nodes, (i) => setBusy(nodes.length > 1 ? `بيجهز صفحة ${i} من ${nodes.length}…` : "بيجهز الملف…"));
      shots.current = { of: layout, list };
      list.catch(() => (shots.current = null));
    }
    return shots.current!.list;
  }, [layout]);

  const run = async (kind: Kind) => {
    if (busy || !s || !layout) return;
    setShareOpen(false);
    setNote(null);
    setReady(null);
    setBusy("بيجهز الملف…");
    const base = statementFileName(s);
    const excel = async () => {
      setBusy("بيجهز ملف Excel…");
      // نفس الفترة اللي على الشاشة بالظبط - exactly the period on screen
      const id = encodeURIComponent(s.customer.id);
      const res = await fetch(`${api}?${s.debtor ? "party" : "id"}=${id}&from=${s.from}&to=${s.to}&format=xlsx${details ? "&items=1" : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "ملف Excel ما اتعملش");
      return new Blob([await res.arrayBuffer()], { type: XLSX });
    };
    try {
      if (kind === "print") await printImages(await pictures(), base);
      else if (kind === "png") (await imagesOf(await pictures())).forEach((b, i, all) => saveBlob(b, `${base}${all.length > 1 ? `-${i + 1}` : ""}.png`));
      else if (kind === "pdf" || kind === "both") {
        saveBlob(await pdfOf(await pictures(), base), `${base}.pdf`);
        if (kind === "both") saveBlob(await excel(), `${base}.xlsx`);
      } else if (kind === "xlsx") saveBlob(await excel(), `${base}.xlsx`);
      else {
        const files =
          kind === "share-xlsx"
            ? [new File([await excel()], `${base}.xlsx`, { type: XLSX })]
            : kind === "share-pdf"
              ? [new File([await pdfOf(await pictures(), base)], `${base}.pdf`, { type: "application/pdf" })]
              : (await imagesOf(await pictures())).map((b, i, all) => new File([b], `${base}${all.length > 1 ? `-${i + 1}` : ""}.png`, { type: "image/png" }));
        if (navigator.canShare?.({ files })) await share(files);
        else {
          files.forEach((f) => saveBlob(f, f.name));
          setNote("الجهاز ده مش بيشارك الملف على طول — اتنزل، ابعته من واتساب 📎");
        }
      }
    } catch (e) {
      console.error("[statement] export failed:", e);
      setNote(`⚠️ ${e instanceof Error && /[\u0600-\u06ff]/.test(e.message) ? e.message : "الملف ما اتعملش — جرب تاني"}`);
    } finally {
      setBusy(null);
    }
  };
  // المتصفح بيطلب لمسة جديدة لو التجهيز طوّل: الملف بيستنى زرار - browsers want a fresh tap after a long preparation: the file waits for one
  const share = async (files: File[]) => {
    try {
      await navigator.share({ files });
      setReady(null);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      if (e instanceof DOMException && e.name === "NotAllowedError") return setReady(files);
      files.forEach((f) => saveBlob(f, f.name));
      setNote("المشاركة مش شغالة على الجهاز ده — الملف اتنزل، ابعته من واتساب 📎");
    }
  };

  if (!mounted) return null;
  const months = lastMonths(24, today);
  const scale = zoom ? Math.max(1, fit) : fit;
  const chip = (on: boolean) =>
    `h-9 max-[1023px]:h-11 rounded-full border px-3 text-[15px] font-extrabold whitespace-nowrap ${on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`;
  const btn = "h-10 max-[1023px]:h-11 rounded-xl px-3 text-[15px] font-extrabold whitespace-nowrap disabled:opacity-40 max-[639px]:px-2 max-[639px]:text-[14px]";
  const plain = `${btn} border border-cardBorder bg-background text-gray-100 hover:bg-cardBorder`;
  const blocked = !layout || !!busy;
  return createPortal(
    <div data-statement className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]/[0.97]" dir="rtl" role="dialog" aria-modal="true" aria-label={`كشف حساب ${name}`} onClick={(e) => e.stopPropagation()}>
      <div className="shrink-0 border-b border-cardBorder bg-card px-3 py-2 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white">
            📄 كشف حساب — <span className="text-brandOrange">{toEnglishDigits(name)}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white">
            <X size={24} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {CHIPS.map(([id, label]) => (
            <button key={id} type="button" disabled={!!busy} aria-pressed={period === id} onClick={() => setPeriod(id)} className={chip(period === id)}>
              {label}
            </button>
          ))}
          {period === "pick" && (
            <select value={month} disabled={!!busy} onChange={(e) => setMonth(e.target.value)} aria-label="الشهر" className="h-9 max-[1023px]:h-11 rounded-xl border border-brandOrange/70 bg-background px-2 text-[16px] font-bold text-white">
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          )}
          {period === "range" && (
            <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold text-gray-300">
              من <DateButton value={range.from} max={range.to} onChange={(d) => d && setRange((r) => ({ ...r, from: d }))} title="من تاريخ" />
              لحد <DateButton value={range.to} min={range.from} max={today} onChange={(d) => d && setRange((r) => ({ ...r, to: d }))} title="لحد تاريخ" />
            </span>
          )}
          {!("debtor" in who) && <button type="button" role="switch" aria-checked={details} disabled={!!busy} onClick={() => setDetails((v) => !v)} className={`${chip(details)} sm:ms-auto`}>
            {details ? "☑" : "☐"} تفاصيل الأصناف
          </button>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={blocked} onClick={() => run("pdf")} className={`${btn} bg-brandOrange text-white`}>
            ⬇️ PDF
          </button>
          <button type="button" disabled={blocked} onClick={() => run("xlsx")} className={`${btn} bg-green-700 text-white hover:bg-green-600`}>
            📊 Excel
          </button>
          <button type="button" disabled={blocked} onClick={() => run("both")} className={plain}>
            ⬇️ الاتنين
          </button>
          <button type="button" disabled={blocked} onClick={() => run("print")} className={plain}>
            🖨️ طباعة
          </button>
          <button type="button" disabled={blocked} onClick={() => run("png")} className={plain}>
            🖼️ صورة
          </button>
          <button type="button" disabled={blocked} aria-expanded={shareOpen} onClick={() => setShareOpen((v) => !v)} className={`${btn} border border-sky-400/60 bg-sky-400/10 text-sky-200`}>
            📤 مشاركة
          </button>
          {shareOpen &&
            (
              [
                ["share-pdf", "PDF"],
                ["share-png", "صورة"],
                ["share-xlsx", "Excel"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" disabled={blocked} onClick={() => run(k)} className={`${btn} border border-sky-400/60 bg-sky-400/20 text-white`}>
                📤 {label}
              </button>
            ))}
          <button type="button" onClick={() => setZoom((z) => !z)} className={`${plain} lg:hidden`}>
            {zoom ? "🔍 صفحة كاملة" : "🔍 تكبير"}
          </button>
          {layout && !busy && <span className="text-[14px] font-bold text-gray-400">{layout.pages.length === 1 ? "صفحة واحدة" : `${layout.pages.length} صفحات`}</span>}
          {busy && (
            <span role="status" className="text-[15px] font-extrabold text-brandYellow">
              ⏳ {busy}
            </span>
          )}
        </div>
        {ready && (
          <button type="button" onClick={() => void share(ready)} className="h-12 rounded-xl bg-green-600 text-[17px] font-extrabold text-white">
            ✅ الملف جاهز — 📤 ابعته دلوقتي
          </button>
        )}
        {note && (
          <button type="button" onClick={() => setNote(null)} className="rounded-xl bg-statusAmber/15 px-3 py-2 text-start text-[15px] font-bold text-statusAmber">
            {note}
          </button>
        )}
        {s && !s.check.ok && (
          <p role="alert" className="rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-2 text-[15px] font-extrabold text-statusRed">
            ⚠️ الكشف مش مطابق مع ERPNext — {s.check.problem}
          </p>
        )}
        {/* للشاشة بس، مش بيتطبع - on screen only, never printed */}
        {s?.otherAccounts.map((a) => (
          <p key={a.account} className="text-[14px] font-bold text-statusAmber">
            ℹ️ له كمان رصيد {n(a.balance)} ج.م على حساب «{a.account}» في ERPNext — مش داخل الكشف
          </p>
        ))}
      </div>
      <div ref={box} className="flex-1 min-h-0 overflow-auto p-1 sm:p-4">
        {error ? (
          <div className="mt-16 text-center text-xl text-gray-300">
            <p>⚠️ {error}</p>
            <button type="button" onClick={() => setNonce((x) => x + 1)} className={`${plain} mt-4`}>
              🔄 جرب تاني
            </button>
          </div>
        ) : !layout || !s ? (
          <p className="mt-16 text-center text-xl text-gray-400">بيجيب الحساب من ERPNext…</p>
        ) : (
          <div dir="ltr" style={{ width: W * scale, margin: "0 auto" }}>
            {layout.pages.map((indexes, i) => (
              <div key={i} style={{ width: W * scale, height: H * scale, marginBottom: 14, overflow: "hidden", boxShadow: "0 4px 30px rgba(0,0,0,.5)" }}>
                <div style={{ width: W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
                  <Paper
                    s={s}
                    pieces={layout.pieces}
                    indexes={indexes}
                    page={i + 1}
                    pages={layout.pages.length}
                    pageRef={(el) => {
                      papers.current[i] = el;
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {/* القياس: نفس الأجزاء بنفس العرض، برّه الشاشة - measuring: the same pieces at the same width, off screen */}
      {pieces && !layout && (
        <div aria-hidden style={{ position: "fixed", top: 0, left: 0, width: 0, height: 0, overflow: "hidden", visibility: "hidden" }}>
          <div ref={measure} dir="rtl" lang="ar" style={{ width: W - PAD_X * 2, fontFamily: FONT, fontSize: 16, fontWeight: 400, lineHeight: 1.5 }}>
            {pieces.filter((p) => !p.row).map((p) => (
              <div key={p.key} data-block={p.key} style={{ display: "flow-root" }}>
                {p.node}
              </div>
            ))}
            <Table head>{pieces.filter((p) => p.row).map((p) => <Row key={p.key} p={p} />)}</Table>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
