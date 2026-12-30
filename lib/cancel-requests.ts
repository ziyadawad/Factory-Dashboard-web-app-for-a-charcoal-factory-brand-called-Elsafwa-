// 🗑️ طلبات إلغاء فواتير المناديب: بتتحفظ في قاعدة بياناتنا (Neon) بس — مفيش أي كتابة في ERPNext (لا إلغاء ولا تعليق
// ولا ToDo). الحسابات بتلغي الفاتورة بنفسها في ERPNext، وبعدين بتعلّم الطلب "اتلغت" من الداشبورد (بعد ما نتأكد إن
// docstatus = 2) أو "اترفض". طلب واحد بس لكل فاتورة.
// Rep invoice cancel requests: stored in our own database (Neon) only — nothing is written to ERPNext (no cancel,
// comment or ToDo). Accounts cancel the invoice in ERPNext themselves, then mark the request approved from the
// dashboard (after checking docstatus = 2) or rejected. One request per invoice.
import { neon, NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";

export type CancelStatus = "pending" | "approved" | "rejected";

export interface CancelRequest {
  id: number;
  invoice: string;
  repId: string;
  repName: string;
  van: string;
  customer: string;
  postedAt: string; // "2026-12-07 10:45" وقت الفاتورة - the invoice's date and time
  packets: number;
  amount: number;
  payments: { text: string; amount: number }[];
  remaining: number;
  reason: string;
  createdAt: string; // ISO
  status: CancelStatus;
  decidedAt: string | null; // ISO
  self: boolean; // 🗑️ المندوب حذفها بنفسه جوه المهلة (معلومة بس) - the rep deleted it within the window (info only)
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_cancel_requests (
     id bigserial PRIMARY KEY,
     invoice text NOT NULL UNIQUE,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     van text NOT NULL DEFAULT '',
     customer text NOT NULL DEFAULT '',
     posted_at text NOT NULL DEFAULT '',
     packets integer NOT NULL DEFAULT 0,
     amount numeric NOT NULL DEFAULT 0,
     payments jsonb NOT NULL DEFAULT '[]'::jsonb,
     remaining numeric NOT NULL DEFAULT 0,
     reason text NOT NULL DEFAULT '',
     created_at timestamptz NOT NULL DEFAULT now(),
     status text NOT NULL DEFAULT 'pending',
     decided_at timestamptz)`,
  `ALTER TABLE rep_cancel_requests ADD COLUMN IF NOT EXISTS self_deleted boolean NOT NULL DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS rep_cancel_requests_status ON rep_cancel_requests (status, created_at DESC)`,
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
export const cancelStoreAvailable = () => basketDatabaseUrl() !== null;

const toRequest = (r: Record<string, unknown>): CancelRequest => ({
  id: Number(r.id),
  invoice: String(r.invoice),
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  van: String(r.van ?? ""),
  customer: String(r.customer ?? ""),
  postedAt: String(r.posted_at ?? ""),
  packets: Number(r.packets ?? 0),
  amount: Number(r.amount ?? 0),
  payments: Array.isArray(r.payments) ? (r.payments as { text: string; amount: number }[]) : [],
  remaining: Number(r.remaining ?? 0),
  reason: String(r.reason ?? ""),
  createdAt: new Date(String(r.created_at)).toISOString(),
  status: (["pending", "approved", "rejected"].includes(String(r.status)) ? r.status : "pending") as CancelStatus,
  self: r.self_deleted === true,
  decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
});

export type CancelDetails = Omit<CancelRequest, "id" | "createdAt" | "status" | "decidedAt" | "self">;
// طلب جديد (لو فيه طلب للفاتورة دي قبل كده بيرجع القديم، مفيش تكرار) - a new request (an existing one is returned, no duplicates)
export async function addCancelRequest(
  r: CancelDetails
): Promise<{ request: CancelRequest; created: boolean } | null> {
  const sql = await db();
  if (!sql) return null;
  const inserted = (await sql.query(
    `INSERT INTO rep_cancel_requests (invoice, rep_id, rep_name, van, customer, posted_at, packets, amount, payments, remaining, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
     ON CONFLICT (invoice) DO NOTHING RETURNING *`,
    [r.invoice, r.repId, r.repName, r.van, r.customer, r.postedAt, r.packets, r.amount, JSON.stringify(r.payments), r.remaining, r.reason]
  )) as Record<string, unknown>[];
  if (inserted[0]) return { request: toRequest(inserted[0]), created: true };
  const existing = (await sql.query(`SELECT * FROM rep_cancel_requests WHERE invoice = $1`, [r.invoice])) as Record<string, unknown>[];
  return existing[0] ? { request: toRequest(existing[0]), created: false } : null;
}

// 🗑️ المندوب حذف فاتورته بنفسه: سطر معلومة للإدارة (لو كان فيه طلب مستني عليها بيتقفل هو نفسه) - an info line (an open request becomes it)
export async function recordSelfDelete(r: CancelDetails): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(
    `INSERT INTO rep_cancel_requests (invoice, rep_id, rep_name, van, customer, posted_at, packets, amount, payments, remaining, reason, status, decided_at, self_deleted)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, 'approved', now(), true)
     ON CONFLICT (invoice) DO UPDATE SET status = 'approved', decided_at = now(), self_deleted = true, reason = CASE WHEN EXCLUDED.reason <> '' THEN EXCLUDED.reason ELSE rep_cancel_requests.reason END`,
    [r.invoice, r.repId, r.repName, r.van, r.customer, r.postedAt, r.packets, r.amount, JSON.stringify(r.payments), r.remaining, r.reason]
  );
}
// اللي المناديب حذفوه بنفسهم في آخر كام يوم (للجرس) - what the reps deleted themselves lately (for the bell)
export async function selfDeletes(days: number): Promise<CancelRequest[]> {
  const sql = await db();
  if (!sql) return [];
  const rows = (await sql.query(`SELECT * FROM rep_cancel_requests WHERE self_deleted AND decided_at > now() - ($1::int * interval '1 day') ORDER BY decided_at DESC LIMIT 100`, [days])) as Record<string, unknown>[];
  return rows.map(toRequest);
}

// حالة الطلب لكل فاتورة (للتطبيق) - each invoice's request status (for the app)
export async function cancelStatuses(invoices: string[]): Promise<Map<string, CancelStatus>> {
  const out = new Map<string, CancelStatus>();
  if (invoices.length === 0) return out;
  const sql = await db();
  if (!sql) return out;
  const rows = (await sql.query(`SELECT invoice, status FROM rep_cancel_requests WHERE invoice = ANY($1::text[])`, [invoices])) as Record<string, unknown>[];
  for (const r of rows) out.set(String(r.invoice), toRequest({ ...r, id: 0, created_at: new Date(0) }).status);
  return out;
}

// للداشبورد: كل المستنية + آخر اللي اتقرر فيها - for the dashboard: all pending + the latest decided
export async function listCancelRequests(decidedLimit = 30): Promise<CancelRequest[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `(SELECT * FROM rep_cancel_requests WHERE status = 'pending' ORDER BY created_at DESC)
     UNION ALL
     (SELECT * FROM rep_cancel_requests WHERE status <> 'pending' ORDER BY decided_at DESC NULLS LAST LIMIT $1)`,
    [decidedLimit]
  )) as Record<string, unknown>[];
  return rows.map(toRequest);
}

export async function getCancelRequest(id: number): Promise<CancelRequest | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM rep_cancel_requests WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toRequest(rows[0]) : null;
}

// القرار (من المستني بس) - the decision (only from pending)
export async function decideCancelRequest(id: number, status: "approved" | "rejected"): Promise<CancelRequest | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `UPDATE rep_cancel_requests SET status = $2, decided_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`,
    [id, status]
  )) as Record<string, unknown>[];
  return rows[0] ? toRequest(rows[0]) : null;
}
