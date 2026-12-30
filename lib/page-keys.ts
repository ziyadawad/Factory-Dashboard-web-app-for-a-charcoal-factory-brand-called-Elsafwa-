// روابط بيانات بتستخدمها الرئيسية والصفحة نفسها (برّه الصفحة، عشان الرئيسية متجيبش كود الصفحة كله)
// Data keys shared by the launcher and the page itself (outside the page, so the launcher doesn't pull in the whole page)
import type { DebtorsData } from "./debtors";
import { ORDERS_URL } from "./order-alerts";

export const SITE_STATS_URL = `${ORDERS_URL}?stats=1`;
export const DEBTORS_KEY = "/api/debtors";
export const debtorsFetcher = async (url: string): Promise<DebtorsData> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
