// 🧾 «أبلكيشن البيع»: فواتير النهارده لكل يوزر (null = ERPNext مردش عليه) - the sell page: today's invoices per user (null = ERPNext did not answer for it)
export const SELL_URL = "/api/factory-sell";
export type SellUser = { id: string; name: string; van: string; line: string | null; factory: boolean; invoices: number | null; total: number | null };
export type SellToday = { invoices: number | null; total: number | null; users: SellUser[] };
