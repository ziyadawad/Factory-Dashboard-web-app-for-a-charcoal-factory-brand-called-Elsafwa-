// 🛍️ شكاير الفحم للمصنع (سيرفر): الأصناف من ERPNext (المجموعة + وحدة «شيكارة …»)، ورصيد كل مخزن شكاير. قراية بس
// The factory's charcoal sacks (server): the items from ERPNext (the group + a «شيكارة …» unit) and each sack warehouse's stock. Read only
import { erpPost } from "./erp";
import { FACTORY, SACK_WAREHOUSES } from "./rep-auth";
import { noCache } from "./no-cache";
import { sackText } from "./sack-text";

const cfg = FACTORY.sacks;
export interface SackItem {
  code: string;
  name: string;
  uom: string;
}
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

let memo: { at: number; value: SackItem[] } | null = null;
export async function sackItems(): Promise<SackItem[]> {
  if (memo && !noCache() && Date.now() - memo.at < 5 * 60_000) return memo.value;
  const rows = await list<{ name: string; item_name: string | null; stock_uom: string }>({
    doctype: "Item",
    filters: [["item_group", "=", cfg.itemGroup], ["stock_uom", "like", `${cfg.uomPrefix}%`], ["disabled", "=", 0], ["is_sales_item", "=", 1]],
    fields: ["name", "item_name", "stock_uom"],
    order_by: "name asc",
  });
  const value = rows.map((r) => ({ code: r.name, name: sackText(r.item_name || r.name), uom: r.stock_uom }));
  memo = { at: Date.now(), value };
  return value;
}

// 🪵 أصناف الخشب (المجموعة + الاسم + رصيدها بالطن) - the wood items (the group + the name + stocked in طن)
let woodMemo: { at: number; value: SackItem[] } | null = null;
export async function woodItems(): Promise<SackItem[]> {
  if (woodMemo && !noCache() && Date.now() - woodMemo.at < 5 * 60_000) return woodMemo.value;
  const { wood, units } = FACTORY.retail;
  const rows = await list<{ name: string; item_name: string | null; stock_uom: string }>({
    doctype: "Item",
    filters: [["item_group", "=", wood.itemGroup], ["name", "like", `${wood.prefix}%`], ["stock_uom", "=", units.ton], ["disabled", "=", 0], ["is_sales_item", "=", 1]],
    fields: ["name", "item_name", "stock_uom"],
    order_by: "name asc",
  });
  const value = rows.map((r) => ({ code: r.name, name: r.name, uom: r.stock_uom }));
  woodMemo = { at: Date.now(), value };
  return value;
}

// صنف جديد / اتعطل / اتغير اسمه: القايمة تتقري من جديد - a new, disabled or renamed item: read the lists again
export const forgetSacks = () => void ((memo = null), (woodMemo = null));

// الصنف ← المخزن ← الرصيد - item → warehouse → stock
export async function sackStock(codes: string[]): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>();
  if (!codes.length) return out;
  const rows = await list<{ item_code: string; warehouse: string; actual_qty: number }>({
    doctype: "Bin",
    filters: [["warehouse", "in", SACK_WAREHOUSES], ["item_code", "in", codes]],
    fields: ["item_code", "warehouse", "actual_qty"],
  });
  for (const r of rows) out.set(r.item_code, { ...(out.get(r.item_code) ?? {}), [r.warehouse]: Number(r.actual_qty) || 0 });
  return out;
}
export const isSackLine = (uom: unknown) => String(uom ?? "").startsWith(cfg.uomPrefix);
// 🏪 علامة القطاعي (الرئيسي من غير علامة، زي ما كان) - the retail tag (main has none, as before)
export const RETAIL_TAG = "[source:retail]";
export const isRetailWarehouse = (w: unknown) => String(w ?? "") === FACTORY.retail.warehouse;
export const saleSourceOf = (warehouses: unknown[]): "retail" | "main" => (warehouses.some(isRetailWarehouse) ? "retail" : "main");
export const isSackWarehouse = (w: unknown) => SACK_WAREHOUSES.includes(String(w ?? ""));

// 🏷️ علامة نوع فاتورة المصنع في الملاحظات - the factory invoice kind's tag in the remarks
export const kindTag = (kind: "sacks" | "packets") => `[factory:${kind}]`;
// النوع: من العلامة، وإلا من مخزن الفاتورة (اللي اتعملت من ERPNext). القطاعي فيه النوعين: من أصنافها (sacks = فيها شكاير)
// The kind: from the tag, else the invoice's warehouse (made in ERPNext). Retail holds both: by its items (sacks = it has some)
export function saleKindOf(remarks: unknown, warehouses: unknown[], sacks: boolean): "sacks" | "packets" {
  const tag = /\[factory:(sacks|packets)\]/.exec(String(remarks ?? ""))?.[1];
  return tag ? (tag as "sacks" | "packets") : warehouses.some((w) => isSackWarehouse(w) || w === FACTORY.retail.wood.from) || (sacks && warehouses.some(isRetailWarehouse)) ? "sacks" : "packets";
}
