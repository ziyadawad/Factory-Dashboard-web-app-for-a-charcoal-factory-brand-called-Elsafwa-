// ⏳ "تحويل آجل": جزء من فاتورة المندوب هيتحول بعدين (فودافون كاش / انستاباي). في ERPNext بيفضل باقي على الفاتورة زي الآجل
// (مفيش دفعة وهمية). هنا (Neon) بيتسجل التحويل المستني: المندوب بيكتب اللي وصل (والصورة) ← "مستني تأكيد الإدارة"، والإدارة
// من الداشبورد: ✅ وصل = Payment Entry جديدة على الفاتورة (بيوزر المناديب)، ❌ موصلش = يرجع للمندوب بالسبب.
// صف واحد لكل فاتورة. received = اللي اتأكد (لو أقل من expected الباقي بيفضل مستني).
// "تحويل آجل" (a transfer arriving later): part of a rep invoice to be transferred later. In ERPNext it stays outstanding
// like credit (no fake payment). Here (Neon) the pending transfer is kept: the rep reports what arrived (+ a photo) →
// "submitted_by_rep"; the dashboard ✅ = a NEW Payment Entry against the invoice (reps' ERPNext user), ❌ = back to the rep
// with the reason. One row per invoice. received = confirmed so far (when below expected the rest stays pending).
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { basketDatabaseUrl } from "./customer-store";

// void = الفاتورة اتلغت / اتمسحت في ERPNext (مفيش دفعة تتعمل عليها) - void = the invoice was cancelled / deleted in ERPNext
export type TransferStatus = "pending" | "submitted_by_rep" | "approving" | "approved" | "rejected" | "void";
export type TransferMethod = "vodafone" | "instapay";

// اللي المندوب كتبه - what the rep reported
export interface TransferSubmission {
  amount: number;
  method: TransferMethod;
  target: string; // id المحفظة / الحساب (زي فورم الفاتورة) - the wallet / account id (as in the invoice form)
  targetLabel: string;
  ref: string; // رقم / اسم اللي حوّل أو رقم العملية - the sender's number / name or the reference
  time: string; // وقت التحويل زي ما المندوب كتبه - the transfer time as the rep typed it
  photo: string | null; // مسار الصورة في Vercel Blob (private) - the photo's private Blob path
  at: string; // ISO
}

export interface RepTransfer {
  id: number;
  invoice: string;
  repId: string;
  repName: string;
  van: string;
  customer: string;
  expected: number;
  received: number;
  expectedMethod: string | null;
  createdAt: string; // ISO
  status: TransferStatus;
  notes: string;
  submission: TransferSubmission | null;
  rejectReason: string | null;
  payments: { name: string; amount: number; at: string; ref: string }[]; // Payment Entries اللي اتعملت - created PEs
  voidReason: string | null; // "الفاتورة اتلغت" / "الفاتورة اتمسحت"
  updatedAt: string; // ISO
  // 💵 collection = تحويل على تحصيل (من غير فاتورة): invoice = رقم الإيصال (COL-…) وparty = العميل في ERPNext
  // collection = a transfer for a collection (no invoice): invoice = the receipt number (COL-…), party = the ERPNext customer
  kind: "invoice" | "collection";
  party: string | null;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_transfers (
     id bigserial PRIMARY KEY,
     invoice text NOT NULL UNIQUE,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     van text NOT NULL DEFAULT '',
     customer text NOT NULL DEFAULT '',
     expected numeric NOT NULL DEFAULT 0,
     received numeric NOT NULL DEFAULT 0,
     expected_method text,
     created_at timestamptz NOT NULL DEFAULT now(),
     status text NOT NULL DEFAULT 'pending',
     notes text NOT NULL DEFAULT '',
     submission jsonb,
     reject_reason text,
     payments jsonb NOT NULL DEFAULT '[]'::jsonb,
     updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS rep_transfers_rep ON rep_transfers (rep_id, status)`,
  `CREATE INDEX IF NOT EXISTS rep_transfers_status ON rep_transfers (status, updated_at DESC)`,
  `ALTER TABLE rep_transfers ADD COLUMN IF NOT EXISTS void_reason text`,
  `ALTER TABLE rep_transfers ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'invoice'`,
  `ALTER TABLE rep_transfers ADD COLUMN IF NOT EXISTS party text`,
  // سجل الحذف (مين، إمتى، الطلب كله زي ما كان) - the delete log (who, when, the whole request as it was)
  `CREATE TABLE IF NOT EXISTS rep_transfers_log (
     id bigserial PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     transfer_id bigint NOT NULL,
     invoice text NOT NULL DEFAULT '',
     action text NOT NULL,
     actor text NOT NULL DEFAULT '',
     detail jsonb)`,
];

let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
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
export const transferStoreAvailable = () => basketDatabaseUrl() !== null;

const r2 = (n: number) => Math.round(n * 100) / 100;
const STATUSES: TransferStatus[] = ["pending", "submitted_by_rep", "approving", "approved", "rejected", "void"];
const toTransfer = (r: Record<string, unknown>): RepTransfer => ({
  id: Number(r.id),
  invoice: String(r.invoice),
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  van: String(r.van ?? ""),
  customer: String(r.customer ?? ""),
  expected: r2(Number(r.expected ?? 0)),
  received: r2(Number(r.received ?? 0)),
  expectedMethod: r.expected_method ? String(r.expected_method) : null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  status: (STATUSES.includes(r.status as TransferStatus) ? r.status : "pending") as TransferStatus,
  notes: String(r.notes ?? ""),
  submission: r.submission && typeof r.submission === "object" ? (r.submission as TransferSubmission) : null,
  rejectReason: r.reject_reason ? String(r.reject_reason) : null,
  payments: Array.isArray(r.payments) ? (r.payments as RepTransfer["payments"]) : [],
  voidReason: r.void_reason ? String(r.void_reason) : null,
  updatedAt: new Date(String(r.updated_at ?? r.created_at)).toISOString(),
  kind: r.kind === "collection" ? "collection" : "invoice",
  party: r.party ? String(r.party) : null,
});
// الباقي اللي لسه مستني (للمديونية والفاتورة) - what's still awaited (for the debt and the invoice)
export const transferLeft = (t: Pick<RepTransfer, "expected" | "received" | "status">) =>
  t.status === "approved" || t.status === "rejected" || t.status === "void" ? 0 : r2(Math.max(0, t.expected - t.received));

// تحويل جديد للفاتورة (لو موجود بيرجع زي ما هو: الإعادة مش بتكرر) - a new transfer (an existing one is returned as is)
export async function addTransfer(t: {
  invoice: string; repId: string; repName: string; van: string; customer: string; expected: number; expectedMethod?: string | null; notes?: string; kind?: "invoice" | "collection"; party?: string | null;
}): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `INSERT INTO rep_transfers (invoice, rep_id, rep_name, van, customer, expected, expected_method, notes, kind, party)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (invoice) DO NOTHING RETURNING *`,
    [t.invoice, t.repId, t.repName, t.van, t.customer, r2(t.expected), t.expectedMethod ?? null, t.notes ?? "", t.kind ?? "invoice", t.party ?? null]
  )) as Record<string, unknown>[];
  if (rows[0]) return toTransfer(rows[0]);
  return transferByInvoice(t.invoice);
}

export async function transferByInvoice(invoice: string): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM rep_transfers WHERE invoice = $1`, [invoice])) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : null;
}

export async function getTransfer(id: number): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM rep_transfers WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : null;
}

// تحويلات فواتير معينة (للفاتورة المطبوعة / التفاصيل) - transfers of given invoices
export async function transfersOfInvoices(invoices: string[]): Promise<Map<string, RepTransfer>> {
  const out = new Map<string, RepTransfer>();
  if (!invoices.length) return out;
  const sql = await db();
  if (!sql) return out;
  const rows = (await sql.query(`SELECT * FROM rep_transfers WHERE invoice = ANY($1::text[])`, [invoices])) as Record<string, unknown>[];
  for (const r of rows) out.set(String(r.invoice), toTransfer(r));
  return out;
}

// اللي لسه مفتوحة + اللي اتقفلت في آخر days يوم (repId = مندوب واحد) - the open ones + those closed in the last days
export async function listTransfers(repId: string | null, days = 7): Promise<RepTransfer[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT * FROM rep_transfers
     WHERE ($1::text IS NULL OR rep_id = $1)
       AND (status IN ('pending', 'submitted_by_rep', 'approving') OR updated_at > now() - ($2::int * interval '1 day'))
     ORDER BY CASE WHEN status IN ('submitted_by_rep', 'approving') THEN 0 WHEN status = 'pending' THEN 1 ELSE 2 END, created_at ASC`,
    [repId, days]
  )) as Record<string, unknown>[];
  return rows.map(toTransfer);
}

// 💵 تحويلات تحصيل لسه متأكدتش لعميل (بتتخصم من المديونية قبل تحصيل جديد، عشان ميتحصلش أكتر من اللي عليه)
// A customer's collection transfers not yet confirmed (taken off his debt before a new collection, so no over-collecting)
export async function openCollectionTransfers(party: string): Promise<number> {
  const sql = await db();
  if (!sql) return 0;
  const rows = (await sql.query(
    `SELECT COALESCE(sum(GREATEST(expected - received, 0)), 0) AS left FROM rep_transfers
     WHERE kind = 'collection' AND party = $1 AND status IN ('pending', 'submitted_by_rep', 'approving')`,
    [party]
  )) as Record<string, unknown>[];
  return r2(Number(rows[0]?.left ?? 0));
}

// المندوب بلّغ باللي وصل (من مستني بس) - the rep reports what arrived (only from pending)
export async function submitTransfer(id: number, repId: string, s: TransferSubmission): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_transfers SET status = 'submitted_by_rep', submission = $3::jsonb, reject_reason = NULL, updated_at = now()
     WHERE id = $1 AND rep_id = $2 AND status = 'pending' RETURNING *`,
    [id, repId, JSON.stringify(s)]
  )) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : null;
}

// ❌ موصلش: يرجع للمندوب مستني بالسبب - not received: back to the rep as pending with the reason
export async function rejectTransfer(id: number, reason: string): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_transfers SET status = 'pending', submission = NULL, reject_reason = $2, updated_at = now()
     WHERE id = $1 AND status = 'submitted_by_rep' RETURNING *`,
    [id, reason]
  )) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : null;
}

// ✅ قفل قبل الـ Payment Entry: approving (ضغطتين في نفس الوقت = واحدة بس اللي بتكمل) - a lock before the Payment Entry
export async function lockTransfer(id: number): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_transfers SET status = 'approving', updated_at = now() WHERE id = $1 AND status = 'submitted_by_rep' RETURNING *`,
    [id]
  )) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : null;
}
// الـ Payment Entry ما اتعملتش: يرجع "مستني تأكيد" - the Payment Entry wasn't made: back to submitted
export async function unlockTransfer(id: number): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(`UPDATE rep_transfers SET status = 'submitted_by_rep', updated_at = now() WHERE id = $1 AND status = 'approving'`, [id]);
}

// الـ Payment Entry اتعملت: نسجل اسمها، ولو اللي وصل أقل من المتوقع الباقي بيرجع مستني للمندوب
// The Payment Entry was made: store its name; when less than expected arrived, the rest goes back to the rep as pending
export async function confirmTransfer(id: number, payment: { name: string; amount: number; ref: string }): Promise<RepTransfer | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_transfers SET
       payments = payments || $2::jsonb,
       received = received + $3,
       status = CASE WHEN received + $3 >= expected - 0.009 THEN 'approved' ELSE 'pending' END,
       submission = NULL, reject_reason = NULL, updated_at = now()
     WHERE id = $1 AND status = 'approving'
       AND NOT (payments @> $4::jsonb)
     RETURNING *`,
    [id, JSON.stringify([{ ...payment, at: new Date().toISOString() }]), r2(payment.amount), JSON.stringify([{ name: payment.name }])]
  )) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : getTransfer(id);
}

// 🚫 الفاتورة اتلغت / اتمسحت في ERPNext: التحويل بيتقفل (من مستني / مستني تأكيد بس، مش وهو بيتسجل)
// The invoice was cancelled / deleted in ERPNext: the transfer is closed (from pending / submitted only, never mid-approval)
export async function voidTransfers(ids: number[], reason: string): Promise<number> {
  if (!ids.length) return 0;
  const sql = await db();
  if (!sql) return 0;
  const rows = (await sql.query(
    `UPDATE rep_transfers SET status = 'void', void_reason = $2, updated_at = now() WHERE id = ANY($1::bigint[]) AND status IN ('pending', 'submitted_by_rep') RETURNING id, invoice`,
    [ids, reason]
  )) as Record<string, unknown>[];
  for (const r of rows) {
    await sql.query(`INSERT INTO rep_transfers_log (transfer_id, invoice, action, actor, detail) VALUES ($1, $2, 'void', 'النظام', $3::jsonb)`, [Number(r.id), String(r.invoice), JSON.stringify({ reason })]);
  }
  return rows.length;
}

// 🗑️ حذف طلب التحويل من Neon بس (ERPNext مبيتلمسش). مستني / مستني تأكيد / مرفوض / الفاتورة اتلغت، ومن غير أي دفعة اتعملت
// عليه. الطلب كله بيتحفظ في السجل قبل ما يتمسح
// Delete the transfer request from Neon only (ERPNext untouched). Pending / submitted / rejected / void, and never one with
// a Payment Entry made against it. The whole request is saved in the log before it is deleted
export const DELETABLE: TransferStatus[] = ["pending", "submitted_by_rep", "rejected", "void"];
export async function deleteTransfer(id: number, actor: string): Promise<RepTransfer | "not-found" | "locked"> {
  const sql = await db();
  if (!sql) throw new Error("no database");
  const t = await getTransfer(id);
  if (!t) return "not-found";
  if (!DELETABLE.includes(t.status) || t.payments.length > 0 || t.received > 0) return "locked";
  // الحذف والسجل في نفس الأمر (مفيش حذف من غير سجل) - the delete and the log in one statement (never a delete without a log)
  const rows = (await sql.query(
    `WITH gone AS (
       DELETE FROM rep_transfers WHERE id = $1 AND status = ANY($2::text[]) AND jsonb_array_length(payments) = 0 AND received = 0 RETURNING *
     ), logged AS (
       INSERT INTO rep_transfers_log (transfer_id, invoice, action, actor, detail) SELECT id, invoice, 'delete', $3, to_jsonb(gone) FROM gone RETURNING id
     )
     SELECT gone.* FROM gone, logged`,
    [id, DELETABLE, actor]
  )) as Record<string, unknown>[];
  return rows[0] ? toTransfer(rows[0]) : "locked";
}
