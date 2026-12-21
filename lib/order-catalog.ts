// 🛒 اللي ينفع يتطلب من /prices، بنفس الأسعار اللي على الصفحة: كروت config + اللي فاضل من قايمة أسعار ERPNext + الشكاير.
// الصفحة والسيرفر بيقروا من هنا، فالإجمالي بيتحسب على السيرفر من نفس المصدر. قراية بس
// What can be ordered from /prices, at the prices shown there: the config cards + what's left from the ERPNext price list +
// the sacks. The page and the server both read this, so the server total has the same source. Read only
import { dashboardConfig } from "@/config/dashboard.config";
import { publicPriceList, type PublicProduct } from "./rep-sales";
import type { TierGroup } from "./price-tiers";

export type OrderProduct = { id: string; name: string; price: number; group?: string }; // price = سعر أول شريحة أو السعر الثابت - the first tier's price, or the fixed one

export const cardId = (itemCode: string) => `card:${itemCode}`;
export const erpId = (itemCode: string) => `erp:${itemCode}`;
export const sackId = (name: string) => `sack:${name}`;

const { products, sacks, sections, orders, tierGroups } = dashboardConfig.prices;
export const TIER_GROUPS: TierGroup[] = tierGroups.map(({ id, name, short, tiers }) => ({ id, name, short, tiers }));
export const tierGroupOf = (itemCode: string) => tierGroups.find((g) => g.itemCodes.includes(itemCode));
export const cardPrice = (p: (typeof products)[number]): number => tierGroupOf(p.itemCode)?.tiers[0].price ?? p.price ?? 0;
const SHOWN = new Set(sections.flatMap((s) => s.itemCodes));
const FIXED: OrderProduct[] = [
  ...products.filter((p) => SHOWN.has(p.itemCode)).map((p) => ({ id: cardId(p.itemCode), name: p.name, price: cardPrice(p), group: tierGroupOf(p.itemCode)?.id })),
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

// ===== الخطوط (المناطق في order-areas.ts) - lines (the areas are in order-areas.ts) =====
const ROUTES = dashboardConfig.customers.routes;
export const OTHER_LINE: string = orders.otherLine;
export const lineOfRoute = (repId: string): string => ROUTES.find((r) => r.repId === repId)?.name ?? OTHER_LINE;
