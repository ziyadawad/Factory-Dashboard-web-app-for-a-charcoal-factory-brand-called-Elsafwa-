// 📊 كشف حساب العميل Excel (من اليمين): التواريخ تواريخ حقيقية والمبالغ أرقام، وشيت «الأصناف» لما التفاصيل مفتوحة
// The customer statement as Excel (RTL): real dates, numeric amounts, and an «الأصناف» sheet when the details are on
import type ExcelJS from "exceljs";
import { C, issuedAt, newWorkbook } from "./excel-sheet";
import { STATEMENT_KIND_LABEL, statementFileName, type Statement } from "./statement-types";

const MONEY = "#,##0.##;[Red]-#,##0.##";
const moneyFmt = (v: number) => (Number.isInteger(v) ? "#,##0;[Red]-#,##0" : MONEY.replace(/\.##/g, ".00"));
const DATE = "dd/mm/yyyy";
const date = (d: string) => new Date(`${d}T00:00:00Z`);
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const border: Partial<ExcelJS.Borders> = { bottom: { style: "thin", color: { argb: C.line } }, top: { style: "thin", color: { argb: C.line } }, left: { style: "thin", color: { argb: C.line } }, right: { style: "thin", color: { argb: C.line } } };
type Cell = string | number | Date | null;

export async function statementWorkbook(s: Statement, withItems: boolean): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const { workbook, logos } = newWorkbook();
  const font = (size = 11, bold = false, argb = C.text): Partial<ExcelJS.Font> => ({ name: "Arial", size, bold, color: { argb } });

  const sheetOf = (name: string, title: string, widths: number[]) => {
    const ws = workbook.addWorksheet(name, { views: [{ rightToLeft: true, showGridLines: false }] });
    ws.columns = widths.map((width) => ({ width }));
    const n = widths.length;
    const put = (values: Cell[], style: { bold?: boolean; fillWith?: string; color?: string; size?: number; height?: number } = {}) => {
      const row = ws.addRow(values);
      row.height = style.height ?? 20;
      for (let i = 1; i <= n; i++) {
        const cell = row.getCell(i);
        const v = cell.value;
        cell.font = font(style.size ?? 11, style.bold, style.color);
        cell.border = border;
        cell.alignment = { vertical: "middle", horizontal: typeof v === "string" && v.length > 14 ? "right" : "center", wrapText: true, readingOrder: "rtl" };
        if (style.fillWith) cell.fill = fill(style.fillWith);
        if (typeof v === "number") cell.numFmt = moneyFmt(v);
        if (v instanceof Date) cell.numFmt = DATE;
      }
      return row;
    };
    const band = (text: string, size: number, fillWith: string, color: string, height: number) => {
      const row = ws.addRow([text]);
      ws.mergeCells(row.number, 1, row.number, n);
      row.height = height;
      row.getCell(1).font = font(size, true, color);
      row.getCell(1).fill = fill(fillWith);
      row.getCell(1).alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl" };
      return row.number;
    };
    band("مصنع الصفوة للفحم", 18, C.navy, C.white, 34);
    band(title, 14, C.orange, C.white, 26);
    if (logos.round !== null) ws.addImage(logos.round, { tl: { col: 0.15, row: 0.08 }, ext: { width: 40, height: 40 } });
    const info = (pairs: [string, Cell][]) => {
      // اتنين في السطر: عنوان + قيمة متدمجة - two per row: a label and a merged value
      for (let i = 0; i < pairs.length; i += 2) {
        const row = ws.addRow([]);
        row.height = 20;
        const half = Math.floor(n / 2);
        [pairs[i], pairs[i + 1]].forEach((p, k) => {
          if (!p) return;
          const start = k === 0 ? 1 : half + 1;
          const end = k === 0 ? half : n;
          const label = row.getCell(start);
          label.value = p[0];
          label.font = font(11, true, C.deepOrange);
          label.fill = fill(C.infoFill);
          label.border = border;
          label.alignment = { vertical: "middle", horizontal: "center", readingOrder: "rtl" };
          if (end > start + 1) ws.mergeCells(row.number, start + 1, row.number, end);
          const value = row.getCell(start + 1);
          value.value = p[1];
          value.font = font(11, true);
          value.border = border;
          value.alignment = { vertical: "middle", horizontal: "right", wrapText: true, readingOrder: "rtl" };
          if (p[1] instanceof Date) value.numFmt = DATE;
        });
      }
    };
    if (s.debtor)
      info([
        ["الاسم", s.customer.name],
        ["اتطبع", issuedAt().dateTime],
        ["من", date(s.from)],
        ["لحد", date(s.to)],
      ]);
    else info([
      ["العميل", s.customer.name],
      ["الكود", s.customer.id],
      ["التليفون", s.customer.phone ?? "—"],
      ["العنوان", [s.customer.area, s.customer.address].filter(Boolean).join(" — ") || "—"],
      ["المندوب", s.customer.rep ?? "—"],
      ["اتطبع", issuedAt().dateTime],
      ["من", date(s.from)],
      ["لحد", date(s.to)],
    ]);
    ws.addRow([]).height = 6;
    const table = (headers: string[]) => {
      const row = put(headers, { bold: true, fillWith: C.deepOrange, color: C.white, height: 26 });
      row.eachCell((c) => (c.alignment = { vertical: "middle", horizontal: "center", wrapText: true, readingOrder: "rtl" }));
      ws.views = [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: row.number }];
      ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0, footer: 0.25 }, printTitlesRow: `${row.number}:${row.number}` };
      ws.headerFooter = { oddFooter: "&Cصفحة &P من &N" };
    };
    return { ws, put, table };
  };

  const main = sheetOf("كشف حساب", s.debtor ? "كشف حساب — مدينون متنوعون" : "كشف حساب عميل", [13, 13, 24, 46, 15, 15, 16]);
  main.table(["التاريخ", "نوع الحركة", "رقم المستند", "البيان", "مدين (عليه)", "دائن (دفع)", "الرصيد بعده"]);
  main.put([date(s.from), "رصيد أول المدة", null, null, null, null, s.opening], { bold: true, fillWith: C.infoFill });
  s.rows.forEach((r, i) =>
    main.put([date(r.date), r.label ?? STATEMENT_KIND_LABEL[r.kind], r.doc, r.text, r.debit || null, r.credit || null, r.balance], { fillWith: i % 2 ? C.zebra : undefined, height: r.text.length > 48 ? 34 : 20 })
  );
  main.put(["الإجمالي", null, null, `${s.rows.length} حركة`, s.totals.debit, s.totals.credit, null], { bold: true, fillWith: C.infoFill });
  main.put([date(s.to), "رصيد آخر المدة", null, s.closing < 0 ? "له عندنا" : s.closing > 0 ? "عليه" : "خالص", null, null, s.closing], { bold: true, fillWith: C.navy, color: C.white, size: 13, height: 26 });
  if (!s.check.ok) main.put([null, null, null, `⚠️ ${s.check.problem}`, null, null, null], { bold: true, fillWith: C.badFill, color: C.red, height: 34 });
  main.ws.addRow([]).height = 8;
  const t = s.totals;
  const line = (label: string, value: number, strong = true) => main.put([null, null, null, label, value, null, null], { bold: strong });
  if (s.debtor) {
    line("إجمالي اللي اتصرفله", t.sales);
    line("إجمالي اللي دفعه", t.paid);
    if (t.settlements) line("تسويات (بالموجب = عليه)", t.settlements);
    return { buffer: (await workbook.xlsx.writeBuffer()) as ArrayBuffer, fileName: `${statementFileName(s)}.xlsx` };
  }
  line(`إجمالي المبيعات (${t.invoices} فاتورة)`, t.sales);
  line(`إجمالي الباكتات${t.returnedPackets ? " (بعد المرتجع)" : ""}`, t.packets);
  t.otherUnits.forEach((u) => line(`إجمالي ${u.unit === "شيكارة" ? "الشكاير" : u.unit}`, u.qty, false));
  line("إجمالي المدفوع", t.paid);
  t.methods.forEach((m) => line(`    ${m.label}`, m.amount, false));
  line("المرتجعات", t.returns);
  line("الخصومات", t.discounts);
  if (t.invoiceDiscounts) line("    خصم جوه الفواتير (متخصم من المبيعات)", t.invoiceDiscounts, false);
  if (t.settlements) line("تسويات (بالموجب = عليه)", t.settlements);

  if (withItems) {
    const items = sheetOf("الأصناف", "تفاصيل أصناف الفواتير", [24, 13, 30, 11, 12, 11, 13, 15]);
    items.table(["رقم الفاتورة", "التاريخ", "الصنف", "الكمية", "الوحدة", "باكت", "السعر", "الإجمالي"]);
    let i = 0;
    let sum = 0;
    let packets = 0;
    let discounts = 0;
    for (const r of s.rows) {
      // فاتورة من غير أصناف (رصيد افتتاحي): سطر عشان الإجمالي يطلع نفس المبيعات - an invoice with no items (opening balance): listed so the total equals the sales
      if (!r.items.length && (r.kind === "invoice" || r.kind === "return")) {
        items.put([r.doc, date(r.date), r.text, null, null, null, null, r.debit - r.credit], { fillWith: i++ % 2 ? C.zebra : undefined });
        sum += r.debit - r.credit;
      }
      for (const x of r.items) {
        items.put([r.doc, date(r.date), x.code, x.qty, x.unit, x.packets || null, x.price, x.total], { fillWith: i++ % 2 ? C.zebra : undefined });
        sum += x.total;
        packets += x.packets;
      }
      if (r.items.length && r.itemsDiscount) {
        const d = r.kind === "return" ? r.itemsDiscount : -r.itemsDiscount;
        items.put([r.doc, date(r.date), "خصم على الفاتورة", null, null, null, null, d], { color: C.red, fillWith: i++ % 2 ? C.zebra : undefined });
        discounts += d;
      }
    }
    items.put(["الإجمالي", null, null, null, null, Math.round(packets * 100) / 100, null, Math.round((sum + discounts) * 100) / 100], { bold: true, fillWith: C.navy, color: C.white, height: 26 });
  }
  return { buffer: (await workbook.xlsx.writeBuffer()) as ArrayBuffer, fileName: `${statementFileName(s)}.xlsx` };
}
