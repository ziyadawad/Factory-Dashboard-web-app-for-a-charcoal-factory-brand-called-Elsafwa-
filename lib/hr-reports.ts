// 👤 تقرير الموظف (حضور + مرتب) من نفس دوال الداشبورد (attendanceDetails + sectionSalaries)، والـ Excel بتاع بحث الخزنة
// ممنوع تسجيل أي مبلغ في اللوج
// The employee report (attendance + salary) from the dashboard's own functions (attendanceDetails + sectionSalaries), and the
// treasury search's Excel. Never log any amount
import { dashboardConfig } from "@/config/dashboard.config";
import { attendanceDetails } from "./attendance-details";
import { AttendanceSectionKey } from "./data-source";
import { erpToday } from "./erp";
import { C, issuedAt, newWorkbook, round, styledSheet } from "./excel-sheet";
import { isMonth } from "./month";
import { sectionSalaries } from "./salaries";
import type { HrReport, PersonReport, ReportCell, ReportCol, ReportEmployee, ReportStat } from "./hr-report-types";

const SECTION_KEYS = Object.keys(dashboardConfig.attendance.sections) as AttendanceSectionKey[];
export class ReportNotFoundError extends Error {}

export async function reportEmployees(): Promise<ReportEmployee[]> {
  const sections = await Promise.all(SECTION_KEYS.map((key) => attendanceDetails(key, null)));
  return sections.flatMap((d) => d.people.map((p) => ({ id: p.id, name: p.name, code: p.code, section: p.section }))).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export async function personReport(id: string | null, monthParam: string | null): Promise<PersonReport> {
  const now = erpToday().slice(0, 7);
  const month = isMonth(monthParam) && monthParam <= now ? monthParam : now;
  if (id)
    for (const key of SECTION_KEYS) {
      const details = await attendanceDetails(key, month);
      const person = details.people.find((p) => p.id === id);
      if (!person) continue;
      const salary = (await sectionSalaries(key, month)).people.find((p) => p.id === id);
      // عمال اليومية: النهارده من غير بصمة مش غياب لحد ما اليوم يخلص - daily workers: today without a punch is not absent yet
      return { month, person, salary: salary ?? null, openToday: key === "daily" && month === now ? details.today : null };
    }
  throw new ReportNotFoundError("الموظف مش ظاهر في حضور الشهر ده");
}

// ===== Excel من نفس التقرير: شيت لكل جدول بالشكل بتاع كشوف المرتبات - Excel from the same report: a sheet per table =====
const statText = (s: ReportStat) => (typeof s.value === "number" ? `${round(s.value).toLocaleString("en-US")}${s.unit ? ` ${s.unit}` : ""}` : s.value);

export async function reportWorkbook(report: HrReport): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const { workbook, logos } = newWorkbook();
  const { date, dateTime } = issuedAt();
  const used = new Set<string>();
  const sheetName = (raw: string) => {
    const base = raw.replace(/[\\/*?:[\]]+/g, " ").trim().slice(0, 28) || "شيت";
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base} ${i}`;
    used.add(name);
    return name;
  };
  const info: [string, string][] = [["تاريخ الإصدار", date], ...report.stats.slice(-2).map((s): [string, string] => [s.label, statText(s)])];
  while (info.length < 3) info.push(["", ""]);
  const add = (name: string, subtitle: string, cols: ReportCol[], rows: ReportCell[][], totals?: ReportCell[]) =>
    styledSheet(
      workbook,
      logos,
      {
        name: sheetName(name),
        title: report.title,
        subtitle: `${subtitle} — ${report.range}`,
        info,
        headerFill: C.deepOrange,
        headerText: C.white,
        cols,
        rows,
        totals: totals ?? cols.map(() => null),
      },
      dateTime
    );

  let heading = "";
  for (const block of report.blocks) {
    if (block.excel === false) continue;
    if (block.type === "heading") heading = block.title;
    else if (block.type === "table") {
      add(block.sheet ?? block.title ?? (heading || "الجدول"), block.title ?? (heading || report.title), block.cols, block.rows, block.totals);
    } else if (block.type === "profile") {
      add("البيانات", block.name, [{ header: "البيان", kind: "name" }, { header: "القيمة", kind: "text" }], [["الاسم", block.name], ...block.fields]);
    } else if (block.type === "list" && block.items.length) {
      add(block.title, block.title, [{ header: "م", kind: "index" }, { header: block.title, kind: "name" }], block.items.map((x, i) => [i + 1, x]));
    } else if (block.type === "breakdown" && block.rows.length) {
      add(
        "ملخص المرتب",
        "ملخص المرتب",
        [{ header: "البند", kind: "name" }, { header: "المبلغ", kind: "money" }],
        block.rows.map((r) => [r.label, r.sign === "−" ? -r.value : r.value]),
        block.final ? [block.final.label, block.final.value] : undefined
      );
    }
  }
  // ملخص التقرير لو مفيش جداول - the report summary when there is no table
  if (used.size === 0) add("الملخص", report.title, [{ header: "البيان", kind: "name" }, { header: "القيمة", kind: "text" }], report.stats.map((s) => [s.label, statText(s)]));
  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, fileName: `${report.fileName}.xlsx`.replace(/[\\/:*?"<>|]+/g, " ") };
}
