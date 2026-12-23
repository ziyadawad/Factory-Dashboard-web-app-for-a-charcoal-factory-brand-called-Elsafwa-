// 📅 فحص سريع لفلاتر الأيام (lib/cairo-day): npm run check:days
// 1) من غير سيرفر: كل يوم = [00:00 القاهرة، 00:00 اليوم اللي بعده) (شتوي +2 / صيفي +3 وأيام تغيير الساعة)، والأيام لازقة في
//    بعض من غير فراغ ولا تداخل، و7 أيام = الأسبوع بالظبط، وامبارح = يوم امبارح
// 2) مع سيرفر شغال (BASE=http://localhost:3000، و COOKIE لو محتاج دخول): لكل مندوب، مجموع فلتر "يوم" لكل يوم في الأسبوع ==
//    إجمالي "الأسبوع" (العدد والمبلغ)، و"امبارح" == يوم امبارح، و"النهارده" == يوم النهارده. قراية بس
// A quick check of the day filters: 1) offline: every day is [Cairo 00:00, next Cairo 00:00) (winter / summer / DST days),
// days tile with no gap or overlap, 7 days = the week, yesterday = yesterday's day. 2) against a running server: per rep,
// the sum of the "day" filter over the week's days == the "week" total (count and amount), yesterday == its day, today ==
// its day. Read only
import { addDays, cairoBounds, cairoDateOf, cairoMidnightUtc, cairoToday, dayRange } from "../lib/cairo-day.ts";

let bad = 0;
const check = (label: string, ok: boolean, info = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${info ? ` — ${info}` : ""}`);
};

// ===== 1) الـ helper - the helper =====
check("winter day starts 22:00 UTC the day before", cairoMidnightUtc("2026-12-22") === "2026-12-21T22:00:00.000Z", cairoMidnightUtc("2026-12-22"));
check("summer day starts 21:00 UTC the day before", cairoMidnightUtc("2026-07-15") === "2026-07-14T21:00:00.000Z", cairoMidnightUtc("2026-07-15"));
check("19:37 Cairo on 22/12 is 22/12", cairoDateOf("2026-12-22T17:37:15Z") === "2026-12-22");
check("23:59 Cairo on 22/12 is 22/12", cairoDateOf("2026-12-22T21:59:59Z") === "2026-12-22");
check("00:00 Cairo on 23/12 is 23/12", cairoDateOf("2026-12-22T22:00:00Z") === "2026-12-23");
// كل أيام سنة: كل يوم بيبدأ بالظبط مكان ما اللي قبله خلص، وطوله 23 / 24 / 25 ساعة بس - every day of a year tiles, 23/24/25 h long
let tiled = true;
let odd: string[] = [];
for (let d = "2026-01-01"; d <= "2026-12-31"; d = addDays(d, 1)) {
  const { start, end } = cairoBounds(d, d);
  const hours = (Date.parse(end) - Date.parse(start)) / 3_600_000;
  if (cairoBounds(addDays(d, 1), addDays(d, 1)).start !== end) tiled = false;
  if (hours !== 24) odd.push(`${d}=${hours}h`);
  if (![23, 24, 25].includes(hours) || cairoDateOf(start) !== d || cairoDateOf(Date.parse(end) - 1) !== d) tiled = false;
}
check("2026: days tile with no gap / overlap, each [00:00, next 00:00)", tiled);
// مصر 2026: الصيفي من أول الجمعة 24/4 (يوم 23 ساعة)، والشتوي من أول الجمعة 30/10 (الخميس 29 = 25 ساعة)
// Egypt 2026: summer from Friday 24/4 (a 23 h day), winter from Friday 30/10 (Thursday 29 = 25 h)
check("only the two DST days are not 24 h", odd.join(",") === "2026-04-24=23h,2026-10-29=25h", odd.join(", "));
const today = "2026-12-23";
const week = dayRange("week", { today });
check("week = 7 full days ending today", week.from === "2026-12-17" && week.to === today);
check("week bounds = union of its 7 days", cairoBounds(week.from, week.to).start === cairoBounds(week.from, week.from).start && cairoBounds(week.from, week.to).end === cairoBounds(week.to, week.to).end);
const y = dayRange("yesterday", { today });
check("yesterday = day picker of yesterday", y.from === "2026-12-22" && y.to === "2026-12-22" && JSON.stringify(cairoBounds(y.from, y.to)) === JSON.stringify(cairoBounds("2026-12-22", "2026-12-22")));
check("month = 1st .. today", JSON.stringify(dayRange("month", { today })) === JSON.stringify({ range: "month", from: "2026-12-01", to: today, month: "2026-12" }));
check("past month = 1st .. last day", dayRange("month", { today, month: "2026-11" }).to === "2026-11-30" && dayRange("month", { today, month: "2026-02" }).to === "2026-02-28");
check("future day / month refused", dayRange("day", { today, day: "2026-12-24" }).range === "today" && dayRange("month", { today, month: "2027-01" }).month === "2026-12");

// ===== 2) السيرفر (اختياري) - the server (optional) =====
async function live(BASE: string) {
  const headers: Record<string, string> = process.env.COOKIE ? { cookie: process.env.COOKIE } : {};
  const get = async (q: string) => {
    const res = await fetch(`${BASE}/api/sales/collections?${q}`, { headers });
    if (!res.ok) throw new Error(`${q}: HTTP ${res.status}`);
    return (await res.json()) as { totals: { count: number; amount: number }; collections: { receiptNo: string; date: string }[] };
  };
  const now = cairoToday();
  const days = Array.from({ length: 7 }, (_, i) => addDays(now, -i));
  const reps = (process.env.REPS ?? "islam,karim,mostafa,ibrahim").split(",");
  for (const rep of reps) {
    const w = await get(`rep=${rep}&range=week`);
    let count = 0;
    let amount = 0;
    const perDay: string[] = [];
    for (const d of days) {
      const one = await get(`rep=${rep}&range=day&day=${d}`);
      count += one.totals.count;
      amount = Math.round((amount + one.totals.amount) * 100) / 100;
      if (one.collections.some((c) => c.date !== d)) check(`${rep} ${d}: every row is on its day`, false);
      if (one.totals.count) perDay.push(`${d.slice(5)}:${one.totals.count}/${one.totals.amount}`);
    }
    check(`${rep}: sum of 7 days == week (${count} / ${amount})`, count === w.totals.count && amount === Math.round(w.totals.amount * 100) / 100, `week ${w.totals.count} / ${w.totals.amount} · ${perDay.join(" ") || "no collections"}`);
    const [yy, yd, tt, td] = await Promise.all([get(`rep=${rep}&range=yesterday`), get(`rep=${rep}&range=day&day=${days[1]}`), get(`rep=${rep}&range=today`), get(`rep=${rep}&range=day&day=${now}`)]);
    check(`${rep}: yesterday == day ${days[1]}`, JSON.stringify(yy.collections.map((c) => c.receiptNo)) === JSON.stringify(yd.collections.map((c) => c.receiptNo)));
    check(`${rep}: today == day ${now}`, JSON.stringify(tt.collections.map((c) => c.receiptNo)) === JSON.stringify(td.collections.map((c) => c.receiptNo)));
  }
}

(async () => {
  if (process.env.BASE) await live(process.env.BASE);
  else console.log("(set BASE=http://localhost:3000 to also check a running server)");
  console.log(bad ? `${bad} FAILED` : "ALL OK");
  process.exit(bad ? 1 : 0);
})();
