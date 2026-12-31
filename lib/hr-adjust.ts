// ⏱️ الإضافي والخصم في ERPNext: Salary Adjustment معتمد، زي ما بيتسجل بالإيد بالظبط (الإضافي paid = 1: بيتقبض كاش كل أسبوع).
// الـ DocType مفيهوش خانة للأعمال ولا السبب، فبيتكتبوا في Neon بكود المستند
// Overtime and deductions in ERPNext: a submitted Salary Adjustment, exactly as they are entered by hand (overtime has paid = 1: it is
// paid in cash each week). The DocType has no field for the tasks or reason, so those live in Neon under the document's name
import { dashboardConfig } from "@/config/dashboard.config";
import { cairoToday, isDay } from "./cairo-day";
import { basketDatabaseUrl } from "./customer-store";
import { arabicErpError } from "./erp-amend-safe";
import { erpAdjustment, erpAdjustmentCancel, erpOutcomeUnknown, erpPost } from "./erp";
import { toEnglishDigits } from "./format";
import { CUTS, type AdjustEntry, type AdjustItem, type AdjustPayload, type AdjustResult } from "./hr-adjust-types";
import { neon } from "./neon-db";
import { dayCutValues } from "./salaries";

export class AdjustError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
type Doc = { name: string; employee: string; adjustment_type: string; date: string; hours: number | null; hour_rate: number | null; deduction_type: string | null; days: number | null; amount: number | null; owner?: string | null };
const NOTES = `${/^[a-z_]{2,30}$/.test(process.env.HR_DAILY_PREFIX ?? "") ? process.env.HR_DAILY_PREFIX! : "hr"}_adjust_notes`;
let ready: Promise<unknown> | null = null;
async function q(text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  const sql = neon(url);
  ready ??= sql.query(`CREATE TABLE IF NOT EXISTS ${NOTES} (doc text PRIMARY KEY, note text NOT NULL, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return (await sql.query(text, params)) as Record<string, unknown>[];
}
const list = async <T,>(doctype: string, filters: unknown[], fields: string[], order_by: string) =>
  (await erpPost<{ message: T[] | null }>("/api/method/frappe.client.get_list", { doctype, filters, fields, order_by, limit_page_length: 0 })).message ?? [];
const FIELDS = ["name", "employee", "adjustment_type", "date", "hours", "hour_rate", "deduction_type", "days", "amount", "owner"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

// اللي اتسجل من ERPNext نفسه: اسم اليوزر بتاعه (عمره ما بيطلع إيميل) - entered in ERPNext itself: its user's full name (never an email)
async function ownerNames(docs: Doc[]): Promise<Map<string, string>> {
  const owners = Array.from(new Set(docs.map((d) => d.owner).filter((x): x is string => !!x)));
  if (!owners.length) return new Map();
  const users = await list<{ name: string; full_name: string | null }>("User", [["name", "in", owners]], ["name", "full_name"], "name asc").catch(() => []);
  const full = new Map(users.map((u) => [u.name, String(u.full_name ?? "").replace(/\s+/g, " ").trim()]));
  return new Map(owners.map((o) => [o, `${full.get(o) || o.split("@")[0]} (ERPNext)`]));
}
// values = قيمة خصم الأيام من المرتب (للي بيشوف المرتبات بس) - the day deductions' worth (only for those who see the salaries)
export async function adjustments(from: string, to: string, emp: string | null = null, values = false): Promise<AdjustPayload> {
  if (!isDay(from) || !isDay(to) || to < from) throw new AdjustError("التاريخ غلط");
  const one = emp ? [["employee", "=", emp]] : [];
  const [docs, last, names] = await Promise.all([
    list<Doc>("Salary Adjustment", [["docstatus", "=", 1], ["adjustment_type", "in", ["إضافي", "خصم"]], ["date", ">=", from], ["date", "<=", to], ...one], FIELDS, "date asc, creation asc"),
    emp ? [] : list<Doc>("Salary Adjustment", [["docstatus", "=", 1], ["adjustment_type", "=", "إضافي"], ["date", ">=", back(cairoToday(), 120)], ["hour_rate", ">", 0]], ["employee", "hour_rate"], "date asc, creation asc"),
    list<{ name: string; employee_name: string | null }>("Employee", emp ? [["name", "=", emp]] : [], ["name", "employee_name"], "name asc"),
  ]);
  const owners = await ownerNames(docs);
  const nameOf = new Map(names.map((e) => [e.name, String(e.employee_name || e.name).replace(/\s+/g, " ").trim()]));
  // مشكلة في Neon متخبّيش الأرقام - a Neon problem never hides the figures
  const notes = new Map(!docs.length ? [] : (await q(`SELECT doc, note, made_by FROM ${NOTES} WHERE doc IN (SELECT jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(docs.map((d) => d.name))]).catch((e) => (console.error("[hr-adjust] notes:", e instanceof Error ? e.message : e), []))).map((r): [string, { note: string; by: string }] => [String(r.doc), { note: String(r.note), by: String(r.made_by) }]));
  const seen = new Set<string>();
  const entries = docs.map((d): AdjustEntry => {
    const over = d.adjustment_type === "إضافي";
    const [hours, rate] = [Number(d.hours) || 0, Number(d.hour_rate) || 0];
    const amount = r2(Number(d.amount) || (over ? hours * rate : 0));
    const date = String(d.date).slice(0, 10);
    // نفس قاعدة المرتبات (dedupeAdjustments): النسخة الزيادة مش بتتحسب - the salaries' own rule: the extra copy is not counted
    const key = [d.employee, d.adjustment_type, date, amount, hours, rate, d.deduction_type, Number(d.days) || 0].join("|");
    const repeated = seen.has(key);
    seen.add(key);
    const n = notes.get(d.name);
    return { doc: d.name, emp: d.employee, name: nameOf.get(d.employee) ?? d.employee, kind: over ? "over" : "cut", date, hours, rate, amount, cut: over ? "" : d.deduction_type ?? "", days: over ? 0 : Number(d.days) || 0, note: n?.note ?? "", by: n?.by ?? owners.get(d.owner ?? "") ?? "", ...(repeated ? { repeated: true as const } : {}) };
  });
  if (values) {
    const cuts = entries.filter((e) => e.kind === "cut" && !e.amount && e.days > 0);
    // مشكلة هنا متخبّيش السطور: بتظهر بالأيام - a problem here never hides the lines: they show in days
    const worth = await dayCutValues(cuts).catch((e) => (console.error("[hr-adjust] values:", e instanceof Error ? e.message : "error"), null));
    cuts.forEach((e, i) => worth?.[i] && (e.value = worth[i]));
  }
  return { from, to, entries, rates: Object.fromEntries(last.map((d) => [d.employee, Number(d.hour_rate)])) };
}

const num = (v: unknown, max: number, label: string) => {
  const n = Number(toEnglishDigits(String(v ?? "")).trim() || NaN);
  if (!Number.isFinite(n) || n <= 0 || n > max) throw new AdjustError(`${label} غلط`);
  return r2(n);
};
// واحد واحد عشان ERPNext، وكل موظف بنتيجته - one at a time for ERPNext's sake, each employee with a result
export async function addAdjustments(body: Record<string, unknown>, by: string): Promise<{ results: AdjustResult[]; summary: string; docs: string[] }> {
  const over = body.kind === "over";
  if (!over && body.kind !== "cut") throw new AdjustError("اختار إضافي أو خصم");
  const day = body.day;
  if (!isDay(day) || day > cairoToday() || day < "2026-01-01") throw new AdjustError("اليوم غلط");
  const items = (Array.isArray(body.items) ? body.items : []) as AdjustItem[];
  if (!items.length || items.length > 40 || new Set(items.map((i) => i.emp)).size !== items.length) throw new AdjustError("اختار الموظفين");
  const note = String(body.note ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (note.length < 2) throw new AdjustError(over ? "اكتب الأعمال المكلف بها" : "اكتب سبب الخصم");
  const cut = CUTS.find((c) => c.id === body.cut);
  if (!over && !cut) throw new AdjustError("اختار الخصم");
  const people = new Map((await list<{ name: string; employee_name: string | null; status: string }>("Employee", [["name", "in", items.map((i) => String(i.emp))]], ["name", "employee_name", "status"], "name asc")).map((e) => [e.name, e]));
  // الفحص كله قبل أول كتابة - everything is checked before the first write
  const ready = items.map((i) => {
    const e = people.get(String(i.emp));
    if (!e || dashboardConfig.attendance.excludedEmployees.includes(e.name)) throw new AdjustError("الموظف مش موجود", 404);
    const name = String(e.employee_name || e.name).replace(/\s+/g, " ").trim();
    if (e.status !== "Active") throw new AdjustError(`${name} موقوف في ERPNext`, 409);
    const base = { employee: e.name, date: day, docstatus: 1 };
    if (over) {
      const [hours, rate] = [num(i.hours, 24, `ساعات ${name}`), num(i.rate, 10_000, `سعر ساعة ${name}`)];
      return { name, doc: { ...base, adjustment_type: "إضافي", hours, hour_rate: rate, amount: r2(hours * rate), paid: 1 } };
    }
    return { name, doc: { ...base, adjustment_type: "خصم", deduction_type: cut!.id, days: cut!.days, amount: cut!.days ? 0 : num(i.amount ?? body.amount, 100_000, `مبلغ ${name}`) } };
  });
  const there = (await adjustments(day, day)).entries;
  const twin = (d: Record<string, unknown>, all: AdjustEntry[]) => all.find((x) => x.emp === d.employee && (over ? x.kind === "over" && x.hours === d.hours && x.rate === d.hour_rate : x.kind === "cut" && x.cut === d.deduction_type && x.amount === d.amount));
  const results: AdjustResult[] = [];
  for (const { name, doc } of ready) {
    // نفس الحاجة بالظبط مرتين = المرتب بيحسبها مرة، فمتتسجلش أصلا - an exact copy would be counted once by the salary, so it is not written
    if (twin(doc, there)) {
      results.push({ emp: doc.employee, name, error: "متسجل قبل كده بنفس الأرقام في اليوم ده" });
      continue;
    }
    try {
      let made: string;
      try {
        made = (await erpAdjustment(doc)).name;
      } catch (e) {
        // الرد ضاع: بندوّر الأول - a lost answer: look first
        if (!erpOutcomeUnknown(e)) throw e;
        const found = twin(doc, (await adjustments(day, day)).entries);
        if (!found) throw e;
        made = found.doc;
      }
      results.push({ emp: doc.employee, name, doc: made });
      await q(`INSERT INTO ${NOTES} (doc, note, made_by) VALUES ($1, $2, $3) ON CONFLICT (doc) DO UPDATE SET note = EXCLUDED.note, made_by = EXCLUDED.made_by, at = now()`, [made, note, by]).catch((e) => {
        console.error("[hr-adjust] note:", e instanceof Error ? e.message : e);
        results[results.length - 1].error = `اتسجل في ERPNext، بس ${over ? "الأعمال ما اتحفظتش" : "السبب ما اتحفظش"}`;
      });
    } catch (e) {
      results.push({ emp: doc.employee, name, error: arabicErpError(e) });
    }
  }
  const done = results.filter((r) => r.doc);
  const what = over ? "⏱️ إضافي" : `✂️ خصم ${cut!.title}`;
  return { results, docs: done.map((r) => r.doc!), summary: `${what} ${day}: ${done.map((r) => r.name).join("، ") || "ولا حد"}${done.length < results.length ? ` — ما اتسجلش ${results.length - done.length}` : ""} — ${note}` };
}
// 🕐 «ربع يوم» من شباك الحضور: نفس مستند «خصم ربع يوم» بالظبط، والسبب معاه. FROM_DAY بيعرّف بتاعنا من اللي HR كتبه بإيده
// "Quarter day" from the attendance popup: the very same deduction document, with its reason. FROM_DAY tells ours from one HR typed
const FROM_DAY = "🕐 من الحضور";
export async function quarterCut(emp: string, day: string, reason: string, by: string): Promise<string> {
  const find = () => list<Doc>("Salary Adjustment", [["docstatus", "=", 1], ["employee", "=", emp], ["date", "=", day], ["adjustment_type", "=", "خصم"], ["deduction_type", "=", "ربع يوم"]], FIELDS, "creation asc");
  const note = `${FROM_DAY}${reason ? ` — ${reason}` : ""}`;
  let made: string | undefined = (await find())[0]?.name;
  if (made) {
    const [n] = await q(`SELECT note FROM ${NOTES} WHERE doc = $1`, [made]);
    // خصم HR كتبه لنفس اليوم: مش بتاعنا نلغيه، ولو ضفنا زيه المرتب ممكن يخصم مرتين - HR's own: not ours to cancel, and a second could deduct twice
    if (!String(n?.note ?? "").startsWith(FROM_DAY)) throw new AdjustError(`عليه خصم ربع يوم في اليوم ده من «الإضافي والخصم»${n?.note ? ` (${n.note})` : ""} — الغيه من هناك الأول لو عايز تسجله من هنا`, 409);
  } else {
    try {
      made = (await erpAdjustment({ employee: emp, date: day, docstatus: 1, adjustment_type: "خصم", deduction_type: "ربع يوم", days: 0.25, amount: 0 })).name;
    } catch (e) {
      made = erpOutcomeUnknown(e) ? (await find())[0]?.name : undefined;
      if (!made) throw new AdjustError(/HTTP 403|PermissionError/.test(String(e)) ? "ERPNext رفض خصم ربع يوم: يوزر الداشبورد ناقصه صلاحية Create / Submit على Salary Adjustment" : arabicErpError(e), 502);
    }
  }
  try {
    await q(`INSERT INTO ${NOTES} (doc, note, made_by) VALUES ($1, $2, $3) ON CONFLICT (doc) DO UPDATE SET note = EXCLUDED.note, made_by = EXCLUDED.made_by, at = now()`, [made, note, by]);
  } catch (e) {
    await cancelAdjustment(made);
    throw e;
  }
  return made;
}
export async function cancelAdjustment(doc: unknown): Promise<{ summary: string; docs: string[] }> {
  const [d] = typeof doc === "string" ? await list<Doc & { docstatus: number }>("Salary Adjustment", [["name", "=", doc], ["adjustment_type", "in", ["إضافي", "خصم"]]], [...FIELDS, "docstatus"], "name asc") : [];
  if (!d) throw new AdjustError("السجل مش موجود", 404);
  if (Number(d.docstatus) !== 2) {
    try {
      await erpAdjustmentCancel(d.name);
    } catch (e) {
      // الرد ضاع: اتلغى فعلا؟ - a lost answer: was it cancelled after all?
      if (erpOutcomeUnknown(e) && !(await list<Doc>("Salary Adjustment", [["name", "=", d.name], ["docstatus", "=", 1]], ["name"], "name asc")).length) return { docs: [d.name], summary: `🗑️ إلغاء ${d.adjustment_type} ${d.employee} (${String(d.date).slice(0, 10)})` };
      if (/HTTP 403|PermissionError/.test(String(e))) throw new AdjustError("ERPNext رفض الإلغاء: يوزر الداشبورد ناقصه صلاحية Cancel على Salary Adjustment", 403);
      throw new AdjustError(arabicErpError(e), 502);
    }
  }
  return { docs: [d.name], summary: `🗑️ إلغاء ${d.adjustment_type} ${d.employee} (${String(d.date).slice(0, 10)})` };
}
