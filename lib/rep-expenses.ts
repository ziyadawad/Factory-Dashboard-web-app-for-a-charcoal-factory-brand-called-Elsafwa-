// 💸 "صرف": مصروفات شغل المندوب (بنزين / غسيل / صيانة / ركنة ومواصلات / أخرى)، نقدي بس من خزنته. كل صرف في Neon (rep_expenses):
// النوع، المبلغ، السبب (لازم)، صورة البون (اختياري، private في Vercel Blob)، الخزنة قبل ← بعد، والقيد. في ERPNext: قيد يومية جديد
// معتمد (مدين حساب المصروف / دائن خزنة المندوب) من erpExpenseJournal بس، والمفتاح exp-000123 في cheque_no عشان الإعادة عمرها
// ما تعمل قيدين. نفس الـ uuid من الموبايل = نفس الصرف. الإلغاء من سجل العمليات بس (الأدمن)، وتصحيح النوع / المبلغ من الداشبورد
// للأدمن بس = قيد تصحيح جديد (exp-000123-1) — عمره ما بيلغي ولا يعدّل قيد موجود
// Rep work expenses, cash only from his own box. Each one in Neon: type, amount, the (required) reason, an optional receipt
// photo (private Blob), the box before → after, and the JE. In ERPNext: a NEW submitted Journal Entry (debit the expense
// account / credit the rep's box) through erpExpenseJournal only, keyed exp-000123 in cheque_no so a retry never makes two.
// The phone's uuid = the same expense. Cancelling: the admin log only; a type / amount correction: admin only, from the
// dashboard = a NEW correcting JE (exp-000123-1) — never cancels or edits an existing one
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { put } from "@vercel/blob";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { addDays, cairoDateOf, cairoTimeOf, dayRange, type DayRangeId } from "./cairo-day";
import { erpDocUrl, erpExpenseJournal, erpPost, erpToday } from "./erp";
import { isFactory, repById, type RepConfig } from "./rep-auth";
import { RepError } from "./rep-sales";
import { accountBalances, treasuryAccounts } from "./rep-treasury";
import { blobConfigured, blobToken } from "./wa-store";
import type { RepReceipt } from "./rep-types";

const app = dashboardConfig.sales.repApp;
const cfg = app.expenses;
export type ExpenseTypeId = string;
export const EXPENSE_TYPES = cfg.types;
export const expenseTypeOf = (id: string) => EXPENSE_TYPES.find((t) => t.id === id) ?? null;
const expenseAccounts = () => Array.from(new Set(EXPENSE_TYPES.map((t) => t.account)));
export const expensesEnabled = () => cfg.enabled === true;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const latin = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".");
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const id6 = (id: number) => String(id).padStart(6, "0");
export const expenseNoOf = (id: number) => `EXP-${String(id).padStart(5, "0")}`;
export const expenseKey = (id: number, fix?: number) => `exp-${id6(id)}${fix ? `-${fix}` : ""}`;

// ✏️ تصحيح من الإدارة: نوع و/أو مبلغ، بقيد جديد - an admin correction: type and/or amount, by a new JE
export interface ExpenseFix {
  n: number;
  at: string;
  by: string;
  fromType: string;
  toType: string;
  fromAmount: number;
  toAmount: number;
  je: string | null;
  state: "posting" | "posted" | "failed";
  error: string | null;
  gone?: boolean; // القيد اتلغى في ERPNext (وقت القراية) - its JE was cancelled in ERPNext (on read)
}
// pending = ⏳ اتسجل من التطبيق ولسه ما اتنزلش (مفيش قيد، خزنة المندوب زي ما هي). posted = 💸 اتنزل: قيد مدين المصروف / دائن
// الخزينة الرئيسية (أو خزنة المندوب للقديم). posting = بيتنزل دلوقتي
// pending = saved from the app, not posted yet (no JE; the rep's box unchanged). posted = a JE debit the expense / credit
// the main treasury (or the rep's box for old ones). posting = being posted right now
export type ExpenseStatus = "pending" | "posting" | "posted" | "failed" | "cancelled";
export interface RepExpense {
  id: number;
  receiptNo: string;
  uuid: string;
  repId: string;
  repName: string;
  van: string;
  origType: string; // النوع وقت الصرف - the type when it was made
  origAmount: number;
  type: string; // بعد التصحيحات - after the corrections
  typeLabel: string;
  amount: number;
  reason: string;
  photo: string | null; // pathname في Blob - the Blob pathname
  treasury: string; // حساب خزنة المندوب - the rep's box account
  balanceBefore: number | null;
  balanceAfter: number | null;
  status: ExpenseStatus;
  je: string | null;
  error: string | null;
  fixes: ExpenseFix[];
  seenAt: string | null; // ✏️ التعديلات: «تم الاطلاع» - seen in the add-ons log
  date: string; // 📅 تاريخ الصرف (YYYY-MM-DD): اللي اتختار، وإلا يوم التسجيل - the chosen day, else the entry day
  late: boolean; // 📅 متأخر: تاريخ الصرف قبل يوم التسجيل - backdated: before the entry day
  createdAt: string; // وقت التسجيل الحقيقي - the real entry time
  updatedAt: string;
  moving?: boolean; // 📅 بيتنقل دلوقتي (الأدمن) - being moved right now (admin)
  downAt: string | null; // ⬇️ اتنزل امتى - when it was posted
  downBy: string | null; // ومين نزّله - and by whom
}

// ===== Neon =====
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_expenses (
     id bigserial PRIMARY KEY,
     uuid text NOT NULL UNIQUE,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     van text NOT NULL DEFAULT '',
     type text NOT NULL,
     amount numeric NOT NULL DEFAULT 0,
     reason text NOT NULL DEFAULT '',
     photo text,
     treasury text NOT NULL DEFAULT '',
     balance_before numeric,
     balance_after numeric,
     status text NOT NULL DEFAULT 'posting',
     je text,
     error text,
     fixes jsonb NOT NULL DEFAULT '[]'::jsonb,
     seen_at timestamptz,
     seen_by text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS rep_expenses_rep ON rep_expenses (rep_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS rep_expenses_created ON rep_expenses (created_at DESC)`,
  // 📅 تاريخ الصرف (فاضي = يوم التسجيل في القاهرة) - the expense date (empty = the Cairo entry day)
  `ALTER TABLE rep_expenses ADD COLUMN IF NOT EXISTS expense_date date`,
  `CREATE INDEX IF NOT EXISTS rep_expenses_day ON rep_expenses ((COALESCE(expense_date, (created_at AT TIME ZONE 'Africa/Cairo')::date)))`,
  // 📅 بيتنقل دلوقتي (الأدمن: إلغاء + amend): القيد القديم ممكن يبان ملغي لثواني - being moved now: the old JE may look cancelled
  `ALTER TABLE rep_expenses ADD COLUMN IF NOT EXISTS moving_until timestamptz`,
  // 💸 تنزيل الصرف من شاشة التوريد: مين وامتى - posting the expense from the deposit sheet: who and when
  `ALTER TABLE rep_expenses ADD COLUMN IF NOT EXISTS down_at timestamptz`,
  `ALTER TABLE rep_expenses ADD COLUMN IF NOT EXISTS down_by text`,
];
// اليوم الفعلي للصرف في SQL - the expense's effective day in SQL
const DAY_SQL = `COALESCE(expense_date, (created_at AT TIME ZONE 'Africa/Cairo')::date)`;
// جدول تجربة (EXPENSES_TABLE) للتجربة المحلية بس - a test table name for local tests only
const TABLE = /^[a-z_]{3,40}$/.test(process.env.EXPENSES_TABLE ?? "") ? process.env.EXPENSES_TABLE! : "rep_expenses";
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new RepError("الصرف مش متاح دلوقتي (قاعدة البيانات مش متوصلة)", 503);
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      for (const s of SCHEMA) await sql.query(s.replace(/rep_expenses/g, TABLE));
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  await ready;
  return client;
}
export const expenseStoreAvailable = () => basketDatabaseUrl() !== null;

const STATUSES: ExpenseStatus[] = ["pending", "posting", "posted", "failed", "cancelled"];
// النوع والمبلغ دلوقتي = الأصلي + التصحيحات اللي اتسجلت (ومش اتلغت) - the type and amount now = original + posted, not-gone fixes
function current(origType: string, origAmount: number, fixes: ExpenseFix[]) {
  let type = origType;
  let amount = origAmount;
  for (const f of fixes) {
    if (f.state !== "posted" || f.gone) continue;
    type = f.toType;
    amount = f.toAmount;
  }
  return { type, amount };
}
function toExpense(r: Record<string, unknown>): RepExpense {
  const fixes = Array.isArray(r.fixes) ? (r.fixes as ExpenseFix[]) : [];
  const origType = String(r.type);
  const origAmount = r2(num(r.amount));
  const now = current(origType, origAmount, fixes);
  return {
    id: Number(r.id),
    receiptNo: expenseNoOf(Number(r.id)),
    uuid: String(r.uuid),
    repId: String(r.rep_id),
    repName: String(r.rep_name ?? ""),
    van: String(r.van ?? ""),
    origType,
    origAmount,
    type: now.type,
    typeLabel: expenseTypeOf(now.type)?.label ?? now.type,
    amount: now.amount,
    reason: String(r.reason ?? ""),
    photo: r.photo ? String(r.photo) : null,
    treasury: String(r.treasury ?? ""),
    balanceBefore: r.balance_before === null || r.balance_before === undefined ? null : r2(num(r.balance_before)),
    balanceAfter: r.balance_after === null || r.balance_after === undefined ? null : r2(num(r.balance_after)),
    status: (STATUSES.includes(r.status as ExpenseStatus) ? r.status : "failed") as ExpenseStatus,
    je: r.je ? String(r.je) : null,
    error: r.error ? String(r.error) : null,
    fixes,
    seenAt: r.seen_at ? new Date(String(r.seen_at)).toISOString() : null,
    moving: !!r.moving_until && new Date(String(r.moving_until)).getTime() > Date.now(),
    ...(() => {
      const createdAt = new Date(String(r.created_at)).toISOString();
      const entered = cairoDateOf(createdAt);
      // عمود date بيرجع Date نص الليل بالتوقيت المحلي: من مكوّناته المحلية (مش toISOString) - a date column comes back as local midnight
      const d = r.expense_date;
      const chosen = d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : d ? String(d).slice(0, 10) : entered;
      return { createdAt, date: chosen, late: chosen < entered };
    })(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
    downAt: r.down_at ? new Date(String(r.down_at)).toISOString() : null,
    downBy: r.down_by ? String(r.down_by) : null,
  };
}
async function byUuid(uuid: string): Promise<RepExpense | null> {
  const rows = (await (await db()).query(`SELECT * FROM ${TABLE} WHERE uuid = $1`, [uuid])) as Record<string, unknown>[];
  return rows[0] ? toExpense(rows[0]) : null;
}
export async function getExpense(id: number): Promise<RepExpense | null> {
  const rows = (await (await db()).query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toExpense(rows[0]) : null;
}
async function saveFixes(id: number, fixes: ExpenseFix[]): Promise<RepExpense | null> {
  const rows = (await (await db()).query(`UPDATE ${TABLE} SET fixes = $2::jsonb, updated_at = now() WHERE id = $1 RETURNING *`, [id, JSON.stringify(fixes)])) as Record<string, unknown>[];
  return rows[0] ? toExpense(rows[0]) : null;
}
async function markCancelled(id: number): Promise<boolean> {
  const rows = (await (await db()).query(`UPDATE ${TABLE} SET status = 'cancelled', error = 'اتلغى في ERPNext', updated_at = now() WHERE id = $1 AND status <> 'cancelled' RETURNING id`, [id])) as unknown[];
  return rows.length > 0;
}
// repId = null: كل المناديب. بتاريخ الصرف (📅 المتأخر على يومه) - all reps. By the expense date (a backdated one on its day)
async function listBetween(repId: string | null, from: string, to: string): Promise<RepExpense[]> {
  const rows = (await (await db()).query(
    `SELECT * FROM ${TABLE} WHERE ($1::text IS NULL OR rep_id = $1) AND ${DAY_SQL} >= $2::date AND ${DAY_SQL} <= $3::date ORDER BY ${DAY_SQL} DESC, created_at DESC LIMIT 2000`,
    [repId, from, to]
  )) as Record<string, unknown>[];
  return rows.map(toExpense);
}

// ===== 📅 تغيير التاريخ (الأدمن): علامة "بيتنقل" قبل الإلغاء، وبعد الـ amend القيد الجديد والتاريخ الجديد =====
// The date move (admin): a "moving" mark before the cancel; after the amend the new JE and the new date
export async function setExpenseMoving(id: number, on: boolean): Promise<void> {
  await (await db()).query(`UPDATE ${TABLE} SET moving_until = ${on ? "now() + interval '2 minutes'" : "NULL"} WHERE id = $1`, [id]);
}
export async function moveExpenseDay(id: number, je: string | null, day: string): Promise<void> {
  await (await db()).query(`UPDATE ${TABLE} SET je = COALESCE($2, je), expense_date = $3::date, moving_until = NULL, updated_at = now() WHERE id = $1`, [id, je, day]);
}
export async function expenseById(id: number): Promise<RepExpense | null> {
  const rows = (await (await db()).query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toExpense(rows[0]) : null;
}
export async function expenseByJe(je: string): Promise<RepExpense | null> {
  const rows = (await (await db()).query(`SELECT * FROM ${TABLE} WHERE je = $1 LIMIT 1`, [je])) as Record<string, unknown>[];
  return rows[0] ? toExpense(rows[0]) : null;
}

// ===== 🔎 فحص ERPNext: القيد اتلغى = الصرف اتلغى (بيتشال من كل الأرقام + سطر في سجل العمليات) - the ERPNext check =====
export async function liveExpenses(list: RepExpense[]): Promise<RepExpense[]> {
  const { docStates, isGone } = await import("./erp-alive");
  const open = list.filter((e) => e.status !== "cancelled");
  const jes = open.flatMap((e) => [e.je, ...e.fixes.map((f) => f.je)]).filter((n): n is string => !!n);
  const states = jes.length ? await docStates("Journal Entry", jes) : new Map();
  const out: RepExpense[] = [];
  for (const e of open) {
    if (e.status === "posted" && e.je && isGone(states.get(e.je)) && !e.moving) {
      void expenseGone(e);
      continue;
    }
    const fixes = e.fixes.map((f) => (f.je && isGone(states.get(f.je)) ? { ...f, gone: true } : f));
    const now = current(e.origType, e.origAmount, fixes);
    out.push({ ...e, fixes, type: now.type, typeLabel: expenseTypeOf(now.type)?.label ?? now.type, amount: now.amount });
  }
  return out;
}
async function expenseGone(e: RepExpense) {
  try {
    // 🔁 نتأكد من ERPNext على طول (من غير كاش) وإن الصف لسه زي ما هو قبل ما نعلّمه ملغي - re-check ERPNext (no cache) and the
    // row itself before marking it cancelled
    const now = await expenseById(e.id);
    if (!now || now.status !== "posted" || !now.je || now.moving) return;
    const { docStates, isGone } = await import("./erp-alive");
    if (!isGone((await docStates("Journal Entry", [now.je], { fresh: true })).get(now.je))) return;
    if (!(await markCancelled(e.id))) return;
    const { logOperation } = await import("./ops-log");
    await logOperation({
      actor: "ERPNext",
      actorKind: "device",
      source: "dashboard",
      action: "expense_gone",
      status: "ok",
      summary: `💸 الصرف ${e.receiptNo} (${e.typeLabel}، ${e.amount.toLocaleString("en-US")} ج.م، ${e.repName}) اتلغى في ERPNext — اتشال من كل الأرقام`,
      amount: e.amount,
      invoice: e.receiptNo,
      docs: [e.je, ...e.fixes.map((f) => f.je)].filter((n): n is string => !!n).map((name) => ({ doctype: "Journal Entry", name })),
    });
  } catch (err) {
    console.error(`[expense] ${e.receiptNo} gone mark failed:`, err instanceof Error ? err.message : err);
  }
}
// الصرف اللي بيتحسب: اتسجل (لسه ما اتنزلش أو اتنزل / بيتنزل) ومش اتلغى - what counts: saved (pending, posted or being posted), not cancelled
const counts = (e: RepExpense) => (e.status === "posted" || e.status === "pending" || (e.status === "posting" && !!e.downBy)) && e.amount > 0;

// ===== ERPNext =====
async function jeByKey(key: string): Promise<string | null> {
  const { message } = await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Journal Entry",
    filters: [["cheque_no", "=", key], ["docstatus", "=", 1]],
    fields: ["name"],
    limit_page_length: 1,
  });
  return message?.[0]?.name ?? null;
}
// lines: [حساب، مدين، دائن] - [account, debit, credit]
// day: تاريخ القيد (📅 تاريخ الصرف)، وإلا النهارده - the JE's posting date (the expense date), else today
async function postJournal(key: string, treasury: string, lines: [string, number, number][], remark: string, day?: string): Promise<string> {
  const found = await jeByKey(key);
  if (found) return found;
  const today = day ?? erpToday();
  return erpExpenseJournal(
    { treasury, expenseAccounts: expenseAccounts() },
    {
      doctype: "Journal Entry",
      voucher_type: "Journal Entry",
      company: app.company,
      posting_date: today,
      cheque_no: key,
      cheque_date: today,
      user_remark: remark,
      accounts: lines.map(([account, d, c]) => ({ account, debit_in_account_currency: d, credit_in_account_currency: c, cost_center: app.costCenter, branch: app.branch })),
      docstatus: 1,
    }
  );
}
async function boxOf(rep: RepConfig): Promise<string> {
  const { reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id);
  if (!mine?.account) throw new RepError(`مينفعش تصرف: ${mine?.problem ?? "ملكش خزنة"}`, 400);
  return mine.account;
}

// ===== 💸 صرف جديد من التطبيق - a new expense from the app =====
const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
export interface ExpenseRequest {
  uuid: string;
  type: string;
  amount: number | string;
  reason: string;
  photo?: string | null; // data:image/...;base64
  date?: string | null; // 📅 تاريخ الصرف YYYY-MM-DD (فاضي = النهارده) - the expense date (empty = today)
}
// 📅 أقدم تاريخ مسموح للمندوب (نفس مهلة تعديل الفواتير) - the earliest date a rep may pick (the invoice-edit window)
export const expenseBackDays = () => Math.max(0, Number((dashboardConfig.sales.repApp as { editDays?: number }).editDays ?? 3));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dmOf = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const DAY_NAMES = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
export const dayLabel = (d: string) => `${DAY_NAMES[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${dmOf(d)}`;
// anyDate: الإدارة (ziyad / hamada) — أي يوم فات. المندوب: لحد editDays ورا. ولا يوم جاي - treasurers: any past day; a rep:
// up to editDays back; never a future day
export function checkExpenseDate(raw: unknown, anyDate = false): string {
  const today = erpToday();
  if (raw === undefined || raw === null || raw === "") return today;
  const d = typeof raw === "string" && DATE_RE.test(raw) && !Number.isNaN(Date.parse(`${raw}T12:00:00Z`)) ? raw : null;
  if (!d) throw new RepError("تاريخ الصرف غلط");
  if (d > today) throw new RepError("📅 مينفعش تاريخ الصرف يبقى بكرة أو بعده");
  const min = addDays(today, -expenseBackDays());
  if (!anyDate && d < min) throw new RepError(`📅 تقدر تسجل صرف لحد ${expenseBackDays()} أيام ورا بس (من ${dayLabel(min)})`, 400, { minDate: min });
  return d;
}
export async function createExpense(rep: RepConfig, body: Partial<ExpenseRequest>, opts: { anyDate?: boolean } = {}): Promise<{ receipt: RepReceipt; expense: RepExpenseRow; existing: boolean; docs: string[]; edit: Record<string, unknown> }> {
  if (isFactory(rep)) throw new RepError("المصنع ملوش خزنة مندوب", 400);
  if (!expensesEnabled()) throw new RepError("💸 الصرف لسه مستني الإدارة تأكد حسابات المصروفات — جرّب بعدين", 503);
  const uuid = typeof body.uuid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.uuid) ? body.uuid : "";
  if (!uuid) throw new RepError("uuid is required");
  const existing = await byUuid(uuid);
  if (existing && existing.repId !== rep.id) throw new RepError("طلب غلط", 403);
  const done = (e: RepExpense, again: boolean) => ({ receipt: expenseReceipt(e, again), expense: expenseRow(e), existing: again, docs: e.je ? [e.je] : [], edit: editOf(e) });
  // اتسجل قبل كده (الرد ضاع / ضغطة تانية) = نفس الإيصال - already recorded = the same receipt
  if (existing?.status === "cancelled") throw new RepError("🚫 الصرف ده اتلغى — اعمل صرف جديد", 409);
  if (existing && existing.status !== "failed") return done(existing, true);

  // البيانات (المحفوظة لو دي إعادة، وإلا اللي جاية) - the data (the stored ones on a retry, else the ones sent)
  const type = existing?.origType ?? clean(body.type, 20);
  const t = expenseTypeOf(type);
  if (!t) throw new RepError("اختار نوع الصرف");
  const amount = existing?.origAmount ?? r2(Math.max(0, num(typeof body.amount === "string" ? latin(body.amount) : body.amount)));
  if (!(amount > 0)) throw new RepError("اكتب مبلغ الصرف");
  const reason = existing?.reason ?? clean(body.reason, 200);
  // 📅 تاريخ الصرف (المحفوظ لو دي إعادة) - the expense date (the stored one on a retry)
  const date = existing?.date ?? checkExpenseDate(body.date, opts.anyDate);
  if (reason.replace(/\s/g, "").length < cfg.minReason) throw new RepError("لازم تكتب سبب الصرف", 400, { need: "reason" });

  // 💼 الخزنة والرصيد دلوقتي (السيرفر، مش الموبايل) - the box and its balance now (the server, not the phone)
  const treasury = existing?.treasury || (await boxOf(rep));
  const balance = (await accountBalances([treasury])).get(treasury) ?? 0;
  // ⏳ الصرف اللي لسه ما اتنزلش بيتشال من اللي معاه (الخزنة نفسها مبتقلش) - pending expenses come off what he holds (the box doesn't drop)
  const held = r2(balance - (await pendingTotal(rep.id)));
  if (!existing && amount > held + 0.009) throw new RepError(`المبلغ أكبر من اللي معاك (${held.toLocaleString("en-US")} ج.م)`, 400, { balance: held });

  // 📷 صورة البون (اختياري) - the receipt photo (optional)
  let photo = existing?.photo ?? null;
  if (!existing && typeof body.photo === "string" && body.photo) {
    const m = PHOTO.exec(body.photo);
    if (!m) throw new RepError("الصورة مش مقروءة — صوّرها تاني");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length > 3 * 1024 * 1024) throw new RepError("الصورة كبيرة أوي");
    if (blobConfigured()) {
      const blob = await put(`rep-expenses/${rep.id}-${Date.now()}.${m[1] === "jpeg" ? "jpg" : m[1]}`, bytes, { access: "private", addRandomSuffix: true, contentType: `image/${m[1]}`, token: blobToken() });
      photo = blob.pathname;
    }
  }

  // ⏳ بيتسجل "مستني التنزيل" من غير أي قيد في ERPNext: خزنة المندوب بتفضل زي ما هي، والإدارة بتنزّله من شاشة التوريد
  // Saved as pending with NO ERPNext entry: the rep's box stays as it is; the office posts it from the deposit sheet
  const rows = (await (await db()).query(
    `INSERT INTO ${TABLE} (uuid, rep_id, rep_name, van, type, amount, reason, photo, treasury, balance_before, balance_after, status, expense_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending', $12::date)
     ON CONFLICT (uuid) DO UPDATE SET status = 'pending', error = NULL, updated_at = now() WHERE ${TABLE}.status = 'failed'
     RETURNING *`,
    [uuid, rep.id, rep.name, rep.van, type, amount, reason, photo, treasury, existing?.balanceBefore ?? balance, r2((existing?.balanceBefore ?? held) - amount), date]
  )) as Record<string, unknown>[];
  if (rows[0]) return done(toExpense(rows[0]), false);
  const now = await byUuid(uuid);
  if (now && now.status !== "failed") return done(now, true);
  throw new RepError("الصرف ما اتسجلش — جرّب تاني", 502, { retry: true });
}
// ===== ⏳ الصرف اللي لسه ما اتنزلش + 💸 تنزيله (شاشة التوريد) - pending expenses + posting them (the deposit sheet) =====
async function pendingRows(repId: string | null): Promise<RepExpense[]> {
  if (!expenseStoreAvailable()) return [];
  const rows = (await (await db()).query(
    `SELECT * FROM ${TABLE} WHERE ($1::text IS NULL OR rep_id = $1) AND (status = 'pending' OR (status = 'posting' AND down_by IS NOT NULL)) ORDER BY ${DAY_SQL}, created_at`,
    [repId]
  )) as Record<string, unknown>[];
  return rows.map(toExpense).filter((e) => e.amount > 0);
}
export async function pendingTotal(repId: string): Promise<number> {
  return r2((await pendingRows(repId)).reduce((s, e) => s + e.amount, 0));
}
// كل المناديب: المستني لكل مندوب (للكارت) - every rep: the pending total per rep (for the card)
export async function pendingByRep(): Promise<Record<string, { amount: number; count: number }>> {
  const out: Record<string, { amount: number; count: number }> = {};
  for (const e of await pendingRows(null)) {
    const x = (out[e.repId] ??= { amount: 0, count: 0 });
    x.amount = r2(x.amount + e.amount);
    x.count += 1;
  }
  return out;
}
export async function pendingExpenses(repRaw: string): Promise<{ rep: { id: string; name: string }; expenses: RepExpenseRow[]; total: number }> {
  const rep = repById(repRaw);
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const list = await pendingRows(rep.id);
  return { rep: { id: rep.id, name: rep.name }, expenses: list.map(expenseRow), total: r2(list.reduce((s, e) => s + e.amount, 0)) };
}
// 💸 تنزيل صرف: قيد جديد معتمد مدين حساب المصروف (حسب النوع) / دائن الخزينة الرئيسية، بتاريخ الصرف، والملاحظة فيها المندوب +
// السبب + رقم الإيصال. مرة واحدة بس لكل صرف (المفتاح exp-000123 في cheque_no). المستخدمين "ALL" بس (الـ route بيفحص)
// Posting an expense: a NEW submitted JE debit the type's expense account / credit the main treasury, on the expense
// date, the remark = rep + reason + receipt no. Once per expense (key exp-000123 in cheque_no). "ALL" users only (the route checks)
export async function postExpensesDown(body: { rep?: unknown; ids?: unknown }, by: string): Promise<{ posted: RepExpenseRow[]; failed: { receiptNo: string; error: string }[]; docs: string[] }> {
  const rep = typeof body.rep === "string" ? repById(body.rep) : null;
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  if (!ids.length || ids.length > 100) throw new RepError("اختار الصرف اللي هيتنزل");
  const { main } = await treasuryAccounts();
  if (!main.account) throw new RepError("الخزينة الرئيسية مش متظبطة", 503);
  const sql = await db();
  const posted: RepExpenseRow[] = [];
  const failed: { receiptNo: string; error: string }[] = [];
  for (const id of ids) {
    // 🔒 قفل الصف: مستني، أو بيتنزل وواقف أكتر من 90 ثانية (الإعادة بتدوّر بالمفتاح الأول) - lock: pending, or posting stuck > 90 s
    const claimed = (await sql.query(
      `UPDATE ${TABLE} SET status = 'posting', down_by = $3, treasury = $4, error = NULL, updated_at = now()
       WHERE id = $1 AND rep_id = $2 AND (status = 'pending' OR (status = 'posting' AND down_by IS NOT NULL AND updated_at < now() - interval '90 seconds')) RETURNING *`,
      [id, rep.id, by, main.account]
    )) as Record<string, unknown>[];
    if (!claimed[0]) {
      failed.push({ receiptNo: expenseNoOf(id), error: "مش مستني التنزيل (اتنزل قبل كده أو حد بينزّله دلوقتي)" });
      continue;
    }
    const e = toExpense(claimed[0]);
    const t = expenseTypeOf(e.type);
    try {
      if (!t) throw new RepError(`نوع الصرف ${e.type} مش في الإعدادات`);
      const late = e.late ? `\n📅 متأخر — اتسجلت يوم ${dayLabel(cairoDateOf(e.createdAt))} ${cairoTimeOf(e.createdAt)}` : "";
      const je = await postJournal(expenseKey(e.id), main.account, [[t.account, e.amount, 0], [main.account, 0, e.amount]], `صرف - ${rep.name} - ${t.label} - ${e.reason} - ${e.receiptNo}${late}\n⬇️ اتنزل من شاشة التوريد (${by})`, e.date);
      const rows = (await sql.query(`UPDATE ${TABLE} SET status = 'posted', je = $2, down_at = now(), error = NULL, updated_at = now() WHERE id = $1 RETURNING *`, [e.id, je])) as Record<string, unknown>[];
      posted.push(expenseRow(toExpense(rows[0])));
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const { erpOutcomeUnknown, ErpUnavailableError } = await import("./erp");
      const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
      // مفيش رد: يفضل posting (الإعادة بتدوّر بالمفتاح)، وإلا يرجع مستني - no answer: stays posting (a retry looks the key up), else back to pending
      await sql.query(`UPDATE ${TABLE} SET status = $2, down_by = CASE WHEN $2 = 'pending' THEN NULL ELSE down_by END, treasury = CASE WHEN $2 = 'pending' THEN $4 ELSE treasury END, error = $3, updated_at = now() WHERE id = $1`, [e.id, unknown ? "posting" : "pending", msg.slice(0, 500), (await boxOf(rep).catch(() => e.treasury))]).catch(() => {});
      failed.push({ receiptNo: e.receiptNo, error: unknown ? "ERPNext مردش — دوس تاني (مش هيتسجل مرتين)" : msg.slice(0, 200) });
    }
  }
  return { posted, failed, docs: posted.map((p) => p.je).filter((n): n is string => !!n) };
}

// لسجل العمليات: ملخص + المبلغ - for the operations log: a summary + the amount
const editOf = (e: RepExpense) => ({
  summary: `💸 صرف ${e.receiptNo} (${e.repName}) — ${e.typeLabel} ${e.amount.toLocaleString("en-US")} ج.م — ${e.reason}${e.late ? ` — 📅 متأخر: بتاريخ ${dayLabel(e.date)}، اتسجل ${dayLabel(cairoDateOf(e.createdAt))} ${cairoTimeOf(e.createdAt)}` : ""}`,
  amount: e.amount,
  invoice: e.receiptNo,
  status: e.status === "posted" ? "ok" : e.status,
  ...(e.late ? { after: { expenseDate: e.date, enteredAt: e.createdAt } } : {}),
});

// ===== 🧾 إيصال صرف - the expense receipt =====
export function expenseReceipt(e: RepExpense, copy = false): RepReceipt {
  return {
    kind: "expense",
    name: e.receiptNo,
    temporary: false,
    date: cairoDateOf(e.createdAt),
    time: cairoTimeOf(e.createdAt),
    // 📅 تاريخ الصرف + وقت التسجيل (الاتنين على الإيصال) - the expense date + the entry time (both on the receipt)
    expenseDate: e.date,
    enteredAt: `${cairoDateOf(e.createdAt)} ${cairoTimeOf(e.createdAt)}`,
    late: e.late,
    repName: e.repName,
    van: e.van,
    customerName: "",
    items: [],
    subtotal: e.amount,
    discount: 0,
    total: e.amount,
    paid: e.amount,
    remaining: 0,
    paymentMethod: "💵 نقدي من خزنة المندوب",
    previousBalance: e.balanceBefore,
    newBalance: e.balanceAfter,
    companyName: app.companyName,
    thanks: app.thanks,
    note: e.reason,
    expenseType: e.typeLabel,
    cancelled: e.status === "cancelled",
    copy,
    edited: e.fixes.some((f) => f.state === "posted" && !f.gone),
  };
}

// ===== الصفوف للتطبيق والداشبورد - rows for the app and the dashboard =====
export interface RepExpenseRow {
  id: number;
  receiptNo: string;
  repId: string;
  repName: string;
  date: string; // 📅 تاريخ الصرف - the expense date
  time: string; // وقت التسجيل - the entry time
  late: boolean; // 📅 متأخر - backdated
  enteredDate: string; // يوم التسجيل - the entry day
  type: string;
  typeLabel: string;
  amount: number;
  reason: string;
  photo: boolean;
  before: number | null;
  after: number | null;
  status: ExpenseStatus;
  je: string | null;
  jeUrl?: string | null;
  error: string | null;
  fixes: (ExpenseFix & { jeUrl?: string | null; fromLabel: string; toLabel: string })[];
  downAt: string | null; // ⬇️ اتنزل امتى - when it was posted
  downBy: string | null;
}
const url = (je: string | null) => {
  if (!je) return null;
  try {
    return erpDocUrl("Journal Entry", je);
  } catch {
    return null;
  }
};
export function expenseRow(e: RepExpense): RepExpenseRow {
  return {
    id: e.id,
    receiptNo: e.receiptNo,
    repId: e.repId,
    repName: e.repName,
    date: e.date,
    time: cairoTimeOf(e.createdAt),
    late: e.late,
    enteredDate: cairoDateOf(e.createdAt),
    type: e.type,
    typeLabel: e.typeLabel,
    amount: e.amount,
    reason: e.reason,
    photo: !!e.photo,
    before: e.balanceBefore,
    after: e.balanceAfter,
    status: e.status,
    je: e.je,
    jeUrl: url(e.je),
    error: e.status === "posted" ? null : e.error,
    downAt: e.downAt,
    downBy: e.downBy,
    fixes: e.fixes.map((f) => ({ ...f, jeUrl: url(f.je), fromLabel: expenseTypeOf(f.fromType)?.label ?? f.fromType, toLabel: expenseTypeOf(f.toType)?.label ?? f.toType })),
  };
}
const byTypeOf = (rows: RepExpense[]) => {
  const m = new Map<string, { label: string; amount: number; count: number }>();
  for (const e of rows.filter(counts)) {
    const x = m.get(e.type) ?? { label: e.typeLabel, amount: 0, count: 0 };
    x.amount = r2(x.amount + e.amount);
    x.count += 1;
    m.set(e.type, x);
  }
  return Array.from(m.entries())
    .map(([type, v]) => ({ type, ...v }))
    .sort((a, b) => b.amount - a.amount);
};

// 📜 مصروفاتي (التطبيق): الشهر (?month=YYYY-MM) أو النهارده - my expenses: a month, else today
export async function repExpenses(rep: RepConfig, monthRaw: string | null) {
  const range = dayRange(monthRaw ? "month" : "today", { month: monthRaw ?? undefined, today: erpToday() });
  const rows = expenseStoreAvailable() ? await liveExpenses(await listBetween(rep.id, range.from, range.to)) : [];
  const shown = rows.filter((e) => e.status !== "failed" || Date.now() - Date.parse(e.createdAt) < 86_400_000);
  return {
    available: expenseStoreAvailable(),
    enabled: expensesEnabled(),
    month: range.month,
    from: range.from,
    to: range.to,
    expenses: shown.map(expenseRow),
    total: r2(rows.filter(counts).reduce((s, e) => s + e.amount, 0)),
    byType: byTypeOf(rows),
    types: EXPENSE_TYPES.map(({ id, label }) => ({ id, label })),
    minReason: cfg.minReason,
  };
}
export async function repExpenseReceipt(rep: RepConfig, id: number): Promise<RepReceipt> {
  const e = await getExpense(id);
  if (!e || e.repId !== rep.id) throw new RepError("الإيصال مش موجود", 404);
  const [live] = e.status === "cancelled" ? [{ ...e }] : await liveExpenses([e]);
  return expenseReceipt(live ?? { ...e, status: "cancelled" }, true);
}

// 💸 الداشبورد: ?rep=&range=&month=&day= - the dashboard list
export async function dashboardExpenses(repRaw: string | null, rangeRaw: string | null, monthRaw: string | null, dayRaw: string | null) {
  const rep = repRaw ? repById(repRaw) : null;
  if (repRaw && !rep) throw new RepError("المندوب مش موجود", 404);
  const range = dayRange((rangeRaw ?? "today") as DayRangeId, { month: monthRaw ?? undefined, day: dayRaw ?? undefined, today: erpToday() });
  if (!expenseStoreAvailable()) return { available: false, ...range, expenses: [], totals: { count: 0, amount: 0 }, byType: [], enabled: expensesEnabled() };
  const rows = await liveExpenses(await listBetween(rep?.id ?? null, range.from, range.to));
  const shown = rows.filter((e) => counts(e) || Date.now() - Date.parse(e.createdAt) < 7 * 86_400_000);
  const live = rows.filter(counts);
  return {
    available: true,
    enabled: expensesEnabled(),
    ...range,
    expenses: shown.map(expenseRow),
    totals: { count: live.length, amount: r2(live.reduce((s, e) => s + e.amount, 0)) },
    byType: byTypeOf(rows),
    types: EXPENSE_TYPES.map(({ id, label }) => ({ id, label })),
  };
}
// كارت المندوب: الشهر + النهارده لكل مندوب - the rep card: month + today per rep
export async function expensesSummary() {
  const today = erpToday();
  const month = today.slice(0, 7);
  if (!expenseStoreAvailable()) return { available: false, month, byRep: {}, total: { month: 0, today: 0, count: 0 } };
  const [rows, pending] = await Promise.all([liveExpenses(await listBetween(null, `${month}-01`, today)).then((l) => l.filter(counts)), pendingByRep()]);
  // ⏳ pending = الصرف اللي لسه ما اتنزلش (كل الأيام): بيتشال من النقدي اللي المفروض يسلّمه - not posted yet (any day): off the cash he hands over
  const byRep: Record<string, { month: number; monthCount: number; today: number; todayCount: number; pending: number; pendingCount: number }> = {};
  for (const [repId, p] of Object.entries(pending)) byRep[repId] = { month: 0, monthCount: 0, today: 0, todayCount: 0, pending: p.amount, pendingCount: p.count };
  for (const e of rows) {
    const x = (byRep[e.repId] ??= { month: 0, monthCount: 0, today: 0, todayCount: 0, pending: 0, pendingCount: 0 });
    x.month = r2(x.month + e.amount);
    x.monthCount += 1;
    if (e.date === today) {
      x.today = r2(x.today + e.amount);
      x.todayCount += 1;
    }
  }
  return { available: true, month, byRep, total: { month: r2(rows.reduce((s, e) => s + e.amount, 0)), today: r2(rows.filter((e) => e.date === today).reduce((s, e) => s + e.amount, 0)), count: rows.length } };
}
// 🖨️ تقرير اليوم: صرف المندوب في يوم - the daily report: a rep's expenses on a day
export async function expensesOfDay(repId: string, day: string): Promise<RepExpense[]> {
  if (!expenseStoreAvailable()) return [];
  return (await liveExpenses(await listBetween(repId, day, day))).filter(counts);
}
// 📋 المبيعات اليومية (لوحة المندوب): صرفه في فترة (المحسوب بس) - the rep panel's day list: his counted expenses in a period
export async function expensesBetween(repId: string, from: string, to: string): Promise<RepExpense[]> {
  if (!expenseStoreAvailable()) return [];
  return (await liveExpenses(await listBetween(repId, from, to))).filter(counts);
}
export async function expensePhotoPath(id: number): Promise<string | null> {
  return (await getExpense(id))?.photo ?? null;
}
export async function dashboardExpenseReceipt(id: number): Promise<RepReceipt> {
  const e = await getExpense(id);
  if (!e) throw new RepError("الإيصال مش موجود", 404);
  const [live] = e.status === "cancelled" ? [] : await liveExpenses([e]);
  return expenseReceipt(live ?? { ...e, status: "cancelled" }, true);
}

// ===== ✏️ التعديلات (الداشبورد): الصرف الجديد وتم الاطلاع - the add-ons log: new expenses + seen =====
export async function recentExpenses(days = 14): Promise<(RepExpenseRow & { seenAt: string | null })[] | null> {
  if (!expenseStoreAvailable()) return null;
  const from = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows = (await (await db()).query(`SELECT * FROM ${TABLE} WHERE created_at >= $1::timestamptz AND status IN ('pending', 'posted', 'cancelled') ORDER BY created_at DESC LIMIT 300`, [from])) as Record<string, unknown>[];
  const list = rows.map(toExpense);
  const live = new Map((await liveExpenses(list)).map((e) => [e.id, e]));
  return list.map((e) => ({ ...expenseRow(live.get(e.id) ?? { ...e, status: "cancelled" }), seenAt: e.seenAt }));
}
export async function markExpensesSeen(ids: number[] | null, by: string): Promise<number> {
  if (!expenseStoreAvailable()) return 0;
  const sql = await db();
  const rows = (ids === null
    ? await sql.query(`UPDATE ${TABLE} SET seen_at = now(), seen_by = $1 WHERE seen_at IS NULL RETURNING id`, [by])
    : await sql.query(`UPDATE ${TABLE} SET seen_at = now(), seen_by = $1 WHERE seen_at IS NULL AND id = ANY($2::bigint[]) RETURNING id`, [by, ids])) as unknown[];
  return rows.length;
}

// ===== ✏️ تصحيح من الإدارة (الأدمن بس): النوع و/أو المبلغ، بقيد جديد - an admin correction: type and/or amount, by a new JE =====
// المبلغ أقل: مدين الخزنة / دائن المصروف بالفرق. أكتر: مدين المصروف / دائن الخزنة بالفرق. النوع اتغير: المبلغ بيتنقل من حساب
// النوع القديم للجديد (لو الحسابين مختلفين). كله في قيد واحد متوازن
// Less: debit the box / credit the expense by the difference. More: debit the expense / credit the box. A new type: the
// amount moves from the old type's account to the new one (when they differ). All in one balanced JE
export function fixLines(e: RepExpense, toType: string, toAmount: number): [string, number, number][] {
  const from = expenseTypeOf(e.type)!;
  const to = expenseTypeOf(toType)!;
  const net = new Map<string, number>(); // موجب = مدين - positive = debit
  const add = (acc: string, v: number) => net.set(acc, r2((net.get(acc) ?? 0) + v));
  add(from.account, -e.amount);
  add(to.account, toAmount);
  add(e.treasury, e.amount - toAmount);
  return Array.from(net.entries())
    .filter(([, v]) => Math.abs(v) > 0.009)
    .map(([acc, v]) => [acc, v > 0 ? v : 0, v < 0 ? -v : 0] as [string, number, number]);
}
export async function fixExpense(body: { id?: unknown; type?: unknown; amount?: unknown; confirm?: unknown; action?: unknown }, by: string): Promise<{ edit: Record<string, unknown>; expense: RepExpenseRow; docs: string[] }> {
  const id = Number(body.id);
  if (!Number.isInteger(id)) throw new RepError("id is required");
  const raw = await getExpense(id);
  if (!raw) throw new RepError("الصرف مش موجود", 404);
  const [e] = raw.status === "posted" || raw.status === "pending" ? await liveExpenses([raw]) : [];
  if (!e) throw new RepError(raw.status === "cancelled" ? "🚫 الصرف ده اتلغى" : "الصرف ده ما اتسجلش — مفيش حاجة تتصحح", 409);
  const toType = typeof body.type === "string" && body.type ? body.type : e.type;
  if (!expenseTypeOf(toType)) throw new RepError("نوع غلط");
  const toAmount = body.amount === undefined || body.amount === null || body.amount === "" ? e.amount : r2(num(typeof body.amount === "string" ? latin(body.amount) : body.amount));
  if (!(toAmount > 0)) throw new RepError("المبلغ لازم يبقى أكبر من صفر (للإلغاء: من سجل العمليات)");
  if (toType === e.type && Math.abs(toAmount - e.amount) < 0.009) throw new RepError("مفيش تغيير");
  const lines = fixLines(e, toType, toAmount);
  const summary = `✏️ تصحيح صرف ${e.receiptNo} (${e.repName}): ${e.typeLabel} ${e.amount.toLocaleString("en-US")} ← ${expenseTypeOf(toType)!.label} ${toAmount.toLocaleString("en-US")} ج.م`;
  if (body.action === "preview") return { edit: { summary, lines, amount: toAmount, invoice: e.receiptNo, status: "preview" }, expense: expenseRow(e), docs: [] };
  if (typeof body.confirm !== "string" || body.confirm.trim() !== "تأكيد") throw new RepError('اكتب "تأكيد" عشان التصحيح يتسجل');
  const n = e.fixes.length + 1;
  if (n > 99) throw new RepError("تصحيحات كتير أوي على الصرف ده");
  const fix: ExpenseFix = { n, at: new Date().toISOString(), by, fromType: e.type, toType, fromAmount: e.amount, toAmount, je: null, state: "posting", error: null };
  await saveFixes(e.id, [...raw.fixes, fix]);
  try {
    // لو الحسابات اتساوت (نفس الحساب للنوعين ونفس المبلغ): من غير قيد. ⏳ لسه ما اتنزلش: من غير قيد خالص (التنزيل بالأرقام الجديدة)
    // Same accounts, same amount: no JE. Pending: no JE at all (it is posted later with the new figures)
    fix.je = lines.length && e.status !== "pending" ? await postJournal(expenseKey(e.id, n), e.treasury, lines, `تصحيح صرف - ${e.repName} - ${e.receiptNo} - ${summary} - ${by}`) : null;
    fix.state = "posted";
  } catch (error) {
    fix.state = "failed";
    fix.error = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  }
  const saved = (await saveFixes(e.id, [...raw.fixes, fix])) ?? raw;
  if (fix.state === "failed") throw new RepError(`التصحيح ما اتسجلش: ${fix.error}`, 502);
  const [live] = await liveExpenses([saved]);
  return { edit: { summary, amount: toAmount, invoice: e.receiptNo, status: "posted", before: { type: e.type, amount: e.amount }, after: { type: toType, amount: toAmount } }, expense: expenseRow(live ?? saved), docs: fix.je ? [fix.je] : [] };
}
