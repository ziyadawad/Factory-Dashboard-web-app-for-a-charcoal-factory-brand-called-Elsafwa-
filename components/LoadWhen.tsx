"use client";

// 📅🕐 تاريخ ووقت تسجيل التحميل (الأدمن بيعدّلهم وقت الموافقة). مفيش مستقبل، والسيرفر بيفحص تاني
// The load's posting date and time (the admin edits them when approving). Never the future; the server checks again
import { cairoDateOf, cairoTimeOf } from "@/lib/cairo-day";

export type When = { date: string; time: string };
export const whenFrom = (at: string | number | Date): When => ({ date: cairoDateOf(at), time: cairoTimeOf(at).slice(0, 5) });
export const isFuture = (w: When) => {
  const now = whenFrom(Date.now());
  return w.date > now.date || (w.date === now.date && w.time > now.time);
};

export default function LoadWhen({ value, onChange, asked }: { value: When; onChange: (w: When) => void; asked?: string }) {
  const field = "min-h-[44px] min-w-0 flex-1 rounded-xl border border-cardBorder bg-background px-3 text-center font-numbers text-[16px] font-bold text-white outline-none focus:border-brandOrange [color-scheme:dark]";
  const chip = "min-h-[36px] rounded-lg border border-cardBorder px-3 text-[14px] font-bold text-gray-200 hover:bg-white/5";
  return (
    <div data-load-when className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap gap-2">
        <label className="flex min-w-[230px] flex-1 items-center gap-2 text-[15px] font-bold text-gray-300">
          📅
          <input type="date" aria-label="تاريخ التحميل" value={value.date} max={cairoDateOf()} onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value })} className={field} />
        </label>
        <label className="flex min-w-[230px] flex-1 items-center gap-2 text-[15px] font-bold text-gray-300">
          🕐
          <input type="time" aria-label="وقت التحميل" value={value.time} onChange={(e) => e.target.value && onChange({ ...value, time: e.target.value.slice(0, 5) })} className={field} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {asked && (
          <button type="button" onClick={() => onChange(whenFrom(asked))} className={chip}>
            وقت الطلب
          </button>
        )}
        <button type="button" onClick={() => onChange(whenFrom(Date.now()))} className={chip}>
          دلوقتي
        </button>
        {isFuture(value) && <span className="text-[14px] font-bold text-statusRed">مينفعش وقت لسه مجاش</span>}
      </div>
    </div>
  );
}
