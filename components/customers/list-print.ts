"use client";

// طباعة قايمة عملاء صفحة الخط (اللي ظاهر بالبحث) → PDF للطباعة أو Excel. كله في المتصفح من الداتا اللي متحملة، من غير
// أي طلب لـ ERPNext. القايمة متجمعة بالمنطقة (الأكبر الأول، وجوه كل منطقة الأطول توقف الأول) وكل منطقة ليها لون ثابت.
// الـ PDF: صفحات A4 طولي مضغوطة (~50 صف في الصفحة)، الهيدر بيتكرر، خانتين فاضيين للمندوب يكتب فيهم بإيده، وأرقام
// الصفحات. الخط Cairo متضمن (كل صفحة صورة)
// Print a route page's customer list (what is shown, with the search) → a printable PDF or an Excel file, built in the
// browser from the loaded data with no ERPNext call. Grouped by area (biggest first; inside, the longest stopped first),
// each area with its own fixed colour. The PDF: compact A4 portrait pages (~50 rows a page), the header repeated, two
// blank columns for the rep to fill in by hand, and page numbers. Cairo is embedded (each page is an image)
import type { CustomerRow } from "@/lib/customer-types";
import { normalizeArabic } from "@/lib/arabic";
import { formatNumber } from "@/lib/format";
import { saveBlob } from "@/components/hr-report-pdf";
import { fmtDate } from "./common";

export type ListPrintMeta = {
  title: string; // اسم القايمة - the list name, e.g. "عملاء متوقفين 60+ يوم / مشتراش"
  short: string; // لاسم الملف - for the file name, e.g. "متوقفين"
  route: string; // e.g. "خط 1"
  rep: string;
  extra?: string; // جملة / قطاعي / البحث - segment / search
};

const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const INK = "#111111";
const MUTED = "#555555";
const LINE = "#b5b5b5";
const HEAD = "#d6d6d6";
const NO_AREA = "بدون منطقة";

// ===== ألوان المناطق: فاتح للصفوف + غامق لشريط الهيدر، بدرجات رمادي مختلفة لما تتطبع أبيض وأسود =====
// Area colours: a light tint for the rows + a dark strip for the header, at different grey levels in black & white
const PALETTE: { tint: string; strip: string }[] = [
  { tint: "#dbeafe", strip: "#1d4ed8" }, // أزرق - blue
  { tint: "#fef3c7", strip: "#b45309" }, // كهرماني - amber
  { tint: "#dcfce7", strip: "#15803d" }, // أخضر - green
  { tint: "#fce7f3", strip: "#be185d" }, // وردي - pink
  { tint: "#ede9fe", strip: "#6d28d9" }, // بنفسجي - violet
  { tint: "#ffedd5", strip: "#c2410c" }, // برتقالي - orange
  { tint: "#cffafe", strip: "#0e7490" }, // سماوي - cyan
  { tint: "#f1f5f9", strip: "#334155" }, // رمادي - slate
  { tint: "#fee2e2", strip: "#b91c1c" }, // أحمر - red
  { tint: "#ecfccb", strip: "#4d7c0f" }, // ليموني - lime
];
const NO_AREA_COLOR = { tint: "#ffffff", strip: "#6b7280" };
// نفس المنطقة دايما نفس اللون (من اسمها بعد التوحيد) - the same area always gets the same colour (from its normalized name)
function colorOf(key: string) {
  if (!key) return NO_AREA_COLOR;
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export type AreaGroup = { key: string; name: string; rows: CustomerRow[]; tint: string; strip: string };
// اللي مشتراش أطول توقف - never bought = stopped the longest
const stoppedDays = (r: CustomerRow) => (r.lastDate ? r.daysSince ?? 0 : Number.POSITIVE_INFINITY);

// التجميع بالمنطقة: الاسم بعد التوحيد، والمعروض هو أكتر كتابة متكررة. الأكبر الأول، و«بدون منطقة» في الآخر
// Group by area: the normalized name; shown as its most common spelling. Biggest first, "بدون منطقة" last
export function groupByArea(rows: CustomerRow[]): AreaGroup[] {
  const map = new Map<string, { rows: CustomerRow[]; spell: Map<string, number> }>();
  for (const r of rows) {
    const raw = (r.area ?? "").replace(/\s+/g, " ").trim();
    const key = raw ? normalizeArabic(raw) : "";
    const g = map.get(key) ?? { rows: [] as CustomerRow[], spell: new Map<string, number>() };
    g.rows.push(r);
    if (raw) g.spell.set(raw, (g.spell.get(raw) ?? 0) + 1);
    map.set(key, g);
  }
  const groups = Array.from(map, ([key, g]) => {
    const name = key ? Array.from(g.spell).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))[0][0] : NO_AREA;
    const sorted = g.rows.slice().sort((a, b) => stoppedDays(b) - stoppedDays(a) || a.name.localeCompare(b.name, "ar"));
    return { key, name, rows: sorted, ...colorOf(key) };
  });
  return groups.sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.rows.length - a.rows.length || a.name.localeCompare(b.name, "ar"));
}

// تاريخ النهارده بتوقيت مصر - today's date in Cairo
export function todayCairo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
// "11/09/25 · 457ي" أو "مشتراش" - or "never bought"
function lastShort(r: CustomerRow) {
  if (!r.lastDate) return "مشتراش";
  const [y, m, d] = r.lastDate.split("-");
  return `${d}/${m}/${y.slice(2)} · ${r.daysSince ?? 0}ي`;
}
const debtText = (r: CustomerRow) => (r.debt > 0.5 ? formatNumber(Math.round(r.debt)) : "—");
const fileBase = (m: ListPrintMeta) => `${m.short}-${m.route.replace(/\s+/g, "")}-${todayCairo()}`.replace(/[\\/:*?"<>|]+/g, " ");
const countText = (n: number) => `${formatNumber(n)} عميل`;

// ===== DOM صغير - a tiny DOM helper =====
type Style = Partial<CSSStyleDeclaration>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Style = {}, children: (Node | string | null)[] = [], attrs: Record<string, string> = {}) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c !== null) node.append(c);
  return node;
}

// الأعمدة (العرض بالبكسل في صفحة 794، null = الباقي) - the columns (px on a 794px page, null = the rest)
const COLS: { label: string; width: number | null }[] = [
  { label: "#", width: 24 },
  { label: "العميل", width: null },
  { label: "المنطقة", width: 84 },
  { label: "الموبايل", width: 84 },
  { label: "آخر شرا", width: 86 },
  { label: "المديونية", width: 62 },
  { label: "نتيجة المكالمة", width: 92 },
  { label: "ملاحظات", width: 96 },
];
const ROW_H = 17; // ~50 صف في الصفحة - ~50 rows a page
const cellBase: Style = { border: `0.75px solid ${LINE}`, padding: "0 3px", verticalAlign: "middle", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" };

function pageShell(meta: ListPrintMeta, count: number, W: number, H: number) {
  const pn = el("span", { fontWeight: "700" });
  const thead = el("thead", {}, [
    el(
      "tr",
      {},
      COLS.map((c) => el("th", { ...cellBase, background: HEAD, color: INK, fontWeight: "800", fontSize: "11px", height: "18px", textAlign: "center", width: c.width ? `${c.width}px` : "auto" }, [c.label]))
    ),
  ]);
  const tbody = el("tbody");
  const table = el("table", { width: "100%", borderCollapse: "collapse", tableLayout: "fixed", color: INK, fontSize: "11.5px", lineHeight: "1.2" }, [thead, tbody]);
  const body = el("div", { flex: "1", minHeight: "0", overflow: "hidden" }, [table]);
  const info = (label: string, value: string, ltr = false) =>
    el("span", { whiteSpace: "nowrap" }, [el("span", { color: MUTED }, [`${label}: `]), el("b", {}, [value], ltr ? { dir: "ltr" } : {})]);
  const page = el(
    "div",
    { width: `${W}px`, height: `${H}px`, boxSizing: "border-box", padding: "14px 22px 8px", background: "#ffffff", color: INK, fontFamily: FONT, display: "flex", flexDirection: "column", gap: "5px", overflow: "hidden" },
    [
      el("div", { display: "flex", alignItems: "center", gap: "10px" }, [
        el("img", { width: "36px", height: "36px", objectFit: "contain", filter: "grayscale(1)" }, [], { src: "/logo.png", alt: "" }),
        el("div", { flex: "1", minWidth: "0", lineHeight: "1.3" }, [
          el("p", { margin: "0", fontSize: "16px", fontWeight: "900" }, [meta.title]),
          el("p", { margin: "0", fontSize: "11.5px", fontWeight: "700", display: "flex", gap: "14px", flexWrap: "wrap" }, [
            info("الخط", meta.route),
            info("المندوب", meta.rep),
            meta.extra ? el("span", { color: MUTED }, [meta.extra]) : null,
          ]),
        ]),
        el("div", { fontSize: "11.5px", fontWeight: "700", display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: "0", lineHeight: "1.35" }, [
          info("التاريخ", fmtDate(todayCairo()), true),
          info("عدد العملاء", formatNumber(count)),
        ]),
      ]),
      el("div", { height: "1.5px", background: INK }),
      body,
      el("div", { display: "flex", justifyContent: "space-between", borderTop: `1px solid ${LINE}`, paddingTop: "2px", fontSize: "9.5px", color: MUTED }, [
        el("span", {}, [`لوحة متابعة الصفوة — ${meta.title} — ${meta.route}`]),
        pn,
      ]),
    ]
  );
  page.setAttribute("dir", "rtl");
  return { page, body, tbody, pn };
}

// صف هيدر المنطقة: لونها الفاتح + شريط غامق على الشمال - an area header row: its tint + a dark strip on the left
function groupRow(g: AreaGroup, continued: boolean) {
  return el("tr", { height: `${ROW_H + 2}px` }, [
    el(
      "td",
      { ...cellBase, background: g.tint, borderLeft: `7px solid ${g.strip}`, fontWeight: "900", fontSize: "12px", padding: "0 6px" },
      [`${g.name} — ${countText(g.rows.length)}${continued ? " (تابع)" : ""}`],
      { colspan: String(COLS.length) }
    ),
  ]);
}

function rowNode(r: CustomerRow, n: number, g: AreaGroup) {
  const td = (children: (Node | string)[], style: Style = {}) => el("td", { ...cellBase, ...style }, children);
  return el("tr", { background: g.tint, height: `${ROW_H}px` }, [
    td([String(n)], { textAlign: "center", color: MUTED, fontSize: "10px" }),
    td([r.name], { fontWeight: "700" }),
    td([r.area ?? "—"], { fontSize: "10.5px" }),
    // الموبايل من الشمال لليمين وتقيل - the mobile, left to right and bold
    td([el("span", { fontWeight: "800" }, [r.mobile ?? "—"], { dir: "ltr" })], { textAlign: "center", fontSize: "11.5px" }),
    td([r.lastDate ? el("span", {}, [el("span", {}, [lastShort(r).split(" · ")[0]], { dir: "ltr" }), " · ", el("span", {}, [`${r.daysSince ?? 0}ي`], { dir: "rtl" })]) : el("b", {}, ["مشتراش"])], { textAlign: "center", fontSize: "10.5px" }),
    td([el("span", { fontWeight: "700" }, [debtText(r)], { dir: "ltr" })], { textAlign: "center", fontSize: "11px" }),
    td([], { background: "#ffffff" }),
    td([], { background: "#ffffff" }),
  ]);
}

// المنطقة الصغيرة (≤ 6) متتقسمش على صفحتين، والكبيرة يبدأ معاها صفين على الأقل - a small area (≤ 6) stays on one page;
// a big one starts with at least two of its rows
const SMALL_GROUP = 6;

// القايمة → ملف PDF بيتنزل - the list → a downloaded PDF file
export async function downloadListPdf(rows: CustomerRow[], meta: ListPrintMeta) {
  const [{ toJpeg, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await Promise.all([document.fonts.load(`400 16px 'Cairo Variable'`), document.fonts.load(`900 16px 'Cairo Variable'`)]).catch(() => undefined);
  await document.fonts.ready;
  const W = 794;
  const H = 1123;
  const host = el("div", { position: "fixed", left: "-30000px", top: "0", pointerEvents: "none" });
  document.body.appendChild(host);
  try {
    const pages: ReturnType<typeof pageShell>[] = [];
    const newPage = () => {
      const shell = pageShell(meta, rows.length, W, H);
      host.append(shell.page);
      pages.push(shell);
      return shell;
    };
    let cur = newPage();
    const fits = () => cur.body.scrollHeight <= cur.body.clientHeight;
    // يحط صفوف مع بعض؛ لو مدخلوش والصفحة مش فاضية → صفحة جديدة - place rows together; when they overflow a non-empty page → a new page
    const placeTogether = (nodes: HTMLElement[]) => {
      const empty = cur.tbody.childElementCount === 0;
      cur.tbody.append(...nodes);
      if (fits() || empty) return false;
      nodes.forEach((n) => n.remove());
      cur = newPage();
      cur.tbody.append(...nodes);
      return true;
    };
    if (!rows.length) cur.tbody.append(el("tr", {}, [el("td", { ...cellBase, height: "40px", textAlign: "center", color: MUTED }, ["مفيش عملاء"], { colspan: String(COLS.length) })]));
    let n = 0;
    for (const g of groupByArea(rows)) {
      const lines = g.rows.map((r) => rowNode(r, ++n, g));
      const lead = g.rows.length <= SMALL_GROUP ? lines.length : 2;
      placeTogether([groupRow(g, false), ...lines.slice(0, lead)]);
      for (const tr of lines.slice(lead)) {
        cur.tbody.append(tr);
        if (fits()) continue;
        // الصف مدخلش → صفحة جديدة بنفس الهيدر و«المنطقة (تابع)» - the row overflows → a new page, the header, "area (تابع)"
        tr.remove();
        cur = newPage();
        cur.tbody.append(groupRow(g, true), tr);
      }
    }
    pages.forEach((p, i) => (p.pn.textContent = `صفحة ${i + 1} من ${pages.length}`));
    await Promise.all(Array.from(host.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
    const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
    const fontEmbedCSS = await getFontEmbedCSS(pages[0].page);
    const pixelRatio = pages.length > 12 ? 2 : 2.4; // خط صغير → دقة أعلى - small text → a higher resolution
    for (let i = 0; i < pages.length; i++) {
      const url = await toJpeg(pages[i].page, { pixelRatio, quality: 0.9, fontEmbedCSS, backgroundColor: "#ffffff", width: W, height: H });
      if (i > 0) pdf.addPage("a4", "portrait");
      pdf.addImage(url, "JPEG", 0, 0, 210, 297);
    }
    saveBlob(pdf.output("blob"), `${fileBase(meta)}.pdf`);
  } finally {
    host.remove();
  }
}

// القايمة → ملف Excel (شيت من اليمين للشمال، متجمع بالمنطقة) - the list → an Excel file (right-to-left, grouped by area)
export async function downloadListExcel(rows: CustomerRow[], meta: ListPrintMeta) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "لوحة متابعة الصفوة";
  const ws = wb.addWorksheet(meta.short.slice(0, 31) || "العملاء", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 5 }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:5", margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: "&Cصفحة &P من &N" },
  });
  const widths = [6, 30, 18, 15, 18, 12, 22, 26];
  ws.columns = widths.map((width) => ({ width }));
  const font = { name: "Arial", size: 11 };
  const thin = { style: "thin" as const, color: { argb: "FFB5B5B5" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  const argb = (hex: string) => `FF${hex.slice(1).toUpperCase()}`;
  const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: argb(hex) } });

  ws.mergeCells(1, 1, 1, 8);
  Object.assign(ws.getCell(1, 1), { value: meta.title, font: { ...font, size: 16, bold: true } });
  ws.mergeCells(2, 1, 2, 8);
  ws.getCell(2, 1).value = `الخط: ${meta.route}    المندوب: ${meta.rep}${meta.extra ? `    ${meta.extra}` : ""}`;
  ws.getCell(2, 1).font = { ...font, bold: true };
  ws.mergeCells(3, 1, 3, 8);
  ws.getCell(3, 1).value = `التاريخ: ${fmtDate(todayCairo())}    عدد العملاء: ${rows.length}`;
  ws.getCell(3, 1).font = font;

  const head = ws.getRow(5);
  COLS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label;
    cell.font = { ...font, bold: true };
    cell.fill = fill(HEAD);
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = border;
  });
  head.height = 22;

  let at = 6;
  let n = 0;
  for (const g of groupByArea(rows)) {
    // صف هيدر المنطقة - the area header row
    ws.mergeCells(at, 1, at, 8);
    const gc = ws.getCell(at, 1);
    gc.value = `${g.name} — ${countText(g.rows.length)}`;
    gc.font = { ...font, bold: true, size: 12 };
    gc.fill = fill(g.tint);
    gc.alignment = { vertical: "middle", horizontal: "right" };
    gc.border = { ...border, left: { style: "thick", color: { argb: argb(g.strip) } } };
    ws.getRow(at).height = 22;
    at++;
    for (const r of g.rows) {
      const row = ws.getRow(at++);
      row.values = [++n, r.name, r.area ?? "", r.mobile ?? "", lastShort(r), r.debt > 0.5 ? Math.round(r.debt) : null, "", ""];
      row.height = 20;
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (col > 8) return;
        cell.font = col === 4 ? { ...font, bold: true } : font;
        cell.border = border;
        cell.alignment = { vertical: "middle", horizontal: col === 2 || col === 3 ? "right" : "center" };
        if (col < 7) cell.fill = fill(g.tint);
      });
      // الموبايل نص (ميضيعش الصفر) - the mobile as text (keeps the leading zero)
      row.getCell(4).numFmt = "@";
      row.getCell(6).numFmt = "#,##0";
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase(meta)}.xlsx`);
}
