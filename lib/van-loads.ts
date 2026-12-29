// 🚚 تحميل العربيات: طلبات المناديب (Neon) + اعتماد الداشبورد = Stock Entry جديد (Material Transfer) بيتعمله submit
// - المندوب بيبعت طلب ← "مستني المراجعة" (Neon بس، ERPNext مبيتلمسش ورصيد العربية مبيتغيرش)، ويقدر يعدّله / يلغيه وهو مستني
// - الداشبورد: ✅ اعتماد (زي ما هو أو بعد ✏️ تعديل) = Stock Entry جديد + submit، ❌ رفض بسبب، أو تحميل / تفريغ مباشر
// - 🌙 طلب المندوب من 4 العصر لـ 12 بالليل: بيتسجل على طول من غير موافقة، والأدمن بيوصله إشعار بس
// - الأدمن بس يلغي / يعدّل Stock Entry من السجل (إلغاء + amend)، من changeLoadEntry
// - الاعتماد مرة واحدة بس: قفل في Neon (approving) قبل ERPNext، و[van-load:<id>] في الـ remarks بيتدوّر عليه قبل أي إعادة
// - كل حاجة بتتسجل في van_load_log: مين، إمتى، القديم ← الجديد، واسم الـ Stock Entry
// Van loading: rep requests (Neon) + dashboard approval = a NEW submitted Stock Entry (Material Transfer). From 4 PM until
// midnight a rep's request is posted at once (the admins only get a notice). Only an admin may cancel / amend an entry, from the
// history (changeLoadEntry). Approval happens once: a Neon lock (approving) before
// ERPNext, and [van-load:<id>] in the remarks is looked up before any retry. Everything is logged in van_load_log
import { fixCasuarina } from "./casuarina";
import { carriedOf, eveningNet, isEvening, type EveningRow } from "./evening-load";
import { neon, NeonQueryFunction } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { erpCreateVanTransfer, erpDocUrl, erpOutcomeUnknown, erpPost, erpToday, ErpWriteBlocked } from "./erp";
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
  auto: boolean; // 🌙 اتبعت بعد 4 العصر: بيتسجل من غير موافقة - sent in the evening: posted without approval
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
  `ALTER TABLE van_load_requests ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false`,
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
  auto: r.auto === true,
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
export type VanNow = {
  warehouse: string;
  items: { code: string; name: string; qty: number }[];
  total: number;
  at: string;
  evening?: { items: { code: string; name: string; qty: number }[]; total: number }; // 🌙 تحميل الليل (لشغل بكرة) - tonight's load, for tomorrow
};
export async function vanLoadNow(rep: RepConfig): Promise<VanNow> {
  const [{ message }, moves] = await Promise.all([
    erpPost<{ message: { item_code: string; actual_qty: number }[] }>("/api/method/frappe.client.get_list", {
      doctype: "Bin",
      filters: [["warehouse", "=", rep.warehouse], ["actual_qty", ">", 0]],
      fields: ["item_code", "actual_qty"],
      limit_page_length: 0,
    }),
    isEvening(new Date())
      ? erpPost<{ message: EveningRow[] }>("/api/method/frappe.client.get_list", {
          doctype: "Stock Ledger Entry",
          filters: [["warehouse", "=", rep.warehouse], ["is_cancelled", "=", 0], ["posting_date", "=", erpToday()], ["voucher_type", "=", "Stock Entry"]],
          fields: ["item_code", "voucher_type", "posting_date", "posting_time", "actual_qty"],
          limit_page_length: 0,
        }).then((r) => r.message ?? [], () => [])
      : ([] as EveningRow[]),
  ]);
  const sum = new Map<string, number>();
  for (const r of message ?? []) sum.set(r.item_code, (sum.get(r.item_code) ?? 0) + (Number(r.actual_qty) || 0));
  return vanNowOf(rep.warehouse, sum, moves);
}
// نفس الحساب للصندوق فوق وللسجل - the same maths for the box on top and the history
export function vanNowOf(warehouse: string, sum: Map<string, number>, moves: EveningRow[] = []): VanNow {
  const cat = catalog();
  const order = new Map(cat.map((c, i) => [c.code, i]));
  const names = new Map(cat.map((c) => [c.code, c.name]));
  const listOf = (m: Map<string, number>) =>
    Array.from(m, ([code, qty]) => ({ code, name: names.get(code) ?? code, qty: Math.round(qty * 1000) / 1000 }))
      .filter((i) => i.qty > 0)
      .sort((a, b) => (order.get(a.code) ?? 999) - (order.get(b.code) ?? 999) || a.name.localeCompare(b.name, "ar"));
  const totalOf = (list: { qty: number }[]) => Math.round(list.reduce((t, i) => t + i.qty, 0) * 1000) / 1000;
  const items = listOf(sum);
  // 🌙 تحميل الليل النهارده (اللي لسه في العربية منه) - tonight's load (what is still in the van of it)
  const night = listOf(new Map(Array.from(eveningNet(moves, erpToday()), ([code, q]) => [code, carriedOf(q, sum.get(code) ?? 0)])));
  return { warehouse, items, total: totalOf(items), at: new Date().toISOString(), ...(night.length ? { evening: { items: night, total: totalOf(night) } } : {}) };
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
  const all = (await sql.query(
    `SELECT id, rep_id, created_at, auto FROM van_load_requests WHERE origin = 'rep' AND status IN ('pending', 'approving') ORDER BY created_at ASC`
  )) as Record<string, unknown>[];
  // 🌙 اللي بيتسجل لوحده دلوقتي مش مستني حد؛ لو وقف في النص أكتر من 3 دقايق بيبان - one posting itself right now waits for nobody; stuck
  // for over 3 minutes, it shows
  const rows = all.filter((r) => !(r.auto === true && Date.now() - new Date(String(r.created_at)).getTime() < 180_000));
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
// 🌙 من 4 العصر لـ 12 بالليل: بيتسجل على طول - from 4 PM until midnight: posted at once
export const AUTO_ACTOR = "تلقائي (بعد 4 العصر)";
export const loadsAutoNow = (now = new Date()) => isEvening(now);
export async function repCreateLoad(rep: RepConfig, body: { items?: unknown; note?: unknown; key?: unknown }, now = new Date()): Promise<VanLoad> {
  const auto = loadsAutoNow(now);
  const items = cleanItems(body.items);
  const note = cleanText(body.note, 300);
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.key) ? `rep:${rep.id}:${body.key}` : null;
  const { from, to } = warehousesFor(rep, "load", cfg.defaultSource);
  // الرصيد مش مكفي: بيقف قبل ما أي طلب يتسجل (إلا لو نفس الضغطة اتسجلت خلاص) - not enough stock: refused before any request is
  // written (unless this very press was already posted)
  if (auto && !(key && (await loadByKey(key)))) {
    const stock = await binQty([from], items.map((i) => i.code)).catch(() => null);
    if (!stock) throw new RepError("مش قادر يقرا رصيد المخزن دلوقتي — جرب تاني", 503);
    const short = shortageText(items, stock, from);
    if (short) throw new RepError(short, 409);
  }
  const sql = await db();
  const rows = (await sql.query(
    `INSERT INTO van_load_requests (client_key, rep_id, rep_name, kind, origin, items, note, from_wh, to_wh, created_by, auto)
     VALUES ($1, $2, $3, 'load', 'rep', $4::jsonb, $5, $6, $7, $8, $9) ON CONFLICT (client_key) DO NOTHING RETURNING *`,
    [key, rep.id, rep.name, JSON.stringify(items), note, from, to, `${rep.name} (المندوب)`, auto]
  )) as Record<string, unknown>[];
  if (!rows[0]) {
    // نفس الطلب اتبعت قبل كده (ضغطتين / إعادة) - the same request was already sent (double tap / retry)
    const again = key ? await loadByKey(key) : null;
    if (again) return again.auto && again.status !== "approved" ? postAuto(again) : again;
    throw new RepError("الطلب ما اتسجلش — جرب تاني", 500);
  }
  const load = toLoad(rows[0]);
  await logAction(load.id, `${rep.name} (المندوب)`, "create", { new: items, note: note || null });
  return auto ? postAuto(load) : load;
}
async function loadByKey(key: string): Promise<VanLoad | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM van_load_requests WHERE client_key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toLoad(rows[0]) : null;
}
async function postAuto(load: VanLoad): Promise<VanLoad> {
  const done = await approveLoad(load.id, undefined, undefined, AUTO_ACTOR);
  // إشعار للأدمن بس (مش موافقة): لو وقع التحميل متسجل برضه - a notice only; the load stands even if it fails
  await noticeAdmins(done).catch((e) => console.error(`[van-load] #${done.id} notice failed:`, e instanceof Error ? e.message : e));
  return done;
}
async function noticeAdmins(l: VanLoad): Promise<void> {
  const { sendNotice } = await import("./control-messages");
  const names = new Map(catalog().map((c) => [c.code, c.name]));
  const list = l.approvedItems ?? l.items;
  const at = new Date(l.decidedAt ?? l.createdAt).toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
  const body = `🚚 ${l.repName} حمّل العربية: ${list.map((i) => `${(names.get(i.code) ?? i.code).replace(/^باكت /, "")} ${i.qty}`).join(" · ")} = ${list.reduce((t, i) => t + i.qty, 0)} باكت - ${at}${l.note ? `\n📝 ${l.note}` : ""}`;
  await sendNotice(`rep:${l.repId}`, body, { type: "load", id: l.repId, label: l.stockEntry ?? "", url: l.stockEntryUrl ?? undefined }, l.stockEntry ?? `load-${l.id}`);
}
function shortageText(items: VanLoadItem[], stock: Map<string, Map<string, number>>, from: string): string | null {
  const names = new Map(catalog().map((c) => [c.code, c.name]));
  const have = (code: string) => stock.get(from)?.get(code) ?? 0;
  const short = items.filter((i) => i.qty > have(i.code) + 1e-9);
  return short.length ? `الرصيد مش كفاية في ${from}: ${short.map((i) => `${names.get(i.code) ?? i.code} (مطلوب ${i.qty}، موجود ${Math.max(0, Math.floor(have(i.code)))})`).join("، ")}` : null;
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

const findByMarker = async (marker: string): Promise<string | null> => {
  for (const wait of [1_500, 4_000]) {
    await new Promise((done) => setTimeout(done, wait));
    const found = await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", { doctype: "Stock Entry", filters: [["remarks", "like", `%${marker}%`], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 }).catch(() => null);
    if (found?.message?.[0]) return found.message[0].name;
  }
  return null;
};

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
  // 🌙 التلقائي لو اترفض من ERPNext بيبان "ما اتسجلش" والمندوب يبعت تاني - an evening load ERPNext refused shows as failed; the rep sends again
  const failStatus = load.origin === "dashboard" || actor === AUTO_ACTOR ? "failed" : "pending";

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
    const msg = shortageText(items, stock, from);
    if (msg) {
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
      remarks: `${what} عربية ${rep.name} (${rep.van}) ${actor === AUTO_ACTOR ? `من تطبيق المناديب — ${actor}` : `من لوحة المتابعة (${actor})`}${load.origin === "rep" ? ` — طلب المندوب #${id}` : ""}${load.note ? ` — ${load.note}` : ""} ${marker}`,
      items: items.map((i) => ({ item_code: i.code, qty: i.qty, s_warehouse: from, t_warehouse: to, cost_center: app.costCenter, branch: app.branch })),
    };
    try {
      seName = (await erpCreateVanTransfer({ vans: dashboardConfig.sales.reps.map((r) => r.warehouse), sources: cfg.sources, stockEntryType: cfg.stockEntryType, company: app.company }, doc)).name;
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      // 🌙 مفيش حد هيضغط تاني: بندوّر عليه بنفسنا الأول - nobody will press again: look for it ourselves first
      if (erpOutcomeUnknown(error) && actor === AUTO_ACTOR) seName = await findByMarker(marker);
      if (seName) {
        console.error(`[van-load] #${id} the answer was lost, found:`, seName);
      } else if (erpOutcomeUnknown(error)) {
        // ممكن يكون اتعمل: القفل بيفضل، والإعادة بعد دقيقة بتدوّر على الـ marker - it may exist: keep the lock; a retry checks the marker
        console.error(`[van-load] #${id} outcome unknown:`, raw);
        throw new RepError(`ERPNext ما ردش — ممكن يكون اتسجل. استنى دقيقة واضغط ${actor === AUTO_ACTOR ? "تسجيل" : "اعتماد"} تاني (مش هيتكرر)`, 504);
      } else {
        const reason = error instanceof ErpWriteBlocked ? raw : erpReasonAr(raw);
        console.error(`[van-load] #${id} refused:`, raw);
        await backTo(failStatus, reason);
        await logAction(id, actor, "error", { note: reason.slice(0, 300) });
        throw new RepError(reason, 502);
      }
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

// ===== ✏️🗑️ الأدمن: إلغاء / تعديل تحميل متسجل من السجل (إلغاء + amend، وبيتسجل) - the admin cancels / edits a posted load =====
export type LoadChange = { action: "cancel" | "edit"; id: unknown; qtys?: unknown; reason?: unknown; key?: unknown; preview?: boolean };
export async function changeLoadEntry(input: LoadChange, actor: string) {
  const id = Number(input.id);
  const load = Number.isInteger(id) ? await getLoad(id) : null;
  if (!load) throw new RepError("التحميل ده مش موجود", 404);
  if (load.status !== "approved" || !load.stockEntry) throw new RepError(load.status === "cancelled" ? "التحميل ده ملغي خلاص" : "التحميل ده لسه ما اتسجلش في ERPNext", 409);
  const { applyChange, planChange, stockDoc, StockError } = await import("./stock-admin");
  try {
    const doc = await stockDoc("Stock Entry", load.stockEntry, true);
    const base = { doctype: "Stock Entry", name: doc.name, key: String(input.key ?? ""), reason: String(input.reason ?? "") };
    let change: Parameters<typeof planChange>[0] = { ...base, action: "cancel" };
    if (input.action === "edit") {
      const want = (input.qtys && typeof input.qtys === "object" ? input.qtys : {}) as Record<string, unknown>;
      const qtys = Object.fromEntries(doc.lines.map((l) => [String(l.idx), Object.prototype.hasOwnProperty.call(want, l.code) ? Number(want[l.code]) : l.qty]));
      if (Object.values(qtys).some((q) => !Number.isInteger(q) || q < 0 || q > MAX_QTY)) throw new RepError("الكمية غلط");
      change = { ...base, action: "edit", date: doc.date, qtys };
    }
    if (input.preview) return { preview: (await planChange(change, true)).preview };
    const { plan, result } = await applyChange(change, true);
    const before = doc.lines.map((l) => ({ code: l.code, qty: l.qty }));
    const after = change.action === "edit" ? doc.lines.map((l) => ({ code: l.code, qty: (change as { qtys: Record<string, number> }).qtys[String(l.idx)] })).filter((l) => l.qty > 0) : null;
    const sql = await db();
    const rows = (await sql.query(
      after
        ? `UPDATE van_load_requests SET approved_items = $2::jsonb, stock_entry = $3, updated_at = now() WHERE id = $1 RETURNING *`
        : `UPDATE van_load_requests SET status = 'cancelled', reject_reason = $2, decided_by = $3, decided_at = now(), updated_at = now() WHERE id = $1 RETURNING *`,
      after ? [id, JSON.stringify(after), result.name] : [id, cleanText(input.reason, 200) || null, actor]
    )) as Record<string, unknown>[];
    await logAction(id, actor, after ? "amend" : "cancel-entry", { old: before, new: after, stockEntry: result.name, note: cleanText(input.reason, 300) || null });
    forgetRepOptions(vanRepOf(load.repId));
    return { load: toLoad(rows[0]), preview: plan.preview, result };
  } catch (e) {
    if (e instanceof StockError) throw new RepError(e.message, e.status);
    throw e;
  }
}
