// صفحة البداية (أول صفحة في الداشبورد، id "home"): الضغط على كارت بيفتح صفحته لمدة home.returnSeconds (دقيقتين)
// وبعدين يرجع لصفحة البداية لوحده. أي لمسة بتبدأ العداد من الأول، و🏠 في الهيدر (عليه حلقة العد) بيرجع على طول.
// جوه الداشبورد ده state عادي؛ الصفحات اللي برّه (زي /customers) بتعرف من علامة في sessionStorage (التاب ده بس)
// The launcher (the dashboard's first page, id "home"): a tile opens its page for home.returnSeconds (2 min), then it
// returns to the launcher by itself. Any touch restarts the countdown; 🏠 in the header (with the countdown ring)
// returns at once. Inside the dashboard it's plain state; pages outside it (like /customers) learn it from a
// sessionStorage mark (this tab only)
import { dashboardConfig } from "@/config/dashboard.config";

export const LAUNCH_KEY = "elsafwa:launched";
export const HOME_PAGE_ID = "home";
export const HOME_URL = `/?page=${HOME_PAGE_ID}`;
export const RETURN_SECONDS = dashboardConfig.home.returnSeconds;

export function setLaunchMark() {
  try {
    window.sessionStorage.setItem(LAUNCH_KEY, "1");
  } catch {}
}

export function clearLaunchMark() {
  try {
    window.sessionStorage.removeItem(LAUNCH_KEY);
  } catch {}
}

export function hasLaunchMark(): boolean {
  try {
    return window.sessionStorage.getItem(LAUNCH_KEY) === "1";
  } catch {
    return false;
  }
}

