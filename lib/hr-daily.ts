// 👥 تقارير الـ HR: الأسامي والأقسام + الإضافي + اليومية + التصحيحات في Neon، والحضور لايف من بصمة ERPNext (نفس مصدر صفحة الحضور)
// The HR reports: the roster + overtime + daily workers + corrections in Neon, attendance live from ERPNext's fingerprint records (the
// attendance page's own source)
import { dashboardConfig } from "@/config/dashboard.config";
import { neon, type NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { cairoToday } from "./cairo-day";
import { adjustments } from "./hr-adjust";
import { erpGet } from "./erp";
import { bioSection, normalizeArabic, outsideStatus } from "./data-source";
import { weekdayOf } from "./attendance-details";
import { toEnglishDigits } from "./format";
import { setEmployeeSection } from "./employee-section";
import { markedSection } from "./hr-sections";
import { tagManual } from "./attendance-manual";
import { personOf, type ManualMark } from "./attendance-marks";
import { noCache } from "./no-cache";
import { HR_SECTIONS, type HrAuto, type HrDaily, type HrDayPayload, type HrDeviceUser, type HrMark, type HrOvertime, type HrPerson, type HrStatus } from "./hr-daily-types";

// التجارب بتستخدم جداول لوحدها - tests use their own tables
const PREFIX = /^[a-z_]{2,30}$/.test(process.env.HR_DAILY_PREFIX ?? "") ? process.env.HR_DAILY_PREFIX! : "hr";
const PEOPLE = `${PREFIX}_people`;
const DAYS = `${PREFIX}_days`;
const MARKS = `${PREFIX}_marks`;
const IGNORED = `${PREFIX}_ignored`;
const SCHEMA = [
  // from_day / to_day: اللي اتضاف أو اتشال النهارده مبيغيرش ورق الأيام اللي فاتت - adding / removing someone never changes earlier days
  `CREATE TABLE IF NOT EXISTS ${PEOPLE} (
     id serial PRIMARY KEY,
     section text NOT NULL,
     pos int NOT NULL DEFAULT 0,
     name text NOT NULL,
     title text NOT NULL DEFAULT '',
     emp text,
     rate numeric,
     rate_day text,
     from_day text,
     to_day text,
     made_by text NOT NULL DEFAULT '',
     at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS ${DAYS} (
     day text PRIMARY KEY,
     overtime jsonb NOT NULL DEFAULT '[]'::jsonb,
     daily jsonb NOT NULL DEFAULT '[]'::jsonb,
     rev int NOT NULL DEFAULT 1,
     made_by text NOT NULL DEFAULT '',
     at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS ${MARKS} (
     day text NOT NULL,
     person int NOT NULL,
     status text NOT NULL,
     t_in text,
     t_out text,
     reason text NOT NULL DEFAULT '',
     was jsonb NOT NULL,
     made_by text NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (day, person))`,
  `CREATE TABLE IF NOT EXISTS ${IGNORED} (
     emp text PRIMARY KEY,
     made_by text NOT NULL,
     at timestamptz NOT NULL DEFAULT now())`,
];
type Row = Record<string, unknown>;
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function q(text: string, params: unknown[] = []): Promise<Row[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  client ??= neon(url);
  const sql = client;
  ready ??= (async () => {
    for (const statement of SCHEMA) await sql.query(statement);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  await ready;
  return (await sql.query(text, params)) as Row[];
}

// ===== البصمة من ERPNext (قراية بس) - the fingerprint from ERPNext (read-only) =====
interface EmpRow { name: string; employee_name: string | null; attendance_device_id: string | null; status: string; bio?: string | null; designation?: string | null; relieving_date?: string | null }
interface DayRows {
  employees: Map<string, EmpRow>;
  punches: Map<string, { in: string; out: string | null }>;
  marked: Map<string, "present" | "leave" | "absent">;
  manual: Map<string, ManualMark>;
}
const list = async <T,>(doctype: string, fields: string[], filters: unknown[] = []) =>
  (await erpGet<{ data: T[] }>(`/api/resource/${doctype}`, { fields: JSON.stringify(fields), filters: JSON.stringify(filters), limit_page_length: 0 })).data;
const cleanName = (s: string | null | undefined) => toEnglishDigits(String(s ?? "")).replace(/\s+/g, " ").trim();
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const EMP_FIELDS = ["name", "employee_name", "attendance_device_id", "status", "bio", "designation", "relieving_date"];
async function loadDay(day: string): Promise<DayRows> {
  const [employees, checkins, records, leaves] = await Promise.all([
    list<EmpRow>("Employee", EMP_FIELDS),
    list<{ employee: string; time: string }>("Employee Checkin", ["employee", "time"], [["time", ">=", `${day} 00:00:00`], ["time", "<=", `${day} 23:59:59`]]),
    list<{ name: string; amended_from: string | null; employee: string; status: string }>("Attendance", ["name", "amended_from", "employee", "status"], [["attendance_date", "=", day], ["docstatus", "=", 1]]),
    list<{ employee: string }>("Leave Application", ["employee"], [["from_date", "<=", day], ["to_date", ">=", day], ["status", "=", "Approved"], ["docstatus", "=", 1]]).catch(() => []),
  ]);
  const attendance = await tagManual(records, day, day, () => day);
  const times = new Map<string, string[]>();
  for (const c of checkins) times.set(c.employee, [...(times.get(c.employee) ?? []), String(c.time).slice(11, 16)]);
  const punches = new Map<string, { in: string; out: string | null }>();
  for (const [emp, all] of Array.from(times)) {
    all.sort();
    const [first, last] = [all[0], all[all.length - 1]];
    // بصمتين ورا بعض في دقايق = نفس البصمة مش انصراف - two punches minutes apart are one punch, not a departure
    punches.set(emp, { in: first, out: minutes(last) - minutes(first) >= dashboardConfig.readyReports.hrMinStayMinutes ? last : null });
  }
  const marked: DayRows["marked"] = new Map();
  for (const a of attendance) {
    const s = ["Present", "Half Day", "Work From Home"].includes(a.status) ? "present" : a.status === "On Leave" ? "leave" : "absent";
    const have = marked.get(a.employee);
    if (have === "present" || (have === "leave" && s === "absent")) continue;
    marked.set(a.employee, s);
  }
  for (const l of leaves) if (marked.get(l.employee) !== "present") marked.set(l.employee, "leave");
  return { employees: new Map(employees.map((e) => [e.name, e])), punches, marked, manual: new Map(attendance.flatMap((a) => (a.manual ? [[a.employee, a.manual] as const] : []))) };
}
// كذا طلب مع بعض = قراية واحدة (20 ثانية) - requests at the same time = one read (20 s)
const cache = new Map<string, { at: number; rows: Promise<DayRows> }>();
function dayRows(day: string): Promise<DayRows> {
  const have = cache.get(day);
  if (have && !noCache(have.at) && Date.now() - have.at < 20_000) return have.rows;
  const rows = loadDay(day);
  cache.set(day, { at: Date.now(), rows });
  rows.catch(() => cache.delete(day));
  if (cache.size > 12) cache.delete(cache.keys().next().value as string);
  return rows;
}

// نفس قواعد صفحة الحضور: البصمة أصدق، بعدها سجل الحضور، «خارج البصمة» حاضر، والإجازة الأسبوعية مش غياب
// The attendance page's rules: a punch wins, then the Attendance record, "outside the biometric" is present, a weekly day off is no absence
function autoOf(emp: string | null, day: string, r: DayRows): { onDevice: boolean; code: string | null; auto: HrAuto } {
  const none: HrAuto = { status: "", in: null, out: null };
  const cfg = dashboardConfig.attendance;
  if (!emp) return { onDevice: false, code: null, auto: none };
  const e = r.employees.get(emp);
  const code = cleanName(e?.attendance_device_id) || null;
  const punch = r.punches.get(emp);
  const mark = r.marked.get(emp);
  const onDevice = !!punch || (!!code && !cfg.excludedEmployees.includes(emp));
  // ✏️ المتعدّل يدوي من صفحة الحضور هو النهائي - a manual change on the attendance page is final
  const byHand = r.manual.get(emp);
  if (byHand) return { onDevice, code, auto: { ...none, status: personOf(byHand.to), ...(personOf(byHand.to) === "present" && punch ? punch : {}), ...(byHand.to === "half" ? { half: true as const } : {}) } };
  if (punch) return { onDevice, code, auto: { status: "present", ...punch } };
  const mode = cfg.outsideBiometric[emp] ?? (bioSection(e?.bio) === "outside" ? "default_present" : null);
  const off = cfg.weeklyOff.includes(weekdayOf(day));
  let status: HrStatus = "";
  if (day < cfg.trackingStartDate) status = mark ?? "";
  else if (mark && mark !== "absent") status = mark;
  else if (off) status = "off";
  else if (mode) status = outsideStatus(mode, mark);
  else if (onDevice) status = "absent";
  return { onDevice: onDevice && !mode, code, auto: { ...none, status } };
}

// ===== 🔗 الشيت تابع لـ ERPNext - the sheet follows ERPNext =====
// السطر «قسم الحضور» على الموظف هو الأصل: قسم اتغير = بيتنقل، موظف متسجل جديد = بيتضاف، وساب الشغل = بيخرج من بعد آخر يوم.
// اللي HR شالوه من الشيت بإيدهم مبيرجعش لوحده. الاسم والترتيب بتوع الشيت بيفضلوا زي ما هما
// The employee's "قسم الحضور" line is the source: a changed section moves the row, a new marked employee is added, one who left drops
// out after the last day. Whoever HR removed from the sheet by hand never comes back by itself. The sheet's own names / order stay
async function followErp(employees: EmpRow[], by: string): Promise<void> {
  const day = today();
  const rows = await q(`SELECT DISTINCT ON (emp) id, emp, section, to_day FROM ${PEOPLE} WHERE emp IS NOT NULL ORDER BY emp, (to_day IS NULL) DESC, to_day DESC, id`);
  const byEmp = new Map(rows.map((r) => [String(r.emp), r]));
  for (const e of employees) {
    const row = byEmp.get(e.name);
    if (e.status !== "Active") {
      if (!row || row.to_day) continue;
      const after = new Date(Date.parse(`${e.relieving_date || day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      // إضافي مكتوب بعد كده؟ الاسم بيفضل لحد آخره - overtime typed later keeps the name until its last day
      await q(`UPDATE ${PEOPLE} SET to_day = greatest($2, (SELECT to_char(max(day)::date + 1, 'YYYY-MM-DD') FROM ${DAYS} WHERE overtime @> $3::jsonb)) WHERE id = $1`, [Number(row.id), after, JSON.stringify([{ person: Number(row.id) }])]);
      continue;
    }
    const section = markedSection(e.bio);
    if (!section) continue;
    if (row) {
      if (!row.to_day && row.section !== section) await q(`UPDATE ${PEOPLE} SET section = $2, pos = (SELECT coalesce(max(pos), 0) + 1 FROM ${PEOPLE} WHERE section = $2) WHERE id = $1`, [Number(row.id), section]);
    } else {
      const title = cleanName(e.designation).slice(0, 40) || HR_SECTIONS.find((s) => s.id === section)!.job;
      await q(
        `INSERT INTO ${PEOPLE} (section, pos, name, title, emp, from_day, made_by) SELECT $1, (SELECT coalesce(max(pos), 0) + 1 FROM ${PEOPLE} WHERE section = $1), $2, $3, $4, $5, $6
         WHERE NOT EXISTS (SELECT 1 FROM ${PEOPLE} WHERE emp = $4)`,
        [section, cleanName(e.employee_name).slice(0, 80) || e.name, title, e.name, day, by]
      );
    }
  }
}
export async function syncSheet(by: string): Promise<void> {
  cache.clear();
  await followErp(await list<EmpRow>("Employee", EMP_FIELDS), by);
}
// موظف ← قسمه في الشيت النهارده - employee → the sheet's section today
// ومعاه الوظيفة والترتيب (كشف المرتبات) - with the job title and the order (the payroll sheet)
export async function sheetPlaces(): Promise<Map<string, { section: string; title: string; pos: number }>> {
  const rows = await q(`SELECT emp, section, title, pos FROM ${PEOPLE} WHERE emp IS NOT NULL AND ${alive} ORDER BY id DESC`, [today()]);
  return new Map(rows.map((r) => [String(r.emp), { section: String(r.section), title: String(r.title), pos: Number(r.pos) }]));
}
export async function sheetSections(): Promise<Map<string, string>> {
  return new Map((await q(`SELECT emp, section FROM ${PEOPLE} WHERE emp IS NOT NULL AND ${alive} ORDER BY id DESC`, [today()])).map((r): [string, string] => [String(r.emp), String(r.section)]));
}
// الاسم / الوظيفة في الشيت بيتغيروا مع ERPNext لو كانوا نفسهم (اسم مكتوب بإيد HR بيفضل) - the sheet's name / title follow ERPNext only when they were the same
export async function renameInSheet(emp: string, was: { name: string; title: string }, now: { name: string; title: string }): Promise<void> {
  if (now.name !== was.name) await q(`UPDATE ${PEOPLE} SET name = $3 WHERE emp = $1 AND name = $2`, [emp, was.name.slice(0, 80), now.name.slice(0, 80)]);
  if (now.title !== was.title && now.title) await q(`UPDATE ${PEOPLE} SET title = $3 WHERE emp = $1 AND title = $2`, [emp, was.title.slice(0, 40), now.title.slice(0, 40)]);
}
export const reopenInSheet = (emp: string) => q(`UPDATE ${PEOPLE} SET to_day = NULL WHERE id = (SELECT id FROM ${PEOPLE} WHERE emp = $1 ORDER BY to_day DESC NULLS FIRST, id DESC LIMIT 1)`, [emp]);

// ===== القراية - reading =====
const today = () => cairoToday();
const alive = `(from_day IS NULL OR from_day <= $1) AND (to_day IS NULL OR to_day > $1)`;
export async function hrDay(day: string, canEdit: boolean): Promise<HrDayPayload> {
  // مشكلة في المزامنة متوقفش الورق - a sync problem never stops the papers
  if (day === today()) await dayRows(day).then((r) => followErp(Array.from(r.employees.values()), "erpnext")).catch((e) => console.error("[hr-daily] follow:", e instanceof Error ? e.message : e));
  const [rows, over, people, dayRow, marks, ignored, names] = await Promise.all([
    dayRows(day),
    adjustments(day, day),
    q(`SELECT id, section, name, title, emp, rate FROM ${PEOPLE} WHERE ${alive} ORDER BY pos, id`, [day]),
    q(`SELECT daily, rev, made_by FROM ${DAYS} WHERE day = $1`, [day]),
    q(`SELECT person, status, t_in, t_out, reason, was, made_by, at FROM ${MARKS} WHERE day = $1`, [day]),
    canEdit ? q(`SELECT emp FROM ${IGNORED}`) : [],
    canEdit ? q(`SELECT DISTINCT x->>'name' AS name FROM ${DAYS}, jsonb_array_elements(daily) AS x ORDER BY 1 LIMIT 300`) : [],
  ]);
  const markOf = new Map(marks.map((m): [number, HrMark] => [Number(m.person), { status: String(m.status) as HrStatus, in: (m.t_in as string) ?? null, out: (m.t_out as string) ?? null, reason: String(m.reason), was: m.was as HrAuto, by: String(m.made_by), at: new Date(m.at as string).toISOString() }]));
  const list: HrPerson[] = people.map((p) => {
    const emp = (p.emp as string) ?? null;
    return { id: Number(p.id), section: String(p.section), name: String(p.name), title: String(p.title), emp, ...autoOf(emp, day, rows), mark: newest(markOf.get(Number(p.id)), emp ? rows.manual.get(emp) : undefined), rate: p.rate === null || p.rate === undefined ? null : Number(p.rate) };
  });
  const linked = new Set(list.map((p) => p.emp));
  const off = new Set(ignored.map((r) => String(r.emp)));
  const excluded = new Set(dashboardConfig.attendance.excludedEmployees);
  // على الجهاز = ليه كود (وشغال) أو بصم اليوم ده - on the device = has a code (and active) or punched that day
  const users: HrDeviceUser[] = !canEdit ? [] : Array.from(rows.employees.values())
    .filter((e) => !linked.has(e.name) && !excluded.has(e.name) && ((e.status === "Active" && cleanName(e.attendance_device_id)) || rows.punches.has(e.name)))
    .map((e) => ({ emp: e.name, name: cleanName(e.employee_name) || e.name, code: cleanName(e.attendance_device_id) || null, in: rows.punches.get(e.name)?.in ?? null }))
    .sort((a, b) => Number(!!b.in) - Number(!!a.in) || a.name.localeCompare(b.name, "ar"));
  const d = dayRow[0];
  // ⏱️ الإضافي من ERPNext، والمتكرر بالظبط مرة واحدة زي المرتبات - overtime from ERPNext; an exact copy counts once, as in the salaries
  const overtime = over.entries.filter((o) => o.kind === "over" && !o.repeated).map((o): HrOvertime => ({ person: list.find((p) => p.emp === o.emp)?.id ?? 0, name: o.name, hours: o.hours, rate: o.rate, tasks: o.note }));
  return {
    day, today: today(), canEdit, people: list,
    overtime, daily: (d?.daily as HrDaily[]) ?? [], rev: Number(d?.rev ?? 0), savedBy: d ? String(d.made_by) : null,
    unlisted: users.filter((u) => !off.has(u.emp)), ignored: users.filter((u) => off.has(u.emp)),
    dailyNames: names.map((r) => String(r.name)).filter(Boolean),
  };
}

// تصحيح الورق وتعديل صفحة الحضور: الأحدث بيكسب - the paper's correction vs the attendance page's change: the newer wins
const newest = (paper: HrMark | undefined, page: ManualMark | undefined) => (paper && page && page.at > paper.at ? null : paper ?? null);

// ===== الكتابة - writing =====
export class HrInputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown, max: number, label: string) => {
  const n = typeof v === "number" ? v : Number(toEnglishDigits(String(v ?? "")).trim() || NaN);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HrInputError(`${label} غلط`);
  return Math.round(n * 100) / 100;
};
const time = (v: unknown): string | null => {
  const t = text(v, 5);
  if (!t) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new HrInputError("الساعة غلط");
  return t;
};
async function person(id: unknown): Promise<Row> {
  const n = Number(id);
  const row = Number.isInteger(n) ? (await q(`SELECT id, section, name, title, emp, to_day FROM ${PEOPLE} WHERE id = $1`, [n]))[0] : undefined;
  if (!row) throw new HrInputError("الاسم ده مش في الشيت", 404);
  return row;
}
async function freeEmp(emp: string, day: string, except = 0) {
  const taken = await q(`SELECT name FROM ${PEOPLE} WHERE emp = $1 AND id <> $2 AND (to_day IS NULL OR to_day > $3)`, [emp, except, day]);
  if (taken[0]) throw new HrInputError(`البصمة دي مربوطة بـ ${taken[0].name}`, 409);
}
const placeInput = (section: unknown) => {
  const s = HR_SECTIONS.find((x) => x.id === section);
  if (!s) throw new HrInputError("القسم غلط");
  return s;
};

// القسم بيتكتب على الموظف في ERPNext (بصلاحية الموظفين بس) - the section is written on the ERPNext employee (employees permission only)
async function sectionToErp(emp: string, section: string, day: string, allowed: boolean): Promise<void> {
  const marked = markedSection((await dayRows(day)).employees.get(emp)?.bio);
  if (marked === section) return;
  if (!allowed) {
    if (marked) throw new HrInputError("القسم متسجل على الموظف في ERPNext — نقله محتاج صلاحية «الموظفين»", 403);
    return;
  }
  await setEmployeeSection(emp, section);
  cache.clear();
}
// بيرجع سطر السجل - returns the log line
export async function hrWrite(body: Record<string, unknown>, day: string, by: string, moveInErp = false, status = false): Promise<string> {
  // 🔒 حالة الحضور للأدمن بس - the attendance status: admins only
  if ((body.action === "mark" || body.action === "unmark") && !status) throw new HrInputError("🔒 تغيير حالة الحضور للأدمن بس", 403);
  switch (body.action) {
    // 👷 اليومية، وrev بيمنع إن اتنين يمسحوا شغل بعض - the daily workers; rev stops two people overwriting each other
    case "save": {
      if (!Array.isArray(body.daily) || body.daily.length > 60) throw new HrInputError("الطلب ناقص");
      const people = await q(`SELECT id, name FROM ${PEOPLE} WHERE ${alive}`, [day]);
      const byName = new Map(people.map((p) => [normalizeArabic(String(p.name)), p]));
      const daily = (body.daily as Row[]).map((x): HrDaily => {
        const name = text(x.name, 80);
        if (!name) throw new HrInputError("اكتب اسم عامل اليومية");
        if (x.place !== "production" && x.place !== "packing" && x.place !== "saw") throw new HrInputError("المكان غلط");
        const p = byName.get(normalizeArabic(name));
        return { person: p ? Number(p.id) : null, name: p ? String(p.name) : name, place: x.place, amount: x.amount === null ? null : num(x.amount, 100_000, `يومية ${name}`), work: text(x.work, 60), status: x.status === "نص يوم" ? "نص يوم" : "يوم", notes: text(x.notes, 120) };
      });
      const rev = Number(body.rev) || 0;
      const saved = await q(
        `INSERT INTO ${DAYS} AS d (day, daily, made_by) SELECT $1, $2::jsonb, $3 WHERE $4::int = 0 OR EXISTS (SELECT 1 FROM ${DAYS} WHERE day = $1)
         ON CONFLICT (day) DO UPDATE SET daily = EXCLUDED.daily, made_by = EXCLUDED.made_by, at = now(), rev = d.rev + 1 WHERE d.rev = $4::int
         RETURNING rev`,
        [day, JSON.stringify(daily), by, rev]
      );
      if (!saved[0]) throw new HrInputError("حد تاني حفظ بيانات اليوم ده دلوقتي — افتحها من جديد وبعدين عدّل", 409);
      return `👷 عمال اليومية يوم ${day}: ${daily.length}`;
    }
    case "mark": {
      const p = await person(body.person);
      const status = body.status as HrStatus;
      if (!["present", "absent", "leave"].includes(status)) throw new HrInputError("الحالة غلط");
      const [tIn, tOut] = status === "present" ? [time(body.in), time(body.out)] : [null, null];
      const { onDevice, auto } = autoOf((p.emp as string) ?? null, day, await dayRows(day));
      const reason = text(body.reason, 300);
      if (onDevice && status !== "leave" && reason.length < 3) throw new HrInputError("اكتب سبب التصحيح");
      // الأصل بيفضل زي أول مرة - the original stays the first one
      await q(
        `INSERT INTO ${MARKS} (day, person, status, t_in, t_out, reason, was, made_by) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         ON CONFLICT (day, person) DO UPDATE SET status = EXCLUDED.status, t_in = EXCLUDED.t_in, t_out = EXCLUDED.t_out, reason = EXCLUDED.reason, made_by = EXCLUDED.made_by, at = now()`,
        [day, Number(p.id), status, tIn, tOut, reason, JSON.stringify(auto), by]
      );
      return `🕘 ${p.name} (${day}): ${status === "leave" ? "إجازة" : status === "absent" ? "غياب" : `حضور ${tIn ?? "—"} / ${tOut ?? "—"}`} — كان ${auto.in ?? "من غير بصمة"}${auto.out ? ` / ${auto.out}` : ""}${reason ? ` — ${reason}` : ""}`;
    }
    case "unmark": {
      const p = await person(body.person);
      await q(`DELETE FROM ${MARKS} WHERE day = $1 AND person = $2`, [day, Number(p.id)]);
      return `↩️ ${p.name} (${day}): رجع للبصمة`;
    }
    // id = تعديل، من غيره = اسم جديد من اليوم ده - with an id = an edit, without = a new name from this day on
    case "person": {
      const s = placeInput(body.section);
      const name = text(body.name, 80);
      if (name.length < 2) throw new HrInputError("اكتب الاسم");
      const title = text(body.title, 40) || s.job;
      const same = (await q(`SELECT id, name FROM ${PEOPLE} WHERE (to_day IS NULL OR to_day > $1) AND id <> $2`, [day, Number(body.id) || 0])).find((x) => normalizeArabic(String(x.name)) === normalizeArabic(name));
      if (same) throw new HrInputError(`${same.name} موجود في الشيت قبل كده`, 409);
      if (body.id) {
        const p = await person(body.id);
        if (p.emp && p.section !== s.id) await sectionToErp(String(p.emp), s.id, day, moveInErp);
        await q(`UPDATE ${PEOPLE} SET pos = CASE WHEN section = $2 THEN pos ELSE (SELECT coalesce(max(pos), 0) + 1 FROM ${PEOPLE} WHERE section = $2) END, section = $2, name = $3, title = $4 WHERE id = $1`, [Number(p.id), s.id, name, title]);
        return `👥 تعديل ${p.name}: ${name} — ${title} — ${s.title}`;
      }
      const emp = text(body.emp, 140) || null;
      if (emp) {
        if (!(await dayRows(day)).employees.has(emp)) throw new HrInputError("مش موجود في البصمة", 404);
        await freeEmp(emp, day);
        await sectionToErp(emp, s.id, day, moveInErp);
      }
      const at = Math.max(1, Math.floor(Number(body.pos)) || 9999);
      const order = (await q(`SELECT id FROM ${PEOPLE} WHERE section = $1 AND ${alive.replace(/\$1/g, "$2")} ORDER BY pos, id`, [s.id, day])).map((r) => Number(r.id));
      const made = await q(`INSERT INTO ${PEOPLE} (section, pos, name, title, emp, from_day, made_by) VALUES ($1, 9999, $2, $3, $4, $5, $6) RETURNING id`, [s.id, name, title, emp, day, by]);
      order.splice(Math.min(at, order.length + 1) - 1, 0, Number(made[0].id));
      await setOrder(order);
      return `➕ ${name} — ${title} — ${s.title}${emp ? " (من البصمة)" : ""}`;
    }
    case "remove": {
      const p = await person(body.id);
      // ليه إضافي مكتوب من اليوم ده؟ يتشال الأول، وإلا يطلع على الورق من غير اسم - overtime typed from this day on must go first, or the paper shows it nameless
      const used = await q(`SELECT day FROM ${DAYS} WHERE day >= $1 AND overtime @> $2::jsonb ORDER BY day LIMIT 1`, [day, JSON.stringify([{ person: Number(p.id) }])]);
      if (used[0]) throw new HrInputError(`${p.name} ليه إضافي مكتوب يوم ${used[0].day} — شيله الأول`, 409);
      await q(`UPDATE ${PEOPLE} SET to_day = $2 WHERE id = $1`, [Number(p.id), day]);
      return `➖ ${p.name} اتشال من الشيت من يوم ${day}`;
    }
    case "order": {
      const s = placeInput(body.section);
      const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
      const have = new Set((await q(`SELECT id FROM ${PEOPLE} WHERE section = $1`, [s.id])).map((r) => Number(r.id)));
      if (!ids.length || ids.some((x) => !have.has(x)) || new Set(ids).size !== ids.length) throw new HrInputError("الترتيب غلط — افتح الصفحة من جديد");
      await setOrder(ids);
      return `↕️ ترتيب ${s.title}`;
    }
    case "link": {
      const p = await person(body.id);
      const emp = text(body.emp, 140) || null;
      if (emp) {
        const e = (await dayRows(day)).employees.get(emp);
        if (!e) throw new HrInputError("مش موجود في البصمة", 404);
        await freeEmp(emp, day, Number(p.id));
        await sectionToErp(emp, String(p.section), day, moveInErp);
        await q(`UPDATE ${PEOPLE} SET emp = $2 WHERE id = $1`, [Number(p.id), emp]);
        return `🔗 ${p.name} = ${cleanName(e.employee_name) || emp} في البصمة`;
      }
      await q(`UPDATE ${PEOPLE} SET emp = NULL WHERE id = $1`, [Number(p.id)]);
      return `⛓️ ${p.name}: اتفك من البصمة`;
    }
    case "ignore":
    case "unignore": {
      const emp = text(body.emp, 140);
      const e = (await dayRows(day)).employees.get(emp);
      if (!e) throw new HrInputError("مش موجود في البصمة", 404);
      if (body.action === "ignore") await q(`INSERT INTO ${IGNORED} (emp, made_by) VALUES ($1, $2) ON CONFLICT (emp) DO NOTHING`, [emp, by]);
      else await q(`DELETE FROM ${IGNORED} WHERE emp = $1`, [emp]);
      return `${body.action === "ignore" ? "🙈 تجاهل" : "👁️ رجّع"} ${cleanName(e.employee_name) || emp} (في البصمة ومش في الشيت)`;
    }
    default:
      throw new HrInputError("الطلب مش معروف");
  }
}
const setOrder = (ids: number[]) => q(`UPDATE ${PEOPLE} AS p SET pos = o.pos FROM unnest($1::int[]) WITH ORDINALITY AS o(id, pos) WHERE p.id = o.id`, [ids]);
