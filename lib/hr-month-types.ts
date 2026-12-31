// q = ربع يوم: يوم حضور، والربع في الخصومات - q = a quarter day: a present day, its quarter is among the deductions
// p حضر · h نص يوم · a غاب · o إجازة / جمعة · "" لسه أو قبل التعيين - present · half day · absent · leave / day off · not yet or before joining
export type HrMonthCell = "p" | "h" | "q" | "a" | "l" | "o" | "";
export interface HrMonthPerson {
  id: string;
  code: string | null;
  name: string;
  cells: HrMonthCell[];
  present: number;
  absent: number;
}
export interface HrMonth {
  month: string;
  today: string;
  start: string; // أول يوم البصمة اتسجلت فيه - the first day punches were recorded
  days: string[];
  sections: { label: string; people: HrMonthPerson[] }[];
}
export const DAY_LETTER = ["ح", "ن", "ث", "ر", "خ", "ج", "س"];
export const letterOf = (day: string) => DAY_LETTER[new Date(`${day}T00:00:00Z`).getUTCDay()];
// حضور / غياب اليوم لمجموعة - a day's present / absent for a group
export const dayTotals = (people: HrMonthPerson[], i: number) => ({ present: people.filter((p) => p.cells[i] === "p" || p.cells[i] === "h" || p.cells[i] === "q").length, absent: people.filter((p) => p.cells[i] === "a").length });
