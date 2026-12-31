// 📦 تاب «المخزن والإنتاج» (الأدمن بس، والمديرين مشاهدة): كل عملية = مستند ERPNext جديد معتمد. الخطة (قبل ← بعد) بتتحسب من
// الرصيد الحي، والحفظ بيحسبها من الأول تاني قبل ما يكتب. التعبئة = نفس طريقة المصنع: Manufacture بمنتج واحد، والخامات من آخر
// تعبئة حقيقية لنفس المنتج. التعديل = إلغاء + amend (بيرجع لوحده لو وقف في النص)
// The "stock and production" tab (the admin only; managers view): every action = a NEW submitted ERPNext document. The plan
// (before → after) comes from the live balance and is recomputed before writing. Packing follows the factory's own way: a
// Manufacture entry with one product, its materials from the last real entry of that product. An edit = cancel + amend (put
// back on its own if it stops half-way)
import { fixCasuarina } from "./casuarina";
import { dashboardConfig } from "@/config/dashboard.config";
import { addDays, isDay } from "./cairo-day";
import { cancelPreview } from "./audit-admin";
import { copyOf, healMoves } from "./date-move";
import { amendSafely, arabicErpError, beginChange, cancelSafely, endChange, latestDoc, stockTimeOn, type StockNeed } from "./erp-amend-safe";
import { erpAddSellingPrice, erpCreateItem, erpCreateWarehouse, erpDocUrl, erpGet, erpGetRaw, erpMaterialsCost, erpOutcomeUnknown, erpPost, erpStockDoc, erpToday, ErpWriteBlocked } from "./erp";
import { normItem } from "./item-identity";
import { currentName } from "./user-names";
import type { MoveKind, MoveSource, StockChange, StockDoc, StockInput, StockMove, StockMoves, StockPayload, StockPreview, StockPreviewLine, StockRecipe, StockResult, StockWarehouse, WarehouseGroup } from "./stock-admin-types";

export class StockError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
type Row = Record<string, unknown>;
type StockDoctype = "Stock Entry" | "Stock Reconciliation";
const app = dashboardConfig.sales.repApp;
const vans = new Set([...dashboardConfig.erp.stock.excludedWarehouses, ...dashboardConfig.sales.reps.map((r) => r.warehouse)]);
const BACK_DAYS = 60;
const MOVE_DAYS = 7; // الافتراضي في السجل - the log's default range
const MAX_MOVE_DAYS = 62;
const retail = new Set<string>(dashboardConfig.erp.stock.retailWarehouses);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const s = (v: unknown) => String(v ?? "");
const fmt = (n: number) => r3(n).toLocaleString("en-US", { maximumFractionDigits: 3 });
const short = (w: string) => w.replace(/ - AC$/, "");
const list = async <T = Row>(doctype: string, filters: unknown[], fields: string[], extra: Row = {}): Promise<T[]> =>
  (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, ...extra })).message ?? [];

// ===== 📋 القراية - reading =====
async function warehouses(): Promise<(StockWarehouse & { factory: boolean })[]> {
  const rows = await list("Warehouse", [["is_group", "=", 0], ["disabled", "=", 0], ["company", "=", app.company]], ["name", "warehouse_type", "parent_warehouse"], { order_by: "name asc" });
  return rows.map((w) => {
    const name = s(w.name);
    const kind = vans.has(name) ? "van" : w.warehouse_type === "Finished Product" ? "finished" : w.warehouse_type === "Raw Materials" ? "raw" : "other";
    const group: WarehouseGroup = vans.has(name) ? "van" : retail.has(name) ? "retail" : kind === "finished" ? "main" : kind === "raw" ? "raw" : "wip";
    const url = erpDocUrl("Warehouse", name).replace(/\/app\/.*$/, `/app/query-report/Stock%20Balance?warehouse=${encodeURIComponent(name)}`);
    return { name, title: short(name), kind, group, url, factory: /انتاج/.test(`${name} ${s(w.parent_warehouse)}`) };
  });
}
type Item = { name: string; item_name: string; item_group: string; stock_uom: string };
const items = () => list<Item>("Item", [["is_stock_item", "=", 1], ["disabled", "=", 0], ["has_variants", "=", 0]], ["name", "item_name", "item_group", "stock_uom"], { order_by: "item_group asc, name asc" });
type Bin = { item_code: string; warehouse: string; actual_qty: number; valuation_rate: number; stock_value: number };
const bins = (codes?: string[]) => list<Bin>("Bin", codes ? [["item_code", "in", codes]] : [["actual_qty", "!=", 0]], ["item_code", "warehouse", "actual_qty", "valuation_rate", "stock_value"]);

// 🔑 يوزر الداشبورد مسموحله؟ (بيتسأل كل دقيقة: أول ما الصلاحية تتدّي الزرار بيشتغل) - is the dashboard user allowed? (asked every
// minute, so the button works as soon as the right is given)
let rights: { at: number; value: { reco: boolean; item: boolean; user: string } } | null = null;
async function erpRights(anyItem: string | undefined) {
  if (rights && Date.now() - rights.at < 60_000) return rights.value;
  const denied = (e: unknown) => {
    if (/HTTP 403|Permission/i.test(e instanceof Error ? e.message : "")) return false;
    throw e;
  };
  const [reco, item, user] = await Promise.all([
    list("Stock Reconciliation", [], ["name"], { limit_page_length: 1 }).then(() => true).catch(denied),
    anyItem ? erpGet<{ message?: { has_permission?: boolean } }>("/api/method/frappe.client.has_permission", { doctype: "Item", docname: anyItem, perm_type: "create" }).then((r) => !!r.message?.has_permission).catch(denied) : false,
    erpGet<{ message: string }>("/api/method/frappe.auth.get_logged_user").then((r) => r.message),
  ]);
  rights = { at: Date.now(), value: { reco, item, user } };
  return rights.value;
}
export async function stockPayload(): Promise<StockPayload> {
  const [whs, its, bs] = await Promise.all([warehouses(), items(), bins()]);
  const can = await erpRights(its[0]?.name);
  const known = new Set(whs.map((w) => w.name));
  return {
    today: erpToday(),
    warehouses: whs.map(({ name, title, kind, group, url }) => ({ name, title, kind, group, url })),
    items: its.map((i) => ({ code: i.name, name: i.item_name || i.name, group: i.item_group, uom: i.stock_uom, url: erpDocUrl("Item", i.name) })),
    bins: bs.filter((b) => known.has(b.warehouse)).map((b) => ({ code: b.item_code, warehouse: b.warehouse, qty: r3(num(b.actual_qty)), value: Math.round(num(b.stock_value) * 100) / 100 })),
    groups: Array.from(new Set(its.map((i) => i.item_group))),
    units: Array.from(new Set(its.map((i) => i.stock_uom))),
    priceList: dashboardConfig.sales.priceList,
    can: { reco: can.reco, item: can.item },
    erpUser: can.user,
  };
}

// 🏭 وصفة التعبئة: آخر Manufacture معتمد طلّع المنتج ده لوحده - the packing recipe: the last submitted Manufacture making this product alone
export async function recipeOf(code: string): Promise<StockRecipe | null> {
  const D = "`tabStock Entry Detail`.";
  const last = await list("Stock Entry", [["purpose", "=", "Manufacture"], ["docstatus", "=", 1], ["Stock Entry Detail", "item_code", "=", code], ["Stock Entry Detail", "is_finished_item", "=", 1]], ["name", "posting_date"], { limit_page_length: 1, order_by: "`tabStock Entry`.posting_date desc, `tabStock Entry`.creation desc" });
  if (!last[0]) return null;
  const rows = await list("Stock Entry", [["name", "=", last[0].name]], [`${D}item_code as code`, `${D}qty as qty`, `${D}s_warehouse as src`, `${D}t_warehouse as dst`, `${D}cost_center as cc`], { order_by: "`tabStock Entry Detail`.idx asc" });
  const made = rows.find((r) => r.dst && r.code === code);
  const used = rows.filter((r) => r.src);
  if (!made || !used.length || !(num(made.qty) > 0)) return null;
  const whs = await warehouses();
  // خامات الإنتاج بتتسجل أحيانا من «تحت التشغيل»: الخامة نفسها بتتصرف من مخزن خامات نفس المصنع - entries sometimes consume from the
  // work-in-progress warehouse: the material itself comes from that factory's raw warehouse
  const src = whs.find((w) => w.name === used[0].src);
  const raw = src?.kind === "raw" ? src : whs.find((w) => w.kind === "raw" && w.factory === (src?.factory ?? false)) ?? src;
  return { from: s(last[0].name), date: s(last[0].posting_date).slice(0, 10), warehouse: raw?.name ?? s(used[0].src), to: s(made.dst), costCenter: made.cc ? s(made.cc) : null, perUnit: used.map((r) => ({ code: s(r.code), qty: num(r.qty) / num(made.qty) })) };
}

// ===== 🧾 الحركات - the movements =====
const sourceOf = (doctype: string, owner: string, remarks: string): MoveSource =>
  /\[stock:/.test(remarks) || (doctype === "Stock Reconciliation" && /^dashboard@/i.test(owner)) ? "page" : /\[van-load:/.test(remarks) ? "van" : /^(dashboard|sales)@/i.test(owner) ? "app" : "manual";
const cleanNote = (r: string) => r.replace(/\s*\[(stock|van-load):[^\]]*\]/g, "").trim();
const VAN_LOCK = "ده من طلبات تحميل العربيات — بيتصلح بتحميل / تفريغ عكسي من هناك";
const INVOICE_LOCK = "الفاتورة بتتعدل وتتلغي من صفحتها (المناديب / العملاء)، مش من المخزن";
const PURCHASE_LOCK = "فاتورة شراء — بتتعدل من ERPNext";
// 👤 مين عملها: [اسم] اللي الداشبورد بيكتبه في الأول، أو المندوب صاحب الفاتورة، وإلا اسم يوزر ERPNext (من غير الإيميل)
// Who made it: the [name] the dashboard writes first, or the invoice's rep, else the ERPNext user's name (never the e-mail)
const byName = (remarks: string) => /^\s*\[([A-Za-z0-9_.-]{1,32})\]/.exec(remarks)?.[1] ?? null;
const repIn = (remarks: string) => /من تطبيق المناديب — (.+?) \(/.exec(remarks)?.[1] ?? null;
const people = new Map<string, string>();
async function loadPeople(owners: string[]) {
  const missing = Array.from(new Set(owners)).filter((o) => o && !people.has(o));
  if (missing.length) for (const r of await list("User", [["name", "in", missing]], ["name", "full_name"]).catch(() => [])) if (s(r.full_name).trim()) people.set(s(r.name), s(r.full_name).trim());
}
const DASH = /^(dashboard|sales)@/i;
const whoOf = (owner: string, remarks: string) => (byName(remarks) ? currentName(byName(remarks)!) : DASH.test(owner) ? repIn(remarks) ?? "الداشبورد" : people.get(owner) ?? owner.split("@")[0]);

function kindOf(doctype: StockMove["doctype"], purpose: string, isReturn: boolean, lines: StockMove["lines"], group: (w: string | null) => WarehouseGroup | null): MoveKind {
  if (doctype === "Stock Reconciliation") return "count";
  if (doctype === "Purchase Invoice") return "buy";
  if (doctype === "Sales Invoice") return isReturn ? "return" : "sale";
  if (purpose === "Material Receipt") return "receipt";
  if (purpose === "Material Issue") return "issue";
  if (purpose === "Manufacture" || purpose === "Repack") return "fill";
  if (purpose === "Material Transfer for Manufacture") return "prep";
  const [from, to] = [group(lines[0]?.from ?? null), group(lines[0]?.to ?? null)];
  return to === "van" ? "load" : from === "van" ? "unload" : to === "retail" && from === "main" ? "fill" : "transfer";
}
// 🧾 كل حركة مخزون في أي مخزن في الفترة: قيود المخزن والجرد (زي ما كانت)، وفواتير البيع والمرتجع والشراء اللي بتحرك مخزون (مشاهدة بس)
// Every stock movement in any warehouse within the range: stock entries and counts (as before), plus the sales, return and purchase invoices
// that move stock (view only)
export async function stockMoves(fromRaw?: string | null, toRaw?: string | null): Promise<StockMoves> {
  const today = erpToday();
  if ((fromRaw && !isDay(fromRaw)) || (toRaw && !isDay(toRaw))) throw new StockError("التاريخ غلط");
  const to = toRaw && toRaw < today ? toRaw : today;
  let from = fromRaw || addDays(to, 1 - MOVE_DAYS);
  if (from > to) from = to;
  if (from < addDays(to, 1 - MAX_MOVE_DAYS)) from = addDays(to, 1 - MAX_MOVE_DAYS);
  const range = [["posting_date", ">=", from], ["posting_date", "<=", to], ["docstatus", ">", 0]];
  const head = ["name", "owner", "creation", "docstatus", "amended_from", "posting_date", "posting_time"];
  const D = "`tabStock Entry Detail`.";
  const D2 = "`tabStock Reconciliation Item`.";
  const S = "`tabSales Invoice Item`.";
  const P = "`tabPurchase Invoice Item`.";
  const [whs, rows, counts, sales, buys] = await Promise.all([
    warehouses(),
    list("Stock Entry", range, [...head, "stock_entry_type", "purpose", "remarks", "work_order", "total_additional_costs", `${D}item_code as code`, `${D}item_name as title`, `${D}qty as qty`, `${D}uom as uom`, `${D}s_warehouse as src`, `${D}t_warehouse as dst`], { order_by: "`tabStock Entry`.creation desc, `tabStock Entry Detail`.idx asc" }),
    // يوزر الداشبورد ممكن مالوش صلاحية على الجرد - the dashboard user may have no right on counts
    list("Stock Reconciliation", range, [...head, `${D2}item_code as code`, `${D2}item_name as title`, `${D2}qty as qty`, `${D2}warehouse as dst`], { order_by: "`tabStock Reconciliation`.creation desc, `tabStock Reconciliation Item`.idx asc" }).catch(() => []),
    list("Sales Invoice", [...range, ["update_stock", "=", 1]], [...head, "remarks", "is_return", "customer_name as party", `${S}item_code as code`, `${S}item_name as title`, `${S}qty as qty`, `${S}uom as uom`, `${S}warehouse as src`], { order_by: "`tabSales Invoice`.creation desc, `tabSales Invoice Item`.idx asc" }),
    list("Purchase Invoice", [...range, ["update_stock", "=", 1]], [...head, "remarks", "is_return", "supplier_name as party", `${P}item_code as code`, `${P}item_name as title`, `${P}qty as qty`, `${P}uom as uom`, `${P}warehouse as dst`], { order_by: "`tabPurchase Invoice`.creation desc, `tabPurchase Invoice Item`.idx asc" }),
  ]);
  const every = [...rows, ...counts, ...sales, ...buys];
  await loadPeople(every.map((r) => s(r.owner)).filter((o) => !DASH.test(o)));
  const groups = new Map(whs.map((w) => [w.name, w.group]));
  const group = (w: string | null) => (w ? groups.get(w) ?? null : null);
  const out = new Map<string, StockMove>();
  const extra = new Map<string, { purpose: string; isReturn: boolean }>();
  const add = (doctype: StockMove["doctype"]) => (r: Row) => {
    const name = s(r.name);
    let m = out.get(name);
    if (!m) {
      const invoice = doctype === "Sales Invoice" || doctype === "Purchase Invoice";
      const remarks = s(r.remarks);
      const source: MoveSource = invoice ? (DASH.test(s(r.owner)) ? "app" : "manual") : sourceOf(doctype as StockDoctype, s(r.owner), remarks);
      const lock = doctype === "Sales Invoice" ? INVOICE_LOCK : doctype === "Purchase Invoice" ? PURCHASE_LOCK : source === "van" ? VAN_LOCK : null;
      m = {
        doctype, name, url: erpDocUrl(doctype, name), type: doctype === "Stock Entry" ? s(r.stock_entry_type) : doctype, kind: "transfer", who: whoOf(s(r.owner), remarks), party: r.party ? s(r.party) : null,
        date: s(r.posting_date).slice(0, 10), time: s(r.posting_time).split(":").slice(0, 2).map((x) => x.padStart(2, "0")).join(":"), created: s(r.creation).slice(0, 19),
        status: num(r.docstatus) === 1 ? "ok" : "cancelled", source, owner: s(r.owner).split("@")[0], note: invoice ? "" : cleanNote(remarks).replace(/^\s*\[[A-Za-z0-9_.-]+\]\s*/, ""), amendedFrom: r.amended_from ? s(r.amended_from) : null, replacedBy: null, lines: [],
        noEdit: lock ?? (r.work_order ? "مربوط بأمر شغل (Work Order) — الكمية بتتعدل من ERPNext" : num(r.total_additional_costs) ? "عليه تكلفة / ربح إضافي — بيتعدل من ERPNext" : null),
        noCancel: lock,
      };
      out.set(name, m);
      extra.set(name, { purpose: s(r.purpose), isReturn: num(r.is_return) === 1 });
    }
    // مرتجع البيع داخل المخزن، ومرتجع الشراء خارج منه - a sales return goes into the warehouse, a purchase return out of it
    const back = extra.get(name)!.isReturn;
    const [src, dst] = [r.src ? s(r.src) : null, r.dst ? s(r.dst) : null];
    m.lines.push({ code: s(r.code), name: s(r.title || r.code), qty: r3(back ? Math.abs(num(r.qty)) : num(r.qty)), uom: s(r.uom), from: back ? dst : src, to: back ? src : dst });
  };
  rows.forEach(add("Stock Entry"));
  counts.forEach(add("Stock Reconciliation"));
  sales.forEach(add("Sales Invoice"));
  buys.forEach(add("Purchase Invoice"));
  const all = Array.from(out.values());
  for (const m of all) {
    m.kind = kindOf(m.doctype, extra.get(m.name)!.purpose, extra.get(m.name)!.isReturn, m.lines, group);
    const old = m.amendedFrom ? out.get(m.amendedFrom) : null;
    if (old && (m.status === "ok" || !old.replacedBy)) old.replacedBy = m.name;
  }
  return { moves: all.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.created.localeCompare(a.created)), from, to, today, maxDays: MAX_MOVE_DAYS };
}

// ===== 🧮 الخطة: قبل ← بعد - the plan: before → after =====
interface Plan { preview: StockPreview; doctype: StockDoctype | "Item"; doc: Row; warehouses: string[] }
const KEY = /^[a-z0-9-]{8,40}$/;
const TITLES: Record<StockInput["kind"], string> = { receipt: "➕ إضافة رصيد", issue: "➖ صرف من المخزن", transfer: "🔁 تحويل بين مخازن", pack: "🏭 تعبئة إنتاج", split: "✂️ تقسيم الدرس", reco: "⚖️ تظبيط الجرد", item: "🆕 منتج جديد" };
const TYPES = { receipt: "Material Receipt", issue: "Material Issue", transfer: "Material Transfer", pack: "Manufacture", split: "Repack" } as const;
const cleanReason = (v: unknown) => {
  const t = s(v).replace(/[[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (t.length < 3) throw new StockError("اكتب السبب");
  return t;
};
function cleanDate(v: unknown): string {
  const today = erpToday();
  if (!isDay(v)) throw new StockError("التاريخ غلط");
  if (v > today) throw new StockError("التاريخ لسه مجاش");
  if (v < addDays(today, -BACK_DAYS)) throw new StockError(`أقصى حاجة ${BACK_DAYS} يوم لورا`);
  return v;
}
function cleanLines(raw: unknown, zeroOk = false): { code: string; qty: number; rate: number | null }[] {
  const out = (Array.isArray(raw) ? raw : []).map((l: Row) => ({ code: s(l?.code), qty: Number(l?.qty), rate: num(l?.rate) > 0 ? num(l.rate) : null }));
  if (!out.length) throw new StockError("ضيف صنف واحد على الأقل");
  if (out.length > 60) throw new StockError("أكتر من 60 صنف في مستند واحد");
  if (new Set(out.map((l) => l.code)).size !== out.length) throw new StockError("فيه صنف متكرر");
  for (const l of out) if (!l.code || !Number.isFinite(l.qty) || l.qty < 0 || (!zeroOk && l.qty === 0) || l.qty > 1_000_000) throw new StockError(`الكمية غلط${l.code ? `: ${l.code}` : ""}`);
  return out.map((l) => ({ ...l, qty: r3(l.qty) }));
}
// الرصيد في آخر اليوم ده (للجرد بتاريخ قديم) - the balance at the end of that day (a back-dated count)
async function balanceOn(code: string, warehouse: string, day: string): Promise<number> {
  const [row] = await list("Stock Ledger Entry", [["item_code", "=", code], ["warehouse", "=", warehouse], ["is_cancelled", "=", 0], ["posting_date", "<=", day]], ["qty_after_transaction"], { order_by: "posting_date desc, posting_time desc, creation desc", limit_page_length: 1 });
  return num(row?.qty_after_transaction);
}
const shortage = (lines: StockPreviewLine[]) => {
  const bad = lines.filter((l) => l.after < -1e-6);
  return bad.length ? `📦 الرصيد مش كفاية: ${bad.map((l) => `${l.code} في ${short(l.warehouse)} (موجود ${fmt(l.before)}، ناقص ${fmt(-l.after)})`).join("، ")}` : null;
};

export async function planStock(input: StockInput): Promise<Plan> {
  if (!TITLES[input?.kind]) throw new StockError("عملية غلط");
  if (!KEY.test(s(input.key))) throw new StockError("طلب غلط");
  if (input.kind === "item") return planItem(input);
  const teeth = dashboardConfig.sales.factory.sacks.split;
  if (input.kind === "split") {
    // المخزن والصنف القديم من هنا، ومن الصفحة الكميات بس - the warehouse and the old item come from here, only the quantities from the page
    const into = cleanLines(input.items, true).filter((l) => l.qty > 0);
    if (!into.length || into.some((l) => !teeth.into.includes(l.code))) throw new StockError("اكتب كمية الناعم أو الخشن");
    input = { ...input, warehouse: teeth.warehouse, items: into };
  }
  const reason = cleanReason(input.reason);
  const date = cleanDate(input.date);
  const today = erpToday();
  const pack = input.kind === "pack";
  const lines = cleanLines(input.items, input.kind === "reco");
  const product = pack ? cleanLines([{ code: input.product?.code, qty: input.product?.qty }])[0] : null;
  if (product && lines.some((l) => l.code === product.code)) throw new StockError("المنتج نفسه مينفعش يبقى خامة");
  const codes = [...lines.map((l) => l.code), ...(product ? [product.code] : []), ...(input.kind === "split" ? [teeth.from] : [])];
  const [whs, its, bs] = await Promise.all([warehouses(), items(), bins(codes)]);
  const byCode = new Map(its.map((i) => [i.name, i]));
  for (const c of codes) if (!byCode.has(c)) throw new StockError(`الصنف ده مش موجود: ${c}`);
  const wh = (v: unknown, what: string) => whs.find((w) => w.name === v) ?? (() => { throw new StockError(`اختار ${what}`); })();
  const main = wh(input.warehouse, input.kind === "transfer" ? "المخزن اللي هيطلع منه" : pack ? "مخزن الخامات" : "المخزن");
  const to = input.kind === "transfer" || pack ? wh(input.to, pack ? "مخزن المنتج" : "المخزن اللي هيدخله") : null;
  if (input.kind === "transfer" && to!.name === main.name) throw new StockError("المخزنين زي بعض");
  const have = (code: string, w: string) => num(bs.find((b) => b.item_code === code && b.warehouse === w)?.actual_qty);
  // تكلفة الصنف في المخزن نفسه، وإلا في المخزن اللي فيه أكبر رصيد منه (مش أي قطعة قديمة) - the item's cost in the warehouse itself, else where most of it is
  const rateOf = (code: string, w: string) => num(bs.find((b) => b.item_code === code && b.warehouse === w)?.valuation_rate) || num(bs.filter((b) => b.item_code === code && num(b.valuation_rate) > 0).sort((a, b) => num(b.actual_qty) - num(a.actual_qty))[0]?.valuation_rate);
  const line = (code: string, w: string, delta: number, role?: "in" | "out"): StockPreviewLine => ({ code, warehouse: w, uom: byCode.get(code)!.stock_uom, before: r3(have(code, w)), after: r3(have(code, w) + delta), ...(role ? { role } : {}) });
  const preview: StockPreview = { title: TITLES[input.kind], date, lines: [], facts: [{ label: "السبب", value: reason }], warnings: [], problem: null, manualBy: null };
  if (date < today) preview.warnings.push(`التاريخ قديم (${date.split("-").reverse().join("/")}): أرصدة وتقارير الأيام من بعده هتتغير كمان`);

  if (input.kind === "reco") {
    const befores: number[] = [];
    // بتاريخ قديم: رصيد اليوم ده نفسه (5 في المرة) - back-dated: that day's own balance (5 at a time)
    for (let i = 0; i < lines.length; i += 5) befores.push(...(await Promise.all(lines.slice(i, i + 5).map((l) => (date === today ? have(l.code, main.name) : balanceOn(l.code, main.name, date))))));
    preview.lines = lines.map((l, i) => ({ code: l.code, warehouse: main.name, uom: byCode.get(l.code)!.stock_uom, before: r3(befores[i]), after: l.qty }));
    const changed = lines.filter((l, i) => Math.abs(l.qty - befores[i]) > 1e-6);
    preview.facts.unshift({ label: "المخزن", value: main.title });
    if (!changed.length) preview.problem = "الجرد زي السيستم بالظبط — مفيش حاجة تتظبط";
    const noRate = changed.filter((l) => l.qty > 0 && !l.rate && !rateOf(l.code, main.name));
    if (noRate.length) preview.problem = `مفيش تكلفة متسجلة لـ ${noRate.map((l) => l.code).join("، ")} — اكتب تكلفة الوحدة`;
    if (!(await erpRights(its[0]?.name)).reco) preview.problem = "يوزر الداشبورد في ERPNext مالوش صلاحية على Stock Reconciliation — لازم ياخد دور Stock Manager الأول";
    const doc: Row = {
      doctype: "Stock Reconciliation", purpose: "Stock Reconciliation", company: app.company, docstatus: 1, posting_date: date, set_posting_time: date < today ? 1 : 0, ...(date < today ? { posting_time: "23:59:00" } : {}), cost_center: costCenter(main.factory),
      items: changed.map((l) => ({ item_code: l.code, warehouse: main.name, qty: l.qty, ...(l.rate || rateOf(l.code, main.name) ? { valuation_rate: l.rate ?? rateOf(l.code, main.name) } : {}) })),
    };
    return { preview, doctype: "Stock Reconciliation", doc, warehouses: whs.map((w) => w.name) };
  }

  // التعبئة بمركز تكلفة آخر قيد حقيقي لنفس المنتج - packing uses the cost centre of that product's last real entry
  const cc = (product ? (await recipeOf(product.code).catch(() => null))?.costCenter : null) ?? costCenter((to ?? main).factory);
  const dims = input.kind === "transfer" && (main.kind === "van" || to!.kind === "van") ? { cost_center: app.costCenter, branch: app.branch } : { cost_center: cc };
  let rows: Row[];
  if (input.kind === "receipt") {
    const noRate = lines.filter((l) => !l.rate && !rateOf(l.code, main.name));
    if (noRate.length) preview.problem = `مفيش تكلفة متسجلة لـ ${noRate.map((l) => l.code).join("، ")} — اكتب تكلفة الوحدة`;
    rows = lines.map((l) => ({ item_code: l.code, qty: l.qty, t_warehouse: main.name, basic_rate: l.rate ?? rateOf(l.code, main.name), ...dims }));
    preview.lines = lines.map((l) => line(l.code, main.name, l.qty));
  } else if (input.kind === "issue") {
    rows = lines.map((l) => ({ item_code: l.code, qty: l.qty, s_warehouse: main.name, ...dims }));
    preview.lines = lines.map((l) => line(l.code, main.name, -l.qty));
  } else if (input.kind === "transfer") {
    rows = lines.map((l) => ({ item_code: l.code, qty: l.qty, s_warehouse: main.name, t_warehouse: to!.name, ...dims }));
    preview.lines = lines.flatMap((l) => [line(l.code, main.name, -l.qty), line(l.code, to!.name, l.qty)]);
  } else if (input.kind === "split") {
    // نفس تكلفة القديم للشيكارة (تكلفته صفر = الجديد صفر) - the old item's own cost per sack (zero stays zero)
    const total = r3(lines.reduce((t, l) => t + l.qty, 0));
    const rate = num(bs.find((b) => b.item_code === teeth.from && b.warehouse === main.name)?.valuation_rate);
    const zero = rate > 0 ? {} : { allow_zero_valuation_rate: 1 };
    rows = [{ item_code: teeth.from, qty: total, s_warehouse: main.name, ...zero, ...dims }, ...lines.map((l) => ({ item_code: l.code, qty: l.qty, t_warehouse: main.name, is_finished_item: 1, basic_rate: rate, set_basic_rate_manually: 1, ...zero, ...dims }))];
    preview.lines = [line(teeth.from, main.name, -total, "in"), ...lines.map((l) => line(l.code, main.name, l.qty, "out"))];
  } else {
    rows = [...lines.map((l) => ({ item_code: l.code, qty: l.qty, s_warehouse: main.name, ...dims })), { item_code: product!.code, qty: product!.qty, t_warehouse: to!.name, is_finished_item: 1, ...dims }];
    preview.lines = [...lines.map((l) => line(l.code, main.name, -l.qty, "in")), line(product!.code, to!.name, product!.qty, "out")];
  }
  preview.facts.unshift({ label: to ? "من ← إلى" : "المخزن", value: to ? `${main.title} ← ${to.title}` : main.title });
  preview.problem ??= shortage(preview.lines);
  const doc: Row = {
    doctype: "Stock Entry", stock_entry_type: TYPES[input.kind as keyof typeof TYPES], purpose: TYPES[input.kind as keyof typeof TYPES], company: app.company, docstatus: 1, posting_date: date,
    ...(input.kind === "receipt" ? {} : { from_warehouse: main.name }), ...(input.kind === "receipt" ? { to_warehouse: main.name } : to ? { to_warehouse: to.name } : {}),
    remarks: `${TITLES[input.kind]} — ${reason} [stock:${input.key}]`, items: rows,
  };
  if (date < today) {
    // ساعة في اليوم ده الرصيد فيها (وبعدها) يكفي - a time that day at which the stock (and every later balance) suffices
    const needs: StockNeed[] = input.kind === "receipt" ? [] : input.kind === "split" ? [{ item: teeth.from, warehouse: main.name, qty: r3(lines.reduce((t, l) => t + l.qty, 0)) }] : lines.map((l) => ({ item: l.code, warehouse: main.name, qty: l.qty }));
    const at = preview.problem ? { time: "12:00:00", problem: null } : await stockTimeOn([`none-${input.key}`], needs, date, "12:00:00", "23:59:00");
    Object.assign(doc, { set_posting_time: 1, posting_time: at.time });
    preview.problem ??= at.problem;
  }
  return { preview, doctype: "Stock Entry", doc, warehouses: whs.map((w) => w.name) };
}
// مركز التكلفة زي قيود المصنع نفسها - the cost centre, as in the factory's own entries
const costCenter = (factory: boolean) => (factory ? "تشغيلية - انتاج - AC" : "تشغيلية - تعبئة - AC");

async function planItem(input: StockInput): Promise<Plan> {
  const it = input.item;
  const name = fixCasuarina(s(it?.name)).replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 120 || /[<>"'%[\]]/.test(name)) throw new StockError("اسم المنتج غلط");
  const [whs, its] = await Promise.all([warehouses(), items()]);
  if (!its.some((i) => i.item_group === it!.group)) throw new StockError("اختار المجموعة");
  if (!its.some((i) => i.stock_uom === it!.uom)) throw new StockError("اختار الوحدة");
  const wh = whs.find((w) => w.name === it!.warehouse);
  if (!wh) throw new StockError("اختار المخزن");
  const price = it!.price === null || it!.price === undefined ? null : Number(it!.price);
  if (price !== null && !(price > 0 && price <= 100_000)) throw new StockError("السعر غلط");
  const all = await list<{ name: string; item_name: string }>("Item", [], ["name", "item_name"]);
  // نفس إعدادات صنف زيه: نفس المجموعة ونفس الوحدة لو فيه - the same settings as a similar item: its group, and its unit if any
  const like = its.find((i) => i.item_group === it!.group && i.stock_uom === it!.uom) ?? its.find((i) => i.item_group === it!.group)!;
  const src = await erpGetRaw<Row>("Item", like.name);
  const defaults = ((src.item_defaults as Row[]) ?? []).find((d) => d.company === app.company) ?? {};
  const pick = (from: Row, keys: string[]) => Object.fromEntries(keys.filter((k) => from[k] !== undefined && from[k] !== null && from[k] !== "").map((k) => [k, from[k]]));
  const doc: Row = {
    doctype: "Item", item_code: name, item_name: name, item_group: it!.group, stock_uom: it!.uom, is_stock_item: 1,
    ...pick(src, ["naming_series", "is_sales_item", "is_purchase_item", "include_item_in_manufacturing", "valuation_method", "default_material_request_type", "country_of_origin", "grant_commission"]),
    item_defaults: [{ company: app.company, default_warehouse: wh.name, ...pick(defaults, ["income_account", "expense_account", "buying_cost_center", "selling_cost_center"]) }],
  };
  const dup = all.find((i) => normItem(i.name) === normItem(name) || normItem(i.item_name ?? "") === normItem(name));
  const can = (await erpRights(its[0]?.name)).item;
  return {
    preview: {
      title: TITLES.item, date: erpToday(), lines: [], manualBy: null, warnings: [],
      facts: [{ label: "الاسم", value: name }, { label: "المجموعة", value: it!.group }, { label: "الوحدة", value: it!.uom }, { label: "المخزن الأساسي", value: wh.title }, { label: `سعر البيع (${dashboardConfig.sales.priceList})`, value: price === null ? "من غير سعر" : `${fmt(price)} ج` }, { label: "نفس إعدادات", value: like.name }],
      problem: dup ? `الاسم ده موجود خلاص: ${dup.name}` : !can ? "يوزر الداشبورد في ERPNext مالوش صلاحية يعمل Item — لازم ياخد دور Item Manager الأول" : null,
    },
    doctype: "Item", doc, warehouses: [],
  };
}

// ===== ✅ التنفيذ - posting =====
// 🏭 سعر المنتج = تكلفة الخامات الفعلية ÷ الكمية (بتتحسب ساعة التسجيل) - the product's rate = the materials' actual cost ÷ its
// quantity (computed at posting time)
async function priceProduct(doc: Row, translate: boolean): Promise<Row> {
  const rows = doc.items as Row[];
  const made = rows.filter((r) => r.t_warehouse && !r.s_warehouse);
  if (doc.purpose !== "Manufacture" || made.length !== 1) return doc;
  const rate = (await erpMaterialsCost(doc, translate)) / (num(made[0].qty) * (num(made[0].conversion_factor) || 1));
  return { ...doc, items: rows.map((r) => (r === made[0] ? { ...r, basic_rate: rate } : r)) };
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const byMarker = async (key: string) => (await list<{ name: string }>("Stock Entry", [["remarks", "like", `%[stock:${key}]%`], ["docstatus", "=", 1]], ["name"], { limit_page_length: 1 }))[0]?.name ?? null;
const clockNow = () => new Date(Date.now() - 5_000).toLocaleString("sv-SE", { timeZone: "Africa/Cairo" });
async function locked<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (!(await beginChange(key, []))) throw new StockError("العملية دي بتتسجل دلوقتي — استنى ثواني وبص على الحركات", 409);
  try {
    return await run();
  } finally {
    await endChange(key).catch((e) => console.error("[stock] lock not cleared:", e));
  }
}
export async function saveStock(input: StockInput): Promise<{ plan: Plan; result: StockResult }> {
  if (!KEY.test(s(input?.key))) throw new StockError("طلب غلط");
  return locked(`stock:${input.key}`, async () => {
    // نفس الضغطة اتسجلت والرد ضاع؟ - the same press was posted and its answer lost?
    const before = input.kind !== "item" && input.kind !== "reco" ? await byMarker(input.key) : null;
    const plan = await planStock(input);
    const done = (name: string, note?: string) => ({ plan, result: { doctype: plan.doctype, name, url: erpDocUrl(plan.doctype, name), ...(note ? { note } : {}) } });
    if (before) return done(before);
    if (plan.preview.problem) throw new StockError(plan.preview.problem, 409);
    if (plan.doctype === "Item") {
      const { name } = await erpCreateItem(plan.doc);
      rights = null;
      const price = input.item?.price;
      if (!price) return done(name);
      try {
        await erpAddSellingPrice({ itemCode: name, uom: s(plan.doc.stock_uom), rate: Number(price), from: erpToday() });
        return done(name);
      } catch (e) {
        return done(name, `⚠️ المنتج اتعمل بس السعر ما اتسجلش (${arabicErpError(e)}) — حطه من تاب الأسعار`);
      }
    }
    const priced = await priceProduct(plan.doc, true);
    const started = clockNow();
    try {
      return done((await erpStockDoc(plan.doctype, priced, plan.warehouses)).name);
    } catch (e) {
      if (!erpOutcomeUnknown(e)) throw e;
      // مفيش رد: ممكن يكون اتسجل — بندوّر، وعمرنا ما بنبعته تاني من هنا - no answer: it may exist; look for it, never resend here
      for (const wait of [1_500, 4_000]) {
        await pause(wait);
        const made = await (plan.doctype === "Stock Entry"
          ? byMarker(input.key)
          : list<{ name: string }>("Stock Reconciliation", [["creation", ">=", started], ["docstatus", "=", 1], ["owner", "=", rights?.value.user ?? ""]], ["name"], { limit_page_length: 1, order_by: "creation desc" }).then((r) => r[0]?.name ?? null)
        ).catch(() => null);
        if (made) return done(made);
      }
      throw new StockError("ERPNext مردش — ممكن يكون اتسجل. استنى دقيقة وبص على «سجل العمليات» قبل ما تعيد", 504);
    }
  });
}

// ===== 🗑️ تصفية رصيد منتج قبل حذفه: صرف من كل المخازن، أو تحويله لمنتج تاني بنفس التكلفة (Repack) =====
// Emptying a product before deleting it: an issue from every warehouse, or a Repack into another product at the same cost
export interface ClearInput { code: string; how: "issue" | "repack"; reason: string; key: string; to?: string; qtys?: Record<string, number> } // qtys = المخزن ← الكمية من المنتج التاني - warehouse → the other product's quantity
export async function planClear(input: ClearInput): Promise<Plan> {
  if (!KEY.test(s(input?.key)) || (input.how !== "issue" && input.how !== "repack")) throw new StockError("طلب غلط");
  const repack = input.how === "repack";
  const reason = cleanReason(input.reason);
  if (repack && (!input.to || input.to === input.code)) throw new StockError("اختار المنتج اللي هيتحوّل له");
  const [whs, its, bs] = await Promise.all([warehouses(), items(), bins([input.code, ...(repack ? [input.to!] : [])])]);
  const byCode = new Map(its.map((i) => [i.name, i]));
  for (const c of [input.code, ...(repack ? [input.to!] : [])]) if (!byCode.has(c)) throw new StockError(`الصنف ده مش موجود: ${c}`);
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
  const held = bs.filter((b) => b.item_code === input.code && r3(num(b.actual_qty)) > 0).flatMap((b) => { const w = whs.find((x) => x.name === b.warehouse); return w ? [{ ...b, w }] : []; });
  if (!held.length) throw new StockError("مفيش رصيد يتصفّى", 409);
  const line = (code: string, w: string, delta: number, role: "in" | "out" | undefined): StockPreviewLine => {
    const before = num(bs.find((b) => b.item_code === code && b.warehouse === w)?.actual_qty);
    return { code, warehouse: w, uom: byCode.get(code)!.stock_uom, before: r3(before), after: r3(before + delta), ...(role ? { role } : {}) };
  };
  const preview: StockPreview = { title: repack ? "🔁 تحويل لمنتج تاني" : "🗑️ تصفية رصيد", date: erpToday(), lines: [], facts: [{ label: "السبب", value: reason }], warnings: [], problem: null, manualBy: null };
  const rows: Row[] = [];
  for (const b of held) {
    const qty = r6(num(b.actual_qty));
    const dims = b.w.kind === "van" ? { cost_center: app.costCenter, branch: app.branch } : { cost_center: costCenter(b.w.factory) };
    const rate = num(b.valuation_rate);
    const zero = repack && !(rate > 0) ? { allow_zero_valuation_rate: 1 } : {};
    rows.push({ item_code: input.code, qty, s_warehouse: b.warehouse, ...zero, ...dims });
    preview.lines.push(line(input.code, b.warehouse, -qty, repack ? "in" : undefined));
    if (!repack) continue;
    const made = r3(Number(input.qtys?.[b.warehouse]));
    if (!(made > 0 && made <= 1_000_000)) throw new StockError(`اكتب الكمية الجديدة في ${b.w.title}`);
    rows.push({ item_code: input.to!, qty: made, t_warehouse: b.warehouse, is_finished_item: 1, basic_rate: (rate * qty) / made, set_basic_rate_manually: 1, ...zero, ...dims });
    preview.lines.push(line(input.to!, b.warehouse, made, "out"));
  }
  const type = repack ? "Repack" : "Material Issue";
  const doc: Row = { doctype: "Stock Entry", stock_entry_type: type, purpose: type, company: app.company, docstatus: 1, posting_date: preview.date, remarks: `${preview.title} قبل الحذف — ${reason} [stock:${input.key}]`, items: rows };
  return { preview, doctype: "Stock Entry", doc, warehouses: whs.map((w) => w.name) };
}
export async function clearStock(input: ClearInput): Promise<{ preview: StockPreview; name: string }> {
  if (!KEY.test(s(input?.key))) throw new StockError("طلب غلط");
  return locked(`stock:${input.key}`, async () => {
    // نفس الضغطة اتسجلت والرد ضاع؟ - the same press was posted and its answer lost?
    const before = await byMarker(input.key);
    if (before) return { preview: { title: "🗑️ تصفية رصيد", date: erpToday(), lines: [], facts: [], warnings: [], problem: null, manualBy: null }, name: before };
    const plan = await planClear(input);
    try {
      return { preview: plan.preview, name: (await erpStockDoc("Stock Entry", plan.doc, plan.warehouses)).name };
    } catch (e) {
      if (!erpOutcomeUnknown(e)) throw e instanceof ErpWriteBlocked ? e : new StockError(`ERPNext رفض: ${arabicErpError(e)}`, 502);
      await pause(3_000);
      const made = await byMarker(input.key).catch(() => null);
      if (made) return { preview: plan.preview, name: made };
      throw new StockError("ERPNext مردش — ممكن يكون اتسجل. استنى دقيقة وبص على «سجل العمليات» قبل ما تعيد", 504);
    }
  });
}

// ===== 🏬 مخزن جديد - a new warehouse =====
// ERPNext رفض (403): الخطوات بإيدك بالظبط - refused (403): the exact steps to do it by hand
const warehouseSteps = (title: string, parent: string, user: string) =>
  ["يوزر الداشبورد مالوش صلاحية يعمل مخزن في ERPNext (403). اعمله بإيدك:", "1. افتح ERPNext ← Stock ← Warehouse ← Add Warehouse", `2. Warehouse Name: ${title}`, `3. Parent Warehouse: ${parent}`, `4. Company: ${app.company}`, "5. سيب «Is Group» من غير علامة ← Save", `أو ادّي ${user || "يوزر الداشبورد"} صلاحية Create على Warehouse من Role Permission Manager وجرب تاني.`].join("\n");
export async function createWarehouse(raw: unknown): Promise<{ name: string; url: string }> {
  const title = s(raw).replace(/\s+/g, " ").replace(/\s*-\s*AC$/i, "").trim();
  if (title.length < 3 || title.length > 80 || /[<>"'%[\]]/.test(title)) throw new StockError("اكتب اسم المخزن");
  const all = await list<{ name: string; parent_warehouse: string | null }>("Warehouse", [], ["name", "parent_warehouse"]);
  const same = all.find((w) => normItem(short(w.name)) === normItem(title));
  if (same) throw new StockError(`الاسم ده موجود خلاص: ${same.name}`, 409);
  const parent = s(all.find((w) => w.name === dashboardConfig.sales.factory.warehouse)?.parent_warehouse);
  return locked("stock:new-warehouse", async () => {
    try {
      const name = await erpCreateWarehouse(title, parent);
      return { name, url: erpDocUrl("Warehouse", name) };
    } catch (e) {
      if (!(e instanceof StockError) && /HTTP 403|PermissionError|not permitted/i.test(e instanceof Error ? e.message : "")) throw new StockError(warehouseSteps(title, parent, rights?.value.user ?? ""), 403);
      throw e;
    }
  });
}

// ===== ✏️🗑️ تعديل / إلغاء حركة - editing / cancelling a movement =====
const isStock = (d: unknown): d is StockDoctype => d === "Stock Entry" || d === "Stock Reconciliation";
// vanOk = من سجل تحميل العربية نفسه (الأدمن) - from the van's own loading history (the admin)
async function openDoc(doctype: unknown, name: unknown, vanOk = false): Promise<{ doctype: StockDoctype; name: string; raw: Row; view: Row; source: MoveSource }> {
  if (!isStock(doctype) || !/^[A-Za-z0-9-]{3,60}$/.test(s(name))) throw new StockError("مستند غلط");
  const at = await latestDoc(doctype, s(name)); // 🔗 آخر نسخة معتمدة - the latest submitted copy
  // raw = أكواد ERPNext (للنسخة)، view = أكواد الأبلكيشن (للرصيد والعرض) - raw = ERPNext codes (the copy), view = app codes (balances, display)
  const [raw, view] = await Promise.all([erpGetRaw<Row>(doctype, at), erpPost<{ message: Row }>("/api/method/frappe.client.get", { doctype, name: at }).then((r) => r.message)]);
  if (!raw || num(raw.docstatus) !== 1) throw new StockError("المستند ده ملغي خلاص", 409);
  const source = sourceOf(doctype, s(raw.owner), s(raw.remarks));
  if (source === "van" && !vanOk) throw new StockError(VAN_LOCK, 409);
  return { doctype, name: at, raw, view, source };
}
const linesOf = (doc: Row) => ((doc.items as Row[]) ?? []).map((r) => ({ idx: num(r.idx), code: s(r.item_code), name: s(r.item_name || r.item_code), uom: s(r.uom || r.stock_uom), qty: num(r.qty), factor: num(r.conversion_factor) || 1, from: r.s_warehouse ? s(r.s_warehouse) : null, to: r.t_warehouse || r.warehouse ? s(r.t_warehouse || r.warehouse) : null }));
const editLock = (raw: Row) => (raw.work_order ? "مربوط بأمر شغل (Work Order) — الكمية بتتعدل من ERPNext" : ((raw.additional_costs as Row[]) ?? []).length ? "عليه تكلفة / ربح إضافي — بيتعدل من ERPNext" : null);
export async function stockDoc(doctype: unknown, name: unknown, vanOk = false): Promise<StockDoc> {
  const d = await openDoc(doctype, name, vanOk);
  const lock = editLock(d.raw);
  if (lock) throw new StockError(lock, 409);
  return { doctype: d.doctype, name: d.name, date: s(d.raw.posting_date).slice(0, 10), type: s(d.raw.stock_entry_type || d.doctype), note: cleanNote(s(d.raw.remarks)), lines: linesOf(d.view).map(({ idx, code, name: title, uom, qty, from, to }) => ({ idx, code, name: title, uom, qty, from, to })) };
}
interface ChangePlan { preview: StockPreview; doctype: StockDoctype; name: string; raw: Row; copy: Row | null }
// time = وقت محسوب من برّه (نقل التحميل حسب العربية والمخزن مع بعض) - a time worked out by the caller (the load move weighs the van and the store together)
export async function planChange(input: StockChange, vanOk = false, time?: string): Promise<ChangePlan> {
  if (input?.action !== "cancel" && input?.action !== "edit") throw new StockError("طلب غلط");
  if (!KEY.test(s(input.key))) throw new StockError("طلب غلط");
  const reason = cleanReason(input.reason);
  const d = await openDoc(input.doctype, input.name, vanOk);
  const manualBy = d.source === "manual" ? s(d.raw.owner).split("@")[0] : null;
  const preview: StockPreview = { title: `${input.action === "edit" ? "✏️ تعديل" : "🗑️ إلغاء"} ${d.name}`, date: s(d.raw.posting_date).slice(0, 10), lines: [], facts: [{ label: "النوع", value: s(d.raw.stock_entry_type || d.doctype) }, { label: "السبب", value: reason }], warnings: [], problem: null, manualBy };
  const deltas = new Map<string, { code: string; warehouse: string; uom: string; delta: number }>();
  const move = (code: string, warehouse: string, uom: string, delta: number) => {
    const k = `${code}|${warehouse}`;
    const m = deltas.get(k) ?? { code, warehouse, uom, delta: 0 };
    m.delta += delta;
    deltas.set(k, m);
  };
  let copy: Row | null = null;
  if (input.action === "cancel") {
    const c = await cancelPreview(d.doctype, d.name);
    if (!c.canCancel) preview.problem = c.warnings.join(" — ") || "المستند ده مش بيتلغي";
    const uoms = new Map(linesOf(d.view).map((l) => [l.code, l.uom]));
    for (const l of c.stock) move(l.item, l.warehouse, uoms.get(l.item) ?? "", l.qty);
    if (d.raw.work_order) preview.warnings.push(`مربوط بأمر الشغل ${s(d.raw.work_order)}: الكمية اللي اتعملت فيه هترجع تنقص`);
  } else {
    const lock = editLock(d.raw);
    if (lock) throw new StockError(lock, 409);
    const date = cleanDate(input.date);
    const old = linesOf(d.view);
    const reco = d.doctype === "Stock Reconciliation";
    const next = old.map((l) => {
      const q = input.qtys?.[String(l.idx)];
      const qty = q === undefined ? l.qty : r3(Number(q));
      if (!Number.isFinite(qty) || qty < 0 || qty > 1_000_000) throw new StockError(`الكمية غلط: ${l.name}`);
      return { ...l, qty };
    });
    const kept = reco ? next : next.filter((l) => l.qty > 0);
    if (!kept.length) throw new StockError("كل الكميات صفر — استخدم الإلغاء");
    if (s(d.raw.purpose) === "Manufacture" && !(kept.some((l) => l.from) && kept.some((l) => l.to))) throw new StockError("التعبئة لازم فيها خامة ومنتج");
    const oldDate = s(d.raw.posting_date).slice(0, 10);
    if (date === oldDate && next.every((l, i) => l.qty === old[i].qty)) throw new StockError("مفيش حاجة اتغيرت");
    // الجرد: الفرق على الرصيد = الفرق في المعدود - a count: the balance moves by the change in the counted quantity
    next.forEach((l, i) => {
      const diff = (l.qty - old[i].qty) * l.factor;
      if (l.from) move(l.code, l.from, l.uom, -diff);
      if (l.to) move(l.code, l.to, l.uom, diff);
    });
    copy = copyOf(d.raw, date, `✏️ تعديل من ${d.source === "van" ? "سجل تحميل العربية" : "صفحة المخزن"} - ${reason}${manualBy ? ` (أصله يدوي بواسطة ${manualBy})` : ""}${d.source === "van" || /\[stock:/.test(s(d.raw.remarks)) ? "" : ` [stock:${input.key}]`}`, oldDate, new Map());
    if (reco) delete copy.remarks; // الجرد مفيهوش ملاحظة في ERPNext - a count has no remark in ERPNext
    const qtyAt = new Map(next.map((l) => [l.idx, l.qty]));
    copy.items = (copy.items as Row[]).filter((r) => reco || (qtyAt.get(num(r.idx)) ?? 0) > 0).map((r) => {
      const out: Row = { ...r, qty: qtyAt.get(num(r.idx)) };
      // بتتحسب من الأول في ERPNext - recomputed by ERPNext
      for (const k of ["transfer_qty", "amount", "basic_amount", "additional_cost", "actual_qty", "transferred_qty", "current_qty", "current_amount", "current_valuation_rate", "quantity_difference", "amount_difference", "serial_and_batch_bundle", "current_serial_and_batch_bundle", "sle_id"]) delete out[k];
      return out;
    });
    if (num(copy.fg_completed_qty) > 0) copy.fg_completed_qty = kept.find((l) => l.to)?.qty ?? copy.fg_completed_qty;
    if (date !== oldDate) preview.facts.unshift({ label: "التاريخ", value: `${oldDate.split("-").reverse().join("/")} ← ${date.split("-").reverse().join("/")}` });
    const latest = date === erpToday() ? clockNow().slice(11) : "23:59:00";
    const needs = reco ? [] : kept.filter((l) => l.from).map((l) => ({ item: l.code, warehouse: l.from!, qty: l.qty * l.factor }));
    const at = await stockTimeOn([d.name], needs, date, time ?? s(d.raw.posting_time), latest);
    if (time && !at.problem && at.time !== time) at.problem = "المخزن اتغير وانت بتنقل — اعمل المعاينة تاني";
    copy.posting_time = at.time;
    preview.problem = at.problem;
    preview.date = date;
  }
  const codes = Array.from(new Set(Array.from(deltas.values()).map((m) => m.code)));
  const bs = codes.length ? await bins(codes) : [];
  preview.lines = Array.from(deltas.values()).filter((m) => Math.abs(m.delta) > 1e-6).map((m) => {
    const before = num(bs.find((b) => b.item_code === m.code && b.warehouse === m.warehouse)?.actual_qty);
    return { code: m.code, warehouse: m.warehouse, uom: m.uom, before: r3(before), after: r3(before + m.delta) };
  });
  preview.problem ??= shortage(preview.lines);
  return { preview, doctype: d.doctype, name: d.name, raw: d.raw, copy };
}
export async function applyChange(input: StockChange, vanOk = false, time?: string): Promise<{ plan: ChangePlan; result: StockResult }> {
  await healMoves(); // ↩️ أي تعديل وقف في النص بيرجع الأول - anything left half-way is put back first
  const plan = await planChange(input, vanOk, time);
  if (plan.preview.problem) throw new StockError(plan.preview.problem, 409);
  const result = (name: string): StockResult => ({ doctype: plan.doctype, name, url: erpDocUrl(plan.doctype, name) });
  const lock = `stock-doc:${plan.name}`;
  // السجل قبل أول إلغاء: لو السيرفر وقف في النص المستند بيرجع لوحده - recorded before the cancel: if the server stops half-way it comes back
  if (!(await beginChange(lock, plan.copy ? [{ doctype: plan.doctype, name: plan.name }] : []))) throw new StockError("المستند ده بيتغير دلوقتي من مكان تاني — استنى دقيقة", 409);
  let lost = false;
  try {
    await cancelSafely(plan.doctype, plan.name);
    if (!plan.copy) return { plan, result: result(plan.name) };
    try {
      return { plan, result: result((await amendSafely(plan.doctype, await priceProduct(plan.copy, false))).name) };
    } catch (e) {
      const why = arabicErpError(e);
      try {
        const day = s(plan.raw.posting_date).slice(0, 10);
        const back = copyOf(plan.raw, day, "↩️ رجع زي ما كان بعد فشل التعديل", day, new Map());
        if (plan.doctype === "Stock Reconciliation") delete back.remarks;
        const made = await amendSafely(plan.doctype, back);
        throw new StockError(`التعديل ما نفعش: ${why} — الحركة رجعت زي ما كانت (${made.name})`, 502);
      } catch (e2) {
        if (e2 instanceof StockError) throw e2;
        lost = true;
        throw new StockError(`⚠️ ${plan.name} اتلغى والتعديل ما نفعش (${why}) — هيرجع لوحده مع أول تعديل جاي، أو من ERPNext: Amend وبعدها Submit`, 502);
      }
    }
  } finally {
    if (!lost) await endChange(lock).catch((e) => console.error("[stock] lock not cleared:", e));
  }
}
