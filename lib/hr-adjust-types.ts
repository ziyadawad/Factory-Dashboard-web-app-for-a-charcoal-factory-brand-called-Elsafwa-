// ⏱️ الإضافي والخصم: شكل الداتا. الأصل مستند Salary Adjustment معتمد في ERPNext، والأعمال / السبب في Neon بكود المستند
// Overtime and deductions: the data's shape. The source is a submitted ERPNext Salary Adjustment; the tasks / reason sit in Neon by its name
export const ADJUST_API = "/api/hr/adjustments";
export const CUTS = [
  { id: "ربع يوم", title: "ربع يوم", days: 0.25 },
  { id: "نص يوم", title: "نص يوم", days: 0.5 },
  { id: "يوم", title: "يوم", days: 1 },
  { id: "مبلغ ثابت", title: "مبلغ", days: 0 },
] as const;
export type CutType = (typeof CUTS)[number]["id"];
export interface AdjustEntry {
  doc: string;
  emp: string;
  name: string;
  kind: "over" | "cut";
  date: string;
  hours: number;
  rate: number;
  amount: number; // الخصم بالأيام = 0، وقيمته بتتحسب من المرتب - a deduction in days is 0: its value comes from the salary
  cut: string; // ربع يوم / نص يوم / …
  days: number;
  value?: number; // قيمة خصم الأيام من المرتب، للي بيشوف المرتبات بس - a day deduction's worth, only for those who see the salaries
  note: string; // الأعمال المكلف بها / السبب - the tasks / the reason
  by: string;
  repeated?: true; // متسجل مرتين بنفس كل حاجة، والمرتب بيحسبه مرة - an exact copy; the salary counts it once
}
export interface AdjustPayload {
  from: string;
  to: string;
  entries: AdjustEntry[];
  rates: Record<string, number>; // آخر سعر ساعة لكل موظف - each employee's last hour rate
}
export interface AdjustItem { emp: string; hours?: number | string; rate?: number | string; amount?: number | string }
export interface AdjustResult { emp: string; name: string; doc?: string; error?: string }
// أسبوع القبض: السبت ← الجمعة - the pay week: Saturday → Friday
export const weekOf = (day: string) => {
  const at = Date.parse(`${day}T00:00:00Z`);
  const start = at - ((new Date(at).getUTCDay() + 1) % 7) * 86_400_000;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { start: iso(start), end: iso(start + 6 * 86_400_000) };
};
export const sumOver = (list: AdjustEntry[]) => Math.round(list.filter((e) => e.kind === "over" && !e.repeated).reduce((s, e) => s + e.amount, 0) * 100) / 100;
// إجمالي الخصم: الفلوس المعروفة، واللي مالوش قيمة بأيامه - the deductions' total: the known money, and the days of those with no value
export function cutTotal(list: AdjustEntry[]): { money: number; days: number } {
  const cuts = list.filter((e) => e.kind === "cut" && !e.repeated);
  const worth = (e: AdjustEntry) => e.amount || e.value || 0;
  return { money: Math.round(cuts.reduce((s, e) => s + worth(e), 0) * 100) / 100, days: cuts.reduce((s, e) => s + (worth(e) ? 0 : e.days), 0) };
}
export const cutLabel = (e: AdjustEntry) => CUTS.find((c) => c.id === e.cut)?.title ?? (e.cut || "خصم");
