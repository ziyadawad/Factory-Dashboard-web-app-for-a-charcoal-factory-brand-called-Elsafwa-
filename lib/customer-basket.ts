// 🗑️ سلة الخط: بتتحسب من الداتا لوحدها (بيشتغل في المتصفح والسيرفر) - the route basket, computed from the data (browser + server)
// عميل الخط "عادي" (في المناطق والقوايم والمؤشرات) = عنده موبايل + منطقة + عنوان، واشترى آخر stoppedDays يوم.
// غير كده بيبقى في السلة، في تاب لكل خانة ناقصة (عميل ناقصه كذا حاجة بيظهر في كل تاب منهم)، ولو بياناته كاملة ومشتراش =
// "⏸ مشتراش". اللي دخل عشان بيانات ناقصة بيفضل (hold) حتى لو اتملت، لحد «↩ استرجاع». «❌ للحذف» = تاب "هيتحذفوا"
// A route customer is "normal" (areas / lists / KPIs) with mobile + area + address and a purchase in the last stoppedDays days.
// Otherwise he is in the basket, one tab per missing field (several missing = several tabs); complete but no purchase =
// "inactive". By hand: «↩ استرجاع» = forced back into the route; «❌ للحذف» = the "to delete" tab (delete = disable in ERPNext)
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
  { key: "inactive", icon: "⏸", label: "مشتراش من أكتر من 60 يوم" },
  { key: "delete", icon: "❌", label: "هيتحذفوا" },
];

export const hasAddress = (r: CustomerRow) => !!r.address || !!r.gps;

// التابات اللي العميل فيها (فاضية = عميل عادي في الخط) - the tabs he is in (empty = a normal route customer)
// inRoute = عميل جوه خط (الموزعين / عملاء المصنع / أكتر من مندوب مش بيدخلوا السلة غير بـ «❌ للحذف»)
// heldTabs = تابات الـ hold: بيفضل فيها حتى لو البيانات اتملت (لحد «↩ استرجاع») - the held tabs: he stays even when completed
export function basketTabsOf(r: CustomerRow, mark: BasketMark | undefined, stoppedDays: number, inRoute: boolean, heldTabs: BasketTab[] = []): BasketTab[] {
  if (mark === "delete") return ["delete"];
  if (mark === "keep" || !inRoute) return [];
  const out: BasketTab[] = [];
  if (!r.mobile) out.push("mobile");
  if (!r.areaKey) out.push("area");
  if (!hasAddress(r)) out.push("address");
  if (mark === "hold") for (const t of heldTabs) if (MISSING_TABS.includes(t) && !out.includes(t)) out.push(t);
  if (out.length === 0 && (r.daysSince === null || r.daysSince > stoppedDays)) out.push("inactive");
  return out;
}

// Check if customer is in the "incomplete" tab (missing any of mobile/area/address)
export function isIncomplete(r: CustomerRow, mark: BasketMark | undefined, inRoute: boolean): boolean {
  if (mark === "delete" || mark === "keep" || !inRoute) return false;
  return !r.mobile || !r.areaKey || !hasAddress(r);
}
