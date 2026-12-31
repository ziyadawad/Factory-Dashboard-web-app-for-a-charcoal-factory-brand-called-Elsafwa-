// ✏️ الحضور اليدوي: الأنواع والأسامي وحساب الكروت (من غير أي import من السيرفر) - manual attendance: types, names and the cards' maths (no server imports)
import type { Attendance, AttendanceGroup, PersonStatus } from "./types";

export const STATUS_API = "/api/attendance/status";
export type MarkState = "present" | "absent" | "leave" | "half" | "quarter";
export const MARK_STATES: { id: MarkState; icon: string; name: string; erp: string }[] = [
  { id: "present", icon: "✅", name: "حاضر", erp: "Present" },
  { id: "absent", icon: "❌", name: "غايب", erp: "Absent" },
  { id: "leave", icon: "🌙", name: "إجازة", erp: "On Leave" },
  { id: "half", icon: "⏰", name: "نص يوم", erp: "Half Day" },
  // ERPNext مفيهوش ربع يوم: حاضر + خصم «ربع يوم» (Salary Adjustment) - ERPNext has no quarter day: Present + a quarter-day deduction
  { id: "quarter", icon: "🕐", name: "ربع يوم", erp: "Present" },
];
export const markName = (s: MarkState) => MARK_STATES.find((m) => m.id === s)!.name;
export const personOf = (s: MarkState): PersonStatus => (s === "half" || s === "quarter" ? "present" : s);
export const partOf = (s: MarkState): { half?: true; quarter?: true } => (s === "half" ? { half: true } : s === "quarter" ? { quarter: true } : {});
export const stateOfErp = (status: string): MarkState => (status === "Absent" ? "absent" : status === "On Leave" ? "leave" : status === "Half Day" ? "half" : "present");

export interface ManualMark {
  from: MarkState;
  to: MarkState;
  by: string;
  at: string; // ISO
  reason: string;
}
export const UNDO_MS = 60_000;
const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
export const markText = (m: ManualMark) => `اتعدّل يدوي من ${markName(m.from)} ل${markName(m.to)} · ${m.by} · ${time(m.at)}${m.reason ? ` · ${m.reason}` : ""}`;

const ORDER: Record<PersonStatus, number> = { present: 0, leave: 1, absent: 2 };
const sum = (groups: { total: number; present: number; leave: number }[]) => ({
  total: groups.reduce((s, g) => s + g.total, 0),
  present: groups.reduce((s, g) => s + g.present, 0),
  leave: groups.reduce((s, g) => s + g.leave, 0),
});
// الاسم بيتنقل لقايمته والأعداد بتتحسب على طول قبل رد السيرفر - the name moves to its list and the counts update before the server answers
export function withMark(a: Attendance, id: string, mark: ManualMark): Attendance {
  const one = (g: AttendanceGroup): AttendanceGroup => {
    if (!g.people.some((p) => p.id === id)) return g;
    const people = g.people.map((p) => (p.id === id ? { id, name: p.name, status: personOf(mark.to), ...partOf(mark.to), manual: mark } : p)).sort((x, y) => ORDER[x.status] - ORDER[y.status]);
    return { ...g, people, present: people.filter((p) => p.status === "present").length, leave: people.filter((p) => p.status === "leave").length };
  };
  const f = a.workers.productionFactory;
  const groups = { production: one(f.groups.production), workshop: one(f.groups.workshop), operators: one(f.groups.operators) };
  const productionFactory = { ...f, groups, ...sum(Object.values(groups)) };
  const packing = one(a.workers.packing);
  const daily = one(a.workers.daily);
  const { total, present } = sum([productionFactory, packing, daily]);
  return { management: one(a.management), workers: { productionFactory, packing, daily, total, present }, drivers: one(a.drivers), reps: one(a.reps), guards: one(a.guards), outside: one(a.outside) };
}
