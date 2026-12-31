// 📦 كلام وألوان مشتركة لصفحات «المخزن والإنتاج» - shared words for the stock pages
import { withOldCasuarina } from "@/lib/casuarina";
import { bagsPer, stockText } from "@/lib/retail";
import type { StockPayload, StockWarehouse, WarehouseGroup } from "@/lib/stock-admin-types";

export const qtyText = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
export const moneyText = (n: number) => `${Math.round(n).toLocaleString("en-US")} ج`;
export const matches = (q: string, text: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => withOldCasuarina(text).toLowerCase().includes(w));
export const shortTitle = (w: StockWarehouse) => w.title.replace(/^مخزن /, "");
// القطاعي بيتباع بالكيس: 1.925 باكت = «1 باكت و37 كيس» - retail sells bags, so a fraction shows as packets and bags
export const qtyIn = (n: number, code: string, w: StockWarehouse) => (w.group === "retail" && n > 0 && bagsPer(code) && !Number.isInteger(n) ? stockText(n, bagsPer(code)) : qtyText(n));

export const GROUPS: { id: WarehouseGroup; icon: string; title: string; color: string }[] = [
  { id: "retail", icon: "🏪", title: "مخزن القطاعي", color: "#38BDF8" },
  { id: "main", icon: "🏭", title: "المخزن الرئيسي", color: "#A78BFA" },
  { id: "raw", icon: "🪵", title: "الخامات", color: "#D97706" },
  { id: "van", icon: "🚚", title: "العربيات", color: "#2F80ED" },
  { id: "wip", icon: "⏳", title: "تحت التسوية / التشغيل", color: "#94A3B8" },
];
// التعبئة قبل الإنتاج - packing before production
export const warehousesIn = (data: StockPayload, group: WarehouseGroup) =>
  data.warehouses.filter((w) => w.group === group).sort((a, b) => Number(/انتاج/.test(a.name)) - Number(/انتاج/.test(b.name)) || a.name.localeCompare(b.name, "ar"));
export function groupSummary(data: StockPayload, whs: StockWarehouse[]) {
  const names = new Set(whs.map((w) => w.name));
  const bins = data.bins.filter((b) => names.has(b.warehouse));
  return { items: new Set(bins.map((b) => b.code)).size, value: bins.reduce((t, b) => t + b.value, 0) };
}
export const summaryText = (v: { items: number; value: number }) => (v.items ? `${v.items.toLocaleString("en-US")} صنف · ${moneyText(v.value)}` : "فاضي");
