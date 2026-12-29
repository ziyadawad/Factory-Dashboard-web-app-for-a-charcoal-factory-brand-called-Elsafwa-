// 🏪 قطاعي (أبلكيشن المصنع): الكيس وحدة بيع من الباكت، والرصيد دايما بالباكت (كيس صغير = 1/40 باكت). المتصفح والسيرفر
// The factory app's retail source: a bag is a selling unit of the packet and stock always stays in packets (a صغير bag = 1/40 packet). Browser + server
import { dashboardConfig } from "@/config/dashboard.config";

const cfg = dashboardConfig.sales.factory.retail;
export const RETAIL = cfg;
export type SaleSource = "retail" | "main";
export type SaleUnit = "bag";
export const SOURCE_TEXT: Record<SaleSource, string> = { retail: "🏪 قطاعي", main: "🏭 المخزن الرئيسي" };
export const NO_PRICE = "السعر لسه متحطش";
export const NO_STOCK = "خلصان";

// كام كيس في الباكت (null = الصنف باكت بس) - bags per packet (null = sold by the packet only)
export const bagsPer = (code: string): number | null => cfg.bags[code] ?? null;
export const isBagLine = (code: unknown, uom: unknown) => uom === cfg.bagUom && bagsPer(String(code ?? "")) !== null;

// مفتاح السطر: نفس الصنف بالباكت وبالكيس سطرين مختلفين - the line key: one item sold by packet and by bag is two lines
const BAG = "#bag";
export const bagKey = (code: string) => code + BAG;
export const isBagKey = (key: string) => key.endsWith(BAG);
export const plainKey = (key: string) => (isBagKey(key) ? key.slice(0, -BAG.length) : key);
export const lineKeyOf = (code: unknown, uom: unknown) => (isBagLine(code, uom) ? bagKey(String(code)) : String(code ?? ""));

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
