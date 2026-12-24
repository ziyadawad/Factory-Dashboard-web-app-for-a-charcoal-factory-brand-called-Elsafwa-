// ➕ "إضافة على الفاتورة": الفاتورة المتسجلة عمرها ما بتتعدل ولا بتتلغي، فالإضافة = فاتورة بيع جديدة صغيرة لنفس العميل
// مربوطة بالأصلية (remarks "إضافة على فاتورة <الأصلية>" + الصف ده في Neon). الصف ده كمان هو سجل «✏️ التعديلات» في
// الداشبورد: seen_at = «تم الاطلاع». الإضافة مش محتاجة موافقة
// "Add to an invoice": a saved invoice is never edited or cancelled, so an add-on = a NEW small Sales Invoice for the same
// customer linked to the original (remarks "إضافة على فاتورة <original>" + this Neon row). This row is also the
// dashboard's «✏️ التعديلات» log: seen_at = «تم الاطلاع». No approval is needed for the add
import { isNeonError, neon, NeonQueryFunction, queueWrite } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";

export interface InvoiceAddon {
  id: number;
  addon: string; // الفاتورة الجديدة - the new invoice
  original: string;
  repId: string;
  repName: string;
  van: string;
  customer: string;
  customerName: string;
  items: { name: string; qty: number }[];
  packets: number;
  amount: number;
  createdAt: string; // ISO
  seenAt: string | null;
  seenBy: string | null;
}

// "إضافة على فاتورة ACC-SINV-2026-00123" في remarks - in the remarks
export const ADDON_TEXT = "إضافة على فاتورة";
export const addonOriginalOf = (remarks: unknown): string | null => /إضافة على فاتورة ([A-Za-z0-9][A-Za-z0-9\-/.]*)/.exec(String(remarks ?? ""))?.[1] ?? null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS rep_invoice_addons (
     id bigserial PRIMARY KEY,
     addon text NOT NULL UNIQUE,
     original text NOT NULL,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     van text NOT NULL DEFAULT '',
     customer text NOT NULL,
     customer_name text NOT NULL DEFAULT '',
     items jsonb NOT NULL DEFAULT '[]'::jsonb,
     packets numeric NOT NULL DEFAULT 0,
     amount numeric NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT now(),
     seen_at timestamptz,
     seen_by text)`,
  `CREATE INDEX IF NOT EXISTS rep_invoice_addons_original ON rep_invoice_addons (original)`,
  `CREATE INDEX IF NOT EXISTS rep_invoice_addons_created ON rep_invoice_addons (created_at DESC)`,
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
export const addonStoreAvailable = () => basketDatabaseUrl() !== null;

const r2 = (n: number) => Math.round(n * 100) / 100;
const toAddon = (r: Record<string, unknown>): InvoiceAddon => ({
  id: Number(r.id),
  addon: String(r.addon),
  original: String(r.original),
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  van: String(r.van ?? ""),
  customer: String(r.customer),
  customerName: String(r.customer_name ?? ""),
  items: Array.isArray(r.items) ? (r.items as InvoiceAddon["items"]) : [],
  packets: r2(Number(r.packets ?? 0)),
  amount: r2(Number(r.amount ?? 0)),
  createdAt: new Date(String(r.created_at)).toISOString(),
  seenAt: r.seen_at ? new Date(String(r.seen_at)).toISOString() : null,
  seenBy: r.seen_by ? String(r.seen_by) : null,
});

// بيتسجل مرة واحدة لكل فاتورة إضافة (الإعادة مش بتعمل صف تاني) - recorded once per add-on invoice (a retry adds no row)
export async function recordAddon(a: Omit<InvoiceAddon, "id" | "createdAt" | "seenAt" | "seenBy">): Promise<void> {
  const text = `INSERT INTO rep_invoice_addons (addon, original, rep_id, rep_name, van, customer, customer_name, items, packets, amount)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
     ON CONFLICT (addon) DO NOTHING`;
  const params = [a.addon, a.original, a.repId, a.repName, a.van, a.customer, a.customerName, JSON.stringify(a.items), r2(a.packets), r2(a.amount)];
  try {
    const sql = await db();
    if (!sql) return;
    await sql.query(text, params);
  } catch (e) {
    // 🧯 Neon واقف: الفاتورة اتعملت في ERPNext، والصف بيستنى في الطابور - Neon down: the invoice exists in ERPNext; the row is queued
    const url = basketDatabaseUrl();
    if (!url || !isNeonError(e)) throw e;
    await queueWrite(url, text, params, `addon ${a.addon}`);
  }
}

// آخر الإضافات (الأحدث الأول): اللي لسه متشافتش كلها + آخر اللي اتشافت - the latest: every unseen one + the latest seen
export async function listAddons(days = 14): Promise<InvoiceAddon[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT * FROM rep_invoice_addons
     WHERE seen_at IS NULL OR created_at > now() - ($1::int * interval '1 day')
     ORDER BY created_at DESC
     LIMIT 300`,
    [days]
  )) as Record<string, unknown>[];
  return rows.map(toAddon);
}

// ✓ تم الاطلاع: ids = واحدة أو أكتر، null = الكل - seen: ids = one or more, null = all
export async function markAddonsSeen(ids: number[] | null, by: string): Promise<number> {
  const sql = await db();
  if (!sql) return 0;
  const rows = (await (ids === null
    ? sql.query(`UPDATE rep_invoice_addons SET seen_at = now(), seen_by = $1 WHERE seen_at IS NULL RETURNING id`, [by])
    : sql.query(`UPDATE rep_invoice_addons SET seen_at = now(), seen_by = $2 WHERE seen_at IS NULL AND id = ANY($1::bigint[]) RETURNING id`, [ids, by]))) as unknown[];
  return rows.length;
}
