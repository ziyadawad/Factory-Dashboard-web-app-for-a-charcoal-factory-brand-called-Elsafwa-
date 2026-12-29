// 🏪 مخزن القطاعي (سيرفر): موجود ولا لأ، وأصنافه (الكونفج) بأسعار المصنع العادية ورصيدها. قراية بس
// The retail warehouse (server): whether it exists, and its items (config) at the factory's normal prices with their stock. Read only
import { loadPriceVersions } from "./control-store";
import { bagPriceRows, erpItemUnits, prices, unitPriceRows, vanStock } from "./rep-sales";
import { priceVersionOn, versionPrice } from "./price-book";
import { FACTORY } from "./rep-auth";
import { sackItems, woodItems } from "./factory-sacks";
import { erpPost, erpToday } from "./erp";
import { noCache } from "./no-cache";
import { itemKey } from "./rep-item-key";
import { bagsPer, isRetailBag, isWeight, isWood, NO_PRICE, RETAIL, sackKg, UNIT_LABEL, type SaleUnit } from "./retail";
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

// ⚖️ كل صنف ليه سعر كيلو أو طن شغال: بيتباع بالوزن من القطاعي والرئيسي. الخشب الأول، وبعده الضرس - every item with a running kilo or ton price: sold by
// weight from retail and main. Wood first, then ضرس
const weighRank = (code: string) => (isWood(code) ? 0 : /^ضرس/.test(code) ? 1 : 2);
export async function weighedItems(date = erpToday()): Promise<{ code: string; name: string; uom: string }[]> {
  const all = [...(await woodItems()), ...(await sackItems()).filter((i) => !FACTORY.sacks.askPrice.includes(i.code))];
  const priced = await unitPrices(all.map((i) => i.code), date);
  return all.filter((i) => priced.has(`${i.code}|${RETAIL.units.kg}`) || priced.has(`${i.code}|${RETAIL.units.ton}`)).sort((a, b) => weighRank(a.code) - weighRank(b.code));
}
// 🛍️⚖️ «شكاير» القطاعي: اللي في الكونفج وموجودة في ERPNext + اللي بيتباع بالوزن - retail's "sacks": the config's that ERPNext has + those sold by weight
export async function retailSackItems(): Promise<{ code: string; name: string; uom: string; erpName?: string }[]> {
  const all = new Map((await sackItems()).map((i) => [i.code, i]));
  const own = new Set(RETAIL.items.map((i) => i.code));
  return [
    ...RETAIL.items.flatMap((i) => (i.kind === "sack" && all.has(i.code) ? [{ code: i.code, name: i.label, uom: all.get(i.code)!.uom, erpName: all.get(i.code)!.name }] : [])),
    ...(await weighedItems()).filter((i) => !own.has(i.code)),
  ];
}
// 🛍️ «أكياس» القطاعي: كل كيس صنف لوحده - retail's bags: each one its own item
const PICTURE = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.name, p.image ?? null]));
export const retailBagItems = () => RETAIL.items.filter((i) => isRetailBag(i.code)).map((i) => ({ code: i.code, name: i.label, image: PICTURE.get(i.image ?? "") ?? null }));
type Units = Map<string, { stock: string; factors: Record<string, number> }>;
// معامل الوحدة لازم يبقى مظبوط في ERPNext، غير كده الرصيد هيغلط - the unit's ERPNext factor must be right, or the stock would drift
export function unitFactor(code: string, unit: SaleUnit | null, units: Units): { factor: number; problem: string | null } {
  const x = units.get(code);
  if (!x) return { factor: 0, problem: "مش متسجل في السيستم" };
  if (!unit) return { factor: 1, problem: null };
  const uom = unit === "bag" ? RETAIL.bagUom : RETAIL.units[unit];
  const factor = x.stock === uom ? 1 : x.factors[uom] ?? 0;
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
// الوحدات اللي الصنف بيتباع بيها: كيلو · شيكارة · طن (الخشب بالوزن بس). الشيكارة = وحدة الصنف نفسها بسعرها العادي - an item's selling units (wood by
// weight only); a sack = the item's own unit at its normal price
export const unitsOf = (code: string): ("kg" | "ton" | null)[] => (FACTORY.sacks.askPrice.includes(code) ? [null] : isWood(code) ? ["kg", "ton"] : ["kg", null, "ton"]);
// اللي بيظهر في التطبيق: الوحدات اللي ليها سعر بس (مفيش ولا سعر = الشيكارة مكتوب عليها). الطن اللي سعره = الكيلو × 1000 بيتشال (نفس الحساب)
// Shown in the app: only the priced units (none at all = the sack, saying so). A ton price equal to the kilo's × 1000 is dropped (the same money)
export function shownUnits(units: RepSellUnit[]): RepSellUnit[] {
  const kilo = units.find((u) => u.unit === "kg" && !u.problem)?.rate ?? null;
  const by = units.filter((u) => isWeight(u.unit) && u.rate && !(u.unit === "ton" && kilo !== null && Math.abs(kilo * 1000 - u.rate) < 0.01));
  return [...units.filter((u) => u.unit === null && (u.rate || !by.length)), ...by];
}
export function sellUnits(code: string, units: Units, list: Map<string, { rate: number }>, priced: Map<string, number>): RepSellUnit[] {
  return unitsOf(code).map((unit) => {
    const { factor, problem } = unitFactor(code, unit, units);
    const rate = unit ? priced.get(`${code}|${RETAIL.units[unit]}`) ?? null : sackRate(code, list.get(code)?.rate ?? null);
    return { unit, label: unit ? UNIT_LABEL[unit] : "شيكارة", factor, rate, problem: problem ?? (rate ? null : NO_PRICE) };
  });
}

export async function retailOptions(date: string): Promise<NonNullable<RepOptions["retail"]>> {
  const problem = await retailProblem();
  if (problem) return { problem, products: [], sacks: [] };
  const bagList = retailBagItems();
  const sackList = await retailSackItems();
  const codes = [...bagList.map((i) => i.code), ...sackList.map((i) => i.code)];
  const [list, priced, stock, units] = await Promise.all([prices(codes, true, date), unitPrices(sackList.map((i) => i.code), date), vanStock(RETAIL.warehouse, codes), erpItemUnits(codes), loadPriceVersions()]);
  const version = priceVersionOn(date);
  const stockOf = (code: string) => Math.max(0, stock.get(code) ?? 0);
  return {
    problem: null,
    products: bagList.map((i): RepProduct => ({
      code: itemKey(i.code), name: i.name, group: "packets", image: i.image, rate: (version && versionPrice(version, i.code)) ?? list.get(i.code)?.rate ?? null,
      uom: units.get(i.code)?.stock ?? "", stock: stockOf(i.code), registered: units.has(i.code), packets: 0, single: true,
    })),
    sacks: sackList.map((i): RepProduct => ({
      section: weighRank(i.code) < 2 ? 1 : 0, units: shownUnits(sellUnits(i.code, units, list, priced)), code: itemKey(i.code), name: i.name, ...(i.erpName && i.erpName !== i.name ? { erpName: i.erpName } : {}), group: "sacks", image: null,
      rate: isWood(i.code) ? null : sackRate(i.code, list.get(i.code)?.rate ?? null), uom: i.uom, stock: stockOf(i.code), packets: 0,
    })),
  };
}
