// 💼 خزنة المندوب: الرصيد لايف من GL في ERPNext، حركات النهارده، وطلبات / عمليات التصفير (تحويل داخلي من خزنة المندوب
// للخزينة الرئيسية). كل حاجة متسجلة في Neon (rep_treasury_settlements): الطلب، مين أكد، الـ Payment Entry، المبالغ.
// الكتابة الوحيدة في ERPNext: Payment Entry جديد "Internal Transfer" (erpInternalTransfer)، والمفتاح في reference_no
// عشان الضغطتين / الإعادة عمرها ما تعمل اتنين. عمره ما بيلغي / يعدّل / يمسح حاجة
// التصفير من الداشبورد بس (الدخول الرئيسي) — مفيش طلبات تصفير من المندوب خلاص (خزنتي = عرض بس)
// A rep's cash box: the live GL balance from ERPNext, today's movements, and settlements (an
// Internal Transfer from the rep's box to the main treasury). Everything logged in Neon (rep_treasury_settlements): the
// request, who confirmed, the Payment Entry, the amounts. The only ERPNext write: a NEW "Internal Transfer" Payment Entry
// (erpInternalTransfer), its key in reference_no so a double click / a retry never makes two. Never cancels / edits / deletes
import { isNeonError, neon, NeonQueryFunction, queueWrite, softWrite } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpInternalTransfer, erpOutcomeUnknown, erpPost, erpToday, ErpUnavailableError } from "./erp";
import { FACTORY, isFactory, RepConfig, repById } from "./rep-auth";
import { payTargets, RepError } from "./rep-sales";
import { stripActor } from "./actor-context";

const app = dashboardConfig.sales.repApp;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ===== الحسابات - the accounts =====
// خزنة كل مندوب = الحساب الافتراضي لطريقة الدفع بتاعته (نفس اللي فلوس الفواتير والتحصيل النقدي بتدخله)،
// والخزينة الرئيسية = حساب repApp.modeOfPayment (المصنع بيستلم فيها على طول)
// Each rep's box = his Mode of Payment's default account (where his invoice and collection cash goes);
// the main treasury = repApp.modeOfPayment's account (the factory receives straight into it)
export type TreasuryAccount = { repId: string; repName: string; mode: string; account: string | null; problem: string | null };
export async function treasuryAccounts(): Promise<{ main: { mode: string; account: string | null }; reps: TreasuryAccount[] }> {
  const [mainTargets, ...repTargets] = await Promise.all([payTargets(FACTORY), ...dashboardConfig.sales.reps.map((r) => payTargets(r))]);
  const main = { mode: mainTargets.cash.label, account: mainTargets.cash.account };
  const reps = dashboardConfig.sales.reps.map((r, i) => {
    const t = repTargets[i].cash;
    const own = !!t.account && t.account !== main.account;
    return {
      repId: r.id,
      repName: r.name,
      mode: t.label,
      account: own ? t.account : null,
      problem: t.problem ?? (own ? null : `المندوب ملوش خزنة لوحده (طريقة الدفع "${t.label}" بتروح الخزينة الرئيسية)`),
    };
  });
  return { main, reps };
}

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// الرصيد من GL (مدين − دائن، من غير الملغي) - the GL balance (debit − credit, no cancelled entries)
export async function accountBalances(accounts: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(accounts.map((a) => [a, 0]));
  if (!accounts.length) return out;
  const rows = await list<{ account: string; bal: number }>({
    doctype: "GL Entry",
    filters: [["account", "in", accounts], ["is_cancelled", "=", 0]],
    fields: ["account", "sum(debit) - sum(credit) as bal"],
    group_by: "account",
  });
  for (const r of rows) out.set(r.account, r2(num(r.bal)));
  return out;
}

// ===== Neon =====
export type SettlementKind = "request" | "direct" | "fix";
// cancelled = طلب قديم من المندوب اتلغى (التصفير من الإدارة بس) - an old rep request, cancelled (settling is office-only)
export type SettlementStatus = "pending" | "approving" | "approved" | "rejected" | "failed" | "cancelled";
export interface Settlement {
  id: number;
  key: string; // uuid من الموبايل / الداشبورد، أو fix-<PE> - the client uuid, or fix-<PE>
  kind: SettlementKind;
  status: SettlementStatus;
  repId: string;
  repName: string;
  fromAccount: string;
  toAccount: string;
  requested: number; // اللي المندوب كتبه (أو اللي الإدارة كتبته) - what the rep (or the office) typed
  balanceAtRequest: number | null;
  amount: number | null; // اللي اتحوّل فعلا - what was actually transferred
  note: string;
  pe: string | null;
  peUrl?: string | null;
  rejectReason: string | null;
  error: string | null;
  createdBy: string;
  decidedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
  forDay: string | null; // 📅 اليوم النقدي اللي التوريد ده تبعه - the cash day this deposit is for
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_treasury_settlements (
     id bigserial PRIMARY KEY,
     key text NOT NULL UNIQUE,
     kind text NOT NULL DEFAULT 'request',
     status text NOT NULL DEFAULT 'pending',
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     from_account text NOT NULL DEFAULT '',
     to_account text NOT NULL DEFAULT '',
     requested numeric NOT NULL DEFAULT 0,
     balance_at_request numeric,
     amount numeric,
     note text NOT NULL DEFAULT '',
     pe text,
     reject_reason text,
     error text,
     created_by text NOT NULL DEFAULT '',
     decided_by text,
     created_at timestamptz NOT NULL DEFAULT now(),
     decided_at timestamptz)`,
  `CREATE INDEX IF NOT EXISTS rep_treasury_settlements_rep ON rep_treasury_settlements (rep_id, created_at DESC)`,
  // طلب مفتوح واحد بس لكل مندوب - one open request per rep only
  // قفل 60 ثانية وقت التسجيل: طلبين في نفس اللحظة عمرهم ما يعملوا تحويلين - a 60 s lease while posting: two
  // simultaneous requests never post twice
  `ALTER TABLE rep_treasury_settlements ADD COLUMN IF NOT EXISTS locked_until timestamptz`,
  // 📅 التوريد تبع أنهي يوم نقدي - which cash day a deposit is for
  `ALTER TABLE rep_treasury_settlements ADD COLUMN IF NOT EXISTS for_day text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS rep_treasury_one_open ON rep_treasury_settlements (rep_id) WHERE kind = 'request' AND status IN ('pending', 'approving')`,
  // مفيش طلبات تصفير من المندوب خلاص: أي طلب مفتوح بيتقفل (مش بيتمسح) - no more rep requests: any open one is closed (never deleted)
  `UPDATE rep_treasury_settlements SET status = 'cancelled', reject_reason = 'اتلغى - التصفير من الإدارة بس', decided_by = 'النظام', decided_at = now()
     WHERE kind = 'request' AND status = 'pending'`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      for (const statement of SCHEMA) await sql.query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  await ready;
  return client;
}
export const treasuryStoreAvailable = () => basketDatabaseUrl() !== null;

const peUrl = (pe: string | null) => {
  if (!pe) return null;
  try {
    return erpDocUrl("Payment Entry", pe);
  } catch {
    return null;
  }
};
const toSettlement = (r: Record<string, unknown>): Settlement => ({
  id: Number(r.id),
  key: String(r.key),
  kind: String(r.kind) as SettlementKind,
  status: String(r.status) as SettlementStatus,
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  fromAccount: String(r.from_account ?? ""),
  toAccount: String(r.to_account ?? ""),
  requested: r2(num(r.requested)),
  balanceAtRequest: r.balance_at_request === null || r.balance_at_request === undefined ? null : r2(num(r.balance_at_request)),
  amount: r.amount === null || r.amount === undefined ? null : r2(num(r.amount)),
  note: String(r.note ?? ""),
  pe: r.pe ? String(r.pe) : null,
  peUrl: peUrl(r.pe ? String(r.pe) : null),
  rejectReason: r.reject_reason ? String(r.reject_reason) : null,
  error: r.error ? String(r.error) : null,
  createdBy: String(r.created_by ?? ""),
  decidedBy: r.decided_by ? String(r.decided_by) : null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
  forDay: r.for_day ? String(r.for_day) : null,
});

// 📅 التوريدات المتربطة بأيام: الدفعة ← اليوم - deposits linked to days: PE → day
export async function settlementDays(repId: string): Promise<Map<string, string>> {
  if (!treasuryStoreAvailable()) return new Map();
  const sql = await db();
  const rows = (await sql.query(`SELECT pe, for_day FROM rep_treasury_settlements WHERE rep_id = $1 AND status = 'approved' AND pe IS NOT NULL AND for_day IS NOT NULL`, [repId])) as Record<string, unknown>[];
  return new Map(rows.map((r) => [String(r.pe), String(r.for_day)]));
}

async function byKey(key: string): Promise<Settlement | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM rep_treasury_settlements WHERE key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toSettlement(rows[0]) : null;
}
export async function listSettlements(days = 14): Promise<Settlement[]> {
  const sql = await db();
  const rows = (await sql.query(
    `SELECT * FROM rep_treasury_settlements WHERE status = 'approving' OR created_at > now() - ($1::int * interval '1 day') ORDER BY id DESC LIMIT 300`,
    [days]
  )) as Record<string, unknown>[];
  return rows.map(toSettlement);
}

// ===== ERPNext: التحويل الداخلي - the Internal Transfer =====
const cleanAmount = (raw: unknown): number => {
  const v = r2(Number(raw));
  if (!Number.isFinite(v) || v <= 0) throw new RepError("اكتب مبلغ أكبر من صفر");
  if (v > 10_000_000) throw new RepError("المبلغ كبير قوي");
  return v;
};
// الإعادة: الأول بندوّر بالمفتاح (reference_no) - a retry first looks the key up (reference_no)
async function peByKey(key: string): Promise<string | null> {
  const rows = await list<{ name: string }>({ doctype: "Payment Entry", filters: [["reference_no", "=", key], ["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"]], fields: ["name"], limit_page_length: 1 });
  return rows[0]?.name ?? null;
}
// allowed = الحسابات المسموحة (افتراضي: الخزينة الرئيسية + خزن المناديب؛ تغيير طريقة الدفع بيزود المحافظ)
// allowed = the permitted accounts (default: the main treasury + the reps' boxes; a payment-method change adds the wallets)
// date: 📅 تصحيح (تغيير طريقة دفع) بتاريخ يوم الفاتورة / التحصيل، وإلا النهارده - a correction on its invoice's / collection's day, else today
export async function postTransfer(p: { key: string; from: string; to: string; mode: string; amount: number; remarks: string; allowed?: string[]; date?: string }): Promise<string> {
  const found = await peByKey(p.key);
  if (found) return found;
  const { main, reps } = await treasuryAccounts();
  // 🔒 الخزينة الرئيسية: الدخول ليها «⬆️ توريد» بس (من خزنة مندوب)، والخروج منها ممنوع على التطبيقات
  // The main treasury: in = a deposit only (from a rep's box); out = never from the apps
  if (p.from === main.account) throw new RepError("🔒 مفيش حاجة في التطبيقات بتطلع من الخزينة الرئيسية");
  // 🧾 أو توريد من حساب التسوية بتاع مندوب (tsw-…) - or a deposit from a rep's تسوية account (tsw-…)
  const tasweya = Object.values((app as { tasweya?: { accounts: Record<string, string> } }).tasweya?.accounts ?? {});
  const okDeposit = (/^settle-/.test(p.key) && reps.some((r) => r.account === p.from)) || (/^tsw-dep-/.test(p.key) && tasweya.includes(p.from));
  if (p.to === main.account && !okDeposit) throw new RepError("🔒 الدخول للخزينة الرئيسية بـ «⬆️ توريد» من خزنة مندوب (أو التسوية بتاعته) بس");
  const allowed = p.allowed ?? [main.account, ...reps.map((r) => r.account)].filter((a): a is string => !!a);
  const today = p.date && p.date <= erpToday() ? p.date : erpToday();
  const currency = (await list<{ name: string; account_currency: string }>({ doctype: "Account", filters: [["name", "in", [p.from, p.to]]], fields: ["name", "account_currency"] })).reduce(
    (m, a) => m.set(a.name, a.account_currency),
    new Map<string, string>()
  );
  return erpInternalTransfer(allowed, {
    doctype: "Payment Entry",
    payment_type: "Internal Transfer",
    company: app.company,
    posting_date: today,
    mode_of_payment: p.mode,
    paid_from: p.from,
    paid_to: p.to,
    paid_from_account_currency: currency.get(p.from) ?? "EGP",
    paid_to_account_currency: currency.get(p.to) ?? "EGP",
    paid_amount: p.amount,
    received_amount: p.amount,
    source_exchange_rate: 1,
    target_exchange_rate: 1,
    reference_no: p.key,
    reference_date: today,
    custom_remarks: 1,
    remarks: p.remarks,
    cost_center: app.costCenter,
    branch: app.branch,
    docstatus: 1,
  });
}

// تنفيذ صف مقفول (approving): التحويل وبعدين approved. لو ERPNext مردش: الصف يفضل approving والمحاولة الجاية بتدوّر بالمفتاح
// Run a locked (approving) row: the transfer, then approved. If ERPNext didn't answer: it stays approving and the next try looks the key up
// 🔑 مفتاح ERPNext من مفتاح الشاشة (مش رقم صف Neon): الإعادة بتلاقي نفس التحويل، Neon شغال أو لأ
// The ERPNext key comes from the sheet's key (not a Neon row id): a retry finds the same transfer, Neon up or not
const erpSettleKey = (key: string) => `settle-${key}`;
async function execute(row: Settlement, amount: number, by: string, remarks: string, mode: string, date?: string): Promise<Settlement> {
  const sql = await db();
  try {
    // صف قديم قبل المفتاح الجديد (settle-<رقم الصف>) - a row from before the new key (settle-<row id>)
    const pe = (await peByKey(`settle-${String(row.id).padStart(6, "0")}`)) ?? (await postTransfer({ key: erpSettleKey(row.key), from: row.fromAccount, to: row.toAccount, mode, amount, remarks, date }));
    // التحويل اتعمل: لو Neon وقع دلوقتي التحديث بيستنى في الطابور، والتوريد ناجح - the transfer exists: if Neon fails now the update is queued and the deposit still succeeds
    const done = { ...row, status: "approved" as const, amount, pe, decidedBy: by, decidedAt: new Date().toISOString(), error: null };
    try {
      const rows = (await sql.query(
        `UPDATE rep_treasury_settlements SET status = 'approved', amount = $2, pe = $3, decided_by = $4, decided_at = now(), error = NULL, locked_until = NULL WHERE id = $1 RETURNING *`,
        [row.id, amount, pe, by]
      )) as Record<string, unknown>[];
      return rows[0] ? toSettlement(rows[0]) : done;
    } catch (e) {
      if (!isNeonError(e)) throw e;
      await softWrite(sql, `UPDATE rep_treasury_settlements SET status = 'approved', amount = $2, pe = $3, decided_by = $4, decided_at = now(), error = NULL, locked_until = NULL WHERE key = $1`, [row.key, amount, pe, by], `settlement ${row.key}`);
      return done;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
    // مفيش رد: يفضل مقفول (approving) عشان محدش يعمله تاني لحد ما يتشاف - no answer: stays locked until looked up
    await sql.query(`UPDATE rep_treasury_settlements SET status = $2, error = $3, locked_until = NULL WHERE id = $1`, [row.id, unknown ? "approving" : row.kind === "request" ? "pending" : "failed", message.slice(0, 500)]).catch(() => undefined);
    throw new RepError(unknown ? "ERPNext مردش — اضغط تأكيد تاني (مش هيتعمل مرتين)" : `التحويل ما اتعملش: ${message}`, unknown ? 503 : 502);
  }
}

const cairoDate = () => erpToday();

// ✂️ "(جزء 1 من 2)" في ملاحظات تحصيل متقسم - the part marker in a split collection's remarks
export const splitNote = (remarks: string) => {
  const m = /\(جزء (\d+) من (\d+)\)/.exec(remarks);
  return m ? `✂️ جزء ${m[1]} من ${m[2]} — الباقي بطريقة تانية` : null;
};

// ===== المندوب: خزنتي - the rep: my box =====
// 💸 قيد صرف من التطبيق (الملاحظة في ERPNext): النوع والسبب - an app expense JE (its remark): the type and reason
// late: «📅 متأخر — اتسجلت يوم …» (السطر التاني) لو الصرف اتسجل بتاريخ قبل يوم التسجيل - set when backdated (2nd line)
export function expenseRemark(remarks: string | null | undefined): { type: string; reason: string; no: string; late: string | null } | null {
  const text = stripActor((remarks ?? "").split("\n")[0]);
  const late = /📅 متأخر[^\n]*/.exec(remarks ?? "")?.[0] ?? null;
  if (/^تصحيح صرف - /.test(text)) return { type: "✏️ تصحيح صرف", reason: /(EXP-\d+)/.exec(text)?.[1] ?? "", no: /(EXP-\d+)/.exec(text)?.[1] ?? "", late: null };
  const m = /^صرف - .*? - (.+?) - (.*) - (EXP-\d+)\s*$/.exec(text);
  return m ? { type: m[1], reason: m[2], no: m[3], late } : null;
}
export interface TreasuryMove {
  pe: string;
  time: string; // HH:mm
  kind: "sale" | "collection" | "settlement" | "change" | "edit" | "expense" | "in" | "out"; // expense = 💸 صرف، change = ✏️ تغيير طريقة دفع، edit = ✏️ تعديل فاتورة (مدفوع ← آجل)
  party: string;
  amount: number; // موجب = دخل الخزنة، سالب = خرج - positive = in, negative = out
  note?: string; // ✂️ "جزء 1 من 2" لتحصيل متقسم (النقدي بس في الخزنة) - a split collection's part (only the cash is in the box)
}
export interface RepTreasury {
  available: boolean;
  account: string | null;
  problem: string | null;
  balance: number | null;
  today: { sales: number; collections: number; settlements: number; expenses: number; other: number; moves: TreasuryMove[] };
  lastSettlement: { date: string; amount: number; pe: string } | null;
}

export async function repTreasury(rep: RepConfig): Promise<RepTreasury> {
  if (isFactory(rep)) throw new RepError("المصنع بيستلم في الخزينة الرئيسية على طول", 400);
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  const empty = { sales: 0, collections: 0, settlements: 0, expenses: 0, other: 0, moves: [] as TreasuryMove[] };
  if (!mine.account) return { available: false, account: null, problem: mine.problem, balance: null, today: empty, lastSettlement: null };
  const today = cairoDate();
  const account = mine.account;
  const fields = ["name", "payment_type", "party_name", "paid_amount", "reference_no", "paid_from", "paid_to", "creation", "posting_date", "remarks"];
  const [balances, ins, outs, last, jes] = await Promise.all([
    accountBalances([account]),
    list<Record<string, string | number>>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["posting_date", "=", today], ["paid_to", "=", account]], fields }),
    list<Record<string, string | number>>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["posting_date", "=", today], ["paid_from", "=", account]], fields }),
    list<{ name: string; posting_date: string; paid_amount: number }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "=", account], ["paid_to", "=", main.account ?? ""]],
      fields: ["name", "posting_date", "paid_amount"],
      order_by: "posting_date desc, creation desc",
      limit_page_length: 1,
    }),
    // قيود النهارده على الخزنة (✏️ تعديل فاتورة: مدفوع ← آجل) - today's JEs on the box (invoice edit: paid → credit)
    list<{ voucher_no: string; debit: number; credit: number; creation: string; remarks: string | null }>({
      doctype: "GL Entry",
      filters: [["account", "=", account], ["posting_date", "=", today], ["voucher_type", "=", "Journal Entry"], ["is_cancelled", "=", 0]],
      fields: ["voucher_no", "debit", "credit", "creation", "remarks"],
    }).catch(() => []),
  ]);
  // ✏️ تصحيح فاتورة يوم قبل كده (آجل ← مدفوع / تغيير طريقة / مدفوع ← آجل): بيتحسب على يوم الفاتورة، مش على النهارده.
  // بيبان في الحركات بس من غير ما يدخل في أرقام النهارده - a correction of an earlier day's invoice counts on the invoice's day,
  // not today: listed in the moves, kept out of today's figures
  const { collectionDates, correctedCollection, correctionInvoice, dm, fixedPayment, invoiceDates, paymentDates } = await import("./correction-days");
  const corrPes = ins.filter((p) => p.payment_type === "Receive" && /^edit-\d{6}$/.test(String(p.reference_no ?? ""))).map((p) => String(p.name));
  const PER = "`tabPayment Entry Reference`";
  const peInv = corrPes.length
    ? new Map(
        (
          await list<{ name: string; inv: string }>({ doctype: "Payment Entry", filters: [["name", "in", corrPes]], fields: ["name", `${PER}.reference_name as inv`] }).catch(() => [])
        ).map((r) => [r.name, r.inv])
      )
    : new Map<string, string>();
  const corrInv = (v: { voucherType: string; paymentType?: string | null; referenceNo?: string | null; remarks?: string | null; name: string }) =>
    correctionInvoice({ ...v, invoices: peInv.has(v.name) ? [peInv.get(v.name)!] : undefined });
  const corrNames = [
    ...[...ins, ...outs].map((p) => corrInv({ voucherType: "Payment Entry", paymentType: String(p.payment_type), referenceNo: String(p.reference_no ?? ""), remarks: String(p.remarks ?? ""), name: String(p.name) })),
    ...jes.map((j) => corrInv({ voucherType: "Journal Entry", remarks: j.remarks, name: j.voucher_no })),
  ].filter((x): x is string => !!x);
  const fixes = new Map(
    ins.map((p) => [String(p.name), fixedPayment({ voucherType: "Payment Entry", paymentType: String(p.payment_type), referenceNo: String(p.reference_no ?? "") })] as const).filter((x): x is [string, string] => !!x[1])
  );
  // ✏️ تصحيح تحصيل (طريقة / مبلغ) على يوم التحصيل - a collection correction on the collection's day
  const colOf = new Map<string, string>();
  for (const p of [...ins, ...outs]) {
    const col = correctedCollection({ voucherType: "Payment Entry", paymentType: String(p.payment_type), referenceNo: String(p.reference_no ?? ""), remarks: String(p.remarks ?? "") });
    if (col) colOf.set(String(p.name), col);
  }
  for (const j of jes) {
    const col = correctedCollection({ voucherType: "Journal Entry", remarks: j.remarks });
    if (col) colOf.set(j.voucher_no, col);
  }
  const [invDay, peDay, colDay] = await Promise.all([
    invoiceDates(corrNames).catch(() => new Map<string, string>()),
    paymentDates(Array.from(fixes.values())).catch(() => new Map<string, string>()),
    collectionDates(Array.from(colOf.values())).catch(() => new Map<string, string>()),
  ]);
  // يوم الفاتورة (أو الدفعة الأصلية في تصحيح الخزنة) لو قبل النهارده، وإلا null - the invoice's (or the fixed payment's) day when before today
  const earlier = (inv: string | null, pe?: string) => {
    const d = (inv ? invDay.get(inv) : undefined) ?? (pe && fixes.has(pe) ? peDay.get(fixes.get(pe)!) : undefined) ?? (pe && colOf.has(pe) ? colDay.get(colOf.get(pe)!) : undefined);
    return d && d < today ? d : null;
  };
  // 🧾 التسوية: اللي اتنقل للتسوية بيتطوى جوه سطر المستند (اللي اتنقل كله مش بيبان) - the تسوية: moved parts fold into the doc's row
  const { foldMap, tasweyaNote } = await import("./rep-tasweya");
  const fold = foldMap(jes.map((j) => ({ voucher_type: "Journal Entry", voucher_no: j.voucher_no, debit: j.debit, credit: j.credit, remarks: j.remarks })));
  const todayDocs = new Set([...ins, ...outs].map((p) => String(p.name)));
  const moves: TreasuryMove[] = [];
  const t = { ...empty };
  for (const p of ins) {
    const amount = r2(num(p.paid_amount) + (fold.get(String(p.name))?.amount ?? 0));
    if (Math.abs(amount) < 0.005) continue;
    const prior = earlier(corrInv({ voucherType: "Payment Entry", paymentType: String(p.payment_type), referenceNo: String(p.reference_no ?? ""), remarks: String(p.remarks ?? ""), name: String(p.name) }), String(p.name));
    if (prior) {
      const fix = fixes.has(String(p.name));
      moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind: "edit", party: String(p.party_name ?? p.paid_from ?? ""), amount, note: fix ? `🛠️ تصحيح دفعة يوم ${dm(prior)} (كانت في الخزينة الرئيسية) — محسوب على يومها` : `✏️ تصحيح ${colOf.has(String(p.name)) ? "تحصيل" : "فاتورة"} يوم ${dm(prior)} — محسوب على يومه` });
      continue;
    }
    const kind: TreasuryMove["kind"] =
      p.payment_type === "Receive" ? (/^COL-/.test(String(p.reference_no ?? "")) ? "collection" : "sale") : /^paychg-/.test(String(p.reference_no ?? "")) ? "change" : "in";
    const split = kind === "collection" ? splitNote(String(p.remarks ?? "")) : null;
    moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind, party: String(p.party_name ?? (p.payment_type === "Internal Transfer" ? p.paid_from : "")), amount, ...(split ? { note: split } : {}) });
    if (kind === "sale") t.sales += amount;
    else if (kind === "collection") t.collections += amount;
    else t.other += amount;
  }
  for (const p of outs) {
    const amount = r2(num(p.paid_amount) - (fold.get(String(p.name))?.amount ?? 0));
    if (Math.abs(amount) < 0.005) continue;
    const prior = earlier(corrInv({ voucherType: "Payment Entry", paymentType: String(p.payment_type), referenceNo: String(p.reference_no ?? ""), remarks: String(p.remarks ?? ""), name: String(p.name) }), String(p.name));
    if (prior) {
      moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind: "edit", party: String(p.party_name ?? p.paid_to ?? ""), amount: -amount, note: `✏️ تصحيح ${colOf.has(String(p.name)) ? "تحصيل" : "فاتورة"} يوم ${dm(prior)} — محسوب على يومه` });
      continue;
    }
    const kind: TreasuryMove["kind"] =
      p.payment_type === "Internal Transfer" && /^paychg-/.test(String(p.reference_no ?? "")) ? "change" : p.payment_type === "Internal Transfer" && p.paid_to === main.account ? "settlement" : "out";
    moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind, party: String(p.party_name ?? p.paid_to ?? ""), amount: -amount });
    if (kind === "settlement") t.settlements += amount;
    else t.other -= amount;
  }
  for (const j of jes) {
    const amount = r2(num(j.debit) - num(j.credit));
    const tn = tasweyaNote(j.remarks);
    if (tn && (tn.kind === "moved" || tn.kind === "oldOut") && todayDocs.has(tn.doc)) continue;
    if (tn) {
      moves.push({ pe: j.voucher_no, time: String(j.creation).slice(11, 16), kind: amount > 0 ? "in" : "out", party: "🧾 التسوية", amount, note: tn.kind === "return" ? "↩️ رجع من التسوية" : tn.kind === "opening" ? "📦 اتنقل للتسوية" : "🧾 التسوية" });
      t.other += amount;
      continue;
    }
    const inv = /تعديل فاتورة (\S+)/.exec(j.remarks ?? "")?.[1];
    // 💸 صرف / تصحيح صرف: «صرف - المندوب - النوع - السبب - EXP-…» - an expense (or its correction)
    const exp = expenseRemark(j.remarks);
    if (exp) {
      moves.push({ pe: j.voucher_no, time: String(j.creation).slice(11, 16), kind: "expense", party: exp.type, amount, note: exp.late ? `${exp.reason} · ${exp.late}` : exp.reason });
      t.expenses -= amount;
      continue;
    }
    const prior = earlier(inv ?? null, j.voucher_no);
    moves.push({ pe: j.voucher_no, time: String(j.creation).slice(11, 16), kind: inv || colOf.has(j.voucher_no) ? "edit" : amount > 0 ? "in" : "out", party: inv ?? colOf.get(j.voucher_no) ?? "", amount, ...(prior ? { note: `✏️ تصحيح ${inv ? "فاتورة" : "تحصيل"} يوم ${dm(prior)} — محسوب على يومه` } : {}) });
    if (!prior) t.other += amount;
  }
  moves.sort((a, b) => b.time.localeCompare(a.time));
  return {
    available: true,
    account,
    problem: null,
    balance: balances.get(account) ?? 0,
    today: { sales: r2(t.sales), collections: r2(t.collections), settlements: r2(t.settlements), expenses: r2(t.expenses), other: r2(t.other), moves },
    lastSettlement: last[0] ? { date: String(last[0].posting_date), amount: r2(num(last[0].paid_amount)), pe: last[0].name } : null,
  };
}

// ===== الداشبورد - the dashboard =====
export interface TreasuryOverview {
  available: boolean; // Neon متظبط - Neon configured
  main: { account: string | null; balance: number | null };
  reps: { repId: string; repName: string; account: string | null; problem: string | null; balance: number | null }[];
  totalWithReps: number;
  settlements: Settlement[];
}
export async function treasuryOverview(): Promise<TreasuryOverview> {
  const { main, reps } = await treasuryAccounts();
  const accounts = [main.account, ...reps.map((r) => r.account)].filter((a): a is string => !!a);
  const [balances, settlements] = await Promise.all([accountBalances(accounts), treasuryStoreAvailable() ? listSettlements().catch(() => [] as Settlement[]) : Promise.resolve([] as Settlement[])]);
  const rows = reps.map((r) => ({
    repId: r.repId,
    repName: r.repName,
    account: r.account,
    problem: r.problem,
    balance: r.account ? balances.get(r.account) ?? 0 : null,
  }));
  return {
    available: treasuryStoreAvailable(),
    main: { account: main.account, balance: main.account ? balances.get(main.account) ?? 0 : null },
    reps: rows,
    totalWithReps: r2(rows.reduce((s, r) => s + (r.balance ?? 0), 0)),
    settlements,
  };
}

// «توريد نقدية يوم <YYYY-MM-DD> - <المندوب> - [<اليوزر>]» + الملاحظة: اليوم في الملاحظة نفسها، فـ ERPNext لوحده بيكفي يعرف التوريد تبع أنهي يوم
// The day is in the remark itself, so ERPNext alone tells which day a deposit closes (Neon is only a cache)
const settleRemarks = (repName: string, by = "", note = "", day: string | null = null) =>
  // ↩️ for_day = ret:<القيد>@<التاريخ> = توريد مبلغ راجع من التسوية - a return's deposit
  day && /^ret:[^@]+@\d{4}-\d{2}-\d{2}$/.test(day)
    ? `توريد مبلغ راجع من التسوية ${day.split("@")[1]} - ${repName}${by ? ` - [${by}]` : ""}${note ? ` — ${note}` : ""}`
    : day ? `توريد نقدية يوم ${day} - ${repName}${by ? ` - [${by}]` : ""}${note ? ` — ${note}` : ""}` : `⬆️ توريد للخزنة الرئيسية من خزنة ${repName} - ${cairoDate()}${by ? ` - [${by}]` : ""}${note ? ` — ${note}` : ""}`;

// 💵 تصفير / استلام نقدية من غير طلب (الإدارة) - a settlement without a request (the office)
// day: 📅 التوريد ده لليوم النقدي ده (من شاشة التوريد) - this deposit is for this cash day (from the deposit sheet)
// 📅 تاريخ التوريد (posting_date): من شاشة التوريد، مش قبل اليوم اللي بيتورّد ولا بعد النهارده - the deposit date: not before the day, not after today
function depositDate(raw: unknown, day: string | null): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new RepError("📅 تاريخ التوريد غلط");
  if (raw > cairoDate()) throw new RepError("📅 تاريخ التوريد مينفعش يبقى بعد النهارده");
  if (day && raw < day) throw new RepError(`📅 تاريخ التوريد مينفعش يبقى قبل يوم ${day} اللي بيتورّد`);
  return raw;
}
export async function directSettlement(body: { rep?: unknown; amount?: unknown; note?: unknown; key?: unknown; day?: unknown; date?: unknown; ret?: { je: string; date: string } }, by: string): Promise<Settlement> {
  const rep = typeof body.rep === "string" ? repById(body.rep) : null;
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.key) ? body.key : null;
  if (!key) throw new RepError("الطلب ناقص — اعمل refresh وجرب تاني");
  const ret = body.ret ? `ret:${body.ret.je}@${body.ret.date}` : null; // ↩️ داخلي بس (من daysSettlement) - internal only
  const day0 = typeof body.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;
  const date = depositDate(body.date, day0 ?? body.ret?.date ?? null);
  // 🧯 Neon واقف؟ التوريد بيتعمل في ERPNext على طول (المفتاح بيمنع التكرار) - Neon down? the deposit goes straight to ERPNext (the key prevents duplicates)
  let sql: Awaited<ReturnType<typeof db>> | null = null;
  let again: Settlement | null = null;
  try {
    sql = await db();
    again = await byKey(key);
  } catch (e) {
    if (!isNeonError(e)) throw e;
    return erpOnlySettlement(rep, key, body, by, ret ?? day0, date);
  }
  if (again) {
    if (again.status === "approved" || again.status === "failed") return again;
    // approving من محاولة مردتش: نكمّلها (بتدوّر بالمفتاح الأول)، بس لو محدش شغال عليها دلوقتي
    // approving from an unanswered try: finish it (looks the key up first), only when nobody is posting it right now
    const claimed = (await sql.query(`UPDATE rep_treasury_settlements SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'approving' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`, [again.id])) as Record<string, unknown>[];
    if (!claimed[0]) return (await byKey(key))!;
    return execute(toSettlement(claimed[0]), again.requested, by, settleRemarks(again.repName, by, "", again.forDay), rep.modeOfPayment || app.modeOfPayment, date);
  }
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  if (!mine.account || !main.account) throw new RepError(mine.problem ?? "الخزينة الرئيسية مش متظبطة");
  const amount = cleanAmount(body.amount);
  const balance = (await accountBalances([mine.account])).get(mine.account) ?? 0;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  const day = ret ?? (typeof body.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null);
  if (day && !ret && (day > cairoDate() || day < ((app as { treasuryStart?: string }).treasuryStart ?? "2026-12-07"))) throw new RepError("اليوم غلط");
  let rows: Record<string, unknown>[];
  try {
    rows = (await sql.query(
      `INSERT INTO rep_treasury_settlements (key, kind, status, rep_id, rep_name, from_account, to_account, requested, balance_at_request, note, created_by, locked_until, for_day)
       VALUES ($1, 'direct', 'approving', $2, $3, $4, $5, $6, $7, $8, $9, now() + interval '60 seconds', $10) ON CONFLICT (key) DO NOTHING RETURNING *`,
      [key, rep.id, rep.name, mine.account, main.account, amount, balance, note, by, day]
    )) as Record<string, unknown>[];
  } catch (e) {
    if (!isNeonError(e)) throw e;
    return erpOnlySettlement(rep, key, body, by, ret ?? day0, date);
  }
  if (!rows[0]) return (await byKey(key))!; // الضغطة التانية في نفس اللحظة - a simultaneous second click
  return execute(toSettlement(rows[0]), amount, by, settleRemarks(rep.name, by, note, day), rep.modeOfPayment || app.modeOfPayment, date);
}

// 🧯 التوريد من غير Neon: التحويل في ERPNext (بنفس المفتاح، فمفيش تكرار)، والصف بتاع Neon بيستنى في الطابور
// A deposit without Neon: the transfer in ERPNext (same key, so no duplicate); the Neon row waits in the queue
async function erpOnlySettlement(rep: RepConfig, key: string, body: { amount?: unknown; note?: unknown }, by: string, day: string | null, date: string | undefined): Promise<Settlement> {
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  if (!mine.account || !main.account) throw new RepError(mine.problem ?? "الخزينة الرئيسية مش متظبطة");
  const amount = cleanAmount(body.amount);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  if (day && !day.startsWith("ret:") && (day > cairoDate() || day < ((app as { treasuryStart?: string }).treasuryStart ?? "2026-12-07"))) throw new RepError("اليوم غلط");
  const found = await peByKey(erpSettleKey(key));
  const balance = found ? null : (await accountBalances([mine.account])).get(mine.account) ?? 0;
  if (balance !== null && amount > balance + 0.009) throw new RepError(`الخزنة فيها ${balance.toLocaleString("en-US")} بس`);
  const pe = found ?? (await postTransfer({ key: erpSettleKey(key), from: mine.account, to: main.account, mode: rep.modeOfPayment || app.modeOfPayment, amount, remarks: settleRemarks(rep.name, by, note, day), date }));
  const url = basketDatabaseUrl();
  if (url)
    await queueWrite(
      url,
      `INSERT INTO rep_treasury_settlements (key, kind, status, rep_id, rep_name, from_account, to_account, requested, amount, balance_at_request, note, created_by, decided_by, decided_at, pe, for_day)
       VALUES ($1, 'direct', 'approved', $2, $3, $4, $5, $6, $6, $7, $8, $9, $9, now(), $10, $11)
       ON CONFLICT (key) DO UPDATE SET status = 'approved', amount = EXCLUDED.amount, pe = EXCLUDED.pe, decided_by = EXCLUDED.decided_by, decided_at = now(), error = NULL, locked_until = NULL`,
      [key, rep.id, rep.name, mine.account, main.account, amount, balance, note, by, pe, day],
      `settlement ${key}`
    );
  const now = new Date().toISOString();
  return { id: 0, key, kind: "direct", status: "approved", repId: rep.id, repName: rep.name, fromAccount: mine.account, toAccount: main.account, requested: amount, balanceAtRequest: balance, amount, note, pe, rejectReason: null, error: null, createdBy: by, decidedBy: by, createdAt: now, decidedAt: now, forDay: day };
}

// ⬇️ ورّد الأيام المعلّمة: تحويل داخلي واحد لكل يوم (ملاحظة «توريد نقدية يوم …»)، فكل يوم يتقفل لوحده. مفتاح كل يوم = مفتاح
// الشاشة + اليوم: الضغطتين = نفس التحويلات. Deposit the checked days: ONE Internal Transfer per day, so each day closes on its
// own. Each day's key = the sheet's key + the day: two clicks = the same transfers
export async function daysSettlement(body: { rep?: unknown; days?: unknown; returns?: unknown; note?: unknown; key?: unknown; date?: unknown }, by: string): Promise<{ settlements: Settlement[]; failed: { day: string; error: string }[] }> {
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,50}$/.test(body.key) ? body.key : null;
  if (!key) throw new RepError("الطلب ناقص — اعمل refresh وجرب تاني");
  const raw = Array.isArray(body.days) ? (body.days as { date?: unknown; amount?: unknown }[]) : [];
  const days = raw
    .filter((d) => typeof d?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number(d.amount) > 0)
    .map((d) => ({ date: String(d.date), amount: r2(Number(d.amount)) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  // ↩️ الراجع من التسوية المعلّم: [{ je, amount }] - the checked returns from the تسوية
  const rets = (Array.isArray(body.returns) ? (body.returns as { je?: unknown; amount?: unknown }[]) : [])
    .filter((r) => typeof r?.je === "string" && /^[A-Za-z0-9-]{4,40}$/.test(r.je) && Number(r.amount) > 0)
    .map((r) => ({ je: String(r.je), amount: r2(Number(r.amount)) }));
  if ((!days.length && !rets.length) || new Set(days.map((d) => d.date)).size !== days.length || new Set(rets.map((r) => r.je)).size !== rets.length || days.length + rets.length > 62) throw new RepError("اختار يوم واحد على الأقل");
  // 🛡️ قبل أي تحويل: الأيام من جديد (مش من الكاش). رصيد الخزنة ≠ مجموع الأيام = ممنوع خالص؛ يوم نقديه ≠ تقرير اليوم = ممنوع اليوم ده
  // Before any transfer: the days fresh (not cached). Box ≠ the open days = refused entirely; a day whose cash ≠ the report = that day refused
  const rep = typeof body.rep === "string" ? repById(body.rep) : null;
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const { repCashDays, forgetCashDays } = await import("./cash-days");
  forgetCashDays(rep.id);
  const live = await repCashDays(rep);
  if (live.blocked) throw new RepError(`🛑 التوريد مقفول: ${live.blocked}`, 409);
  const settlements: Settlement[] = [];
  const failed: { day: string; error: string }[] = [];
  for (const d of days) {
    const day = live.days.find((x) => x.date === d.date);
    if (!day || day.remaining < d.amount - 0.009) {
      failed.push({ day: d.date, error: `المتبقي في اليوم ده ${(day?.remaining ?? 0).toLocaleString("en-US")} بس — اعمل refresh` });
      continue;
    }
    if (day.mismatch) {
      failed.push({ day: d.date, error: day.report === null ? "🛑 تقرير اليوم مش متاح دلوقتي — التوريد لليوم ده مقفول، جرب تاني" : `🛑 نقدي اليوم ${day.cashIn.toLocaleString("en-US")} مش زي «تحصيل نقدي» في تقرير اليوم ${day.report.toLocaleString("en-US")} — التوريد لليوم ده مقفول لحد ما يتصلّح` });
      continue;
    }
    try {
      settlements.push(await directSettlement({ rep: body.rep, amount: d.amount, note: body.note, key: `${key}-${d.date.replace(/-/g, "")}`, day: d.date, date: body.date }, by));
    } catch (e) {
      failed.push({ day: d.date, error: e instanceof Error ? e.message : String(e) });
    }
  }
  for (const r of rets) {
    const item = live.returns.find((x) => x.je === r.je);
    if (!item || item.remaining < r.amount - 0.009) {
      failed.push({ day: r.je, error: `المتبقي من الراجع ${r.je} ${(item?.remaining ?? 0).toLocaleString("en-US")} بس — اعمل refresh` });
      continue;
    }
    try {
      settlements.push(await directSettlement({ rep: body.rep, amount: r.amount, note: body.note, key: `${key}-r${r.je.replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 64), date: body.date, ret: { je: item.je, date: item.date } }, by));
    } catch (e) {
      failed.push({ day: r.je, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (!settlements.length && failed.length) throw new RepError(failed[0].error);
  return { settlements, failed };
}

// 🗑️ «تصحيح» النقدي اللي دخل الخزينة الرئيسية بالغلط (fix-…) اتشال: مفيش حاجة في التطبيقات بتطلع من الخزينة الرئيسية ولا بتدخلها
// غير التوريد. The old «fix» flow (out of the main treasury) is gone: no app flow touches the main treasury except a deposit
