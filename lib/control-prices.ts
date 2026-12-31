// 💲 تاب الأسعار: كل سعر بيع بمكانه الحقيقي — شرايح الكمية وأسعار الأصناف (نسخ price-book: المناديب والمصنع و/prices)، والشكاير
// (/prices)، وباقي أصناف قايمة ERPNext. التغيير = نسخة جديدة بـ «يبدأ من» + صف Item Price جديد لكل صنف سعره الأساسي اتغير
// The prices tab: every selling price from where it really lives — quantity tiers and item prices (price-book versions: reps,
// factory and /prices), the sacks (/prices), and the rest of the ERPNext list. A change = a new dated version + a new Item
// Price row for every item whose base price changed
import { dashboardConfig } from "@/config/dashboard.config";
import { loadPriceVersions, patchControl, readControl, saveControl } from "./control-store";
import type { NewProduct, PriceCard, PricePlace, PricesPayload, PriceTarget } from "./control-types";
import { erpAddSellingPrice, erpCreateItem, erpEditSellingPrice, erpOutcomeUnknown, erpPost, erpRetireItem, erpToday } from "./erp";
import { isPriceMode, itemMode, type PriceMode } from "./item-modes";
import { saveItemPhoto } from "./item-photo-store";
import { imageOf } from "./photo-image";
import { itemShortName } from "./item-identity";
import { darsText } from "./sack-text";
import { sackRank, sackTitle } from "./stock-names";
import { clearStock, planClear, planStock, StockError, type ClearInput } from "./stock-admin";
import { isRemoved, notForSale, removedCodes } from "./removed-products";
import { allPriceVersions, publicPriceVersion, type PriceVersion } from "./price-book";
import { tierRange, type Tier } from "./price-tiers";
import { retailBagItems, unitFactor } from "./factory-retail";
import { forgetSacks, sackItems, woodItems } from "./factory-sacks";
import { FACTORY } from "./rep-auth";
import { erpItemUnits } from "./rep-sales";
import { isRetailBag, isWood, RETAIL, retailItem, sackKg, UNIT_LABEL } from "./retail";

export class PriceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
const cfg = dashboardConfig.prices;
const NAMES = new Map(cfg.products.map((p) => [p.itemCode, p.name]));
const nameOf = (code: string) => NAMES.get(code) ?? darsText(code);
// الوحدات اللي ممكن الصنف يتسعّر بيها - the units an item can be priced in
const unitsOf = (code: string): ("kg" | "ton" | null)[] => (FACTORY.sacks.askPrice.includes(code) ? [null] : isWood(code) ? ["kg", "ton"] : ["kg", "ton", null]);
const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

type ErpPrice = { name: string; item_code: string; price_list_rate: number; uom: string | null; valid_from: string | null; owner: string; creation: string };
type ErpItem = { name: string; stock_uom: string; item_group: string };
async function erpPrices(): Promise<{ rows: ErpPrice[]; units: Map<string, string>; groups: Map<string, string>; sold: string[] }> {
  const get = async <T,>(body: Record<string, unknown>) => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
  const rows = await get<ErpPrice>({ doctype: "Item Price", filters: [["price_list", "=", dashboardConfig.sales.priceList], ["selling", "=", 1]], fields: ["name", "item_code", "price_list_rate", "uom", "valid_from", "owner", "creation"], order_by: "valid_from asc, creation asc" });
  const codes = Array.from(new Set([...rows.map((r) => r.item_code), ...cfg.products.map((p) => p.itemCode)]));
  // 🗂️ وكل أصناف البيع في مجموعات الأقسام، حتى اللي مالوش سعر - plus every selling item of the categories' groups, priced or not
  const fields = ["name", "stock_uom", "item_group"];
  const groupsOf = Array.from(new Set(cfg.categories.flatMap((c) => c.groups)));
  const [named, sale] = await Promise.all([
    get<ErpItem>({ doctype: "Item", filters: [["name", "in", codes], ["disabled", "=", 0]], fields }),
    get<ErpItem>({ doctype: "Item", filters: [["item_group", "in", groupsOf], ["disabled", "=", 0], ["is_sales_item", "=", 1]], fields }),
  ]);
  const items = [...named, ...sale];
  const units = new Map(items.map((i) => [i.name, i.stock_uom]));
  // سعر بوحدة تانية (كيس جوه الباكت) مش سعر الصنف - a price in another unit is not the item's price
  return { rows: rows.filter((r) => units.has(r.item_code) && (!r.uom || r.uom === units.get(r.item_code))), units, groups: new Map(items.map((i) => [i.name, i.item_group])), sold: sale.map((i) => i.name) };
}
const erpAt = (rows: ErpPrice[], code: string, day: string) => rows.filter((r) => r.item_code === code && (!r.valid_from || r.valid_from <= day)).pop() ?? null;

// سعر الهدف في نسخة (null = مش فيها) - the target's price in a version (null = not in it)
function tiersIn(v: PriceVersion, id: string): Tier[] | null {
  const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "group") return v.tierGroups.find((g) => g.id === key)?.tiers ?? null;
  if (kind === "item") return v.fixed[key] ? [{ from: 1, price: v.fixed[key] }] : null;
  if (kind === "sack") {
    const price = v.sacks?.[key] ?? cfg.sacks.find((s) => s.name === key)?.price;
    return price ? [{ from: 1, price }] : null;
  }
  return null;
}
const same = (a: Tier[] | null, b: Tier[] | null) => JSON.stringify(a) === JSON.stringify(b);
const priceText = (t: Tier[]) => (t.length === 1 ? fmt(t[0].price) : t.map((x, i) => `${tierRange(t, i)}: ${fmt(x.price)}`).join(" · "));

function targetsOf(today: string, erp: Awaited<ReturnType<typeof erpPrices>>, mine: Set<string>, elsewhere = new Set<string>()): PriceTarget[] {
  const versions = allPriceVersions();
  const now = publicPriceVersion(today);
  // 🗑️ المحذوف بيختفي (إلا لو اترجّع في ERPNext) - deleted ones are gone (unless ERPNext has them enabled again)
  const gone = (code: string) => isRemoved(code) && !erp.units.has(code);
  const build = (id: string, title: string, all: string[]): PriceTarget | null => {
    const codes = all.filter((c) => !gone(c));
    if (all.length ? !codes.length : isRemoved(id)) return null;
    const tiers = tiersIn(now, id);
    if (!tiers) return null;
    const changes = versions.map((v) => ({ from: v.effectiveFrom, tiers: tiersIn(v, id) })).filter((v, i, all): v is { from: string; tiers: Tier[] } => !!v.tiers && (i === 0 || !same(v.tiers, all[i - 1].tiers)));
    const started = changes.filter((c) => c.from <= now.effectiveFrom);
    return {
      id, kind: tiers.length > 1 ? "tiers" : "single", title, tiers, since: started.at(-1)?.from ?? null, next: changes.filter((c) => c.from > now.effectiveFrom),
      items: codes.map((code) => ({ code, name: nameOf(code), erp: erpAt(erp.rows, code, today)?.price_list_rate ?? null, erpFrom: erpAt(erp.rows, code, today)?.valid_from ?? null })),
      history: [
        ...changes.map((c) => ({ from: c.from, prices: priceText(c.tiers), source: mine.has(c.from) ? "صفحة الإدارة" : "config" })),
        ...erp.rows.filter((r) => codes.includes(r.item_code)).map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: `${nameOf(r.item_code)}: ${fmt(r.price_list_rate)}`, source: "ERPNext" })),
      ].sort((a, b) => b.from.localeCompare(a.from)),
    };
  };
  const covered = new Set([...now.tierGroups.flatMap((g) => g.itemCodes), ...Object.keys(now.fixed)]);
  const rest = Array.from(new Set([...erp.rows.map((r) => r.item_code), ...erp.sold])).filter((c) => !covered.has(c) && !elsewhere.has(c)).sort((a, b) => a.localeCompare(b, "ar"));
  return [
    ...now.tierGroups.map((g) => build(`group:${g.id}`, g.name, g.itemCodes)),
    ...Object.keys(now.fixed).map((code) => build(`item:${code}`, nameOf(code), [code])),
    ...cfg.sacks.map((s) => build(`sack:${s.name}`, s.name, [])),
    ...rest.map((code): PriceTarget => {
      const at = erpAt(erp.rows, code, today);
      const all = erp.rows.filter((r) => r.item_code === code);
      return {
        id: `erp:${code}`, kind: "single", title: nameOf(code), items: [{ code, name: nameOf(code), erp: at?.price_list_rate ?? null, erpFrom: at?.valid_from ?? null }],
        tiers: [{ from: 1, price: at?.price_list_rate ?? 0 }], since: at?.valid_from ?? null,
        next: all.filter((r) => r.valid_from && r.valid_from > today).map((r) => ({ from: r.valid_from!, tiers: [{ from: 1, price: r.price_list_rate }] })),
        history: all.map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: fmt(r.price_list_rate), source: "ERPNext" })).reverse(),
      };
    }),
  ].filter((t): t is PriceTarget => !!t);
}

// 🏪 اللي بيتحط من هنا على قايمة البيع العادية: سعر كل كيس قطاعي (اللي مالوش سعر ثابت فوق)، وسعر كل شيكارة، وسعر الكيلو والطن للشكاير والدرس والخشب
// (البيع بالوزن، القطاعي والرئيسي). سعر ناقص = 0 (مش بيتباع). اللي سعره بيتكتب في الفاتورة (askPrice) بيفضل في «باقي الأصناف»
// What is set here on the normal selling list: each retail bag's price (those without a fixed one above), each sack's price, and the kilo / ton
// prices of the sacks, درس and wood (sold by weight, retail and main). A missing price = 0 (not sold). Sacks whose price is typed on the invoice (askPrice) stay under "the rest"
type RetailRow = ErpPrice & { valid_upto?: string | null };
type RetailTarget = PriceTarget & { code: string; uom: string; rows: RetailRow[] };
async function retailTargets(today: string): Promise<RetailTarget[]> {
  const get = async <T,>(body: Record<string, unknown>) => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
  const [all, wood] = await Promise.all([sackItems(), woodItems()]);
  const sacks = [...all, ...wood].filter((s) => !FACTORY.sacks.askPrice.includes(s.code));
  const fixed = publicPriceVersion(today).fixed;
  const bags = retailBagItems().filter((b) => !(b.code in fixed));
  const codes = [...bags.map((b) => b.code), ...sacks.map((s) => s.code)];
  const [rows, units] = await Promise.all([
    get<RetailRow>({ doctype: "Item Price", filters: [["price_list", "=", dashboardConfig.sales.priceList], ["item_code", "in", codes]], fields: ["name", "item_code", "price_list_rate", "uom", "valid_from", "valid_upto", "owner", "creation"], order_by: "valid_from asc, creation asc" }),
    erpItemUnits(codes),
  ]);
  const build = (code: string, title: string, unit: "kg" | "ton" | null): RetailTarget => {
    const stock = units.get(code)?.stock ?? ""; // "" = الصنف لسه متعملش في ERPNext - the item isn't in ERPNext yet
    const uom = unit ? RETAIL.units[unit] : stock;
    // الكيلو والطن: من يوم pricesFrom بس (أسعار ERPNext القديمة بالطن غلط) - only from pricesFrom on (ERPNext's old per-طن prices are wrong)
    const own = rows.filter((r) => r.item_code === code && (r.uom || stock) === uom && (!unit || (r.valid_from ?? "") >= RETAIL.pricesFrom));
    const at = erpAt(own, code, today);
    return {
      unit: unit ? UNIT_LABEL[unit] : isRetailBag(code) ? "كيس" : "شيكارة", id: `retail:${unit ?? (isRetailBag(code) ? "bag" : "unit")}:${code}`, kind: "single", title, items: [], code, uom, rows: own, blocked: stock ? unitFactor(code, unit, units).problem : "لسه متعملش في ERPNext",
      tiers: [{ from: 1, price: at?.price_list_rate ?? 0 }], since: at?.valid_from ?? null,
      next: own.filter((r) => r.valid_from && r.valid_from > today).map((r) => ({ from: r.valid_from!, tiers: [{ from: 1, price: r.price_list_rate }] })),
      history: own.map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: fmt(r.price_list_rate), source: "ERPNext" })).reverse(),
    };
  };
  return [
    ...bags.map((b) => build(b.code, b.name, null)),
    ...sacks.flatMap((s) => unitsOf(s.code).map((unit) => build(s.code, `${s.name} — ${unit ? UNIT_LABEL[unit] : "شيكارة"}`, unit))),
  ];
}

// ===== 🗂️ الكروت والأقسام - the cards and categories =====
const MOVES = "price_categories"; // كود الصنف ← القسم اللي اتنقل له - the item code → the category it was moved to
const LAST = cfg.categories.at(-1)!.id;
const homeOf = (code: string, group: string | undefined) => cfg.categories.find((c) => (!group || c.groups.includes(group)) && (c.names.some((n) => code.startsWith(n)) || (!!group && !c.names.length)))?.id ?? LAST;
// اسم وحدة الصنف للسعر - an item's unit, as shown beside its price
const unitName = (code: string, uom: string | undefined) =>
  /^باكت/.test(code) ? "باكت" : /^كيس/.test(code) ? "كيس" : /^كا?رتون/.test(code) ? "كرتونة" : !uom || /^(nos|unit)$/i.test(uom) ? "قطعة" : uom === RETAIL.units.kg ? "كيلو" : uom.split(/\s+/)[0];
// 📦 نفس أقسام وترتيب وأسماء أرصدة المخازن (lib/stock-board) - the stock board's own sections, order and names
const PACKED = Object.values(dashboardConfig.erp.stock.packaged).flatMap((v) => Object.values(v).flatMap((f) => (f.source === "erp" ? f.itemCodes : [])));
function placesOf(code: string | null, title: string, group: string | undefined, home: string): PricePlace[] {
  if (!code) return [{ at: "other", title, order: 0 }]; // صفحة أسعار العملاء بس - the customer page only
  const shop = RETAIL.items.findIndex((i) => i.code === code);
  const places: PricePlace[] = shop >= 0 ? [{ at: "retail", title: RETAIL.items[shop].label, order: shop }] : [];
  const packed = PACKED.indexOf(code);
  if (group?.startsWith("خامات")) places.push({ at: "raw", title, order: 0 });
  else if (packed >= 0 || home === "packets") places.push({ at: "packaged", title: itemShortName(code) ?? title, order: packed >= 0 ? packed : 999 });
  else if (home === "sacks" || home === "dars") places.push({ at: "sacks", title: sackTitle(code), order: sackRank(code) });
  else if (!places.length) places.push({ at: "other", title, order: 0 });
  return places;
}
const nowOf = (t: PriceTarget) => t.tiers[0]?.price ?? 0;
function cardsOf(targets: PriceTarget[], retail: RetailTarget[], erp: Awaited<ReturnType<typeof erpPrices>>, moves: Record<string, string>): PriceCard[] {
  const cards = new Map<string, PriceCard>();
  const add = (key: string, code: string | null, title: string, unit: string, mode: "kg" | "ton" | "unit", target: PriceTarget, home: string, note?: string) => {
    const moved = cfg.categories.some((c) => c.id === moves[key]) && moves[key] !== home;
    const card = cards.get(key) ?? { key, code, title, category: moved ? moves[key] : home, moved, mode: null, modes: [], missing: [], prices: [], ...(note ? { note } : {}), places: placesOf(code, title, code ? erp.groups.get(code) : undefined, home), unsold: notForSale(code ?? key) };
    card.prices.push({ unit, mode, on: true, calc: null, target });
    cards.set(key, card);
  };
  for (const { id, kind, title, items, tiers, since, next, history, blocked, unit, code } of retail) {
    const t: PriceTarget = { id, kind, title, items, tiers, since, next, history, blocked, unit };
    const label = retailItem(code)?.label;
    add(code, code, darsText(code), t.unit!, id.startsWith("retail:kg") ? "kg" : id.startsWith("retail:ton") ? "ton" : "unit", t, homeOf(code, erp.groups.get(code)), label && label !== code ? `في القطاعي: ${label}` : undefined);
  }
  for (const t of targets) {
    const one = t.items.length === 1 ? t.items[0].code : null;
    if (one) add(one, one, t.title, unitName(one, erp.units.get(one)), "unit", t, homeOf(one, erp.groups.get(one)), t.id.startsWith("erp:") && FACTORY.sacks.askPrice.includes(one) ? "سعره بيتكتب في الفاتورة" : undefined);
    // 📦 كارت لكل صنف زي أرصدة المخازن، والسعر (الشرايح) واحد للمجموعة - a card per item, as on the stock board; the group shares one (tiered) price
    else if (t.items.length) for (const i of t.items) add(i.code, i.code, i.name, "باكت", "unit", t, homeOf(i.code, erp.groups.get(i.code)));
    else add(t.id, null, t.title, "شيكارة", "unit", t, "sacks", "صفحة أسعار العملاء بس"); // 🧺 cfg.sacks
  }
  return Array.from(cards.values()).map(withMode);
}
// ⚖️ طريقة البيع والناقص: اللي الأدمن اختاره، وإلا من أسعاره (أي سعر كيلو أو طن = بالوزن) - the selling mode and what it lacks: the admin's choice, else from
// its prices (any kilo or ton price = by weight)
function withMode(card: PriceCard): PriceCard {
  const at = (m: string) => card.prices.find((p) => p.mode === m);
  const [kg, ton, unit] = [at("kg"), at("ton"), at("unit")];
  const has = (p: typeof kg) => !!p && nowOf(p.target) > 0;
  if (!kg || !ton) return { ...card, missing: has(unit) ? [] : [unit?.unit ?? "السعر"] };
  const chosen = card.code ? itemMode(card.code) : null;
  const mode: PriceMode = chosen ?? (has(kg) && has(ton) ? "both" : has(kg) ? "kg" : has(ton) ? "ton" : unit ? "unit" : "both");
  const used = { kg: mode === "kg" || mode === "both", ton: mode === "ton" || mode === "both" };
  const [k, t] = [used.kg ? nowOf(kg.target) : 0, used.ton ? nowOf(ton.target) : 0];
  const needs = mode === "unit" ? (has(unit) ? [] : [unit?.unit ?? "السعر"]) : [...(used.kg && !k ? ["كيلو"] : []), ...(used.ton && !t ? ["طن"] : [])];
  return {
    ...card, mode, modes: ["kg", "ton", "both", ...(unit ? (["unit"] as const) : [])], missing: needs,
    prices: card.prices.map((p) => ({
      ...p, on: (p.mode === "unit") === (mode === "unit"),
      calc: p.mode === "kg" && !k && t ? Math.round((t / 1000) * 100) / 100 : p.mode === "ton" && !t && k ? Math.round(k * 1000 * 100) / 100 : null,
    })),
  };
}
// 🗂️ نقل صنف لقسم تاني (null = يرجع لقسم مجموعته) - move an item to another category (null = back to its group's own)
export async function moveCard(key: unknown, category: unknown, by: string): Promise<{ title: string; before: string; after: string }> {
  const { cards } = await pricesPayload();
  const card = cards.find((c) => c.key === key);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  const label = (id: string) => cfg.categories.find((c) => c.id === id)!.label;
  if (category !== null && !cfg.categories.some((c) => c.id === category)) throw new PriceError("القسم ده مش موجود");
  const moves = { ...((await readControl<Record<string, string>>(MOVES)) ?? {}) };
  delete moves[card.key];
  if (category !== null) moves[card.key] = category as string;
  await saveControl(MOVES, moves, by);
  return { title: card.title, before: label(card.category), after: category === null ? "قسم المجموعة" : label(category as string) };
}
// 🗑️↩️ للمحذوف مؤقتاً ومنه (اللي مكانه الأصلي هناك بياخد قسم الشكاير) - into the temporary bin and back (one whose own home is there goes to the sacks)
export async function trashCard(key: unknown, on: boolean, by: string): Promise<{ title: string }> {
  const card = (await pricesPayload()).cards.find((c) => c.key === key);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  if ((card.category === LAST) === on) return { title: card.title };
  return moveCard(card.key, on ? LAST : card.moved ? null : cfg.categories[0].id, by);
}
// 🚫 مش للبيع: في Neon بس، وERPNext زي ما هو - not for sale: kept in Neon only, ERPNext untouched
export async function setForSale(key: unknown, sale: boolean, by: string): Promise<{ title: string }> {
  const card = (await pricesPayload()).cards.find((c) => c.key === key);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  if (card.unsold !== sale) return { title: card.title };
  await patchControl("not_for_sale", { [card.code ?? card.key]: sale ? null : new Date().toISOString() }, by);
  return { title: card.title };
}
async function planRetail(targetId: string, day: string, today: string, prices: unknown): Promise<Plan> {
  const all = await retailTargets(today);
  const target = all.find((t) => t.id === targetId);
  if (!target) throw new PriceError("الصنف ده مش في القايمة", 404);
  const after = Array.isArray(prices) && prices.length === 1 ? Number(prices[0]) : NaN;
  if (!(after > 0) || after > 100_000 || Math.round(after * 100) / 100 !== after) throw new PriceError("اكتب سعر صح");
  const now = erpAt(target.rows, target.code, day);
  const before = now?.price_list_rate ?? 0;
  const warnings = target.next.some((n) => n.from > day) ? [`فيه سعر تاني متسجل يبدأ ${target.next.find((n) => n.from > day)!.from} وهيمشي من يومه`] : [];
  return {
    title: `${isRetailBag(target.code) ? "🏪 " : "🛍️ "}${target.title}`, from: day, warnings, version: null,
    inserts: now?.valid_from === day ? [] : [{ itemCode: target.code, uom: target.uom, rate: after }],
    edits: now?.valid_from === day ? [{ name: now.name, itemCode: target.code, rate: after }] : [],
    rows: [{ label: target.unit ?? "السعر", before, after }],
    same: before === after, problem: target.blocked ?? null,
  };
}

export async function pricesPayload(): Promise<PricesPayload> {
  const today = erpToday();
  const [erp, mine, moves, units, retail] = await Promise.all([
    erpPrices(), loadPriceVersions(),
    readControl<Record<string, string>>(MOVES).catch(() => null),
    unitsFor().catch(() => ({})),
    retailTargets(today).catch((e) => {
      console.error("[control-prices] retail failed:", e instanceof Error ? e.message : e);
      return undefined;
    }),
  ]);
  // ↩️ منتج محذوف اترجّع (Enabled) في ERPNext: بيرجع يظهر في كل مكان - a deleted product enabled again in ERPNext shows everywhere again
  const back = removedCodes().filter((c) => erp.units.has(c));
  if (back.length) await patchControl(REMOVED, Object.fromEntries(back.map((c) => [c, null])), "erpnext").catch(() => undefined);
  return {
    retailNote: retail === undefined ? "أسعار الأكياس وشكاير المصنع مش متاحة دلوقتي — حدّث الصفحة" : null,
    today, tomorrow: addDay(today), list: dashboardConfig.sales.priceList, units,
    categories: cfg.categories.map(({ id, icon, label }) => ({ id, icon, label })),
    cards: cardsOf(targetsOf(today, erp, new Set(mine.map((v) => v.effectiveFrom)), new Set((retail ?? []).map((t) => t.code))), retail ?? [], erp, moves ?? {}),
  };
}

interface Plan {
  title: string;
  from: string;
  rows: { label: string; before: number; after: number }[];
  warnings: string[];
  problem: string | null;
  same: boolean; // السعر زي ما هو - nothing changes
  inserts: { itemCode: string; uom: string; rate: number }[];
  edits: { name: string; itemCode: string; rate: number }[]; // سعر متسجل بنفس اليوم: الرقم بيتصلح - a price already starting that day: its number is corrected
  version: PriceVersion | null;
}
async function planPrice(targetId: unknown, from: unknown, prices: unknown): Promise<Plan> {
  const today = erpToday();
  const day = typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(from)) ? from : null;
  if (!day) throw new PriceError("تاريخ «يبدأ من» غلط");
  if (day < today) throw new PriceError("«يبدأ من» لازم يبقى النهارده أو بعده");
  if (typeof targetId === "string" && targetId.startsWith("retail:")) return planRetail(targetId, day, today, prices);
  const [erp, mine] = await Promise.all([erpPrices(), loadPriceVersions()]);
  const target = targetsOf(today, erp, new Set(mine.map((v) => v.effectiveFrom))).find((t) => t.id === targetId);
  if (!target) throw new PriceError("الصنف ده مش في القايمة", 404);
  const isErp = target.id.startsWith("erp:");
  const base = publicPriceVersion(day);
  const old = isErp ? [{ from: 1, price: erpAt(erp.rows, target.items[0].code, day)?.price_list_rate ?? 0 }] : tiersIn(base, target.id)!;
  const list = Array.isArray(prices) ? prices.map(Number) : [];
  if (list.length !== old.length || list.some((p) => !(p > 0) || p > 100_000 || Math.round(p * 100) / 100 !== p)) throw new PriceError("اكتب سعر صح في كل الخانات");
  if (list.some((p, i) => i > 0 && p > list[i - 1])) throw new PriceError("سعر الشريحة الأكبر لازم يبقى أقل من أو زي اللي قبلها");
  const tiers = old.map((t, i) => ({ from: t.from, price: list[i] }));
  const inserts: Plan["inserts"] = [];
  const edits: Plan["edits"] = [];
  const unknown: string[] = [];
  for (const { code } of target.items) {
    const current = erpAt(erp.rows, code, day);
    const after = tiers[0].price;
    // السعر الأساسي متغيرش: مفيش كتابة في ERPNext - the base price is unchanged: nothing to write in ERPNext
    if (current?.price_list_rate === after || old[0].price === after) continue;
    if (current?.valid_from === day) edits.push({ name: current.name, itemCode: code, rate: after });
    else if (!erp.units.get(code)) unknown.push(code);
    else inserts.push({ itemCode: code, uom: erp.units.get(code)!, rate: after });
  }
  let version: PriceVersion | null = null;
  if (!isErp) {
    const key = target.id.slice(target.id.indexOf(":") + 1);
    version = {
      ...base, effectiveFrom: day,
      tierGroups: target.id.startsWith("group:") ? base.tierGroups.map((g) => (g.id === key ? { ...g, tiers } : g)) : base.tierGroups,
      fixed: target.id.startsWith("item:") ? { ...base.fixed, [key]: tiers[0].price } : base.fixed,
      ...(target.id.startsWith("sack:") ? { sacks: { ...(base.sacks ?? {}), [key]: tiers[0].price } } : base.sacks ? { sacks: base.sacks } : {}),
    };
  }
  const warnings: string[] = [];
  if (day === today && !target.id.startsWith("sack:")) warnings.push("هيشتغل فورًا: فاتورة اتطبعت من غير نت النهارده بالسعر القديم هتترفض لحد ما المندوب يراجعها");
  if (target.next.some((n) => n.from > day)) warnings.push(`فيه سعر تاني متسجل يبدأ ${target.next.find((n) => n.from > day)!.from} وهيمشي من يومه`);
  return {
    title: target.title, from: day, warnings, inserts, edits, version, same: same(old, tiers),
    rows: tiers.map((t, i) => ({ label: tiers.length > 1 ? `${tierRange(tiers, i)} باكت` : "السعر", before: old[i].price, after: t.price })),
    problem: unknown.length ? `${unknown.join("، ")}: مش موجود في ERPNext` : null,
  };
}

// الترتيب: صفوف ERPNext واحد واحد، وبعدين النسخة. لو وقف في النص: الإعادة بتكمل من مكانها (اللي اتكتب بيتشاف «زي ما هو»)
// Order: the ERPNext rows one by one, then the version. If it stops midway a retry continues (written rows are seen as "same")
async function applyPrice(plan: Plan, by: string): Promise<{ docs: string[] }> {
  if (plan.problem) throw new PriceError(plan.problem, 409);
  const docs: string[] = [];
  for (const row of plan.inserts) {
    try {
      docs.push((await erpAddSellingPrice({ ...row, from: plan.from })).name);
    } catch (e) {
      const why = e instanceof Error ? e.message.slice(0, 200) : "";
      throw new PriceError(`ERPNext رفض سعر ${nameOf(row.itemCode)}${docs.length ? ` (بعد ما ${docs.length} صنف اتسجلوا)` : ""} والسعر على التطبيقات متغيرش: ${why}`, 502);
    }
  }
  for (const row of plan.edits) {
    try {
      await erpEditSellingPrice({ ...row, from: plan.from });
      docs.push(row.name);
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      if (!/403|permission/i.test(why)) throw new PriceError(`ERPNext رفض تعديل سعر ${nameOf(row.itemCode)}: ${why.slice(0, 200)}`, 502);
      throw new PriceError(`${nameOf(row.itemCode)}: فيه سعر متسجل بنفس التاريخ (${row.name})، ويوزر الداشبورد في ERPNext مالوش صلاحية Write على «Item Price» — خلّي «يبدأ من» يوم تاني، أو ادّيله الصلاحية`, 409);
    }
  }
  if (plan.version) {
    const versions = ((await readControl<PriceVersion[]>("prices")) ?? []).filter((v) => v.effectiveFrom !== plan.from);
    await saveControl("prices", [...versions, plan.version].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)), by);
  }
  return { docs };
}

// ===== ✏️ شباك «غيّر السعر»: الطريقة + الأسعار اللي اتكتبت بس - the price sheet: the mode + only the prices typed =====
type Saved = { title: string; from: string; before: Record<string, number | string>; after: Record<string, number | string>; docs: string[]; warnings: string[] };
export async function setPrices(body: Record<string, unknown>, by: string): Promise<Saved> {
  const { cards } = await pricesPayload();
  const card = cards.find((c) => c.key === body.key);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  const mode = body.mode === undefined || body.mode === null ? null : body.mode;
  if (mode !== null && (!isPriceMode(mode) || !card.modes.includes(mode))) throw new PriceError("طريقة البيع دي مش للصنف ده");
  const typed = Object.entries((body.prices as Record<string, unknown>) ?? {});
  const allowed = (m: string) => !mode || (mode === "both" ? m !== "unit" : m === mode);
  for (const [id] of typed) if (!card.prices.some((p) => p.target.id === id && allowed(p.mode))) throw new PriceError("السعر ده مش بتاع الصنف ده");
  if (mode && !card.prices.some((p) => allowed(p.mode) && (nowOf(p.target) > 0 || typed.some(([id]) => id === p.target.id)))) throw new PriceError("اكتب سعر واحد على الأقل");
  const plans: Plan[] = [];
  for (const [id, prices] of typed) plans.push(await planPrice(id, body.from, prices));
  const bad = plans.find((p) => p.problem);
  if (bad) throw new PriceError(bad.problem!, 409);
  const work = plans.filter((p) => !p.same);
  const newMode = mode && mode !== itemMode(card.code ?? "") ? mode : null;
  if (!work.length && !newMode) throw new PriceError("مفيش حاجة اتغيرت");
  const out: Saved = { title: card.title, from: plans[0]?.from ?? erpToday(), before: {}, after: {}, docs: [], warnings: plans.flatMap((p) => p.warnings) };
  for (const p of work) {
    out.docs.push(...(await applyPrice(p, by)).docs);
    for (const r of p.rows.filter((x) => x.before !== x.after)) {
      out.before[r.label] = r.before;
      out.after[r.label] = r.after;
    }
  }
  // الطريقة في الآخر: لو السعر اترفض الصنف بيفضل زي ما هو - the mode last: if a price is refused the item stays as it was
  if (newMode && card.code) {
    await patchControl("price_modes", { [card.code]: newMode }, by);
    out.before["بيتباع"] = MODE_TEXT[card.mode ?? "unit"];
    out.after["بيتباع"] = MODE_TEXT[newMode];
  }
  return out;
}
const MODE_TEXT: Record<PriceMode, string> = { kg: "بالكيلو", ton: "بالطن", both: "بالكيلو والطن", unit: "بالوحدة" };

// ===== ➕🗑️ منتج جديد / شيل منتج / صورته - a new product, retiring one, its photo =====
const WEIGHED = ["sacks", "wood", "dars"]; // بيتباعوا بالوزن أو بالشيكارة - sold by weight or by the sack
const UNIT_OF: Record<string, RegExp> = { sacks: /^شيكارة \d/, dars: /^شيكارة \d/, wood: /^طن$/, packets: /^(باكت|كرتونة)/, bags: /^كيس/ };
const START: Record<string, string> = { sacks: "شيكارة فحم", dars: "درس", wood: "خشب", packets: "باكت", bags: "كيس" };
// وحدات ERPNext نفسها - ERPNext's own units
async function unitsFor(): Promise<Record<string, string[]>> {
  const { message } = await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", { doctype: "UOM", filters: [["enabled", "=", 1]], fields: ["name"], limit_page_length: 0 });
  const all = (message ?? []).map((u) => u.name).filter((u) => /[\u0600-\u06ff]/.test(u) && !/فارغة|^شكارة$/.test(u)).sort((a, b) => a.localeCompare(b, "ar", { numeric: true }));
  return Object.fromEntries(cfg.categories.map((c) => [c.id, all.filter((u) => (UNIT_OF[c.id] ?? /./).test(u))]));
}
export async function addProduct(raw: Partial<NewProduct>, by: string): Promise<{ code: string; note: string | null }> {
  const cat = cfg.categories.find((c) => c.id === raw.category);
  if (!cat) throw new PriceError("اختار القسم");
  const uom = String(raw.uom ?? "");
  if (!(UNIT_OF[cat.id] ?? /./).test(uom)) throw new PriceError("اختار الوحدة");
  const weighed = WEIGHED.includes(cat.id);
  const mode: PriceMode = weighed && isPriceMode(raw.mode) ? raw.mode : cat.id === "wood" ? "both" : "unit";
  if (cat.id === "wood" && mode === "unit") throw new PriceError("الخشب بيتباع بالوزن بس");
  // الاسم بيبدأ بنوعه عشان يظهر في مكانه الصح - the name starts with its kind, so it lands in the right place
  const typed = String(raw.name ?? "").replace(/\s+/g, " ").trim();
  const start = START[cat.id];
  const name = darsText(!start || (cat.id === "sacks" ? /^(شيكار[ةه]\s+)?فحم\s/.test(typed) : typed.startsWith(`${start} `)) ? typed : `${start} ${typed}`);
  if (typed.length < 2) throw new PriceError("اكتب اسم المنتج");
  const photo = raw.photo ? imageOf(raw.photo) : null;
  if (raw.photo && !photo) throw new PriceError("الصورة مش مظبوطة أو كبيرة");
  const warehouse = cat.id === "wood" ? RETAIL.wood.from : FACTORY.sacks.warehouses[0].id;
  const plan = await planStock({ kind: "item", key: String(raw.key ?? ""), item: { name, group: cat.groups[0], uom, warehouse, price: null } } as unknown as Parameters<typeof planStock>[0]).catch((e) => {
    throw new PriceError(e instanceof Error ? e.message : "بيانات المنتج غلط");
  });
  if (plan.preview.problem) throw new PriceError(plan.preview.problem, 409);
  const per = uom === RETAIL.units.ton ? 1000 : sackKg(uom);
  if (weighed && !per) throw new PriceError("وزن الوحدة دي مش معروف");
  const uoms = weighed ? [{ uom, conversion_factor: 1 }, ...[{ uom: RETAIL.units.kg, conversion_factor: 1 / per! }, { uom: RETAIL.units.ton, conversion_factor: 1000 / per! }].filter((u) => u.uom !== uom)] : null;
  const { name: code } = await erpCreateItem({ ...plan.doc, is_sales_item: 1, ...(uoms ? { uoms } : {}) });
  forgetSacks();
  // المنتج اتعمل: أي حاجة بعده تقع بتتقال، ومش بتلغيه - the item exists: anything failing after this is reported, not undone
  const notes: string[] = [];
  const soft = (what: string, work: Promise<unknown>) => work.catch((e) => void notes.push(`${what} (${e instanceof Error ? e.message.slice(0, 120) : ""})`));
  await soft("طريقة البيع ما اتحفظتش", patchControl("price_modes", { [code]: mode }, by));
  if (homeOf(code, cat.groups[0]) !== cat.id) await soft("القسم ما اتحفظش", patchControl(MOVES, { [code]: cat.id }, by));
  if (photo) await soft("الصورة ما اتحفظتش", saveItemPhoto(code, photo, by));
  const used = mode === "both" ? (["kg", "ton"] as const) : ([mode] as const);
  for (const m of used) {
    const rate = Number(raw.prices?.[m]);
    if (rate > 0) await soft(`سعر ${m === "unit" ? uom : UNIT_LABEL[m]} ما اتسجلش`, erpAddSellingPrice({ itemCode: code, uom: m === "unit" ? uom : RETAIL.units[m], rate, from: erpToday() }));
  }
  return { code, note: notes.length ? `⚠️ المنتج اتعمل بس: ${notes.join("، ")}` : null };
}

// ===== 🗑️ حذف منتج: الرصيد بيتصفّى أو بيتحوّل الأول، وبعدها مسح — ولو ERPNext رفض (عليه حركات) بيتعطل ويستخبى من كل مكان =====
// Deleting a product: its stock is written off or converted first, then it is deleted — or, when ERPNext refuses (it has history), disabled and
// hidden everywhere
const REMOVED = "removed_products";
// الكروت اللي بأكتر من صنف: أي صنف من جوه الكارت - a card holding several items: any item inside it
async function itemToRemove(code: unknown): Promise<string> {
  if (typeof code !== "string" || !code) throw new PriceError("الصنف غلط");
  const { cards } = await pricesPayload();
  if (!cards.some((c) => c.code === code || c.prices.some((p) => p.target.items.some((i) => i.code === code)))) throw new PriceError("الصنف ده مش في القايمة", 404);
  return code;
}
export interface ProductUse { code: string; moves: number; uom: string; stock: { warehouse: string; title: string; qty: number }[] }
export async function productUse(raw: unknown): Promise<ProductUse> {
  const code = await itemToRemove(raw);
  const count = async (doctype: string, filters: unknown[]) => Number((await erpPost<{ message: number }>("/api/method/frappe.client.get_count", { doctype, filters })).message) || 0;
  const [ledger, sold, bins, item] = await Promise.all([
    count("Stock Ledger Entry", [["item_code", "=", code]]),
    count("Sales Invoice", [["Sales Invoice Item", "item_code", "=", code]]),
    erpPost<{ message: { warehouse: string; actual_qty: number }[] }>("/api/method/frappe.client.get_list", { doctype: "Bin", filters: [["item_code", "=", code], ["actual_qty", "!=", 0]], fields: ["warehouse", "actual_qty"], order_by: "actual_qty desc", limit_page_length: 0 }),
    erpPost<{ message: { stock_uom: string }[] }>("/api/method/frappe.client.get_list", { doctype: "Item", filters: [["name", "=", code]], fields: ["stock_uom"], limit_page_length: 1 }),
  ]);
  const stock = (bins.message ?? []).map((b) => ({ warehouse: b.warehouse, title: b.warehouse.replace(/ - AC$/, ""), qty: Math.round((Number(b.actual_qty) || 0) * 1000) / 1000 }));
  return { code, moves: ledger + sold, uom: item.message?.[0]?.stock_uom ?? "", stock: stock.filter((s) => s.qty !== 0) };
}
const stockSaid = <T,>(work: Promise<T>) => work.catch((e) => { throw e instanceof StockError ? new PriceError(e.message, e.status) : e; });
export async function clearPreview(raw: ClearInput) {
  await itemToRemove(raw?.code);
  return (await stockSaid(planClear(raw))).preview;
}
export async function clearProduct(raw: ClearInput) {
  await itemToRemove(raw?.code);
  return stockSaid(clearStock(raw));
}
export async function removeProduct(raw: unknown, by: string): Promise<{ code: string; how: "disable" | "delete" | "hide" }> {
  // 🧺 شيكارة من صفحة أسعار العملاء بس (مش صنف في ERPNext) - a customer-page sack only (not an ERPNext item)
  if (typeof raw === "string" && cfg.sacks.some((s) => raw === `sack:${s.name}`)) {
    await patchControl(REMOVED, { [raw]: true }, by);
    return { code: raw.slice(5), how: "hide" };
  }
  const use = await productUse(raw);
  const left = use.stock.filter((s) => s.qty > 0);
  if (left.length) throw new PriceError(`لسه عليه رصيد: ${left.map((s) => `${s.title} ${fmt(s.qty)}`).join("، ")} — صفّيه أو حوّله الأول`, 409);
  const disable = async () => {
    try {
      await erpRetireItem(use.code, "disable");
    } catch (e) {
      throw new PriceError(`ERPNext رفض التعطيل: ${e instanceof Error ? e.message.slice(0, 220) : ""}`, 502);
    }
    return "disable" as const;
  };
  let how: "disable" | "delete" = "delete";
  if (use.moves) how = await disable();
  else
    try {
      await erpRetireItem(use.code, "delete");
    } catch (e) {
      // مفيش رد ≠ رفض: ممكن يكون اتمسح - no answer isn't a refusal: it may be gone
      if (erpOutcomeUnknown(e)) throw new PriceError("ERPNext مردش — حدّث الصفحة وشوف المنتج اتحذف ولا لأ", 504);
      how = await disable();
    }
  await patchControl(REMOVED, { [use.code]: true }, by);
  forgetSacks();
  return { code: use.code, how };
}
export async function setProductPhoto(code: unknown, raw: unknown, by: string): Promise<{ title: string; removed: boolean }> {
  const { cards } = await pricesPayload();
  const card = cards.find((c) => c.code && c.code === code);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  const image = raw === null ? null : imageOf(raw);
  if (raw !== null && !image) throw new PriceError("الصورة مش مظبوطة أو كبيرة");
  await saveItemPhoto(card.code!, image, by);
  return { title: card.title, removed: !image };
}
