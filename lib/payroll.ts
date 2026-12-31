// 💰 كشف المرتبات لشهر: كل الموظفين بالأقسام، من نفس حساب صفحة كل موظف (allSalaries). ممنوع تسجيل أي مبلغ في اللوج
// A month's payroll: everybody by section, from the very calculation of each employee's page (allSalaries). Never log any amount
import { erpPost, erpToday } from "./erp";
import { sheetPlaces } from "./hr-daily";
import { HR_SECTIONS } from "./hr-daily-types";
import { markedSection, sectionFromPage } from "./hr-sections";
import type { Payroll, PayRow } from "./payroll-types";
import { allSalaries } from "./salaries";

// ترتيب الكشف: قسم الكشف ← أقسام الشيت اللي جواه - the sheet's order: a payroll section → the HR sections in it
const GROUPS: { id: string; label: string; of: string[] }[] = [
  { id: "mgmt", label: "الإدارة", of: ["p_mgmt", "k_mgmt"] },
  { id: "workshop", label: "الورشة", of: ["p_workshop"] },
  { id: "operators", label: "الأوبراتور", of: ["p_operators"] },
  { id: "drivers", label: "السواقين", of: ["p_drivers"] },
  { id: "workers", label: "العمال", of: ["p_workers"] },
  { id: "buffet", label: "البوفيه والنظافة", of: ["p_buffet"] },
  { id: "packing", label: "التعبئة", of: ["k_workers"] },
  { id: "reps", label: "المناديب", of: ["k_reps"] },
  { id: "guards", label: "الغفر", of: ["p_guards"] },
  { id: "daily", label: "عمال اليومية", of: ["p_daily", "k_daily"] },
  { id: "outside", label: "خارج البصمة", of: [] },
];
const groupOf = (section: string | null) => GROUPS.find((g) => section && g.of.includes(section))?.id ?? "outside";
const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const r2 = (n: number) => Math.round(n * 100) / 100;
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);

export async function payroll(month: string | null): Promise<Payroll> {
  const [{ people, salaries }, places] = await Promise.all([allSalaries(month), sheetPlaces()]);
  const { message: employees } = await erpPost<{ message: { name: string; bio: string | null; designation: string | null; branch: string | null }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Employee", filters: [["name", "in", people.map((p) => p.id)]], fields: ["name", "bio", "designation", "branch"], limit_page_length: 0,
  });
  const erp = new Map(employees.map((e) => [e.name, e]));
  const pay = new Map(salaries.people.map((p) => [p.id, p]));
  const rows = people.flatMap((p) => {
    const s = pay.get(p.id);
    if (!s) return [];
    const e = erp.get(p.id);
    const place = places.get(p.id);
    // نفس أولوية صفحة الموظفين: السطر على الموظف، وبعدين الشيت، وبعدين كارت الحضور - the employees page's own priority
    const section = markedSection(e?.bio) ?? place?.section ?? sectionFromPage(p.page, e?.branch);
    const daily = s.kind === "daily";
    const row: PayRow = {
      id: p.id, name: p.name, title: place?.title || clean(e?.designation) || HR_SECTIONS.find((x) => x.id === section)?.job || "", kind: daily && !s.dailyRate ? "none" : s.kind,
      base: daily ? s.dailyRate : s.total, present: daily ? s.presentDays : p.presentDays, absent: s.absentDays, absence: s.absence, friday: s.friday.amount,
      // خصومات عامل اليومية فيها السلف، وهنا كل واحدة في عمودها - a daily worker's deductions include the advances; here each has its column
      cuts: daily ? r2(s.deductions - s.advanceTotal) : s.deductions,
      // المتسجل مرتين بنفس كل حاجة اتشال في المرتبات خلاص - exact copies are already dropped by the salaries
      quarters: s.adjustments.filter((a) => a.label === "خصم ربع يوم" && a.date.slice(0, 7) === salaries.month).length,
      installments: s.installments, advances: s.advanceTotal, bonuses: s.bonuses,
      net: s.earned, overtime: s.overtime.unpaid, total: s.kind === "none" || (daily && !s.dailyRate) ? s.overtime.unpaid : s.totalWithOvertime,
    };
    // لسه متعينش في الشهر ده: مش في الكشف - not hired yet in that month: not on the sheet
    if (!s.daysPassed && !row.net && !row.overtime) return [];
    return [{ row, group: groupOf(section), pos: (section?.startsWith("k_") ? 1000 : 0) + (place?.pos ?? 999), code: p.code ?? "zz" }];
  });
  rows.sort((a, b) => a.pos - b.pos || a.code.localeCompare(b.code, "en", { numeric: true }) || a.row.name.localeCompare(b.row.name, "ar"));
  return {
    month: salaries.month, until: salaries.today, live: salaries.today === erpToday(), days: Math.max(0, ...salaries.people.map((p) => p.daysPassed)), full: salaries.today === lastDay(salaries.month), week: salaries.unpaidWeek,
    sections: GROUPS.map((g) => ({ id: g.id, label: g.label, rows: rows.filter((r) => r.group === g.id).map((r) => r.row) })).filter((g) => g.rows.length),
  };
}
