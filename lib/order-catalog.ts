// 🛒 اللي ينفع يتطلب من /prices، بنفس الأسعار اللي على الصفحة: كروت config + اللي فاضل من قايمة أسعار ERPNext + الشكاير.
// الصفحة والسيرفر بيقروا من هنا، فالإجمالي بيتحسب على السيرفر من نفس المصدر. قراية بس
// What can be ordered from /prices, at the prices shown there: the config cards + what's left from the ERPNext price list +
// the sacks. The page and the server both read this, so the server total has the same source. Read only
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "./arabic";
import { publicPriceList, type PublicProduct } from "./rep-sales";

export type OrderProduct = { id: string; name: string; price: number };

export const cardId = (itemCode: string) => `card:${itemCode}`;
export const erpId = (itemCode: string) => `erp:${itemCode}`;
export const sackId = (name: string) => `sack:${name}`;

const { products, sacks, sections, orders } = dashboardConfig.prices;
const SHOWN = new Set(sections.flatMap((s) => s.itemCodes));
const FIXED: OrderProduct[] = [
  ...products.filter((p) => SHOWN.has(p.itemCode)).map((p) => ({ id: cardId(p.itemCode), name: p.name, price: p.price })),
  ...sacks.map((s) => ({ id: sackId(s.name), name: s.name, price: s.price })),
].filter((p) => p.price > 0); // من غير سعر = مش بيتطلب - no price = not orderable

const erpProducts = (list: PublicProduct[]): OrderProduct[] => list.flatMap((p) => p.units.filter((u) => u.rate > 0).map((u) => ({ id: erpId(u.label), name: u.label, price: u.rate })));

// للصفحة: قايمة ERPNext جاهزة معاها - for the page, which already has the ERPNext list
export const orderProducts = (erp: PublicProduct[]): OrderProduct[] => [...FIXED, ...erpProducts(erp)];
// للسيرفر: ERPNext بيتسأل بس لو الطلب فيه صنف منه - for the server: ERPNext is asked only when the order has one of its items
export async function orderCatalog(ids: string[]): Promise<Map<string, OrderProduct>> {
  const erp = ids.some((id) => id.startsWith("erp:")) ? await publicPriceList() : [];
  return new Map(orderProducts(erp).map((p) => [p.id, p]));
}

// ===== الخطوط والمناطق - lines and areas =====
const ROUTES = dashboardConfig.customers.routes;
export const OTHER_LINE: string = orders.otherLine;
export const lineOfRoute = (repId: string): string => ROUTES.find((r) => r.repId === repId)?.name ?? OTHER_LINE;

// المناطق في الفورم بالخط: من خريطة العملاء من غير الشوارع والعلامات المميزة (العميل مش هيعرف "ش السوق" بتاع مين) ولا المكرر
// The form's areas by line: from the customers map, without streets / landmarks (ambiguous for a customer) or duplicates
const HIDDEN = new Set(orders.hiddenAreas.map(normalizeArabic));
const STREET = /^(ش|شارع|طريق|بجوار|يجوار|كوبر[ىي]|موقف|مجمع|مسجد|مول|نفق)(?=[\s.\d])/;
export function orderAreas(): { line: string; areas: string[] }[] {
  const seen = new Set<string>();
  const entries = Object.entries(dashboardConfig.customers.areaRoutes).filter(([name]) => {
    const key = normalizeArabic(name);
    if (seen.has(key) || HIDDEN.has(key) || STREET.test(name)) return false;
    seen.add(key);
    return true;
  });
  return ROUTES.map((r) => ({
    line: r.name,
    areas: entries
      .filter(([, repId]) => repId === r.repId)
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b, "ar")),
  })).filter((g) => g.areas.length > 0);
}
