// 🛎️ طلبات العملاء من صفحة الأسعار (/prices): جدول order_requests في Neon بس — مفيش أي حاجة بتتكتب في ERPNext.
// السيرفر بيراجع كل خانة ويحسب الأسعار والإجمالي بنفسه. رقم الموبايل عمره ما بيتكتب في اللوج
// Customer order requests from the prices page (/prices): the Neon table order_requests only — nothing is written to
// ERPNext. The server checks every field and works out prices and the total itself. The phone number is never logged
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { dashboardConfig } from "@/config/dashboard.config";
import { routeForArea } from "./area-route";
import { basketDatabaseUrl } from "./customer-store";
import { hitLimit } from "./login-limit";
import { lineOfRoute, orderCatalog, OTHER_LINE, type OrderProduct } from "./order-catalog";
import { cleanPhone, ORDER_LIMITS, PHONE_RE } from "./order-rules";

const cfg = dashboardConfig.prices.orders;

export type OrderStatus = "new" | "handled" | "cancelled";
export type OrderItem = { id: string; name: string; qty: number; price: number; total: number };
export type OrderRequest = {
  id: number;
  createdAt: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  line: string; // "خط 1" … أو "مناطق أخرى" - or "other areas"
  notes: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  handledBy: string | null;
  handledAt: string | null;
};
export type OrderSummary = { total: number; byLine: Record<string, number>; ids: number[] };

// غلط بيتقال للي باعت. extra = بيانات زيادة للمتصفح (الأسعار الجديدة) - an error shown to the sender; extra = data for the browser (new prices)
export class OrderError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS order_requests (
     id bigserial PRIMARY KEY,
     client_key text UNIQUE,
     created_at timestamptz NOT NULL DEFAULT now(),
     name text NOT NULL,
     phone text NOT NULL,
     address text NOT NULL,
     area text NOT NULL,
     line text NOT NULL,
     notes text NOT NULL DEFAULT '',
     items jsonb NOT NULL,
     total numeric NOT NULL,
     status text NOT NULL DEFAULT 'new',
     handled_by text,
     handled_at timestamptz,
     source text NOT NULL DEFAULT 'prices')`,
  `CREATE INDEX IF NOT EXISTS order_requests_status ON order_requests (status, created_at DESC)`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function query(text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new OrderError("الطلبات مش متاحة دلوقتي — كلمنا على الأرقام اللي فوق", 503);
  const sql = (client ??= neon(url));
  ready ??= (async () => {
    for (const statement of SCHEMA) await sql.query(statement);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  await ready;
  return (await sql.query(text, params)) as Record<string, unknown>[];
}

const LINES = dashboardConfig.customers.routes.map((r) => r.name);
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const knownLine = (v: unknown) => (LINES.includes(String(v)) ? String(v) : OTHER_LINE);
const fromRow = (r: Record<string, unknown>): OrderRequest => ({
  id: Number(r.id),
  createdAt: iso(r.created_at)!,
  name: String(r.name),
  phone: String(r.phone),
  address: String(r.address),
  area: String(r.area),
  line: knownLine(r.line),
  notes: String(r.notes ?? ""),
  items: (typeof r.items === "string" ? JSON.parse(r.items) : r.items) as OrderItem[],
  total: Number(r.total),
  status: r.status as OrderStatus,
  handledBy: r.handled_by ? String(r.handled_by) : null,
  handledAt: iso(r.handled_at),
});

// نص عادي بس: من غير علامات HTML ولا رموز تحكم، بمسافات عادية - plain text only: no HTML marks or control characters
const plain = (v: unknown) =>
  (typeof v === "string" ? v : "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[<>]/g, " ")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function field(v: unknown, label: string, min: number, max: number): string {
  const text = plain(v);
  if (text.length < min) throw new OrderError(min > 1 && text ? `${label} قصير قوي` : `اكتب ${label}`);
  if (text.length > max) throw new OrderError(`${label} طويل قوي (الحد ${max} حرف)`);
  return text;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// الأصناف من السيرفر: صنف مش معروف أو كمية غلط = رفض - items priced by the server: unknown items or bad quantities are refused
function readItems(raw: unknown): { id: string; qty: number }[] {
  if (!Array.isArray(raw) || !raw.length) throw new OrderError("السلة فاضية — اختار صنف الأول");
  if (raw.length > ORDER_LIMITS.lines) throw new OrderError("الأصناف كتير قوي");
  const seen = new Set<string>();
  return raw.map((r) => {
    const { id, qty } = (r ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || seen.has(id)) throw new OrderError("فيه صنف غلط في الطلب");
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > ORDER_LIMITS.qty) throw new OrderError(`الكمية لازم تبقى من 1 لـ ${ORDER_LIMITS.qty}`);
    seen.add(id);
    return { id, qty };
  });
}

export async function createOrderRequest(body: Record<string, unknown>, ip: string): Promise<{ id: number; total: number }> {
  // خانة مستخبية: البني آدم مش بيشوفها - the hidden field: people never see it
  if (plain(body[ORDER_LIMITS.trap])) throw new OrderError("الطلب ما اتبعتش — كلمنا على الأرقام اللي فوق");
  const name = field(body.name, "الاسم", 2, ORDER_LIMITS.name);
  const phone = cleanPhone(typeof body.phone === "string" ? body.phone : "");
  if (!PHONE_RE.test(phone)) throw new OrderError("رقم الموبايل غلط — لازم 11 رقم ويبدأ بـ 01");
  const address = field(body.address, "العنوان", 3, ORDER_LIMITS.address);
  const area = field(body.area, "المنطقة", 2, ORDER_LIMITS.area);
  const notes = field(body.notes, "الملاحظات", 0, ORDER_LIMITS.notes);
  const wanted = readItems(body.items);
  const key = typeof body.key === "string" && /^[\w-]{16,64}$/.test(body.key) ? body.key : null;

  let catalog: Map<string, OrderProduct>;
  try {
    catalog = await orderCatalog(wanted.map((w) => w.id));
  } catch (error) {
    console.error("[order-requests] prices failed:", error instanceof Error ? error.message : error);
    throw new OrderError("الأسعار مش متاحة دلوقتي — جرب تاني بعد شوية أو كلمنا", 502);
  }
  const items = wanted.map(({ id, qty }): OrderItem => {
    const p = catalog.get(id);
    if (!p) throw new OrderError("فيه صنف مبقاش متاح — حدّث الصفحة وجرب تاني");
    return { id, name: p.name, qty, price: p.price, total: round2(p.price * qty) };
  });
  const total = round2(items.reduce((s, i) => s + i.total, 0));
  // السعر اتغير بعد ما الصفحة اتفتحت: العميل يشوف الجديد ويوافق الأول - a price changed since the page opened: the customer sees and accepts it first
  if (round2(Number(body.shownTotal)) !== total) {
    throw new OrderError("السعر اتحدّث — راجع الإجمالي الجديد وابعت تاني", 409, { prices: Object.fromEntries(items.map((i) => [i.id, i.price])) });
  }

  // نفس الطلب اتبعت تاني (النت قطع) = نفس الرقم، ومش بيتعد في الحد - the same order re-sent (network drop) = the same number, not counted
  if (key) {
    const [again] = await query(`SELECT id, total FROM order_requests WHERE client_key = $1`, [key]);
    if (again) return { id: Number(again.id), total: Number(again.total) };
  }
  if ((await hitLimit(`order:${ip}`, cfg.perHour, 60)) > cfg.perHour) {
    throw new OrderError("بعتّ طلبات كتير — استنى ساعة أو كلمنا على الأرقام اللي فوق", 429);
  }
  const line = lineOfRoute(routeForArea(area, ""));
  const [row] = await query(
    `INSERT INTO order_requests (client_key, name, phone, address, area, line, notes, items, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
     ON CONFLICT (client_key) DO UPDATE SET client_key = excluded.client_key
     RETURNING id, total`,
    [key, name, phone, address, area, line, notes, JSON.stringify(items), total]
  );
  return { id: Number(row.id), total: Number(row.total) };
}

// ===== الداشبورد - the dashboard =====
export async function orderSummary(): Promise<OrderSummary> {
  const rows = await query(`SELECT id, line FROM order_requests WHERE status = 'new' ORDER BY id`);
  const byLine: Record<string, number> = {};
  for (const r of rows) byLine[knownLine(r.line)] = (byLine[knownLine(r.line)] ?? 0) + 1;
  return { total: rows.length, byLine, ids: rows.map((r) => Number(r.id)) };
}
const LIST_MAX = 300;
export async function orderList(filter: string): Promise<{ requests: OrderRequest[]; more: boolean }> {
  const status = filter === "all" ? null : filter === "handled" ? "handled" : "new";
  const rows = await query(`SELECT * FROM order_requests WHERE $1::text IS NULL OR status = $1 ORDER BY created_at DESC LIMIT ${LIST_MAX + 1}`, [status]);
  return { requests: rows.slice(0, LIST_MAX).map(fromRow), more: rows.length > LIST_MAX };
}
// "اتنفذ" للجديد بس، والإلغاء للجديد أو اللي اتنفذ. مفيش مسح - handled: from new only; cancelled: from new or handled. Never deleted
export async function decideOrder(idRaw: unknown, status: "handled" | "cancelled", by: string): Promise<OrderRequest> {
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id < 1) throw new OrderError("طلب غلط");
  const from = status === "handled" ? ["new"] : ["new", "handled"];
  const [row] = await query(`UPDATE order_requests SET status = $2, handled_by = $3, handled_at = now() WHERE id = $1 AND status = ANY($4::text[]) RETURNING *`, [id, status, by, from]);
  if (!row) throw new OrderError("الطلب ده اتقفل قبل كده", 409);
  return fromRow(row);
}
