// 🧭 الصفحات المسموحة بترتيبها الواحد (= ترتيب كروت الرئيسية): الكروت والنقط والأسهم والسحب والكيبورد والشريط اللي تحت كلهم من هنا
// The allowed pages in their one order (= the launcher tiles'): tiles, dots, arrows, swipe, keyboard and the bottom bar all use this
import { dashboardConfig } from "@/config/dashboard.config";
import type { AccessView } from "./share-context";

const ALL_PAGES = dashboardConfig.pages.list.filter((page) => page.enabled !== false);
// access null = كل حاجة؛ control = بيشوف إدارة المصنع؛ sell = من بتوع «أبلكيشن البيع» - access null = everything; control = sees the control page; sell = one of the sales app's users
const allowed = (access: AccessView | null, control: boolean, sell: boolean, id: string) => (id === "audit" ? control : id === "sell" && !access ? sell : !access || access.tiles.includes(id) || access.pages.includes(id));
export const navPages = (access: AccessView | null, control: boolean, sell: boolean) => ALL_PAGES.filter((p) => p.id === "home" || allowed(access, control, sell, p.id));
export const navTiles = (access: AccessView | null, control: boolean, sell: boolean) => dashboardConfig.home.tiles.filter((t) => allowed(access, control, sell, t.id));
// العملاء عنوانها لوحدها، والباقي ?page= - customers has its own route, the rest are ?page=
export const CUSTOMERS_PAGE = "customers";
export const pageHref = (id: string) => (id === CUSTOMERS_PAGE ? "/customers" : `/?page=${id}`);

// اللينك ← الصفحة: ?page=<id>، والقديم ?view=debtors / month-summary و?page=<رقم> - the URL → the page: ?page=<id>, plus the old ?view= and ?page=<number>
const OLD_VIEWS: Record<string, string> = { debtors: "debtors", "month-summary": "month" };
export function pageIdFromUrl(search: string): string | null {
  const q = new URLSearchParams(search);
  const view = OLD_VIEWS[q.get("view") ?? ""];
  if (view) return view;
  const page = q.get("page");
  return page && /^\d+$/.test(page) ? dashboardConfig.pages.oldNumbers[Number(page) - 1] ?? null : page;
}

// جاي من صفحة العملاء (مسار تاني) على صفحة بعينها: الداشبورد بيفتحها ومبيرجعش للرئيسية. open = زي كارت (بعد عد 🏠)، step = أسهم
// Coming from the customers route to a given page: the dashboard opens it instead of the launcher. open = like a tile (🏠 countdown), step = arrows
const NAV_KEY = "elsafwa:nav";
export function markNav(kind: "open" | "step") {
  try {
    window.sessionStorage.setItem(NAV_KEY, kind);
  } catch {}
}
export function takeNav(): string | null {
  try {
    const kind = window.sessionStorage.getItem(NAV_KEY);
    window.sessionStorage.removeItem(NAV_KEY);
    return kind;
  } catch {
    return null;
  }
}
