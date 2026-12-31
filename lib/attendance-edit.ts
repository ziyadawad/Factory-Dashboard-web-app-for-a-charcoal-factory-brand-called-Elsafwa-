// ✏️ تغيير حالة موظف في يوم بضغطة: سجل Attendance معتمد في ERPNext. فيه سجل = إلغاء + نسخة بالحالة الجديدة، ولو النسخة فشلت
// بيرجع بحالته القديمة. البصمات (Employee Checkin) مبتتلمسش خالص
// One-tap status of an employee on a day: a submitted ERPNext Attendance. An existing record is cancelled and amended with the new
// status, and if that fails it comes back with its old one. The fingerprint (Employee Checkin) is never touched
import { dashboardConfig } from "@/config/dashboard.config";
import { BUSY, liveCuts, MANUAL, manualDb, stateWith } from "./attendance-manual";
import { markName, MARK_STATES, stateOfErp, UNDO_MS, type ManualMark, type MarkState } from "./attendance-marks";
import { cairoToday, isDay } from "./cairo-day";
import { bioSection } from "./data-source";
import { erpAttendance, erpAttendanceCancel, erpGet, erpGetRaw, erpOutcomeUnknown } from "./erp";
import { arabicErpError } from "./erp-amend-safe";
import { AdjustError, cancelAdjustment, quarterCut } from "./hr-adjust";

export class MarkError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
type Doc = Record<string, unknown>;
type Row = { name: string; status: string; docstatus: number; amended_from: string | null };
type Prev = { status: string | null; leave: string | null; manual: Doc | null; cut?: boolean };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const list = async <T,>(doctype: string, fields: string[], filters: unknown[], order = "creation desc") =>
  (await erpGet<{ data: T[] }>(`/api/resource/${encodeURIComponent(doctype)}`, { fields: JSON.stringify(fields), filters: JSON.stringify(filters), order_by: order, limit_page_length: 0 })).data;
const recordsOf = (emp: string, day: string) => list<Row>("Attendance", ["name", "status", "docstatus", "amended_from"], [["employee", "=", emp], ["attendance_date", "=", day], ["docstatus", "!=", 2]]);

const KEEP = ["employee", "company", "attendance_date", "department", "shift", "in_time", "out_time", "working_hours", "late_entry", "early_exit"];
const bodyOf = (base: Doc, status: string, leave?: string | null): Doc => ({
  ...Object.fromEntries(KEEP.filter((f) => base[f] !== undefined && base[f] !== null && base[f] !== "").map((f) => [f, base[f]])),
  naming_series: "HR-ATT-.YYYY.-",
  status,
  ...(status === "On Leave" ? { leave_type: leave || dashboardConfig.attendance.manualLeaveType } : {}),
  ...(status === "Half Day" ? { half_day_status: "Absent", ...(leave ? { leave_type: leave } : {}) } : {}),
  docstatus: 1,
});
// سجل جديد، ولو الرد ضاع بندوّر عليه الأول فعمره ما يتعمل مرتين - a new record; a lost answer is looked up first, so it is never made twice
async function place(body: Doc): Promise<string> {
  for (let i = 1; ; i++) {
    try {
      return (await erpAttendance(body)).name;
    } catch (e) {
      const busy = /deadlock|lock wait|QueryTimeout/i.test(String(e));
      if (!erpOutcomeUnknown(e) && !busy) throw e;
      await pause(500 * i);
      const made = (await recordsOf(String(body.employee), String(body.attendance_date))).find((r) => Number(r.docstatus) === 1);
      if (made) return made.name;
      if (i >= 3) throw e;
    }
  }
}
async function cancel(name: string): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await erpAttendanceCancel(name);
    } catch (e) {
      if (!erpOutcomeUnknown(e) && !/no answer|request failed|HTTP 5|HTTP 429|deadlock|lock wait/i.test(String(e))) throw e;
      await pause(500 * i);
      const [now] = await list<Row>("Attendance", ["name", "status", "docstatus", "amended_from"], [["name", "=", name]]);
      if (Number(now?.docstatus) === 2) return; // اتلغى فعلا والرد ضاع - it was cancelled; the answer got lost
      if (i >= 3) throw e;
    }
  }
}
// نسخة من السجل الملغي. ERPNext رفض الـ amend نفسه = سجل جديد عادي، عشان اليوم عمره ما يفضل من غير سجل
// A copy of the cancelled record. If ERPNext refuses the amend itself = a plain new record, so the day is never left without one
async function amend(body: Doc, from: string): Promise<string> {
  try {
    return await place({ ...body, amended_from: from });
  } catch (e) {
    if (!/amend/i.test(String(e)) && !/HTTP 403/.test(String(e))) throw e;
    return place(body);
  }
}
// إلغاء + نسخة. النسخة اترفضت = القديم بيرجع بحالته - cancel + amend; a refused copy = the old one comes back with its status
async function replace(name: string, status: string, leave: string | null, key: string): Promise<string> {
  const old = await erpGetRaw("Attendance", name);
  await manualDb(`UPDATE ${BUSY} SET was = $2::jsonb WHERE key = $1`, [key, JSON.stringify({ name, ...bodyOf(old, String(old.status), old.leave_type as string | null) })]);
  await cancel(name);
  try {
    return await amend(bodyOf(old, status, leave), name);
  } catch (e) {
    await amend(bodyOf(old, String(old.status), old.leave_type as string | null), name);
    throw e;
  }
}

// قفل على الموظف واليوم. وقف في النص (السيرفر وقع بين الإلغاء والنسخة) = السجل القديم بيرجع الأول
// A lock on the employee and day. If one stopped half-way (the server died between cancel and copy) the old record comes back first
async function heal(): Promise<void> {
  const stuck = await manualDb(`UPDATE ${BUSY} SET at = now() WHERE at < now() - interval '2 minutes' RETURNING key, was`);
  for (const s of stuck) {
    const was = s.was as (Doc & { name: string }) | null;
    if (was) {
      const { name, ...body } = was;
      const alive = await recordsOf(String(body.employee), String(body.attendance_date));
      if (!alive.length) await amend(body, name);
    }
    await manualDb(`DELETE FROM ${BUSY} WHERE key = $1`, [s.key]);
  }
}
async function locked<T>(emp: string, day: string, work: (key: string) => Promise<T>): Promise<T> {
  await heal().catch((e) => console.error("[attendance] heal:", e instanceof Error ? e.message : e));
  const key = `${day}|${emp}`;
  const got = await manualDb(`INSERT INTO ${BUSY} (key) VALUES ($1) ON CONFLICT (key) DO NOTHING RETURNING key`, [key]);
  if (!got.length) throw new MarkError("الاسم ده بيتعدل دلوقتي — جرب تاني بعد ثواني", 409);
  // فشل وسجل اليوم مش موجود: القفل بيفضل عشان heal يرجّعه - failed with the record gone: the lock stays so heal restores it
  let release = true;
  try {
    return await work(key);
  } catch (e) {
    const [b] = await manualDb(`SELECT was FROM ${BUSY} WHERE key = $1`, [key]).catch(() => [{ was: true }]);
    if (b?.was) release = await recordsOf(emp, day).then((r) => r.length > 0, () => false);
    throw e;
  } finally {
    if (release) await manualDb(`DELETE FROM ${BUSY} WHERE key = $1`, [key]).catch(() => undefined);
  }
}

export interface Marked { id: string; name: string; day: string; doc: string | null; from: MarkState; to: MarkState; mark: ManualMark | null; summary: string; cuts?: string[] }
const failed = (e: unknown) => (e instanceof MarkError ? e : e instanceof AdjustError ? new MarkError(e.message, e.status) : new MarkError(arabicErpError(e), 502));

// 🕐 خصم «ربع يوم» قبل الحضور نفسه: لو ERPNext رفضه مفيش حاجة اتغيرت، ولو الحضور هو اللي فشل back بترجّع الخصم زي ما كان
// The quarter-day deduction goes before the attendance itself: a refusal changes nothing, and if the attendance then fails, back()
// puts the deduction as it was
interface CutStep { cut: string | null; touched: string[]; back: () => Promise<void> }
async function moveCut(emp: string, day: string, have: string | null, want: { reason: string; by: string } | null, old: { reason: string; by: string }): Promise<CutStep> {
  if (!!have === !!want) return { cut: have, touched: [], back: async () => undefined };
  try {
    if (want) {
      const made = await quarterCut(emp, day, want.reason, want.by);
      return { cut: made, touched: [made], back: async () => void (await cancelAdjustment(made)) };
    }
    await cancelAdjustment(have);
    return { cut: null, touched: [have!], back: async () => void (await manualDb(`UPDATE ${MANUAL} SET cut = $3 WHERE day = $1 AND emp = $2`, [day, emp, await quarterCut(emp, day, old.reason, old.by)])) };
  } catch (e) {
    throw failed(e);
  }
}
// الحضور فشل بعد الخصم: بيرجع، ولو حتى ده فشل بيتقال بالظبط إيه اللي ناقص - the attendance failed after the deduction: restore it, or say exactly what is off
async function restoreCut(step: CutStep, error: unknown): Promise<never> {
  const main = failed(error);
  try {
    await step.back();
  } catch (e) {
    throw new MarkError(`${main.message} — و${step.cut ? "خصم الربع يوم لسه متسجل: الغيه" : "خصم الربع يوم اتلغى ومرجعش: سجله"} من «الإضافي والخصم» (${failed(e).message})`, 502);
  }
  throw main;
}

export async function setMark(input: Record<string, unknown>, by: string): Promise<Marked> {
  const want = MARK_STATES.find((m) => m.id === input.status);
  const emp = typeof input.id === "string" ? input.id.trim() : "";
  const day = input.day;
  if (!want || !emp || emp.length > 140) throw new MarkError("الطلب ناقص");
  const cfg = dashboardConfig.attendance;
  if (!isDay(day) || day > cairoToday()) throw new MarkError("اليوم غلط");
  if (day < cfg.trackingStartDate) throw new MarkError(`الحضور بيتحسب من ${cfg.trackingStartDate}`);
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const [e] = await list<{ name: string; employee_name: string; status: string; company: string; department: string | null; date_of_joining: string | null; bio: string | null }>("Employee", ["name", "employee_name", "status", "company", "department", "date_of_joining", "bio"], [["name", "=", emp]]);
  if (!e || cfg.excludedEmployees.includes(emp)) throw new MarkError("الموظف مش موجود", 404);
  if (e.status !== "Active") throw new MarkError("الموظف ده موقوف في ERPNext", 409);
  if (e.date_of_joining && day < e.date_of_joining) throw new MarkError("اليوم ده قبل تاريخ تعيينه");
  const name = String(e.employee_name || emp).replace(/\s+/g, " ").trim();
  return locked(emp, day, async (key) => {
    const [records, punches, [row]] = await Promise.all([
      recordsOf(emp, day),
      list<{ time: string }>("Employee Checkin", ["time"], [["employee", "=", emp], ["time", ">=", `${day} 00:00:00`], ["time", "<=", `${day} 23:59:59`]], "time asc"),
      manualDb(`SELECT from_state, to_state, reason, doc, cut, made_by, at FROM ${MANUAL} WHERE day = $1 AND emp = $2`, [day, emp]),
    ]);
    const live = records.filter((r) => Number(r.docstatus) === 1);
    if (records.length > live.length) throw new MarkError("فيه سجل حضور مسودة لليوم ده في ERPNext — اعتمده أو امسحه الأول", 409);
    if (live.length > 1) throw new MarkError("فيه أكتر من سجل حضور لليوم ده في ERPNext — سيب واحد بس وجرب تاني", 409);
    const now = live[0];
    const manual = row && now && (row.doc === now.name || row.doc === now.amended_from) ? row : null;
    const had = row?.cut && (await liveCuts([String(row.cut)])).size ? String(row.cut) : null;
    const outside = cfg.outsideBiometric[emp] ?? (bioSection(e.bio) === "outside" ? "default_present" : null);
    // بصمة واحدة الصبح في يوم فات = نص يوم في التقارير - one early punch on a past day counts as half a day in the reports
    const oneEarly = cfg.halfDay.enabled && !outside && day < cairoToday() && punches.length === 1 && String(punches[0].time).slice(11, 16) < cfg.halfDay.singlePunchBefore;
    const from: MarkState = manual ? stateWith(now.status, manual.to_state, !!had) : now?.status === "Half Day" || oneEarly ? "half" : punches.length || outside === "fixed" ? "present" : now ? stateOfErp(now.status) : outside ? "present" : "absent";
    if (from === want.id) throw new MarkError(`${name} متسجل ${want.name} خلاص`, 409);
    let doc = now?.name ?? "";
    let leave: string | null = null;
    const step = await moveCut(emp, day, had, want.id === "quarter" ? { reason, by } : null, { reason: String(row?.reason ?? ""), by: String(row?.made_by ?? by) });
    try {
      if (now && now.status !== want.erp) {
        leave = ((await erpGetRaw("Attendance", now.name)).leave_type as string | null) ?? null;
        doc = await replace(now.name, want.erp, null, key);
      } else if (!now) doc = await place(bodyOf({ employee: emp, company: e.company, attendance_date: day, department: e.department }, want.erp));
    } catch (error) {
      return restoreCut(step, error);
    }
    const prev: Prev = { status: now?.status ?? null, leave, manual: manual ? { from: manual.from_state, to: manual.to_state, reason: manual.reason, by: manual.made_by, at: manual.at } : null, cut: from === "quarter" };
    const [saved] = await manualDb(
      `INSERT INTO ${MANUAL} (day, emp, from_state, to_state, reason, doc, prev, made_by, cut) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       ON CONFLICT (day, emp) DO UPDATE SET from_state = EXCLUDED.from_state, to_state = EXCLUDED.to_state, reason = EXCLUDED.reason, doc = EXCLUDED.doc, prev = EXCLUDED.prev, made_by = EXCLUDED.made_by, cut = EXCLUDED.cut, at = now() RETURNING at`,
      [day, emp, from, want.id, reason, doc, JSON.stringify(prev), by, step.cut]
    ).catch((e) => (step.cut && step.touched.length ? restoreCut(step, e) : Promise.reject(e)));
    // ERPNext ممكن يغيّر الحالة بنفسه (طلب إجازة معتمد) - ERPNext may change the status itself (an approved leave application)
    const kept = String((await erpGetRaw("Attendance", doc)).status);
    if (kept !== want.erp && step.cut) {
      await cancelAdjustment(step.cut).catch((e) => Promise.reject(failed(e)));
      await manualDb(`UPDATE ${MANUAL} SET cut = NULL WHERE day = $1 AND emp = $2`, [day, emp]);
    }
    if (kept !== want.erp) throw new MarkError(`ERPNext سجلها ${markName(stateOfErp(kept))} — غالبًا فيه طلب إجازة معتمد لليوم ده`, 409);
    return { id: emp, name, day, doc, from, to: want.id, mark: { from, to: want.id, by, at: new Date(saved.at as string).toISOString(), reason }, summary: `✏️ حضور ${name} (${day}): ${markName(from)} ← ${want.name}${reason ? ` — ${reason}` : ""}${step.touched.length ? (step.cut ? " (+ خصم ربع يوم)" : " (اتلغى خصم الربع يوم)") : ""}`, cuts: step.touched };
  });
}

// ↩️ تراجع خلال دقيقة: كل حاجة بترجع زي ما كانت بالظبط (مكانش فيه سجل = السجل بيتلغي) - undo within a minute: everything exactly as it was (no record before = the record is cancelled)
export async function undoMark(input: Record<string, unknown>, by: string): Promise<Marked> {
  const emp = String(input.id ?? "").trim();
  const day = String(input.day ?? "");
  if (!emp || !isDay(day)) throw new MarkError("الطلب ناقص");
  return locked(emp, day, async (key) => {
    const [row] = await manualDb(`SELECT from_state, to_state, reason, doc, cut, prev, made_by, at FROM ${MANUAL} WHERE day = $1 AND emp = $2`, [day, emp]);
    if (!row?.prev || row.made_by !== by || Date.now() - Date.parse(new Date(row.at as string).toISOString()) > UNDO_MS + 10_000) throw new MarkError("وقت التراجع عدّى — غيّر الحالة من الأول", 409);
    const live = (await recordsOf(emp, day)).filter((r) => Number(r.docstatus) === 1);
    if (live.length !== 1 || live[0].name !== row.doc) throw new MarkError("السجل اتغير في ERPNext — افتح الصفحة من جديد", 409);
    const prev = row.prev as Prev;
    let doc: string | null = live[0].name;
    const m = prev.manual;
    const had = row.cut && (await liveCuts([String(row.cut)])).size ? String(row.cut) : null;
    const step = await moveCut(emp, day, had, prev.cut && m ? { reason: String(m.reason ?? ""), by: String(m.by) } : null, { reason: String(row.reason), by });
    try {
      if (prev.status === null) {
        await cancel(live[0].name);
        doc = null;
      } else if (prev.status !== live[0].status) doc = await replace(live[0].name, prev.status, prev.leave, key);
    } catch (error) {
      return restoreCut(step, error);
    }
    if (m && doc) await manualDb(`UPDATE ${MANUAL} SET from_state = $3, to_state = $4, reason = $5, doc = $6, prev = NULL, made_by = $7, at = $8, cut = $9 WHERE day = $1 AND emp = $2`, [day, emp, m.from, m.to, m.reason, doc, m.by, m.at, step.cut]);
    else await manualDb(`DELETE FROM ${MANUAL} WHERE day = $1 AND emp = $2`, [day, emp]);
    const [e] = await list<{ employee_name: string }>("Employee", ["employee_name"], [["name", "=", emp]]);
    const [from, to] = [String(row.to_state) as MarkState, String(row.from_state) as MarkState];
    const name = String(e?.employee_name || emp).replace(/\s+/g, " ").trim();
    return { id: emp, name, day, doc: doc ?? live[0].name, from, to, mark: null, summary: `↩️ تراجع — حضور ${name} (${day}): ${markName(from)} ← ${markName(to)}`, cuts: step.touched };
  });
}
