// 📊 كشف المرتبات إكسيل: نفس ورقة الطباعة (الأقسام والأعمدة والأرقام). الإجماليات معادلات، والقسط والمكافأة في عمود لوحدهم لو موجودين
// The payroll in Excel: the printed sheet's sections, columns and numbers. The totals are formulas; installments and bonuses get their own
// columns when there are any
import { dmyDash } from "@/lib/ready-reports-types";
import { paySums, type Payroll, type PayRow } from "@/lib/payroll-types";

type Key = "base" | "present" | "absent" | "absence" | "friday" | "cuts" | "quarters" | "installments" | "advances" | "bonuses" | "net" | "overtime" | "total";
const COLS: { key: Key; head: string; width: number; ink?: string }[] = [
  { key: "base", head: "المرتب الأساسي", width: 14 },
  { key: "present", head: "أيام الحضور", width: 9 },
  { key: "absent", head: "الغياب", width: 9, ink: "FFA11212" },
  { key: "absence", head: "خصم الغياب", width: 12, ink: "FFA11212" },
  { key: "friday", head: "بدل الجمعة", width: 12, ink: "FF0B5E2B" },
  { key: "cuts", head: "خصومات", width: 12, ink: "FFA11212" },
  { key: "quarters", head: "ربع يوم (عدد)", width: 9, ink: "FF4A1D96" },
  { key: "installments", head: "أقساط", width: 12, ink: "FFA11212" },
  { key: "advances", head: "سلف", width: 12, ink: "FFA11212" },
  { key: "bonuses", head: "مكافآت", width: 12, ink: "FF0B5E2B" },
  { key: "net", head: "صافي المرتب", width: 15 },
  { key: "overtime", head: "إضافي الأسبوع ده", width: 14 },
  { key: "total", head: "الإجمالي", width: 15 },
];
export async function payrollExcel(p: Payroll, monthLabel: string, logo: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EL SAFWA";
  const week = p.week && `${dmyDash(p.week.start).slice(0, 5)} : ${dmyDash(p.week.end).slice(0, 5)}`;
  const all = paySums(p.sections.flatMap((s) => s.rows));
  const cols = COLS.filter((c) => (c.key !== "installments" && c.key !== "bonuses" && c.key !== "quarters") || all[c.key] > 0);
  const n = cols.length + 3;
  const ws = wb.addWorksheet(`مرتبات ${monthLabel}`, {
    views: [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: 5, xSplit: 0 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow: "5:5", margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: "&Cصفحة &P من &N" },
  });
  [5, 30, 18, ...cols.map((c) => c.width)].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const line = { style: "thin" as const, color: { argb: "FFB4AA9B" } };
  const paint = (r: number, height: number, bg: string | null, ink: string, size: number, bold = true) => {
    ws.getRow(r).height = height;
    for (let c = 1; c <= n; c++) {
      const x = ws.getCell(r, c);
      x.font = { name: "Arial", size, bold, color: { argb: ink } };
      x.alignment = { horizontal: "center", vertical: "middle", wrapText: true, readingOrder: "rtl" };
      x.border = { top: line, bottom: line, left: line, right: line };
      if (bg) x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    }
  };
  const title = (r: number, text: string, size: number, ink: string, height: number) => {
    ws.mergeCells(r, 1, r, n);
    ws.getRow(r).height = height;
    const x = ws.getCell(r, 1);
    x.value = text;
    x.font = { name: "Arial", size, bold: true, color: { argb: ink } };
    x.alignment = { horizontal: "center", vertical: "middle", readingOrder: "rtl" };
  };
  title(1, "مصنع الصفوة لإنتاج الفحم النباتي", 18, "FF1B2747", 30);
  title(2, "Alsafwa for producing charcoal — إدارة الموارد البشرية", 12, "FFA84604", 20);
  title(3, `كشف المرتبات — شهر ${monthLabel} — من ${dmyDash(`${p.month}-01`)} إلى ${dmyDash(p.until)}`, 15, "FF1B2747", 26);
  ws.getRow(4).height = 5;
  if (logo.startsWith("data:")) ws.addImage(wb.addImage({ base64: logo, extension: "png" }), { tl: { col: 0.2, row: 0.1 }, ext: { width: 58, height: 94 } });
  paint(5, 34, "FF1B2747", "FFFFFFFF", 11);
  ["م", "الاسم", "الوظيفة", ...cols.map((c) => (c.key === "overtime" && week ? `${c.head} (${week})` : c.head))].forEach((h, i) => (ws.getCell(5, i + 1).value = h));
  const FMT = "#,##0.##;[Red]-#,##0.##";
  const fmt = (v: number) => (Number.isInteger(v) ? "#,##0;[Red]-#,##0" : FMT);
  let r = 5;
  const subs: number[] = [];
  for (const s of p.sections) {
    paint(++r, 21, "FFFCE6CF", "FF1B2747", 13);
    ws.mergeCells(r, 1, r, n);
    ws.getCell(r, 1).value = s.label;
    const from = r + 1;
    s.rows.forEach((x: PayRow, i) => {
      paint(++r, 20, i % 2 ? "FFF8F4EE" : null, "FF111827", 11, false);
      ws.getCell(r, 1).value = i + 1;
      ws.getCell(r, 2).value = x.name;
      ws.getCell(r, 2).font = { name: "Arial", size: 11, bold: true };
      ws.getCell(r, 3).value = x.title;
      cols.forEach((c, k) => {
        const cell = ws.getCell(r, k + 4);
        // اليومية سعر يوم مش مرتب: نص عشان متدخلش في الإجمالي - a day rate is no salary: text, so it stays out of the total
        cell.value = x.kind === "none" && !["overtime", "total"].includes(c.key) ? "—" : c.key === "base" && x.kind === "daily" ? `${x.base} في اليوم` : x[c.key];
        cell.numFmt = fmt(x[c.key]);
        if (c.ink && x[c.key]) cell.font = { name: "Arial", size: 11, color: { argb: c.ink } };
        if (c.key === "net" || c.key === "total") cell.font = { name: "Arial", size: 11, bold: true };
      });
    });
    const sums = paySums(s.rows);
    paint(++r, 21, "FFF6D3AC", "FF1B2747", 11.5);
    ws.mergeCells(r, 1, r, 3);
    ws.getCell(r, 1).value = `إجمالي ${s.label}`;
    cols.forEach((c, k) => {
      const L = ws.getColumn(k + 4).letter;
      ws.getCell(r, k + 4).value = { formula: `SUM(${L}${from}:${L}${r - 1})`, result: sums[c.key] };
      ws.getCell(r, k + 4).numFmt = fmt(sums[c.key]);
    });
    subs.push(r);
  }
  paint(++r, 26, "FF1B2747", "FFFFFFFF", 13);
  ws.mergeCells(r, 1, r, 3);
  ws.getCell(r, 1).value = "الإجمالي العام";
  cols.forEach((c, k) => {
    const L = ws.getColumn(k + 4).letter;
    ws.getCell(r, k + 4).value = { formula: subs.map((x) => `${L}${x}`).join("+"), result: all[c.key] };
    ws.getCell(r, k + 4).numFmt = Number.isInteger(all[c.key]) ? "#,##0" : "#,##0.##";
  });
  r += 2;
  ["مدير المصنع", "المدير العام"].forEach((label, i) => {
    const c = [3, n - 3][i];
    ws.mergeCells(r, c, r, c + 2);
    ws.getCell(r, c).value = label;
    ws.getCell(r, c).font = { name: "Arial", size: 12, bold: true };
    ws.getCell(r, c).alignment = { horizontal: "center" };
  });
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
