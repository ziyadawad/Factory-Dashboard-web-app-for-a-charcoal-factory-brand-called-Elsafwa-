// 💵 "تحصيل" (فلوس من عميل على مديونيته من غير فاتورة بيع): سجل كل تحصيل في Neon (المندوب، العميل، المبلغ، الطريقة، اسم
// الـ Payment Entry، رقم الإيصال، الوقت). المفتاح uuid من الموبايل: الإعادة عمرها ما بتعمل تحصيلين. كل جزء من الدفع ليه حالته:
// posted = Payment Entry اتعملت، transfer = تحويل مستني تأكيد الإدارة (صف في rep_transfers نوعه collection)، failed = متسجلش
// "تحصيل" (money from a customer against his debt, no sale): every collection logged in Neon (rep, customer, amount,
// method, the Payment Entry name, receipt number, time). Keyed by the phone's uuid: a retry never makes two. Each payment
// part has its own state: posted = a Payment Entry was made, transfer = awaiting the office's confirmation (a
// rep_transfers row of kind collection), failed = not recorded
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { basketDatabaseUrl } from "./customer-store";

export type CollectionMethod = "cash" | "vodafone" | "instapay" | "transfer";
export interface CollectionPart {
  method: CollectionMethod;
  target: string | null; // المحفظة / الحساب (id زي فورم الفاتورة) - the wallet / account id
  targetLabel: string; // "نقدي" / "فودافون كاش — كاش كريم عوض"
  account: string | null; // paid_to في ERPNext - the ERPNext paid_to account
  mode: string | null; // Mode of Payment
  amount: number;
  ref: string;
  state: "pending" | "posted" | "transfer" | "failed";
  pe: string | null; // اسم الـ Payment Entry - the Payment Entry name
  transferId: number | null;
  error: string | null;
}
export type CollectionStatus = "posting" | "posted" | "partial" | "failed";
export interface RepCollection {
  id: number;
  receiptNo: string;
  uuid: string;
  repId: string;
  repName: string;
  van: string;
  customer: string; // id في ERPNext - the ERPNext id
  customerName: string;
  amount: number;
  parts: CollectionPart[];
  note: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  status: CollectionStatus;
  error: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_collections (
     id bigserial PRIMARY KEY,
     uuid text NOT NULL UNIQUE,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     van text NOT NULL DEFAULT '',
     customer text NOT NULL,
     customer_name text NOT NULL DEFAULT '',
     amount numeric NOT NULL DEFAULT 0,
     parts jsonb NOT NULL DEFAULT '[]'::jsonb,
     note text NOT NULL DEFAULT '',
     balance_before numeric,
     balance_after numeric,
     status text NOT NULL DEFAULT 'posting',
     error text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS rep_collections_rep ON rep_collections (rep_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS rep_collections_customer ON rep_collections (customer)`,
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
export const collectionStoreAvailable = () => basketDatabaseUrl() !== null;

const r2 = (n: number) => Math.round(n * 100) / 100;
export const receiptNoOf = (id: number) => `COL-${String(id).padStart(5, "0")}`;
const STATUSES: CollectionStatus[] = ["posting", "posted", "partial", "failed"];
const toCollection = (r: Record<string, unknown>): RepCollection => ({
  id: Number(r.id),
  receiptNo: receiptNoOf(Number(r.id)),
  uuid: String(r.uuid),
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  van: String(r.van ?? ""),
  customer: String(r.customer),
  customerName: String(r.customer_name ?? ""),
  amount: r2(Number(r.amount ?? 0)),
  parts: Array.isArray(r.parts) ? (r.parts as CollectionPart[]) : [],
  note: String(r.note ?? ""),
  balanceBefore: r.balance_before === null || r.balance_before === undefined ? null : r2(Number(r.balance_before)),
  balanceAfter: r.balance_after === null || r.balance_after === undefined ? null : r2(Number(r.balance_after)),
  status: (STATUSES.includes(r.status as CollectionStatus) ? r.status : "failed") as CollectionStatus,
  error: r.error ? String(r.error) : null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  updatedAt: new Date(String(r.updated_at ?? r.created_at)).toISOString(),
});

export async function collectionByUuid(uuid: string): Promise<RepCollection | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM rep_collections WHERE uuid = $1`, [uuid])) as Record<string, unknown>[];
  return rows[0] ? toCollection(rows[0]) : null;
}
export async function getCollection(id: number): Promise<RepCollection | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM rep_collections WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toCollection(rows[0]) : null;
}

// 🔒 قفل التسجيل: صف جديد "posting"، أو صف فشل قبل كده / قفل قديم (أكتر من 90 ثانية = السيرفر وقع في النص). لو حد تاني
// بيسجله دلوقتي = null (الضغطة التانية بتستنى). الإعادة بتكمل الأجزاء اللي لسه متسجلتش بس (الجديدة بتتجاهل)
// The saving lock: a new "posting" row, or one that failed before / a stale lock (over 90 s = the server died midway).
// Someone else saving it now = null (the second tap waits). A retry only finishes the parts not yet recorded
export async function lockCollection(c: {
  uuid: string; repId: string; repName: string; van: string; customer: string; customerName: string; amount: number; parts: CollectionPart[]; note: string; balanceBefore: number;
}): Promise<RepCollection | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `INSERT INTO rep_collections (uuid, rep_id, rep_name, van, customer, customer_name, amount, parts, note, balance_before, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'posting')
     ON CONFLICT (uuid) DO UPDATE SET status = 'posting', updated_at = now()
       WHERE rep_collections.rep_id = EXCLUDED.rep_id
         AND (rep_collections.status IN ('failed', 'partial') OR (rep_collections.status = 'posting' AND rep_collections.updated_at < now() - interval '90 seconds'))
     RETURNING *`,
    [c.uuid, c.repId, c.repName, c.van, c.customer, c.customerName, r2(c.amount), JSON.stringify(c.parts), c.note, r2(c.balanceBefore)]
  )) as Record<string, unknown>[];
  return rows[0] ? toCollection(rows[0]) : null;
}

// الأجزاء بعد كل خطوة (عشان لو السيرفر وقع الإعادة تعرف اللي اتعمل) - the parts after every step (so a retry knows)
export async function saveCollectionParts(id: number, parts: CollectionPart[]): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(`UPDATE rep_collections SET parts = $2::jsonb, updated_at = now() WHERE id = $1`, [id, JSON.stringify(parts)]);
}

export async function finishCollection(id: number, status: CollectionStatus, parts: CollectionPart[], balanceAfter: number | null, error: string | null): Promise<RepCollection | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_collections SET status = $2, parts = $3::jsonb, balance_after = $4, error = $5, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, status, JSON.stringify(parts), balanceAfter === null ? null : r2(balanceAfter), error]
  )) as Record<string, unknown>[];
  return rows[0] ? toCollection(rows[0]) : null;
}

// تحصيلات فترة (repId = مندوب واحد، null = الكل)، الأحدث الأول، ومعاها حالة التحويل من rep_transfers
// The collections of a period (repId = one rep, null = all), newest first, with the transfer's state from rep_transfers
export type CollectionTransferState = { id: number; status: string; expected: number; received: number; payments: { name: string; amount: number }[]; rejectReason: string | null };
export async function listCollections(repId: string | null, fromDay: string, toDay: string): Promise<(RepCollection & { transfers: CollectionTransferState[] })[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT c.*, COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', t.id, 'status', t.status, 'expected', t.expected, 'received', t.received, 'payments', t.payments, 'rejectReason', t.reject_reason))
        FROM rep_transfers t WHERE t.invoice = 'COL-' || lpad(c.id::text, 5, '0')
      ), '[]'::jsonb) AS transfer_rows
     FROM rep_collections c
     WHERE ($1::text IS NULL OR c.rep_id = $1)
       AND (c.created_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN $2::date AND $3::date
     ORDER BY c.created_at DESC
     LIMIT 500`,
    [repId, fromDay, toDay]
  ).catch(async (error) => {
    // rep_transfers لسه متعملش (أول مرة): من غير التحويلات - rep_transfers not created yet (first run): without transfers
    if (!/rep_transfers/.test(String(error))) throw error;
    return sql.query(
      `SELECT c.*, '[]'::jsonb AS transfer_rows FROM rep_collections c
       WHERE ($1::text IS NULL OR c.rep_id = $1) AND (c.created_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN $2::date AND $3::date
       ORDER BY c.created_at DESC LIMIT 500`,
      [repId, fromDay, toDay]
    );
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    ...toCollection(r),
    transfers: (Array.isArray(r.transfer_rows) ? (r.transfer_rows as Record<string, unknown>[]) : []).map((t) => ({
      id: Number(t.id),
      status: String(t.status),
      expected: r2(Number(t.expected ?? 0)),
      received: r2(Number(t.received ?? 0)),
      payments: Array.isArray(t.payments) ? (t.payments as { name: string; amount: number }[]) : [],
      rejectReason: t.rejectReason ? String(t.rejectReason) : null,
    })),
  }));
}
