// 🛎️ طلبات العملاء من صفحة الأسعار (/prices): جدول order_requests في Neon بس — مفيش أي حاجة بتتكتب في ERPNext.
// السيرفر بيراجع كل خانة ويحسب الأسعار والإجمالي بنفسه. رقم الموبايل عمره ما بيتكتب في اللوج
// Customer order requests from the prices page (/prices): the Neon table order_requests only — nothing is written to
// ERPNext. The server checks every field and works out prices and the total itself. The phone number is never logged
import { loadPriceVersions } from "./control-store";
import { neon, NeonQueryFunction } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { hitLimit, peekLimit } from "./login-limit";
import { isOrderGovernorate, routeOrder, type Routed } from "./order-areas";
import { fixCasuarina } from "./casuarina";
import { orderCatalog, OTHER_LINE, tierGroups, type OrderProduct } from "./order-catalog";
import { priceCart, type PricedLine } from "./price-tiers";
import { cleanCode, cleanPhone, CODE_ALPHABET, ORDER_LIMITS, PHONE_RE } from "./order-rules";

const cfg = dashboardConfig.prices.orders;

// اتبعت ← اتأكد ← في الطريق (مع مندوب) ← اتسلّم، أو اتلغى - sent → confirmed → on the way (with a rep) → delivered, or cancelled
export type OrderStatus = "new" | "confirmed" | "shipping" | "delivered" | "cancelled";
export const ORDER_STATUSES: OrderStatus[] = ["new", "confirmed", "shipping", "delivered", "cancelled"];
export type OrderAction = Exclude<OrderStatus, "new">;
// price = سعر الشريحة، base = قبل الخصم، tier = "26-50"، saved = التوفير في السطر. الطلبات القديمة من غير التلاتة دول
// price = the tier's price, base = before the discount, tier = "26-50", saved = the line's savings. Old requests lack these three
export type OrderItem = Pick<PricedLine, "id" | "name" | "qty" | "price" | "total"> & Partial<Pick<PricedLine, "base" | "tier" | "saved">>;
export type OrderRequest = {
  id: number; // الداخلي - internal
  code: string | null; // اللي العميل شايفه (الطلبات القديمة من غير) - what the customer sees (old requests have none)
  createdAt: string;
  name: string;
  phone: string;
  address: string;
  governorate: string | null; // الطلبات القديمة من غير - old requests have none
  area: string;
  line: string; // "خط 1" … أو "مناطق أخرى" - or "other areas"
  routed: Routed | null; // اتوجّه إزاي لما اتبعت: بالمنطقة / بالمحافظة / مناطق أخرى - how it was routed when sent
  moved: { from: string; by: string; at: string } | null; // اتنقل لخط تاني بالإيد - moved to another line by hand
  notes: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  handledBy: string | null; // آخر تغيير: مين وإمتى - the last change: who and when
  handledAt: string | null;
  rep: string | null; // id المندوب اللي معاه الطلب - the rep carrying it
  reason: string | null; // سبب الإلغاء - the cancel reason
  cancelledBy: "customer" | "dashboard" | null;
  times: Partial<Record<OrderStatus, string>>; // إمتى وصل كل حالة - when each status was reached
};
// اللي العميل يشوفه بس: من غير اسم ولا موبايل ولا عنوان - what the customer may see: no name, phone or address
export type PublicOrder = {
  code: string;
  createdAt: string;
  items: Omit<OrderItem, "id" | "tier">[];
  total: number;
  status: OrderStatus;
  times: Partial<Record<OrderStatus, string>>;
  rep: string | null; // الاسم الأول بس - first name only
  reason: string | null;
  cancelledBy: "customer" | "dashboard" | null;
};
// unopened = الجديد اللي المستخدم ده لسه مفتحهوش (الرقم الأحمر) - unopened = new ones this user hasn't opened yet (the red badge)
export type OrderSummary = { total: number; byLine: Record<string, number>; ids: number[]; unopened: number; unopenedLine: string | null };
// 🌐 أرقام الويب سايت (الزيارات بتتعد من يوم ما العداد اتركب) - the website's numbers (visits are counted since the counter was added)
export type SiteStats = {
  since: string | null;
  visits: { today: number; week: number; month: number; total: number };
  visitors: { today: number; week: number; month: number; total: number };
  orders: { today: number; week: number; month: number; total: number };
  value: { month: number; delivered: number };
  status: Record<OrderStatus, number>;
};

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
  // التتبع: رقم عام عشوائي + المراحل - tracking: a random public number + the stages
  `ALTER TABLE order_requests
     ADD COLUMN IF NOT EXISTS code text UNIQUE,
     ADD COLUMN IF NOT EXISTS rep text,
     ADD COLUMN IF NOT EXISTS reason text,
     ADD COLUMN IF NOT EXISTS cancelled_by text,
     ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
     ADD COLUMN IF NOT EXISTS shipped_at timestamptz,
     ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
     ADD COLUMN IF NOT EXISTS cancelled_at timestamptz`,
  // المحافظة والتوجيه، والنقل بالإيد (line_from = الخط الأصلي) - governorate and routing, and the manual move (line_from = the original line)
  `ALTER TABLE order_requests
     ADD COLUMN IF NOT EXISTS governorate text,
     ADD COLUMN IF NOT EXISTS routed_by text,
     ADD COLUMN IF NOT EXISTS line_from text,
     ADD COLUMN IF NOT EXISTS moved_by text,
     ADD COLUMN IF NOT EXISTS moved_at timestamptz`,
  // مين فتح الطلب (لكل مستخدم) + عداد زيارات صفحة الأسعار (أرقام بس، من غير أي بيانات عن الزائر)
  // Who opened the order (per user) + the prices page's visit counter (numbers only, nothing about the visitor)
  `ALTER TABLE order_requests ADD COLUMN IF NOT EXISTS opened_by text[] NOT NULL DEFAULT '{}'`,
  `CREATE TABLE IF NOT EXISTS site_visits (day date PRIMARY KEY, visits int NOT NULL DEFAULT 0, visitors int NOT NULL DEFAULT 0)`,
  // "اتنفذ" القديمة = اتأكد - the old "handled" = confirmed
  `UPDATE order_requests SET status = 'confirmed', confirmed_at = coalesce(confirmed_at, handled_at) WHERE status = 'handled'`,
  `UPDATE order_requests SET cancelled_at = handled_at, cancelled_by = 'dashboard' WHERE status = 'cancelled' AND cancelled_at IS NULL`,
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
const timesOf = (r: Record<string, unknown>): Partial<Record<OrderStatus, string>> => {
  const t: Partial<Record<OrderStatus, string>> = { new: iso(r.created_at)! };
  for (const [s, col] of [["confirmed", "confirmed_at"], ["shipping", "shipped_at"], ["delivered", "delivered_at"], ["cancelled", "cancelled_at"]] as const) {
    const v = iso(r[col]);
    if (v) t[s] = v;
  }
  return t;
};
const cancelledByOf = (v: unknown) => (v === "customer" || v === "dashboard" ? v : null);
const statusOf = (v: unknown): OrderStatus => (ORDER_STATUSES.includes(v as OrderStatus) ? (v as OrderStatus) : "confirmed");
const fromRow = (r: Record<string, unknown>): OrderRequest => ({
  id: Number(r.id),
  code: r.code ? String(r.code) : null,
  createdAt: iso(r.created_at)!,
  name: String(r.name),
  phone: String(r.phone),
  address: String(r.address),
  area: String(r.area),
  governorate: r.governorate ? String(r.governorate) : null,
  line: knownLine(r.line),
  routed: r.routed_by === "area" || r.routed_by === "governorate" || r.routed_by === "other" ? r.routed_by : null,
  moved: r.moved_at ? { from: knownLine(r.line_from), by: String(r.moved_by ?? ""), at: iso(r.moved_at)! } : null,
  notes: String(r.notes ?? ""),
  items: JSON.parse(fixCasuarina(typeof r.items === "string" ? r.items : JSON.stringify(r.items ?? []))) as OrderItem[],
  total: Number(r.total),
  status: statusOf(r.status),
  handledBy: r.handled_by ? String(r.handled_by) : null,
  handledAt: iso(r.handled_at),
  rep: r.rep ? String(r.rep) : null,
  reason: r.reason ? String(r.reason) : null,
  cancelledBy: cancelledByOf(r.cancelled_by),
  times: timesOf(r),
});
const REPS = dashboardConfig.sales.reps;
const firstName = (repId: string | null) => (REPS.find((x) => x.id === repId)?.name ?? "").trim().split(/\s+/)[0] || null;
const toPublic = (r: Record<string, unknown>): PublicOrder => {
  const o = fromRow(r);
  return {
    code: o.code ?? "",
    createdAt: o.createdAt,
    items: o.items.map(({ name, qty, price, total, base, saved }) => ({ name, qty, price, total, base, saved })),
    total: o.total,
    status: o.status,
    times: o.times,
    rep: o.status === "shipping" || o.status === "delivered" ? firstName(o.rep) : null,
    reason: o.status === "cancelled" ? o.reason : null,
    cancelledBy: o.cancelledBy,
  };
};
function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return "SF-" + Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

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
    const { id: sent, qty } = (r ?? {}) as Record<string, unknown>;
    const id = typeof sent === "string" ? fixCasuarina(sent) : null; // صفحة مفتوحة من قبل الاسم الجديد - a page opened before the new name
    if (id === null || seen.has(id)) throw new OrderError("فيه صنف غلط في الطلب");
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > ORDER_LIMITS.qty) throw new OrderError(`الكمية لازم تبقى من 1 لـ ${ORDER_LIMITS.qty}`);
    seen.add(id);
    return { id, qty };
  });
}

export async function createOrderRequest(body: Record<string, unknown>, ip: string): Promise<{ code: string; total: number }> {
  // خانة مستخبية: البني آدم مش بيشوفها - the hidden field: people never see it
  if (plain(body[ORDER_LIMITS.trap])) throw new OrderError("الطلب ما اتبعتش — كلمنا على الأرقام اللي فوق");
  const name = field(body.name, "الاسم", 2, ORDER_LIMITS.name);
  const phone = cleanPhone(typeof body.phone === "string" ? body.phone : "");
  if (!PHONE_RE.test(phone)) throw new OrderError("رقم الموبايل غلط — لازم 11 رقم ويبدأ بـ 01");
  const address = field(body.address, "العنوان", 3, ORDER_LIMITS.address);
  // صفحة قديمة مفتوحة من قبل خانة المحافظة - a page opened before the governorate field existed
  if (body.governorate === undefined) throw new OrderError("الصفحة اتحدّثت — اعملها تحديث واختار المحافظة والمنطقة");
  const governorate = body.governorate;
  if (!isOrderGovernorate(governorate)) throw new OrderError("اختار المحافظة من القايمة");
  const areaText = field(body.area, "المنطقة", 2, ORDER_LIMITS.area);
  const notes = field(body.notes, "الملاحظات", 0, ORDER_LIMITS.notes);
  const wanted = readItems(body.items);
  const key = typeof body.key === "string" && /^[\w-]{16,64}$/.test(body.key) ? body.key : null;

  let catalog: Map<string, OrderProduct>;
  try {
    await loadPriceVersions();
    catalog = await orderCatalog(wanted.map((w) => w.id));
  } catch (error) {
    console.error("[order-requests] prices failed:", error instanceof Error ? error.message : error);
    throw new OrderError("الأسعار مش متاحة دلوقتي — جرب تاني بعد شوية أو كلمنا", 502);
  }
  const chosen = wanted.map(({ id, qty }) => {
    const product = catalog.get(id);
    if (!product) throw new OrderError("فيه صنف مبقاش متاح — حدّث الصفحة وجرب تاني");
    return { product, qty };
  });
  // الشرايح من config على السيرفر؛ أي سعر جاي من المتصفح بيتساب - the tiers come from config here; any price sent by the browser is ignored
  const groups = tierGroups();
  const { lines: items, total } = priceCart(chosen, groups);
  // الخط من السيرفر بس: أي خط جاي من المتصفح بيتساب - the line comes from the server only; one sent by the browser is ignored
  const route = await routeOrder(governorate, areaText, body.areaOther === true);
  if (!route) throw new OrderError('المنطقة مش في قايمة المحافظة دي — اختار من القايمة أو "مش لاقي منطقتي"');
  // السعر اتغير بعد ما الصفحة اتفتحت: العميل يشوف الجديد ويوافق الأول - a price changed since the page opened: the customer sees and accepts it first
  if (round2(Number(body.shownTotal)) !== total) {
    throw new OrderError("السعر اتحدّث — راجع الإجمالي الجديد وابعت تاني", 409, {
      prices: Object.fromEntries(items.map((i) => [i.id, i.price])), // لصفحة قديمة مفتوحة من قبل الشرايح - for a page opened before the tiers existed
      base: Object.fromEntries(items.map((i) => [i.id, i.base])),
      groups,
    });
  }

  // نفس الطلب اتبعت تاني (النت قطع) = نفس الرقم، ومش بيتعد في الحد - the same order re-sent (network drop) = the same number, not counted
  if (key) {
    const [again] = await query(`SELECT code, total FROM order_requests WHERE client_key = $1`, [key]);
    if (again) return { code: String(again.code), total: Number(again.total) };
  }
  if ((await hitLimit(`order:${ip}`, cfg.perHour, 60)) > cfg.perHour) {
    throw new OrderError("بعتّ طلبات كتير — استنى ساعة أو كلمنا على الأرقام اللي فوق", 429);
  }
  // الرقم العشوائي اتكرر (نادر جدا): رقم تاني - the random number already exists (very rare): another one
  for (let tries = 0; ; tries++) {
    try {
      const [row] = await query(
        `INSERT INTO order_requests (client_key, name, phone, address, area, line, notes, items, total, code, governorate, routed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12)
         ON CONFLICT (client_key) DO UPDATE SET client_key = excluded.client_key
         RETURNING code, total`,
        [key, name, phone, address, route.area, route.line, notes, JSON.stringify(items), total, randomCode(), governorate, route.routed]
      );
      return { code: String(row.code), total: Number(row.total) };
    } catch (error) {
      const dup = (error as { code?: string }).code === "23505" && /code/.test(String((error as { constraint?: string }).constraint ?? ""));
      if (!dup || tries >= 4) throw error;
    }
  }
}

// ===== الداشبورد - the dashboard =====
const LIST_MAX = 300;
export async function orderSummary(user: string): Promise<OrderSummary> {
  const rows = await query(`SELECT id, line, $1 = ANY(opened_by) AS opened FROM order_requests WHERE status = 'new' ORDER BY id`, [user]);
  const byLine: Record<string, number> = {};
  for (const r of rows) byLine[knownLine(r.line)] = (byLine[knownLine(r.line)] ?? 0) + 1;
  const first = rows.find((r) => !r.opened); // الجرس بيفتح خطه - the bell opens its line
  return { total: rows.length, byLine, ids: rows.map((r) => Number(r.id)), unopened: rows.filter((r) => !r.opened).length, unopenedLine: first ? knownLine(first.line) : null };
}
export async function markOpened(idsRaw: unknown, user: string): Promise<void> {
  const ids = Array.isArray(idsRaw) ? idsRaw.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, LIST_MAX) : [];
  if (ids.length) await query(`UPDATE order_requests SET opened_by = array_append(opened_by, $1) WHERE id = ANY($2::bigint[]) AND NOT ($1 = ANY(opened_by))`, [user, ids]);
}

// ===== 🌐 الويب سايت - the website =====
const CAIRO_TODAY = `(now() AT TIME ZONE 'Africa/Cairo')::date`;
export async function countVisit(firstToday: boolean): Promise<void> {
  await query(
    `INSERT INTO site_visits (day, visits, visitors) VALUES (${CAIRO_TODAY}, 1, $1)
     ON CONFLICT (day) DO UPDATE SET visits = site_visits.visits + 1, visitors = site_visits.visitors + EXCLUDED.visitors`,
    [firstToday ? 1 : 0]
  );
}
export async function siteStats(): Promise<SiteStats> {
  const day = `(created_at AT TIME ZONE 'Africa/Cairo')::date`;
  // النهارده / آخر 7 أيام / الشهر ده / الكل - today / the last 7 days / this month / all
  const spans = (col: string, sum?: string) =>
    [["today", `${col} = ${CAIRO_TODAY}`], ["week", `${col} > ${CAIRO_TODAY} - 7`], ["month", `${col} >= date_trunc('month', ${CAIRO_TODAY})::date`], ["total", "true"]]
      .map(([name, cond]) => (sum ? `coalesce(sum(${sum}) FILTER (WHERE ${cond}), 0)::int AS ${sum}_${name}` : `count(*) FILTER (WHERE ${cond})::int AS orders_${name}`))
      .join(", ");
  const [v, o, s] = await Promise.all([
    query(`SELECT min(day)::text AS since, ${spans("day", "visits")}, ${spans("day", "visitors")} FROM site_visits`),
    query(
      `SELECT ${spans(day)}, coalesce(sum(total) FILTER (WHERE status <> 'cancelled' AND ${day} >= date_trunc('month', ${CAIRO_TODAY})::date), 0) AS value_month,
         coalesce(sum(total) FILTER (WHERE status = 'delivered'), 0) AS value_delivered FROM order_requests`
    ),
    query(`SELECT status, count(*)::int AS n FROM order_requests GROUP BY status`),
  ]);
  const pick = (row: Record<string, unknown> | undefined, key: string) => ({ today: Number(row?.[`${key}_today`] ?? 0), week: Number(row?.[`${key}_week`] ?? 0), month: Number(row?.[`${key}_month`] ?? 0), total: Number(row?.[`${key}_total`] ?? 0) });
  return {
    since: v[0]?.since ? String(v[0].since) : null,
    visits: pick(v[0], "visits"),
    visitors: pick(v[0], "visitors"),
    orders: pick(o[0], "orders"),
    value: { month: Number(o[0]?.value_month ?? 0), delivered: Number(o[0]?.value_delivered ?? 0) },
    status: Object.fromEntries(ORDER_STATUSES.map((x) => [x, Number(s.find((r) => r.status === x)?.n ?? 0)])) as Record<OrderStatus, number>,
  };
}
export async function orderList(filter: string): Promise<{ requests: OrderRequest[]; more: boolean }> {
  const status = filter === "handled" ? "confirmed" : ORDER_STATUSES.includes(filter as OrderStatus) ? filter : null;
  const rows = await query(`SELECT * FROM order_requests WHERE $1::text IS NULL OR status = $1 ORDER BY created_at DESC LIMIT ${LIST_MAX + 1}`, [status]);
  return { requests: rows.slice(0, LIST_MAX).map(fromRow), more: rows.length > LIST_MAX };
}

// الحالة الجاية ← الحالات اللي ينفع تيجي منها. مفيش رجوع لورا ومفيش مسح
// The next status ← the statuses it may come from. No going back, nothing is deleted
const FROM: Record<OrderAction, OrderStatus[]> = {
  confirmed: ["new"],
  shipping: ["new", "confirmed"],
  delivered: ["new", "confirmed", "shipping"],
  cancelled: ["new", "confirmed", "shipping"],
};
const REASON_MAX = 200;
export async function decideOrder(idRaw: unknown, action: OrderAction, by: string, extra: { rep?: unknown; reason?: unknown } = {}): Promise<OrderRequest> {
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id < 1) throw new OrderError("طلب غلط");
  if (!FROM[action]) throw new OrderError("طلب غلط");
  let rep: string | null = null;
  if (action === "shipping") {
    rep = typeof extra.rep === "string" && REPS.some((r) => r.id === extra.rep) ? extra.rep : null;
    if (!rep) throw new OrderError("اختار المندوب");
  }
  const reason = action === "cancelled" ? field(extra.reason, "السبب", 0, REASON_MAX) || null : null;
  const [row] = await query(
    `UPDATE order_requests SET status = $2, handled_by = $3, handled_at = now(),
       confirmed_at = CASE WHEN $2 IN ('confirmed', 'shipping', 'delivered') THEN coalesce(confirmed_at, now()) ELSE confirmed_at END,
       shipped_at = CASE WHEN $2 = 'shipping' THEN now() ELSE shipped_at END,
       delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END,
       cancelled_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE cancelled_at END,
       cancelled_by = CASE WHEN $2 = 'cancelled' THEN 'dashboard' ELSE cancelled_by END,
       rep = coalesce($5, rep),
       reason = CASE WHEN $2 = 'cancelled' THEN $6 ELSE reason END
     WHERE id = $1 AND status = ANY($4::text[]) RETURNING *`,
    [id, action, by, FROM[action], rep, reason]
  );
  if (!row) throw new OrderError("الطلب ده اتغيرت حالته قبل كده — حدّث القايمة", 409);
  return fromRow(row);
}

// 🔀 نقل الطلب لخط تاني بالإيد (المفتوح بس). الحالة والمندوب زي ما هم - move an open request to another line; its status and rep stay
export async function moveOrder(idRaw: unknown, lineRaw: unknown, by: string): Promise<OrderRequest> {
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id < 1) throw new OrderError("طلب غلط");
  if (typeof lineRaw !== "string" || (lineRaw !== OTHER_LINE && !LINES.includes(lineRaw))) throw new OrderError("اختار الخط");
  const [row] = await query(
    `UPDATE order_requests SET line_from = coalesce(line_from, line), line = $2, moved_by = $3, moved_at = now()
     WHERE id = $1 AND line <> $2 AND status IN ('new', 'confirmed', 'shipping') RETURNING *`,
    [id, lineRaw, by]
  );
  if (!row) throw new OrderError("الطلب ده على الخط ده فعلا أو خلص — حدّث القايمة", 409);
  return fromRow(row);
}

// ===== التتبع العام (موبايل + رقم الطلب مع بعض بس) - public tracking (the phone + the order number together only) =====
const NOT_FOUND = "مش لاقيين طلب بالبيانات دي — راجع رقم الموبايل ورقم الطلب";
const TRACK_PER_10MIN = 60; // كل الطلبات من IP واحد - every lookup from one IP
const MISSES_PER_30MIN = 10; // المحاولات الغلط من IP واحد - wrong pairs from one IP
async function guard(ip: string, phoneRaw: unknown, codeRaw: unknown): Promise<{ phone: string; code: string }> {
  if ((await hitLimit(`track:${ip}`, TRACK_PER_10MIN, 10)) > TRACK_PER_10MIN || (await peekLimit(`trackmiss:${ip}`)) >= MISSES_PER_30MIN) {
    throw new OrderError("محاولات كتير — استنى شوية أو كلمنا على الأرقام اللي فوق", 429);
  }
  const phone = cleanPhone(typeof phoneRaw === "string" ? phoneRaw : "");
  const code = cleanCode(typeof codeRaw === "string" ? codeRaw : "");
  if (!PHONE_RE.test(phone) || !code) return miss(ip);
  return { phone, code };
}
// نفس الرد لأي غلط (رقم مش موجود، موبايل مش بتاعه، شكل غلط) فمحدش يعرف إيه اللي غلط - the same reply for any mismatch
async function miss(ip: string): Promise<never> {
  await hitLimit(`trackmiss:${ip}`, MISSES_PER_30MIN, 30);
  throw new OrderError(NOT_FOUND, 404);
}
export async function trackOrder(phoneRaw: unknown, codeRaw: unknown, ip: string): Promise<PublicOrder> {
  const { phone, code } = await guard(ip, phoneRaw, codeRaw);
  const [row] = await query(`SELECT * FROM order_requests WHERE code = $1 AND phone = $2`, [code, phone]);
  return row ? toPublic(row) : miss(ip);
}
// العميل يلغي بس وهو لسه "اتبعت" - the customer may cancel only while it is still "sent"
export async function cancelByCustomer(phoneRaw: unknown, codeRaw: unknown, ip: string): Promise<PublicOrder> {
  const { phone, code } = await guard(ip, phoneRaw, codeRaw);
  const [row] = await query(
    `UPDATE order_requests SET status = 'cancelled', cancelled_by = 'customer', cancelled_at = now(), handled_by = 'العميل', handled_at = now()
     WHERE code = $1 AND phone = $2 AND status = 'new' RETURNING *`,
    [code, phone]
  );
  if (row) return toPublic(row);
  const [now] = await query(`SELECT * FROM order_requests WHERE code = $1 AND phone = $2`, [code, phone]);
  if (!now) return miss(ip);
  throw new OrderError(now.status === "cancelled" ? "الطلب ده اتلغى خلاص" : "الطلب اتأكد خلاص ومينفعش يتلغي من هنا — كلمنا على الأرقام اللي فوق", 409, { order: toPublic(now) });
}
