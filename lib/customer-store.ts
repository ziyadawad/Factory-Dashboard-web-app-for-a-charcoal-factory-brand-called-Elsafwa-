// سلة العملاء وعلامة "تمت المراجعة" لكل خط: في Postgres بتاعنا (DATABASE_URL، نفس قاعدة واتساب)، مش في ERPNext.
// مشتركة لكل اللي فاتحين الداشبورد. من غير imports بـ @/ عشان تتجرب لوحدها
// The customers basket and the "reviewed" flag per route: in our Postgres (DATABASE_URL, the WhatsApp database),
// not in ERPNext. Shared by every viewer. No "@/" imports so it can be tested alone
import { neon } from "@neondatabase/serverless";

export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export type BasketEntry = { id: string; route: string; reason: string; by: string; at: string };
export type ReviewEntry = { id: string; by: string; at: string };
export type DraftFields = { mobile?: string; area?: string; address?: string; segment?: "جملة" | "قطاعي" };
export type DraftEntry = { id: string; fields: DraftFields; by: string; at: string; mismatch?: Partial<Record<keyof DraftFields, string>> };

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS customer_basket (
     customer_id text PRIMARY KEY, route text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
     moved_by text NOT NULL DEFAULT '', moved_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS customer_reviewed (
     customer_id text PRIMARY KEY, reviewed_by text NOT NULL DEFAULT '', reviewed_at timestamptz NOT NULL DEFAULT now())`,
  // تعديلات مستنية الرفع لـ ERPNext - edits waiting for the ERPNext upload
  `CREATE TABLE IF NOT EXISTS customer_drafts (
     customer_id text PRIMARY KEY, fields jsonb NOT NULL DEFAULT '{}'::jsonb, mismatch jsonb,
     edited_by text NOT NULL DEFAULT '', edited_at timestamptz NOT NULL DEFAULT now())`,
];

const iso = (v: unknown) => {
  const d = v instanceof Date ? v : new Date(String(v ?? ""));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function makeStore(query: Query) {
  let ready: Promise<void> | null = null;
  const q: Query = async (sql, params = []) => {
    ready ??= (async () => {
      for (const statement of SCHEMA) await query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
    await ready;
    return query(sql, params);
  };
  return {
    async list(): Promise<{ basket: BasketEntry[]; reviewed: ReviewEntry[] }> {
      const [b, r] = await Promise.all([
        q(`SELECT customer_id, route, reason, moved_by, moved_at FROM customer_basket ORDER BY moved_at DESC`),
        q(`SELECT customer_id, reviewed_by, reviewed_at FROM customer_reviewed`),
      ]);
      return {
        basket: b.map((x) => ({ id: text(x.customer_id), route: text(x.route), reason: text(x.reason), by: text(x.moved_by), at: iso(x.moved_at) })),
        reviewed: r.map((x) => ({ id: text(x.customer_id), by: text(x.reviewed_by), at: iso(x.reviewed_at) })),
      };
    },
    // للسلة (لو موجود: السبب والخط بيتحدثوا) - to the basket (if already there: reason and route update)
    async add(ids: string[], route: string, reason: string, by: string) {
      if (ids.length === 0) return;
      await q(
        `INSERT INTO customer_basket (customer_id, route, reason, moved_by, moved_at)
         SELECT unnest($1::text[]), $2, $3, $4, now()
         ON CONFLICT (customer_id) DO UPDATE SET route = EXCLUDED.route, reason = EXCLUDED.reason,
           moved_by = EXCLUDED.moved_by, moved_at = now()`,
        [ids, route, reason, by]
      );
    },
    async restore(ids: string[]) {
      if (ids.length === 0) return;
      await q(`DELETE FROM customer_basket WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    async review(ids: string[], by: string) {
      if (ids.length === 0) return;
      await q(
        `INSERT INTO customer_reviewed (customer_id, reviewed_by, reviewed_at)
         SELECT unnest($1::text[]), $2, now()
         ON CONFLICT (customer_id) DO UPDATE SET reviewed_by = EXCLUDED.reviewed_by, reviewed_at = now()`,
        [ids, by]
      );
    },
    async drafts(): Promise<DraftEntry[]> {
      const rows = await q(`SELECT customer_id, fields, mismatch, edited_by, edited_at FROM customer_drafts ORDER BY edited_at DESC`);
      const obj = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? undefined);
      return rows.map((x) => ({ id: text(x.customer_id), fields: obj(x.fields) ?? {}, mismatch: obj(x.mismatch) ?? undefined, by: text(x.edited_by), at: iso(x.edited_at) }));
    },
    // الحقول الجديدة بتتدمج مع القديمة (حقل فاضي = اتشال)، وأي فرق قديم بيتمسح - new fields merge into old ones (empty = removed)
    async setDraft(id: string, fields: DraftFields, by: string) {
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === "string"));
      await q(
        `INSERT INTO customer_drafts (customer_id, fields, mismatch, edited_by, edited_at) VALUES ($1, $2::jsonb, NULL, $3, now())
         ON CONFLICT (customer_id) DO UPDATE SET fields = customer_drafts.fields || EXCLUDED.fields, mismatch = NULL,
           edited_by = EXCLUDED.edited_by, edited_at = now()`,
        [id, JSON.stringify(clean), by]
      );
      // الحقول اللي اتبعتت فاضية بتتشال، والمسودة الفاضية بتتمسح - fields sent empty are removed; an empty draft is deleted
      await q(
        `UPDATE customer_drafts SET fields = (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(fields) WHERE value <> '""'::jsonb)
         WHERE customer_id = $1`,
        [id]
      );
      await q(`DELETE FROM customer_drafts WHERE customer_id = $1 AND fields = '{}'::jsonb`, [id]);
    },
    // بعد المراجعة على ERPNext: اللي فضل (ومعاه الفرق) أو مسح - after the ERPNext re-check: what remains (+ the difference) or delete
    async settleDraft(id: string, fields: DraftFields, mismatch: Partial<Record<keyof DraftFields, string>>) {
      if (Object.keys(fields).length === 0) {
        await q(`DELETE FROM customer_drafts WHERE customer_id = $1`, [id]);
        return;
      }
      await q(`UPDATE customer_drafts SET fields = $2::jsonb, mismatch = $3::jsonb WHERE customer_id = $1`, [id, JSON.stringify(fields), JSON.stringify(mismatch)]);
    },
    async undraft(ids: string[]) {
      if (ids.length === 0) return;
      await q(`DELETE FROM customer_drafts WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    async unreview(ids: string[]) {
      if (ids.length === 0) return;
      await q(`DELETE FROM customer_reviewed WHERE customer_id = ANY($1::text[])`, [ids]);
    },
  };
}

// ===== الاتصال الحقيقي (Neon) - the real connection (Neon) =====
function envEndingWith(suffix: string): string | undefined {
  const key = Object.keys(process.env).find((k) => k.endsWith(suffix) && process.env[k]);
  return key ? process.env[key] : undefined;
}
export function basketDatabaseUrl(): string | null {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || envEndingWith("_DATABASE_URL") || envEndingWith("POSTGRES_URL") || "").trim() || null;
}

let store: ReturnType<typeof makeStore> | null = null;
export function customerStore(): ReturnType<typeof makeStore> | null {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!store) {
    const sql = neon(url);
    store = makeStore(async (t, p = []) => (await sql.query(t, p)) as Record<string, unknown>[]);
  }
  return store;
}
