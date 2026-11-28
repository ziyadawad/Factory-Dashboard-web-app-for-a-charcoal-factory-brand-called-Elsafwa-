// سلة العملاء وعلامة "تمت المراجعة" لكل خط: في Postgres بتاعنا (DATABASE_URL، نفس قاعدة واتساب)، مش في ERPNext.
// مشتركة لكل اللي فاتحين الداشبورد. من غير imports بـ @/ عشان تتجرب لوحدها
// The customers basket and the "reviewed" flag per route: in our Postgres (DATABASE_URL, the WhatsApp database),
// not in ERPNext. Shared by every viewer. No "@/" imports so it can be tested alone
import { neon } from "@neondatabase/serverless";

export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export type BasketEntry = { id: string; route: string; reason: string; by: string; at: string };
export type ReviewEntry = { id: string; by: string; at: string };

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS customer_basket (
     customer_id text PRIMARY KEY, route text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
     moved_by text NOT NULL DEFAULT '', moved_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS customer_reviewed (
     customer_id text PRIMARY KEY, reviewed_by text NOT NULL DEFAULT '', reviewed_at timestamptz NOT NULL DEFAULT now())`,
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
