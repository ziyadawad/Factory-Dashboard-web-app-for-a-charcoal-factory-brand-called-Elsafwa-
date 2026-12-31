// 💰 كشف المرتبات: شكل الداتا والمجاميع (نفسها للورقة والإكسيل). من غير import سيرفر
// The payroll sheet: the data's shape and its totals (one for the paper and the Excel). No server imports
export const PAYROLL_API = "/api/salaries/payroll";
export interface PayRow {
  id: string;
  name: string;
  title: string;
  kind: "monthly" | "daily" | "none"; // none = المرتب مش متسجل في السيستم - no salary recorded
  base: number; // الشامل، أو اليومية لعامل اليومية - the salary, or the day rate of a daily worker
  present: number;
  absent: number;
  absence: number;
  friday: number;
  cuts: number; // خصومات، من غير السلف - deductions, without the advances
  quarters: number; // كام خصم «ربع يوم» جوه الخصومات - how many quarter-day deductions are inside cuts
  installments: number;
  advances: number;
  bonuses: number;
  net: number; // = «المرتب حتى الآن» في صفحة الموظف - the employee page's "المرتب حتى الآن"
  overtime: number; // إضافي الأسبوع اللي لسه ما اتقبضش بس - only the current unpaid week's overtime
  total: number;
}
export interface PaySection { id: string; label: string; rows: PayRow[] }
export interface Payroll {
  month: string;
  until: string; // آخر يوم محسوب - the last counted day
  live: boolean; // آخر يوم = النهارده، ولسه مخلصش - the last day is today, still running
  days: number; // الأيام المحسوبة من 30 - the counted days out of 30
  full: boolean; // الشهر كمل: الصافي من الأساسي كله - the month is complete: the net starts from the whole base
  week: { start: string; end: string } | null; // أسبوع الإضافي المفتوح جوه الشهر - the open overtime week inside the month
  sections: PaySection[];
}
const r2 = (n: number) => Math.round(n * 100) / 100;
export const PAY_SUMS = ["base", "present", "absent", "absence", "friday", "cuts", "quarters", "installments", "advances", "bonuses", "net", "overtime", "total"] as const;
export type PaySums = Record<(typeof PAY_SUMS)[number], number>;
// الأساسي بيتجمع للشهريين بس (اليومية سعر يوم مش مرتب) - the base adds up for monthly staff only (a day rate is no salary)
export const paySums = (rows: PayRow[]): PaySums =>
  Object.fromEntries(PAY_SUMS.map((k) => [k, r2(rows.reduce((s, r) => s + (k === "base" && r.kind !== "monthly" ? 0 : r[k]), 0))])) as PaySums;
