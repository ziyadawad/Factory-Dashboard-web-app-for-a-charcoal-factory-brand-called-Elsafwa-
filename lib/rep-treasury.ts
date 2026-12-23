// 💼 خزنة المندوب: الرصيد لايف من GL في ERPNext، حركات النهارده، وطلبات / عمليات التصفير (تحويل داخلي من خزنة المندوب
// للخزينة الرئيسية). كل حاجة متسجلة في Neon (rep_treasury_settlements): الطلب، مين أكد، الـ Payment Entry، المبالغ.
// الكتابة الوحيدة في ERPNext: Payment Entry جديد "Internal Transfer" (erpInternalTransfer)، والمفتاح في reference_no
// عشان الضغطتين / الإعادة عمرها ما تعمل اتنين. عمره ما بيلغي / يعدّل / يمسح حاجة
// A rep's cash box: the live GL balance from ERPNext, today's movements, and settlement requests / settlements (an
// Internal Transfer from the rep's box to the main treasury). Everything logged in Neon (rep_treasury_settlements): the
// request, who confirmed, the Payment Entry, the amounts. The only ERPNext write: a NEW "Internal Transfer" Payment Entry
// (erpInternalTransfer), its key in reference_no so a double click / a retry never makes two. Never cancels / edits / deletes
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpInternalTransfer, erpOutcomeUnknown, erpPost, erpToday, ErpUnavailableError } from "./erp";
import { FACTORY, isFactory, RepConfig, repById } from "./rep-auth";
import { payTargets, RepError } from "./rep-sales";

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
export type SettlementStatus = "pending" | "approving" | "approved" | "rejected" | "failed";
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
  `CREATE UNIQUE INDEX IF NOT EXISTS rep_treasury_one_open ON rep_treasury_settlements (rep_id) WHERE kind = 'request' AND status IN ('pending', 'approving')`,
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
});

async function byKey(key: string): Promise<Settlement | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM rep_treasury_settlements WHERE key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toSettlement(rows[0]) : null;
}
async function byId(id: number): Promise<Settlement | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM rep_treasury_settlements WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toSettlement(rows[0]) : null;
}
async function openRequest(repId: string): Promise<Settlement | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM rep_treasury_settlements WHERE rep_id = $1 AND kind = 'request' AND status IN ('pending', 'approving') ORDER BY id DESC LIMIT 1`, [repId])) as Record<string, unknown>[];
  return rows[0] ? toSettlement(rows[0]) : null;
}
// آخر طلب للمندوب (عشان يشوف اتأكد / اترفض) - the rep's latest request (so he sees confirmed / rejected)
async function lastRequest(repId: string): Promise<Settlement | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM rep_treasury_settlements WHERE rep_id = $1 AND kind = 'request' ORDER BY id DESC LIMIT 1`, [repId])) as Record<string, unknown>[];
  return rows[0] ? toSettlement(rows[0]) : null;
}
export async function listSettlements(days = 14): Promise<Settlement[]> {
  const sql = await db();
  const rows = (await sql.query(
    `SELECT * FROM rep_treasury_settlements WHERE status IN ('pending', 'approving') OR created_at > now() - ($1::int * interval '1 day') ORDER BY id DESC LIMIT 300`,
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
export async function postTransfer(p: { key: string; from: string; to: string; mode: string; amount: number; remarks: string; allowed?: string[]; factoryCash?: boolean }): Promise<string> {
  const found = await peByKey(p.key);
  if (found) return found;
  const { main, reps } = await treasuryAccounts();
  // 🔒 الدخول للخزينة الرئيسية من الداشبورد = تصفير بس (والتصحيح بيطلع منها). نقدي المصنع بس هو اللي يدخلها من تغيير طريقة دفع
  // Into the main treasury from the dashboard = settlements only (corrections go out of it); only factory cash may enter by a method change
  if (p.to === main.account && !/^settle-/.test(p.key) && !p.factoryCash) throw new RepError("🔒 مينفعش تدخل فلوس الخزينة الرئيسية من هنا — التصفير بس");
  const allowed = p.allowed ?? [main.account, ...reps.map((r) => r.account)].filter((a): a is string => !!a);
  const today = erpToday();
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
async function execute(row: Settlement, amount: number, by: string, remarks: string, mode: string): Promise<Settlement> {
  const sql = await db();
  const key = row.kind === "fix" ? row.key : `settle-${String(row.id).padStart(6, "0")}`;
  try {
    const pe = await postTransfer({ key, from: row.fromAccount, to: row.toAccount, mode, amount, remarks });
    const rows = (await sql.query(
      `UPDATE rep_treasury_settlements SET status = 'approved', amount = $2, pe = $3, decided_by = $4, decided_at = now(), error = NULL, locked_until = NULL WHERE id = $1 RETURNING *`,
      [row.id, amount, pe, by]
    )) as Record<string, unknown>[];
    return toSettlement(rows[0]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
    // مفيش رد: يفضل مقفول (approving) عشان محدش يعمله تاني لحد ما يتشاف - no answer: stays locked until looked up
    await sql.query(`UPDATE rep_treasury_settlements SET status = $2, error = $3, locked_until = NULL WHERE id = $1`, [row.id, unknown ? "approving" : row.kind === "request" ? "pending" : "failed", message.slice(0, 500)]);
    throw new RepError(unknown ? "ERPNext مردش — اضغط تأكيد تاني (مش هيتعمل مرتين)" : `التحويل ما اتعملش: ${message}`, unknown ? 503 : 502);
  }
}

const cairoDate = () => erpToday();

// ===== المندوب: خزنتي - the rep: my box =====
export interface TreasuryMove {
  pe: string;
  time: string; // HH:mm
  kind: "sale" | "collection" | "settlement" | "change" | "edit" | "in" | "out"; // change = ✏️ تغيير طريقة دفع، edit = ✏️ تعديل فاتورة (مدفوع ← آجل)
  party: string;
  amount: number; // موجب = دخل الخزنة، سالب = خرج - positive = in, negative = out
}
export interface RepTreasury {
  available: boolean;
  account: string | null;
  problem: string | null;
  balance: number | null;
  today: { sales: number; collections: number; settlements: number; other: number; moves: TreasuryMove[] };
  lastSettlement: { date: string; amount: number; pe: string } | null;
  request: Settlement | null; // المفتوح، وإلا آخر واحد - the open one, else the latest
}

export async function repTreasury(rep: RepConfig): Promise<RepTreasury> {
  if (isFactory(rep)) throw new RepError("المصنع بيستلم في الخزينة الرئيسية على طول", 400);
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  const empty = { sales: 0, collections: 0, settlements: 0, other: 0, moves: [] as TreasuryMove[] };
  if (!mine.account) return { available: false, account: null, problem: mine.problem, balance: null, today: empty, lastSettlement: null, request: null };
  const today = cairoDate();
  const account = mine.account;
  const fields = ["name", "payment_type", "party_name", "paid_amount", "reference_no", "paid_from", "paid_to", "creation", "posting_date"];
  const [balances, ins, outs, last, request, jes] = await Promise.all([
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
    treasuryStoreAvailable() ? openRequest(rep.id).then((o) => o ?? lastRequest(rep.id)).catch(() => null) : Promise.resolve(null),
    // قيود النهارده على الخزنة (✏️ تعديل فاتورة: مدفوع ← آجل) - today's JEs on the box (invoice edit: paid → credit)
    list<{ voucher_no: string; debit: number; credit: number; creation: string; remarks: string | null }>({
      doctype: "GL Entry",
      filters: [["account", "=", account], ["posting_date", "=", today], ["voucher_type", "=", "Journal Entry"], ["is_cancelled", "=", 0]],
      fields: ["voucher_no", "debit", "credit", "creation", "remarks"],
    }).catch(() => []),
  ]);
  const moves: TreasuryMove[] = [];
  const t = { ...empty };
  for (const p of ins) {
    const amount = r2(num(p.paid_amount));
    const kind: TreasuryMove["kind"] =
      p.payment_type === "Receive" ? (/^COL-/.test(String(p.reference_no ?? "")) ? "collection" : "sale") : /^paychg-/.test(String(p.reference_no ?? "")) ? "change" : "in";
    moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind, party: String(p.party_name ?? (p.payment_type === "Internal Transfer" ? p.paid_from : "")), amount });
    if (kind === "sale") t.sales += amount;
    else if (kind === "collection") t.collections += amount;
    else t.other += amount;
  }
  for (const p of outs) {
    const amount = r2(num(p.paid_amount));
    const kind: TreasuryMove["kind"] =
      p.payment_type === "Internal Transfer" && /^paychg-/.test(String(p.reference_no ?? "")) ? "change" : p.payment_type === "Internal Transfer" && p.paid_to === main.account ? "settlement" : "out";
    moves.push({ pe: String(p.name), time: String(p.creation).slice(11, 16), kind, party: String(p.party_name ?? p.paid_to ?? ""), amount: -amount });
    if (kind === "settlement") t.settlements += amount;
    else t.other -= amount;
  }
  for (const j of jes) {
    const amount = r2(num(j.debit) - num(j.credit));
    const inv = /تعديل فاتورة (\S+)/.exec(j.remarks ?? "")?.[1];
    moves.push({ pe: j.voucher_no, time: String(j.creation).slice(11, 16), kind: inv ? "edit" : amount > 0 ? "in" : "out", party: inv ?? "", amount });
    t.other += amount;
  }
  moves.sort((a, b) => b.time.localeCompare(a.time));
  return {
    available: true,
    account,
    problem: null,
    balance: balances.get(account) ?? 0,
    today: { sales: r2(t.sales), collections: r2(t.collections), settlements: r2(t.settlements), other: r2(t.other), moves },
    lastSettlement: last[0] ? { date: String(last[0].posting_date), amount: r2(num(last[0].paid_amount)), pe: last[0].name } : null,
    request,
  };
}

// 📤 طلب تصفير (واحد مفتوح بس) - a settlement request (one open at a time)
export async function requestSettlement(rep: RepConfig, body: { amount?: unknown; note?: unknown; key?: unknown }): Promise<Settlement> {
  if (isFactory(rep)) throw new RepError("المصنع ملوش طلب تصفير");
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.key) ? body.key : null;
  if (!key) throw new RepError("الطلب ناقص — اقفل التطبيق وافتحه تاني");
  const again = await byKey(key);
  if (again) return again; // الضغطة التانية - the second tap
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  if (!mine.account || !main.account) throw new RepError(mine.problem ?? "الخزينة الرئيسية مش متظبطة");
  const amount = cleanAmount(body.amount);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  const balance = (await accountBalances([mine.account])).get(mine.account) ?? 0;
  if (await openRequest(rep.id)) throw new RepError("عندك طلب تصفير مستني تأكيد — استنى لما يتأكد أو يترفض", 409);
  const sql = await db();
  try {
    const rows = (await sql.query(
      `INSERT INTO rep_treasury_settlements (key, kind, status, rep_id, rep_name, from_account, to_account, requested, balance_at_request, note, created_by)
       VALUES ($1, 'request', 'pending', $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [key, rep.id, rep.name, mine.account, main.account, amount, balance, note, rep.name]
    )) as Record<string, unknown>[];
    return toSettlement(rows[0]);
  } catch (error) {
    if (/rep_treasury_one_open|duplicate key/.test(error instanceof Error ? error.message : "")) {
      const same = await byKey(key);
      if (same) return same;
      throw new RepError("عندك طلب تصفير مستني تأكيد — استنى لما يتأكد أو يترفض", 409);
    }
    throw error;
  }
}

// ===== الداشبورد - the dashboard =====
export interface TreasuryOverview {
  available: boolean; // Neon متظبط - Neon configured
  main: { account: string | null; balance: number | null };
  reps: { repId: string; repName: string; account: string | null; problem: string | null; balance: number | null; pending: Settlement | null }[];
  totalWithReps: number;
  pending: number;
  settlements: Settlement[];
}
export async function treasuryOverview(): Promise<TreasuryOverview> {
  const { main, reps } = await treasuryAccounts();
  const accounts = [main.account, ...reps.map((r) => r.account)].filter((a): a is string => !!a);
  const [balances, settlements] = await Promise.all([accountBalances(accounts), treasuryStoreAvailable() ? listSettlements().catch(() => [] as Settlement[]) : Promise.resolve([] as Settlement[])]);
  const open = settlements.filter((s) => s.kind === "request" && (s.status === "pending" || s.status === "approving"));
  const rows = reps.map((r) => ({
    repId: r.repId,
    repName: r.repName,
    account: r.account,
    problem: r.problem,
    balance: r.account ? balances.get(r.account) ?? 0 : null,
    pending: open.find((s) => s.repId === r.repId) ?? null,
  }));
  return {
    available: treasuryStoreAvailable(),
    main: { account: main.account, balance: main.account ? balances.get(main.account) ?? 0 : null },
    reps: rows,
    totalWithReps: r2(rows.reduce((s, r) => s + (r.balance ?? 0), 0)),
    pending: open.length,
    settlements,
  };
}

const settleRemarks = (repName: string) => `تصفير خزنة ${repName} - ${cairoDate()}`;

// ✅ تأكيد طلب: المبلغ = اللي المندوب كتبه - confirm a request: the amount = what the rep typed
export async function confirmSettlement(idRaw: unknown, by: string): Promise<Settlement> {
  const id = Number(idRaw);
  if (!Number.isInteger(id) || id <= 0) throw new RepError("الطلب مش موجود", 404);
  const sql = await db();
  const locked = (await sql.query(`UPDATE rep_treasury_settlements SET status = 'approving', error = NULL, locked_until = now() + interval '60 seconds' WHERE id = $1 AND kind = 'request' AND status IN ('pending', 'approving') AND (locked_until IS NULL OR locked_until < now()) RETURNING *`, [id])) as Record<string, unknown>[];
  if (!locked[0]) {
    const row = await byId(id);
    if (!row) throw new RepError("الطلب مش موجود", 404);
    if (row.status === "approved") return row; // الضغطة التانية - the second click
    if (row.status === "approving") throw new RepError("بيتسجل دلوقتي — استنى ثواني وافتح الطلبات تاني", 409);
    throw new RepError(row.status === "rejected" ? "الطلب ده اترفض" : "الطلب ده اتقفل", 409);
  }
  const row = toSettlement(locked[0]);
  const rep = repById(row.repId);
  return execute(row, row.requested, by, settleRemarks(row.repName), rep?.modeOfPayment || app.modeOfPayment);
}

// ❌ رفض بسبب - reject with a reason
export async function rejectSettlement(idRaw: unknown, reasonRaw: unknown, by: string): Promise<Settlement> {
  const id = Number(idRaw);
  const reason = typeof reasonRaw === "string" ? reasonRaw.trim().slice(0, 200) : "";
  if (!reason) throw new RepError("اكتب سبب الرفض");
  const sql = await db();
  const rows = (await sql.query(
    `UPDATE rep_treasury_settlements SET status = 'rejected', reject_reason = $2, decided_by = $3, decided_at = now() WHERE id = $1 AND kind = 'request' AND status = 'pending' RETURNING *`,
    [id, reason, by]
  )) as Record<string, unknown>[];
  if (!rows[0]) throw new RepError("الطلب ده اتقفل خلاص (اتأكد أو اترفض)", 409);
  return toSettlement(rows[0]);
}

// 💵 تصفير / استلام نقدية من غير طلب (الإدارة) - a settlement without a request (the office)
export async function directSettlement(body: { rep?: unknown; amount?: unknown; note?: unknown; key?: unknown }, by: string): Promise<Settlement> {
  const rep = typeof body.rep === "string" ? repById(body.rep) : null;
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.key) ? body.key : null;
  if (!key) throw new RepError("الطلب ناقص — اعمل refresh وجرب تاني");
  const sql = await db();
  const again = await byKey(key);
  if (again) {
    if (again.status === "approved" || again.status === "failed") return again;
    // approving من محاولة مردتش: نكمّلها (بتدوّر بالمفتاح الأول)، بس لو محدش شغال عليها دلوقتي
    // approving from an unanswered try: finish it (looks the key up first), only when nobody is posting it right now
    const claimed = (await sql.query(`UPDATE rep_treasury_settlements SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'approving' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`, [again.id])) as Record<string, unknown>[];
    if (!claimed[0]) return (await byKey(key))!;
    return execute(toSettlement(claimed[0]), again.requested, by, settleRemarks(again.repName), rep.modeOfPayment || app.modeOfPayment);
  }
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  if (!mine.account || !main.account) throw new RepError(mine.problem ?? "الخزينة الرئيسية مش متظبطة");
  const amount = cleanAmount(body.amount);
  const balance = (await accountBalances([mine.account])).get(mine.account) ?? 0;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  const rows = (await sql.query(
    `INSERT INTO rep_treasury_settlements (key, kind, status, rep_id, rep_name, from_account, to_account, requested, balance_at_request, note, created_by, locked_until)
     VALUES ($1, 'direct', 'approving', $2, $3, $4, $5, $6, $7, $8, $9, now() + interval '60 seconds') ON CONFLICT (key) DO NOTHING RETURNING *`,
    [key, rep.id, rep.name, mine.account, main.account, amount, balance, note, by]
  )) as Record<string, unknown>[];
  if (!rows[0]) return (await byKey(key))!; // الضغطة التانية في نفس اللحظة - a simultaneous second click
  return execute(toSettlement(rows[0]), amount, by, settleRemarks(rep.name), rep.modeOfPayment || app.modeOfPayment);
}

// 🛠️ تصحيح: نقدي اتسجل في الخزينة الرئيسية بالغلط → تحويل داخلي لخزنة المندوب (مرة واحدة لكل Payment Entry)
// A correction: cash recorded in the main treasury by mistake → an Internal Transfer to the rep's box (once per Payment Entry)
export async function correctMainTreasuryCash(p: { pe: string; repId: string; amount: number }, by: string): Promise<Settlement> {
  if (!/^[A-Za-z0-9-]{4,60}$/.test(p.pe)) throw new RepError("اسم الـ Payment Entry غلط");
  const rep = repById(p.repId);
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود");
  const key = `fix-${p.pe}`;
  const again = await byKey(key);
  if (again?.status === "approved") return again;
  const { main, reps } = await treasuryAccounts();
  const mine = reps.find((r) => r.repId === rep.id)!;
  if (!mine.account || !main.account) throw new RepError(mine.problem ?? "الخزينة الرئيسية مش متظبطة");
  // الـ Payment Entry الأصلي لازم يكون فعلا في الخزينة الرئيسية وبنفس المبلغ - the original must really be in the main treasury, same amount
  const [orig] = await list<{ name: string; paid_to: string; paid_amount: number; docstatus: number }>({ doctype: "Payment Entry", filters: [["name", "=", p.pe]], fields: ["name", "paid_to", "paid_amount", "docstatus"] });
  if (!orig || Number(orig.docstatus) !== 1 || orig.paid_to !== main.account || Math.abs(num(orig.paid_amount) - p.amount) > 0.001) throw new RepError(`${p.pe} مش في الخزينة الرئيسية بالمبلغ ده`);
  const sql = await db();
  const rows = again
    ? [again]
    : ((await sql.query(
        `INSERT INTO rep_treasury_settlements (key, kind, status, rep_id, rep_name, from_account, to_account, requested, note, created_by)
         VALUES ($1, 'fix', 'approving', $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (key) DO NOTHING RETURNING *`,
        [key, rep.id, rep.name, main.account, mine.account, p.amount, `تصحيح ${p.pe}`, by]
      )) as Record<string, unknown>[]).map(toSettlement);
  const row = rows[0] ?? (await byKey(key))!;
  return execute(row, p.amount, by, `تصحيح: تحصيل نقدي ${p.pe} اتسجل في الخزينة الرئيسية بالغلط`, app.modeOfPayment);
}
