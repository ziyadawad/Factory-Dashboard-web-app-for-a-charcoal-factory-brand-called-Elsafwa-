// 🆕 العملاء الجدد من التطبيق: طلب تأكيد لكل عميل (Neon) + أول فاتورة بيع ليه (قراية من ERPNext) لحساب العمولة.
// مفيش أي قيد محاسبي هنا: القرار بيتسجل عندنا + سطر حالة على العميل نفسه، والعمولة تقرير بس
// New customers from the app: an approval request each (Neon) + his first sale invoice (read from ERPNext) for the commission.
// No accounting entry anywhere: the decision is ours + a status line on the customer, and the commission is a report only
import { neon, NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { cairoDateOf } from "./cairo-day";
import { withStatus, type CheckedGps } from "./customer-location";
import { erpPost } from "./erp";
import { NEW_CUSTOMERS_TABLE as T, type FirstSale, type NearCustomer, type NewCustomerRecord, type NewCustomerRow, type NewCustomerStatus } from "./new-customers-types";
import { packetsOf, productOfItem } from "./sales";

// status "draft" = اتحجز قبل ما العميل يتعمل في ERPNext (لو الربط وقع بيتصلح لوحده في heal) - reserved before the ERPNext insert
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${T} (
     id bigserial PRIMARY KEY,
     customer_id text UNIQUE,
     name text NOT NULL,
     phone text,
     area text NOT NULL DEFAULT '',
     address text NOT NULL DEFAULT '',
     type text NOT NULL DEFAULT '',
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     lat double precision NOT NULL,
     lng double precision NOT NULL,
     accuracy integer NOT NULL,
     captured_at timestamptz NOT NULL,
     near jsonb NOT NULL DEFAULT '[]'::jsonb,
     created_at timestamptz NOT NULL DEFAULT now(),
     status text NOT NULL DEFAULT 'draft',
     decided_by text,
     decided_at timestamptz,
     reason text NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS ${T}_status ON ${T} (status, created_at DESC)`,
];
type Row = Record<string, unknown>;
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function q(text: string, params: unknown[] = []): Promise<Row[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  client ??= neon(url);
  const sql = client;
  ready ??= (async () => {
    for (const statement of SCHEMA) await sql.query(statement);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  await ready;
  return (await sql.query(text, params)) as Row[];
}
const iso = (v: unknown) => new Date(v as string).toISOString();
const toRecord = (r: Row): NewCustomerRecord => ({
  id: Number(r.id),
  customerId: String(r.customer_id ?? ""),
  name: String(r.name),
  phone: r.phone ? String(r.phone) : null,
  area: String(r.area),
  address: String(r.address),
  type: String(r.type),
  repId: String(r.rep_id),
  repName: String(r.rep_name),
  gps: { lat: Number(r.lat), lng: Number(r.lng), accuracy: Number(r.accuracy), at: iso(r.captured_at) },
  near: Array.isArray(r.near) ? (r.near as NearCustomer[]) : [],
  createdAt: iso(r.created_at),
  status: r.status as NewCustomerStatus,
  decidedBy: r.decided_by ? String(r.decided_by) : null,
  decidedAt: r.decided_at ? iso(r.decided_at) : null,
  reason: String(r.reason ?? ""),
});

// ===== التسجيل - recording =====
export async function reserveNewCustomer(c: { name: string; phone: string | null; area: string; address: string; type: string; repId: string; repName: string; gps: CheckedGps; near: NearCustomer[] }): Promise<number> {
  const rows = await q(
    `INSERT INTO ${T} (name, phone, area, address, type, rep_id, rep_name, lat, lng, accuracy, captured_at, near)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb) RETURNING id`,
    [c.name, c.phone, c.area, c.address, c.type, c.repId, c.repName, c.gps.lat, c.gps.lng, c.gps.accuracy, c.gps.at, JSON.stringify(c.near)]
  );
  return Number(rows[0].id);
}
export async function confirmNewCustomer(id: number, customerId: string): Promise<void> {
  await q(`UPDATE ${T} SET customer_id = $2, status = 'pending' WHERE id = $1 AND status = 'draft'`, [id, customerId]);
}
export async function dropReservation(id: number): Promise<void> {
  await q(`DELETE FROM ${T} WHERE id = $1 AND status = 'draft'`, [id]);
}
// حجز فضل من غير ربط (النت وقع بعد العمل في ERPNext): ندوّر على العميل باللوكيشن بتاعه ونربطه، ولو مش موجود نشيل الحجز
// A reservation left unlinked (the connection dropped after the ERPNext insert): find the customer by his point and link, else drop it
async function heal(): Promise<void> {
  const drafts = await q(`SELECT id, lat, lng, created_at FROM ${T} WHERE status = 'draft'`);
  for (const d of drafts) {
    const age = Date.now() - Date.parse(iso(d.created_at));
    if (age < 120_000) continue;
    const { message } = await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", {
      doctype: "Customer", fields: ["name"], limit_page_length: 1, order_by: "creation desc",
      filters: [["customer_details", "like", `%${Number(d.lat).toFixed(6)},${Number(d.lng).toFixed(6)}%`]],
    });
    if (message?.[0]) await confirmNewCustomer(Number(d.id), message[0].name).catch(() => dropReservation(Number(d.id))); // متسجل خلاص - already tracked
    else if (age > 600_000) await dropReservation(Number(d.id));
  }
}

// ===== القراية - reading =====
export async function pendingNewCustomers(): Promise<number> {
  const rows = await q(`SELECT count(*)::int AS n FROM ${T} WHERE status = 'pending'`);
  return Number(rows[0]?.n ?? 0);
}
export async function newCustomerOf(customerId: string): Promise<NewCustomerRecord | null> {
  const rows = await q(`SELECT * FROM ${T} WHERE customer_id = $1`, [customerId]);
  return rows[0] ? toRecord(rows[0]) : null;
}
export async function allNewCustomers(): Promise<NewCustomerRecord[]> {
  return (await q(`SELECT * FROM ${T} WHERE status <> 'draft' ORDER BY created_at DESC`)).map(toRecord);
}
export async function newCustomerRows(): Promise<{ rows: NewCustomerRow[]; salesOk: boolean }> {
  await heal().catch((e) => console.error("[new-customers] heal failed:", e instanceof Error ? e.message : e));
  const list = await allNewCustomers();
  const first = await firstSales(list.map((c) => c.customerId)).catch((e) => {
    console.error("[new-customers] invoices failed:", e instanceof Error ? e.message : e);
    return null;
  });
  return { rows: list.map((c) => ({ ...c, day: cairoDateOf(c.createdAt), first: first?.get(c.customerId) ?? null })), salesOk: first !== null };
}

// 🧾 أول فاتورة بيع لكل عميل (معتمدة ومش ملغية) وباكتها بعد خصم مرتجعها - each customer's first sale (submitted, not cancelled), net of its returns
export async function firstSales(customers: string[]): Promise<Map<string, FirstSale>> {
  const out = new Map<string, FirstSale>();
  const get = async <X>(body: Row) => (await erpPost<{ message: X[] }>("/api/method/frappe.client.get_list", { doctype: "Sales Invoice", limit_page_length: 0, ...body })).message ?? [];
  type Head = { name: string; customer: string; posting_date: string; grand_total: number; rounded_total: number | null; is_return: number; return_against: string | null };
  const heads: Head[] = [];
  for (let i = 0; i < customers.length; i += 200)
    heads.push(...(await get<Head>({
      filters: [["docstatus", "=", 1], ["customer", "in", customers.slice(i, i + 200)]],
      fields: ["name", "customer", "posting_date", "grand_total", "rounded_total", "is_return", "return_against"],
      order_by: "posting_date asc, posting_time asc, creation asc",
    })));
  const sales = new Map<string, Head[]>();
  for (const h of heads) if (!h.is_return) sales.set(h.customer, [...(sales.get(h.customer) ?? []), h]);
  const names = new Map<string, { customer: string; back: boolean }>();
  for (const [customer, list] of Array.from(sales)) names.set(list[0].name, { customer, back: false });
  for (const h of heads) {
    if (!h.is_return) continue;
    const mine = sales.get(h.customer);
    // مرتجع من غير فاتورة أصلية: بيتخصم لو مفيش غير فاتورة واحدة - a return with no original: deducted when there is only one sale
    if (mine && (h.return_against ? h.return_against === mine[0].name : mine.length === 1)) names.set(h.name, { customer: h.customer, back: true });
  }
  const child = "`tabSales Invoice Item`";
  const products = productOfItem();
  const packets = new Map<string, { sold: number; returned: number }>();
  const all = Array.from(names.keys());
  for (let i = 0; i < all.length; i += 200) {
    const lines = await get<{ name: string; item_code: string; qty: number }>({
      filters: [["name", "in", all.slice(i, i + 200)]],
      fields: ["name", `${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`],
      group_by: `name, ${child}.item_code`,
    });
    for (const l of lines) {
      if (!products.has(l.item_code)) continue; // نفس عدّ الباكت في كل الأرقام - the same packet count as everywhere
      const of = names.get(l.name)!;
      const p = packets.get(of.customer) ?? { sold: 0, returned: 0 };
      const n = Math.abs(packetsOf(l.item_code, Number(l.qty) || 0));
      if (of.back) p.returned += n;
      else p.sold += n;
      packets.set(of.customer, p);
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  for (const [customer, [h]] of Array.from(sales)) {
    const p = packets.get(customer) ?? { sold: 0, returned: 0 };
    out.set(customer, { invoice: h.name, date: String(h.posting_date).slice(0, 10), sold: r2(p.sold), returned: r2(p.returned), packets: r2(Math.max(0, p.sold - p.returned)), amount: r2(Number(h.rounded_total) || Number(h.grand_total) || 0) });
  }
  return out;
}

// ===== القرار - the decision =====
// from = الحالة اللي كانت قدام اللي بيقرر: لو اتغيرت = null (409) - the status the decider saw; changed meanwhile = null
export async function decideNewCustomer(id: number, from: NewCustomerStatus, to: "approved" | "rejected", by: string, reason: string): Promise<NewCustomerRecord | null> {
  const rows = await q(`UPDATE ${T} SET status = $3, decided_by = $4, decided_at = now(), reason = $5 WHERE id = $1 AND status = $2 RETURNING *`, [id, from, to, by, reason]);
  return rows[0] ? toRecord(rows[0]) : null;
}
// سطر الحالة على العميل نفسه في ERPNext - the status line on the ERPNext customer itself
export async function markOnCustomer(customerId: string, status: NewCustomerStatus): Promise<void> {
  const { message } = await erpPost<{ message: { customer_details: string | null } }>("/api/method/frappe.client.get_value", { doctype: "Customer", filters: { name: customerId }, fieldname: ["customer_details"] });
  if (!message) return;
  const was = message.customer_details ?? "";
  const next = withStatus(was, status);
  if (next !== was) await erpPost("/api/method/frappe.client.set_value", { doctype: "Customer", name: customerId, fieldname: { customer_details: next } });
}
// لوكيشن اتحدّث وهو لسه مستني: الكارت بيتحدث - a location updated while still pending: the card follows
export async function movePending(customerId: string, gps: CheckedGps, near: NearCustomer[]): Promise<void> {
  await q(`UPDATE ${T} SET lat = $2, lng = $3, accuracy = $4, captured_at = $5, near = $6::jsonb WHERE customer_id = $1 AND status = 'pending'`, [customerId, gps.lat, gps.lng, gps.accuracy, gps.at, JSON.stringify(near)]);
}
