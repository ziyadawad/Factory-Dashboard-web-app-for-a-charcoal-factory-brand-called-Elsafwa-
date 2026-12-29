// ⚖️ وزن الشيكارة: الخشب بيتكتب هنا (سطر «شكارة» على الصنف في ERPNext، فمفيش نسختين)، وشكاير الفحم وزنها من وحدتها نفسها
// The sack's weight: set here for the wood (the «شكارة» row on the ERPNext item itself, so there is one copy); a charcoal sack's comes from its own unit
import { erpGetRaw, erpSellUnit } from "./erp";
import { retailSackItems } from "./factory-retail";
import { FACTORY } from "./rep-auth";
import { erpItemUnits } from "./rep-sales";
import { isWood, RETAIL, sackKg } from "./retail";
import { StockError } from "./stock-admin";

export interface SackWeight { code: string; name: string; kg: number | null; fixed: boolean } // fixed = من وحدة الصنف - from the item's own unit
export const MAX_SACK_KG = 200;
const grams = (kg: number) => Math.round(kg * 1000) / 1000;

export async function sackWeights(): Promise<SackWeight[]> {
  const items = (await retailSackItems()).filter((i) => i.code !== FACTORY.sacks.split.from);
  const units = await erpItemUnits(items.map((i) => i.code));
  return items
    .filter((i) => units.has(i.code))
    .map((i) => {
      const x = units.get(i.code)!;
      return isWood(i.code) ? { code: i.code, name: i.name, kg: grams((x.factors[RETAIL.units.sack] ?? 0) * 1000) || null, fixed: false } : { code: i.code, name: i.name, kg: sackKg(x.stock), fixed: true };
    })
    .sort((a, b) => Number(a.fixed) - Number(b.fixed));
}
export async function setSackWeight(raw: unknown): Promise<{ code: string; before: number | null; after: number }> {
  const { code, kg } = (raw ?? {}) as { code?: unknown; kg?: unknown };
  const after = typeof kg === "number" ? grams(kg) : 0;
  if (typeof code !== "string" || !isWood(code)) throw new StockError("الصنف ده وزنه من وحدته نفسها");
  if (!(after > 0 && after <= MAX_SACK_KG)) throw new StockError(`الوزن من 0 لـ ${MAX_SACK_KG} كيلو`);
  type Doc = { name: string; stock_uom: string; uoms?: { name: string; uom: string; conversion_factor: number }[] };
  const read = () => erpGetRaw<Doc>("Item", code);
  const item = await read();
  if (item.stock_uom !== RETAIL.units.ton) throw new StockError(`${code}: وحدة الرصيد مش طن في ERPNext`);
  const row = item.uoms?.find((u) => u.uom === RETAIL.units.sack);
  const before = row ? grams(row.conversion_factor * 1000) : null;
  if (before === after) return { code, before, after };
  const factor = after / 1000;
  await erpSellUnit(row ? { kind: "set", item: item.name, row: row.name, uom: RETAIL.units.sack, factor } : { kind: "add", item: item.name, uom: RETAIL.units.sack, factor });
  const now = (await read()).uoms?.find((u) => u.uom === RETAIL.units.sack)?.conversion_factor ?? 0;
  if (Math.abs(now / factor - 1) > 1e-6) throw new StockError("الوزن اتبعت بس مش باين صح في ERPNext — حدّث الصفحة وراجعه", 502);
  return { code, before, after };
}
