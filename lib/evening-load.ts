// 📋 حساب التقرير اليومي (من غير أي سطر على الشاشة): تحميل من nextDayFromHour لحد 12 بالليل في حمولة اليوم اللي بعده
// (لو مفيش بيع بعده)
// The daily report's maths (nothing shown on screen): a load from nextDayFromHour until midnight is in the next day's load
import { dashboardConfig } from "@/config/dashboard.config";

const cfg = dashboardConfig.sales.vanLoading;
const hourOf = (time: string) => parseInt(time, 10) || 0; // ERPNext: "9:05:03.12"
const secondsOf = (time: string) => time.split(":").reduce((s, x) => s * 60 + (parseFloat(x) || 0), 0);

export type EveningRow = { item_code: string; voucher_type: string; posting_date: string; posting_time: string; actual_qty: number };
// صافي تحميل الليل لكل صنف في اليوم ده (التحميل − التفريغ بعد نفس الساعة، عشان "فرّغ وحمّل من الأول" متتحسبش كلها تحميل)
// The day's net evening load per item (loads − unloads after that hour, so "unload all then load again" isn't all counted as new)
export function eveningNet(rows: EveningRow[], day: string): Map<string, number> {
  const out = new Map<string, number>();
  if (day < cfg.nextDayFrom) return out;
  // باع بعد التحميل = التحميل ده لشغل النهارده (29/12: حمّل 7 و9 و11 بالليل وباع لحد 12)، فاللي فضل منه جرد النهارده. اللي اتحمّل بعد
  // آخر بيعة بس هو اللي لبكرة
  // Sold after the load = it was for today's work, so what is left of it is today's count. Only what was loaded after the last sale is tomorrow's
  const lastSale = Math.max(-1, ...rows.filter((r) => r.voucher_type !== "Stock Entry" && String(r.posting_date).slice(0, 10) === day && Number(r.actual_qty) < 0).map((r) => secondsOf(String(r.posting_time))));
  for (const r of rows) {
    if (r.voucher_type !== "Stock Entry" || String(r.posting_date).slice(0, 10) !== day || hourOf(String(r.posting_time)) < cfg.nextDayFromHour || secondsOf(String(r.posting_time)) <= lastSale) continue;
    out.set(r.item_code, (out.get(r.item_code) ?? 0) + (Number(r.actual_qty) || 0));
  }
  return new Map(Array.from(out).filter(([, q]) => q > 1e-9));
}
// اللي بيروح لبكرة = تحميل الليل، ومش أكتر من اللي لسه في العربية (لو باع منه بالليل يبقى من بيع النهارده)
// What moves to the next day = the evening load, never more than what is still in the van (sold tonight = today's sale)
export const carriedOf = (net: number, end: number) => Math.min(net, Math.max(0, end));
