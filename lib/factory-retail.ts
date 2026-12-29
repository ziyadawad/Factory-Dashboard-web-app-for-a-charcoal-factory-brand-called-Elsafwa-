// 🏪 مخزن القطاعي (سيرفر): جاهز ولا لأ، أسعاره من قايمة «قطاعي»، ومعامل الكيس على كل صنف. قراية بس
// The retail warehouse (server): whether it is ready, its prices from the «قطاعي» list and each item's bag factor. Read only
import { catalog, erpItemUnits, retailPriceRows, vanStock } from "./rep-sales";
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
  const [warehouse, list] = await Promise.all([
    exists("Warehouse", [["name", "=", RETAIL.warehouse], ["disabled", "=", 0], ["is_group", "=", 0]]),
    exists("Price List", [["name", "=", RETAIL.priceList], ["enabled", "=", 1], ["selling", "=", 1]]),
  ]);
  if (!warehouse) return `مخزن «${RETAIL.warehouse}» لسه متعملش في ERPNext`;
  if (!list) return `قايمة أسعار «${RETAIL.priceList}» لسه متعملتش في ERPNext`;
  readyAt = Date.now();
  return null;
}

// سعر الوحدة (باكت / شيكارة) وسعر الكيس لكل صنف - each item's unit price (packet / sack) and its bag price
export type RetailPrice = { unit: number | null; bag: number | null };
export async function retailPrices(codes: string[], date: string): Promise<Map<string, RetailPrice>> {
  const [rows, units] = await Promise.all([retailPriceRows(codes), erpItemUnits(codes)]);
  const out = new Map<string, RetailPrice>(codes.map((c) => [c, { unit: null, bag: null }]));
  for (const r of rows) {
    const p = out.get(r.item_code);
    if (!p || (r.valid_from && r.valid_from > date) || (r.valid_upto && r.valid_upto < date)) continue;
    const uom = r.uom || units.get(r.item_code)?.stock;
    if (uom === units.get(r.item_code)?.stock) p.unit = Number(r.price_list_rate) || null;
    else if (uom === RETAIL.bagUom && bagsPer(r.item_code)) p.bag = Number(r.price_list_rate) || null;
  }
  return out;
}

// 🛡️ الكيس في ERPNext لازم يبقى 1 ÷ عدد الأكياس بالظبط، غير كده الرصيد هيغلط - the bag's ERPNext factor must be exactly 1 ÷ bags, or the stock would drift
export function bagProblem(code: string, units: Map<string, { stock: string; factors: Record<string, number> }>): string | null {
  const per = bagsPer(code);
  if (!per) return "الصنف ده بيتباع بالباكت بس";
  const factor = units.get(code)?.factors[RETAIL.bagUom];
  if (!factor) return "وحدة «كيس» لسه متضافتش للصنف في ERPNext";
  return Math.abs(factor * per - 1) > 1e-6 ? "معامل «كيس» في ERPNext غلط" : null;
}

export async function retailOptions(date: string): Promise<NonNullable<RepOptions["retail"]>> {
  const problem = await retailProblem();
  if (problem) return { problem, products: [], sacks: [] };
  const items = catalog();
  const sackList = await sackItems();
  const codes = [...items.map((i) => i.code), ...sackList.map((i) => i.code)];
  const [prices, stock, units] = await Promise.all([retailPrices(codes, date), vanStock(RETAIL.warehouse, codes), erpItemUnits(codes)]);
  const packets = productOfItem();
  const stockOf = (code: string) => Math.max(0, stock.get(code) ?? 0);
  return {
    problem: null,
    products: items.map((i): RepProduct => {
      const price = prices.get(i.code)!;
      const per = bagsPer(i.code);
      return {
        ...i, code: itemKey(i.code), rate: price.unit, uom: units.get(i.code)?.stock ?? "", stock: stockOf(i.code), registered: units.has(i.code),
        packets: packets.has(i.code) ? dashboardConfig.sales.packetsPerUnit[i.code] ?? 1 : 0,
        ...(per ? { bag: { per, rate: price.bag, problem: bagProblem(i.code, units) ?? (price.bag ? null : NO_PRICE) } } : {}),
      };
    }),
    sacks: sackList
      .map((i): RepProduct => ({ code: itemKey(i.code), name: i.name, group: "sacks", image: null, rate: prices.get(i.code)?.unit ?? null, uom: i.uom, stock: stockOf(i.code), packets: 0 }))
      .sort((a, b) => b.stock - a.stock || a.name.localeCompare(b.name, "ar")),
  };
}
