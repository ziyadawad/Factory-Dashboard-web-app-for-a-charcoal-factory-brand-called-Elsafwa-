// 🔁 تعبئة مخزن القطاعي: تحويل من المخزن الرئيسي (الباكتات أو الشكاير) أو رصيد افتتاحي لأول مرة. المخازن بيحددها السيرفر، والكتابة نفس
// طريق «المخزن والإنتاج» (مستند ERPNext جديد معتمد، من غير رصيد سالب)
// Filling the retail warehouse: a transfer from the main one (packets or sacks), or an opening balance the first time. The server sets the
// warehouses; writing goes the "stock and production" way (a NEW submitted ERPNext document, never below zero)
import { erpPost } from "./erp";
import { retailBagItems, retailProblem, retailSackItems } from "./factory-retail";
import { FACTORY, SACK_WAREHOUSES } from "./rep-auth";
import { RETAIL, retailItem } from "./retail";
import { StockError, stockPayload } from "./stock-admin";
import type { StockInput, StockPayload } from "./stock-admin-types";
import { vanMoves } from "./van-moves";

// الشكاير من مخزن الإنتاج (الأول في الكونفج)، والأكياس من مخزن التعبئة، والخشب (لو بيتباع) من خامات الإنتاج - sacks from the production store (the first in config), bags from the packing store, wood (if sold) from the production raw store
export const MAIN_WAREHOUSES = [SACK_WAREHOUSES[0], FACTORY.warehouse, ...(RETAIL.wood.items.length ? [RETAIL.wood.from] : [])];
export interface RetailPayload {
  problem: string | null; // لسه متعملش في ERPNext - not created in ERPNext yet
  warehouse: string;
  main: string[];
  data: StockPayload | null;
}
const sellable = async () => new Set([...retailBagItems(), ...(await retailSackItems())].map((i) => i.code));

// «فحم بلدي (شيكارة فحم جازوارينا خشن)»: الاسم اللي بيتباع بيه واسم ERPNext - the selling name and ERPNext's
const shownName = (code: string, name: string) => { const label = retailItem(code)?.label; return label && label !== name ? `${label} (${name})` : name; };
export async function retailPayload(): Promise<RetailPayload> {
  const base = { warehouse: RETAIL.warehouse, main: MAIN_WAREHOUSES };
  const [problem, all, codes] = await Promise.all([retailProblem(), stockPayload(), sellable()]);
  const order = [RETAIL.warehouse, ...MAIN_WAREHOUSES];
  const warehouses = all.warehouses.filter((w) => order.includes(w.name)).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const exists = warehouses.some((w) => w.name === RETAIL.warehouse);
  return {
    ...base, problem,
    data: exists ? { ...all, warehouses, items: all.items.filter((i) => codes.has(i.code)).map((i) => ({ ...i, name: shownName(i.code, i.name) })), bins: all.bins.filter((b) => order.includes(b.warehouse) && codes.has(b.code)) } : null,
  };
}

// 🔒 اللي جاي من الصفحة: الأصناف والكمية والتاريخ والسبب بس. المخازن من هنا - from the page: items, quantities, date and reason only; the warehouses come from here
export async function fillInput(raw: unknown): Promise<StockInput> {
  const r = (raw ?? {}) as StockInput;
  if (r.kind !== "transfer" && r.kind !== "reco") throw new StockError("طلب غلط");
  const items = Array.isArray(r.items) ? r.items : [];
  const codes = await sellable();
  if (!items.length || items.some((i) => !codes.has(String(i?.code)))) throw new StockError("اختار أصناف من اللي بتتباع");
  const base = { key: r.key, date: r.date, reason: r.reason, items };
  if (r.kind === "transfer") {
    if (!MAIN_WAREHOUSES.includes(String(r.warehouse))) throw new StockError("التعبئة من المخزن الرئيسي بس");
    return { ...base, kind: "transfer", warehouse: r.warehouse, to: RETAIL.warehouse };
  }
  // 📋 الافتتاحي مرة واحدة لكل صنف: بعد أي حركة هيمسح اللي اتباع - the opening balance once per item: after any movement it would wipe what was sold
  const { message: moved } = await erpPost<{ message: { item_code: string }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Stock Ledger Entry", filters: [["warehouse", "=", RETAIL.warehouse], ["is_cancelled", "=", 0], ["item_code", "in", items.map((i) => i.code)]], fields: ["item_code"], group_by: "item_code", limit_page_length: 0,
  });
  if (moved?.length) throw new StockError(`${moved.map((m) => m.item_code).join("، ")}: ليه حركات في القطاعي خلاص — الرصيد الافتتاحي لأول مرة بس، استخدم «تعبئة القطاعي»`, 409);
  return { ...base, kind: "reco", warehouse: RETAIL.warehouse };
}

// 🧾 سجل المخزن: نفس سجل العربية على مخزن القطاعي - the warehouse's history: the van history on the retail warehouse
export async function retailMoves(from: string | null, to: string | null) {
  const moves = await vanMoves({ ...FACTORY, id: "factory-retail", warehouse: RETAIL.warehouse }, from, to);
  return { ...moves, names: { ...moves.names, ...Object.fromEntries((await retailSackItems()).map((i) => [i.code, i.name])) } };
}
