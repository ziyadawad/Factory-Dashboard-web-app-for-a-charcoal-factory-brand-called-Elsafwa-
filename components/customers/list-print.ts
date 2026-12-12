"use client";

// طباعة قايمة عملاء صفحة الخط (زي ما هي معروضة: البحث والترتيب) → PDF للطباعة أو Excel. كله في المتصفح من الداتا
// اللي متحملة، من غير أي طلب لـ ERPNext. الـ PDF: صفحات A4 بالعرض أبيض وأسود، الهيدر بيتكرر، خانتين فاضيين للمندوب
// يكتب فيهم بإيده، وأرقام الصفحات. الخط Cairo متضمن (كل صفحة صورة)
// Print a route page's customer list (as shown: search and sort) → a printable PDF or an Excel file, built in the browser
// from the loaded data with no ERPNext call. The PDF: black-and-white A4 landscape pages, the header repeated, two blank
// columns for the rep to fill in by hand, and page numbers. Cairo is embedded (each page is an image)
import type { CustomerRow } from "@/lib/customer-types";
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
const LINE = "#9a9a9a";
const ZEBRA = "#efefef";
const HEAD = "#d6d6d6";

// تاريخ النهارده بتوقيت مصر - today's date in Cairo
export function todayCairo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
const lastText = (r: CustomerRow) => (r.lastDate ? `${fmtDate(r.lastDate)} (${r.daysSince ?? 0} يوم)` : "مشتراش");
const debtText = (r: CustomerRow) => (r.debt > 0.5 ? formatNumber(Math.round(r.debt)) : "—");
const fileBase = (m: ListPrintMeta) => `${m.short}-${m.route.replace(/\s+/g, "")}-${todayCairo()}`.replace(/[\\/:*?"<>|]+/g, " ");

// ===== DOM صغير - a tiny DOM helper =====
type Style = Partial<CSSStyleDeclaration>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Style = {}, children: (Node | string | null)[] = [], attrs: Record<string, string> = {}) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c !== null) node.append(c);
  return node;
}

// الأعمدة (العرض بالبكسل، null = الباقي) - the columns (width in px, null = the rest)
const COLS: { label: string; width: number | null }[] = [
  { label: "#", width: 34 },
  { label: "العميل", width: null },
  { label: "المنطقة", width: 140 },
  { label: "الموبايل", width: 118 },
  { label: "آخر شرا", width: 132 },
  { label: "المديونية", width: 82 },
  { label: "نتيجة المكالمة", width: 170 },
  { label: "ملاحظات", width: 200 },
];
const cellBase: Style = { border: `1px solid ${LINE}`, padding: "0 6px", verticalAlign: "middle", overflow: "hidden" };

function pageShell(meta: ListPrintMeta, count: number, W: number, H: number) {
  const pn = el("span", { fontWeight: "700" });
  const thead = el("thead", {}, [
    el(
      "tr",
      {},
      COLS.map((c) =>
        el("th", { ...cellBase, background: HEAD, color: INK, fontWeight: "800", fontSize: "13px", height: "30px", textAlign: "center", width: c.width ? `${c.width}px` : "auto" }, [c.label])
      )
    ),
  ]);
  const tbody = el("tbody");
  const table = el("table", { width: "100%", borderCollapse: "collapse", tableLayout: "fixed", color: INK, fontSize: "13.5px" }, [thead, tbody]);
  const body = el("div", { flex: "1", minHeight: "0", overflow: "hidden" }, [table]);
  const info = (label: string, value: string, ltr = false) =>
    el("span", { whiteSpace: "nowrap" }, [el("span", { color: MUTED }, [`${label}: `]), el("b", {}, [value], ltr ? { dir: "ltr" } : {})]);
  const page = el(
    "div",
    { width: `${W}px`, height: `${H}px`, boxSizing: "border-box", padding: "18px 24px 10px", background: "#ffffff", color: INK, fontFamily: FONT, display: "flex", flexDirection: "column", gap: "8px", overflow: "hidden" },
    [
      el("div", { display: "flex", alignItems: "center", gap: "14px" }, [
        el("img", { width: "52px", height: "52px", objectFit: "contain", filter: "grayscale(1)" }, [], { src: "/logo.png", alt: "" }),
        el("div", { flex: "1", minWidth: "0" }, [
          el("p", { margin: "0", fontSize: "21px", fontWeight: "900", lineHeight: "1.35" }, [meta.title]),
          el("p", { margin: "0", fontSize: "14px", fontWeight: "700", display: "flex", gap: "18px", flexWrap: "wrap" }, [
            info("الخط", meta.route),
            info("المندوب", meta.rep),
            meta.extra ? el("span", { color: MUTED }, [meta.extra]) : null,
          ]),
        ]),
        el("div", { fontSize: "14px", fontWeight: "700", display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: "0" }, [
          info("التاريخ", fmtDate(todayCairo()), true),
          info("عدد العملاء", formatNumber(count)),
        ]),
      ]),
      el("div", { height: "2px", background: INK }),
      body,
      el("div", { display: "flex", justifyContent: "space-between", borderTop: `1px solid ${LINE}`, paddingTop: "3px", fontSize: "11px", color: MUTED }, [
        el("span", {}, [`لوحة متابعة الصفوة — ${meta.title} — ${meta.route}`]),
        pn,
      ]),
    ]
  );
  page.setAttribute("dir", "rtl");
  return { page, body, tbody, pn };
}

function rowNode(r: CustomerRow, i: number) {
  const td = (children: (Node | string)[], style: Style = {}) => el("td", { ...cellBase, ...style }, children);
  const nowrap: Style = { whiteSpace: "nowrap", textOverflow: "ellipsis" };
  return el("tr", { background: i % 2 ? ZEBRA : "#ffffff", height: "40px" }, [
    td([String(i + 1)], { textAlign: "center", color: MUTED, fontSize: "12px" }),
    td([r.name], { fontWeight: "700", lineHeight: "1.3" }),
    td([r.area ?? "—"], { ...nowrap, fontSize: "12.5px" }),
    // الموبايل من الشمال لليمين وواضح - the mobile, left to right and clear
    td([el("span", { fontWeight: "700", letterSpacing: "0.3px" }, [r.mobile ?? "—"], { dir: "ltr" })], { textAlign: "center", fontSize: "14px", ...nowrap }),
    td(r.lastDate ? [el("span", {}, [fmtDate(r.lastDate)], { dir: "ltr" }), el("span", { color: MUTED, fontSize: "11.5px" }, [` (${r.daysSince ?? 0} يوم)`])] : [el("b", {}, ["مشتراش"])], {
      textAlign: "center",
      ...nowrap,
    }),
    td([el("span", { fontWeight: "700" }, [debtText(r)], { dir: "ltr" })], { textAlign: "center" }),
    td([]),
    td([]),
  ]);
}

// القايمة → ملف PDF بيتنزل - the list → a downloaded PDF file
export async function downloadListPdf(rows: CustomerRow[], meta: ListPrintMeta) {
  const [{ toJpeg, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await Promise.all([document.fonts.load(`400 16px 'Cairo Variable'`), document.fonts.load(`900 16px 'Cairo Variable'`)]).catch(() => undefined);
  await document.fonts.ready;
  const W = 1123;
  const H = 794;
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
    if (!rows.length) cur.tbody.append(el("tr", {}, [el("td", { ...cellBase, height: "60px", textAlign: "center", color: MUTED }, ["مفيش عملاء"], { colspan: String(COLS.length) })]));
    rows.forEach((r, i) => {
      const tr = rowNode(r, i);
      cur.tbody.append(tr);
      // الصف مدخلش → صفحة جديدة بنفس الهيدر - the row overflows → a new page with the same header
      if (cur.body.scrollHeight > cur.body.clientHeight && cur.tbody.childElementCount > 1) {
        tr.remove();
        cur = newPage();
        cur.tbody.append(tr);
      }
    });
    pages.forEach((p, i) => (p.pn.textContent = `صفحة ${i + 1} من ${pages.length}`));
    await Promise.all(Array.from(host.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
    const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
    const fontEmbedCSS = await getFontEmbedCSS(pages[0].page);
    const pixelRatio = pages.length > 12 ? 1.6 : 2;
    for (let i = 0; i < pages.length; i++) {
      const url = await toJpeg(pages[i].page, { pixelRatio, quality: 0.9, fontEmbedCSS, backgroundColor: "#ffffff", width: W, height: H });
      if (i > 0) pdf.addPage("a4", "landscape");
      pdf.addImage(url, "JPEG", 0, 0, 297, 210);
    }
    saveBlob(pdf.output("blob"), `${fileBase(meta)}.pdf`);
  } finally {
    host.remove();
  }
}

// القايمة → ملف Excel (شيت من اليمين للشمال) - the list → an Excel file (a right-to-left sheet)
export async function downloadListExcel(rows: CustomerRow[], meta: ListPrintMeta) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "لوحة متابعة الصفوة";
  const ws = wb.addWorksheet(meta.short.slice(0, 31) || "العملاء", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 5 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:5", margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: "&Cصفحة &P من &N" },
  });
  const widths = [6, 32, 20, 16, 20, 13, 26, 30];
  ws.columns = widths.map((width) => ({ width }));
  const font = { name: "Arial", size: 11 };
  const thin = { style: "thin" as const, color: { argb: "FF9A9A9A" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };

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
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD6D6D6" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = border;
  });
  head.height = 24;

  rows.forEach((r, i) => {
    const row = ws.getRow(6 + i);
    row.values = [i + 1, r.name, r.area ?? "", r.mobile ?? "", lastText(r), r.debt > 0.5 ? Math.round(r.debt) : null, "", ""];
    row.height = 28;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > 8) return;
      cell.font = font;
      cell.border = border;
      cell.alignment = { vertical: "middle", horizontal: col === 2 || col === 3 ? "right" : "center", wrapText: col === 2 };
      if (i % 2) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEFEF" } };
    });
    // الموبايل نص (ميضيعش الصفر) - the mobile as text (keeps the leading zero)
    row.getCell(4).numFmt = "@";
    row.getCell(6).numFmt = "#,##0";
  });

  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase(meta)}.xlsx`);
}
