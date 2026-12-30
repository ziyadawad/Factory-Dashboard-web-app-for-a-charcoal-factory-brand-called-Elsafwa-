// 💵 "تحصيل" (فلوس من عميل على مديونيته من غير فاتورة بيع): سجل كل تحصيل في Neon (المندوب، العميل، المبلغ، الطريقة، اسم
// الـ Payment Entry، رقم الإيصال، الوقت). المفتاح uuid من الموبايل: الإعادة عمرها ما بتعمل تحصيلين. كل جزء من الدفع ليه حالته:
// posted = Payment Entry اتعملت، failed = متسجلش، pending = ERPNext مردش (الإعادة بتدوّر بالـ marker الأول). التحصيل دايما فلوس دخلت
// "تحصيل" (money from a customer against his debt, no sale): every collection logged in Neon (rep, customer, amount,
// method, the Payment Entry name, receipt number, time). Keyed by the phone's uuid: a retry never makes two. Each payment
// part has its own state: posted = a Payment Entry was made, failed = not recorded, pending = ERPNext didn't answer (a
// retry looks the marker up first). A collection is always money received
import { forgetReads, neon, NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";

export type CollectionMethod = "cash" | "vodafone" | "instapay";
export interface CollectionPart {
  method: CollectionMethod;
  target: string | null; // المحفظة / الحساب (id زي فورم الفاتورة) - the wallet / account id
  targetLabel: string; // "نقدي" / "فودافون كاش — كاش كريم عوض"
  account: string | null; // paid_to في ERPNext - the ERPNext paid_to account
  mode: string | null; // Mode of Payment
  amount: number;
  ref: string;
  state: "pending" | "posted" | "failed";
  pe: string | null; // اسم الـ Payment Entry - the Payment Entry name
  error: string | null;
  via?: string; // ✏️ جزء جه من تعديل (تغيير طريقة / زيادة المبلغ) - a part that came from an edit (method change / more money)
  reduced?: number; // ✏️ اتشال منه بقيد (تعديل المبلغ بالنقص) - taken off it by a JE (amount lowered)
  edit?: number; // التعديل اللي عمل الجزء ده - the edit that made this part
  applied?: number[]; // التعديلات اللي اتطبقت عليه (عشان الإعادة متطبقهاش مرتين) - edits applied to it (a retry never applies twice)
  was?: number; // مبلغه قبل ما دفعته تروح (وقت القراية) - its amount before its payment went (on read)
  link?: number; // جزء اتنقل من دفعة راحت (رقم الجزء الأصلي، وقت القراية) - moved out of a payment that is gone (the original part's index, on read)
  gone?: "cancelled" | "deleted"; // 🚫 الـ Payment Entry اتلغى / اتمسح في ERPNext (وقت القراية، مش متخزن) - the PE is gone in ERPNext (on read, not stored)
}
// cancelled = اتلغى (من 🗑️ حذف، أو الـ Payment Entry اتلغى في ERPNext): الصف بيفضل للسجل ومش بيدخل أي رقم
// cancelled = cancelled (🗑️ delete, or its PE was cancelled in ERPNext): the row stays for the log and counts nowhere
export type CollectionStatus = "posting" | "posted" | "partial" | "failed" | "cancelled";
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
  area: string; // 📍 منطقة / عنوان العميل وقت التحصيل - the customer's area / address at the time
  discountWanted: number; // 🏷️ خصم التسوية اللي المندوب طلبه مع التحصيل - the settlement discount the rep asked for with it
  createdAt: string; // ISO
  updatedAt: string; // ISO
  movedDay?: string | null; // 📅 اليوم اللي اتنقل له (YYYY-MM-DD) - the day it was moved to
  moving?: boolean; // 📅 بيتنقل دلوقتي - being moved right now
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
  `ALTER TABLE rep_collections ADD COLUMN IF NOT EXISTS discount_wanted numeric NOT NULL DEFAULT 0`,
  `ALTER TABLE rep_collections ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT ''`,
  // 📅 اتنقل ليوم تاني (الأدمن: إلغاء + amend بتاريخ جديد)، فاضي = يوم التحصيل - moved to another day (admin), empty = its own day
  `ALTER TABLE rep_collections ADD COLUMN IF NOT EXISTS moved_day date`,
  // 📅 بيتنقل دلوقتي: الدفعة القديمة ممكن تبان ملغية لثواني - being moved now: the old PE may look cancelled for seconds
  `ALTER TABLE rep_collections ADD COLUMN IF NOT EXISTS moving_until timestamptz`,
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
// عمود date بيرجع Date نص الليل بالتوقيت المحلي: من مكوّناته المحلية - a date column comes back as local midnight
const dayOf = (v: unknown): string | null => {
  if (!v) return null;
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  return null;
};
// يوم التحصيل الفعلي في SQL (اتنقل = اليوم الجديد) - the collection's effective day in SQL (moved = the new day)
const COL_DAY_SQL = `COALESCE(moved_day, (created_at AT TIME ZONE 'Africa/Cairo')::date)`;
export const receiptNoOf = (id: number) => `COL-${String(id).padStart(5, "0")}`;
const STATUSES: CollectionStatus[] = ["posting", "posted", "partial", "failed", "cancelled"];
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
  discountWanted: r2(Number(r.discount_wanted ?? 0)),
  area: String(r.area ?? ""),
  createdAt: new Date(String(r.created_at)).toISOString(),
  movedDay: dayOf(r.moved_day),
  moving: !!r.moving_until && new Date(String(r.moving_until)).getTime() > Date.now(),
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

// من القاعدة على طول (من غير الكاش المشترك) - straight from the database (skipping the shared cache)
export async function freshCollections(ids: number[]): Promise<Map<number, RepCollection>> {
  const sql = await db();
  if (!sql || !ids.length) return new Map();
  const rows = (await sql.query(`SELECT * FROM rep_collections WHERE id = ANY($1::bigint[])`, [ids], {})) as Record<string, unknown>[];
  return new Map(rows.map((r) => [Number(r.id), toCollection(r)]));
}
export async function forgetCollectionReads(): Promise<void> {
  const url = basketDatabaseUrl();
  if (url) await forgetReads(url, ["rep_collections"]);
}
// 🔗 الدفعة اتلغت وليها بديل في ERPNext: السجل بيشاور عليه (لو الصف لسه زي ما قريناه) - a cancelled payment has a replacement in
// ERPNext: the record points at it (only if the row is still as we read it)
export async function relinkCollection(c: RepCollection, parts: CollectionPart[], day: string | null): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(
    `UPDATE rep_collections SET parts = $2::jsonb, amount = $3, moved_day = COALESCE($4::date, moved_day), updated_at = now() WHERE id = $1 AND parts = $5::jsonb`,
    [c.id, JSON.stringify(parts), r2(parts.filter((p) => p.state === "posted").reduce((s, p) => s + p.amount, 0)), day, JSON.stringify(c.parts)]
  );
}

// 🔒 قفل التسجيل: صف جديد "posting"، أو صف فشل قبل كده / قفل قديم (أكتر من 90 ثانية = السيرفر وقع في النص). لو حد تاني
// بيسجله دلوقتي = null (الضغطة التانية بتستنى). الإعادة بتكمل الأجزاء اللي لسه متسجلتش بس (الجديدة بتتجاهل)
// The saving lock: a new "posting" row, or one that failed before / a stale lock (over 90 s = the server died midway).
// Someone else saving it now = null (the second tap waits). A retry only finishes the parts not yet recorded
export async function lockCollection(c: {
  uuid: string; repId: string; repName: string; van: string; customer: string; customerName: string; amount: number; parts: CollectionPart[]; note: string; balanceBefore: number; discountWanted?: number; area?: string;
}): Promise<RepCollection | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `INSERT INTO rep_collections (uuid, rep_id, rep_name, van, customer, customer_name, amount, parts, note, balance_before, status, discount_wanted, area)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'posting', $11, $12)
     ON CONFLICT (uuid) DO UPDATE SET status = 'posting', updated_at = now()
       WHERE rep_collections.rep_id = EXCLUDED.rep_id
         AND (rep_collections.status IN ('failed', 'partial') OR (rep_collections.status = 'posting' AND rep_collections.updated_at < now() - interval '90 seconds'))
     RETURNING *`,
    [c.uuid, c.repId, c.repName, c.van, c.customer, c.customerName, r2(c.amount), JSON.stringify(c.parts), c.note, r2(c.balanceBefore), r2(c.discountWanted ?? 0), c.area ?? ""]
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

// تحصيلات فترة (repId = مندوب واحد، null = الكل)، الأحدث الأول. الأيام = [00:00 القاهرة لـ from، 00:00 القاهرة بعد to)
// بوقت التحصيل (lib/cairo-day) - a period's collections (repId = one rep, null = all), newest first. Days = [Cairo 00:00 of
// from, Cairo 00:00 after to) by the collection's time (lib/cairo-day)
export async function listCollections(repId: string | null, fromDay: string, toDay: string): Promise<RepCollection[] | null> {
  const sql = await db();
  if (!sql) return null;
  // 📅 باليوم الفعلي (اللي اتنقل = يومه الجديد): نفس أيام القاهرة الكاملة - by the effective day (moved = its new day)
  const rows = (await sql.query(
    `SELECT * FROM rep_collections
     WHERE ($1::text IS NULL OR rep_id = $1)
       AND ${COL_DAY_SQL} >= $2::date AND ${COL_DAY_SQL} <= $3::date
     ORDER BY ${COL_DAY_SQL} DESC, created_at DESC
     LIMIT 2000`,
    [repId, fromDay, toDay]
  )) as Record<string, unknown>[];
  return rows.map(toCollection);
}

// كل تحصيلات عميل، الأحدث الأول - all of a customer's collections, newest first
export async function collectionsOf(customer: string): Promise<RepCollection[]> {
  const sql = await db();
  if (!sql) return [];
  const rows = (await sql.query(`SELECT * FROM rep_collections WHERE customer = $1 ORDER BY ${COL_DAY_SQL} DESC, created_at DESC LIMIT 500`, [customer])) as Record<string, unknown>[];
  return rows.map(toCollection);
}

// 📅 تغيير التاريخ: علامة "بيتنقل" (دقيقتين) قبل الإلغاء، وبعد الـ amend الدفعات الجديدة واليوم الجديد - the date move: a
// "moving" mark (two minutes) before the cancel; after the amend the new PEs and the new day
export async function setCollectionMoving(id: number, on: boolean): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(`UPDATE rep_collections SET moving_until = ${on ? "now() + interval '2 minutes'" : "NULL"} WHERE id = $1`, [id]);
}
export async function moveCollectionDay(id: number, parts: CollectionPart[], day: string): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(`UPDATE rep_collections SET parts = $2::jsonb, moved_day = $3::date, moving_until = NULL, updated_at = now() WHERE id = $1`, [id, JSON.stringify(parts), day]);
}

// ✏️ بعد تعديل اتعمل (طريقة / مبلغ / خصم): الأجزاء والمبلغ والرصيد بعد - after a done edit: the parts, amount and balance after
export async function updateCollectionAfterEdit(id: number, patch: { parts?: CollectionPart[]; amount?: number; balanceDelta?: number }): Promise<void> {
  const sql = await db();
  if (!sql) return;
  await sql.query(
    `UPDATE rep_collections SET
       parts = COALESCE($2::jsonb, parts),
       amount = COALESCE($3, amount),
       balance_after = CASE WHEN balance_after IS NULL THEN NULL ELSE balance_after + $4 END,
       updated_at = now()
     WHERE id = $1`,
    [id, patch.parts ? JSON.stringify(patch.parts) : null, patch.amount === undefined ? null : r2(patch.amount), r2(patch.balanceDelta ?? 0)]
  );
}

// 🚫 التحصيل اتلغى (عمره ما بيتمسح: بيفضل للسجل). مرة واحدة بس (true = اتعلم دلوقتي) - mark a collection cancelled (never
// deleted: kept for the log). Only once (true = marked now)
export async function markCollectionCancelled(id: number, reason: string): Promise<boolean> {
  const sql = await db();
  if (!sql) return false;
  const rows = (await sql.query(
    `UPDATE rep_collections SET status = 'cancelled', error = $2, updated_at = now() WHERE id = $1 AND status <> 'cancelled' RETURNING id`,
    [id, reason.slice(0, 300)]
  )) as Record<string, unknown>[];
  return rows.length > 0;
}
