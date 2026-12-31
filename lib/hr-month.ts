// 📅 حضور وغياب الشهر: كل موظف × كل أيام الشهر، من نفس حساب لوحة الحضور (البصمة + Attendance)، بالأقسام
// The month's attendance: every employee × every day, from the attendance panel's own calculation (punches + Attendance), by section
import { dashboardConfig } from "@/config/dashboard.config";
import { attendanceDetails } from "./attendance-details";
import { erpToday } from "./erp";
import type { HrMonth, HrMonthCell } from "./hr-month-types";
import type { AttendanceSectionKey } from "./data-source";
import type { EmployeeDay } from "./types";

const cellOf = (d: EmployeeDay): HrMonthCell => {
  if (d.quarter) return "q";
  if (d.fridayWork) return d.fridayWork === 0.5 ? "h" : "p";
  if (d.status === "present") return d.half ? "h" : "p";
  if (d.status === "absent") return "a";
  if (d.status === "leave") return "l";
  return d.status === "none" || d.status === "future" ? "" : "o"; // قبل التعيين / لسه مجاش: فاضي - before joining / not yet: blank
};
export async function hrMonth(raw: string | null): Promise<HrMonth> {
  const today = erpToday();
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) && raw <= today.slice(0, 7) ? raw : today.slice(0, 7);
  const keys = Object.keys(dashboardConfig.attendance.sections) as AttendanceSectionKey[];
  const days = Array.from({ length: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const all = await Promise.all(keys.map(async (key) => ({ key, details: await attendanceDetails(key, month) })));
  const sections = all.map(({ key, details }) => ({
    label: dashboardConfig.attendance.sections[key].label,
    people: details.people
      .map((p) => {
        const by = new Map(p.days.map((d) => [d.date, cellOf(d)]));
        const cells = days.map((d) => by.get(d) ?? "");
        return { id: p.id, code: p.code, name: p.name, cells, present: cells.reduce((s, c) => s + (c === "p" || c === "q" ? 1 : c === "h" ? 0.5 : 0), 0), absent: cells.filter((c) => c === "a").length };
      })
      .filter((p) => p.cells.some(Boolean))
      .sort((a, b) => (a.code ?? "zz").localeCompare(b.code ?? "zz", "en", { numeric: true }) || a.name.localeCompare(b.name, "ar")),
  })).filter((s) => s.people.length > 0);
  return { month, today, start: all[0]?.details.trackingStartDate ?? days[0], days, sections };
}
