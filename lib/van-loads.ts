// 🚚 تحميل العربيات: طلبات المناديب (Neon) + اعتماد الداشبورد = Stock Entry جديد (Material Transfer) بيتعمله submit
// - المندوب بيبعت طلب ← "مستني المراجعة" (Neon بس، ERPNext مبيتلمسش ورصيد العربية مبيتغيرش)، ويقدر يعدّله / يلغيه وهو مستني
// - الداشبورد: ✅ اعتماد (زي ما هو أو بعد ✏️ تعديل) = Stock Entry جديد + submit، ❌ رفض بسبب، أو تحميل / تفريغ مباشر
// - عمره ما بيلغي / يعدّل / يمسح Stock Entry. الغلط بيتصلح بحركة عكسية (تفريغ)
// - الاعتماد مرة واحدة بس: قفل في Neon (approving) قبل ERPNext، و[van-load:<id>] في الـ remarks بيتدوّر عليه قبل أي إعادة
// - كل حاجة بتتسجل في van_load_log: مين، إمتى، القديم ← الجديد، واسم الـ Stock Entry
// Van loading: rep requests (Neon) + dashboard approval = a NEW submitted Stock Entry (Material Transfer). Never cancels /
// edits / deletes a Stock Entry (a mistake = a reverse transfer). Approval happens once: a Neon lock (approving) before
// ERPNext, and [van-load:<id>] in the remarks is looked up before any retry. Everything is logged in van_load_log
import { fixCasuarina } from "./casuarina";
import { neon, NeonQueryFunction } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { erpCreateVanTransfer, erpDocUrl, erpOutcomeUnknown, erpPost, ErpWriteBlocked } from "./erp";
import { isFactory, repById, type RepConfig } from "./rep-auth";
import { currentName } from "./user-names";
import { catalog, catalogSections, erpReasonAr, forgetRepOptions, RepError } from "./rep-sales";

const cfg = dashboardConfig.sales.vanLoading;
const app = dashboardConfig.sales.repApp;

export type VanLoadKind = "load" | "unload";
export type VanLoadStatus = "pending" | "approving" | "approved" | "rejected" | "cancelled" | "failed";
export type VanLoadOrigin = "rep" | "dashboard";
export interface VanLoadItem {
  code: string; // كود الصنف في ERPNext - the ERPNext item code
  qty: number;
}
export interface VanLoad {
  id: number;
  repId: string;
  repName: string;
  kind: VanLoadKind;
  origin: VanLoadOrigin;
  status: VanLoadStatus;
  items: VanLoadItem[]; // اللي اتطلب - as requested
  approvedItems: VanLoadItem[] | null; // اللي اتعتمد (لو اتعدل) - as approved (when edited)
  note: string;
  rejectReason: string | null;
  error: string | null; // آخر غلط من ERPNext - the last ERPNext error
  fromWarehouse: string;
  toWarehouse: string;
  stockEntry: string | null;
  stockEntryUrl: string | null;
  createdBy: string;
  decidedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
  updatedAt: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS van_load_requests (
     id bigserial PRIMARY KEY,
     client_key text UNIQUE,
     rep_id text NOT NULL,
     rep_name text NOT NULL DEFAULT '',
     kind text NOT NULL DEFAULT 'load',
     origin text NOT NULL DEFAULT 'rep',
     status text NOT NULL DEFAULT 'pending',
     items jsonb NOT NULL DEFAULT '[]'::jsonb,
     approved_items jsonb,
     note text NOT NULL DEFAULT '',
     reject_reason text,
     error text,
     from_wh text NOT NULL DEFAULT '',
     to_wh text NOT NULL DEFAULT '',
     stock_entry text,
     created_by text NOT NULL DEFAULT '',
     decided_by text,
     created_at timestamptz NOT NULL DEFAULT now(),
     decided_at timestamptz,
     approving_at timestamptz,
     updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS van_load_requests_status ON van_load_requests (status, created_at)`,
  `CREATE INDEX IF NOT EXISTS van_load_requests_rep ON van_load_requests (rep_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS van_load_log (
     id bigserial PRIMARY KEY,
     request_id bigint NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     actor text NOT NULL DEFAULT '',
     action text NOT NULL,
     old_items jsonb,
     new_items jsonb,
     stock_entry text,
     note text)`,
  `CREATE INDEX IF NOT EXISTS van_load_log_request ON van_load_log (request_id, at)`,
];

let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new RepError("قاعدة البيانات (Neon) مش متظبطة على السيرفر", 503);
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

const STATUSES: VanLoadStatus[] = ["pending", "approving", "approved", "rejected", "cancelled", "failed"];
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
function docUrl(name: string | null): string | null {
  if (!name) return null;
  try {
    return erpDocUrl("Stock Entry", name);
  } catch {
    return null;
  }
}
// 🌲 تحميلات متسجلة بالكتابة القديمة - loads stored in the old spelling
const itemsOf = (v: unknown): VanLoadItem[] | null => (Array.isArray(v) ? (v as VanLoadItem[]).map((i) => ({ ...i, code: fixCasuarina(i.code) })) : null);
const toLoad = (r: Record<string, unknown>): VanLoad => ({
  id: Number(r.id),
  repId: String(r.rep_id),
  repName: String(r.rep_name ?? ""),
  kind: r.kind === "unload" ? "unload" : "load",
  origin: r.origin === "dashboard" ? "dashboard" : "rep",
  status: (STATUSES.includes(r.status as VanLoadStatus) ? r.status : "pending") as VanLoadStatus,
  items: itemsOf(r.items) ?? [],
  approvedItems: itemsOf(r.approved_items),
  note: String(r.note ?? ""),
  rejectReason: r.reject_reason ? String(r.reject_reason) : null,
  error: r.error ? String(r.error) : null,
  fromWarehouse: String(r.from_wh ?? ""),
  toWarehouse: String(r.to_wh ?? ""),
  stockEntry: r.stock_entry ? String(r.stock_entry) : null,
  stockEntryUrl: docUrl(r.stock_entry ? String(r.stock_entry) : null),
  createdBy: currentName(String(r.created_by ?? "")),
  decidedBy: r.decided_by ? currentName(String(r.decided_by)) : null,
  createdAt: iso(r.created_at) ?? new Date().toISOString(),
  decidedAt: iso(r.decided_at),
  updatedAt: iso(r.updated_at) ?? new Date().toISOString(),
});

async function logAction(requestId: number, actor: string, action: string, extra: { old?: VanLoadItem[] | null; new?: VanLoadItem[] | null; stockEntry?: string | null; note?: string | null } = {}) {
  const sql = await db();
  await sql.query(`INSERT INTO van_load_log (request_id, actor, action, old_items, new_items, stock_entry, note) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`, [
    requestId,
    actor,
    action,
    extra.old ? JSON.stringify(extra.old) : null,
    extra.new ? JSON.stringify(extra.new) : null,
    extra.stockEntry ?? null,
    extra.note ?? null,
  ]);
}

// ===== الأصناف والتحقق - items and validation =====
// نفس أصناف تطبيق المناديب وأقسامه (الكراتين جوه) - the same items and sections as the rep app (cartons included)
export function loadCatalog() {
  return { items: catalog(), sections: catalogSections() };
}
const MAX_QTY = 100_000;
// الأصناف من الطلب: أكواد من الكتالوج بس، كميات صحيحة موجبة، والمكرر بيتجمع - codes from the catalog only, positive whole qty
export function cleanItems(raw: unknown): VanLoadItem[] {
  if (!Array.isArray(raw)) throw new RepError("الأصناف غلط");
  const allowed = new Set(catalog().map((i) => i.code));
  const sum = new Map<string, number>();
  for (const it of raw as { code?: unknown; qty?: unknown }[]) {
    const code = fixCasuarina(String(it?.code ?? "").replace(/^name:/, ""));
    const qty = Number(it?.qty);
    if (!code || !Number.isFinite(qty) || qty === 0) continue;
    if (!allowed.has(code)) throw new RepError(`الصنف "${code}" مش في قايمة التحميل`);
    if (qty < 0 || !Number.isInteger(qty) || qty > MAX_QTY) throw new RepError(`الكمية غلط: ${code}`);
    sum.set(code, (sum.get(code) ?? 0) + qty);
  }
  const items = Array.from(sum, ([code, qty]) => ({ code, qty }));
  if (!items.length) throw new RepError("اختار صنف واحد على الأقل");
  return items;
}
const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
export const vanRepOf = (repId: string): RepConfig => {
  const rep = repById(repId);
  if (!rep) throw new RepError("المندوب ده مش في الكونفج", 404);
  // 🏭 المصنع ملوش عربية: مفيش تحميل ولا تفريغ - the factory has no van: no load / unload
  if (isFactory(rep)) throw new RepError("المصنع ملوش عربية تتحمّل", 400);
  return rep;
};
function warehousesFor(rep: RepConfig, kind: VanLoadKind, source: string) {
  if (!cfg.sources.includes(source)) throw new RepError(`المخزن "${source}" مش مسموح للتحميل`);
  return kind === "load" ? { from: source, to: rep.warehouse } : { from: rep.warehouse, to: source };
}

// أرصدة المخزنين (Bin.actual_qty) للأصناف - both warehouses' balances for the items
export async function binQty(warehouses: string[], codes: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>(warehouses.map((w) => [w, new Map()]));
  if (!codes.length) return out;
  const { message } = await erpPost<{ message: { item_code: string; warehouse: string; actual_qty: number }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Bin",
    filters: [["warehouse", "in", warehouses], ["item_code", "in", codes]],
    fields: ["item_code", "warehouse", "actual_qty"],
    limit_page_length: 0,
  });
  for (const r of message ?? []) {
    const m = out.get(r.warehouse);
    if (m) m.set(r.item_code, (m.get(r.item_code) ?? 0) + (Number(r.actual_qty) || 0));
  }
  return out;
}

// ===== 🚚 حمولة العربية دلوقتي: رصيد مخزن العربية من Bin (قراية بس)، الأصناف اللي أكبر من صفر بس =====
// The current van load: the van warehouse's Bin balances (read-only), items above zero only
export type VanNow = { warehouse: string; items: { code: string; name: string; qty: number }[]; total: number; at: string };
export async function vanLoadNow(rep: RepConfig): Promise<VanNow> {
  const { message } = await erpPost<{ message: { item_code: string; actual_qty: number }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Bin",
    filters: [["warehouse", "=", rep.warehouse], ["actual_qty", ">", 0]],
    fields: ["item_code", "actual_qty"],
    limit_page_length: 0,
  });
  const sum = new Map<string, number>();
  for (const r of message ?? []) sum.set(r.item_code, (sum.get(r.item_code) ?? 0) + (Number(r.actual_qty) || 0));
  return vanNowOf(rep.warehouse, sum);
}
// نفس الحساب للصندوق فوق وللسجل - the same maths for the box on top and the history
export function vanNowOf(warehouse: string, sum: Map<string, number>): VanNow {
  const cat = catalog();
  const order = new Map(cat.map((c, i) => [c.code, i]));
  const names = new Map(cat.map((c) => [c.code, c.name]));
  const items = Array.from(sum, ([code, qty]) => ({ code, name: names.get(code) ?? code, qty: Math.round(qty * 1000) / 1000 }))
    .filter((i) => i.qty > 0)
    .sort((a, b) => (order.get(a.code) ?? 999) - (order.get(b.code) ?? 999) || a.name.localeCompare(b.name, "ar"));
  return { warehouse, items, total: Math.round(items.reduce((t, i) => t + i.qty, 0) * 1000) / 1000, at: new Date().toISOString() };
}

// ===== لوحة المندوب في الداشبورد: الأصناف + الأرصدة + الطلبات - the dashboard sheet: items + balances + requests =====
export async function loadSheet(repId: string, sourceRaw: unknown) {
  const rep = vanRepOf(repId);
  const source = typeof sourceRaw === "string" && cfg.sources.includes(sourceRaw) ? sourceRaw : cfg.defaultSource;
  const { items, sections } = loadCatalog();
  const codes = items.map((i) => i.code);
  const [stock, requests, vanNow] = await Promise.all([binQty([rep.warehouse, source], codes), listLoads({ repId: rep.id, days: cfg.historyDays }), vanLoadNow(rep)]);
  return {
    rep: { id: rep.id, name: rep.name, van: rep.van, warehouse: rep.warehouse },
    source,
    sources: cfg.sources,
    sections,
    products: items.map((i) => ({ ...i, van: stock.get(rep.warehouse)?.get(i.code) ?? 0, source: stock.get(source)?.get(i.code) ?? 0 })),
    requests,
    vanNow,
  };
}

// ===== القوايم - lists =====
export async function listLoads(opts: { repId?: string | null; days?: number }): Promise<VanLoad[]> {
  const sql = await db();
  const rows = (await sql.query(
    `SELECT * FROM van_load_requests
     WHERE ($1::text IS NULL OR rep_id = $1)
       AND (status IN ('pending', 'approving') OR created_at > now() - ($2::int * interval '1 day'))
     ORDER BY CASE WHEN status IN ('pending', 'approving') THEN 0 ELSE 1 END, created_at DESC
     LIMIT 200`,
    [opts.repId ?? null, opts.days ?? cfg.historyDays]
  )) as Record<string, unknown>[];
  return rows.map(toLoad);
}
// كروت السجل: اللي ليها Stock Entry في الحركات دي، واللي ملهاش حركة (مرفوض / ملغي / ما اتسجلش) في نفس الفترة. المستني فوق لوحده
// History cards: those whose Stock Entry is among these movements, plus the ones with no movement (rejected / cancelled /
// failed) in the same range. Pending rep requests are listed apart
export async function historyLoads(repId: string, entries: string[], from: string, to: string): Promise<VanLoad[]> {
  const sql = await db();
  const rows = (await sql.query(
    `SELECT * FROM van_load_requests
     WHERE rep_id = $1 AND NOT (origin = 'rep' AND status IN ('pending', 'approving'))
       AND (stock_entry = ANY($2::text[])
         OR (COALESCE(decided_at, created_at) AT TIME ZONE 'Africa/Cairo')::date BETWEEN $3::date AND $4::date)
     ORDER BY COALESCE(decided_at, created_at) DESC
     LIMIT 500`,
    [repId, entries, from, to]
  )) as Record<string, unknown>[];
  return rows.map(toLoad);
}
// الطلبات المستنية من المناديب (للشارات والصوت) - the reps' pending requests (badges and the chime)
export async function pendingSummary() {
  const sql = await db();
  const rows = (await sql.query(
    `SELECT id, rep_id, created_at FROM van_load_requests WHERE origin = 'rep' AND status IN ('pending', 'approving') ORDER BY created_at ASC`
  )) as Record<string, unknown>[];
  const byRep: Record<string, number> = {};
  for (const r of rows) byRep[String(r.rep_id)] = (byRep[String(r.rep_id)] ?? 0) + 1;
  return {
    total: rows.length,
    byRep,
    ids: rows.map((r) => Number(r.id)),
    oldestRep: rows[0] ? String(rows[0].rep_id) : null,
  };
}
async function getLoad(id: number): Promise<VanLoad | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM van_load_requests WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toLoad(rows[0]) : null;
}
export async function loadHistory(id: number) {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM van_load_log WHERE request_id = $1 ORDER BY at ASC`, [id])) as Record<string, unknown>[];
  return rows.map((r) => ({ at: iso(r.at), actor: currentName(String(r.actor ?? "")), action: String(r.action), old: itemsOf(r.old_items), new: itemsOf(r.new_items), stockEntry: r.stock_entry ? String(r.stock_entry) : null, note: r.note ? String(r.note) : null }));
}

// ===== المندوب: طلب جديد / تعديل / إلغاء (وهو مستني بس) - the rep: new / edit / cancel (while pending only) =====
export async function repLoads(rep: RepConfig): Promise<VanLoad[]> {
  return listLoads({ repId: rep.id, days: cfg.historyDays });
}
export async function repCreateLoad(rep: RepConfig, body: { items?: unknown; note?: unknown; key?: unknown }): Promise<VanLoad> {
  const items = cleanItems(body.items);
  const note = cleanText(body.note, 300);
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.key) ? `rep:${rep.id}:${body.key}` : null;
  const { from, to } = warehousesFor(rep, "load", cfg.defaultSource);
  const sql = await db();
  const rows = (await sql.query(
    `INSERT INTO van_load_requests (client_key, rep_id, rep_name, kind, origin, items, note, from_wh, to_wh, created_by)
     VALUES ($1, $2, $3, 'load', 'rep', $4::jsonb, $5, $6, $7, $8) ON CONFLICT (client_key) DO NOTHING RETURNING *`,
    [key, rep.id, rep.name, JSON.stringify(items), note, from, to, `${rep.name} (المندوب)`]
  )) as Record<string, unknown>[];
  if (!rows[0]) {
    // نفس الطلب اتبعت قبل كده (ضغطتين / إعادة) - the same request was already sent (double tap / retry)
    const again = (await sql.query(`SELECT * FROM van_load_requests WHERE client_key = $1`, [key])) as Record<string, unknown>[];
    if (again[0]) return toLoad(again[0]);
    throw new RepError("الطلب ما اتسجلش — جرب تاني", 500);
  }
  const load = toLoad(rows[0]);
  await logAction(load.id, `${rep.name} (المندوب)`, "create", { new: items, note: note || null });
  return load;
}
export async function repEditLoad(rep: RepConfig, body: { id?: unknown; items?: unknown; note?: unknown }): Promise<VanLoad> {
  const id = Number(body.id);
  const items = cleanItems(body.items);
  const note = cleanText(body.note, 300);
  const old = await getLoad(id);
  if (!old || old.repId !== rep.id) throw new RepError("الطلب ده مش موجود", 404);
  const sql = await db();
  const rows = (await sql.query(
    `UPDATE van_load_requests SET items = $3::jsonb, note = $4, updated_at = now() WHERE id = $1 AND rep_id = $2 AND status = 'pending' RETURNING *`,
    [id, rep.id, JSON.stringify(items), note]
  )) as Record<string, unknown>[];
  if (!rows[0]) throw new RepError("الطلب ده اتراجع خلاص — مينفعش يتعدل", 409);
  await logAction(id, `${rep.name} (المندوب)`, "edit", { old: old.items, new: items, note: note || null });
  return toLoad(rows[0]);
}
export async function repCancelLoad(rep: RepConfig, idRaw: unknown): Promise<VanLoad> {
  const id = Number(idRaw);
  const sql = await db();
  const rows = (await sql.query(
    `UPDATE van_load_requests SET status = 'cancelled', updated_at = now(), decided_at = now(), decided_by = $3 WHERE id = $1 AND rep_id = $2 AND status = 'pending' RETURNING *`,
    [id, rep.id, `${rep.name} (المندوب)`]
  )) as Record<string, unknown>[];
  if (!rows[0]) throw new RepError("الطلب ده اتراجع خلاص — مينفعش يتلغي", 409);
  await logAction(id, `${rep.name} (المندوب)`, "cancel");
  return toLoad(rows[0]);
}

// ===== الداشبورد: رفض / اعتماد / تحميل مباشر - the dashboard: reject / approve / direct =====
export const DASHBOARD_ACTOR = "الإدارة (لوحة المتابعة)";

export async function rejectLoad(idRaw: unknown, reasonRaw: unknown, actor = DASHBOARD_ACTOR): Promise<VanLoad> {
  const id = Number(idRaw);
  const reason = cleanText(reasonRaw, 200);
  const sql = await db();
  const rows = (await sql.query(
    `UPDATE van_load_requests SET status = 'rejected', reject_reason = $2, decided_by = $3, decided_at = now(), updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`,
    [id, reason || null, actor]
  )) as Record<string, unknown>[];
  if (!rows[0]) throw new RepError("الطلب ده مش مستني مراجعة", 409);
  await logAction(id, actor, "reject", { note: reason || null });
  return toLoad(rows[0]);
}

// تحميل / تفريغ مباشر من الداشبورد: صف جديد (المفتاح بيمنع التكرار) وبعدين نفس طريق الاعتماد
// A direct load / unload from the dashboard: a new row (the key prevents duplicates), then the same approval path
export async function directLoad(body: { rep?: unknown; kind?: unknown; source?: unknown; items?: unknown; note?: unknown; key?: unknown }, actor = DASHBOARD_ACTOR): Promise<VanLoad> {
  const rep = vanRepOf(String(body.rep ?? ""));
  const kind: VanLoadKind = body.kind === "unload" ? "unload" : "load";
  const items = cleanItems(body.items);
  const note = cleanText(body.note, 300);
  const source = typeof body.source === "string" ? body.source : cfg.defaultSource;
  const { from, to } = warehousesFor(rep, kind, source);
  if (typeof body.key !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(body.key)) throw new RepError("طلب غلط (مفتاح)");
  const key = `dash:${body.key}`;
  const sql = await db();
  const rows = (await sql.query(
    `INSERT INTO van_load_requests (client_key, rep_id, rep_name, kind, origin, items, note, from_wh, to_wh, created_by)
     VALUES ($1, $2, $3, $4, 'dashboard', $5::jsonb, $6, $7, $8, $9) ON CONFLICT (client_key) DO NOTHING RETURNING *`,
    [key, rep.id, rep.name, kind, JSON.stringify(items), note, from, to, actor]
  )) as Record<string, unknown>[];
  let id: number;
  if (rows[0]) {
    id = Number(rows[0].id);
    await logAction(id, actor, kind === "load" ? "direct-load" : "direct-unload", { new: items, note: note || null });
  } else {
    const again = (await sql.query(`SELECT * FROM van_load_requests WHERE client_key = $1`, [key])) as Record<string, unknown>[];
    if (!again[0]) throw new RepError("ما اتسجلش — جرب تاني", 500);
    id = Number(again[0].id);
  }
  return approveLoad(id, undefined, undefined, actor);
}

// مدة القفل: لو اعتماد شغال (أو اتقطع) من أقل من كده = "بيتسجل دلوقتي"، بعدها الإعادة بتدوّر على الـ marker الأول
// The lock window: an approval running (or cut off) less than this ago = "being saved now"; after it a retry looks for the marker first
const LOCK_SECONDS = 60;

// ✅ اعتماد: Stock Entry جديد + submit مرة واحدة بس للطلب - approve: ONE new submitted Stock Entry per request
export async function approveLoad(idRaw: unknown, itemsRaw?: unknown, sourceRaw?: unknown, actor = DASHBOARD_ACTOR): Promise<VanLoad> {
  const id = Number(idRaw);
  if (!Number.isInteger(id)) throw new RepError("طلب غلط");
  const sql = await db();
  const current = await getLoad(id);
  if (!current) throw new RepError("الطلب ده مش موجود", 404);
  if (current.status === "approved") return current; // اتعمل قبل كده (ضغطتين / إعادة) - already done
  if (current.status === "rejected" || current.status === "cancelled") throw new RepError(current.status === "rejected" ? "الطلب ده اترفض" : "المندوب لغى الطلب ده", 409);
  const rep = vanRepOf(current.repId);

  // التعديل والمخزن قبل القفل (وهو مستني بس) - edits and the source before the lock (while pending only)
  const edited = itemsRaw === undefined || itemsRaw === null ? null : cleanItems(itemsRaw);
  let from = current.fromWarehouse;
  let to = current.toWarehouse;
  if (typeof sourceRaw === "string" && sourceRaw) ({ from, to } = warehousesFor(rep, current.kind, sourceRaw));

  // اعتماد من غير تعديل = زي ما اتطلب بالظبط (تعديل قديم ما اتسجلش مبيتحسبش) - approve without edits = exactly as requested
  // 🔒 القفل: pending / failed ← approving. ضغطة تانية وهو شغال = "بيتسجل دلوقتي" - the lock; a second tap meanwhile = busy
  let locked = (await sql.query(
    `UPDATE van_load_requests SET status = 'approving', approving_at = now(), updated_at = now(), approved_items = COALESCE($2::jsonb, items), from_wh = $3, to_wh = $4, error = NULL
     WHERE id = $1 AND status IN ('pending', 'failed') RETURNING *`,
    [id, edited ? JSON.stringify(edited) : null, from, to]
  )) as Record<string, unknown>[];
  if (!locked[0]) {
    // اعتماد قديم اتقطع (مفيش رد): بعد LOCK_SECONDS نكمّل بنفسنا (والـ marker بيمنع التكرار) - a cut-off approval: resume after LOCK_SECONDS
    locked = (await sql.query(
      `UPDATE van_load_requests SET approving_at = now(), updated_at = now() WHERE id = $1 AND status = 'approving' AND approving_at < now() - ($2::int * interval '1 second') RETURNING *`,
      [id, LOCK_SECONDS]
    )) as Record<string, unknown>[];
    if (!locked[0]) {
      const now = await getLoad(id);
      if (now?.status === "approved") return now;
      throw new RepError("الطلب ده بيتسجل في ERPNext دلوقتي — استنى ثواني وحدّث", 409);
    }
  }
  const load = toLoad(locked[0]);
  const items = load.approvedItems ?? load.items;
  if (edited && JSON.stringify(edited) !== JSON.stringify(current.items)) {
    await logAction(id, actor, "edit", { old: current.items, new: edited });
  }
  const marker = `[van-load:${id}]`;
  const backTo = async (status: "pending" | "failed", error: string) => {
    await sql.query(`UPDATE van_load_requests SET status = $2, error = $3, approving_at = NULL, approved_items = NULL, updated_at = now() WHERE id = $1 AND status = 'approving'`, [id, status, error]);
  };
  const failStatus = load.origin === "dashboard" ? "failed" : "pending";

  // اتعمل قبل كده والرد ضاع؟ - already made (the reply got lost)?
  let seName: string | null = null;
  try {
    const { message } = await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", {
      doctype: "Stock Entry",
      filters: [["remarks", "like", `%${marker}%`], ["docstatus", "=", 1]],
      fields: ["name"],
      limit_page_length: 1,
    });
    seName = message?.[0]?.name ?? null;
  } catch (error) {
    await backTo(failStatus, "ERPNext مش بيرد");
    throw new RepError(`ERPNext مش بيرد دلوقتي — جرب تاني (${error instanceof Error ? error.message.slice(0, 120) : ""})`, 503);
  }

  if (!seName) {
    // 📦 الرصيد قبل الحركة: مفيش سالب - stock first: never negative
    const stock = await binQty([from], items.map((i) => i.code)).catch(() => null);
    if (!stock) {
      await backTo(failStatus, "ERPNext مش بيرد");
      throw new RepError("مش قادر يقرا الرصيد من ERPNext دلوقتي — جرب تاني", 503);
    }
    const names = new Map(catalog().map((c) => [c.code, c.name]));
    const short = items.filter((i) => i.qty > (stock.get(from)?.get(i.code) ?? 0) + 1e-9);
    if (short.length) {
      const msg = `الرصيد مش كفاية في ${from}: ${short.map((i) => `${names.get(i.code) ?? i.code} (مطلوب ${i.qty}، موجود ${Math.max(0, Math.floor(stock.get(from)?.get(i.code) ?? 0))})`).join("، ")}`;
      await backTo(failStatus, msg);
      throw new RepError(msg, 409);
    }
    const what = load.kind === "load" ? "تحميل" : "تفريغ";
    const doc = {
      doctype: "Stock Entry",
      stock_entry_type: cfg.stockEntryType,
      purpose: "Material Transfer",
      company: app.company,
      from_warehouse: from,
      to_warehouse: to,
      docstatus: 1,
      remarks: `${what} عربية ${rep.name} (${rep.van}) من لوحة المتابعة (${actor})${load.origin === "rep" ? ` — طلب المندوب #${id}` : ""}${load.note ? ` — ${load.note}` : ""} ${marker}`,
      items: items.map((i) => ({ item_code: i.code, qty: i.qty, s_warehouse: from, t_warehouse: to, cost_center: app.costCenter, branch: app.branch })),
    };
    try {
      seName = (await erpCreateVanTransfer({ vans: dashboardConfig.sales.reps.map((r) => r.warehouse), sources: cfg.sources, stockEntryType: cfg.stockEntryType, company: app.company }, doc)).name;
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      if (erpOutcomeUnknown(error)) {
        // ممكن يكون اتعمل: القفل بيفضل، والإعادة بعد دقيقة بتدوّر على الـ marker - it may exist: keep the lock; a retry checks the marker
        console.error(`[van-load] #${id} outcome unknown:`, raw);
        throw new RepError("ERPNext ما ردش — ممكن يكون اتسجل. استنى دقيقة واضغط اعتماد تاني (مش هيتكرر)", 504);
      }
      const reason = error instanceof ErpWriteBlocked ? raw : erpReasonAr(raw);
      console.error(`[van-load] #${id} refused:`, raw);
      await backTo(failStatus, reason);
      await logAction(id, actor, "error", { note: reason.slice(0, 300) });
      throw new RepError(reason, 502);
    }
  }

  const done = (await sql.query(
    `UPDATE van_load_requests SET status = 'approved', stock_entry = $2, decided_by = $3, decided_at = now(), approving_at = NULL, error = NULL, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, seName, actor]
  )) as Record<string, unknown>[];
  await logAction(id, actor, "approve", { new: items, stockEntry: seName });
  forgetRepOptions(rep);
  return toLoad(done[0]);
}
