// 📦 أرصدة المخازن من Bin في ERPNext (قراية بس): المعبأ، كل الشكاير، القطاعي، والخامات. الكمية زي ما هي في ERPNext، والتقريب في العرض بس
// The stock board from ERPNext's Bin (read only): packaged, every sack, retail and raw materials. Quantities as ERPNext holds them; only the display rounds
import { dashboardConfig } from "@/config/dashboard.config";
import { stockMinimums } from "@/config/stock-min";
import { loadPriceVersions } from "./control-store";
import { erpPost } from "./erp";
import { itemShortName } from "./item-identity";
import { noCache } from "./no-cache";
import { isRemoved } from "./removed-products";
import { shortUnit } from "./retail-names";
import { sackShort } from "./sack-text";
import type { BoardCard, BoardSection, StockBoard } from "./stock-board-types";
import type { ConfigErpStockItem } from "./types";

type Bin = { item_code: string; warehouse: string; actual_qty: number };
type Item = { name: string; item_name: string | null; stock_uom: string; disabled: number };
const erp = dashboardConfig.erp.stock;
const factory = dashboardConfig.sales.factory;
const CACHE_MS = 30_000;
const list = async <T,>(doctype: string, filters: unknown[], fields: string[]) =>
  (await erpPost<{ message: T[] | null }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0 })).message ?? [];
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const warehouseTitle = (w: string) => w.replace(/\s*-\s*AC$/, "");

// ترتيب الشكاير: النوع وبعدين الدرجة - sacks in order: the type, then the grade
const TYPES = [/برتقال/, /مانج/, /جازوارينا/, /جواف/, /زا?يتون/, /فواكه/, /درس|ضرس/];
const GRADES = [/ناعم/, /خشن/, /مكمورة$/, /مكمورة مصنع/, /تصدير/];
const rank = (name: string) => {
  const at = (list: RegExp[]) => (list.findIndex((re) => re.test(name)) + list.length + 1) % (list.length + 1);
  return at(TYPES) * 10 + at(GRADES);
};
const codesOf = (field: ConfigErpStockItem | undefined) => (field?.source === "erp" ? field.itemCodes : []);
const UNITS: Record<string, string> = { "كيلو جرام": "كجم" };

async function load(): Promise<StockBoard> {
  const cfg = factory.sacks;
  const [bins, finished, units] = await Promise.all([
    list<Bin>("Bin", [["actual_qty", "!=", 0]], ["item_code", "warehouse", "actual_qty"]),
    list<Item>("Item", [["item_group", "=", cfg.itemGroup], ["is_stock_item", "=", 1], ["has_variants", "=", 0]], ["name", "item_name", "stock_uom", "disabled"]),
    list<Item>("Item", [["item_group", "like", "خامات%"]], ["name", "stock_uom"]),
    loadPriceVersions().catch(() => null), // 🗑️ المحذوف - the deleted products
  ]);
  const at = new Map<string, Map<string, number>>(); // الصنف ← المخزن ← الكمية - item → warehouse → quantity
  for (const b of bins) at.set(b.item_code, (at.get(b.item_code) ?? new Map()).set(b.warehouse, Number(b.actual_qty) || 0));
  const qty = (code: string, warehouse: string) => r3(at.get(code)?.get(warehouse) ?? 0);
  const retail = new Set([factory.retail.warehouse, ...erp.retailWarehouses]);
  const mins = new Map<string, number>();
  for (const [group, cards] of [["packaged", erp.packaged], ["sacks", erp.sacks]] as const)
    for (const [card, variants] of Object.entries(cards))
      for (const [label, field] of Object.entries(variants)) {
        const tree = stockMinimums[group] as Record<string, { variants?: Record<string, number> } | undefined>;
        for (const code of codesOf(field)) mins.set(code, tree[card]?.variants?.[label] ?? 0);
      }
  const items = new Map(finished.map((i) => [i.name, i]));
  const card = (code: string, name: string, warehouse: string): BoardCard => ({
    code, name, unit: shortUnit(items.get(code)?.stock_uom ?? ""), qty: qty(code, warehouse), min: warehouse === factory.retail.warehouse ? 0 : mins.get(code) ?? 0,
  });
  const section = (warehouse: string, cards: BoardCard[]): BoardSection => ({ warehouse, title: warehouseTitle(warehouse), cards });

  const isSack = (i: Item) => i.stock_uom.startsWith(cfg.uomPrefix);
  const stocked = (code: string) => Array.from(at.get(code)?.values() ?? []).some((q) => r3(q) !== 0);
  const main = factory.warehouse;
  // 🗑️ محذوف ومفيهوش رصيد = مش بيبان - deleted and empty = not shown
  const live = (code: string) => (!isRemoved(code) && !items.get(code)?.disabled) || stocked(code);
  const mapped = Object.values(erp.packaged).flatMap((variants) => Object.values(variants).flatMap(codesOf));
  // أي منتج تاني اتحط في مخزن التعبئة بيبان لوحده - any other product kept in the packing warehouse shows on its own
  const extra = finished.filter((i) => !isSack(i) && !mapped.includes(i.name) && qty(i.name, main) !== 0).map((i) => i.name);
  const packaged = [...mapped.filter(live), ...extra].map((code) => ({ ...card(code, itemShortName(code) ?? items.get(code)?.item_name ?? code, main), unit: /مضغوط|كارتون/.test(code) ? "كرتونة" : /^كيس/.test(code) ? "كيس" : "باكت" }));
  // كل أصناف الشكاير في ERPNext. الموقوف والدرس القديم بيبانوا طول ما ليهم رصيد بس - every sack item; disabled ones and the old درس only while in stock
  const sacks = finished
    .filter((i) => isSack(i) && ((!i.disabled && i.name !== cfg.split.from) || stocked(i.name)))
    .map((i) => ({ ...card(i.name, i.name === cfg.split.from ? "درس (القديم)" : sackShort(i.name).replace(/مانجة/, "مانجو"), cfg.warehouses[0].id), unit: "شيكارة" }))
    .sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name, "ar"));

  // 🪵 الخامات: كل المخازن ما عدا القطاعي (زي ما كانت) - raw materials: every warehouse but retail (as before)
  const raw = (field: ConfigErpStockItem | undefined, manual: number, decimals: number) => {
    if (field?.source !== "erp") return manual;
    let total = 0;
    for (const code of field.itemCodes)
      for (const [w, q] of Array.from(at.get(code) ?? []))
        if (!retail.has(w)) total += q;
    return Math.round(total * 10 ** decimals) / 10 ** decimals;
  };
  const unitOf = (field: ConfigErpStockItem | undefined, manual: string) => {
    const uom = units.find((i) => codesOf(field).includes(i.name))?.stock_uom;
    return uom ? UNITS[uom] ?? uom : manual;
  };
  const m = dashboardConfig.data.stock.rawMaterials;
  const woodMin = stockMinimums.wood as Record<string, number | { total: number; subTypes: Record<string, number> } | undefined>;
  const minOf = (name: string) => {
    const v = woodMin[name];
    return typeof v === "number" ? v : v?.total ?? 0;
  };
  const subMin = (name: string, sub: string) => {
    const v = woodMin[name];
    return typeof v === "object" ? v.subTypes[sub] ?? 0 : 0;
  };
  const rawMaterials: StockBoard["raw"] = {
    wood: {
      unit: unitOf(Object.values(erp.wood).find((f) => f.source === "erp"), m.wood.unit),
      types: m.wood.types.filter((t) => !codesOf(erp.wood[t.name]).length || codesOf(erp.wood[t.name]).some(live)).map((t, i) => ({
        id: `wood-${i + 1}`,
        name: t.name,
        minimumThreshold: minOf(t.name),
        ...(t.subTypes
          ? { subTypes: t.subTypes.map((s) => ({ name: s.name, quantity: raw(erp.wood[s.name], s.quantity, 1), minimumThreshold: subMin(t.name, s.name) })) }
          : { quantity: raw(erp.wood[t.name], t.quantity ?? 0, 1) }),
      })),
    },
    packaging: m.packaging.map((p, i) => ({
      id: `packaging-${i + 1}`,
      name: p.name,
      title: p.title,
      icon: p.icon,
      unit: unitOf(erp.packaging[p.name], p.unit),
      quantity: raw(erp.packaging[p.name], p.quantity, 0),
      minimumThreshold: (stockMinimums.packaging as Record<string, number>)[p.name] ?? 0,
    })),
  };
  return {
    packaged: section(main, packaged),
    sacks: section(cfg.warehouses[0].id, sacks),
    retail: section(factory.retail.warehouse, factory.retail.items.filter((i) => live(i.code)).map((i) => ({ ...card(i.code, i.label, factory.retail.warehouse), unit: i.kind === "bag" ? "كيس" : "شيكارة" }))),
    raw: rawMaterials,
  };
}

let last: { at: number; data: StockBoard } | null = null;
let pending: Promise<StockBoard> | null = null;
export async function stockBoard(): Promise<StockBoard> {
  if (last && !noCache(last.at) && Date.now() - last.at < CACHE_MS) return last.data;
  pending ??= load().then((data) => ((last = { at: Date.now(), data }), data)).finally(() => (pending = null));
  return pending;
}
// المخزن والصنف دول من الصفحة؟ (لوحة الحركات) - are this warehouse and item on the board? (the movements panel)
export async function onBoard(warehouse: string, code: string | null): Promise<boolean> {
  const b = await stockBoard();
  const sections = [b.packaged, b.sacks, b.retail];
  return sections.some((x) => x.warehouse === warehouse) && (code === null || sections.some((s) => s.cards.some((c) => c.code === code)));
}
