// تقارير الحضور والمرتبات (لوحة "📥 تقارير الحضور والمرتبات"): كل الأرقام من نفس دوال الداشبورد
// (attendanceDetails + sectionSalaries)، من غير أي حساب تاني. نفس التقرير بيطلع PDF (في المتصفح) أو Excel (هنا)
// ممنوع تسجيل أي مبلغ في اللوج
// The attendance / salary reports: every number comes from the dashboard's own functions (attendanceDetails +
// sectionSalaries), never a separate calculation. One report model → a PDF (browser) or an Excel file (here).
// Never log any amount
import { dashboardConfig } from "@/config/dashboard.config";
import { addDays, attendanceDetails, cashWeekOf, weekStartOf } from "./attendance-details";
import { AttendanceSectionKey } from "./data-source";
import { erpToday } from "./erp";
import { C, issuedAt, newWorkbook, round, styledSheet } from "./excel-sheet";
import { formatDayName, formatTime12 } from "./format";
import { isMonth } from "./month";
import { sectionSalaries } from "./salaries";
import { SHEETS, dayMark } from "./salary-export";
import { HrReport, ReportBlock, ReportCell, ReportCol, ReportEmployee, ReportStat, Tone } from "./hr-report-types";
import { AttendanceDetails, EmployeeAttendance, EmployeeDay, EmployeeSalary, SectionSalaries } from "./types";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const DAY_NAMES = ["الأحد", "الاتنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const SECTION_KEYS = Object.keys(dashboardConfig.attendance.sections) as AttendanceSectionKey[];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class ReportNotFoundError extends Error {}

// ===== مساعدات - helpers =====
const money = (v: number) => round(v);
const sum = <T,>(list: T[], pick: (x: T) => number) => round(list.reduce((s, x) => s + pick(x), 0));
const dm = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`;
const dmy = (date: string) => `${dm(date)}/${date.slice(0, 4)}`;
const dayName = (date: string) => DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
// الكود رقم في الإكسيل (من غير علامة "رقم كنص") - the code as a number for Excel
const codeCell = (code: string | null): ReportCell => (code && /^\d+$/.test(code) ? Number(code) : code ?? "");
const byCode = (a: { code: string | null; name: string }, b: { code: string | null; name: string }) =>
  (a.code ?? "zz").localeCompare(b.code ?? "zz", "en", { numeric: true }) || a.name.localeCompare(b.name, "ar");
const time = (hm: string | null | undefined) => (hm ? formatTime12(hm, true) : "—");
const sectionLabel = (key: AttendanceSectionKey) => dashboardConfig.attendance.sections[key].label;

function issued(): string {
  const { dateTime } = issuedAt();
  const [date, ...rest] = dateTime.split(" ");
  return `صادر بتاريخ ${date} — ${rest.join(" ")}`;
}

// الأسبوع (السبت → الجمعة): أي تاريخ بيتقرّب لأول أسبوعه؛ من غيره = أسبوع القبض (نفس دالة اللوحة)
// The week (Saturday → Friday): any date snaps to its week start; none = the cash-pay week (the panel's own helper)
function weekOf(param: string | null) {
  const today = erpToday();
  const start = param && DATE_RE.test(param) ? weekStartOf(param < today ? param : today) : cashWeekOf(today).start;
  const end = addDays(start, 6);
  // شهر آخر يوم في الأسبوع فيه أيام الأسبوع كلها (والأسبوع ده ضمن أسابيعه) - the month of the week's last day holds the
  // whole week (and lists it among its weeks); never a future month
  const lastMonth = end.slice(0, 7);
  const month = lastMonth < today.slice(0, 7) ? lastMonth : today.slice(0, 7);
  return { start, end, month, today, dates: Array.from({ length: 7 }, (_, i) => addDays(start, i)) };
}

const weekRange = (start: string, end: string) => `من ${dayName(start)} ${dm(start)} لحد ${dayName(end)} ${dmy(end)}`;

async function loadAll(month: string, withSalaries: true): Promise<{ key: AttendanceSectionKey; details: AttendanceDetails; salaries: SectionSalaries }[]>;
async function loadAll(month: string, withSalaries: false): Promise<{ key: AttendanceSectionKey; details: AttendanceDetails; salaries: null }[]>;
async function loadAll(month: string, withSalaries: boolean) {
  return Promise.all(
    SECTION_KEYS.map(async (key) => {
      const [details, salaries] = await Promise.all([attendanceDetails(key, month), withSalaries ? sectionSalaries(key, month) : null]);
      return { key, details, salaries };
    })
  );
}

// ===== 1) حضور وغياب اليوم - the day's attendance =====
type DayCategory = "present" | "absent" | "leave" | "skip";
function dayCategory(day: EmployeeDay | undefined): DayCategory {
  if (!day || day.status === "none" || day.status === "future") return "skip";
  if (day.status === "present" || day.fridayWork) return "present";
  if (day.status === "absent") return "absent";
  return "leave";
}
function dayStatusLabel(day: EmployeeDay): string {
  if (day.fridayWork) return day.fridayWork === 0.5 ? "جمعة شغل (نص يوم)" : "جمعة شغل";
  if (day.status === "present") return day.half ? "نص يوم" : "حاضر";
  if (day.status === "absent") return "غائب";
  if (day.status === "leave") return "إجازة";
  if (day.status === "off") return "إجازة أسبوعية";
  if (day.status === "holiday") return "إجازة رسمية";
  return "—";
}
const isHalf = (day: EmployeeDay) => !!day.half || day.fridayWork === 0.5;

async function dayReport(dateParam: string | null): Promise<HrReport> {
  const today = erpToday();
  const date = dateParam && DATE_RE.test(dateParam) && dateParam <= today ? dateParam : today;
  const sections = await loadAll(date.slice(0, 7), false);
  const groups = sections.map(({ key, details }) => {
    const rows = details.people
      .map((person) => ({ person, day: person.days.find((d) => d.date === date) }))
      .filter((r): r is { person: EmployeeAttendance; day: EmployeeDay } => dayCategory(r.day) !== "skip")
      .sort((a, b) => byCode(a.person, b.person));
    const count = (c: DayCategory) => rows.filter((r) => dayCategory(r.day) === c).length;
    return { key, label: sectionLabel(key), rows, present: count("present"), absent: count("absent"), leave: count("leave"), half: rows.filter((r) => isHalf(r.day)).length };
  }).filter((g) => g.rows.length > 0);

  const all = groups.flatMap((g) => g.rows);
  const totals = { total: all.length, present: sum(groups, (g) => g.present), absent: sum(groups, (g) => g.absent), leave: sum(groups, (g) => g.leave), half: sum(groups, (g) => g.half) };
  const summaryCols: ReportCol[] = [
    { header: "القسم", kind: "name" },
    { header: "الإجمالي", kind: "count" },
    { header: "حاضر", kind: "count" },
    { header: "غائب", kind: "count" },
    { header: "إجازة", kind: "count" },
    { header: "نص يوم", kind: "count" },
  ];
  const cols: ReportCol[] = [
    { header: "م", kind: "index" },
    { header: "الاسم", kind: "name" },
    { header: "كود البصمة", kind: "code" },
    { header: "أول بصمة", kind: "text" },
    { header: "آخر بصمة", kind: "text" },
    { header: "الحالة", kind: "text" },
  ];
  const absentRows = all.filter((r) => dayCategory(r.day) === "absent");
  const blocks: ReportBlock[] = [
    { type: "heading", title: "الملخص حسب القسم" },
    {
      type: "table",
      sheet: "الملخص",
      cols: summaryCols,
      rows: groups.map((g) => [g.label, g.rows.length, g.present, g.absent, g.leave, g.half]),
      totals: ["الإجمالي", totals.total, totals.present, totals.absent, totals.leave, totals.half],
    },
    ...groups.flatMap((g): ReportBlock[] => [
      { type: "heading", title: g.label, note: `${g.rows.length} موظف — حاضر ${g.present} · غائب ${g.absent} · إجازة ${g.leave}` },
      {
        type: "table",
        sheet: g.label,
        cols,
        rows: g.rows.map(({ person, day }, i) => [i + 1, person.name, codeCell(person.code), time(day.firstPunch), time(day.lastPunch), dayStatusLabel(day)]),
      },
    ]),
    { type: "heading", title: `قائمة الغياب (${absentRows.length})` },
    absentRows.length
      ? {
          type: "table",
          sheet: "الغياب",
          cols: [
            { header: "م", kind: "index" },
            { header: "الاسم", kind: "name" },
            { header: "كود البصمة", kind: "code" },
            { header: "القسم", kind: "text" },
          ],
          rows: absentRows.map(({ person }, i) => [i + 1, person.name, codeCell(person.code), person.section]),
        }
      : { type: "list", title: "", items: [], empty: "مفيش غياب في اليوم ده", excel: false },
  ];
  return {
    kind: "day",
    title: "حضور وغياب اليوم",
    range: `${dayName(date)} ${dmy(date)}${date === today ? " (النهارده لحد دلوقتي)" : ""}`,
    issued: issued(),
    fileName: `حضور-وغياب-${date}`,
    orientation: "portrait",
    stats: [
      { label: "إجمالي الموظفين", value: totals.total },
      { label: "حاضر", value: totals.present, tone: "green" },
      { label: "غائب", value: totals.absent, tone: "red" },
      { label: "إجازة", value: totals.leave, tone: "gray" },
      { label: "نص يوم", value: totals.half, tone: "amber" },
    ],
    blocks,
  };
}

// ===== 2) الإضافي — كشف السبت - the week's overtime =====
async function overtimeReport(weekParam: string | null): Promise<HrReport> {
  const week = weekOf(weekParam);
  const sections = await loadAll(week.month, true);
  const dayCols: ReportCol[] = week.dates.map((d) => ({ header: `${dayName(d)} ${dm(d)}`, kind: "count" }));
  const cols: ReportCol[] = [
    { header: "م", kind: "index" },
    { header: "الاسم", kind: "name" },
    ...dayCols,
    { header: "إجمالي الساعات", kind: "count" },
    { header: "سعر الساعة", kind: "money" },
    { header: "المبلغ", kind: "final" },
    { header: "توقيع", kind: "sign" },
  ];
  const groups = sections.map(({ key, details, salaries }) => {
    const salaryOf = new Map(salaries.people.map((p) => [p.id, p]));
    const rows = [...details.people].sort(byCode).flatMap((person) => {
      const w = salaryOf.get(person.id)?.overtime.weeks.find((x) => x.start === week.start);
      if (!w || w.total <= 0) return [];
      const hours = week.dates.map((d) => round(w.entries.filter((e) => e.date === d).reduce((s, e) => s + e.hours, 0)));
      const rates = Array.from(new Set(w.entries.map((e) => e.rate).filter((r) => r > 0)));
      const rate = rates.length === 1 ? rates[0] : w.hours > 0 ? money(w.total / w.hours) : 0;
      return [{ person, hours, totalHours: w.hours, rate, amount: w.total }];
    });
    return { label: sectionLabel(key), rows };
  }).filter((g) => g.rows.length > 0);

  const all = groups.flatMap((g) => g.rows);
  const grand = sum(all, (r) => r.amount);
  const tableOf = (rows: typeof all, label: string): Pick<Extract<ReportBlock, { type: "table" }>, "rows" | "totals"> => ({
    rows: rows.map((r, i) => [i + 1, r.person.name, ...r.hours.map((h) => h || null), r.totalHours, r.rate || null, r.amount, null]),
    totals: [null, `${label} (${rows.length})`, ...week.dates.map((_, d) => sum(rows, (r) => r.hours[d]) || null), sum(rows, (r) => r.totalHours), null, sum(rows, (r) => r.amount), null],
  });
  const blocks: ReportBlock[] = [
    ...groups.flatMap((g): ReportBlock[] => [
      { type: "heading", title: g.label, note: `${g.rows.length} موظف — ${round(sum(g.rows, (r) => r.amount)).toLocaleString("en-US")} ج.م` },
      { type: "table", sheet: g.label, cols, ...tableOf(g.rows, "إجمالي القسم") },
    ]),
    { type: "heading", title: "الإجمالي حسب القسم" },
    {
      type: "table",
      sheet: "الملخص",
      cols: [
        { header: "القسم", kind: "name" },
        { header: "عدد الموظفين", kind: "count" },
        { header: "إجمالي الساعات", kind: "count" },
        { header: "المبلغ", kind: "final" },
      ],
      rows: groups.map((g) => [g.label, g.rows.length, sum(g.rows, (r) => r.totalHours), sum(g.rows, (r) => r.amount)]),
      totals: ["إجمالي الإضافي المطلوب صرفه", all.length, sum(all, (r) => r.totalHours), grand],
    },
  ];
  if (all.length === 0) blocks.unshift({ type: "list", title: "", items: [], empty: "مفيش إضافي متسجل في الأسبوع ده", excel: false });
  return {
    kind: "overtime",
    title: "الإضافي — كشف السبت",
    range: weekRange(week.start, week.end),
    issued: issued(),
    fileName: `كشف-الإضافي-${week.start}-${week.end}`,
    orientation: "landscape",
    stats: [
      { label: "عدد الموظفين", value: all.length },
      { label: "إجمالي الساعات", value: sum(all, (r) => r.totalHours), unit: "ساعة", tone: "blue" },
      { label: "إجمالي الإضافي المطلوب صرفه", value: grand, unit: "ج.م", tone: "orange" },
    ],
    blocks,
  };
}

// ===== 3) عمال اليومية — كشف السبت - the daily workers' week =====
async function dailyReport(weekParam: string | null): Promise<HrReport> {
  const week = weekOf(weekParam);
  const sections = await loadAll(week.month, true);
  const rows = sections.flatMap(({ details, salaries }) => {
    const salaryOf = new Map(salaries.people.map((p) => [p.id, p]));
    return details.people.flatMap((person) => {
      const salary = salaryOf.get(person.id);
      if (salary?.kind !== "daily" || salary.dailyRate <= 0) return [];
      return [{ person, salary, w: salary.weeks.find((x) => x.start === week.start) ?? null, today: salaries.today }];
    });
  }).sort((a, b) => byCode(a.person, b.person));

  const cols: ReportCol[] = [
    { header: "م", kind: "index" },
    { header: "الاسم", kind: "name" },
    { header: "اليومية", kind: "money" },
    ...week.dates.map((d): ReportCol => ({ header: `${dayName(d)} ${dm(d)}`, kind: "mark" })),
    { header: "أيام الحضور", kind: "count" },
    { header: "أجر الأيام", kind: "money" },
    { header: "إضافي", kind: "plus" },
    { header: "مكافآت", kind: "plus" },
    { header: "خصومات", kind: "deduct" },
    { header: "سلف", kind: "deduct" },
    { header: "الصافي", kind: "final" },
    { header: "توقيع", kind: "sign" },
  ];
  const withWeek = rows.filter((r) => r.w);
  const pick = (f: (w: NonNullable<(typeof rows)[number]["w"]>) => number) => sum(withWeek, (r) => f(r.w!));
  const grand = pick((w) => w.total);
  const table: ReportBlock = {
    type: "table",
    sheet: "كشف اليومية",
    cols,
    rows: rows.map(({ person, salary, w, today }, i) => [
      i + 1,
      person.name,
      salary.dailyRate,
      ...week.dates.map((d) => {
        const day = w?.days.find((x) => x.date === d);
        return day ? dayMark(day.status, day.worked, d === today) : "";
      }),
      w ? w.presentDays : null,
      w ? w.pay : null,
      w ? w.overtime : null,
      w ? w.bonuses : null,
      w ? w.deductions : null,
      w ? w.advances : null,
      w ? w.total : null,
      null,
    ]),
    totals: [null, `الإجمالي (${rows.length})`, null, ...week.dates.map(() => null), pick((w) => w.presentDays), pick((w) => w.pay), pick((w) => w.overtime), pick((w) => w.bonuses), pick((w) => w.deductions), pick((w) => w.advances), grand, null],
  };
  return {
    kind: "daily",
    title: "عمال اليومية — كشف السبت",
    range: weekRange(week.start, week.end),
    issued: issued(),
    fileName: `كشف-اليومية-${week.start}-${week.end}`,
    orientation: "landscape",
    stats: [
      { label: "عدد العمال", value: rows.length },
      { label: "أيام الحضور", value: pick((w) => w.presentDays), tone: "green" },
      { label: "الإضافي", value: pick((w) => w.overtime), unit: "ج.م", tone: "blue" },
      { label: "الخصومات والسلف", value: round(pick((w) => w.deductions) + pick((w) => w.advances)), unit: "ج.م", tone: "red" },
      { label: "إجمالي المطلوب صرفه السبت", value: grand, unit: "ج.م", tone: "orange" },
    ],
    blocks: [
      ...(rows.length ? [] : [{ type: "list", title: "", items: [], empty: "مفيش عمال يومية ليهم يومية متسجلة", excel: false } as ReportBlock]),
      table,
      { type: "list", title: "", items: [], empty: "✓ يوم كامل · ½ نص يوم · ✗ غياب · إجازة = جمعة / إجازة رسمية من غير بصمة", excel: false },
    ],
  };
}

// ===== 4) رواتب الشهر — المصنع كله - the month's salaries =====
async function salariesReport(monthParam: string | null): Promise<HrReport> {
  const today = erpToday();
  const month = isMonth(monthParam) && monthParam <= today.slice(0, 7) ? monthParam : today.slice(0, 7);
  const sections = await loadAll(month, true);
  const byKey = new Map(sections.map((s) => [s.key, s]));
  type Row = { person: EmployeeAttendance; salary: EmployeeSalary };
  const groups = SHEETS.map(({ title, keys }) => {
    const rows: Row[] = [];
    for (const key of keys) {
      const s = byKey.get(key);
      if (!s) continue;
      const salaryOf = new Map(s.salaries.people.map((p) => [p.id, p]));
      for (const person of [...s.details.people].sort(byCode)) {
        const salary = salaryOf.get(person.id);
        if (salary?.kind === "monthly") rows.push({ person, salary });
      }
    }
    return { title, rows };
  }).filter((g) => g.rows.length > 0);
  const all = groups.flatMap((g) => g.rows);
  const asOf = sections[0]?.salaries.today ?? today;

  const cols: (ReportCol & { pick?: (r: Row) => number; total?: true })[] = [
    { header: "م", kind: "index" },
    { header: "الاسم", kind: "name" },
    { header: "كود البصمة", kind: "code" },
    { header: "الأجر الشامل", kind: "money", pick: (r) => r.salary.total, total: true },
    { header: "أيام الحضور", kind: "count", pick: (r) => r.salary.presentDays, total: true },
    { header: "أيام الغياب", kind: "count", pick: (r) => r.salary.absentDays, total: true },
    { header: "خصم الغياب", kind: "deduct", pick: (r) => r.salary.absence, total: true },
    { header: "خصومات", kind: "deduct", pick: (r) => r.salary.deductions, total: true },
    { header: "سلف", kind: "deduct", pick: (r) => r.salary.advanceTotal, total: true },
    { header: "أقساط", kind: "deduct", pick: (r) => r.salary.installments, total: true },
    { header: "مكافآت", kind: "plus", pick: (r) => r.salary.bonuses, total: true },
    { header: "بدل الجمعة", kind: "plus", pick: (r) => r.salary.friday.amount, total: true },
    { header: "إضافي الشهر", kind: "plus", pick: (r) => r.salary.overtime.total, total: true },
    { header: "المرتب النهائي", kind: "final", pick: (r) => r.salary.earned, total: true },
    { header: "الإجمالي مع الإضافي", kind: "grand", pick: (r) => r.salary.totalWithOvertime, total: true },
    { header: "توقيع", kind: "sign" },
  ];
  const plainCols: ReportCol[] = cols.map(({ header, kind }) => ({ header, kind }));
  const deductionsOf = (r: Row) => r.salary.absence + r.salary.deductions + r.salary.advanceTotal + r.salary.installments;
  const summaryRow = (label: string, rows: Row[]): ReportCell[] => [
    label,
    rows.length,
    sum(rows, (r) => r.salary.total),
    sum(rows, deductionsOf),
    sum(rows, (r) => r.salary.earned),
    sum(rows, (r) => r.salary.overtime.total),
    sum(rows, (r) => r.salary.totalWithOvertime),
  ];
  const blocks: ReportBlock[] = [
    { type: "heading", title: "ملخص الأقسام" },
    {
      type: "table",
      sheet: "الملخص",
      cols: [
        { header: "القسم", kind: "name" },
        { header: "عدد الموظفين", kind: "count" },
        { header: "الأجر الشامل", kind: "money" },
        { header: "إجمالي الخصومات", kind: "deduct" },
        { header: "المرتب النهائي", kind: "final" },
        { header: "الإضافي", kind: "plus" },
        { header: "الإجمالي مع الإضافي", kind: "grand" },
      ],
      rows: groups.map((g) => summaryRow(g.title, g.rows)),
      totals: summaryRow("الإجمالي", all),
    },
    { type: "list", title: "", items: [], empty: "الخصومات = خصم الغياب + الخصومات + السلف + الأقساط. الإضافي بيتقبض كاش لوحده ومش داخل في المرتب النهائي.", excel: false },
    // صفحة الملخص لوحدها، وبعدها الأقسام ورا بعض - the summary page alone, then the sections one after another
    ...groups.flatMap((g, gi): ReportBlock[] => [
      { type: "heading", title: g.title, note: `${g.rows.length} موظف`, ...(gi === 0 ? { pageBreak: true as const } : {}) },
      {
        type: "table",
        sheet: g.title,
        cols: plainCols,
        rows: g.rows.map((r, i) => cols.map((c, col) => (col === 0 ? i + 1 : col === 1 ? r.person.name : col === 2 ? codeCell(r.person.code) : c.pick ? c.pick(r) : null))),
        totals: cols.map((c, col) => (col === 1 ? `الإجمالي (${g.rows.length})` : c.total ? sum(g.rows, c.pick!) : null)),
      },
    ]),
  ];
  return {
    kind: "salaries",
    title: `رواتب شهر ${monthLabel(month)} — المصنع كله`,
    range: month === today.slice(0, 7) ? `من 1/${Number(month.slice(5))} لحد ${dayName(asOf)} ${dmy(asOf)} (الشهر لسه ماخلصش)` : `شهر ${monthLabel(month)} كامل`,
    issued: issued(),
    fileName: `رواتب-${MONTHS[Number(month.slice(5, 7)) - 1]}-${month.slice(0, 4)}`,
    orientation: "landscape",
    stats: [
      { label: "عدد الموظفين", value: all.length },
      { label: "إجمالي الأجر الشامل", value: sum(all, (r) => r.salary.total), unit: "ج.م" },
      { label: "إجمالي الخصومات", value: sum(all, deductionsOf), unit: "ج.م", tone: "red" },
      { label: "إجمالي المرتب النهائي", value: sum(all, (r) => r.salary.earned), unit: "ج.م", tone: "green" },
      { label: "إجمالي الإضافي", value: sum(all, (r) => r.salary.overtime.total), unit: "ج.م", tone: "blue" },
      { label: "الإجمالي مع الإضافي", value: sum(all, (r) => r.salary.totalWithOvertime), unit: "ج.م", tone: "orange" },
    ],
    blocks,
  };
}

// ===== 5) ملف موظف - one employee's file =====
export async function reportEmployees(): Promise<ReportEmployee[]> {
  const sections = await loadAll(erpToday().slice(0, 7), false);
  return sections
    .flatMap(({ key, details }) => details.people.map((p) => ({ id: p.id, name: p.name, code: p.code, section: p.section, key })))
    .sort(byCode);
}

const CELL_NOTE: Partial<Record<EmployeeDay["status"], string>> = { absent: "غائب", leave: "إجازة", off: "جمعة", holiday: "إجازة رسمية" };
function calendarTone(day: EmployeeDay, open: boolean): Tone | "none" {
  if (day.fridayWork) return "blue";
  if (day.half) return "amber";
  if (open) return "none";
  if (day.status === "present") return "green";
  if (day.status === "absent") return "red";
  if (day.status === "leave" || day.status === "off" || day.status === "holiday") return "gray";
  return "none";
}

async function employeeReport(id: string | null, monthParam: string | null): Promise<HrReport> {
  const today = erpToday();
  const month = isMonth(monthParam) && monthParam <= today.slice(0, 7) ? monthParam : today.slice(0, 7);
  if (!id) throw new ReportNotFoundError("employee required");
  let found: { key: AttendanceSectionKey; person: EmployeeAttendance; details: AttendanceDetails } | null = null;
  for (const key of SECTION_KEYS) {
    const details = await attendanceDetails(key, month);
    const person = details.people.find((p) => p.id === id);
    if (person) {
      found = { key, person, details };
      break;
    }
  }
  if (!found) throw new ReportNotFoundError("employee not found");
  const { key, person, details } = found;
  const salaries = await sectionSalaries(key, month);
  const salary = salaries.people.find((p) => p.id === id) ?? null;
  const asOf = details.today;
  const daily = salary?.kind === "daily";

  const fridays = person.days.reduce((s, d) => s + (d.fridayWork ?? 0), 0);
  const halves = person.days.filter((d) => d.half).length;
  const words = person.name.split(" ").filter(Boolean);
  const initials = (words[0]?.[0] ?? "") + (words[1]?.[0] ?? "");
  const dayValue = !salary || salary.kind === "none" ? 0 : daily ? salary.dailyRate : salary.perDay;

  const blocks: ReportBlock[] = [];
  blocks.push({
    type: "profile",
    name: person.name,
    initials,
    fields: [
      ["كود البصمة", person.code ?? "—"],
      ["Employee ID", person.id],
      ["القسم", person.section],
      ["تاريخ التعيين", person.joinDate ? dmy(person.joinDate) : "—"],
      ["نوع المرتب", !salary || salary.kind === "none" ? "مش متسجل" : daily ? "يومية" : "شهري"],
      ["قيمة اليوم", dayValue ? `${round(dayValue).toLocaleString("en-US")} ج.م` : "—"],
    ],
  });

  // التقويم (والأيام كجدول في الإكسيل) - the calendar (and the days as a table in Excel)
  const first = person.days[0]?.date ?? `${month}-01`;
  blocks.push({
    type: "calendar",
    title: `حضور شهر ${monthLabel(month)}`,
    offset: (new Date(`${first}T00:00:00Z`).getUTCDay() + 1) % 7,
    excel: false,
    days: person.days.map((day) => {
      const open = day.date === today && day.status === "absent";
      const punch = !day.fridayWork && !!day.firstPunch && day.status !== "future";
      return {
        day: Number(day.date.slice(8)),
        tone: calendarTone(day, open),
        half: day.half || day.fridayWork === 0.5 ? true : undefined,
        note: day.fridayWork ? "جمعة شغل" : punch ? formatTime12(day.firstPunch, true) : open ? "النهارده" : CELL_NOTE[day.status] ?? "",
      };
    }),
  });
  blocks.push({
    type: "table",
    sheet: "الحضور",
    pdf: false,
    cols: [
      { header: "التاريخ", kind: "text" },
      { header: "الحالة", kind: "text" },
      { header: "أول بصمة", kind: "text" },
      { header: "آخر بصمة", kind: "text" },
    ],
    rows: person.days
      .filter((d) => d.status !== "future" && d.status !== "none")
      .map((d) => [formatDayName(d.date), dayStatusLabel(d), time(d.firstPunch), time(d.lastPunch)]),
  });
  blocks.push({
    type: "list",
    title: `أيام الغياب (${person.absentDates.length})`,
    items: person.absentDates.map(formatDayName),
    tone: "red",
    empty: "مفيش غياب الشهر ده",
  });

  if (salary && salary.kind !== "none") {
    // الإضافي أسبوع بأسبوع - overtime week by week
    const weeks = salary.overtime.weeks.filter((w) => w.total > 0);
    blocks.push({ type: "heading", title: "الإضافي أسبوع بأسبوع", note: `إضافي الشهر: ${salary.overtime.hours} ساعة — ${salary.overtime.total.toLocaleString("en-US")} ج.م` });
    blocks.push(
      weeks.length
        ? {
            type: "table",
            sheet: "الإضافي",
            cols: [
              { header: "الأسبوع", kind: "text" },
              { header: "الأيام", kind: "text" },
              { header: "الساعات", kind: "count" },
              { header: "المبلغ", kind: "plus" },
            ],
            rows: weeks.map((w) => [
              `${dm(w.start)} ← ${dm(w.end)}`,
              w.entries.map((e) => `${dayName(e.date)} ${dm(e.date)}: ${e.hours} س`).join("، "),
              w.hours,
              w.total,
            ]),
            totals: ["الإجمالي", null, sum(weeks, (w) => w.hours), sum(weeks, (w) => w.total)],
          }
        : { type: "list", title: "", items: [], empty: "مفيش إضافي الشهر ده", excel: false }
    );

    // عمال اليومية: الأسابيع - daily workers: the weeks
    if (daily) {
      blocks.push({ type: "heading", title: "أسابيع اليومية (السبت → الجمعة)" });
      blocks.push({
        type: "table",
        sheet: "الأسابيع",
        cols: [
          { header: "الأسبوع", kind: "text" },
          { header: "أيام الحضور", kind: "count" },
          { header: "أجر الأيام", kind: "money" },
          { header: "إضافي", kind: "plus" },
          { header: "مكافآت", kind: "plus" },
          { header: "خصومات", kind: "deduct" },
          { header: "سلف", kind: "deduct" },
          { header: "المستحق", kind: "final" },
        ],
        rows: salary.weeks.map((w) => [`${dm(w.start)} ← ${dm(w.end)}`, w.presentDays, w.pay, w.overtime, w.bonuses, w.deductions, w.advances, w.total]),
        totals: ["الإجمالي", sum(salary.weeks, (w) => w.presentDays), sum(salary.weeks, (w) => w.pay), sum(salary.weeks, (w) => w.overtime), sum(salary.weeks, (w) => w.bonuses), sum(salary.weeks, (w) => w.deductions), sum(salary.weeks, (w) => w.advances), sum(salary.weeks, (w) => w.total)],
      });
    }

    // الخصومات والسلف والمكافآت والأقساط - deductions, advances, bonuses, installments
    const items = salary.adjustments;
    blocks.push({ type: "heading", title: "الخصومات والسلف والأقساط والمكافآت" });
    blocks.push(
      items.length
        ? {
            type: "table",
            sheet: "البنود",
            cols: [
              { header: "التاريخ", kind: "text" },
              { header: "البند", kind: "text" },
              { header: "السبب / التفاصيل", kind: "text" },
              { header: "إضافة", kind: "plus" },
              { header: "خصم", kind: "deduct" },
            ],
            rows: items.map((a) => [
              formatDayName(a.date),
              a.label,
              [a.reason, a.detail, a.remaining ? `باقي ${a.remaining.amount.toLocaleString("en-US")} ج.م (${a.remaining.months} شهر)` : null].filter(Boolean).join(" — ") || "—",
              a.sign > 0 ? a.amount : null,
              a.sign < 0 ? a.amount : null,
            ]),
            totals: ["الإجمالي", null, null, sum(items, (a) => (a.sign > 0 ? a.amount : 0)), sum(items, (a) => (a.sign < 0 ? a.amount : 0))],
          }
        : { type: "list", title: "", items: [], empty: "مفيش بنود الشهر ده", excel: false }
    );
    if (salary.loans.length) {
      blocks.push({ type: "heading", title: "السلف والقروض المفتوحة (مواعيد الاستحقاق)" });
      blocks.push({
        type: "table",
        sheet: "السلف والقروض",
        cols: [
          { header: "البند", kind: "text" },
          { header: "تاريخ الصرف", kind: "text" },
          { header: "المبلغ", kind: "money" },
          { header: "الباقي", kind: "deduct" },
          { header: "الاستحقاق", kind: "text" },
        ],
        rows: salary.loans.map((l) => [l.label, formatDayName(l.date), l.amount, l.remaining, l.text]),
      });
    }

    // ملخص المرتب (نفس أرقام لوحة المرتب) - the salary breakdown (same numbers as the salary panel)
    const rows: Extract<ReportBlock, { type: "breakdown" }>["rows"] = daily
      ? [
          { label: "قيمة اليوم (اليومية)", value: salary.dailyRate, sign: "", unit: "ج.م / يوم" },
          { label: "أيام الحضور", value: salary.presentDays, sign: "" },
          { label: "أيام الغياب", value: salary.absentDays, sign: "" },
          { label: "أجر الأيام (الأيام × اليومية)", value: money(salary.presentDays * salary.dailyRate), sign: "" },
          { label: "الخصومات", value: money(salary.deductions - salary.advanceTotal), sign: "−" },
          { label: "السلف", value: salary.advanceTotal, sign: "−" },
          { label: "المكافآت", value: salary.bonuses, sign: "+" },
          { label: "الإضافي (بيتقبض كاش لوحده)", value: salary.overtime.total, sign: "+" },
          { label: "الإجمالي مع الإضافي", value: salary.totalWithOvertime, sign: "" },
        ]
      : [
          { label: "الأجر الشامل", value: salary.total, sign: "" },
          { label: "قيمة اليوم (الشامل ÷ 30)", value: salary.perDay, sign: "", unit: "ج.م / يوم" },
          { label: "أيام الحضور", value: salary.presentDays, sign: "" },
          { label: "أيام الغياب", value: salary.absentDays, sign: "" },
          { label: "خصم الغياب", value: salary.absence, sign: "−" },
          { label: "الخصومات", value: salary.deductions, sign: "−" },
          { label: "السلف", value: salary.advanceTotal, sign: "−" },
          { label: "الأقساط", value: salary.installments, sign: "−" },
          { label: "المكافآت", value: salary.bonuses, sign: "+" },
          { label: `بدل الجمعة (${salary.friday.days} يوم)`, value: salary.friday.amount, sign: "+" },
          { label: "الإضافي (بيتقبض كاش لوحده)", value: salary.overtime.total, sign: "+" },
          { label: "الإجمالي مع الإضافي", value: salary.totalWithOvertime, sign: "" },
        ];
    blocks.push({
      type: "breakdown",
      title: "💰 ملخص المرتب",
      rows,
      final: { label: month === today.slice(0, 7) ? `المرتب النهائي (لحد ${dm(asOf)})` : "المرتب النهائي", value: salary.earned },
    });
  } else {
    blocks.push({ type: "breakdown", title: "💰 ملخص المرتب", rows: [], final: null, empty: daily ? "اليومية مش متسجلة" : "المرتب مش متسجل في السيستم" });
  }

  const stats: ReportStat[] = [
    { label: "أيام الحضور", value: person.presentDays, tone: "green" },
    { label: "أيام الغياب", value: person.absentDays, tone: "red" },
    { label: "إجازة", value: person.leaveDays, tone: "gray" },
    { label: "جمع اشتغلها", value: fridays, tone: "blue" },
    { label: "نص يوم", value: halves, tone: "amber" },
    ...(salary && salary.kind !== "none"
      ? [
          { label: "ساعات الإضافي", value: salary.overtime.hours, tone: "blue" as Tone },
          { label: "المرتب النهائي", value: salary.earned, unit: "ج.م", tone: "orange" as Tone },
        ]
      : []),
  ];
  return {
    kind: "employee",
    title: `ملف موظف — ${person.name}`,
    range: `شهر ${monthLabel(month)}${month === today.slice(0, 7) ? ` (لحد ${dayName(asOf)} ${dmy(asOf)})` : ""}`,
    issued: issued(),
    fileName: `ملف-${person.name}-${monthLabel(month)}`,
    orientation: "portrait",
    stats,
    blocks,
  };
}

// ===== الدخول - the entry point =====
export async function buildReport(kind: string, params: URLSearchParams): Promise<HrReport> {
  switch (kind) {
    case "day":
      return dayReport(params.get("date"));
    case "overtime":
      return overtimeReport(params.get("week"));
    case "daily":
      return dailyReport(params.get("week"));
    case "salaries":
      return salariesReport(params.get("month"));
    case "employee":
      return employeeReport(params.get("employee"), params.get("month"));
    default:
      throw new ReportNotFoundError(`unknown report ${kind}`);
  }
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
