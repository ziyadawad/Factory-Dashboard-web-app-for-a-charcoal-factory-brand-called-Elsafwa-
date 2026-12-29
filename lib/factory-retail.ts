// 🏪 مخزن القطاعي (سيرفر): موجود ولا لأ، أصنافه بأسعار المصنع العادية، وسعر ومعامل الكيس على كل صنف. قراية بس
// The retail warehouse (server): whether it exists, its items at the factory's normal prices, and each item's bag price and factor. Read only
import { loadPriceVersions } from "./control-store";
import { bagPriceRows, catalog, erpItemUnits, prices, unitPriceRows, vanStock } from "./rep-sales";
import { priceVersionOn, versionPrice } from "./price-book";
import { FACTORY } from "./rep-auth";
import { sackItems } from "./factory-sacks";
import { erpPost } from "./erp";
import { noCache } from "./no-cache";
import { itemKey } from "./rep-item-key";
import { bagsPer, isWood, NO_PRICE, RETAIL, sackKg, UNIT_LABEL, type SaleUnit } from "./retail";
import { productOfItem } from "./sales";
import { dashboardConfig } from "@/config/dashboard.config";
import type { RepOptions, RepProduct, RepSellUnit } from "./rep-types";

async function exists(doctype: string, filters: unknown[]): Promise<boolean> {
  const { message } = await erpPost<{ message: unknown[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields: ["name"], limit_page_length: 1 });
  return (message ?? []).length > 0;
}

// ناقص إيه في ERPNext (null = جاهز). الجاهز بيتحفظ 10 دقايق، والناقص بيتفحص كل مرة - what ERPNext still lacks (null = ready). Ready is kept
// 10 minutes; a missing part is checked every time
let readyAt = 0;
export async function retailProblem(): Promise<string | null> {
  if (Date.now() - readyAt < 10 * 60_000 && !noCache()) return null;
  if (!(await exists("Warehouse", [["name", "=", RETAIL.warehouse], ["disabled", "=", 0], ["is_group", "=", 0]]))) return `مخزن «${RETAIL.warehouse}» لسه متعملش في ERPNext`;
  readyAt = Date.now();
  return null;
}

// سعر الكيس من قايمة البيع العادية (الأحدث اللي بدأ) - the bag's price from the normal selling list (the latest already started)
export async function bagPrices(codes: string[], date: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await bagPriceRows(codes)) {
    if ((r.valid_from && r.valid_from > date) || (r.valid_upto && r.valid_upto < date)) continue;
    if (Number(r.price_list_rate) > 0) out.set(r.item_code, Number(r.price_list_rate));
  }
  return out;
}
// الشيكارة بسعر القايمة، إلا اللي سعر قايمته مش سعر الشيكارة (askPrice) - a sack at the list price, except those whose list price isn't per sack (askPrice)
export const sackRate = (code: string, list: number | null): number | null => (FACTORY.sacks.askPrice.includes(code) ? null : list || null);

// 🛡️ الكيس في ERPNext لازم يبقى 1 ÷ عدد الأكياس بالظبط، غير كده الرصيد هيغلط - the bag's ERPNext factor must be exactly 1 ÷ bags, or the stock would drift
export function bagProblem(code: string, units: Map<string, { stock: string; factors: Record<string, number> }>): string | null {
  const per = bagsPer(code);
  if (!per) return "الصنف ده بيتباع بالباكت بس";
  const factor = units.get(code)?.factors[RETAIL.bagUom];
  if (!factor) return `وحدة «كيس» لسه متضافتش للصنف في ERPNext (كيس = ${1 / per})`;
  return Math.abs(factor * per - 1) > 1e-6 ? "معامل «كيس» في ERPNext غلط" : null;
}

// ⚖️🪵 أصناف «شكاير» القطاعي: شكاير المصنع + الخشب - retail's "sacks" items: the factory's sacks + the wood
export async function retailSackItems(): Promise<{ code: string; name: string; uom: string }[]> {
  return [...(await sackItems()), ...RETAIL.wood.items.map((code) => ({ code, name: code, uom: RETAIL.units.ton }))];
}
type Units = Map<string, { stock: string; factors: Record<string, number> }>;
// معامل الوحدة لازم يبقى مظبوط في ERPNext، غير كده الرصيد هيغلط - the unit's ERPNext factor must be right, or the stock would drift
export function unitFactor(code: string, unit: SaleUnit | null, units: Units): { factor: number; problem: string | null } {
  const x = units.get(code);
  if (!x) return { factor: 0, problem: "مش متسجل في السيستم" };
  if (!unit) return { factor: 1, problem: null };
  const uom = unit === "bag" ? RETAIL.bagUom : RETAIL.units[unit];
  const factor = x.stock === uom ? 1 : x.factors[uom] ?? 0;
  if (unit === "sack") return { factor, problem: factor > 0 ? null : "حط وزن الشيكارة من الإعدادات الأول" };
  const weight = x.stock === RETAIL.units.ton ? 1000 : sackKg(x.stock);
  if (!weight) return { factor: 0, problem: "وزن وحدة الصنف مش معروف" };
  const right = (unit === "kg" ? 1 : 1000) / weight;
  if (!factor) return { factor: 0, problem: `وحدة «${uom}» لسه متضافتش للصنف في ERPNext` };
  return Math.abs(factor / right - 1) > 1e-5 ? { factor: 0, problem: `معامل «${uom}» في ERPNext غلط` } : { factor, problem: null };
}
// سعر كل وحدة من القايمة العادية (الأحدث اللي بدأ، ومن يوم pricesFrom) - each unit's price from the normal list (the latest started, from pricesFrom on)
export async function unitPrices(codes: string[], date: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await unitPriceRows(codes)) {
    if (!r.valid_from || r.valid_from < RETAIL.pricesFrom || r.valid_from > date || (r.valid_upto && r.valid_upto < date)) continue;
    if (Number(r.price_list_rate) > 0) out.set(`${r.item_code}|${r.uom}`, Number(r.price_list_rate));
  }
  return out;
}
// الوحدات اللي الصنف بيتباع بيها: كيلو · شيكارة · طن. شيكارة الفحم = وحدة الصنف نفسها بسعرها العادي - an item's selling units; a charcoal sack = the
// item's own unit at its normal price
export const unitsOf = (code: string): (SaleUnit | null)[] => (FACTORY.sacks.askPrice.includes(code) ? [null] : ["kg", isWood(code) ? "sack" : null, "ton"]);
export function sellUnits(code: string, units: Units, list: Map<string, { rate: number }>, priced: Map<string, number>): RepSellUnit[] {
  return unitsOf(code).map((unit) => {
    const { factor, problem } = unitFactor(code, unit, units);
    const rate = unit ? priced.get(`${code}|${RETAIL.units[unit as "kg" | "ton" | "sack"]}`) ?? null : sackRate(code, list.get(code)?.rate ?? null);
    return { unit, label: unit ? UNIT_LABEL[unit] : "شيكارة", factor, rate, problem: problem ?? (rate ? null : NO_PRICE) };
  });
}

export async function retailOptions(date: string): Promise<NonNullable<RepOptions["retail"]>> {
  const problem = await retailProblem();
  if (problem) return { problem, products: [], sacks: [] };
  const items = catalog();
  const sackList = await retailSackItems();
  const codes = [...items.map((i) => i.code), ...sackList.map((i) => i.code)];
  const [list, bags, priced, stock, units] = await Promise.all([prices(codes, true, date), bagPrices(Object.keys(RETAIL.bags), date), unitPrices(sackList.map((i) => i.code), date), vanStock(RETAIL.warehouse, codes), erpItemUnits(codes), loadPriceVersions()]);
  const version = priceVersionOn(date);
  const packets = productOfItem();
  const stockOf = (code: string) => Math.max(0, stock.get(code) ?? 0);
  return {
    problem: null,
    products: items.map((i): RepProduct => {
      const bag = bags.get(i.code) ?? null;
      const per = bagsPer(i.code);
      return {
        ...i, code: itemKey(i.code), rate: (version && versionPrice(version, i.code)) ?? list.get(i.code)?.rate ?? null, uom: units.get(i.code)?.stock ?? "", stock: stockOf(i.code), registered: units.has(i.code),
        packets: packets.has(i.code) ? dashboardConfig.sales.packetsPerUnit[i.code] ?? 1 : 0,
        ...(per ? { bag: { per, rate: bag, problem: bagProblem(i.code, units) ?? (bag ? null : NO_PRICE) } } : {}),
      };
    }),
    sacks: sackList
      .filter((i) => i.code !== FACTORY.sacks.split.from || stockOf(i.code) > 0)
      .map((i): RepProduct => ({ units: sellUnits(i.code, units, list, priced), code: itemKey(i.code), name: i.name, group: "sacks", image: null, rate: isWood(i.code) ? null : sackRate(i.code, list.get(i.code)?.rate ?? null), uom: i.uom, stock: stockOf(i.code), packets: 0 }))
      .sort((a, b) => b.stock - a.stock || a.name.localeCompare(b.name, "ar")),
  };
}
