// 🏪 مخزن القطاعي (سيرفر): موجود ولا لأ، وأصنافه (الكونفج) بأسعار المصنع العادية ورصيدها. قراية بس
// The retail warehouse (server): whether it exists, and its items (config) at the factory's normal prices with their stock. Read only
import { isRemoved, notForSale } from "./removed-products";
import { loadPriceVersions } from "./control-store";
import { bagPriceRows, erpItemUnits, prices, unitPriceRows, vanStock } from "./rep-sales";
import { priceVersionOn, versionPrice } from "./price-book";
import { FACTORY } from "./rep-auth";
import { sackItems, woodItems } from "./factory-sacks";
import { erpPost, erpToday } from "./erp";
import { itemMode } from "./item-modes";
import { noCache } from "./no-cache";
import { itemKey } from "./rep-item-key";
import { bagsPer, isRetailBag, isWood, NO_PRICE, RETAIL, retailItem, sackKg, UNIT_LABEL, type SaleUnit } from "./retail";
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

// ⚖️ كل صنف ليه سعر كيلو أو طن شغال: بيتباع بالوزن من القطاعي والرئيسي. الخشب الأول، وبعده الدرس - every item with a running kilo or ton price: sold by
// weight from retail and main. Wood first, then درس
const weighRank = (code: string) => (isWood(code) ? 0 : /^(ضرس|درس)/.test(code) ? 1 : 2);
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
export const retailBagItems = () => RETAIL.items.filter((i) => isRetailBag(i.code) && !isRemoved(i.code)).map((i) => ({ code: i.code, name: i.label, image: PICTURE.get(i.image ?? "") ?? null }));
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
  await loadPriceVersions(); // ⚖️ طريقة بيع كل صنف (lib/item-modes) جاهزة - each item's selling mode is ready
  const [kg, ton] = [RETAIL.units.kg, RETAIL.units.ton];
  for (const r of await unitPriceRows(codes)) {
    if (!r.valid_from || r.valid_from < RETAIL.pricesFrom || r.valid_from > date || (r.valid_upto && r.valid_upto < date)) continue;
    // اللي الأدمن اختاره بس: «كيلو» = سعر الطن القديم مش محسوب، و«شيكارة» = ولا واحد فيهم - only what the admin chose
    const mode = itemMode(r.item_code);
    if (mode === "unit" || (mode === "kg" && r.uom !== kg) || (mode === "ton" && r.uom !== ton)) continue;
    if (Number(r.price_list_rate) > 0) out.set(`${r.item_code}|${r.uom}`, Number(r.price_list_rate));
  }
  // وحدة مالهاش سعر بتتحسب من التانية (الطن = 1000 كيلو) - a unit without a price comes from the other (a ton = 1000 kilos)
  for (const code of codes) {
    const [k, t] = [out.get(`${code}|${kg}`), out.get(`${code}|${ton}`)];
    if (k && !t) out.set(`${code}|${ton}`, Math.round(k * 1000 * 100) / 100);
    if (t && !k) out.set(`${code}|${kg}`, Math.round((t / 1000) * 100) / 100);
  }
  return out;
}
// بالوزن (كيلو وطن) أو بالشيكارة، مش الاتنين - by weight (kilo and ton) or by the sack, never both
export const weighs = (code: string, priced: Map<string, number>) => !FACTORY.sacks.askPrice.includes(code) && (isWood(code) || priced.has(`${code}|${RETAIL.units.kg}`) || priced.has(`${code}|${RETAIL.units.ton}`));
// اللي بيظهر في التطبيق: وحدات الوزن الشغالة (ولو مفيش: أول واحدة مكتوب عليها ليه) - shown in the app: the working weight units (none: the first, saying why)
export function shownUnits(units: RepSellUnit[]): RepSellUnit[] {
  const ok = units.filter((u) => !u.problem);
  return ok.length ? ok : units.slice(0, 1);
}
export function sellUnits(code: string, units: Units, list: Map<string, { rate: number }>, priced: Map<string, number>): RepSellUnit[] {
  return (weighs(code, priced) ? (["kg", "ton"] as const) : [null]).map((unit) => {
    const { factor, problem } = unitFactor(code, unit, units);
    const rate = unit ? priced.get(`${code}|${RETAIL.units[unit]}`) ?? null : sackRate(code, list.get(code)?.rate ?? null);
    return { unit, label: unit ? UNIT_LABEL[unit] : "شيكارة", factor, rate, problem: problem ?? (rate ? null : NO_PRICE) };
  });
}

export async function retailOptions(date: string): Promise<NonNullable<RepOptions["retail"]>> {
  const problem = await retailProblem();
  if (problem) return { problem, products: [], sacks: [] };
  const bagList = retailBagItems().filter((i) => !notForSale(i.code));
  // 🙈 بيظهر من الشكاير اللي في الكونفج بس؛ الخشب والدرس والباقي مستخبيين (الصنف نفسه زي ما هو) - only the config's sacks show; wood, درس and the rest are hidden (items untouched)
  const sackList = (await retailSackItems()).filter((i) => retailItem(i.code) && !notForSale(i.code));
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
      section: weighs(i.code, priced) ? 1 : 0, units: shownUnits(sellUnits(i.code, units, list, priced)), code: itemKey(i.code), name: i.name, ...(i.erpName && i.erpName !== i.name ? { erpName: i.erpName } : {}), group: "sacks", image: null,
      rate: isWood(i.code) ? null : sackRate(i.code, list.get(i.code)?.rate ?? null), uom: i.uom, stock: stockOf(i.code), packets: 0,
    })),
  };
}
