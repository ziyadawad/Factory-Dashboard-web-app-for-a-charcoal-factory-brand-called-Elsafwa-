// فحم طالع من الأفران - قراية بس من ERPNext. التسجيل الحقيقي للفحم: Stock Entry "Manufacture" اللي بتصرف خشب
// وبتطلّع شكاير فحم (شيكارة 14 ك، درس 20 ك، مكمورة 22 ك ...). الوزن بالكيلو من وحدة "كيلو جرام" في كل صنف
// (لو مش موجودة: الرقم اللي في اسم الوحدة). الصافي = الفحم اللي طلع − أي فحم من نفس المجموعة اتصرف في نفس المستندات
// Charcoal out of the kilns - read-only. Charcoal output is recorded as "Manufacture" Stock Entries that consume wood
// and produce charcoal sacks (شيكارة 14 ك, درس 20 ك, مكمورة 22 ك ...). Weight in kg from each item's "كيلو جرام" UOM
// (fallback: the number in the UOM name). Net = charcoal produced − charcoal of the same group those entries consume
import { dashboardConfig } from "@/config/dashboard.config";
import { erpGet, erpPost } from "./erp";
import { noCache } from "./no-cache";

const CH = dashboardConfig.home.monthSummary.charcoal;
export const WOOD_ITEMS = Object.values(dashboardConfig.erp.stock.wood).flatMap((f) => (f.source === "erp" ? f.itemCodes : []));

async function getList<T>(doctype: string, body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, limit_page_length: 0, ...body });
  return message;
}

// مجموعة الصنف + كيلو لكل وحدة (كاش ساعة) - an item's group + kg per stock unit (cached 1 h)
type ItemInfo = { at: number; group: string; kg: number | null };
const items = new Map<string, ItemInfo>();
async function itemInfo(codes: string[]): Promise<Map<string, ItemInfo>> {
  const stale = codes.filter((c) => {
    const hit = items.get(c);
    return !hit || Date.now() - hit.at > 60 * 60_000;
  });
  await Promise.all(
    stale.map(async (code) => {
      const { data } = await erpGet<{ data: { item_group?: string; stock_uom?: string; uoms?: { uom: string; conversion_factor: number }[] } }>(
        `/api/resource/Item/${encodeURIComponent(code)}`
      );
      const factor = data.uoms?.find((u) => u.uom === CH.kgUom)?.conversion_factor;
      const inName = /(\d+(?:\.\d+)?)\s*ك/.exec(data.stock_uom ?? "");
      const kg = factor && factor > 0 ? 1 / factor : inName ? Number(inName[1]) : null;
      items.set(code, { at: Date.now(), group: String(data.item_group ?? ""), kg });
    })
  );
  return items;
}

// سطور الفحم في الفترة: لكل مستند تصنيع، كيلو كل صنف فحم طلع (صافي) + الخشب اللي اتصرف فيه
// The charcoal lines in a date range: per manufacture entry, the net kg of each charcoal item + the wood it consumed
export interface CharcoalLine {
  voucher: string;
  date: string;
  item: string;
  kg: number;
}
export async function charcoalLines(from: string, to: string): Promise<{ lines: CharcoalLine[]; wood: { voucher: string; item: string; qty: number }[] }> {
  const woodOut = await getList<{ voucher_no: string; item_code: string; qty: number | null }>("Stock Ledger Entry", {
    filters: [
      ["voucher_type", "=", "Stock Entry"],
      ["item_code", "in", WOOD_ITEMS],
      ["actual_qty", "<", 0],
      ["is_cancelled", "=", 0],
      ["posting_date", "between", [from, to]],
    ],
    fields: ["voucher_no", "item_code", "sum(actual_qty) as qty"],
    group_by: "voucher_no, item_code",
  });
  if (woodOut.length === 0) return { lines: [], wood: [] };
  const manufactures = await getList<{ name: string }>("Stock Entry", {
    filters: [
      ["name", "in", Array.from(new Set(woodOut.map((r) => r.voucher_no)))],
      ["stock_entry_type", "=", "Manufacture"],
      ["docstatus", "=", 1],
    ],
    fields: ["name"],
  });
  if (manufactures.length === 0) return { lines: [], wood: [] };
  const made = new Set(manufactures.map((m) => m.name));
  const rows = await getList<{ voucher_no: string; posting_date: string; item_code: string; qty: number | null }>("Stock Ledger Entry", {
    filters: [
      ["voucher_no", "in", Array.from(made)],
      ["is_cancelled", "=", 0],
      ["item_code", "not in", WOOD_ITEMS],
    ],
    fields: ["voucher_no", "posting_date", "item_code", "sum(actual_qty) as qty"],
    group_by: "voucher_no, posting_date, item_code",
  });
  const info = await itemInfo(Array.from(new Set(rows.map((r) => r.item_code))));
  const lines: CharcoalLine[] = [];
  for (const r of rows) {
    const it = info.get(r.item_code);
    if (!it || it.group !== CH.itemGroup) continue;
    if (it.kg === null) {
      console.warn(`[charcoal] no kg for "${r.item_code}" (add a "${CH.kgUom}" UOM to the item)`);
      continue;
    }
    lines.push({ voucher: r.voucher_no, date: String(r.posting_date).slice(0, 10), item: r.item_code, kg: Number(r.qty ?? 0) * it.kg });
  }
  const wood = woodOut.filter((r) => made.has(r.voucher_no)).map((r) => ({ voucher: r.voucher_no, item: r.item_code, qty: -Number(r.qty ?? 0) }));
  return { lines, wood };
}

// كيلو الفحم الصافي لكل يوم في الفترة - net charcoal kg per day in a date range
export async function charcoalKgByDay(from: string, to: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { lines } = await charcoalLines(from, to);
  for (const l of lines) out.set(l.date, (out.get(l.date) ?? 0) + l.kg);
  return out;
}

export const sumKg = (byDay: Map<string, number>, from: string, to: string) =>
  Array.from(byDay.entries()).reduce((n, [d, kg]) => (d >= from && d <= to ? n + kg : n), 0);

// لصفحة الإنتاج: النهارده + الشهر + آخر يوم اتسجل فيه (كاش 5 دقايق، ولو فشل آخر نتيجة نجحت)
// For the kilns page: today + this month + the last recorded day (cached 5 min; on failure the last good result)
export interface CharcoalSummary {
  todayKg: number;
  monthKg: number;
  last: { date: string; kg: number } | null;
}
let cached: { at: number; key: string; value: CharcoalSummary } | null = null;
let pending: Promise<CharcoalSummary> | null = null;
export function charcoalSummary(today: string): Promise<CharcoalSummary> {
  const monthStart = `${today.slice(0, 7)}-01`;
  if (cached && cached.key === today && !noCache() && Date.now() - cached.at < 5 * 60_000) return Promise.resolve(cached.value);
  if (!pending) {
    pending = charcoalKgByDay(monthStart, today)
      .then((byDay) => {
        const days = Array.from(byDay.entries()).filter(([, kg]) => kg !== 0).sort(([a], [b]) => (a < b ? 1 : -1));
        const kg = (v: number) => Math.round(v * 10) / 10;
        const value: CharcoalSummary = {
          todayKg: kg(byDay.get(today) ?? 0),
          monthKg: kg(sumKg(byDay, monthStart, today)),
          last: days[0] ? { date: days[0][0], kg: kg(days[0][1]) } : null,
        };
        cached = { at: Date.now(), key: today, value };
        return value;
      })
      .catch((error) => {
        if (cached && cached.key === today) return cached.value;
        throw error;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}
