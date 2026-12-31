// ✏️ مين عدّل حضور مين وإمتى (Neon). الحالة نفسها دايما من سجل Attendance المعتمد في ERPNext: السطر هنا بيقول بس إن السجل ده
// يدوي (فبيكسب البصمة). لو السجل اتلغى في ERPNext السطر ده ملوش أي أثر
// Who changed whose attendance and when (Neon). The status itself always comes from the submitted ERPNext Attendance: a row here
// only says that record is manual (so it beats the fingerprint). Once that record is cancelled in ERPNext, the row has no effect
import { basketDatabaseUrl } from "./customer-store";
import { erpPost } from "./erp";
import { stateOfErp, type ManualMark, type MarkState } from "./attendance-marks";
import { neon } from "./neon-db";

const PREFIX = /^[a-z_]{2,30}$/.test(process.env.HR_DAILY_PREFIX ?? "") ? process.env.HR_DAILY_PREFIX! : "hr";
export const MANUAL = `${PREFIX}_manual`;
export const BUSY = `${PREFIX}_manual_busy`;
let ready: Promise<unknown> | null = null;
export async function manualDb(text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  const sql = neon(url);
  ready ??= (async () => {
    await sql.query(`CREATE TABLE IF NOT EXISTS ${MANUAL} (day text NOT NULL, emp text NOT NULL, from_state text NOT NULL, to_state text NOT NULL, reason text NOT NULL DEFAULT '', doc text NOT NULL, prev jsonb, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (day, emp))`, []);
    // خصم «ربع يوم» بتاع السطر ده في ERPNext - the row's quarter-day deduction in ERPNext
    await sql.query(`ALTER TABLE ${MANUAL} ADD COLUMN IF NOT EXISTS cut text`, []);
    await sql.query(`CREATE TABLE IF NOT EXISTS ${BUSY} (key text PRIMARY KEY, was jsonb, at timestamptz NOT NULL DEFAULT now())`, []);
  })().catch((e) => ((ready = null), Promise.reject(e)));
  await ready;
  return (await sql.query(text, params)) as Record<string, unknown>[];
}

// اللي لسه معتمد منهم في ERPNext: خصم اتلغى من «الإضافي والخصم» أو من ERPNext = اليوم بقى حاضر عادي
// Which are still submitted in ERPNext: a deduction cancelled on its own page or in ERPNext = the day is a plain present one
export async function liveCuts(docs: string[]): Promise<Set<string>> {
  if (!docs.length) return new Set();
  const { message } = await erpPost<{ message: { name: string }[] | null }>("/api/method/frappe.client.get_list", { doctype: "Salary Adjustment", filters: [["name", "in", docs], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 0 });
  return new Set((message ?? []).map((d) => d.name));
}
export const stateWith = (status: string, to: unknown, cutAlive: boolean): MarkState => (to === "quarter" && cutAlive && stateOfErp(status) === "present" ? "quarter" : stateOfErp(status));

export interface ManualRow extends ManualMark { doc: string; cut: string | null }
const rowOf = (r: Record<string, unknown>): ManualRow => ({ from: String(r.from_state) as MarkState, to: String(r.to_state) as MarkState, by: String(r.made_by), at: new Date(r.at as string).toISOString(), reason: String(r.reason ?? ""), doc: String(r.doc), cut: r.cut ? String(r.cut) : null });
type ErpRow = { name?: string; amended_from?: string | null; employee: string; status: string };
// سطور السجلات + «يدوي» على اللي السجل بتاعه لسه معتمد (أو اتعدل في ERPNext من نفس السجل: الحالة الجديدة بتاعته)
// The records + "manual" on those whose record is still submitted (or was amended in ERPNext from it: then its new status)
export async function tagManual<T extends ErpRow>(rows: T[], from: string, to: string, dayOf: (row: T) => string): Promise<(T & { manual?: ManualMark })[]> {
  const marks = await manualDb(`SELECT day, emp, from_state, to_state, reason, doc, cut, made_by, at FROM ${MANUAL} WHERE day >= $1 AND day <= $2`, [from, to]);
  if (!marks.length) return rows;
  const by = new Map(marks.map((m) => [`${m.emp}|${m.day}`, rowOf(m)]));
  const cuts = marks.flatMap((m) => (m.to_state === "quarter" && m.cut ? [String(m.cut)] : []));
  const alive = await liveCuts(cuts).catch((e) => (console.error("[attendance] cuts:", e instanceof Error ? e.message : e), new Set(cuts)));
  return rows.map((r) => {
    const m = by.get(`${r.employee}|${dayOf(r)}`);
    if (!m || !r.name || (m.doc !== r.name && m.doc !== r.amended_from)) return r;
    const { doc, cut, ...mark } = m;
    void doc;
    return { ...r, manual: { ...mark, to: stateWith(r.status, m.to, !!cut && alive.has(cut)) } };
  });
}
