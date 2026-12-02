// 🗑️ سلة الخط: بتتحسب من الداتا لوحدها (بيشتغل في المتصفح والسيرفر) - the route basket, computed from the data (browser + server)
// عميل الخط بيتعد في الخط (المناطق والقوايم والمؤشرات) لو بياناته كاملة: موبايل + منطقة + عنوان — حتى لو مشتراش (بيبقى "متوقف").
// غير كده بيبقى في المراجعة، في تاب لكل خانة ناقصة. اللي دخل عشان بيانات ناقصة بيفضل (hold) حتى لو اتملت، لحد «↩ استرجاع».
// «❌ للحذف» = تاب "هيتحذفوا"
// A route customer counts in the route (areas / lists / KPIs) when his data is complete: mobile + area + address — even with
// no purchase (he is then "stopped"). Otherwise he is in review, one tab per missing field. By hand: «↩ استرجاع» = forced
// back into the route; «❌ للحذف» = the "to delete" tab (delete = disable in ERPNext)
import type { CustomerRow } from "./customer-types";

export type BasketTab = "mobile" | "area" | "address" | "inactive" | "delete" | "incomplete";
// hold = دخل المراجعة عشان بيانات ناقصة: بيفضل فيها (حتى لو اتملت) لحد «↩ استرجاع» - entered review for missing data: stays until «↩ استرجاع»
export type BasketMark = "keep" | "delete" | "hold";
// tabs = التابات اللي كان فيها وقت ما اتمسك (hold بس) - the tabs he was in when held (hold only)
export type BasketState = { id: string; state: BasketMark; by: string; at: string; tabs?: BasketTab[] };
export const MISSING_TABS: BasketTab[] = ["mobile", "area", "address"];

export const BASKET_TABS: { key: BasketTab; icon: string; label: string }[] = [
  { key: "incomplete", icon: "📝", label: "مجمعة" },
  { key: "mobile", icon: "☎️", label: "من غير موبايل" },
  { key: "area", icon: "📍", label: "من غير منطقة" },
  { key: "address", icon: "🏠", label: "من غير عنوان" },
  { key: "delete", icon: "❌", label: "هيتحذفوا" },
];

export const hasAddress = (r: CustomerRow) => !!r.address || !!r.gps;

// التابات اللي العميل فيها (فاضية = عميل عادي في الخط) - the tabs he is in (empty = a normal route customer)
// inRoute = عميل جوه خط (الموزعين / عملاء المصنع / أكتر من مندوب مش بيدخلوا السلة غير بـ «❌ للحذف»)
// heldTabs = تابات الـ hold: بيفضل فيها حتى لو البيانات اتملت (لحد «↩ استرجاع») - the held tabs: he stays even when completed
// الخانات الناقصة (موبايل / منطقة / عنوان) - the missing fields
export const missingTabs = (r: CustomerRow): BasketTab[] => [...(!r.mobile ? ["mobile" as const] : []), ...(!r.areaKey ? ["area" as const] : []), ...(!hasAddress(r) ? ["address" as const] : [])];
export const MISSING_AR: Record<string, string> = { mobile: "موبايل", area: "منطقة", address: "عنوان" };
export function basketTabsOf(r: CustomerRow, mark: BasketMark | undefined, stoppedDays: number, inRoute: boolean, heldTabs: BasketTab[] = []): BasketTab[] {
  if (mark === "delete") return ["delete"];
  if (!inRoute) return [];
  // «↩ استرجاع» بيشتغل بس لو العميل كامل فعلا؛ لو لسه ناقصه حاجة بيرجع لتابها - a restore holds only for a really complete customer
  if (mark === "keep") return missingTabs(r);
  const out: BasketTab[] = missingTabs(r);
  if (mark === "hold") for (const t of heldTabs) if (MISSING_TABS.includes(t) && !out.includes(t)) out.push(t);
  void stoppedDays; // الكامل اللي مشتراش بيفضل في خطه كـ "متوقف" - a complete customer with no purchase stays in his route as "stopped"
  return out;
}

// Check if customer is in the "incomplete" tab (missing any of mobile/area/address)
export function isIncomplete(r: CustomerRow, mark: BasketMark | undefined, inRoute: boolean): boolean {
  if (mark === "delete" || !inRoute) return false;
  return !r.mobile || !r.areaKey || !hasAddress(r);
}
