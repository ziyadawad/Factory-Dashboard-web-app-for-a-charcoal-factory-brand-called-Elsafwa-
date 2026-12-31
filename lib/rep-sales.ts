// تطبيق المناديب على السيرفر: الأصناف والأسعار ورصيد العربية والعملاء، وعمل فاتورة البيع + الدفعة في ERPNext
// القراية بيوزر الداشبورد (FACTORY_API_*)، والكتابة بيوزر المبيعات (SALES_API_*). السعر دايما من قايمة الأسعار هنا
// (الموبايل بيبعت الصنف والكمية بس)، والكمية مش بتعدي رصيد العربية
// The rep app, server side: items, prices, van stock and customers; creating the Sales Invoice + payment in ERPNext.
// Reads use the dashboard user (FACTORY_API_*), writes the sales user (SALES_API_*). Rates always come from the price
// list here (the phone sends item + qty only), and a qty never exceeds the van stock
import { isRemoved, notForSale, offSale, soldBefore } from "./removed-products";
import { isCollectionPayment } from "./leftover-money";
import { cairoDateOf, cairoTimeOf, dayRange, type DayRangeId } from "./cairo-day";
import { adjustments, applyToCredit, remainingAfter, totalAfter, type EditRow, type InvoiceAdjustment } from "./invoice-edit-store";
import { cairoEpoch } from "./cairo-day";
import { addCancelRequest, cancelStatuses, cancelStoreAvailable, type CancelDetails, type CancelStatus } from "./cancel-requests";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpCollectionPayment, erpDocUrl, ErpError, ErpUnavailableError, erpPost, erpPostAs, erpToday, salesErpAuth, withErpTimeout } from "./erp";
import {
  collectionByUuid, collectionStoreAvailable, finishCollection, getCollection, listCollections, lockCollection, saveCollectionParts,
  type CollectionMethod, type CollectionPart, type RepCollection,
} from "./rep-collections";
import { redis, redisSettings } from "./redis";
import { isNeonError, queueWrite } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { actorOf, appUsers, FACTORY, isFactory, ownsWarehouse, RepConfig, repById, repOfWarehouses, SACK_WAREHOUSES, soldBy } from "./rep-auth";
import { isRetailWarehouse, isSackLine, kindTag, RETAIL_TAG, sackItems, sackStock, saleKindOf, saleSourceOf, woodItems } from "./factory-sacks";
import { bagKey, bagsPer, isBagLine, isRetailBag, isWeight, isWood, kgPer, lineKeyOf, loadText, MAX_SACKS, NO_PRICE, qtyOk, RETAIL, round6, sacksNote, sacksOf, SOURCE_TEXT, stockText, UNIT_LABEL, unitKey, unitOfUom, weightText, wholeBags, type SaleUnit } from "./retail";
import { sackTotals } from "./sack-text";
import { MOVE_FACTORY } from "./customer-types";
import { aliasText } from "./rep-alias";
import { customerRows, invalidateCustomers } from "./customers";
import { locationLine, statusLine } from "./customer-location";
import { isMisfit, routeKeyOf } from "./customer-insights";
import { customerStore } from "./customer-store";
import { ensureAreaTerritory, segmentGroup, syncCustomers, type CustomerResult } from "./customer-sync";
import { normalizeArabic } from "./arabic";
import { packetsOf, productOfItem } from "./sales";
import { holdingAccounts, holdingOf, mainTreasuryAccount, walletOfHolding } from "./wallet-holding";
import { lockOn, walletPhones } from "./wallet-lock";
import {
  addTransfer, getTransfer, transfersOfInvoices, listTransfers, lockTransfer, confirmTransfer, rejectTransfer, submitTransfer, transferByInvoice, transferLeft,
  transferStoreAvailable, unlockTransfer, voidTransfers, type RepTransfer, type TransferMethod,
} from "./rep-transfers";
import { blobConfigured, blobToken } from "./wa-store";
import { ADDON_TEXT, addonOriginalOf, recordAddon } from "./invoice-addons";
import { put } from "@vercel/blob";
import { exactGovernorate, withGovernorate } from "./governorates";
import { invoicePriceDate, priceInvoice, priceRetailCart, priceVersionOn, versionPrice } from "./price-book";
import { loadPriceVersions } from "./control-store";
import { codeOfKey, itemKey } from "./rep-item-key";
import {
  RepCollectionRequest, RepCollectionRow, RepCustomer, RepInvoiceHit, RepInvoiceRequest, RepInvoiceRow, RepMonthInvoices, RepNewCustomer, RepOptions, RepPayMethod, RepPayTarget, RepPayTargets, RepProduct, RepReceipt, RepToday,
} from "./rep-types";
import { noCache } from "./no-cache";

const SEGMENTS = ["جملة", "قطاعي"] as const;

const sales = dashboardConfig.sales;
const app = sales.repApp;
const EDIT_TAG = "طلب تعديل من تطبيق المناديب";

export class RepError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

// ERPNext مش بيرد = الفاتورة تستنى في طابور الموبايل - ERPNext not answering = the invoice waits in the phone's queue
export function erpDown(error: unknown): boolean {
  if (error instanceof ErpUnavailableError) return true;
  if (!(error instanceof ErpError)) return false;
  return /request failed|HTTP (429|5\d\d)|not JSON|are not all set/.test(error.message);
}

// رفض ERPNext بالعربي للمندوب (السبب الحقيقي، من غير مفاتيح) - ERPNext's refusal in Arabic for the rep (the real reason)
export function erpReasonAr(raw: string): string {
  const m = raw.replace(/^ERPNext [^:]+: /, "");
  if (/Value missing for .*(Cost Center|Branch)/i.test(m)) return "إعدادات ERPNext ناقصة (مركز التكلفة / الفرع) — بلّغ الحسابات";
  if (/Insufficient Stock|NegativeStock|negative stock|not available in warehouse|needed in Warehouse/i.test(m)) return "الكمية مش موجودة في المخزن";
  if (/Customer Group/i.test(m)) return "مجموعة العميل مش متظبطة في ERPNext";
  if (/Customer/i.test(m) && /(not found|Could not find|does not exist|LinkValidation|disabled)/i.test(m)) return "العميل مش متسجل في ERPNext (أو متقفل)";
  if (/Mode of Payment|Paid To|paid_to|default account/i.test(m)) return "طريقة الدفع مش متظبطة في ERPNext";
  if (/Price List|price_list/i.test(m)) return "قايمة الأسعار مش متظبطة في ERPNext";
  if (/POS Profile/i.test(m)) return "POS Profile مش متظبط في ERPNext";
  if (/Not permitted|PermissionError|HTTP 403|does not have doctype access/i.test(m)) return "يوزر التطبيق ملوش صلاحية في ERPNext — بلّغ الإدارة";
  if (/HTTP 401/.test(m)) return "مفاتيح يوزر التطبيق اتغيرت — بلّغ الإدارة";
  if (/Fiscal Year/i.test(m)) return "السنة المالية مش متظبطة في ERPNext";
  return `ERPNext رفض: ${m.replace(/^HTTP \d+ \(/, "").replace(/\)$/, "").slice(0, 160)}`;
}

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
async function listAs<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPostAs<{ message: T[] }>(salesErpAuth(), "/api/method/frappe.client.get_list", { limit_page_length: 0, ...body }, true);
  return message ?? [];
}

// كاش صغير في الذاكرة. lifeOf = مدة أقصر لنتيجة ناقصة - a small in-memory cache; lifeOf = a shorter life for an incomplete result
function cached<T>(ms: number, lifeOf: (value: T) => number = () => ms) {
  const store = new Map<string, { at: number; value: T }>();
  return async (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = store.get(key);
    if (hit && !noCache() && Date.now() - hit.at < lifeOf(hit.value)) return hit.value;
    const value = await load();
    store.set(key, { at: Date.now(), value });
    return value;
  };
}
const CACHE_MS = app.cacheMinutes * 60_000;

// ===== الأصناف (من erp.stock زي صفحة المخازن) - the items (from erp.stock, like the stock page) =====
type CatalogItem = Omit<RepProduct, "rate" | "stock" | "uom" | "registered">;
// أصناف التطبيق = منتجات صفحة /prices (prices.products بكود ERPNext) بأقسامها (prices.sections) وبنفس الترتيب. مفيش
// شكاير ولا خامات ولا تغليف. الصورة = صورة المقاس من data.stock.packaged
// The app's items = the /prices products (prices.products by ERPNext code) in their sections (prices.sections), same
// order. No sacks, raw materials or packaging. The picture = the size's picture from data.stock.packaged
export function catalog(): CatalogItem[] {
  const { products, sections } = dashboardConfig.prices;
  const images = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.name, p.image ?? null]));
  const byCode = new Map(products.map((p) => [p.itemCode, p]));
  const out: CatalogItem[] = [];
  const seen = new Set<string>();
  sections.forEach((sec, section) => {
    if (sec.publicOnly) return; // قسم لـ /prices بس - a /prices-only section
    for (const code of sec.itemCodes) {
      const p = byCode.get(code);
      if (!p || seen.has(code) || isRemoved(code)) continue;
      seen.add(code);
      // الصورة: صورة المقاس، وإلا photo من الكونفج (نفس ملف /prices)، والأيقونة لو الملف مش موجود
      // The picture: the size's picture, else the config photo (the /prices file), and the icon if that file is missing
      out.push({ code, name: p.name, group: "packets", image: images.get(p.image) ?? p.photo ?? null, ...(p.icon ? { icon: p.icon } : {}), section });
    }
  });
  return out;
}
// 🚫 أصناف الفواتير = الكتالوج من غير «مش للبيع» (التحميل بيفضل شايفه) - the invoices' items: the catalog without «not for sale» (van loading still sees it)
export const saleCatalog = () => catalog().filter((i) => !notForSale(i.code));
export const catalogSections = () => dashboardConfig.prices.sections.map((s) => s.title);
export const catalogSectionNotes = () => dashboardConfig.prices.sections.map((s) => s.note ?? null);

// الأكواد الموجودة في ERPNext ومش موقوفة (لو القراية فشلت: null = منعرفش) - the codes that exist in ERPNext and aren't
// disabled (null = unknown when the read fails)
async function existingItems(codes: string[]): Promise<Set<string> | null> {
  try {
    const rows = await list<{ name: string; disabled: number | null }>({ doctype: "Item", filters: [["name", "in", codes]], fields: ["name", "disabled"] });
    return new Set(rows.filter((r) => !num(r.disabled)).map((r) => r.name));
  } catch (e) {
    console.error("[rep] items check failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

const pricesCache = cached<Map<string, { rate: number; uom: string }>>(CACHE_MS);
// يوزر الداشبورد مش بيقرا Item Price (403)، فالأسعار بيوزر المبيعات - the dashboard user can't read Item Price: sales user
export async function prices(codes: string[], fresh = false, date = erpToday()): Promise<Map<string, { rate: number; uom: string }>> {
  const load = async () => {
    const rows = await listAs<{ item_code: string; price_list_rate: number; uom: string | null; valid_from: string | null }>({
      doctype: "Item Price",
      filters: [["price_list", "=", sales.priceList], ["item_code", "in", codes]],
      fields: ["item_code", "price_list_rate", "uom", "valid_from"],
      order_by: "valid_from asc",
    });
    // وحدة المخزن لكل صنف: سعر بوحدة تانية (زي «كيس» جوه الباكت) مش سعر الباكت - each item's stock unit: a price in another
    // unit (e.g. a single «كيس» inside the packet) is not the packet price
    const units = new Map(
      (await list<{ name: string; stock_uom: string }>({ doctype: "Item", filters: [["name", "in", codes]], fields: ["name", "stock_uom"], limit_page_length: 0 })).map((i) => [i.name, i.stock_uom])
    );
    const map = new Map<string, { rate: number; uom: string }>();
    // الأحدث اللي بدأ خلاص يكسب - the latest one already valid wins
    for (const r of rows) {
      if (r.uom && units.get(r.item_code) && r.uom !== units.get(r.item_code)) continue;
      if (!r.valid_from || r.valid_from <= date) map.set(r.item_code, { rate: num(r.price_list_rate), uom: r.uom ?? "" });
    }
    return map;
  };
  return fresh ? load() : pricesCache(codes.join("|"), load);
}

// 🏪 أسعار الكيس على قايمة البيع العادية، ووحدات كل صنف - the bag prices on the normal selling list, and each item's units
export const bagPriceRows = (codes: string[]) =>
  listAs<{ item_code: string; price_list_rate: number; uom: string | null; valid_from: string | null; valid_upto: string | null }>({
    doctype: "Item Price",
    filters: [["price_list", "=", sales.priceList], ["uom", "=", RETAIL.bagUom], ["item_code", "in", codes]],
    fields: ["item_code", "price_list_rate", "uom", "valid_from", "valid_upto"],
    order_by: "valid_from asc, creation asc",
  });
// ⚖️ أسعار الكيلو والطن وشيكارة الخشب على نفس القايمة - the kilo, ton and wood-sack prices on the same list
export const unitPriceRows = (codes: string[]) =>
  listAs<{ item_code: string; price_list_rate: number; uom: string; valid_from: string | null; valid_upto: string | null }>({
    doctype: "Item Price",
    filters: [["price_list", "=", sales.priceList], ["uom", "in", Object.values(RETAIL.units)], ["item_code", "in", codes]],
    fields: ["item_code", "price_list_rate", "uom", "valid_from", "valid_upto"],
    order_by: "valid_from asc, creation asc",
  });
export async function erpItemUnits(codes: string[]): Promise<Map<string, { stock: string; factors: Record<string, number> }>> {
  const U = "`tabUOM Conversion Detail`";
  const rows = await list<{ name: string; stock_uom: string; uom: string | null; factor: number | null }>({
    doctype: "Item", filters: [["name", "in", codes], ["disabled", "=", 0]], fields: ["name", "stock_uom", `${U}.uom as uom`, `${U}.conversion_factor as factor`],
  });
  const out = new Map<string, { stock: string; factors: Record<string, number> }>();
  for (const r of rows) {
    const x = out.get(r.name) ?? { stock: r.stock_uom, factors: {} };
    if (r.uom) x.factors[r.uom] = num(r.factor);
    out.set(r.name, x);
  }
  return out;
}

export async function vanStock(warehouse: string, codes: string[]): Promise<Map<string, number>> {
  const rows = await list<{ item_code: string; actual_qty: number }>({
    doctype: "Bin",
    filters: [["warehouse", "=", warehouse], ["item_code", "in", codes]],
    fields: ["item_code", "actual_qty"],
  });
  const map = new Map<string, number>();
  for (const r of rows) map.set(r.item_code, (map.get(r.item_code) ?? 0) + num(r.actual_qty));
  return map;
}

const customersCache = cached<RepCustomer[]>(CACHE_MS);
const GENERIC_TERRITORY = new Set(["All Territories", "Egypt", "Rest Of The World", "مصر"]);
let extraCustomers: RepCustomer[] = []; // اللي اتعملوا من التطبيق قبل ما الكاش يتجدد - created from the app since the last load
async function customers(): Promise<RepCustomer[]> {
  const base = await customersCache("all", async () => {
    extraCustomers = [];
    const [rows, addresses] = await Promise.all([
      list<{ name: string; customer_name: string | null; mobile_no: string | null; territory: string | null; customer_primary_address: string | null }>({
        doctype: "Customer",
        filters: [["disabled", "=", 0]],
        fields: ["name", "customer_name", "mobile_no", "territory", "customer_primary_address"],
        order_by: "customer_name asc",
      }),
      // عناوين العملاء (الأساسي الأول) - the customers' addresses (primary first)
      list<{ name: string; address_line1: string | null; city: string | null; state: string | null; customer: string; is_primary_address: number }>({
        doctype: "Address",
        fields: ["name", "address_line1", "city", "state", "is_primary_address", "`tabDynamic Link`.link_name as customer"],
        filters: [["Dynamic Link", "link_doctype", "=", "Customer"], ["disabled", "=", 0]],
        order_by: "`tabAddress`.is_primary_address desc, `tabAddress`.creation desc",
      }).catch(() => []),
    ]);
    const byName = new Map(addresses.map((a) => [a.name, a]));
    const byCustomer = new Map<string, (typeof addresses)[number]>();
    for (const a of addresses) if (!byCustomer.has(a.customer)) byCustomer.set(a.customer, a);
    return rows.map((r) => {
      const a = (r.customer_primary_address && byName.get(r.customer_primary_address)) || byCustomer.get(r.name);
      const territory = r.territory && !GENERIC_TERRITORY.has(r.territory) ? r.territory : null;
      // + المحافظة (State/Province في العنوان، وإلا الـ Territory لو محافظة) - + the governorate (address State/Province, else a governorate Territory)
      const line = withGovernorate(a ? [a.address_line1, a.city].map((x) => (x ?? "").trim()).filter(Boolean).join(" — ") : "", exactGovernorate(a?.state) ?? exactGovernorate(r.territory));
      return { id: r.name, name: aliasText((r.customer_name || r.name).trim()), phone: r.mobile_no || null, area: territory ?? (a?.city?.trim() || null), address: line || null };
    });
  });
  const known = new Set(base.map((c) => c.id));
  return [...extraCustomers.filter((c) => !known.has(c.id)), ...base];
}

// ===== عملاء خط المندوب بس (نفس قاعدة خطوط الداشبورد، والتعيين بالإيد) - only the rep's route customers =====
// خطه = مش موزع، ومش "أكتر من مندوب / من غير مندوب"، ومندوبه هو (من الفواتير أو التثبيت بالإيد). غير اللي شالهم من قايمته
// و«هيتحذفوا». عمره ما بيشوف عملاء مندوب تاني
// His route = not a distributor, not "several reps / no rep", and his rep id (from invoices or a manual pin). Minus the
// ones he removed and the "to delete" ones. He never sees another rep's customers
// المحذوفين من المندوب و«هيتحذفوا» بيتقروا من الداتابيز في كل طلب (مش من الكاش)، عشان الشيل يبان على طول على كل الموبايلات
// والسيرفرات - the rep-removed and "to delete" ones are read from the DB on every request (not the memo), so a removal
// shows at once on every phone and server instance
const routeMemo = new Map<string, { at: number; value: { ids: Set<string>; list: RepCustomer[] } }>();
export async function routeCustomers(rep: RepConfig): Promise<{ ids: Set<string>; list: RepCustomer[] }> {
  const store = customerStore();
  const [base, pins, removed, states] = await Promise.all([
    routeBase(rep),
    // التثبيت بيتقرا في كل طلب: اللي اتنقل لعملاء المصنع / خط تاني بيختفي على طول - pins read every time: a moved customer leaves at once
    store && !isFactory(rep) ? store.pins().catch(() => null) : Promise.resolve(null),
    store ? store.repRemoved().catch(() => []) : Promise.resolve([]),
    store ? store.list().then((x) => x.states).catch(() => []) : Promise.resolve([]),
  ]);
  // 🏭 المصنع: شيل مندوب لعميل من خطه مش بيشيله من قايمة المصنع - a rep's removal never hides a customer from the factory
  const gone = new Set([...(isFactory(rep) ? [] : removed.map((r) => r.id)), ...states.filter((x) => x.state === "delete").map((x) => x.id)]);
  const list = base.list.filter((c) => !gone.has(c.id) && (pins?.get(c.id) ?? rep.id) === rep.id);
  return { ids: new Set(list.map((c) => c.id)), list };
}
// العنوان + المحافظة (State/Province في العنوان، وإلا الـ Territory لو محافظة) - the address + the governorate
const routeAddress = (r: { addr?: { line1: string; city: string; state: string } | null; address: string | null; territory: string | null }) => {
  const line = r.addr?.line1 ? [r.addr.line1, r.addr.city].filter(Boolean).join(" — ") : r.address;
  return line ? withGovernorate(line, exactGovernorate(r.addr?.state) ?? exactGovernorate(r.territory)) : line;
};
async function routeBase(rep: RepConfig): Promise<{ ids: Set<string>; list: RepCustomer[] }> {
  const hit = routeMemo.get(rep.id);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 60_000) return hit.value;
  const value = await (async () => {
    const { rows } = await customerRows();
    // 🏭 المصنع: كل العملاء (أي خط / منطقة / مندوب) + الموزعين بعلامة "موزع"، الموزعين الأول
    // The factory: every customer (any route / area / rep) + the distributors tagged "موزع", distributors first
    if (isFactory(rep)) {
      const list: RepCustomer[] = rows
        .map((r) => ({ id: r.id, name: r.name, phone: r.mobile, area: r.area, address: routeAddress(r), ...(r.isDistributor ? { distributor: true } : {}), ...(r.isDistributor || routeKeyOf(r) === MOVE_FACTORY ? { own: true } : {}) }))
        .sort((a, b) => Number(!!b.distributor) - Number(!!a.distributor) || Number(!!b.own) - Number(!!a.own) || a.name.localeCompare(b.name, "ar"));
      const known = new Set(list.map((c) => c.id));
      const fresh = extraCustomers.filter((c) => (c as RepCustomer & { rep?: string }).rep === rep.id && !known.has(c.id)).map((c) => ({ ...c, own: true }));
      return { ids: new Set([...fresh, ...list].map((c) => c.id)), list: [...fresh, ...list] };
    }
    const mine = rows.filter((r) => !r.isDistributor && !isMisfit(r) && r.repId === rep.id);
    const list: RepCustomer[] = mine
      .map((r) => ({ id: r.id, name: r.name, phone: r.mobile, area: r.area, address: routeAddress(r) }))
      .sort((a, b) => a.name.localeCompare(b.name, "ar"));
    // اللي اتعملوا من التطبيق ولسه مش في التحميل - created from the app and not loaded yet
    const extra = extraCustomers.filter((c) => (c as RepCustomer & { rep?: string }).rep === rep.id && !mine.some((r) => r.id === c.id));
    return { ids: new Set([...mine.map((r) => r.id), ...extra.map((c) => c.id)]), list: [...extra, ...list] };
  })();
  routeMemo.set(rep.id, { at: Date.now(), value });
  return value;
}
// تغيير في عملاء المندوب: قايمة الخط وكاش الأصناف/العملاء بتاعه بيتمسحوا - a change to the rep's customers: his route
// list and his options cache are dropped
export const forgetRoute = (rep: RepConfig) => {
  routeMemo.delete(rep.id);
  forgetOptions(rep);
};
// عميل اتنقل بين الخطوط: كل المناديب - a customer moved between routes: every rep
export const forgetRoutes = () => appUsers().forEach(forgetRoute);

// عملاء المندوب (آخر 90 يوم، الأحدث الأول) - the rep's customers (last 90 days, newest first)
const recentCache = cached<string[]>(CACHE_MS);
async function recentCustomers(rep: RepConfig): Promise<string[]> {
  return recentCache(rep.warehouse, async () => {
    const since = new Date(Date.parse(`${erpToday()}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);
    const rows = await list<{ name: string; customer: string }>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1], ["posting_date", ">=", since], soldBy(rep)],
      fields: ["name", "customer"],
      group_by: "name",
      order_by: "`tabSales Invoice`.posting_date desc, `tabSales Invoice`.creation desc",
      limit_page_length: 400,
    });
    const out: string[] = [];
    for (const r of rows) if (!out.includes(r.customer)) out.push(r.customer);
    return out;
  });
}

// مناطق عملاء المندوب (الأكتر الأول)، ولو مفيش: المناطق الأكتر عند كل العملاء - his customers' areas, else the most common overall
function areasOf(ids: string[], all: RepCustomer[]): string[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  // الكتابات المختلفة لنفس المنطقة (القاهرة / القاهره) بتتجمع، والأكتر كتابة هي اللي بتظهر
  // Different spellings of one area (القاهرة / القاهره) are merged; the most used spelling is shown
  const count = (list: (RepCustomer | undefined)[]) => {
    const m = new Map<string, { n: number; spell: Map<string, number> }>();
    for (const c of list) {
      const a = c?.area?.replace(/\s+/g, " ").trim();
      if (!a || a.length > 24) continue;
      const key = normName(a).replace(/ه$/, "ة");
      const hit = m.get(key) ?? { n: 0, spell: new Map<string, number>() };
      hit.n += 1;
      hit.spell.set(a, (hit.spell.get(a) ?? 0) + 1);
      m.set(key, hit);
    }
    return Array.from(m.values())
      .sort((x, y) => y.n - x.n)
      .map((v) => Array.from(v.spell).sort((x, y) => y[1] - x[1])[0][0]);
  };
  // الأخيرين الأول، وبعدين باقي عملاء الخط (الأكتر الأول) - the recent ones first, then the rest of the route (most first)
  const mine = count(ids.map((id) => byId.get(id)));
  const keys = new Set(mine.map((a) => normName(a).replace(/ه$/, "ة")));
  return [...mine, ...count(all).filter((a) => !keys.has(normName(a).replace(/ه$/, "ة")))];
}

// ===== كاش الأصناف والعملاء (options) - the options cache =====
// طازة دقيقتين؛ بعدها النسخة القديمة بتترد على طول والجديدة بتتجاب في الخلفية (stale-while-revalidate)، ونسخة في Redis
// عشان السيرفر الجديد (cold start) يرد من غير ما يستنى ERPNext. طلبات ERPNext هنا مهلتها 6 ثواني ومعاها إعادة.
// Fresh for 2 minutes; after that the old copy is answered at once and a new one is fetched in the background
// (stale-while-revalidate), with a copy in Redis so a new server (cold start) answers without waiting on ERPNext.
// ERPNext requests here have a 6 s timeout, with retries.
const OPTIONS_FRESH_MS = 2 * 60_000;
const OPTIONS_TTL_S = 24 * 3600;
// v2 = أكواد الأصناف "name:<الكود الجديد>" (النسخ القديمة بالأكواد القديمة متتقراش) - v2 = "name:<new code>" item keys
const optionsKey = (id: string) => `rep:options:v2:${id}`;
const optionsMem = new Map<string, { at: number; value: RepOptions }>();
const optionsLoading = new Map<string, Promise<RepOptions>>();
const optionsGen = new Map<string, number>(); // بيزيد مع كل مسح، فتحميل قديم ميكتبش فوق - bumped on every drop

// شغل بعد الرد (Vercel waitUntil لو موجود) - work after the response (Vercel waitUntil when available)
function inBackground(task: Promise<unknown>) {
  const quiet = task.catch((e) => console.warn("[rep] background options refresh failed:", e instanceof Error ? e.message : e));
  try {
    const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
    ctx?.waitUntil?.(quiet);
  } catch {}
}

function loadOptions(rep: RepConfig): Promise<RepOptions> {
  const running = optionsLoading.get(rep.id);
  if (running) return running;
  const gen = optionsGen.get(rep.id) ?? 0;
  const started = Date.now();
  const task = withErpTimeout(6000, () => buildOptions(rep))
    .then(async (value) => {
      console.log(`[rep] options for ${rep.id} loaded in ${Date.now() - started}ms`);
      if ((optionsGen.get(rep.id) ?? 0) === gen) {
        optionsMem.set(rep.id, { at: Date.now(), value });
        if (redisSettings()) await redis(["SET", optionsKey(rep.id), JSON.stringify(value), "EX", OPTIONS_TTL_S]).catch(() => {});
      }
      return value;
    })
    .finally(() => optionsLoading.delete(rep.id));
  optionsLoading.set(rep.id, task);
  return task;
}

export async function repOptions(rep: RepConfig): Promise<RepOptions> {
  let hit = optionsMem.get(rep.id);
  if (!hit && redisSettings()) {
    // سيرفر جديد: آخر نسخة من Redis (قديمة = بتتجدد في الخلفية) - a new server: the last copy from Redis
    const raw = await redis<string>(["GET", optionsKey(rep.id)]).catch(() => null);
    if (raw) {
      try {
        const value = JSON.parse(raw) as RepOptions;
        hit = { at: Date.parse(value.loadedAt) || 0, value };
        optionsMem.set(rep.id, hit);
      } catch {}
    }
  }
  // 🏪 «القطاعي لسه متعملش»: متتقالش من نسخة محفوظة، ERPNext بيتسأل كل مرة - "retail isn't set up yet" never comes from a saved copy: ERPNext is asked each time
  // 💼 ونفس الكلام لنقدي المصنع لحد ما طريقة الدفع تتعمل - and the same for the factory's cash until its mode of payment exists
  if (hit?.value.retail?.problem || hit?.value.payTargets?.cash.problem === FACTORY_CASH_MISSING) return loadOptions(rep).catch(() => hit!.value);
  if (hit && !noCache() && Date.now() - hit.at < OPTIONS_FRESH_MS) return hit.value;
  if (hit) {
    inBackground(loadOptions(rep));
    return hit.value;
  }
  return loadOptions(rep);
}

// رصيد العربية اتغير (تحميل / تفريغ اتعتمد): نسخة الأصناف بتتجدد في الطلب الجاي - the van stock changed: refresh next time
export const forgetRepOptions = (rep: RepConfig) => forgetOptions(rep);
function forgetOptions(rep: RepConfig) {
  optionsGen.set(rep.id, (optionsGen.get(rep.id) ?? 0) + 1);
  optionsMem.delete(rep.id);
  if (redisSettings()) redis(["DEL", optionsKey(rep.id)]).catch(() => {});
}

// فاتورة اتسجلت: رصيد العربية في الكاش بيقل على طول، والنسخة بتتعلم قديمة (تتجدد في الطلب الجاي)
// An invoice was saved: the cached van stock drops at once and the copy is marked old (refreshed on the next request)
function optionsSold(rep: RepConfig, items: { code: string; qty: number }[]) {
  const hit = optionsMem.get(rep.id);
  optionsGen.set(rep.id, (optionsGen.get(rep.id) ?? 0) + 1);
  if (!hit) return;
  const sold = new Map<string, number>();
  for (const i of items) sold.set(i.code, (sold.get(i.code) ?? 0) + i.qty);
  const value = { ...hit.value, products: hit.value.products.map((p) => ({ ...p, stock: Math.max(0, p.stock - (sold.get(codeOfKey(p.code)) ?? 0)) })) };
  optionsMem.set(rep.id, { at: 0, value });
  if (redisSettings()) redis(["DEL", optionsKey(rep.id)]).catch(() => {});
}

async function buildOptions(rep: RepConfig): Promise<RepOptions> {
  await loadPriceVersions(); // 🗑️ المنتجات المحذوفة ونسخ الأسعار جاهزة - the deleted products and price versions are ready
  const items = saleCatalog();
  const packetItems = productOfItem();
  const codes = items.map((i) => i.code);
  const [priceMap, stock, route, recentAll, pay, existing, sacks, retail] = await Promise.all([
    prices(codes), vanStock(rep.warehouse, codes), routeCustomers(rep), recentCustomers(rep).catch(() => []), payTargets(rep), existingItems(codes),
    isFactory(rep) ? sackOptions() : undefined,
    // 🏪 لو القطاعي وقع، الرئيسي يفضل شغال - a retail failure never stops the main source
    isFactory(rep)
      ? import("./factory-retail").then((m) => m.retailOptions(erpToday())).catch((e) => {
          console.error("[rep] retail options failed:", e instanceof Error ? e.message : e);
          return { problem: "مش متاح دلوقتي — حدّث الصفحة", products: [], sacks: [] };
        })
      : undefined,
  ]);
  const territories = (await masters().catch(() => ({ territories: [] as { name: string }[] }))).territories.map((t) => t.name).filter((t) => !/^All Territories$/i.test(t));
  const all = route.list;
  // الأخيرين من خطه بس - the recent ones from his route only
  const recent = recentAll.filter((id) => route.ids.has(id));
  await loadPriceVersions(); // 💲 نسخ صفحة الإدارة - the control page's versions
  const version = priceVersionOn(erpToday());
  return {
    rep: {
      id: rep.id, name: rep.name, van: rep.van, discount: discountRules(rep),
      color: (dashboardConfig.customers.repColors as Record<string, string>)[rep.id] ?? "#FF7A00",
      route: isFactory(rep) ? null : dashboardConfig.customers.routes.find((r) => r.repId === rep.id)?.name ?? null,
      ...(isFactory(rep) ? { factory: true, subtitle: FACTORY.subtitle } : {}),
    },
    payTargets: pay,
    today: erpToday(),
    products: items.map((i) => {
      const rate = priceMap.get(i.code)?.rate ?? null;
      return {
        ...i, code: itemKey(i.code), rate, uom: priceMap.get(i.code)?.uom ?? "", stock: Math.max(0, stock.get(i.code) ?? 0),
        // الأصناف اللي مش في sales.products = 0 باكت (كرتونة الفحم المضغوط = 1) - items not in sales.products = 0 packets (the compressed carton = 1)
        packets: packetItems.has(i.code) ? dashboardConfig.sales.packetsPerUnit[i.code] ?? 1 : 0,
        registered: (existing === null || existing.has(i.code)) && ((rate !== null && rate > 0) || (!!version && versionPrice(version, i.code) !== null)),
      };
    }),
    sections: catalogSections(),
    sectionNotes: catalogSectionNotes(),
    ...(sacks ? { sacks } : {}),
    ...(retail ? { retail } : {}),
    customers: all,
    recent: recent.slice(0, app.recentCustomers),
    areas: areasOf(recent, all),
    allAreas: territories,
    customerTypes: [...SEGMENTS],
    quickQty: app.quickQty,
    companyName: app.companyName,
    thanks: app.thanks,
    loadedAt: new Date().toISOString(),
  };
}

// 🛍️ شكاير المصنع: كل الأصناف بسعر القايمة ورصيد كل مخزن (اللي ليه رصيد الأول) - the factory's sacks: every item with its list
// price and each warehouse's stock (in stock first)
async function sackOptions(): Promise<NonNullable<RepOptions["sacks"]>> {
  const cfg = FACTORY.sacks;
  const items = (await sackItems()).filter((i) => !notForSale(i.code));
  const codes = items.map((i) => i.code);
  const { sellUnits, shownUnits, unitPrices, weighedItems } = await import("./factory-retail");
  // ⚖️ اللي ليه سعر كيلو أو طن بيتباع بالوزن كمان، والخشب من مخزن الخامات. لو القراية دي وقعت الشكاير تفضل شغالة
  // Items with a kilo or ton price also sell by weight, wood from the raw store. If this read fails the sacks keep working
  const byWeight = async () => {
    const weighed = (await weighedItems()).filter((i) => !notForSale(i.code));
    const w = weighed.map((i) => i.code);
    if (!w.length) return null;
    const [units, priced, raw, list] = await Promise.all([erpItemUnits(w), unitPrices(w, erpToday()), vanStock(RETAIL.wood.from, w.filter(isWood)), prices(w)]);
    return { weighed, raw, unitsOf: new Map(w.map((code) => [code, shownUnits(sellUnits(code, units, list, priced))])) };
  };
  const [priceMap, stock, weight] = await Promise.all([
    prices(codes), sackStock(codes),
    byWeight().catch((e) => {
      console.error("[rep] weight prices failed:", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  const total = (code: string) => Object.values(stock.get(code) ?? {}).reduce((s, n) => s + Math.max(0, n), 0);
  return {
    warehouses: cfg.warehouses,
    quickQty: cfg.quickQty,
    products: items
      .filter((i) => i.code !== cfg.split.from || total(i.code) > 0) // 🦷 الدرس القديم بيختفي لما يخلص - the old درس goes once it is finished
      .map((i): RepProduct => {
        const stocks = stock.get(i.code) ?? {};
        const ask = cfg.askPrice.includes(i.code);
        const rate = ask ? null : priceMap.get(i.code)?.rate || null;
        return {
          code: itemKey(i.code), name: i.name, group: "sacks", image: null, rate, uom: i.uom, stock: Math.max(0, stocks[cfg.warehouses[0].id] ?? 0), stocks, packets: 0,
          ...(ask || !rate ? { askPrice: true } : {}), ...(cfg.fixedPrice.includes(i.code) ? { fixedPrice: true } : {}),
          ...(weight?.unitsOf.has(i.code) ? { units: weight.unitsOf.get(i.code), section: 1 } : {}),
        };
      })
      .sort((a, b) => total(codeOfKey(b.code)) - total(codeOfKey(a.code)) || a.name.localeCompare(b.name, "ar"))
      .concat(
        (weight?.weighed ?? []).filter((i) => isWood(i.code)).map((i): RepProduct => ({
          code: itemKey(i.code), name: i.name, group: "sacks", image: null, rate: null, uom: i.uom, stock: Math.max(0, weight!.raw.get(i.code) ?? 0), packets: 0, section: 1, units: weight!.unitsOf.get(i.code),
        }))
      ),
  };
}

// حساب العملاء بس («مدينون متنوعون» مش مديونية بيع) - the customers account only (sundry debtors aren't a sales debt)
const debtAccount = async () => (await import("./debt-match")).receivableAccount();
// رصيد العميل (مدين − دائن من GL، موجب = عليه فلوس) - the customer's balance (positive = he owes us)
export async function customerBalance(customer: string): Promise<number> {
  const rows = await list<{ debit: number | null; credit: number | null }>({
    doctype: "GL Entry",
    filters: [["party_type", "=", "Customer"], ["party", "=", customer], ["account", "=", await debtAccount()], ["is_cancelled", "=", 0], ["company", "=", app.company]],
    fields: ["sum(debit) as debit", "sum(credit) as credit"],
  });
  return money(num(rows[0]?.debit) - num(rows[0]?.credit));
}

// ===== عميل جديد - a new customer =====
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latinDigits = (t: string) => t.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const normName = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "").toLowerCase();
// موبايل مصري: 01 + (0 / 1 / 2 / 5) + 8 أرقام - an Egyptian mobile: 01 + (0/1/2/5) + 8 digits
export const EG_MOBILE = /^01[0125]\d{8}$/;
const normPhone = (t: string | null | undefined) => {
  const d = latinDigits(t ?? "").replace(/\D/g, "");
  return d.startsWith("20") && d.length === 12 ? `0${d.slice(2)}` : d;
};

const groupsCache = cached<{ groups: Set<string>; territories: { name: string; key: string }[] }>(60 * 60_000);
async function masters() {
  return groupsCache("all", async () => {
    const [groups, territories] = await Promise.all([
      list<{ name: string }>({ doctype: "Customer Group", fields: ["name"], filters: [["is_group", "=", 0]] }),
      list<{ name: string }>({ doctype: "Territory", fields: ["name"], filters: [["is_group", "=", 0]] }),
    ]);
    return { groups: new Set(groups.map((g) => g.name)), territories: territories.map((t) => ({ name: t.name, key: normName(t.name) })) };
  });
}

// عميل جديد: Customer + Address مربوط بيه (المنطقة، التفاصيل، الموبايل، ولينك GPS). نفس الاسم أو نفس الموبايل = موجود
// A new customer: Customer + a linked Address (area, details, phone, a GPS link). Same name or same mobile = exists
export async function createCustomer(raw: Partial<RepNewCustomer>, rep: RepConfig): Promise<{ customer: RepCustomer; warning: string | null }> {
  const name = clean(raw.name, 120);
  const phone = normPhone(clean(raw.phone, 20));
  const area = clean(raw.area, 60);
  const detail = clean(raw.address, 140);
  // جملة / قطاعي (بيقبل "🏪 جملة" كمان) - wholesale / retail (accepts "🏪 جملة" too)
  const seg: (typeof SEGMENTS)[number] = typeof raw.type === "string" && raw.type.includes("جملة") ? "جملة" : "قطاعي";
  if (name.length < 2) throw new RepError("اكتب اسم العميل / المحل");
  if (phone && !EG_MOBILE.test(phone)) throw new RepError("رقم الموبايل لازم يبقى 11 رقم ويبدأ بـ 010 / 011 / 012 / 015");
  if (!area) throw new RepError("اكتب المنطقة / المدينة");
  const factory = isFactory(rep);
  if (!detail && !factory) throw new RepError("اكتب العنوان بالتفصيل (الشارع / علامة مميزة)");
  // 📍 من غير لوكيشن GPS دقيق مفيش تسجيل - no accurate GPS point = not saved
  const { gpsOrThrow, nearCustomers } = await import("./rep-location");
  const { confirmNewCustomer, dropReservation, reserveNewCustomer } = await import("./new-customers");
  // 🏭 المصنع: اللوكيشن اختياري، والعميل بيتسجل من غير طلب تأكيد - the factory: the location is optional and there is no approval request
  const gps = factory && !raw.gps ? null : gpsOrThrow(raw.gps);

  // موجود؟ نفس الاسم + (نفس المنطقة أو نفس الموبايل) = نفس العميل (نفس قاعدة "أسماء متكررة")؛ نفس الاسم في منطقة تانية
  // وبموبايل تاني = محل تاني. Exists? Same name + (same area or same mobile) = the same customer (the duplicates rule)
  const { rows: allRows } = await customerRows();
  const areaKey = normalizeArabic(area);
  const twin = allRows.find(
    (r) => normalizeArabic(r.name.replace(/\s+-\s+\S.*$/, "")) === normalizeArabic(name) && ((areaKey && r.areaKey === areaKey) || (phone && normPhone(r.mobile) === phone))
  );
  if (twin) {
    const mine = (await routeCustomers(rep)).ids.has(twin.id);
    const existing: RepCustomer = { id: twin.id, name: twin.name, phone: twin.mobile, area: twin.area, address: twin.address };
    throw new RepError(`العميل ده موجود${mine ? "" : " (على خط تاني — كلّم الإدارة)"}: ${twin.name}${twin.area ? ` — ${twin.area}` : ""}`, 409, mine ? { customer: existing } : {});
  }

  const { groups, territories } = await masters().catch(() => ({ groups: new Set<string>(), territories: [] as { name: string; key: string }[] }));
  // المنطقة: Territory موجودة (بعد التوحيد)، وإلا بتتعمل جديدة (leaf) - the area: an existing Territory, else a new leaf one
  let territory = territories.find((t) => t.key === normName(area))?.name ?? null;
  let territoryWarning: string | null = null;
  if (!territory) {
    try {
      territory = (await ensureAreaTerritory(area)).name || null;
    } catch (error) {
      territoryWarning = `المنطقة «${area}» ما اتعملتش في ERPNext: ${error instanceof Error ? error.message.replace(/^ERPNext [^:]+: /, "") : error}`;
      console.error("[rep] territory failed:", territoryWarning);
    }
    if (!territory) territory = app.territory || null;
  }
  const group = (factory && groups.has(FACTORY.customerGroup) ? FACTORY.customerGroup : null) ?? segmentGroup(seg, groups) ?? (app.customerGroup && groups.has(app.customerGroup) ? app.customerGroup : null);
  const doc: Record<string, unknown> = {
    customer_name: name,
    customer_type: "Individual",
    customer_details: [`نوع العميل: ${seg}`, `من تطبيق المناديب — ${rep.name} (${rep.van})`, gps && locationLine(gps, rep.name), !factory && statusLine("pending")].filter(Boolean).join("\n"),
  };
  if (phone) doc.mobile_no = phone;
  if (group) doc.customer_group = group;
  if (territory) doc.territory = territory;
  const auth = salesErpAuth();
  // 🆕 طلب التأكيد بيتحجز الأول: لو قاعدة البيانات واقعة مفيش عميل بيتعمل من غير ما الإدارة تعرف - the approval request is
  // reserved first: with the database down, no customer is created behind the office's back
  const ticket = factory || !gps ? null : await reserveNewCustomer({ name, phone: phone || null, area, address: detail, type: seg, repId: rep.id, repName: rep.name, gps, near: await nearCustomers(gps) }).catch((e) => {
    console.error("[rep] new-customer request failed:", e instanceof Error ? e.message : e);
    throw new RepError("تسجيل العميل مش متاح دلوقتي — جرّب تاني بعد دقيقة", 503);
  });
  let data: { name: string; customer_name: string };
  try {
    ({ data } = await erpPostAs<{ data: { name: string; customer_name: string } }>(auth, "/api/resource/Customer", doc));
  } catch (error) {
    // ERPNext رد ورفض = الحجز بيتشال؛ مش بيرد = ممكن يكون اتعمل، فبيتراجع بعدين - refused = drop it; no answer = he may exist, checked later
    if (ticket !== null && !erpDown(error)) await dropReservation(ticket).catch(() => {});
    throw error;
  }
  if (ticket !== null)
    await confirmNewCustomer(ticket, data.name).catch(async (e) => {
      console.error("[rep] new-customer link failed:", e instanceof Error ? e.message : e);
      await confirmNewCustomer(ticket, data.name).catch(() => {});
    });

  // العنوان (لو فشل العميل بيفضل، والمندوب بيعرف) - the address (if it fails the customer stays and the rep is told)
  let warning: string | null = territoryWarning;
  try {
    await erpPostAs(auth, "/api/resource/Address", {
      address_title: name,
      address_type: "Billing",
      address_line1: detail || area,
      ...(gps ? { address_line2: `GPS: https://maps.google.com/?q=${gps.lat.toFixed(6)},${gps.lng.toFixed(6)}` } : {}),
      city: area,
      country: app.country,
      phone: phone || undefined,
      is_primary_address: 1,
      is_shipping_address: 1,
      links: [{ link_doctype: "Customer", link_name: data.name }],
    });
  } catch (error) {
    warning = `العميل اتسجل بس العنوان ما اتسجلش: ${error instanceof Error ? error.message.replace(/^ERPNext [^:]+: /, "") : error}`;
    console.error("[rep] address failed:", warning);
  }
  const created: RepCustomer = { id: data.name, name: data.customer_name || name, phone: phone || null, area: territory ?? area, address: detail ? `${detail} — ${area}` : area, ...(factory ? { own: true } : {}) };
  extraCustomers = [{ ...created, rep: rep.id } as RepCustomer, ...extraCustomers];
  // على خطه: تثبيت بالإيد (زي النقل من الداشبورد) - on his route: a manual pin (like a move from the dashboard)
  const store = customerStore();
  if (store) {
    await store.pin(data.name, factory ? MOVE_FACTORY : rep.id, actorOf(rep)).catch((e) => console.error("[rep] pin failed:", e));
    await store.log([{ route: factory ? MOVE_FACTORY : rep.id, customerId: data.name, action: factory ? "➕ عميل جديد (من المصنع)" : "➕ عميل جديد (من المندوب)", detail: [name, phone, area, detail].filter(Boolean).join(" · "), by: actorOf(rep) }]).catch(() => {});
  }
  invalidateCustomers();
  forgetRoute(rep);
  return { customer: created, warning };
}

// ===== ✏️ تعديل عميل من التطبيق (الاسم / الموبايل / المنطقة / المحافظة / العنوان) — بيتكتب في ERPNext زي تعديل الداشبورد =====
// Editing a customer from the app: written to ERPNext the same way as a dashboard edit (and failures show in its review)
export async function editCustomer(rep: RepConfig, id: string, raw: Record<string, unknown>): Promise<{ customer: RepCustomer; error: string | null; res: CustomerResult | undefined; by: string }> {
  const route = await routeCustomers(rep);
  if (!route.ids.has(id)) throw new RepError("العميل ده مش على خطك", 403);
  // 🏭 المصنع بيعدّل عملاءه بس، مش عملاء المناديب - the factory edits its own customers only, never a rep's
  if (isFactory(rep) && !route.list.some((c) => c.id === id && c.own)) throw new RepError("العميل ده على خط مندوب — التعديل من الإدارة أو المندوب", 403);
  const store = customerStore();
  if (!store) throw new RepError("التعديل مش متاح دلوقتي (DATABASE_URL)", 503);
  const fields: Record<string, string> = {};
  if (typeof raw.name === "string") {
    const n = clean(raw.name, 120);
    if (n.length < 2) throw new RepError("اكتب اسم العميل");
    fields.name = n;
  }
  if (typeof raw.phone === "string") {
    const p = normPhone(clean(raw.phone, 20));
    if (p && !EG_MOBILE.test(p)) throw new RepError("رقم الموبايل لازم يبقى 11 رقم ويبدأ بـ 010 / 011 / 012 / 015");
    fields.mobile = p;
  }
  if (typeof raw.area === "string" && clean(raw.area, 60)) fields.area = clean(raw.area, 60);
  if (typeof raw.address === "string" && clean(raw.address, 140)) fields.address = clean(raw.address, 140);
  if (typeof raw.governorate === "string" && raw.governorate.trim()) {
    const g = exactGovernorate(raw.governorate);
    if (!g) throw new RepError("اختار المحافظة من القايمة");
    fields.governorate = g;
  }
  if (Object.keys(fields).length === 0) throw new RepError("مفيش تعديل");
  const by = actorOf(rep);
  await store.setDraft(id, fields, by);
  await store.log([{ route: isFactory(rep) ? MOVE_FACTORY : rep.id, customerId: id, action: isFactory(rep) ? "✏️ تعديل (من المصنع)" : "✏️ تعديل (من المندوب)", detail: Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join(" · "), by }]).catch(() => {});
  const run = await syncCustomers({ ids: [id], by, limit: 1 });
  const res = run.results.find((r) => r.id === id);
  forgetRoute(rep);
  const before = route.list.find((c) => c.id === id);
  const customer: RepCustomer = {
    id,
    name: fields.name ?? before?.name ?? id,
    phone: fields.mobile !== undefined ? fields.mobile || null : before?.phone ?? null,
    area: fields.area ?? before?.area ?? null,
    address: fields.address ? `${fields.address}${(fields.area ?? before?.area) ? ` — ${fields.area ?? before?.area}` : ""}` : before?.address ?? null,
    ...(before?.own ? { own: true } : {}),
    ...(before?.distributor ? { distributor: true } : {}),
  };
  return { customer, error: res?.errors.length ? res.errors.join(" · ") : null, res, by };
}

// ↶ رجّع عميل كان متشال من قايمته بالطريقة القديمة (قبل نقل عملاء المصنع) - restore a customer hidden the old way (before moving to
// the factory). الشيل دلوقتي في lib/customer-moves.ts - removals now live in lib/customer-moves.ts
export async function restoreCustomer(rep: RepConfig, id: string): Promise<RepCustomer | null> {
  const store = customerStore();
  if (!store) throw new RepError("مش متاح دلوقتي (DATABASE_URL)", 503);
  const entry = (await store.repRemoved()).find((r) => r.id === id);
  if (!entry) return (await routeCustomers(rep)).list.find((c) => c.id === id) ?? null;
  if (entry.rep !== rep.id) throw new RepError("العميل ده مش على خطك", 403);
  const by = `المندوب ${rep.name}`;
  await store.repUnremove([id]);
  await store.log([{ route: rep.id, customerId: id, action: "↶ رجّعه لقايمته (المندوب)", detail: "", by }]).catch(() => {});
  forgetRoute(rep);
  return (await routeCustomers(rep)).list.find((c) => c.id === id) ?? null;
}

// عنوان العميل للفاتورة - the customer's address for the receipt
async function addressOf(customer: string): Promise<string | null> {
  const c = (await customers().catch(() => [] as RepCustomer[])).find((x) => x.id === customer);
  return c?.address ?? c?.area ?? null;
}

// ===== طرق الدفع - payment methods =====
// كل Mode of Payment شغال وحسابه الافتراضي في الشركة (كاش 10 دقايق) - every enabled Mode of Payment and its company
// default account (10 min cache)
type ModeRow = { name: string; default_account: string | null; company: string | null };
// طريقة دفع خزنة المصنع لسه متعملتش: 15 ثانية بس، عشان تتشاف أول ما تتعمل - the factory box's mode is missing: 15 s only, so it's seen as soon as it exists
const modesCache = cached<{ modes: ModeRow[]; accounts: Map<string, string>; holdings: Set<string> }>(10 * 60_000, (v) => (v.modes.some((m) => m.name === FACTORY.modeOfPayment) ? 10 * 60_000 : 15_000));
// رقم المحفظة من حسابها، أو من حساب «تحت التأكيد» بتاعها - a wallet's number from its account, or from its holding account
export const walletNumberOf = (setup: { accounts: Map<string, string> } | null, account: string | null | undefined): string | undefined =>
  account ? (setup ? Array.from(setup.accounts).find(([, n]) => n === account)?.[0] : undefined) ?? walletOfHolding(account) ?? undefined : undefined;

export async function paymentSetup() {
  await loadPriceVersions(); // 📱 أرقام المحافظ اللي الأدمن كتبها - the wallet numbers the admin wrote
  return modesCache("all", async () => {
    const numbers = dashboardConfig.wallets.accounts.map((a) => a.accountNumber);
    const [modes, accounts, holdings] = await Promise.all([
      list<ModeRow>({
        doctype: "Mode of Payment",
        fields: ["name", "`tabMode of Payment Account`.default_account as default_account", "`tabMode of Payment Account`.company as company"],
        filters: [["enabled", "=", 1]],
      }),
      list<{ name: string; account_number: string }>({
        doctype: "Account",
        fields: ["name", "account_number"],
        filters: [["company", "=", app.company], ["account_number", "in", numbers]],
      }),
      // 📥 حسابات «تحت التأكيد» الموجودة فعلا - the holding accounts that really exist
      holdingAccounts().length
        ? list<{ name: string }>({ doctype: "Account", fields: ["name"], filters: [["company", "=", app.company], ["name", "in", holdingAccounts()], ["disabled", "=", 0]] })
        : Promise.resolve([]),
    ]);
    return { modes, accounts: new Map(accounts.map((a) => [String(a.account_number), a.name])), holdings: new Set(holdings.map((h) => h.name)) };
  });
}

// المحافظ والحسابات اللي المندوب يقدر يستلم عليها، وكل واحدة ليه لأ لو فيها مشكلة
// The wallets / accounts a rep can be paid into, each with why not when something is missing
export async function payTargets(rep: RepConfig): Promise<RepPayTargets> {
  const { modes, accounts, holdings } = await paymentSetup();
  const enabled = new Set(modes.map((m) => m.name));
  const accountOf = (mode: string) => modes.find((m) => m.name === mode && m.company === app.company)?.default_account ?? null;
  const modeFor = (account: string) => modes.find((m) => m.company === app.company && m.default_account === account)?.name ?? null;

  const cashMode = rep.modeOfPayment || app.modeOfPayment;
  const cashAccount = rep.cashAccount || accountOf(cashMode);
  // 🔒 نقدي المندوب عمره ما يدخل الخزينة الرئيسية (المصنع بس بيستلم فيها) - a rep's cash never goes into the main treasury
  // 🔒 ولا حتى المصنع: الخزينة الرئيسية مقفولة على التطبيقات (التوريد بس) - not even the factory: the main treasury is closed to the apps
  const mainAccount = accountOf(app.modeOfPayment) ?? mainTreasuryAccount();
  const intoMain = !!cashAccount && (cashAccount === mainAccount || cashAccount === mainTreasuryAccount());
  const cash: RepPayTarget = {
    id: "rep",
    label: cashMode,
    mode: enabled.has(cashMode) ? cashMode : null,
    account: cashAccount,
    problem: isFactory(rep) && (!enabled.has(cashMode) || !cashAccount)
      ? FACTORY_CASH_MISSING
      : intoMain
      ? isFactory(rep)
        ? FACTORY_CASH_REFUSED
        : MAIN_REFUSED
      : !enabled.has(cashMode)
      ? `طريقة الدفع "${cashMode}" مش موجودة أو متقفلة في ERPNext`
      : !cashAccount
        ? `طريقة الدفع "${cashMode}" ملهاش Default Account لشركة ${app.company}`
        : null,
  };
  // 📥 الفلوس بتدخل «تحت التأكيد - المحفظة» (مش المحفظة) لحد ما الإدارة تأكد - the money goes into the wallet's holding
  // account (not the wallet) until the office confirms it
  const wallet = (a: (typeof dashboardConfig.wallets.accounts)[number]): RepPayTarget => {
    const walletAccount = accounts.get(a.accountNumber) ?? null;
    const mode = walletAccount ? modeFor(walletAccount) : null;
    const holding = holdingOf(a.accountNumber);
    const account = holding && holdings.has(holding) ? holding : null;
    return {
      id: a.accountNumber,
      label: a.label,
      numbers: walletPhones(a.accountNumber),
      ...(a.opensOn ? { opensOn: a.opensOn } : {}),
      mode,
      account,
      problem: !walletAccount
        ? `الحساب ${a.accountNumber} (${a.label}) مش موجود في ERPNext`
        : !mode
          ? `مفيش Mode of Payment حسابه الافتراضي "${walletAccount}" لشركة ${app.company}`
          : !account
            ? `حساب «تحت التأكيد» بتاع ${a.label} مش موجود في ERPNext`
            : lockOn(a.opensOn), // 🔒 السيرفر بيرفض قبل يوم البداية - the server refuses before the start day
    };
  };
  const all = dashboardConfig.wallets.accounts;
  // انستاباي = الحساب اللي في sales.repApp.instapayAccount بس - InstaPay = only the account in sales.repApp.instapayAccount
  const insta = all.find((a) => a.kind === "bank" && a.accountNumber === app.instapayAccount);
  const instapay: RepPayTarget[] = insta
    ? [wallet(insta)]
    : [{ id: app.instapayAccount, label: "انستاباي", mode: null, account: null, problem: `حساب انستاباي ${app.instapayAccount} مش في wallets.accounts` }];
  return { cash, vodafone: all.filter((a) => a.kind === "cash").map(wallet), instapay };
}

const isFactoryBox = (account: string | null | undefined) => !!account && account === FACTORY.cashAccount;
export const MAIN_REFUSED = "🔒 خزنة المندوب مش متظبطة: النقدي كان هيدخل الخزينة الرئيسية — مينفعش. كلّم الإدارة";
export const FACTORY_CASH_MISSING = `🔒 النقدي مستني طريقة الدفع «${FACTORY.modeOfPayment}» تتعمل في ERPNext — لحد ما تتعمل: فودافون كاش / انستاباي / آجل`;
export const FACTORY_CASH_REFUSED = "🔒 النقدي مش بيتسجل من التطبيق على الخزينة الرئيسية — سجّله فودافون كاش / انستاباي / آجل، أو من ERPNext";
// آخر حماية قبل أي Payment Entry: نقدي مندوب ← الخزينة الرئيسية = مرفوض (المصنع بس). المحافظ وانستاباي ليهم حساباتهم
// The last check before any Payment Entry: a rep's money into the main treasury = refused (the factory only)
export async function assertNotMainTreasury(rep: RepConfig, account: string | null | undefined): Promise<void> {
  if (!account) return;
  const { modes } = await paymentSetup();
  const main = modes.find((m) => m.name === app.modeOfPayment && m.company === app.company)?.default_account ?? null;
  if ((main && account === main) || account === mainTreasuryAccount()) throw new RepError(isFactory(rep) ? FACTORY_CASH_REFUSED : MAIN_REFUSED, 400);
}

export const METHOD_LABEL: Record<RepPayMethod, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي" };
// علامة Payment Entry اتعملت من تأكيد تحويل آجل (approveTransfer) - the marker of a PE made by confirming a later transfer
export const TRANSFER_MARK = /\[rep-transfer:\d+:\d+\]/;

// المحفظة / الحساب اللي اتختار، ولو فيه مشكلة رسالة واضحة باسمه - the chosen target, or a clear error naming it
async function chosenTarget(rep: RepConfig, methodRaw: unknown, targetRaw: unknown): Promise<{ method: RepPayMethod; target: RepPayTarget }> {
  const method: RepPayMethod = methodRaw === "vodafone" || methodRaw === "instapay" ? methodRaw : "cash";
  const targets = await payTargets(rep);
  // انستاباي: حساب واحد بس، أيًا كان اللي اتبعت (فواتير قديمة في الطابور كمان) - InstaPay: the one account, whatever was sent
  const target = method === "cash" ? targets.cash : method === "instapay" ? targets.instapay[0] : targets[method].find((t) => t.id === targetRaw);
  if (!target) throw new RepError(method === "vodafone" ? "اختار محفظة فودافون كاش" : "اختار حساب انستاباي");
  if (target.problem) throw new RepError(`مينفعش تستلم على "${target.label}": ${target.problem}`, 400, { payProblem: target.problem });
  return { method, target };
}

// Payment Entry جديدة (Receive) على فاتورة بالـ Mode of Payment والحساب بتوع المحفظة، بيوزر المناديب (القفل الصلب بيسمح
// بإنشاء جديد بس — مفيش إلغاء / مسح / amend). بترجع اسمها
// A NEW Payment Entry (Receive) against an invoice with the wallet's Mode of Payment and account, as the reps' ERPNext user
// (the hard guard allows creating only — no cancel / delete / amend). Returns its name
// 🔁 ERPNext مشغول مؤقتًا (deadlock / lock timeout / 5xx / مردش): بيتعاد. غير كده (رفض حقيقي) = مفيش إعادة
// ERPNext busy for a moment (deadlock / lock timeout / 5xx / no answer): retried. Anything else (a real refusal) = no retry
export function erpTransient(error: unknown): boolean {
  if (error instanceof ErpUnavailableError) return true;
  const m = error instanceof Error ? error.message : String(error);
  return /QueryDeadlock|Deadlock found|Lock wait timeout|LockTimeout|QueryTimeout|TimestampMismatch|Document has been modified|HTTP (429|5\d\d)|request failed|no answer|not JSON/i.test(m);
}
const PAY_BACKOFF_MS = [500, 1200, 2500, 4000]; // 5 محاولات - 5 attempts
// 🔑 علامة الدفعة في الملاحظات: الإعادة بتدور عليها الأول، فعمرها ما تعمل دفعتين - the payment's marker in its remarks: a retry
// looks for it first, so it never makes two payments
export const payMarker = (invoice: string, part: number) => `[rep-pay:${invoice}#${part}]`;

export async function paymentForInvoice(
  auth: string,
  p: { invoice: string; amount: number; target: RepPayTarget; ref: string; remarks: string; date: string; marker?: string; deadlineMs?: number }
): Promise<string> {
  if (!p.marker) return postPaymentOnce(auth, p);
  const remarks = p.remarks.includes(p.marker) ? p.remarks : `${p.remarks} ${p.marker}`;
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await postPaymentOnce(auth, { ...p, remarks });
    } catch (error) {
      const wait = PAY_BACKOFF_MS[attempt];
      const late = Date.now() - started + (wait ?? 0) > (p.deadlineMs ?? 15_000);
      if (!erpTransient(error) || wait === undefined || late) throw error;
      console.warn(`[rep] payment ${p.marker} busy (${error instanceof Error ? error.message.slice(0, 120) : error}) — retry ${attempt + 1}`);
      await new Promise((r) => setTimeout(r, wait + Math.floor(Math.random() * 400)));
      // الرد ضاع بس اتسجلت؟ - saved though the reply got lost?
      const found = await paymentAlreadyMade(auth, p.invoice, p.target.account, p.amount, p.marker).catch(() => null);
      if (found) return found;
    }
  }
}
// اتسجلت قبل كده؟ بالعلامة، أو دفعة على نفس الفاتورة بنفس الحساب والمبلغ (مش بتعتمد على الملاحظات لوحدها)
// Already made? By the marker, or a payment on the same invoice to the same account for the same amount (not remarks alone)
export async function paymentAlreadyMade(auth: string, invoice: string, account: string | null, amount: number, marker: string): Promise<string | null> {
  const { message } = await erpPostAs<{ message: { name: string; remarks: string | null; paid_to: string; amount: number }[] }>(auth, "/api/method/frappe.client.get_list", {
    doctype: "Payment Entry",
    filters: [["docstatus", "!=", 2], ["Payment Entry Reference", "reference_name", "=", invoice]],
    fields: ["name", "remarks", "paid_to", "`tabPayment Entry Reference`.allocated_amount as amount"],
    limit_page_length: 0,
  }, true);
  const rows = message ?? [];
  return (rows.find((r) => String(r.remarks ?? "").includes(marker)) ?? rows.find((r) => r.paid_to === account && Math.abs(num(r.amount) - amount) < 0.01))?.name ?? null;
}
async function postPaymentOnce(
  auth: string,
  p: { invoice: string; amount: number; target: RepPayTarget; ref: string; remarks: string; date: string; marker?: string }
): Promise<string> {
  const { message: pe } = await erpPostAs<{ message: Record<string, unknown> }>(
    auth,
    "/api/method/erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry",
    { dt: "Sales Invoice", dn: p.invoice, party_amount: p.amount }
  );
  pe.mode_of_payment = p.target.mode;
  pe.paid_to = p.target.account;
  pe.paid_amount = p.amount;
  pe.received_amount = p.amount;
  pe.reference_no = p.ref || p.invoice;
  // 📅 أي دفعة على فاتورة بتاريخ يوم الفاتورة (date إجباري عشان مفيش طريق ينساه ويسجّل على النهارده) - any payment on an invoice
  // carries the invoice's day (date is required, so no path can forget it and post on today)
  pe.posting_date = p.date;
  pe.reference_date = p.date;
  // 🛍️ فاتورة شكاير: مركز تكلفة وفرع مصنع الإنتاج زي الفاتورة - a sack invoice: the production cost center and branch, like the invoice
  const sackSide = pe.cost_center === FACTORY.sacks.costCenter;
  pe.cost_center = sackSide ? FACTORY.sacks.costCenter : app.costCenter;
  pe.branch = sackSide ? FACTORY.sacks.branch : app.branch;
  pe.remarks = p.remarks;
  // من غيرها ERPNext بيكتب ملاحظته ويمسح العلامة - without it ERPNext writes its own remark and drops the marker
  if (p.marker) pe.custom_remarks = 1;
  pe.references = ((pe.references as Record<string, unknown>[]) ?? []).map((r) => ({ ...r, allocated_amount: p.amount }));
  pe.docstatus = 1;
  const { data } = await erpPostAs<{ data: Record<string, unknown> }>(auth, `/api/resource/${encodeURIComponent("Payment Entry")}`, pe);
  return String(data?.name ?? "");
}

// ===== الفاتورة - the invoice =====
const REF = (uuid: string) => `[rep-app:${uuid}]`;

// الفاتورة دي اتعملت قبل كده (الطابور بعتها تاني بعد timeout)؟ - was this invoice already made (a queue retry after a timeout)?
async function invoiceByUuid(uuid: string): Promise<string | null> {
  const rows = await listAs<{ name: string }>({
    doctype: "Sales Invoice",
    filters: [["remarks", "like", `%${REF(uuid)}%`], ["docstatus", "!=", 2]],
    fields: ["name"],
    limit_page_length: 1,
  });
  return rows[0]?.name ?? null;
}

// حارس التكرار: نفس المندوب + العميل + الأصناف + الإجمالي خلال duplicateMinutes - the duplicate guard
const memoryRecent = new Map<string, { name: string; until: number }>();
const dupKey = (rep: RepConfig, customer: string, items: { code: string; qty: number }[], total: number) =>
  `elsafwa:rep:dup:${rep.id}|${customer}|${[...items].sort((a, b) => a.code.localeCompare(b.code)).map((i) => `${i.code}x${i.qty}`).join(",")}|${total}`;
async function recentDuplicate(key: string): Promise<string | null> {
  if (redisSettings()) {
    try {
      return await redis<string>(["GET", key]);
    } catch {
      // الذاكرة - memory
    }
  }
  const hit = memoryRecent.get(key);
  return hit && hit.until > Date.now() ? hit.name : null;
}
async function rememberInvoice(key: string, name: string) {
  const seconds = app.duplicateMinutes * 60;
  memoryRecent.set(key, { name, until: Date.now() + seconds * 1000 });
  if (redisSettings()) {
    try {
      await redis(["SET", key, name, "EX", seconds]);
    } catch {
      // الذاكرة كفاية - memory is enough
    }
  }
}

type CleanItem = { code: string; qty: number; unit?: SaleUnit; sacks?: number }; // sacks = عدد الشكاير في سطر الوزن - a weight line's sack count
const lineKey = (it: CleanItem) => unitKey(it.code, it.unit);
function cleanItems(raw: unknown): CleanItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RepError("اختار صنف واحد على الأقل");
  const merged = new Map<string, CleanItem>();
  for (const it of raw.slice(0, 60)) {
    const code = typeof it?.code === "string" ? codeOfKey(it.code) : "";
    const qty = Number(it?.qty);
    const unit = typeof it?.unit === "string" && it.unit in UNIT_LABEL ? (it.unit as SaleUnit) : undefined;
    if (it?.unit && !unit) throw new RepError("وحدة البيع غلط");
    if (!code || !qtyOk(qty, unit)) throw new RepError("كمية مش مظبوطة");
    const sacks = isWeight(unit) && it?.sacks !== undefined ? Number(it.sacks) : 0;
    if (sacks && !(Number.isInteger(sacks) && sacks > 0 && sacks <= MAX_SACKS)) throw new RepError("عدد الشكاير مش مظبوط");
    const line: CleanItem = { code, qty, ...(unit ? { unit } : {}) };
    const was = merged.get(lineKey(line));
    const count = (was?.sacks ?? 0) + sacks;
    merged.set(lineKey(line), { ...line, qty: round6((was?.qty ?? 0) + qty), ...(count ? { sacks: count } : {}) });
  }
  return Array.from(merged.values());
}

// الخصم للمندوب: من غير حد — أي مبلغ لحد إجمالي الفاتورة (الإجمالي عمره ما يبقى بالسالب). maxPercent / maxAmount
// بيتبعتوا 100% وحد كبير عشان النسخ القديمة من التطبيق اللي لسه بتشيكهم متقفش
// The rep's discount: no limit — any amount up to the invoice total (never below 0). maxPercent / maxAmount are sent as
// 100% and a huge number so older copies of the app that still check them never block
export function discountRules(rep: RepConfig) {
  return {
    enabled: rep.discount?.enabled ?? app.discount.enabled,
    maxPercent: 100,
    maxAmount: 1_000_000_000,
    reasons: app.discount.reasons,
    managerApproval: false,
  };
}

// 🛍️ سعر كل سطر شكاير: اللي المصنع كتبه (لو الصنف بيسمح)، وإلا سعر القايمة. المتغيّر بيتسجل - each sack line's price: the typed one (when the
// item allows it), else the list price. Changed ones are recorded
function priceSacks(items: { code: string; qty: number }[], raw: RepInvoiceRequest["items"], list: Map<string, { rate: number }>, known: Map<string, { name: string }>) {
  const { askPrice, fixedPrice } = FACTORY.sacks;
  const typed = new Map(raw.filter((i) => i.rate !== undefined && i.rate !== null).map((i) => [codeOfKey(i.code), money(num(i.rate))]));
  const changed: string[] = [];
  const rated = items.map((it) => {
    const name = known.get(it.code)!.name;
    const base = askPrice.includes(it.code) ? null : list.get(it.code)?.rate || null;
    const own = typed.get(it.code);
    if (own !== undefined && !(own > 0 && own <= 100_000)) throw new RepError(`${name}: السعر المكتوب مش مظبوط`);
    if (own !== undefined && base !== null && Math.abs(own - base) > 0.004) {
      if (fixedPrice.includes(it.code)) throw new RepError(`${name}: سعره ثابت ومينفعش يتغيّر من هنا`, 403);
      changed.push(`${name} ${base} ← ${own}`);
    }
    const rate = own ?? base;
    if (rate === null) throw new RepError(`${name}: اكتب سعر الشيكارة`);
    return { ...it, rate };
  });
  const t = sackTotals(rated);
  return { lines: t.lines.map((l) => ({ id: itemKey(l.code), price: l.rate })), total: t.total, changed };
}

// 🏪 أسعار فاتورة باكتات القطاعي = أسعار المصنع (شرايح الباكت)، والكيس بسعر «كيس» من نفس القايمة
// A retail packets invoice's prices = the factory's packet tiers, and a bag at the same list's «كيس» price
async function priceRetail(items: CleanItem[], known: Map<string, { name: string }>, list: Map<string, { rate: number }>, date: string) {
  const { bagProblem, bagPrices, retailProblem } = await import("./factory-retail");
  const problem = await retailProblem();
  if (problem) throw new RepError(problem);
  const bagCodes = items.filter((i) => i.unit).map((i) => i.code);
  const [bags, units] = bagCodes.length ? await Promise.all([bagPrices(bagCodes, date), erpItemUnits(bagCodes)]) : [new Map<string, number>(), null];
  const t = priceRetailCart(
    items.map((it) => {
      const name = `${known.get(it.code)!.name}${it.unit ? " (كيس)" : ""}`;
      const bad = it.unit && units ? bagProblem(it.code, units) : null;
      if (bad) throw new RepError(`${name}: ${bad}`);
      const erp = list.get(it.code)?.rate ?? null;
      return { key: it.unit ? bagKey(itemKey(it.code)) : itemKey(it.code), name, qty: it.qty, rate: it.unit ? bags.get(it.code) ?? null : erp };
    }),
    false, date
  );
  const missing = t.lines.find((l) => !(l.rate > 0));
  if (missing) {
    forgetOptions(FACTORY); // التطبيق ياخد نسخة جديدة - the app gets a fresh copy
    throw new RepError(`${missing.name}: ${NO_PRICE}`, 409, { reload: true });
  }
  return { rates: new Map(items.map((it, i) => [lineKey(it), t.lines[i].rate])), total: t.total };
}
// ⚖️ فاتورة شكاير القطاعي، وأي فاتورة رئيسي فيها أصناف بالوزن: كل سطر بوحدته وسعرها من «الأسعار»، وممكن البايع يغيّر سعر السطر (بيتسجل). وحدة من
// غير سعر = مش بتتباع. شكاير الرئيسي (من غير وحدة) بنفس قواعدها القديمة - a retail sacks invoice, and any main one holding by-weight items: each line in its unit
// at that unit's price; the seller may change a line's price (logged). A unit with no price isn't sold. Main's plain sacks keep their own rules
async function refuseWeighed(items: CleanItem[], known: Map<string, { name: string }>) {
  const { weighedItems } = await import("./factory-retail");
  const weighed = new Set((await weighedItems()).map((i) => i.code));
  const bad = items.find((i) => weighed.has(i.code));
  if (!bad) return;
  forgetOptions(FACTORY);
  throw new RepError(`${known.get(bad.code)!.name}: بقى بيتباع بالوزن — حدّث الصفحة واكتب الوزن`, 409, { reload: true });
}
async function priceUnits(items: CleanItem[], raw: RepInvoiceRequest["items"], known: Map<string, { name: string }>, list: Map<string, { rate: number }>, stock: Map<string, number>, date: string, place: string | null) {
  const { retailProblem, sellUnits, unitPrices } = await import("./factory-retail");
  const problem = place ? null : await retailProblem();
  const plain = place ? items.filter((i) => !i.unit) : [];
  if (plain.length) await refuseWeighed(plain, known);
  const own = plain.length ? priceSacks(plain, raw.filter((i) => !i.unit), list, known) : null;
  if (problem) throw new RepError(problem);
  const codes = Array.from(new Set(items.map((i) => i.code)));
  const [units, priced] = await Promise.all([erpItemUnits(codes), unitPrices(codes, date)]);
  const typed = new Map(raw.filter((i) => i.rate !== undefined && i.rate !== null).map((i) => [unitKey(codeOfKey(i.code), i.unit), money(num(i.rate))]));
  const changed: string[] = [...(own?.changed ?? [])];
  const factors = new Map<string, number>();
  const rated = items.map((it) => {
    if (own && !it.unit) {
      factors.set(lineKey(it), 1);
      return { code: lineKey(it), qty: it.qty, rate: own.lines.find((l) => l.id === itemKey(it.code))!.price };
    }
    const u = sellUnits(it.code, units, list, priced).find((x) => (x.unit ?? undefined) === it.unit);
    const name = `${known.get(it.code)!.name} (${u?.label ?? (it.unit ? UNIT_LABEL[it.unit] : "شيكارة")})`;
    if (!u) throw new RepError(`${name}: مش بيتباع بالوحدة دي`);
    if (u.problem || !u.rate) {
      forgetOptions(FACTORY);
      throw new RepError(`${name}: ${u.problem ?? NO_PRICE}`, 409, { reload: true });
    }
    const mine = typed.get(lineKey(it));
    if (mine !== undefined && !(mine > 0 && mine <= 100_000)) throw new RepError(`${name}: السعر المكتوب مش مظبوط`);
    if (mine !== undefined && Math.abs(mine - u.rate) > 0.004) changed.push(`${name} ${u.rate} ← ${mine}`);
    factors.set(lineKey(it), u.factor);
    return { code: lineKey(it), qty: it.qty, rate: mine ?? u.rate };
  });
  for (const code of codes) {
    const have = Math.max(0, stock.get(code) ?? 0);
    const need = items.filter((i) => i.code === code).reduce((t, i) => t + i.qty * factors.get(lineKey(i))!, 0);
    if (need > have + 1e-6) {
      forgetOptions(FACTORY);
      throw new RepError(`${known.get(code)!.name}: الموجود في ${place ? (isWood(code) ? "مخزن الخامات" : place) : "مخزن القطاعي"} ${isWood(code) ? `${weightText(Math.floor(have * 1e6) / 1000)} كيلو` : `${weightText(Math.floor(have * 1000) / 1000)} شيكارة`} بس`, 409, { reload: true });
    }
  }
  const t = sackTotals(rated);
  return { rates: new Map(t.lines.map((l) => [l.code, l.rate])), total: t.total, changed, factors };
}
// 📦 رصيد القطاعي بالباكت، والباكت والكيس بيسحبوا من نفس الرصيد - retail stock is in packets; packets and bags draw on the same stock
function checkRetailStock(items: CleanItem[], stock: Map<string, number>, known: Map<string, { name: string }>) {
  for (const code of Array.from(new Set(items.map((i) => i.code)))) {
    const have = Math.max(0, stock.get(code) ?? 0);
    const per = bagsPer(code) ?? 1;
    const need = items.filter((i) => i.code === code).reduce((s, i) => s + (i.unit ? i.qty : i.qty * per), 0);
    if (need > wholeBags(have, per)) {
      forgetOptions(FACTORY);
      throw new RepError(`${known.get(code)!.name}: الموجود في مخزن القطاعي ${bagsPer(code) ? stockText(have, bagsPer(code)) : have.toLocaleString("en-US")} بس`, 409, { reload: true });
    }
  }
}

export async function createInvoice(rep: RepConfig, body: RepInvoiceRequest): Promise<{ receipt: RepReceipt; existing: boolean; edit?: { invoice: string; amount: number; summary: string } }> {
  const uuid = typeof body.uuid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.uuid) ? body.uuid : "";
  if (!uuid) throw new RepError("uuid is required");
  const customer = typeof body.customer === "string" ? body.customer.trim() : "";
  if (!customer) throw new RepError("اختار العميل");
  const items = cleanItems(body.items);
  const retail = body.source === "retail"; // 🏪 من مخزن القطاعي - from the retail warehouse
  if (retail && !isFactory(rep)) throw new RepError("البيع من القطاعي للمصنع بس", 403);
  if (!retail && items.some((i) => i.unit === "bag")) throw new RepError("البيع بالكيس من القطاعي بس");
  if (items.some((i) => i.unit && (i.unit === "bag") === (body.kind === "sacks"))) throw new RepError("وحدة البيع مش بتاعة الصنف ده");
  const discountMode = body.discountMode === "percent" ? "percent" : "amount";
  // الرقم اللي اتكتب (جنيه أو %)؛ طلبات قديمة بتبعت discount بس - the typed value; older requests only send discount
  const discountValue = Math.max(0, num(body.discountValue ?? body.discount));
  const discountReason = typeof body.discountReason === "string" ? body.discountReason.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const paidWanted = money(Math.max(0, num(body.paid)));
  const rules = discountRules(rep);
  if (discountValue > 0 && !rules.enabled) throw new RepError("الخصم مش مسموح ليك");
  if (discountMode === "percent" && discountValue > 100) throw new RepError("نسبة الخصم مينفعش تعدي 100%");
  // ➕ إضافة على فاتورة متسجلة: فاتورة جديدة بس، أصناف بس (من غير خصم) - an add-on: a new invoice, items only (no discount)
  const addTo = typeof body.addTo === "string" && /^[A-Za-z0-9][A-Za-z0-9\-/.]{2,60}$/.test(body.addTo.trim()) ? body.addTo.trim() : null;
  if (body.addTo && !addTo) throw new RepError("رقم الفاتورة الأصلية غلط");
  if (addTo && discountValue > 0) throw new RepError("الإضافة على الفاتورة من غير خصم — الأصناف بس");

  // ⏳ تحويل آجل: مش دفعة في ERPNext، بيتسجل في قاعدة بياناتنا كتحويل مستني (لازم تكون شغالة قبل الفاتورة)
  // A later transfer: no ERPNext payment; tracked as a pending transfer in our database (must be reachable before the invoice)
  // 🏭 المصنع: مفيش تحويل آجل (اللي متدفعش = آجل)؛ فاتورة قديمة مستنية النت بيه بتتسجل آجل - the factory has no later transfers: unpaid = credit, also
  // for an old queued invoice that still asks for one
  const transferWanted = isFactory(rep) ? 0 : money(
    (Array.isArray(body.payments) ? body.payments : []).filter((p) => p?.method === "transfer").reduce((t, p) => t + Math.max(0, num(p?.amount)), 0)
  );
  if (transferWanted > 0 && !transferStoreAvailable()) throw new RepError("تحويل آجل مش متاح دلوقتي (قاعدة البيانات مش متوصلة) — اختار آجل");
  const recordTransfer = async (invoice: string, customerName: string, outstanding: number) => {
    const expected = money(Math.min(transferWanted, outstanding));
    if (expected <= 0) return null;
    return addTransfer({ invoice, repId: rep.id, repName: rep.name, van: rep.van, customer: customerName, expected });
  };

  // اتعملت قبل كده؟ نرجعها زي ما هي (والتحويل الآجل يتسجل لو كان ضاع) - already made? return it (and record a lost transfer)
  const done = await invoiceByUuid(uuid);
  if (done) {
    let receipt = await invoiceReceipt(rep, done);
    // الإضافة اتعملت بس السجل ما اتكتبش (الرد ضاع) - the add-on was made but its log row was lost
    if (receipt.addTo) await logAddon(rep, done, receipt.addTo, customer).catch((e) => console.error(`[rep] add-on log for ${done} failed:`, e instanceof Error ? e.message : e));
    if (transferWanted > 0 && !(receipt.transfer && receipt.transfer > 0)) {
      await recordTransfer(done, receipt.customerName, receipt.remaining).catch((e) => console.error(`[rep] transfer for ${done} failed:`, e instanceof Error ? e.message : e));
      receipt = await invoiceReceipt(rep, done);
    }
    return { receipt, existing: true };
  }
  // 🔒 عميل من خطه بس (لو القايمة اتحملت؛ لو التحميل فشل الفاتورة متتوقفش) - only a customer of his route (when the list loads)
  const route = await routeCustomers(rep).catch(() => null);
  if (route && route.ids.size > 0 && !route.ids.has(customer)) throw new RepError("العميل ده مش على خطك — اختار عميل من قايمتك", 403);
  if (addTo) await checkAddonOriginal(rep, addTo, customer, retail);

  // 🛍️ المصنع: فاتورة شكاير = أصناف ومخزن ومركز تكلفة الشكاير، والسعر ممكن يتكتب؛ الباقي زي أي فاتورة - the factory's sack invoice:
  // the sacks' own items, warehouse and cost center, a price may be typed; the rest like any invoice
  const factory = isFactory(rep);
  if (body.kind === "sacks" && !factory) throw new RepError("فاتورة الشكاير للمصنع بس", 403);
  const saleKind = factory ? (body.kind === "sacks" ? ("sacks" as const) : ("packets" as const)) : null;
  const sackCfg = saleKind === "sacks" ? FACTORY.sacks : null;
  const warehouse = retail ? RETAIL.warehouse : sackCfg ? (body.warehouse ? String(body.warehouse) : sackCfg.warehouses[0].id) : rep.warehouse;
  if (sackCfg && !retail && !SACK_WAREHOUSES.includes(warehouse)) throw new RepError("مخزن الشكاير غلط");
  // 🏪 مخزن القطاعي تبع مصنع الإنتاج، فكل فواتيره بمركز تكلفته - the retail warehouse belongs to the production factory: all its invoices use that cost center
  const costCenter = sackCfg || retail ? FACTORY.sacks.costCenter : app.costCenter;
  const branch = sackCfg || retail ? FACTORY.sacks.branch : app.branch;
  const shop = retail ? await import("./factory-retail") : null;
  const known = new Map((sackCfg ? (shop ? await shop.retailSackItems() : [...(await sackItems()), ...(await woodItems())]) : shop ? shop.retailBagItems() : catalog()).map((c) => [c.code, { name: c.name }]));
  for (const it of items) if (!known.has(it.code)) throw new RepError(`صنف مش في القايمة: ${it.code}`);
  // 🚫 بقى «مش للبيع» والتطبيق لسه بالنسخة القديمة - marked not for sale while the app still holds an old copy
  const off = items.find((i) => notForSale(i.code) && !(body.queued === true && soldBefore(i.code, body.createdAt)));
  if (off) {
    forgetOptions(rep);
    throw new RepError(`${known.get(off.code)!.name}: الإدارة علّمته «مش للبيع» — شيله من الفاتورة`, 409, { reload: true });
  }
  if (items.some((i) => isWood(i.code) && !i.unit)) throw new RepError("الخشب بيتباع بالوزن بس");
  const codes = Array.from(new Set(items.map((i) => i.code)));
  // 🪵 الخشب في الرئيسي بيتباع من مخزن الخامات، والباقي من مخزن الفاتورة - main sells wood from the raw store, the rest from the invoice's warehouse
  const warehouseOf = (code: string) => (sackCfg && !retail && isWood(code) ? RETAIL.wood.from : warehouse);
  const stores = Array.from(new Set(codes.map(warehouseOf)));
  const stockNow = async () => new Map((await Promise.all(stores.map((w) => vanStock(w, codes.filter((c) => warehouseOf(c) === w))))).flatMap((m) => Array.from(m)));
  // 💰 يوم التسعير: النهارده بساعة السيرفر، إلا فاتورة من طابور الموبايل اتعملت قبل تغيير السعر. من غير total = نسخة قديمة من التطبيق
  // The pricing day: today by the server's clock, except an invoice from the phone's queue made before a price change. No
  // total = an old copy of the app
  const oldApp = typeof body.total !== "number";
  const priceDate = body.queued === true || oldApp ? invoicePriceDate(body.createdAt, erpToday(), Date.now()) : erpToday();
  const [priceMap, stock, previousBalance, customerAddress, priceVersions] = await Promise.all([
    prices(codes, true, priceDate), stockNow(), customerBalance(customer), addressOf(customer), loadPriceVersions(),
  ]);
  // الشريحة وسعر كل سطر من config على السيرفر؛ أي سعر جاي من الموبايل بيتساب - every line's tier and rate from config, here; a price sent by the phone is ignored
  const unitSale = sackCfg && (retail || items.some((i) => i.unit)) ? await priceUnits(items, body.items, known, priceMap, stock, priceDate, retail ? null : sackCfg.warehouses.find((w) => w.id === warehouse)!.label) : null;
  const retailSale = unitSale ?? (retail ? await priceRetail(items, known, priceMap, priceDate) : null);
  // ⚖️ صنف بقى بالوزن: مش بيتباع بالشيكارة (تطبيق لسه بالنسخة القديمة) - an item now sold by weight isn't sold by the sack (an app with an old copy)
  if (sackCfg && !unitSale) await refuseWeighed(items, known);
  const sackSale = sackCfg && !retailSale ? priceSacks(items, body.items, priceMap, known) : null;
  const priced = retailSale ? { lines: [], total: retailSale.total } : sackSale ?? priceInvoice(items.map((it) => ({ key: itemKey(it.code), qty: it.qty, name: known.get(it.code)!.name, rate: priceMap.get(it.code)?.rate ?? null })), priceDate);
  const rates = new Map(priced.lines.map((l) => [l.id, l.price]));
  const rateOf = (it: CleanItem) => (retailSale ? retailSale.rates.get(lineKey(it)) : rates.get(itemKey(it.code))) ?? 0;
  const changedPrices = sackSale?.changed ?? unitSale?.changed ?? []; // ✏️ اللي سعره اتغيّر في الفاتورة - lines whose price was changed on the invoice
  if (retail && !unitSale) checkRetailStock(items, stock, known);
  for (const it of retailSale ? [] : items) {
    const name = known.get(it.code)!.name;
    if (!(rateOf(it) > 0)) throw new RepError(`${name}: مفيش سعر في ${sales.priceList}`);
    const available = stock.get(it.code) ?? 0;
    if (it.qty > available) throw new RepError(`${name}: الموجود في ${sackCfg ? sackCfg.warehouses.find((w) => w.id === warehouse)!.label : factory ? "المصنع" : "العربية"} ${Math.max(0, available)} بس`, 409, { code: itemKey(it.code), available });
  }
  const subtotal = priced.total;
  // الخصم بالجنيه والنسبة (السيرفر بيحسبهم من الأسعار، مش من الموبايل) - the discount in EGP and % (from server prices)
  const discount = money(discountMode === "percent" ? (subtotal * discountValue) / 100 : discountValue);
  // الحد الوحيد: الخصم ميعديش إجمالي الفاتورة (بعد أسعار الشرايح) - the only rule: never above the (tier-priced) total
  if (discount > subtotal + 0.001) throw new RepError(`الخصم أكبر من إجمالي الفاتورة (${subtotal.toLocaleString("en-US")} ج.م)`);
  const total = money(subtotal - discount);
  if (retailSale && !oldApp && Math.abs(body.total! - total) > 0.01) forgetOptions(rep);
  // الإجمالي على الموبايل غير اللي السيرفر حسبه: الفاتورة متتعملش، والموبايل ياخد الأسعار الصح والمندوب يراجع ويحفظ تاني
  // The phone's total differs from the server's: no invoice; the phone gets the right prices and the rep checks and saves again
  if (oldApp ? priceVersionOn(priceDate) !== null : Math.abs(body.total! - total) > 0.01) {
    throw new RepError(
      oldApp
        ? "الأسعار اتغيرت والتطبيق ده نسخة قديمة — اقفله وافتحه تاني واعمل الفاتورة من جديد"
        : `الأسعار اتحدّثت — الإجمالي الصح ${total.toLocaleString("en-US")} ج.م. راجع الفاتورة واحفظ تاني`,
      409,
      retailSale ? { reload: true } : { prices: Object.fromEntries(items.map((it) => [itemKey(it.code), priceMap.get(it.code)?.rate ?? null])), priceDate, priceVersions }
    );
  }
  // 🧪 فاتورة تجربة (من الكونفج): متتبعتش أبدا، والموبايل بيمسحها من الطابور - a test invoice: never sent; the phone drops it
  const madeAt = Date.parse(typeof body.createdAt === "string" ? body.createdAt : "") || 0;
  const test = (app.blockedTestInvoices ?? []).find(
    (t) => t.rep === rep.name && t.customer === customer && Math.round(total) === Math.round(t.total) && madeAt < Date.parse(t.madeBefore)
  );
  if (test) throw new RepError("فاتورة تجربة — اتمسحت ومش هتتبعت", 410, { purge: true });
  const discountNote =
    discount > 0
      ? ` — خصم ${discountMode === "percent" ? `${discountValue}%` : ""} ${discount} ج.م${discountReason ? ` — سبب الخصم: ${discountReason}` : ""}`.replace(/\s+/g, " ")
      : "";
  // ===== الدفع: جزء واحد أو أكتر (كاش + فودافون كاش + انستاباي)، والباقي آجل =====
  // Payment: one part or more (cash + Vodafone Cash + InstaPay); the rest is credit. Older requests send paid / payMethod
  const cleanRef = (v: unknown) => (typeof v === "string" ? v.replace(new RegExp("[^\\p{L}\\p{N}\\-/ ]", "gu"), "").trim().slice(0, 40) : "");
  // الأجزاء اللي فلوسها دخلت بس (التحويل الآجل لوحده فوق) - only the parts whose money came in (the transfer is apart, above)
  const wanted: { method: unknown; target: unknown; amount: number; ref: string }[] = Array.isArray(body.payments)
    ? body.payments.slice(0, 6).filter((p) => p?.method !== "transfer").map((p) => ({ method: p?.method, target: p?.target, amount: money(Math.max(0, num(p?.amount))), ref: cleanRef(p?.ref) })).filter((p) => p.amount > 0)
    : paidWanted > 0
      ? [{ method: body.payMethod, target: body.payTarget, amount: paidWanted, ref: cleanRef(body.payRef) }]
      : [];
  const paidSum = money(wanted.reduce((t, p) => t + p.amount, 0));
  if (paidSum + transferWanted > total + 0.001) throw new RepError("المدفوع أكبر من الإجمالي");
  // طريقة كل جزء قبل الفاتورة: لو محفظة ملهاش Mode of Payment / حساب، الفاتورة متتعملش خالص (مش تفشل الدفعة بسكات)
  // Every part's target before the invoice: a wallet with no Mode of Payment / account stops the invoice (no silent failure)
  const parts: { method: RepPayMethod; target: RepPayTarget; amount: number; ref: string; text: string }[] = [];
  for (const w of wanted) {
    const { method, target } = await chosenTarget(rep, w.method, w.target);
    parts.push({ method, target, amount: w.amount, ref: w.ref, text: [method === "cash" ? METHOD_LABEL.cash : `${METHOD_LABEL[method]} — ${target.label}`, w.ref && `رقم ${w.ref}`].filter(Boolean).join(" · ") });
  }

  const key = dupKey(rep, customer, retail ? items.map((i) => ({ ...i, code: `retail:${lineKey(i)}` })) : items.map((i) => ({ ...i, code: lineKey(i) })), total);
  if (!body.confirmDuplicate) {
    const dup = await recentDuplicate(key);
    if (dup) throw new RepError(`فيه فاتورة بنفس العميل والأصناف والإجمالي من شوية (${dup}) — متأكد إنها فاتورة جديدة؟`, 409, { duplicate: dup });
  }

  const now = new Date();
  const doc: Record<string, unknown> = {
    customer,
    company: app.company,
    posting_date: erpToday(),
    due_date: erpToday(),
    selling_price_list: sales.priceList,
    ignore_pricing_rule: 1,
    update_stock: 1,
    ...(stores.length === 1 ? { set_warehouse: stores[0] } : {}), // خشب مع شكاير = كل سطر بمخزنه - wood along with sacks: each line has its own
    // مركز التكلفة والفرع (ERPNext بيطلبهم) على الفاتورة وكل سطر - cost center + branch (required) on the invoice and lines
    cost_center: costCenter,
    branch,
    items: items.map((it) => ({
      item_code: it.code, qty: it.qty, rate: rateOf(it), price_list_rate: rateOf(it), warehouse: warehouseOf(it.code),
      // 🏪 الكيس = كسر من الباكت، فالمخزن بيفضل بالباكت - a bag is a fraction of the packet, so stock stays in packets
      ...(it.unit === "bag" ? { uom: RETAIL.bagUom, conversion_factor: 1 / bagsPer(it.code)! } : it.unit ? { uom: RETAIL.units[it.unit], conversion_factor: unitSale!.factors.get(lineKey(it))! } : {}),
      // ⚖️ عدد الشكاير في وصف السطر (المخزن بيتخصم بالوزن) - the sack count in the line's description (the stock moves by weight)
      ...(isWeight(it.unit) && it.sacks ? { description: sacksNote(it.code, it.qty * kgPer(it.unit), it.sacks) } : {}),
      cost_center: costCenter, branch,
    })),
    remarks: `فاتورة من تطبيق المناديب — ${rep.name} (${rep.van})${addTo ? ` — ${ADDON_TEXT} ${addTo}` : ""}${discountNote}${transferWanted > 0 ? ` — تحويل آجل ${transferWanted} ج.م (مستني يوصل)` : ""}${priceDate !== erpToday() ? ` — بأسعار يوم ${priceDate} (اتعملت من غير نت)` : ""}${changedPrices.length ? ` — سعر متغيّر: ${changedPrices.join("، ")}` : ""}${saleKind ? ` ${kindTag(saleKind)}` : ""}${retail ? ` ${RETAIL_TAG}` : ""} ${REF(uuid)}`,
    docstatus: 1,
  };
  // خصم إضافي على Grand Total: نسبة = additional_discount_percentage، مبلغ = discount_amount
  // An additional discount on the Grand Total: percent = additional_discount_percentage, amount = discount_amount
  if (discount > 0) {
    doc.apply_discount_on = "Grand Total";
    if (discountMode === "percent") doc.additional_discount_percentage = discountValue;
    else doc.discount_amount = discount;
  }
  if (rep.salesPerson) doc.sales_team = [{ sales_person: rep.salesPerson, allocated_percentage: 100 }];

  const auth = salesErpAuth();
  const { data: inv } = await erpPostAs<{ data: Record<string, unknown> }>(auth, `/api/resource/${encodeURIComponent("Sales Invoice")}`, doc);
  const name = String(inv.name);
  await rememberInvoice(key, name);
  const grand = money(num(inv.rounded_total) || num(inv.grand_total));

  // الدفع: Payment Entry لكل جزء على الفاتورة بالـ Mode of Payment والحساب بتوعه (رصيد كل محفظة بيتحرك لوحده)
  // Payment: one Payment Entry per part against the invoice, with its own Mode of Payment and account (each wallet moves)
  let left = grand;
  const partsDone: { text: string; amount: number; numbers?: string[]; failed?: boolean }[] = [];
  const failures: string[] = [];
  // ERPNext لازم يسجل نفس الأسعار اللي اتبعتت - ERPNext must have recorded the very rates it was sent
  const wrongPrice = Math.abs(num(inv.total) - subtotal) > 0.01;
  if (wrongPrice) console.error(`[rep] ${name}: ERPNext total ${num(inv.total)} ≠ priced ${subtotal}`);
  let pending = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const partNo = i + 1;
    const amount = money(Math.min(part.amount, left));
    if (amount <= 0) break;
    try {
      await assertNotMainTreasury(rep, part.target.account);
      // 🔁 ERPNext مشغول (deadlock …) = بيتعاد لوحده بالعلامة (مفيش دفعتين) - busy = retried by itself, with the marker (never twice)
      await paymentForInvoice(auth, {
        invoice: name,
        amount,
        target: part.target,
        ref: part.ref,
        marker: payMarker(name, partNo),
        date: String(inv.posting_date ?? erpToday()).slice(0, 10),
        deadlineMs: 12_000,
        remarks: `دفعة من تطبيق المناديب — ${rep.name} — ${name} — ${part.text}${parts.length > 1 ? ` (جزء ${partsDone.length + 1} من ${parts.length})` : ""}`,
      });
      left = money(left - amount);
      partsDone.push({ text: part.text, amount, numbers: part.target.numbers ?? [] });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`[rep] payment part for ${name} failed:`, msg);
      // ⏳ لسه واقعة: بتستنى (مش آجل) وبتتعاد في الخلفية كل دقيقة - still failing: it waits (not credit), retried every minute
      const kept = !(error instanceof RepError) && (await import("./pending-payments").then((m) => m.addPendingPayment(rep, { invoice: name, part: partNo, amount, method: part.method, target: part.target.id, ref: part.ref }, part.text, erpReasonAr(msg))).catch(() => false));
      if (kept) {
        pending = money(pending + amount);
        left = money(left - amount);
      } else failures.push(erpReasonAr(msg));
      partsDone.push({ text: kept ? `⏳ ${part.text} — دفعة مستنية` : part.text, amount, numbers: part.target.numbers ?? [], failed: true });
    }
  }
  const paidDone = money(partsDone.filter((d) => !d.failed).reduce((t, d) => t + d.amount, 0));
  // ⏳ التحويل الآجل (من غير ما يعدي اللي فاضل بعد الدفعات اللي اتطلبت) - the later transfer (never above what's left)
  let transfer = 0;
  if (transferWanted > 0) {
    try {
      const row = await recordTransfer(name, aliasText(String(inv.customer_name ?? customer)), money(grand - paidSum));
      transfer = row ? transferLeft(row) : 0;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`[rep] transfer for ${name} failed:`, msg);
      failures.push("التحويل الآجل ما اتسجلش");
    }
  }
  const paymentError = failures.length ? failures.join(" · ") : null;
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const lines = (inv.items as Record<string, unknown>[] | undefined) ?? [];
  if (sackCfg || retail) forgetOptions(rep);
  else optionsSold(rep, items); // رصيد العربية في الكاش - the cached van stock
  forgetLists(rep);
  // ➕ سجل «✏️ التعديلات» في الداشبورد (لو فشل الفاتورة متتأثرش، والإعادة بتكتبه) - the dashboard log (a failure never touches the invoice)
  if (addTo) await logAddon(rep, name, addTo, customer, inv).catch((e) => console.error(`[rep] add-on log for ${name} failed:`, e instanceof Error ? e.message : e));
  return {
    existing: false,
    // 🛡️ سطر سجل العمليات للمصنع: النوع والعدد والسعر المتغيّر - the factory's operations-log line: kind, count, changed prices
    ...(saleKind
      ? {
          edit: {
            invoice: name,
            amount: grand,
            summary: `${saleKind === "sacks" ? "🛍️ فاتورة شكاير" : "📦 فاتورة باكتات"} (${SOURCE_TEXT[retail ? "retail" : "main"]}) ${name} — ${aliasText(String(inv.customer_name ?? customer))} — ${items.map((i) => isWeight(i.unit) ? `${known.get(i.code)!.name} (${loadText(i.qty * kgPer(i.unit), i.sacks)} × ${rateOf(i) / kgPer(i.unit)})` : `${known.get(i.code)!.name} × ${i.qty}${i.unit ? ` ${UNIT_LABEL[i.unit]}` : ""}`).join("، ")} — ${grand.toLocaleString("en-US")} ج.م${changedPrices.length ? ` — ✏️ سعر متغيّر: ${changedPrices.join("، ")}` : ""}`,
          },
        }
      : {}),
    receipt: {
      name,
      ...(saleKind ? { saleKind, source: retail ? ("retail" as const) : ("main" as const) } : {}),
      ...(addTo ? { addTo } : {}),
      temporary: false,
      date: String(inv.posting_date ?? erpToday()),
      time,
      repName: rep.name,
      van: rep.van,
      ...(isFactory(rep) ? { factory: true } : {}),
      customerName: aliasText(String(inv.customer_name ?? customer)),
      customerAddress,
      items: lines.map((l) => receiptLine(l, num(l.qty), num(l.amount), lines)),
      subtotal: money(num(inv.total)),
      discount: money(num(inv.discount_amount)),
      discountReason: discountReason || null,
      total: grand,
      paid: paidDone,
      remaining: money(grand - paidDone),
      paymentMethod: paidDone > 0 ? partsDone.filter((d) => !d.failed).map((d) => d.text).join(" + ") : null,
      paymentNumbers: partsDone.filter((d) => !d.failed).flatMap((d) => d.numbers ?? []),
      payments: partsDone,
      transfer,
      ...(pending > 0 ? { pendingPay: pending } : {}),
      previousBalance,
      newBalance: money(previousBalance + grand - paidDone - pending),
      companyName: app.companyName,
      thanks: app.thanks,
      paymentError: [
        wrongPrice && "السعر اتسجل مختلف في ERPNext — راجع الإجمالي وبلّغ الحسابات",
        pending > 0 && `⏳ الدفعة (${pending.toLocaleString("en-US")}) مستنية — ERPNext كان مشغول، هتتسجل لوحدها خلال دقيقة (أو 🔄 إعادة تسجيل الدفعة من فواتيري). مش آجل`,
        paymentError &&
          (!partsDone.some((d) => d.failed)
          ? "الفاتورة اتسجلت بس التحويل الآجل ما اتسجلش في «تحويلات مستنية» — بلّغ الحسابات"
          : partsDone.length > 1
          ? `الفاتورة اتسجلت بس ${partsDone.filter((d) => d.failed).length === partsDone.length ? "الدفعات" : "جزء من الدفع"} ما اتسجلش — بلّغ الحسابات`
          : `الفاتورة اتسجلت بس الدفعة ما اتسجلتش (${failures[0]}) — بلّغ الحسابات`),
      ].filter(Boolean).join(" · ") || null,
    },
  };
}

// 🏪 وحدة سطر القطاعي على الفاتورة - a retail line's unit on the invoice
const unitOf = (l: Record<string, unknown>) =>
  isRetailWarehouse(l.warehouse) ? { unit: unitOfUom(l.item_code, l.uom) ? UNIT_LABEL[unitOfUom(l.item_code, l.uom)!] : isSackLine(l.stock_uom) ? "شيكارة" : isRetailBag(l.item_code) ? "كيس" : "باكت" } : {};

// سطر الفاتورة المطبوعة: اللي بالوزن دايما بالكيلو (وسعر الكيلو) ومعاه عدد الشكاير - a printed line: a by-weight one always in kilos (at the kilo price) with its sacks
function receiptLine(l: Record<string, unknown>, qty: number, amount: number, all: Record<string, unknown>[]): RepReceipt["items"][number] {
  const name = String(l.item_name ?? l.item_code);
  const unit = unitOfUom(l.item_code, l.uom);
  if (!isWeight(unit)) {
    const mixed = isSackLine(l.stock_uom) && all.some((x) => isWeight(unitOfUom(x.item_code, x.uom))); // شكاير مع وزن: الوحدة تتكتب - sacks beside weights: name the unit
    return { name, qty, rate: num(l.rate), amount, ...(mixed ? { unit: "شيكارة" } : {}), ...unitOf(l) };
  }
  const sacks = qty === num(l.qty) ? sacksOf(l.description) : 0; // رجع جزء = العدد مش معروف - partly returned: the count is unknown
  return { name, qty: round6(qty * kgPer(unit)), rate: round6(num(l.rate) / kgPer(unit)), amount, unit: UNIT_LABEL.kg, ...(sacks ? { sacks } : {}) };
}

// الفاتورة للطباعة تاني (بتاعة المندوب ده بس) - an invoice to reprint (this rep's only)
export async function invoiceReceipt(rep: RepConfig, name: string): Promise<RepReceipt> {
  const { message: inv } = await erpPostAs<{ message: Record<string, unknown> }>(salesErpAuth(), "/api/method/frappe.client.get", { doctype: "Sales Invoice", name }, true);
  const lines = (inv.items as Record<string, unknown>[] | undefined) ?? [];
  if (!lines.some((l) => ownsWarehouse(rep, l.warehouse))) throw new RepError("الفاتورة دي مش من عربيتك", 403);
  // ✏️ بعد التعديلات (مرتجع / خصم / آجل) - after the edits (return / discount / credit)
  const adj = (await adjustments([name]).catch(() => new Map<string, InvoiceAdjustment>())).get(name);
  const grand = totalAfter(money(num(inv.rounded_total) || num(inv.grand_total)), adj);
  const outstanding = Math.max(0, remainingAfter(money(num(inv.outstanding_amount)), adj));
  const returned = new Map<string, number>();
  for (const r of adj?.returnItems ?? []) returned.set(lineKeyOf(r.code, r.uom), (returned.get(lineKeyOf(r.code, r.uom)) ?? 0) + r.qty);
  const [balance, payments0, pendingTransfer] = await Promise.all([
    customerBalance(String(inv.customer)).catch(() => null),
    listAs<{ name: string; mode_of_payment: string | null; paid_to: string | null; reference_no: string | null; remarks: string | null; amount: number }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "=", name]],
      fields: ["name", "mode_of_payment", "paid_to", "reference_no", "remarks", "sum(`tabPayment Entry Reference`.allocated_amount) as amount"],
      group_by: "name",
      order_by: "creation asc",
    }).catch(() => []),
    transferByInvoice(name).catch(() => null),
  ]);
  const payments = applyToCredit(payments0.map((p) => ({ ...p, id: p.name, amount: num(p.amount) })), adj);
  // اسم المحفظة زي صفحة المحافظ لو الحساب واحد منها - the wallet label (as on the wallets page) when the account is one
  const setup = payments.length ? await paymentSetup().catch(() => null) : null;
  const labelOf = (account: string | null) => {
    const number = walletNumberOf(setup, account);
    const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
    return w ? `${w.kind === "bank" ? METHOD_LABEL.instapay : METHOD_LABEL.vodafone} — ${w.label}` : null;
  };
  // ⏳ تحويل آجل اتأكد (Payment Entry من الداشبورد) - a confirmed later transfer (a Payment Entry from the dashboard)
  const viaTransfer = (remarks: string | null) => (TRANSFER_MARK.test(remarks ?? "") ? "تحويل — اتأكد · " : "");
  const paymentMethod = payments
    .map((p) => viaTransfer(p.remarks) + [labelOf(p.paid_to) ?? p.mode_of_payment ?? "", p.reference_no && p.reference_no !== name ? `رقم ${p.reference_no}` : ""].filter(Boolean).join(" · "))
    .filter(Boolean)
    .join(" + ");
  return {
    name: String(inv.name),
    ...(isFactory(rep) ? { saleKind: saleKindOf(inv.remarks, lines.map((l) => l.warehouse), lines.some((l) => isSackLine(l.stock_uom))), source: saleSourceOf(lines.map((l) => l.warehouse)), customerPhone: String(inv.contact_mobile ?? "") || null } : {}),
    temporary: false,
    date: String(inv.posting_date),
    time: String(inv.posting_time ?? "").slice(0, 5),
    repName: rep.name,
    van: rep.van,
    ...(isFactory(rep) ? { factory: true } : {}),
    customerName: aliasText(String(inv.customer_name ?? inv.customer)),
    // عنوان الفاتورة نفسها (address_display)، وإلا عنوان العميل - the invoice's own address, else the customer's
    customerAddress:
      String(inv.address_display ?? "").replace(/<br\s*\/?>/gi, " — ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/(\s—\s*)+$/, "").trim() ||
      (await addressOf(String(inv.customer))),
    // اللي اترجع بيتشال من الأصناف (السطر اللي اترجع كله بيختفي) - returned quantities come off (a fully returned line vanishes)
    items: lines
      .map((l) => {
        const code = lineKeyOf(l.item_code, l.uom);
        const back = Math.min(num(l.qty), returned.get(code) ?? 0);
        if (back) returned.set(code, (returned.get(code) ?? 0) - back);
        const qty = isWeight(unitOfUom(l.item_code, l.uom)) ? round6(num(l.qty) - back) : money(num(l.qty) - back);
        return receiptLine(l, qty, money(qty * num(l.rate)), lines);
      })
      .filter((l) => l.qty > 0),
    // المرتجع: grand + discount_amount = إجمالي أصنافه (بالسالب) - a return: grand + discount_amount = its items (negative)
    subtotal: money(num(inv.total) + (adj ? adj.returnsTotal + adj.returnsDiscount : 0)),
    discount: money(num(inv.discount_amount) + (adj ? adj.returnsDiscount + adj.discountDelta : 0)),
    // السبب من remarks (اتكتب وقت الحفظ) - the reason from remarks (written when saved)
    discountReason: /سبب الخصم: ([^—\[\n]+)/.exec(String(inv.remarks ?? ""))?.[1]?.trim() || null,
    total: grand,
    paid: money(grand - outstanding),
    remaining: outstanding,
    paymentMethod: paymentMethod || null,
    // أرقام فودافون كاش للمحافظ اللي اتدفع عليها - the Vodafone Cash numbers of the wallets paid into
    paymentNumbers: payments.flatMap((p) => {
      const number = walletNumberOf(setup, p.paid_to);
      return walletPhones(number);
    }),
    // كل جزء لوحده (لو اتدفعت على أكتر من جزء) - every part on its own (when paid in several parts)
    payments: payments.map((p) => {
      const number = walletNumberOf(setup, p.paid_to);
      return {
        text: viaTransfer(p.remarks) + [labelOf(p.paid_to) ?? p.mode_of_payment ?? "", p.reference_no && p.reference_no !== name ? `رقم ${p.reference_no}` : ""].filter(Boolean).join(" · "),
        amount: money(num(p.amount)),
        numbers: walletPhones(number),
      };
    }),
    // ⏳ التحويل الآجل اللي لسه موصلش (من الباقي) - the later transfer not yet confirmed (part of the remaining)
    transfer: pendingTransfer ? Math.min(outstanding, transferLeft(pendingTransfer)) : 0,
    previousBalance: null,
    newBalance: balance,
    balanceNote: "رصيد العميل الحالي",
    companyName: app.companyName,
    thanks: app.thanks,
    cancelled: Number(inv.docstatus) === 2,
    addTo: addonOriginalOf(inv.remarks),
    edited: !!adj?.edited,
  };
}

// ➕ الفاتورة الأصلية للإضافة: بتاعته (من عربيته)، متسجلة ومش ملغية، مش مرتجع، النهارده، نفس العميل، ومش هي نفسها إضافة
// The add-on's original: his own (his van), submitted and not cancelled, not a return, today, the same customer, not itself an add-on
async function checkAddonOriginal(rep: RepConfig, original: string, customer: string, retail: boolean): Promise<void> {
  let inv: Record<string, unknown>;
  try {
    inv = (await erpPostAs<{ message: Record<string, unknown> }>(salesErpAuth(), "/api/method/frappe.client.get", { doctype: "Sales Invoice", name: original }, true)).message;
  } catch (e) {
    if (e instanceof ErpError && /DoesNotExist|not found|404/i.test(e.message)) throw new RepError("الفاتورة الأصلية مش موجودة", 404);
    throw e;
  }
  const lines = (inv.items as Record<string, unknown>[] | undefined) ?? [];
  if (!lines.some((l) => ownsWarehouse(rep, l.warehouse))) throw new RepError("الإضافة على فواتيرك انت بس", 403);
  if (retail !== lines.some((l) => isRetailWarehouse(l.warehouse))) throw new RepError("الإضافة لازم من نفس مخزن الفاتورة الأصلية (قطاعي / رئيسي)");
  if (Number(inv.docstatus) !== 1) throw new RepError("الفاتورة الأصلية ملغية أو مش متسجلة — مينفعش تضيف عليها");
  if (Number(inv.is_return)) throw new RepError("مينفعش تضيف على مرتجع");
  // نفس مهلة تعديل الفواتير (editDays بعد تاريخ الفاتورة) - the same window as invoice edits (editDays after the invoice date)
  const days = Math.max(0, Number((app as { editDays?: number }).editDays ?? 3));
  const until = new Date(Date.parse(`${String(inv.posting_date).slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  if (erpToday() > until) throw new RepError(`الإضافة على الفاتورة لحد ${until.split("-").reverse().join("/")} بس`);
  if (addonOriginalOf(inv.remarks)) throw new RepError("دي فاتورة إضافة — اعمل الإضافة على الفاتورة الأصلية");
  if (String(inv.customer) !== customer) throw new RepError("الإضافة لنفس عميل الفاتورة بس");
}

// ➕ صف الإضافة في Neon (الأصناف والباكت والمبلغ من ERPNext) - the add-on's Neon row (items, packets and amount from ERPNext)
async function logAddon(rep: RepConfig, name: string, original: string, customer: string, doc?: Record<string, unknown>): Promise<void> {
  const inv = doc ?? (await erpPostAs<{ message: Record<string, unknown> }>(salesErpAuth(), "/api/method/frappe.client.get", { doctype: "Sales Invoice", name }, true)).message;
  const lines = (inv.items as Record<string, unknown>[] | undefined) ?? [];
  const packetItems = productOfItem();
  await recordAddon({
    addon: name,
    original,
    repId: rep.id,
    repName: rep.name,
    van: rep.van,
    customer,
    customerName: aliasText(String(inv.customer_name ?? customer)),
    items: lines.map((l) => ({ name: `${l.item_name ?? l.item_code}${unitOfUom(l.item_code, l.uom) ? ` (${UNIT_LABEL[unitOfUom(l.item_code, l.uom)!]})` : ""}`, qty: num(l.qty) })),
    packets: lines.reduce((s, l) => s + (packetItems.has(String(l.item_code)) ? packetsOf(String(l.item_code), num(l.stock_qty ?? l.qty)) : 0), 0),
    amount: money(num(inv.rounded_total) || num(inv.grand_total)),
  });
}

// 🔎 فواتير المندوب القديمة: من / لحد (أقصى 92 يوم)، والبحث باسم العميل أو رقم الفاتورة (أقصى 60)
// The rep's older invoices: from / to (at most 92 days), searched by customer name or invoice number (at most 60)
export async function repInvoices(rep: RepConfig, fromRaw: unknown, toRaw: unknown, qRaw: unknown): Promise<RepInvoiceHit[]> {
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const to = day(toRaw) ?? erpToday();
  const minFrom = new Date(Date.parse(`${to}T00:00:00Z`) - 92 * 86_400_000).toISOString().slice(0, 10);
  const from = day(fromRaw) && day(fromRaw)! >= minFrom ? day(fromRaw)! : minFrom;
  const q = typeof qRaw === "string" ? qRaw.replace(/[%_]/g, "").trim().slice(0, 60) : "";
  const filters: unknown[] = [
    ["posting_date", ">=", from], ["posting_date", "<=", to], ["docstatus", "in", [1, 2]], ["is_return", "=", 0], soldBy(rep),
  ];
  const rows = await listAs<{
    name: string; customer_name: string; grand_total: number; rounded_total: number; outstanding_amount: number; posting_date: string; posting_time: string; docstatus: number;
  }>({
    doctype: "Sales Invoice",
    filters,
    ...(q ? { or_filters: [["name", "like", `%${q}%`], ["customer_name", "like", `%${q}%`], ["customer", "like", `%${q}%`]] } : {}),
    fields: ["name", "customer_name", "grand_total", "rounded_total", "outstanding_amount", "posting_date", "posting_time", "docstatus"],
    group_by: "name",
    order_by: "`tabSales Invoice`.posting_date desc, `tabSales Invoice`.creation desc",
    limit_page_length: 60,
  });
  return rows.map((r) => {
    const total = money(num(r.rounded_total) || num(r.grand_total));
    const remaining = money(num(r.outstanding_amount));
    return {
      name: r.name, date: r.posting_date, time: String(r.posting_time ?? "").slice(0, 5), customerName: aliasText(r.customer_name),
      total, paid: money(total - remaining), remaining, cancelled: Number(r.docstatus) === 2, cancelRequested: false,
    };
  });
}

// 🖨️ إعادة طباعة من الداشبورد: المندوب = صاحب مخزن العربية اللي في الفاتورة - a reprint from the dashboard: the rep
// whose van warehouse is on the invoice
export async function receiptForDashboard(name: string): Promise<RepReceipt> {
  const { message: inv } = await erpPostAs<{ message: Record<string, unknown> }>(salesErpAuth(), "/api/method/frappe.client.get", { doctype: "Sales Invoice", name }, true);
  const whs = new Set(((inv.items as Record<string, unknown>[] | undefined) ?? []).map((l) => String(l.warehouse ?? "")));
  // + 🏭 المصنع (مخزن المصنع) - + the factory (its warehouse)
  const rep = repOfWarehouses(whs);
  if (!rep) throw new RepError("الفاتورة دي مش من عربية مندوب ولا من المصنع", 404);
  return { ...(await invoiceReceipt(rep, name)), copy: true };
}

// ===== فواتير المندوب (النهارده / الشهر): الباكتات وتقسيم الدفع وحالة كل فاتورة، 4 طلبات لكل الفواتير مع بعض =====
// The rep's invoices (today / a month): packets, the payment split and each invoice's status; 4 requests for them all.
// كاش 60 ثانية لكل مندوب وفترة، وبيتمسح لما يعمل فاتورة أو طلب - 60 s cache per rep and range, cleared on a new invoice / request
const listCache = new Map<string, { at: number; value: Promise<RepInvoiceRow[]> }>();
function forgetLists(rep: RepConfig) {
  forgetRepLists(rep.id);
}
export function forgetRepLists(repId: string) {
  for (const key of Array.from(listCache.keys())) if (key.startsWith(`${repId}|`)) listCache.delete(key);
}
function repInvoiceRows(rep: RepConfig, from: string, to: string): Promise<RepInvoiceRow[]> {
  const key = `${rep.id}|${from}|${to}`;
  const hit = listCache.get(key);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 60_000) return hit.value;
  const value = loadInvoiceRows(rep, from, to);
  listCache.set(key, { at: Date.now(), value });
  value.catch(() => listCache.delete(key));
  return value;
}
async function loadInvoiceRows(rep: RepConfig, from: string, to: string): Promise<RepInvoiceRow[]> {
  const SI = "`tabSales Invoice`";
  const child = "`tabSales Invoice Item`";
  const filters = [["posting_date", ">=", from], ["posting_date", "<=", to], ["docstatus", "in", [1, 2]], ["is_return", "=", 0], soldBy(rep)];
  const factory = isFactory(rep);
  const [rows, lines] = await Promise.all([
    listAs<{ name: string; customer: string; customer_name: string; grand_total: number; rounded_total: number; outstanding_amount: number; posting_date: string; posting_time: string; docstatus: number; remarks: string | null; owner?: string }>({
      doctype: "Sales Invoice",
      filters,
      fields: ["name", "customer", "customer_name", "grand_total", "rounded_total", "outstanding_amount", "posting_date", "posting_time", "docstatus", "remarks", "owner"],
      group_by: `${SI}.name`,
      order_by: `${SI}.posting_date desc, ${SI}.posting_time desc, ${SI}.creation desc`,
    }),
    listAs<{ name: string; item_code: string; qty: number; warehouse?: string; uom?: string; sold_uom?: string; units?: number; note?: string | null }>({
      doctype: "Sales Invoice",
      filters,
      fields: ["name", `${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`, ...(factory ? [`${child}.warehouse as warehouse`, `${child}.stock_uom as uom`, `${child}.uom as sold_uom`, `${child}.description as note`, `sum(${child}.qty) as units`] : [])],
      group_by: `${SI}.name, ${child}.item_code${factory ? `, ${child}.warehouse, ${child}.stock_uom, ${child}.uom, ${child}.description` : ""}`,
    }),
  ]);
  const names = rows.map((r) => r.name);
  const PER = "`tabPayment Entry Reference`";
  const [pays, comments, setup, changes, adjs] = names.length
    ? await Promise.all([
        listAs<{ name: string; ref: string; mode_of_payment: string | null; paid_to: string | null; remarks: string | null; posting_date: string; reference_no: string | null; amount: number }>({
          doctype: "Payment Entry",
          filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", names]],
          fields: ["name", `${PER}.reference_name as ref`, "mode_of_payment", "paid_to", "remarks", "posting_date", "reference_no", `sum(${PER}.allocated_amount) as amount`],
          group_by: `\`tabPayment Entry\`.name, ${PER}.reference_name`,
        }).catch(() => []),
        listAs<{ reference_name: string; content: string }>({
          doctype: "Comment",
          filters: [["reference_doctype", "=", "Sales Invoice"], ["reference_name", "in", names], ["content", "like", "%من تطبيق المناديب%"]],
          fields: ["reference_name", "content"],
        }).catch(() => []),
        paymentSetup().catch(() => null),
        // ✏️ تغييرات طريقة الدفع من الإدارة - the admin's payment-method changes
        import("./invoice-payments").then((m) => m.changesOfInvoices(names)).catch(() => null),
        // ✏️ تعديلات الفواتير (خصم / مرتجع / آجل) - invoice edits (discount / return / credit)
        adjustments(names).catch(() => new Map<string, InvoiceAdjustment>()),
      ])
    : [[], [], null, null, new Map<string, InvoiceAdjustment>()];
  const packets = new Map<string, number>();
  // الباكت من sales.products بس (المضغوط منهم) - packets from sales.products only (compressed charcoal included)
  const packetItems = productOfItem();
  // 🏪 الأكياس لوحدها، مش كسور باكت - bags on their own, not as packet fractions
  const bags = new Map<string, number>();
  const soldAsBag = (l: (typeof lines)[number]) => isBagLine(l.item_code, l.sold_uom) || (isRetailWarehouse(l.warehouse) && isRetailBag(l.item_code));
  for (const l of lines) if (soldAsBag(l)) bags.set(l.name, (bags.get(l.name) ?? 0) + num(l.units));
  for (const l of lines) if (packetItems.has(l.item_code) && !soldAsBag(l)) packets.set(l.name, (packets.get(l.name) ?? 0) + packetsOf(l.item_code, num(l.qty)));
  // 🛍️ المصنع: عدد الشكاير ومخازن كل فاتورة (للنوع) - the factory: each invoice's sack count and warehouses (for its kind)
  const sackOf = new Map<string, { qty: number; kg: number; weighed: number; warehouses: string[] }>();
  if (factory)
    for (const l of lines) {
      const x = sackOf.get(l.name) ?? { qty: 0, kg: 0, weighed: 0, warehouses: [] };
      x.warehouses.push(l.warehouse ?? "");
      // اللي بالوزن: كيلوهاته لوحدها، وعدد شكايره من وصف السطر - by weight: its kilos apart, and its sacks from the line's description
      const unit = unitOfUom(l.item_code, l.sold_uom);
      if (isWeight(unit)) {
        x.kg += num(l.units) * kgPer(unit);
        x.weighed += sacksOf(l.note);
      } else if (isSackLine(l.uom)) x.qty += num(l.qty);
      sackOf.set(l.name, x);
    }
  const people = factory ? await import("./erp-people").then((m) => m.peopleOf(rows.map((r) => r.owner ?? ""))) : null;
  const inRetail = (name: string) => (sackOf.get(name)?.warehouses ?? []).some(isRetailWarehouse);
  const saleOf = (r: { name: string; remarks: string | null; owner?: string }, adj: InvoiceAdjustment | undefined) => {
    if (!factory) return {};
    const x = sackOf.get(r.name);
    const returned = (test: (unit: SaleUnit | null, uom: string) => number) => (adj?.returnItems ?? []).reduce((s, i) => s + test(unitOfUom(i.code, i.uom), String(i.uom ?? "")) * i.qty, 0);
    const back = returned((unit, uom) => (!unit && isSackLine(uom) ? 1 : 0));
    const kg = Math.round(((x?.kg ?? 0) - returned((unit) => (isWeight(unit) ? kgPer(unit) : 0))) * 1000) / 1000;
    return { ...(kg ? { kg } : {}), by: people!(r.owner ?? "", r.remarks), saleKind: saleKindOf(r.remarks, x?.warehouses ?? [], !!x && x.qty + x.kg > 0), sacks: Math.round((x?.qty ?? 0) - back) + (kg > 0 ? x?.weighed ?? 0 : 0), source: saleSourceOf(x?.warehouses ?? []), bags: Math.round((bags.get(r.name) ?? 0) - (adj?.returnItems ?? []).reduce((s, i) => s + (isBagLine(i.code, i.uom) || (inRetail(r.name) && isRetailBag(i.code)) ? i.qty : 0), 0)) };
  };
  const labelOf = (account: string | null, mode: string | null) => {
    const number = walletNumberOf(setup, account);
    const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
    return w ? `${w.kind === "bank" ? METHOD_LABEL.instapay : METHOD_LABEL.vodafone} — ${w.label}` : mode ? METHOD_LABEL.cash : "دفعة";
  };
  const payOf = new Map<string, { text: string; amount: number }[]>();
  // تحويل آجل اتأكد: "تحويل — اتأكد" - a confirmed later transfer
  const { applyChanges } = await import("./invoice-payments");
  const byRef = new Map<string, { id: string; amount: number; account: string | null; mode: string | null; transfer: boolean; changed: boolean; day: string; col: boolean }[]>();
  for (const p of pays)
    byRef.set(p.ref, [...(byRef.get(p.ref) ?? []), { id: p.name, amount: money(num(p.amount)), account: p.paid_to, mode: p.mode_of_payment, transfer: TRANSFER_MARK.test(p.remarks ?? ""), changed: false, day: String(p.posting_date).slice(0, 10), col: isCollectionPayment(p) }]);
  // الطريقة الجديدة بعد تغيير الإدارة (✏️) - the new method after an admin change
  const boxOf = new Map<string, number>(); // 💼 نقدي يوم الفاتورة في خزنة المصنع (من غير التحصيل) - the invoice day's cash in the factory's box (no collections)
  const dayOfInvoice = new Map(rows.map((r) => [r.name, String(r.posting_date).slice(0, 10)]));
  byRef.forEach((lines, ref) => {
    const now = applyToCredit(applyChanges(lines, changes?.get(ref), (base) => ({ ...base, transfer: false, changed: true })), adjs.get(ref));
    if (factory) boxOf.set(ref, money(now.reduce((s, l) => s + (isFactoryBox(l.account) && !l.col && l.day === dayOfInvoice.get(ref) ? l.amount : 0), 0)));
    payOf.set(
      ref,
      now.map((l) => ({ text: (l.transfer ? "تحويل — اتأكد" : labelOf(l.account, l.mode)) + (l.changed ? " ✏️" : ""), amount: l.amount }))
    );
  });
  const tags = (name: string) => comments.filter((c) => c.reference_name === name).map((c) => String(c.content ?? ""));
  // ⏳ الدفعات المستنية اللي لسه متسجلتش (العلامة مش في أي دفعة) — من الباقي، مش آجل - pending payments not yet posted
  const { parsePending } = await import("./pending-payments");
  const pendingOf = (name: string, docstatus: number, remaining: number) => {
    if (docstatus !== 1 || remaining <= 0) return {};
    const marks = pays.filter((p) => p.ref === name).map((p) => String(p.remarks ?? ""));
    const sum = tags(name).map((t) => parsePending(t, name)).filter((x) => !!x && !marks.some((m) => m.includes(x.marker))).reduce((t, x) => t + x!.amount, 0);
    return sum > 0 ? { pendingPay: money(Math.min(sum, remaining)) } : {};
  };
  return rows.map((r) => {
    // بعد التعديلات: المرتجع بيطرح من الإجمالي والباكت، الخصم من الإجمالي - after edits: returns and discount
    const adj = adjs.get(r.name);
    const total = totalAfter(money(num(r.rounded_total) || num(r.grand_total)), adj);
    const remaining = Math.max(0, remainingAfter(money(num(r.outstanding_amount)), adj));
    const returnedPackets = (adj?.returnItems ?? []).reduce((s, i) => s + (packetItems.has(i.code) && !isBagLine(i.code, i.uom) && !(inRetail(r.name) && isRetailBag(i.code)) ? packetsOf(i.code, i.stockQty) : 0), 0);
    return {
      name: r.name,
      date: String(r.posting_date),
      time: String(r.posting_time ?? "").slice(0, 5),
      customerName: aliasText(r.customer_name),
      customer: r.customer,
      edited: !!adj?.edited,
      packets: Math.round((packets.get(r.name) ?? 0) - returnedPackets),
      total,
      paid: money(total - remaining),
      remaining,
      payments: payOf.get(r.name) ?? [],
      ...(factory ? { boxCash: boxOf.get(r.name) ?? 0 } : {}),
      cancelled: Number(r.docstatus) === 2,
      cancelRequested: false, // من قاعدة بياناتنا (withCancelStatus) - from our database (withCancelStatus)
      cancelStatus: null,
      editRequested: tags(r.name).some((t) => t.includes(EDIT_TAG)),
      ...pendingOf(r.name, Number(r.docstatus), remaining),
      addOnOf: addonOriginalOf(r.remarks),
      ...saleOf(r, adj),
    };
  });
}
const totalsOfRows = (rows: RepInvoiceRow[]) => {
  const live = rows.filter((i) => !i.cancelled);
  return {
    count: live.length,
    packets: live.reduce((s, i) => s + i.packets, 0),
    total: money(live.reduce((s, i) => s + i.total, 0)),
    paid: money(live.reduce((s, i) => s + i.paid, 0)),
    remaining: money(live.reduce((s, i) => s + i.remaining, 0)),
  };
};

// حالة طلبات الإلغاء من قاعدة بياناتنا فوق الفواتير (مش متكاشة، عشان قرار الداشبورد يبان على طول)
// The cancel request statuses from our database over the rows (not cached, so a dashboard decision shows at once)
async function withCancelStatus(rows: RepInvoiceRow[]): Promise<RepInvoiceRow[]> {
  const [statuses, transfers] = await Promise.all([
    cancelStatuses(rows.map((r) => r.name)).catch((e) => {
      console.error("[rep] cancel statuses failed:", e instanceof Error ? e.message : e);
      return new Map<string, CancelStatus>();
    }),
    // ⏳ التحويلات الآجلة اللي لسه موصلتش - the later transfers not yet confirmed
    transfersOfInvoices(rows.filter((r) => r.remaining > 0).map((r) => r.name)).catch(() => new Map<string, RepTransfer>()),
  ]);
  return rows.map((r) => {
    const status = statuses.get(r.name) ?? null;
    const t = transfers.get(r.name);
    return { ...r, cancelStatus: status, cancelRequested: status !== null, canDelete: canDeleteNow(r, status), transfer: t ? Math.min(r.remaining, transferLeft(t)) : 0 };
  });
}

// فواتير المندوب النهارده - the rep's invoices today
export async function repToday(rep: RepConfig): Promise<RepToday> {
  const today = erpToday();
  const invoices = await withCancelStatus(await repInvoiceRows(rep, today, today));
  return { invoices, totals: totalsOfRows(invoices) };
}

// فواتير يوم واحد - one day's invoices
export const repDayInvoices = async (rep: RepConfig, day: string) => withCancelStatus(await repInvoiceRows(rep, day, day));

// 📅 فواتير الشهر (لحد النهارده) - this month's invoices (up to today)
export async function repMonth(rep: RepConfig, monthRaw: unknown): Promise<RepMonthInvoices> {
  const today = erpToday();
  const month = typeof monthRaw === "string" && /^\d{4}-\d{2}$/.test(monthRaw) && monthRaw <= today.slice(0, 7) ? monthRaw : today.slice(0, 7);
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const to = last < today ? last : today;
  const [invoices, activity] = await Promise.all([withCancelStatus(await repInvoiceRows(rep, `${month}-01`, to)), dayActivity(rep, `${month}-01`, to)]);
  return { month, invoices, totals: totalsOfRows(invoices), ...activity };
}
// 💵 تحصيلاته يوم بيوم (أيام من غير بيع كمان) + إجمالي الشهر. الفشل = من غيرهم - his collections per day (days without a
// sale too) + the month's total. A failure = without them
async function dayActivity(rep: RepConfig, from: string, to: string): Promise<Pick<RepMonthInvoices, "activity" | "activityTotals">> {
  try {
    const cols = collectionStoreAvailable() ? await listLiveCollections(rep.id, from, to) : null;
    const activity: NonNullable<RepMonthInvoices["activity"]> = {};
    const totals = { collections: { amount: 0, count: 0 } };
    const add = (date: string, kind: "collections", amount: number) => {
      if (amount <= 0) return;
      const day = (activity[date] ??= {});
      const x = (day[kind] ??= { amount: 0, count: 0 });
      x.amount = money(x.amount + amount);
      x.count += 1;
      totals[kind].amount = money(totals[kind].amount + amount);
      totals[kind].count += 1;
    };
    for (const c of cols ?? []) {
      const row = collectionRow(c);
      add(row.date, "collections", row.amount);
    }
    return { activity, activityTotals: totals };
  } catch (e) {
    console.error("[rep] day activity failed:", e instanceof Error ? e.message : e);
    return {};
  }
}

// ✏️ طلب تعديل فاتورة متسجلة (التطبيق مش بيعدل ولا بيلغي فواتير متسجلة): تعليق على الفاتورة في ERPNext للحسابات
// An edit REQUEST for a submitted invoice (the app never edits / cancels submitted ones): a comment for accounts
export async function requestEdit(rep: RepConfig, name: string, noteRaw: unknown): Promise<void> {
  await invoiceReceipt(rep, name); // بتاعته؟ - his?
  const note = typeof noteRaw === "string" ? noteRaw.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (!note) throw new RepError("اكتب التعديل المطلوب");
  await erpPostAs(salesErpAuth(), `/api/resource/Comment`, {
    comment_type: "Comment",
    reference_doctype: "Sales Invoice",
    reference_name: name,
    content: `${EDIT_TAG} — ${rep.name} (${rep.van}): ${note}`,
  });
  forgetLists(rep);
}

// 🗑️ طلب إلغاء (مش إلغاء): بيتحفظ في قاعدة بياناتنا بس — مفيش أي كتابة في ERPNext. الحسابات بتلغي بنفسها
// A cancel REQUEST (not a cancel): stored in our database only — nothing is written to ERPNext; accounts cancel themselves
export async function requestCancel(rep: RepConfig, name: string, reasonRaw: unknown): Promise<CancelStatus> {
  if (!cancelStoreAvailable()) throw new RepError("طلبات الإلغاء مش متاحة دلوقتي (DATABASE_URL)", 503);
  const { receipt, details } = await cancelDetails(rep, name, reasonRaw);
  if (receipt.cancelled) throw new RepError("الفاتورة دي اتلغت خلاص");
  const saved = await addCancelRequest(details);
  if (!saved) throw new RepError("طلبات الإلغاء مش متاحة دلوقتي (DATABASE_URL)", 503);
  return saved.request.status;
}
// بيانات الفاتورة للطلب / لسطر المعلومة. بتقف لو مش بتاعة المندوب - the invoice's details for the request / info line; throws if it isn't this rep's
export async function cancelDetails(rep: RepConfig, name: string, reasonRaw: unknown): Promise<{ receipt: RepReceipt; details: CancelDetails }> {
  const receipt = await invoiceReceipt(rep, name); // بتاعته؟ (قراية بس) - theirs? (a read only)
  const reason = typeof reasonRaw === "string" ? reasonRaw.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  // الباكتات وتقسيم الدفع زي القايمة - packets and the payment split as in the list
  const row = receipt.cancelled ? undefined : (await repInvoiceRows(rep, receipt.date, receipt.date).catch(() => [] as RepInvoiceRow[])).find((r) => r.name === name);
  return {
    receipt,
    details: {
      invoice: name,
      repId: rep.id,
      repName: rep.name,
      van: rep.van,
      customer: receipt.customerName,
      postedAt: `${receipt.date} ${receipt.time}`.trim(),
      packets: row?.packets ?? 0,
      amount: receipt.total,
      payments: row?.payments ?? (receipt.payments ?? []).map((p) => ({ text: p.text, amount: p.amount })),
      remaining: receipt.remaining,
      reason,
    },
  };
}
// 🗑️ جوه مهلة الحذف؟ (بتتحسب مع كل قراية، والسيرفر بيتأكد تاني وقت الحذف) - inside the delete window? (per read; checked again on delete)
export const DELETE_HOURS = Math.max(0, Number((dashboardConfig.sales.repApp as { deleteHours?: number }).deleteHours ?? 48));
const canDeleteNow = (r: RepInvoiceRow, status: CancelStatus | null) => !r.cancelled && status !== "rejected" && status !== "approved" && Date.now() - cairoEpoch(`${r.date} ${r.time || "00:00"}:00`) < DELETE_HOURS * 3_600_000;

// 🛒 صفحة "منتجاتنا وأسعارنا" العامة (/prices): كل منتج بصورته ومقاسه وسعر الباكت / الكامل من قايمة الأسعار بس —
// مفيش أرصدة ولا تكاليف ولا عملاء. The public products & prices page: each product with its photo, size and the packet /
// full-pack price from the selling price list only — no stock, costs or customers
export type PublicProduct = { name: string; size: string | null; image: string | null; units: { label: string; rate: number }[] };
// الأصناف اللي ليها كارت من config (prices.products) بتتشال من هنا (اللي فاضل: 3 كيلو) - items with a config card are
// left out here (what remains: 3 كيلو)
export async function publicPriceList(): Promise<PublicProduct[]> {
  const configured = new Set(dashboardConfig.prices.products.map((p) => p.itemCode));
  const images = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.name, p.image ?? null]));
  const sizes = dashboardConfig.publicPrices.sizes;
  const entries = Object.entries(dashboardConfig.erp.stock.packaged).map(([name, variants]) => {
    const codes = Object.entries(variants)
      .map(([variant, map]) => ({ variant, code: ("itemCodes" in map ? (map.itemCodes as string[]) : [])[0] }))
      .filter((v): v is { variant: string; code: string } => !!v.code && !configured.has(v.code) && !offSale(v.code));
    return { name, codes };
  });
  const priceMap = await prices(entries.flatMap((e) => e.codes.map((c) => c.code)));
  return entries
    .map((e) => ({
      name: e.name,
      size: sizes[e.name] ?? null,
      image: images.get(e.name) ?? null,
      units: e.codes
        .map((c) => ({ label: c.code, rate: priceMap.get(c.code)?.rate ?? 0, full: c.variant === "كامل" }))
        .filter((u) => u.rate > 0)
        .sort((a, b) => Number(a.full) - Number(b.full))
        .map(({ label, rate }) => ({ label, rate })),
    }))
    .filter((p) => p.units.length > 0);
}

// ===== ⏳ تحويل آجل - transfers arriving later =====
// 🚫 فاتورة التحويل لسه سليمة في ERPNext؟ (قراية بس). ملغية (docstatus 2) أو اتمسحت = التحويل بيتقفل "الفاتورة اتلغت" ومفيش
// دفعة بتتحاول عليها. لو ERPNext مش بيرد مبنقفلش حاجة. الفاتورة السليمة بتتشاف تاني بعد دقيقة
// Is the transfer's invoice still valid in ERPNext? (read-only). Cancelled (docstatus 2) or deleted = the transfer is closed
// as "invoice cancelled" and no payment is attempted. If ERPNext doesn't answer nothing is closed. Valid ones re-checked after a minute
export const INVOICE_CANCELLED = "الفاتورة اتلغت في ERPNext";
export const INVOICE_DELETED = "الفاتورة اتمسحت من ERPNext";
const invoiceOk = new Map<string, number>(); // فاتورة سليمة ← إمتى اتشافت - a valid invoice → when it was checked
export async function voidCancelledTransfers<T extends Pick<RepTransfer, "id" | "invoice" | "status">>(list: T[]): Promise<Set<number>> {
  const open = list.filter((t) => t.status === "pending" || t.status === "submitted_by_rep");
  const now = Date.now();
  const toCheck = Array.from(new Set(open.map((t) => t.invoice).filter((inv) => now - (invoiceOk.get(inv) ?? 0) > 60_000)));
  const voided = new Set<number>();
  if (!toCheck.length) return voided;
  let rows: { name: string; docstatus: number }[];
  try {
    rows = (
      await erpPost<{ message: { name: string; docstatus: number }[] }>("/api/method/frappe.client.get_list", {
        doctype: "Sales Invoice",
        filters: [["name", "in", toCheck]],
        fields: ["name", "docstatus"],
        limit_page_length: 0,
      })
    ).message ?? [];
  } catch (error) {
    console.error("[transfers] invoice check failed:", error instanceof Error ? error.message : error);
    return voided;
  }
  const state = new Map(rows.map((r) => [r.name, Number(r.docstatus)]));
  // لو ولا فاتورة رجعت والقايمة كبيرة = غالبا مشكلة صلاحية، مش مسح: منقفلش حاجة - none back from many = likely a permission issue: close nothing
  if (rows.length === 0 && toCheck.length > 3) return voided;
  const cancelled: number[] = [];
  const deleted: number[] = [];
  for (const t of open) {
    if (!toCheck.includes(t.invoice)) continue;
    const ds = state.get(t.invoice);
    if (ds === 2) cancelled.push(t.id);
    else if (ds === undefined) deleted.push(t.id);
    else invoiceOk.set(t.invoice, now);
  }
  if (cancelled.length) await voidTransfers(cancelled, INVOICE_CANCELLED);
  if (deleted.length) await voidTransfers(deleted, INVOICE_DELETED);
  for (const id of [...cancelled, ...deleted]) voided.add(id);
  if (voided.size) console.log(`[transfers] closed ${voided.size} transfer(s): invoice cancelled / deleted`);
  return voided;
}
// القايمة بعد الفحص (اللي اتقفلت بتظهر "الفاتورة اتلغت") - the list after the check (closed ones show as void)
export async function checkedTransfers(repId: string | null, days = 7): Promise<RepTransfer[] | null> {
  const list = await listTransfers(repId, days);
  if (!list) return list;
  const voided = await voidCancelledTransfers(list);
  return voided.size ? listTransfers(repId, days) : list;
}
// المندوب: تحويلاته المفتوحة + اللي اتقفلت آخر 7 أيام (من غير مسار الصورة) - the rep: his open transfers + closed in 7 days
export async function repTransfers(rep: RepConfig): Promise<RepTransfer[]> {
  if (!transferStoreAvailable()) throw new RepError("التحويلات مش متاحة دلوقتي (قاعدة البيانات مش متوصلة)", 503);
  // اللي لسه محتاجة حاجة بس (مستني / مستني تأكيد / رجع): اللي اتأكد بيختفي على طول ويبان في تفاصيل الفاتورة بس
  // Only those still needing action (pending / awaiting confirmation / sent back): confirmed ones disappear at once
  const list = ((await checkedTransfers(rep.id, 0)) ?? []).filter((t) => t.status === "pending" || t.status === "submitted_by_rep" || t.status === "approving");
  return list.map((t) => ({ ...t, submission: t.submission ? { ...t.submission, photo: t.submission.photo ? "yes" : null } : null }));
}

const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
// المندوب بيكتب اللي وصل (مبلغ ≤ الباقي، فودافون كاش + محفظة / انستاباي، المرجع، الوقت، صورة اختيارية) — مفيش كتابة في ERPNext
// The rep reports what arrived (amount ≤ what's left, wallet / InstaPay, reference, time, optional photo) — no ERPNext write
export async function repSubmitTransfer(rep: RepConfig, body: Record<string, unknown>): Promise<{ transfer: RepTransfer; warning: string | null }> {
  const id = Number(body.id);
  if (!Number.isInteger(id)) throw new RepError("طلب غلط");
  const t = await getTransfer(id);
  if (!t || t.repId !== rep.id) throw new RepError("التحويل ده مش موجود", 404);
  if (t.status !== "pending") throw new RepError(t.status === "approved" ? "التحويل ده اتأكد خلاص" : t.status === "void" ? "🚫 الفاتورة دي اتلغت — التحويل اتقفل" : "التحويل ده مستني تأكيد الإدارة خلاص", 409);
  const left = transferLeft(t);
  const amount = money(Math.max(0, num(body.amount)));
  if (!(amount > 0)) throw new RepError("اكتب المبلغ اللي وصل");
  if (amount > left + 0.001) throw new RepError(`المبلغ أكبر من الباقي (${left})`);
  const method: TransferMethod = body.method === "instapay" ? "instapay" : "vodafone";
  const targets = await payTargets(rep);
  const target = method === "instapay" ? targets.instapay[0] : targets.vodafone.find((w) => w.id === body.target);
  if (!target) throw new RepError(method === "vodafone" ? "اختار المحفظة اللي التحويل وصلها" : "حساب انستاباي مش متظبط");
  if (target.problem) throw new RepError(`مينفعش تستلم على "${target.label}": ${target.problem}`);
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const ref = clean(body.ref, 80);
  if (!ref) throw new RepError("اكتب رقم / اسم اللي حوّل أو رقم العملية");
  // الصورة (اختيارية): private في Vercel Blob، بتتفتح من الداشبورد بس - the photo (optional): private, opened from the dashboard only
  let photo: string | null = null;
  let warning: string | null = null;
  if (typeof body.photo === "string" && body.photo) {
    const m = PHOTO.exec(body.photo);
    if (!m) throw new RepError("الصورة مش مقروءة — صوّرها تاني");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length > 3 * 1024 * 1024) throw new RepError("الصورة كبيرة أوي");
    if (!blobConfigured()) warning = "الصورة ما اتحفظتش (التخزين مش متظبط) — التحويل اتبعت من غيرها";
    else {
      const blob = await put(`rep-transfers/${t.id}-${Date.now()}.${m[1] === "jpeg" ? "jpg" : m[1]}`, bytes, {
        access: "private",
        addRandomSuffix: true,
        contentType: `image/${m[1]}`,
        token: blobToken(),
      });
      photo = blob.pathname;
    }
  }
  const saved = await submitTransfer(t.id, rep.id, {
    amount, method, target: target.id, targetLabel: `${METHOD_LABEL[method]} — ${target.label}`, ref, time: clean(body.time, 30), photo, at: new Date().toISOString(),
  });
  if (!saved) throw new RepError("التحويل ده اتغيرت حالته — حدّث الصفحة", 409);
  return { transfer: { ...saved, submission: saved.submission ? { ...saved.submission, photo: saved.submission.photo ? "yes" : null } : null }, warning };
}

// ✅ وصل (الداشبورد): Payment Entry جديدة على الفاتورة بالمبلغ اللي اتأكد على محفظة / حساب المندوب. قفل approving + علامة
// [rep-transfer:id:n] في remarks: الضغط مرتين أو الإعادة بعد timeout عمرها ما بتعمل دفعتين
// ✅ Received (dashboard): a NEW Payment Entry against the invoice for the confirmed amount into the reported wallet /
// account. An "approving" lock + a [rep-transfer:id:n] marker in remarks: a double click or a retry never makes two
export async function approveTransfer(id: number, amountRaw: unknown): Promise<RepTransfer> {
  const t = await getTransfer(id);
  if (!t) throw new RepError("التحويل ده مش موجود", 404);
  // 🚫 الفاتورة اتلغت / اتمسحت؟ مفيش دفعة تتحاول عليها - the invoice cancelled / deleted? no payment is attempted
  if (t.status === "submitted_by_rep") invoiceOk.delete(t.invoice);
  if ((await voidCancelledTransfers([t])).size) {
    const v = await getTransfer(id);
    throw new RepError(`🚫 ${v?.voidReason ?? INVOICE_CANCELLED} (${t.invoice}) — مينفعش يتسجل عليها دفعة. التحويل اتقفل، وتقدر تمسحه`, 409);
  }
  if (t.status === "void") throw new RepError(`🚫 ${t.voidReason ?? INVOICE_CANCELLED} (${t.invoice}) — مينفعش يتسجل عليها دفعة`, 409);
  if (t.status !== "submitted_by_rep" && t.status !== "approving") throw new RepError("التحويل ده مش مستني تأكيد", 409);
  const sub = t.submission;
  if (!sub) throw new RepError("المندوب لسه ما كتبش اللي وصل", 409);
  const rep = repById(t.repId);
  if (!rep) throw new RepError(`المندوب ${t.repId} مش في الكونفج`);
  const left = transferLeft(t);
  const amount = money(amountRaw === undefined || amountRaw === null || amountRaw === "" ? sub.amount : Math.max(0, num(amountRaw)));
  if (!(amount > 0) || amount > left + 0.001) throw new RepError(`المبلغ لازم يبقى بين 1 و ${left}`);
  if (t.status === "submitted_by_rep" && !(await lockTransfer(t.id))) throw new RepError("حد تاني بيأكده دلوقتي — حدّث الصفحة", 409);
  const marker = `[rep-transfer:${t.id}:${t.payments.length + 1}]`;
  const auth = salesErpAuth();
  let peName: string | null = null;
  try {
    // اتعملت قبل كده (الرد ضاع)؟ - already made (the reply got lost)?
    const found = await listAs<{ name: string }>({
      doctype: "Payment Entry",
      filters: [["remarks", "like", `%${marker}%`], ["docstatus", "!=", 2]],
      fields: ["name"],
      limit_page_length: 1,
    });
    peName = found[0]?.name ?? null;
    if (!peName) {
      const targets = await payTargets(rep);
      const target = sub.method === "instapay" ? targets.instapay[0] : targets.vodafone.find((w) => w.id === sub.target);
      if (!target || target.problem) throw new RepError(`مينفعش تستلم على "${sub.targetLabel}": ${target?.problem ?? "المحفظة مش موجودة"}`);
      await assertNotMainTreasury(rep, target.account);
      // 📅 على يوم الفاتورة مش يوم التأكيد (كانت بتتسجل النهارده، فتبان في جدول يوم الفاتورة ومش في إجمالياته)، ومعاها العلامة عشان
      // ERPNext ميمسحهاش (من غيرها الإعادة ممكن تعمل دفعتين) - on the invoice's day, not the approval day (it was posted today: in
      // the invoice day's table but not its totals), with the marker so ERPNext keeps it (without it a retry could pay twice)
      const { correctionDay, invoiceDates } = await import("./correction-days");
      const day = (await invoiceDates([t.invoice])).get(t.invoice);
      if (!day) throw new RepError(`مش قادر أقرا تاريخ الفاتورة ${t.invoice} — جرب تاني`, 503);
      peName = await paymentForInvoice(auth, {
        invoice: t.invoice,
        amount,
        target,
        date: correctionDay(day),
        marker,
        ref: sub.ref,
        remarks: `تحويل آجل — ${rep.name} — ${t.invoice} — ${sub.targetLabel} — ${sub.ref}${sub.time ? ` — ${sub.time}` : ""} ${marker}`,
      });
    }
  } catch (error) {
    await unlockTransfer(t.id).catch(() => {});
    if (error instanceof RepError) throw error;
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`[transfers] payment for ${t.invoice} failed:`, msg);
    if (/cancelled document|cancelled/i.test(msg)) {
      invoiceOk.delete(t.invoice);
      await voidCancelledTransfers([{ ...t, status: "submitted_by_rep" }]).catch(() => null);
      throw new RepError(`🚫 الفاتورة ${t.invoice} اتلغت في ERPNext — مينفعش يتسجل عليها دفعة. التحويل اتقفل، وتقدر تمسحه`, 409);
    }
    throw new RepError(`الدفعة ما اتسجلتش في ERPNext: ${erpReasonAr(msg)}`, 502);
  }
  const done = await confirmTransfer(t.id, { name: peName, amount, ref: sub.ref });
  forgetLists(rep);
  if (!done) throw new RepError("الدفعة اتعملت بس الحالة ما اتحدثتش — حدّث الصفحة", 500);
  return done;
}

// ❌ موصلش: يرجع للمندوب بالسبب - not received: back to the rep with the reason
export async function declineTransfer(id: number, reasonRaw: unknown): Promise<RepTransfer> {
  const reason = typeof reasonRaw === "string" ? reasonRaw.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!reason) throw new RepError("اكتب السبب");
  const done = await rejectTransfer(id, reason);
  if (!done) throw new RepError("التحويل ده مش مستني تأكيد", 409);
  return done;
}

// ===== 💵 تحصيل (فلوس على المديونية من غير بيع) - collections (money against the debt, no sale) =====
// السيرفر بيقرر كل حاجة: العميل من خطه، المبلغ ≤ المديونية دلوقتي (من GL، ناقص تحويلات تحصيل لسه متأكدتش)، والحساب من
// نفس تعيين الفاتورة (payTargets). التحصيل دايما فلوس دخلت: نقدي / فودافون كاش / انستاباي (أو تقسيم منهم) = Payment Entry
// جديدة (Receive) على أقدم فواتير العميل الأول (FIFO). مفيش تحويل مستني ولا آجل، ومفيش إلغاء / تعديل / مسح
// The server decides everything: a customer of his route, the amount ≤ the debt now (from the GL, minus collection
// transfers not yet confirmed), and the account from the invoice's own mapping (payTargets). Cash / Vodafone Cash / InstaPay
// = a NEW Payment Entry (Receive) over the customer's oldest invoices first (FIFO); ⏳ transfer = a rep_transfers row (kind
// collection) the office confirms from the same transfers sheet. Never a cancel / edit / delete

// فواتير العميل المفتوحة، الأقدم الأول - the customer's open invoices, oldest first
export async function openInvoicesOf(customer: string): Promise<{ name: string; outstanding: number }[]> {
  const rows = await listAs<{ name: string; outstanding_amount: number }>({
    doctype: "Sales Invoice",
    filters: [["customer", "=", customer], ["docstatus", "=", 1], ["outstanding_amount", ">", 0], ["company", "=", app.company]],
    fields: ["name", "outstanding_amount"],
    order_by: "posting_date asc, creation asc",
  });
  return rows.map((r) => ({ name: r.name, outstanding: money(num(r.outstanding_amount)) })).filter((r) => r.outstanding > 0);
}
const receivableCache = cached<string>(60 * 60_000);
export const receivableAccount = () =>
  receivableCache("all", async () => {
    const rows = await listAs<{ default_receivable_account: string | null }>({ doctype: "Company", filters: [["name", "=", app.company]], fields: ["default_receivable_account"] });
    const a = rows[0]?.default_receivable_account;
    if (!a) throw new RepError(`الشركة ${app.company} ملهاش Default Receivable Account في ERPNext`);
    return a;
  });

// Payment Entry جديدة (Receive) من العميل على حساب المحفظة / الخزنة، موزعة على أقدم فواتيره (FIFO). اللي يزيد عن الفواتير
// (رصيد افتتاحي / قيد) بيفضل unallocated على العميل. بترجع اسمها
// A NEW Payment Entry (Receive) from the customer into the wallet / cash box, allocated to his oldest invoices (FIFO).
// Anything above the invoices (opening balance / journal) stays unallocated on the customer. Returns its name
export async function collectionPayment(auth: string, p: { customer: string; amount: number; target: RepPayTarget; ref: string; remarks: string }): Promise<string> {
  const open = await openInvoicesOf(p.customer);
  let left = p.amount;
  const refs: { reference_doctype: string; reference_name: string; allocated_amount: number }[] = [];
  for (const inv of open) {
    if (left <= 0.001) break;
    const a = money(Math.min(left, inv.outstanding));
    refs.push({ reference_doctype: "Sales Invoice", reference_name: inv.name, allocated_amount: a });
    left = money(left - a);
  }
  let pe: Record<string, unknown>;
  if (refs.length) {
    // نفس قالب ERPNext بتاع دفعة الفاتورة (الحسابات والعملة)، والتوزيع بتاعنا - ERPNext's own invoice-payment template, our allocation
    const { message } = await erpPostAs<{ message: Record<string, unknown> }>(auth, "/api/method/erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry", {
      dt: "Sales Invoice", dn: refs[0].reference_name, party_amount: p.amount,
    });
    pe = message;
    const base = ((pe.references as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
    pe.references = refs.map((r, i) => (i === 0 ? { ...base, ...r } : r));
  } else {
    pe = { doctype: "Payment Entry", payment_type: "Receive", party_type: "Customer", party: p.customer, company: app.company, paid_from: await receivableAccount(), references: [] };
  }
  pe.payment_type = "Receive";
  pe.posting_date = erpToday();
  pe.mode_of_payment = p.target.mode;
  pe.paid_to = p.target.account;
  pe.paid_amount = p.amount;
  pe.received_amount = p.amount;
  pe.reference_no = p.ref || /COL-\d+/.exec(p.remarks)?.[0] || "تحصيل";
  pe.reference_date = erpToday();
  pe.cost_center = app.costCenter;
  pe.branch = app.branch;
  pe.remarks = p.remarks;
  pe.docstatus = 1;
  return erpCollectionPayment(auth, pe);
}

export async function peByMarker(marker: string): Promise<string | null> {
  const rows = await listAs<{ name: string }>({ doctype: "Payment Entry", filters: [["remarks", "like", `%${marker}%`], ["docstatus", "!=", 2]], fields: ["name"], limit_page_length: 1 });
  return rows[0]?.name ?? null;
}

// 💳 مديونيات عملاء خطه (GL، موجب = عليه): للقايمة "اللي عليهم فلوس الأول". كاش 60 ثانية - his route customers' balances
const balancesCache = cached<Map<string, number>>(60_000);
export async function routeBalances(rep: RepConfig): Promise<Record<string, number>> {
  const [all, route] = await Promise.all([
    balancesCache("all", async () => {
      const rows = await list<{ party: string; debit: number | null; credit: number | null }>({
        doctype: "GL Entry",
        filters: [["party_type", "=", "Customer"], ["account", "=", await debtAccount()], ["is_cancelled", "=", 0], ["company", "=", app.company]],
        fields: ["party", "sum(debit) as debit", "sum(credit) as credit"],
        group_by: "party",
      });
      return new Map(rows.map((r) => [r.party, money(num(r.debit) - num(r.credit))]));
    }),
    routeCustomers(rep),
  ]);
  const out: Record<string, number> = {};
  for (const id of Array.from(route.ids)) {
    const b = all.get(id) ?? 0;
    if (b >= 0.5) out[id] = b;
  }
  return out;
}

// فلوس دخلت بس (مفيش ⏳ تحويل مستني ولا آجل) - money received only (no pending transfer, no credit)
const COLLECTION_METHODS: CollectionMethod[] = ["cash", "vodafone", "instapay"];
const cairoParts = (iso: string) => ({ date: cairoDateOf(iso), time: cairoTimeOf(iso) });
const partText = (p: CollectionPart) => [p.targetLabel, p.ref && `رقم ${p.ref}`].filter(Boolean).join(" · ");

// إيصال التحصيل (من سجل Neon، من غير ما نسأل ERPNext) - the collection receipt (from the Neon log, no ERPNext call)
// المديونية بعد = قبل − اللي اتسجل − خصم التسوية (بتتحسب، عشان التعديلات تبان) - after = before − recorded − discount (derived)
const afterOf = (c: RepCollection, discount: number) =>
  c.balanceBefore === null ? c.balanceAfter : money(c.balanceBefore - c.parts.filter((p) => p.state === "posted").reduce((s, p) => s + p.amount, 0) - discount);

export function collectionReceipt(c: RepCollection, copy = false, discount = 0): RepReceipt {
  const rep = repById(c.repId);
  const { date: entered, time } = cairoParts(c.createdAt);
  const date = c.movedDay ?? entered; // 📅 اتنقل = اليوم الجديد - moved = the new day
  const done = c.parts.filter((p) => p.state === "posted" && p.amount > 0);
  const paid = money(done.reduce((s, p) => s + p.amount, 0));
  const failed = c.parts.filter((p) => p.state === "failed" || p.state === "pending");
  return {
    kind: "collection",
    name: c.receiptNo,
    temporary: false,
    date,
    time,
    repName: c.repName,
    van: c.van,
    ...(rep && isFactory(rep) ? { factory: true } : {}),
    customerName: c.customerName,
    customerAddress: c.area || null,
    items: [],
    subtotal: paid,
    discount: 0,
    total: paid,
    paid,
    remaining: 0,
    paymentMethod: done.map(partText).join(" + ") || null,
    paymentNumbers: done.flatMap((p) => (p.method === "vodafone" ? walletPhones(p.target) : [])),
    payments: c.parts
      .filter((p) => p.amount > 0)
      .map((p) => ({ text: partText(p), amount: p.amount, numbers: p.method === "vodafone" ? walletPhones(p.target) : [], ...(p.state === "failed" || p.state === "pending" ? { failed: true } : {}) })),
    previousBalance: c.balanceBefore,
    newBalance: afterOf(c, discount),
    ...(discount > 0 ? { settlementDiscount: discount } : {}),
    companyName: app.companyName,
    thanks: app.thanks,
    note: c.note || null,
    ...(copy ? { copy: true } : {}),
    paymentError: failed.length
      ? `${failed.length === c.parts.length ? "التحصيل" : "جزء من التحصيل"} ما اتسجلش${failed[0]?.error ? ` (${failed[0].error})` : ""} — جرب تاني`
      : c.discountWanted > 0 && discount < c.discountWanted - 0.004
        ? `🏷️ خصم التسوية (${c.discountWanted.toLocaleString("en-US")}) ما اتسجلش — اضغط حفظ تاني (مش هيتسجل مرتين)`
        : null,
  };
}
// الإيصال بخصم التسوية اللي اتعمل - the receipt with the settlement discount done
// 🛡️ مستندات التحصيل في ERPNext (للرد → سجل العمليات، عشان الأدمن يقدر يلغيها من هناك بس) - its ERPNext documents (for the admin log)
async function collectionDocs(c: RepCollection): Promise<string[]> {
  const { collectionEditsOf } = await import("./collection-edits");
  const edits = await collectionEditsOf([c.receiptNo]);
  return [...c.parts.map((p) => p.pe), ...(edits.get(c.receiptNo) ?? []).flatMap((e) => e.docs.map((d) => d.name))].filter((x): x is string => !!x);
}
export async function collectionReceiptFull(c: RepCollection, copy = false): Promise<RepReceipt> {
  const { collectionEditsOf, discountDone } = await import("./collection-edits");
  const edits = await collectionEditsOf([c.receiptNo]);
  await loadPriceVersions(); // 📱 أرقام المحافظ جاهزة - the wallet numbers are ready
  return collectionReceipt(c, copy, discountDone(edits.get(c.receiptNo)));
}
// 🏷️ خصم التسوية اللي اتطلب مع التحصيل (مرة واحدة بمفتاح التحصيل) - the discount asked with the collection (once, keyed by it)
async function settleDiscount(rep: RepConfig, c: RepCollection): Promise<void> {
  if (!(c.discountWanted > 0) || c.status === "failed" || c.status === "posting") return;
  const { applyCollectionEdit } = await import("./collection-edits");
  try {
    await applyCollectionEdit({ kind: "col_discount", collection: c.id, amount: c.discountWanted, key: `coldisc-${c.uuid}` }, { rep, by: rep.name });
  } catch (e) {
    console.error(`[rep] collection ${c.receiptNo} discount failed:`, e instanceof Error ? e.message : e);
  }
}

export async function createCollection(rep: RepConfig, body: Partial<RepCollectionRequest>): Promise<{ receipt: RepReceipt; existing: boolean; docs: string[] }> {
  if (!collectionStoreAvailable()) throw new RepError("التحصيل مش متاح دلوقتي (قاعدة البيانات مش متوصلة)", 503);
  const uuid = typeof body.uuid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.uuid) ? body.uuid : "";
  if (!uuid) throw new RepError("uuid is required");
  // 🧯 Neon واقف؟ التحصيل بيتسجل في ERPNext برضه (كل جزء بالـ marker بتاعه = مفيش تكرار)، والصف بيستنى في الطابور
  // Neon down? The collection is still recorded in ERPNext (each part by its marker = no duplicate); the row waits in the queue
  let neonDown = false;
  const existing = await collectionByUuid(uuid).catch((e) => {
    if (!isNeonError(e)) throw e;
    neonDown = true;
    return null;
  });
  if (existing && existing.repId !== rep.id) throw new RepError("طلب غلط", 403);
  // اتسجل قبل كده (الرد ضاع / ضغطة تانية) = نفس الإيصال - already recorded (a lost reply / a second tap) = the same receipt
  if (existing?.status === "posted") {
    await settleDiscount(rep, existing);
    return { receipt: await collectionReceiptFull(existing), existing: true, docs: await collectionDocs(existing) };
  }
  if (existing?.status === "cancelled") throw new RepError("🚫 التحصيل ده اتلغى — اعمل تحصيل جديد", 409);
  if (existing?.status === "posting" && Date.now() - Date.parse(existing.updatedAt) < 90_000) throw new RepError("التحصيل ده بيتسجل دلوقتي — استنى ثواني", 409, { busy: true });

  const customer = existing?.customer ?? (typeof body.customer === "string" ? body.customer.trim() : "");
  if (!customer) throw new RepError("اختار العميل");
  // 🔒 عميل من خطه بس (لازم القايمة تتحمل) - only a customer of his route (the list must load)
  const route = await routeCustomers(rep);
  const picked = route.list.find((c) => c.id === customer);
  if (!picked) throw new RepError("العميل ده مش على خطك — اختار عميل من قايمتك", 403);

  // الأجزاء (المحفوظة لو دي إعادة، وإلا اللي جاية) - the parts (the stored ones on a retry, else the ones sent)
  let parts: CollectionPart[];
  let note: string;
  let discountWanted = 0;
  if (existing) {
    parts = existing.parts;
    note = existing.note;
    discountWanted = existing.discountWanted;
  } else {
    // 🏷️ خصم تسوية (اختياري) - an optional settlement discount
    discountWanted = money(Math.max(0, num(typeof body.discount === "string" ? latinDigits(body.discount) : body.discount)));
    const cleanRef = (v: unknown) => (typeof v === "string" ? v.replace(new RegExp("[^\\p{L}\\p{N}\\-/ ]", "gu"), "").trim().slice(0, 40) : "");
    const amountOf = (v: unknown) => money(Math.max(0, num(typeof v === "string" ? latinDigits(v) : v)));
    const wanted = (Array.isArray(body.payments) ? body.payments : [])
      .slice(0, 4)
      .map((p) => ({ method: p?.method as CollectionMethod, target: typeof p?.target === "string" ? p.target : null, amount: amountOf(p?.amount), ref: cleanRef(p?.ref) }))
      .filter((p) => p.amount > 0);
    if (wanted.some((p) => !COLLECTION_METHODS.includes(p.method))) throw new RepError("طريقة الدفع دي مش للتحصيل — اختار نقدي / فودافون كاش / انستاباي");
    const total = money(wanted.reduce((s, p) => s + p.amount, 0));
    if (!(total > 0)) throw new RepError("اكتب مبلغ التحصيل");
    // ✂️ الأجزاء لازم تساوي مبلغ التحصيل بالظبط - the parts must add up to the collection amount exactly
    if (typeof body.amount !== "number" || !Number.isFinite(body.amount)) throw new RepError("مبلغ التحصيل ناقص");
    if (Math.abs(body.amount - total) > 0.009) throw new RepError(`مجموع الأجزاء ${total.toLocaleString("en-US")} مش زي مبلغ التحصيل ${body.amount.toLocaleString("en-US")} — راجع المبالغ`);
    parts = [];
    for (const w of wanted) {
      const { method, target } = await chosenTarget(rep, w.method, w.target);
      parts.push({ method, target: method === "cash" ? null : target.id, targetLabel: method === "cash" ? METHOD_LABEL.cash : `${METHOD_LABEL[method]} — ${target.label}`, account: target.account, mode: target.mode, amount: w.amount, ref: w.ref, state: "pending", pe: null, error: null });
    }
    note = clean(body.note, 200);
  }

  // 💳 المديونية دلوقتي (السيرفر، مش الموبايل) - the debt now (the server, not the phone)
  const balance = await customerBalance(customer);
  const available = money(balance);
  const toDo = money(parts.filter((p) => p.state === "pending" || p.state === "failed").reduce((s, p) => s + p.amount, 0));
  if (!(available > 0)) throw new RepError("العميل ده ملوش مديونية دلوقتي", 400, { balance: available });
  if (toDo > available + 0.01) throw new RepError(`المبلغ أكبر من المديونية (${available.toLocaleString("en-US")} ج.م)`, 400, { balance: available });
  if (!existing && toDo + discountWanted > available + 0.01)
    throw new RepError(`التحصيل + خصم التسوية (${money(toDo + discountWanted).toLocaleString("en-US")}) أكبر من المديونية (${available.toLocaleString("en-US")} ج.م)`, 400, { balance: available });

  const total = money(parts.reduce((s, p) => s + p.amount, 0));
  const lockInput = { uuid, repId: rep.id, repName: rep.name, van: rep.van, customer, customerName: picked.name, amount: total, parts, note, balanceBefore: existing?.balanceBefore ?? balance, discountWanted, area: picked.address ?? picked.area ?? "" };
  const lock = neonDown
    ? tempCollection(lockInput)
    : await lockCollection(lockInput).catch((e) => {
        if (!isNeonError(e)) throw e;
        neonDown = true;
        return tempCollection(lockInput);
      });
  if (!lock) {
    const now = await collectionByUuid(uuid);
    if (now?.status === "posted") return { receipt: await collectionReceiptFull(now), existing: true, docs: await collectionDocs(now) };
    throw new RepError("التحصيل ده بيتسجل دلوقتي — استنى ثواني", 409, { busy: true });
  }
  parts = lock.parts;
  const auth = salesErpAuth();
  let down = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.state === "posted") continue;
    try {
      const marker = `[rep-collection:${uuid}:${i + 1}]`;
      const target: RepPayTarget = { id: part.target ?? "rep", label: part.targetLabel, mode: part.mode, account: part.account, problem: null };
      await assertNotMainTreasury(rep, target.account);
      const pe =
        (await peByMarker(marker)) ??
        (await collectionPayment(auth, {
          customer,
          amount: part.amount,
          target,
          ref: part.ref,
          // "تحصيل - <المندوب> - <رقم الإيصال> (جزء x من n)" — كل جزء Payment Entry لوحده على حسابه - every part its own PE on its account
          remarks: `تحصيل - ${rep.name} - ${lock.receiptNo}${parts.length > 1 ? ` (جزء ${i + 1} من ${parts.length})` : ""} — ${part.targetLabel}${note ? ` — ${note}` : ""} ${marker}`,
        }));
      parts[i] = { ...part, state: "posted", pe, error: null };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`[rep] collection ${lock.receiptNo} part ${i + 1} failed:`, msg);
      // ERPNext مردش: ممكن تكون اتعملت — الإعادة بتدوّر بالـ marker الأول - no answer: it may exist; a retry looks it up first
      if (erpDown(error)) {
        down = true;
        parts[i] = { ...part, state: "pending", error: "ERPNext مش بيرد" };
      } else parts[i] = { ...part, state: "failed", error: error instanceof RepError ? error.message : erpReasonAr(msg) };
    }
    if (!neonDown) await saveCollectionParts(lock.id, parts).catch(() => {});
  }
  const ok = parts.filter((p) => p.state === "posted");
  const status: RepCollection["status"] = ok.length === parts.length ? "posted" : ok.length === 0 ? "failed" : "partial";
  const before = lock.balanceBefore ?? balance;
  const after = money(before - ok.reduce((s, p) => s + p.amount, 0));
  const saved: RepCollection = neonDown
    ? { ...lock, parts, status, balanceAfter: after }
    : ((await finishCollection(lock.id, status, parts, after, parts.find((p) => p.error)?.error ?? null).catch(async (e) => {
        if (!isNeonError(e)) throw e;
        neonDown = true;
        return null;
      })) ?? { ...lock, parts, status, balanceAfter: after });
  if (neonDown) await queueCollectionRow(saved);
  if (status === "failed") {
    if (down) throw new RepError("ERPNext مش بيرد دلوقتي — اضغط حفظ تاني (مش هيتسجل مرتين)", 503, { retry: true });
    throw new RepError(`التحصيل ما اتسجلش: ${parts.find((p) => p.error)?.error ?? "حصلت مشكلة"}`, 502, { retry: true });
  }
  if (neonDown) return { receipt: collectionReceipt(saved), existing: false, docs: saved.parts.map((p) => p.pe).filter((x): x is string => !!x) };
  await settleDiscount(rep, saved);
  return { receipt: await collectionReceiptFull(saved), existing: false, docs: await collectionDocs(saved) };
}

// 🧯 تحصيل من غير Neon: رقم إيصال مؤقت (COL-T…) لحد ما الصف يتكتب - a collection without Neon: a temporary receipt no. until the row is written
function tempCollection(c: { uuid: string; repId: string; repName: string; van: string; customer: string; customerName: string; amount: number; parts: CollectionPart[]; note: string; balanceBefore: number; discountWanted: number; area: string }): RepCollection {
  const now = new Date().toISOString();
  return { id: 0, receiptNo: `COL-T${c.uuid.replace(/-/g, "").slice(0, 6).toUpperCase()}`, uuid: c.uuid, repId: c.repId, repName: c.repName, van: c.van, customer: c.customer, customerName: c.customerName, amount: c.amount, parts: c.parts, note: c.note, balanceBefore: c.balanceBefore, balanceAfter: null, status: "posting", error: null, discountWanted: c.discountWanted, area: c.area, createdAt: now, movedDay: null, moving: false, updatedAt: now };
}
async function queueCollectionRow(c: RepCollection): Promise<void> {
  const url = basketDatabaseUrl();
  if (!url) return;
  await queueWrite(
    url,
    `INSERT INTO rep_collections (uuid, rep_id, rep_name, van, customer, customer_name, amount, parts, note, balance_before, balance_after, status, discount_wanted, area, error, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16::timestamptz)
     ON CONFLICT (uuid) DO UPDATE SET parts = EXCLUDED.parts, status = EXCLUDED.status, balance_after = EXCLUDED.balance_after, error = EXCLUDED.error, updated_at = now()`,
    [c.uuid, c.repId, c.repName, c.van, c.customer, c.customerName, c.amount, JSON.stringify(c.parts), c.note, c.balanceBefore, c.balanceAfter, c.status, c.discountWanted, c.area, c.error, c.createdAt],
    `collection ${c.uuid}`
  );
}

// 🔎 التحصيلات بعد فحص ERPNext. تحصيل عمره ما بيختفي: لو دفعته باينة ملغية / ممسوحة ←
//   1) نقرا صفه من القاعدة على طول (ممكن الكاش المشترك قديم: اتنقل / اتعدّل من برّه الموقع)، ونمسح الكاش
//   2) لو لسه ملغية وليها بديل (amend) شغال في ERPNext ← السجل بيتربط بيه
//   3) مفيش بديل ← بيفضل في القايمة بصفر وعلامة gone (الشاشات: «⚠️ ملغي من غير بديل» + زرار رجوع). بيتشال بالـ 🗑️ بس
// ERPNext مردش = زي ما هو. الفحص متخزن دقيقة (lib/erp-alive)
// Collections after an ERPNext check. A collection never vanishes: when its payment looks cancelled / deleted → 1) its row is
// re-read straight from the database (the shared cache may be old: moved / edited from outside the site) and the cache is
// dropped; 2) still cancelled but with a live amended copy in ERPNext → the record is linked to it; 3) no replacement → it stays
// listed, counting zero, marked gone (screens: "cancelled with no replacement" + a restore button). Only 🗑️ removes it.
// No answer from ERPNext = left as is. The check is cached a minute (lib/erp-alive)
const isLost = (c: RepCollection) => c.parts.some((p) => p.gone);
// 💳 دفعة العميل راحت بس تحويل المحفظة بتاعها (تغيير طريقة الدفع) لسه عايش: الفلوس دي مش مخصومة من العميل، فالجزء ده راح معاها
// (سفن ستار 27/12: 7,000 كانت باينة سليمة وهي مش على العميل) - the customer's payment is gone but the wallet transfer made from
// it (a method change) lives on: that money isn't deducted from the customer, so the part is lost with it
function withMoved(parts: CollectionPart[]): CollectionPart[] {
  const out = parts.slice();
  for (let changed = true; changed; ) {
    changed = false;
    out.forEach((base, b) => {
      if (!base.gone) return;
      out.forEach((p, i) => {
        if (p.gone || p.edit === undefined || !base.applied?.includes(p.edit)) return;
        out[i] = { ...p, amount: 0, was: p.amount, gone: base.gone, link: b };
        changed = true;
      });
    });
  }
  return out;
}
async function checkPayments(cols: RepCollection[]): Promise<RepCollection[]> {
  const { docStates, isGone } = await import("./erp-alive");
  const open = cols.filter((c) => c.status !== "cancelled");
  const pes = open.flatMap((c) => c.parts.filter((p) => p.state === "posted" && p.pe).map((p) => p.pe as string));
  const states = pes.length ? await docStates("Payment Entry", pes) : new Map();
  return open.map((c) => {
    const parts = c.parts.map((p) => {
      const st = p.state === "posted" && p.pe ? states.get(p.pe) : undefined;
      // 📅 بيتنقل دلوقتي (إلغاء + amend): الدفعة القديمة اتلغت والجديدة جاية - being moved: the old PE is cancelled, the new one is coming
      return !isGone(st) || c.moving ? p : { ...p, amount: 0, was: p.amount, gone: st as "cancelled" | "deleted" };
    });
    const x = { ...c, parts: withMoved(parts) };
    return isLost(x) ? { ...x, amount: money(x.parts.filter((p) => p.state === "posted").reduce((t, p) => t + p.amount, 0)) } : c;
  });
}
export async function liveCollections(cols: RepCollection[]): Promise<RepCollection[]> {
  const first = await checkPayments(cols);
  const lost = first.filter(isLost);
  if (!lost.length) return first;
  const { forgetCollectionReads, freshCollections } = await import("./rep-collections");
  const given = new Map(cols.map((c) => [c.id, c]));
  const fresh = await freshCollections(lost.map((c) => c.id)).catch((e) => {
    console.error("[rep] fresh collections failed:", e instanceof Error ? e.message : e);
    return new Map<number, RepCollection>();
  });
  const rows = lost.map((c) => fresh.get(c.id) ?? (given.get(c.id) as RepCollection));
  const same = (a: RepCollection, b: RepCollection) => a.status === b.status && a.movedDay === b.movedDay && a.updatedAt === b.updatedAt;
  if (rows.some((r) => !same(r, given.get(r.id) as RepCollection))) await forgetCollectionReads();
  const second = new Map<number, RepCollection>();
  for (const c of await checkPayments(rows)) second.set(c.id, isLost(c) ? await relinked(c, rows.find((r) => r.id === c.id) as RepCollection) : c);
  // اللي اتحذف بالـ 🗑️ في النص (status = cancelled) بس هو اللي بيتشال - only one deleted meanwhile (status = cancelled) drops
  return first.flatMap((c) => (isLost(c) ? second.get(c.id) ?? [] : c));
}
// 🔗 البديل في ERPNext (‎-1 ← ‎-2 …) - the replacement in ERPNext
async function relinked(lost: RepCollection, raw: RepCollection): Promise<RepCollection> {
  try {
    const { latestDoc } = await import("./erp-amend-safe");
    const { erpGetRaw } = await import("./erp");
    let found = 0;
    const back = new Set<number>(); // رجعت (وليها بديل) - came back (has a replacement)
    let day: string | null = null;
    const parts: CollectionPart[] = [];
    for (const [i, p] of Array.from(lost.parts.entries())) {
      const old = raw.parts[i];
      const at = p.gone === "cancelled" && p.pe && p.link === undefined ? await latestDoc("Payment Entry", p.pe) : p.pe;
      const doc = at && at !== p.pe ? await erpGetRaw<Record<string, unknown>>("Payment Entry", at) : null;
      if (!doc || Number(doc.docstatus) !== 1) {
        parts.push(p.gone ? p : old);
        continue;
      }
      found += 1;
      back.add(i);
      day = String(doc.posting_date ?? "").slice(0, 10) || null;
      // المبلغ زي ما هو (ممكن يكون جزء منه اتحوّل)، إلا لو البديل نفسه بمبلغ تاني: بالفرق - the amount stays (part of it may have been
      // moved to another method) unless the replacement itself is for another amount: by the difference
      const was = await erpGetRaw<Record<string, unknown>>("Payment Entry", p.pe as string);
      parts.push({ ...old, pe: at, amount: money(Math.max(0, old.amount + num(doc.paid_amount) - num(was.paid_amount))) });
    }
    if (!found) return lost;
    // اللي اتنقل من دفعة رجعت بيرجع معاها - what was moved out of a payment that came back comes back with it
    for (let changed = true; changed; ) {
      changed = false;
      lost.parts.forEach((p, i) => {
        if (p.link === undefined || back.has(i) || !back.has(p.link)) return;
        parts[i] = raw.parts[i];
        back.add(i);
        changed = true;
      });
    }
    const own = raw.movedDay ?? cairoParts(raw.createdAt).date;
    const stored = parts.map((p, i) => (p.gone ? raw.parts[i] : p));
    const moved = day && day !== own ? day : null;
    const { relinkCollection } = await import("./rep-collections");
    const { renamePayment } = await import("./cash-cut");
    await relinkCollection(raw, stored, moved);
    for (const [i, p] of Array.from(stored.entries())) if (p.pe && raw.parts[i].pe && p.pe !== raw.parts[i].pe) await renamePayment(raw.parts[i].pe as string, p.pe);
    return { ...raw, parts, movedDay: moved ?? raw.movedDay, amount: money(parts.filter((p) => p.state === "posted").reduce((t, p) => t + p.amount, 0)) };
  } catch (e) {
    // مش عارفين فيه بديل ولا لأ = منقولش ملغي - unknown whether a replacement exists = don't call it cancelled
    console.error(`[rep] replacement of ${lost.receiptNo} not checked:`, e instanceof Error ? e.message : e);
    return raw;
  }
}
// تحصيل واحد بعد الفحص (الملغي = خطأ) - one collection after the check (a cancelled one = an error)
export async function liveOne(c: RepCollection): Promise<RepCollection> {
  const [live] = c.status === "cancelled" ? [] : await liveCollections([c]);
  if (!live) throw new RepError(`🚫 التحصيل ${c.receiptNo} اتلغى`, 410);
  if (isLost(live)) throw new RepError(`⚠️ التحصيل ${c.receiptNo} دفعته ملغية في ERPNext من غير بديل — رجّعه الأول`, 410);
  return live;
}
// تحصيلات فترة بعد الفحص - a period's collections after the check
export async function listLiveCollections(repId: string | null, from: string, to: string): Promise<RepCollection[] | null> {
  const cols = await listCollections(repId, from, to);
  if (!cols) return null;
  const live = await liveCollections(cols);
  // 📅 حاجة طلعت في يوم تاني غير اللي في الكاش: القايمة بتتقري من جديد (الكاش اتمسح) - something is on another day than the cached
  // read said: the list is read again (the cache was dropped)
  const before = new Map(cols.map((c) => [c.id, c.movedDay ?? null]));
  if (live.every((c) => (c.movedDay ?? null) === before.get(c.id))) return live;
  return liveCollections((await listCollections(repId, from, to)) ?? []);
}

// صف للقايمة (المندوب / الداشبورد) - a list row (the rep / the dashboard)
export function collectionRow(c: RepCollection, peUrl?: (name: string) => string | null, edits?: EditRow[]): RepCollectionRow {
  const { date: entered, time } = cairoParts(c.createdAt);
  const date = c.movedDay ?? entered; // 📅 اتنقل = اليوم الجديد - moved = the new day
  const parts = c.parts.map((p, index) => ({
    method: p.method, label: partText(p), amount: p.amount, state: p.state, pe: p.pe, peUrl: p.pe ? peUrl?.(p.pe) ?? null : null, ...(peUrl ? { account: p.account ?? null } : {}), index, target: p.target,
    ...(p.via ? { via: p.via } : {}), ...(p.reduced ? { reduced: p.reduced } : {}), ...(p.gone ? { gone: p.gone, was: p.was } : {}),
  }));
  const discount = edits ? money(edits.filter((e) => e.kind === "col_discount" && e.status === "done").reduce((s, e) => s + e.amount, 0)) : 0;
  const posted = money(parts.filter((p) => p.state === "posted").reduce((s, p) => s + p.amount, 0));
  const gone = money(c.parts.reduce((s, p) => s + (p.gone ? p.was ?? 0 : 0), 0));
  const failed = money(parts.filter((p) => p.state !== "posted").reduce((s, p) => s + p.amount, 0));
  return {
    id: c.id, receiptNo: c.receiptNo, date, entered, time, repId: c.repId, repName: c.repName, customer: c.customer, customerName: c.customerName,
    amount: posted, posted, failed, ...(gone > 0 ? { gone } : {}), parts,
    status: c.status === "posting" ? "posting" : posted <= 0 ? "failed" : failed > 0 ? "partial" : "posted",
    note: c.note,
    area: c.area,
    discount,
    discountFailed: c.discountWanted > 0 && discount < c.discountWanted - 0.004 ? money(c.discountWanted - discount) : 0,
    before: c.balanceBefore,
    after: afterOf(c, discount),
    edits: (edits ?? []).map((e) => ({ id: e.id, kind: e.kind, summary: e.summary, by: e.by, byRole: e.byRole, at: e.at, status: e.status, error: e.error, docs: e.docs })),
  };
}
// الصفوف بخصم التسوية وسجل التعديلات - the rows with the settlement discount and the edit log
async function rowsOf(cols: RepCollection[], peUrl?: (name: string) => string | null): Promise<RepCollectionRow[]> {
  const { collectionEditsOf } = await import("./collection-edits");
  const edits = await collectionEditsOf(cols.map((c) => c.receiptNo));
  return cols.map((c) => collectionRow(c, peUrl, edits.get(c.receiptNo) ?? []));
}

// النهارده / امبارح / الأسبوع / الشهر / شهر معين / يوم معين — كلها من lib/cairo-day (أيام القاهرة الكاملة)
// today / yesterday / week / month / a given month / a given day — all from lib/cairo-day (full Cairo days)
export type CollectionRangeId = DayRangeId;
export const collectionRange = (raw: unknown, monthRaw?: unknown, dayRaw?: unknown) => dayRange(raw, { month: monthRaw, day: dayRaw, today: erpToday() });
const totalsOfCollections = (rows: RepCollectionRow[]) => ({
  count: rows.filter((r) => r.amount > 0).length,
  amount: money(rows.reduce((s, r) => s + r.amount, 0)),
});

// المندوب: تحصيلاته النهارده، أو 📜 شهر كامل (?month=YYYY-MM) - the rep's collections today, or a whole month
export async function repCollections(rep: RepConfig, monthRaw?: string | null) {
  const month = monthRaw ? collectionRange("month", monthRaw) : null;
  if (!collectionStoreAvailable()) return { available: false, collections: [] as RepCollectionRow[], totals: totalsOfCollections([]), month: month?.month ?? null };
  const { from, to } = month ?? collectionRange("today");
  const rows = await rowsOf((await listLiveCollections(rep.id, from, to)) ?? []);
  return { available: true, collections: rows, totals: totalsOfCollections(rows), month: month?.month ?? null };
}
// إيصال لإعادة الطباعة (بتاعه بس) - a receipt to reprint (his only)
export async function repCollectionReceipt(rep: RepConfig, id: number): Promise<RepReceipt> {
  const c = await getCollection(id);
  if (!c || c.repId !== rep.id) throw new RepError("الإيصال ده مش موجود", 404);
  return collectionReceiptFull(await liveOne(c), true);
}
// الداشبورد: إيصال تحصيل (للطباعة / الصورة) - the dashboard: a collection receipt (print / image)
export async function dashboardCollectionReceipt(id: number): Promise<RepReceipt> {
  const c = await getCollection(id);
  if (!c) throw new RepError("الإيصال ده مش موجود", 404);
  return collectionReceiptFull(await liveOne(c), true);
}
// 💵 ملخص الشهر + النهارده لكل مندوب (كروت المناديب + الإجمالي فوق) - this month + today per rep (the rep cards + the total)
export async function collectionsSummary() {
  const today = erpToday();
  const empty = { available: false, month: today.slice(0, 7), byRep: {} as Record<string, { month: number; monthCount: number; today: number; todayCount: number }>, total: { month: 0, count: 0, today: 0 } };
  if (!collectionStoreAvailable()) return empty;
  const rows = ((await listLiveCollections(null, `${today.slice(0, 7)}-01`, today)) ?? []).map((c) => collectionRow(c));
  return summarizeCollections(rows, today);
}
// العد نفسه (من غير قاعدة بيانات، عشان الفحص) - the counting itself (no database, for the check)
export function summarizeCollections(rows: Pick<RepCollectionRow, "repId" | "amount" | "date">[], today: string) {
  const out = { available: true, month: today.slice(0, 7), byRep: {} as Record<string, { month: number; monthCount: number; today: number; todayCount: number }>, total: { month: 0, count: 0, today: 0 } };
  for (const r of rows) {
    if (r.amount <= 0) continue;
    const b = (out.byRep[r.repId] ??= { month: 0, monthCount: 0, today: 0, todayCount: 0 });
    b.month = money(b.month + r.amount);
    b.monthCount += 1;
    out.total.month = money(out.total.month + r.amount);
    out.total.count += 1;
    if (r.date === today) {
      b.today = money(b.today + r.amount);
      b.todayCount += 1;
      out.total.today = money(out.total.today + r.amount);
    }
  }
  return out;
}

// 💵 تحصيل واحد (شيت التفاصيل) - one collection (the details sheet)
export async function dashboardCollection(id: number): Promise<RepCollectionRow> {
  const c = Number.isInteger(id) && id > 0 ? await getCollection(id) : null;
  if (!c) throw new RepError("التحصيل ده مش موجود", 404);
  const live = c.status === "cancelled" ? [] : await liveCollections([c]);
  if (!live[0]) throw new RepError(`التحصيل ${c.receiptNo} اتحذف`, 404);
  return (await rowsOf(live, peUrlOf()))[0];
}
// لينك الدفعة في ERPNext (لو العنوان متظبط) - the payment's ERPNext link (when the address is set)
export function peUrlOf(): ((name: string) => string | null) | undefined {
  try {
    erpDocUrl("Payment Entry", "x");
    return (name) => erpDocUrl("Payment Entry", name);
  } catch {
    return undefined;
  }
}
// الداشبورد: تحصيلات مندوب (أو الكل) في فترة، بلينك الـ Payment Entry - the dashboard: a rep's (or all) collections
export async function dashboardCollections(repId: string | null, rangeRaw: unknown, monthRaw?: unknown, dayRaw?: unknown) {
  const { from, to, range, month } = collectionRange(rangeRaw, monthRaw, dayRaw);
  if (!collectionStoreAvailable()) return { available: false, range, month, from, to, collections: [] as RepCollectionRow[], totals: totalsOfCollections([]), byRep: {} as Record<string, { count: number; amount: number }> };
  const rows = await rowsOf((await listLiveCollections(repId, from, to)) ?? [], peUrlOf());
  const byRep: Record<string, { count: number; amount: number }> = {};
  for (const r of rows) {
    if (r.amount <= 0) continue;
    const b = (byRep[r.repId] ??= { count: 0, amount: 0 });
    b.count += 1;
    b.amount = money(b.amount + r.amount);
  }
  return { available: true, range, month, from, to, collections: rows, totals: totalsOfCollections(rows), byRep };
}
