"use client";

// 📅 أزرار الفترة المشتركة (كشف خزنة المندوب، المعاملات النقدية، تقرير اليوم): النهارده · امبارح · أول امبارح (كل واحد
// بتاريخه الحقيقي، مثلًا "أول امبارح · الثلاثاء 22/12") · الأسبوع · الشهر · من آخر توريد · يوم تاني (التقويم).
// كل شاشة بتختار الأزرار اللي تنفع لها (تقرير اليوم = أيام بس)
// The shared period chips (rep treasury statement, cash transactions, the daily report): today · yesterday · the day
// before (each with its real date, e.g. "أول امبارح · الثلاثاء 22/12") · week · month · since the last توريد · another
// day (the calendar). Each screen picks the chips that fit it (the daily report = days only)
import { useState } from "react";
import { CalendarPopup, cairoToday, shiftDay, shortDate } from "./DatePick";

export type PeriodId = "today" | "yesterday" | "before" | "week" | "month" | "settle" | "day";
export type Period = { id: PeriodId; day?: string };

// اليوم اللي الزرار بيمثله (للأيام بس) - the day a chip stands for (days only)
export function dayOfPeriod(p: Period, today = cairoToday()): string | null {
  if (p.id === "today") return today;
  if (p.id === "yesterday") return shiftDay(today, -1);
  if (p.id === "before") return shiftDay(today, -2);
  if (p.id === "day") return p.day ?? null;
  return null;
}
// يوم معين ← الزرار بتاعه (النهارده / امبارح / أول امبارح / يوم تاني) - a given day → its chip
export function periodOfDay(day: string, today = cairoToday()): Period {
  if (day === today) return { id: "today" };
  if (day === shiftDay(today, -1)) return { id: "yesterday" };
  if (day === shiftDay(today, -2)) return { id: "before" };
  return { id: "day", day };
}

const LABELS: Record<Exclude<PeriodId, "day">, string> = { today: "النهارده", yesterday: "امبارح", before: "أول امبارح", week: "الأسبوع", month: "الشهر", settle: "من آخر توريد" };

export default function PeriodChips({
  value,
  onChange,
  ids = ["today", "yesterday", "before", "week", "month", "settle", "day"],
  min,
  size = "md",
}: {
  value: Period | null;
  onChange: (p: Period) => void;
  ids?: PeriodId[];
  min?: string;
  size?: "md" | "lg";
}) {
  const [calendar, setCalendar] = useState(false);
  const today = cairoToday();
  const chip = (on: boolean) =>
    `rounded-xl border font-bold whitespace-nowrap transition-colors ${size === "lg" ? "px-3 py-1.5 text-[15px]" : "px-2.5 py-1 text-[14px]"} ${
      on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-300 hover:text-white"
    }`;
  return (
    <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {ids.map((id) => {
        if (id === "day") {
          const on = value?.id === "day";
          return (
            <span key={id} className="inline-flex">
              <button type="button" aria-pressed={on} onClick={() => setCalendar(true)} className={chip(on)} title="اختار أي يوم من التقويم">
                📅 {on && value?.day ? `يوم تاني · ${shortDate(value.day)}` : "يوم تاني"}
              </button>
              {calendar && (
                <CalendarPopup
                  value={value ? dayOfPeriod(value, today) : today}
                  min={min}
                  max={today}
                  title="يوم تاني"
                  onPick={(d) => {
                    onChange(periodOfDay(d, today));
                    setCalendar(false);
                  }}
                  onClose={() => setCalendar(false)}
                />
              )}
            </span>
          );
        }
        const on = value?.id === id;
        const day = dayOfPeriod({ id }, today);
        return (
          <button key={id} type="button" aria-pressed={on} onClick={() => onChange({ id })} className={chip(on)}>
            {LABELS[id]}
            {day && <span className={`font-numbers ${on ? "text-gray-200" : "text-gray-500"}`}> · {shortDate(day)}</span>}
          </button>
        );
      })}
    </div>
  );
}
