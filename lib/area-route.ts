// ===== المنطقة ← الخط (customers.areaRoutes، وإلا governorateRoutes) - area → route =====
// مكان واحد للقاعدة: مزامنة العملاء وطلبات الأسعار (/prices) بيستخدموا نفس الخريطة
// One home for the rule: the customers sync and the /prices order requests use the same map
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "./arabic";
import { isGovernorate } from "./customer-insights";

const cfg = dashboardConfig.customers;
const AREA_ROUTES = new Map(Object.entries(cfg.areaRoutes).map(([k, v]) => [normalizeArabic(k), v]));
const GOV_ROUTES = new Map(Object.entries(cfg.governorateRoutes).map(([k, v]) => [normalizeArabic(k).replace(/^ال/, ""), v]));
// 🗺️ المناطق اللي اتنقلت من «المستخدمين» بتغلب الخريطة (بتتملي مع كل قراية لملخص الإدارة) - areas moved from the users tab win over the map
let moved: Record<string, string> = {};
export const setAreaRoutes = (m: Record<string, string> | undefined) => void (moved = m ?? {});
// المنطقة لوحدها، من الخريطة بس (من غير قاعدة المحافظة) - the area alone, from the map only (no governorate rule)
export const routeOfArea = (area: string): string => moved[normalizeArabic(area)] ?? AREA_ROUTES.get(normalizeArabic(area)) ?? "";
export function routeForArea(area: string, governorate: string): string {
  const a = area && !isGovernorate(area) ? routeOfArea(area) : "";
  if (a) return a;
  const g = GOV_ROUTES.get(normalizeArabic(governorate || (isGovernorate(area) ? area : "")).replace(/^ال/, ""));
  return g ?? "";
}
