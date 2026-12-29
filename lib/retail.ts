// 🏪 قطاعي (أبلكيشن المصنع): الكيس وحدة بيع من الباكت، والرصيد دايما بالباكت (كيس صغير = 1/40 باكت). المتصفح والسيرفر
// The factory app's retail source: a bag is a selling unit of the packet and stock always stays in packets (a صغير bag = 1/40 packet). Browser + server
import { dashboardConfig } from "@/config/dashboard.config";

const cfg = dashboardConfig.sales.factory.retail;
export const RETAIL = cfg;
export const FACTORY_SPLIT = dashboardConfig.sales.factory.sacks.split;
export type SaleSource = "retail" | "main";
// bag = كيس من الباكت، والباقي للشكاير والخشب. من غير unit = وحدة الصنف (باكت / شيكارة) - bag = out of a packet; the rest are for sacks and wood. None = the item's own unit
export type SaleUnit = "bag" | "kg" | "ton" | "sack";
export const UNIT_LABEL: Record<SaleUnit, string> = { bag: "كيس", kg: "كيلو", ton: "طن", sack: "شيكارة" };
export const isWood = (code: string) => cfg.wood.items.includes(code);
export const SOURCE_TEXT: Record<SaleSource, string> = { retail: "🏪 قطاعي", main: "🏭 المخزن الرئيسي" };
export const NO_PRICE = "السعر لسه متحطش";
export const NO_STOCK = "خلصان";

// 🏪 أصناف القطاعي بس (الكونفج) - the only retail items (config)
export const retailItem = (code: string) => cfg.items.find((i) => i.code === code) ?? null;
export const isRetailBag = (code: unknown) => retailItem(String(code ?? ""))?.kind === "bag";

// كام كيس في الباكت (null = الصنف باكت بس) - bags per packet (null = sold by the packet only)
export const bagsPer = (code: string): number | null => cfg.bags[code] ?? null;
export const isBagLine = (code: unknown, uom: unknown) => uom === cfg.bagUom && bagsPer(String(code ?? "")) !== null;

// مفتاح السطر: نفس الصنف بالباكت وبالكيس سطرين مختلفين - the line key: one item sold by packet and by bag is two lines
const UNIT = /#(bag|kg|ton|sack)$/;
export const unitKey = (code: string, unit?: SaleUnit | null) => (unit ? `${code}#${unit}` : code);
export const unitOfKey = (key: string): SaleUnit | null => (UNIT.exec(key)?.[1] as SaleUnit | undefined) ?? null;
export const bagKey = (code: string) => unitKey(code, "bag");
export const isBagKey = (key: string) => unitOfKey(key) === "bag";
export const plainKey = (key: string) => key.replace(UNIT, "");
// وحدة ERPNext ← وحدة البيع - an ERPNext unit → the selling unit
export const unitOfUom = (code: unknown, uom: unknown): SaleUnit | null =>
  isBagLine(code, uom) ? "bag" : uom === cfg.units.kg ? "kg" : uom === cfg.units.ton ? "ton" : uom === cfg.units.sack ? "sack" : null;
export const lineKeyOf = (code: unknown, uom: unknown) => unitKey(String(code ?? ""), unitOfUom(code, uom));
// وزن الشيكارة من وحدتها («شيكارة 14 ك» = 14) - a sack's weight from its unit's name
export const sackKg = (uom: string): number | null => Number(/^شيكارة\s+(\d+(?:\.\d+)?)\s*ك$/.exec(uom.trim())?.[1]) || null;
// الكمية: الكيلو والطن بكسور (3 أرقام)، والباقي أعداد صحيحة - quantities: kilos and tons may have 3 decimals, the rest are whole
export const qtyOk = (qty: number, unit: SaleUnit | null | undefined) => Number.isFinite(qty) && qty > 0 && qty <= 100_000 && (unit === "kg" || unit === "ton" ? Math.abs(qty * 1000 - Math.round(qty * 1000)) < 1e-6 : Number.isInteger(qty));

// أكياس كاملة في رصيد بالباكت (0.075 باكت = 3 أكياس) - whole bags in a stock counted in packets
export const wholeBags = (packets: number, per: number) => Math.max(0, Math.floor(packets * per + 1e-6));
// الرصيد بالكلام: "3 باكت و12 كيس" - the stock in words
export function stockText(packets: number, per: number | null): string {
  if (!per) return `${Math.max(0, Math.round(packets * 100) / 100).toLocaleString("en-US")} باكت`;
  const bags = wholeBags(packets, per);
  const p = Math.floor(bags / per);
  const b = bags - p * per;
  return [p > 0 || !b ? `${p.toLocaleString("en-US")} باكت` : "", b ? `${b} كيس` : ""].filter(Boolean).join(" و");
}
// «3 فاتورة · 5 باكت · 12 كيس · 1,250 ج.م» لسطور التقارير - a source's line in the reports
export const sideText = (v: { invoices: number; packets: number; bags: number; sacks: number; total: number }) =>
  [`${v.invoices} فاتورة`, ...([[v.packets, "باكت"], [v.bags, "كيس"], [v.sacks, "شيكارة"]] as const).filter(([n]) => n !== 0).map(([n, u]) => `${n.toLocaleString("en-US")} ${u}`), `${v.total.toLocaleString("en-US")} ج.م`].join(" · ");
