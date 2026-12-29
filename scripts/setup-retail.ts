// 🏪 تجهيز «قطاعي» في ERPNext مرة واحدة: المخزن + قايمة الأسعار + سطر «كيس» على الأصناف الناقصة. واحد واحد وبينهم وقفة، واللي موجود بيتساب
// من غير --apply: قايمة بس من غير أي كتابة. محتاج أدوار Item Manager (المخزن والأصناف) و Sales Master Manager (قايمة الأسعار)
// The one-time retail setup: the warehouse + the price list + the missing bag rows, one by one with a pause; existing ones are left alone.
// Without --apply it only lists. Needs the Item Manager and Sales Master Manager roles
// --no-bags = المخزن وقايمة الأسعار بس - the warehouse and the price list only
// node --env-file=.env.local scripts/run-ts.cjs scripts/setup-retail.ts [--apply] [--no-bags]
import { dashboardConfig } from "@/config/dashboard.config";
import { erpGetRaw, erpPost, erpRetailSetup } from "@/lib/erp";

const cfg = dashboardConfig.sales.factory.retail;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const list = <T>(body: Record<string, unknown>) => erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body }).then((r) => r.message ?? []);
type Uom = { uom: string; conversion_factor: number };

export async function main() {
  const apply = process.argv.includes("--apply");
  const has = async (doctype: string, name: string) => (await list({ doctype, fields: ["name"], filters: [["name", "=", name]] })).length > 0;
  const steps: { label: string; done: boolean; run: () => Promise<string>; ok: () => Promise<boolean> }[] = [
    { label: `مخزن «${cfg.warehouse}» تحت «${cfg.parent}»`, done: await has("Warehouse", cfg.warehouse), run: () => erpRetailSetup({ kind: "warehouse" }), ok: () => has("Warehouse", cfg.warehouse) },
    { label: `قايمة أسعار «${cfg.priceList}»`, done: await has("Price List", cfg.priceList), run: () => erpRetailSetup({ kind: "priceList" }), ok: () => has("Price List", cfg.priceList) },
  ];
  // الاسم في العمود اسم مستعار عشان ييجي زي ما ERPNext كاتبه - aliased, so it comes exactly as ERPNext stores it
  const items = await list<{ code: string; title: string }>({ doctype: "Item", fields: ["name as code", "item_name as title"] });
  for (const [code, per] of process.argv.includes("--no-bags") ? [] : Object.entries(cfg.bags)) {
    const item = items.find((i) => i.code === code || i.title === code);
    if (!item) {
      console.log(`⛔ ${code}: مش موجود في ERPNext`);
      continue;
    }
    const bag = async () => (await erpGetRaw<{ uoms: Uom[] }>("Item", item.code)).uoms.find((u) => u.uom === cfg.bagUom);
    const now = await bag();
    if (now && Math.abs(now.conversion_factor * per - 1) > 1e-6) console.log(`⚠️ ${code}: «كيس» = ${now.conversion_factor} مش ${1 / per} — اتساب، راجعه`);
    steps.push({ label: `${code}: 1 ${cfg.bagUom} = ${1 / per} باكت (الباكت ${per})`, done: !!now, run: () => erpRetailSetup({ kind: "bag", code, item: item.code }), ok: async () => Math.abs(((await bag())?.conversion_factor ?? 0) * per - 1) < 1e-6 });
  }
  for (const s of steps) {
    console.log(`${s.done ? "✅ موجود" : apply ? "➕" : "⏳ ناقص"}  ${s.label}`);
    if (s.done || !apply) continue;
    await s.run();
    if (!(await s.ok())) throw new Error(`🛑 ${s.label}: اتبعت بس مش باين صح في ERPNext — وقفت`);
    console.log("   ✅ اتعمل");
    await wait(5000);
  }
}
