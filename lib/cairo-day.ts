// 📅 الأيام بتوقيت القاهرة — المصدر الوحيد لكل فلاتر الأيام (النهارده / امبارح / الأسبوع / الشهر / شهر معين / يوم معين).
// اليوم = [00:00 القاهرة، 00:00 اليوم اللي بعده) بالظبط، مش UTC ومش "آخر 24 ساعة" (والتوقيت الصيفي محسوب). شغال على السيرفر
// والمتصفح. الأسبوع = آخر 7 أيام كاملة (النهارده + 6 قبله)، الشهر = من أوله لحد النهارده (أو آخره لو شهر فات)
// Cairo calendar days — the single source for every day filter (today / yesterday / week / month / a month / a day). A day =
// exactly [Cairo 00:00, next day's Cairo 00:00), not UTC and not "the last 24 hours" (DST included). Works on the server and
// in the browser. Week = the last 7 full days (today + 6 before), month = its 1st up to today (or its last day if past)
export const CAIRO = "Africa/Cairo";
const DAY_MS = 86_400_000;

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: CAIRO });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: CAIRO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// تاريخ القاهرة (YYYY-MM-DD) للحظة دي - the Cairo date of a moment
export const cairoDateOf = (at: Date | string | number = new Date()) => dateFmt.format(new Date(at));
// الساعة بالقاهرة (HH:mm) - the Cairo time of a moment
export const cairoTimeOf = (at: Date | string | number) => timeFmt.format(new Date(at));
export const cairoToday = () => cairoDateOf(new Date());

// إضافة أيام على تاريخ (من غير ساعات خالص) - add days to a calendar date (no clock involved)
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};
export const prevMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
};
export const monthLastDay = (m: string) => addDays(`${nextMonth(m)}-01`, -1);
// آخر n شهور (الحالي الأول) - the last n months (current first)
export function lastMonths(n: number, today = cairoToday()): string[] {
  const out = [today.slice(0, 7)];
  while (out.length < n) out.push(prevMonth(out[out.length - 1]));
  return out;
}

// 00:00 القاهرة لليوم ده كلحظة UTC (ISO): أول لحظة (بالساعة الكاملة) تاريخها بالقاهرة = اليوم ده. بيمشي مع الشتوي +2 والصيفي +3
// وأيام تغيير الساعة (مصر بتغيّر عند نص الليل: يوم الربيع بيبدأ 01:00، ويوم الخريف 25 ساعة)
// Cairo 00:00 of this day as a UTC moment (ISO): the first whole-hour moment whose Cairo date is this day. Right for winter
// +2, summer +3 and the switch days (Egypt switches at midnight: the spring day starts at 01:00, the autumn day is 25 h)
export function cairoMidnightUtc(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d);
  for (let off = 4; off >= -1; off--) {
    const t = wall - off * 3_600_000;
    if (cairoDateOf(t) === day) return new Date(t).toISOString();
  }
  return new Date(wall - 2 * 3_600_000).toISOString();
}
// [from 00:00، to+1 00:00) بالقاهرة كلحظات UTC - [from 00:00, to+1 00:00) in Cairo as UTC moments
export const cairoBounds = (from: string, to: string) => ({ start: cairoMidnightUtc(from), end: cairoMidnightUtc(addDays(to, 1)) });
// اللحظة دي جوه الأيام دي؟ - is this moment inside these days?
export const inCairoDays = (at: Date | string | number, from: string, to: string) => {
  const d = cairoDateOf(at);
  return d >= from && d <= to;
};

// ===== الفلتر - the filter =====
export type DayRangeId = "today" | "yesterday" | "week" | "month" | "day";
export interface DayRange {
  range: DayRangeId;
  from: string; // YYYY-MM-DD (القاهرة، شامل - Cairo, inclusive)
  to: string; // YYYY-MM-DD (شامل - inclusive)
  month: string; // YYYY-MM
}
// month = شهر معين (YYYY-MM، مش بعد الحالي)، day = يوم معين (مش بعد النهارده) - a given month / day (never in the future)
export function dayRange(raw: unknown, opts: { month?: unknown; day?: unknown; today?: string } = {}): DayRange {
  const today = opts.today ?? cairoToday();
  const thisMonth = today.slice(0, 7);
  if (raw === "day" && isDay(opts.day) && opts.day <= today) return { range: "day", from: opts.day, to: opts.day, month: opts.day.slice(0, 7) };
  if (raw === "yesterday") {
    const y = addDays(today, -1);
    return { range: "yesterday", from: y, to: y, month: y.slice(0, 7) };
  }
  if (raw === "week") return { range: "week", from: addDays(today, -6), to: today, month: thisMonth };
  if (raw === "month") {
    const month = isMonth(opts.month) && opts.month <= thisMonth ? opts.month : thisMonth;
    return { range: "month", from: `${month}-01`, to: month === thisMonth ? today : monthLastDay(month), month };
  }
  return { range: "today", from: today, to: today, month: thisMonth };
}

// "2026-11-07 14:45:24" بتوقيت مصر ← epoch ms - Cairo local time -> epoch ms (offset from Intl, Egypt has DST)
const cairoParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Cairo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
export function cairoEpoch(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) return Date.parse(text) || 0;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const p = Object.fromEntries(cairoParts.formatToParts(new Date(asUtc)).map((x) => [x.type, x.value]));
  return asUtc - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - asUtc);
}
