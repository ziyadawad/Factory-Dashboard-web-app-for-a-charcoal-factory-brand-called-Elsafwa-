// 🏪 مخزن القطاعي (سيرفر): موجود ولا لأ، أصنافه بأسعار المصنع العادية، وسعر ومعامل الكيس على كل صنف. قراية بس
// The retail warehouse (server): whether it exists, its items at the factory's normal prices, and each item's bag price and factor. Read only
import { loadPriceVersions } from "./control-store";
import { bagPriceRows, catalog, erpItemUnits, prices, vanStock } from "./rep-sales";
import { priceVersionOn, versionPrice } from "./price-book";
import { FACTORY } from "./rep-auth";
import { sackItems } from "./factory-sacks";
import { erpPost } from "./erp";
import { noCache } from "./no-cache";
import { itemKey } from "./rep-item-key";
import { bagsPer, NO_PRICE, RETAIL } from "./retail";
import { productOfItem } from "./sales";
import { dashboardConfig } from "@/config/dashboard.config";
import type { RepOptions, RepProduct } from "./rep-types";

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

export async function retailOptions(date: string): Promise<NonNullable<RepOptions["retail"]>> {
  const problem = await retailProblem();
  if (problem) return { problem, products: [], sacks: [] };
  const items = catalog();
  const sackList = await sackItems();
  const codes = [...items.map((i) => i.code), ...sackList.map((i) => i.code)];
  const [list, bags, stock, units] = await Promise.all([prices(codes, true, date), bagPrices(Object.keys(RETAIL.bags), date), vanStock(RETAIL.warehouse, codes), erpItemUnits(codes), loadPriceVersions()]);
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
      .map((i): RepProduct => ({ code: itemKey(i.code), name: i.name, group: "sacks", image: null, rate: sackRate(i.code, list.get(i.code)?.rate ?? null), uom: i.uom, stock: stockOf(i.code), packets: 0 }))
      .sort((a, b) => b.stock - a.stock || a.name.localeCompare(b.name, "ar")),
  };
}
