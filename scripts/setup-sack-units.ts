// ⚖️🦷 تجهيز وحدات بيع الشكاير في ERPNext مرة واحدة: وحدة «شكارة»، صنفين الضرس بنفس إعدادات القديم، وسطر «طن» على كل شيكارة (أو تصحيح معامله).
// واحد واحد وبينهم وقفة، والموجود الصح بيتساب، ومفيش أي حركة رصيد. من غير --apply: قايمة بس
// The one-time setup of the sacks' selling units: the «شكارة» UOM, the two ضرس items with the old one's settings, and a «طن» row on every sack item
// (or its factor corrected). One by one with a pause; correct ones are left alone; no stock moves. Without --apply it only lists
// node --env-file=.env.local scripts/run-ts.cjs scripts/setup-sack-units.ts [--apply]
import { dashboardConfig } from "@/config/dashboard.config";
import { erpCreateItem, erpGetRaw, erpPost, erpSellUnit } from "@/lib/erp";
import { sackItems } from "@/lib/factory-sacks";
import { sackKg } from "@/lib/retail";

const { units } = dashboardConfig.sales.factory.retail;
const { split } = dashboardConfig.sales.factory.sacks;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Row = Record<string, unknown>;
type Uom = { name: string; uom: string; conversion_factor: number };
const has = async (doctype: string, name: string) => ((await erpPost<{ message: Row[] }>("/api/method/frappe.client.get_list", { doctype, fields: ["name"], filters: [["name", "=", name]] })).message ?? []).length > 0;

export async function main() {
  const apply = process.argv.includes("--apply");
  const step = async (label: string, done: boolean, run: () => Promise<unknown>, ok: () => Promise<boolean>) => {
    console.log(`${done ? "✅ موجود" : apply ? "➕" : "⏳ ناقص"}  ${label}`);
    if (done || !apply) return;
    await run();
    if (!(await ok())) throw new Error(`🛑 ${label}: اتبعت بس مش باين صح في ERPNext — وقفت`);
    console.log("   ✅ اتعمل");
    await wait(3000);
  };
  await step(`UOM «${units.sack}»`, await has("UOM", units.sack), () => erpSellUnit({ kind: "uom" }), () => has("UOM", units.sack));

  const old = await erpGetRaw<Row>("Item", split.from);
  const keep = (from: Row, keys: string[]) => Object.fromEntries(keys.filter((k) => from[k] !== undefined && from[k] !== null && from[k] !== "").map((k) => [k, from[k]]));
  const kg = sackKg(String(old.stock_uom))!;
  for (const name of split.into) {
    const doc = {
      doctype: "Item", item_code: name, item_name: name, description: name, item_group: old.item_group, stock_uom: old.stock_uom, is_stock_item: 1,
      ...keep(old, ["naming_series", "is_sales_item", "is_purchase_item", "include_item_in_manufacturing", "valuation_method", "default_material_request_type", "country_of_origin", "grant_commission", "custom_zero_rate", "image"]),
      uoms: [{ uom: old.stock_uom, conversion_factor: 1 }, { uom: units.kg, conversion_factor: 1 / kg }, { uom: units.ton, conversion_factor: 1000 / kg }],
      item_defaults: ((old.item_defaults as Row[]) ?? []).map((d) => keep(d, ["company", "default_warehouse", "income_account", "expense_account", "buying_cost_center", "selling_cost_center"])),
    };
    await step(`Item «${name}» (${old.item_group} · ${old.stock_uom})`, await has("Item", name), () => erpCreateItem(doc), () => has("Item", name));
  }
  for (const s of await sackItems()) {
    if (s.code === split.from) continue;
    const item = await erpGetRaw<{ name: string; stock_uom: string; uoms: Uom[] }>("Item", s.code);
    const weight = sackKg(item.stock_uom);
    if (!weight) {
      console.log(`⛔ ${s.code}: وزن «${item.stock_uom}» مش معروف`);
      continue;
    }
    for (const [uom, factor] of [[units.kg, 1 / weight], [units.ton, 1000 / weight]] as const) {
      const row = item.uoms.find((u) => u.uom === uom);
      const right = (f?: number) => !!f && Math.abs(f / factor - 1) < 1e-5;
      await step(
        `${item.name}: 1 ${uom} = ${Math.round(factor * 1e6) / 1e6} ${item.stock_uom}${row && !right(row.conversion_factor) ? ` (كان ${row.conversion_factor})` : ""}`, right(row?.conversion_factor),
        () => erpSellUnit(row ? { kind: "set", item: item.name, row: row.name, uom, factor } : { kind: "add", item: item.name, uom, factor }),
        async () => right((await erpGetRaw<{ uoms: Uom[] }>("Item", item.name)).uoms.find((u) => u.uom === uom)?.conversion_factor)
      );
    }
  }
}
