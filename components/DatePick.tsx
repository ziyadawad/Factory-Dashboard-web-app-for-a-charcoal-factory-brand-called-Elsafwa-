"use client";

// 📅 منتقي التاريخ الموحّد (من غير كتابة): شيبس النهارده / امبارح / أول امبارح بالتاريخ الحقيقي، أسهم اليوم اللي قبل / بعد
// (في الداشبورد)، و"📅 يوم تاني" بيفتح تقويم عربي كبير (من اليمين، الأسبوع بيبدأ السبت، النهارده متعلّم، المستقبل واللي برّه
// المسموح مقفول). التاريخ المختار دايما بالعربي "الثلاثاء 22 ديسمبر 2026". التقويم بيتفتح في portal على الـ body عشان
// يطلع كبير وفوق أي لوحة (حتى لو الصفحة متصغرة على الموبايل)
// The shared date picker (no typing): today / yesterday / the day before chips with the real date, previous / next day
// arrows (on the dashboard), and "📅 يوم تاني" opening a big Arabic calendar (RTL, week starts Saturday, today marked,
// future and out-of-range days disabled). The chosen date is always shown in Arabic. The calendar opens in a portal on
// the body so it is big and above any panel (even when the page is scaled down on phones)
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

const DAYS = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];
const MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
// أعمدة التقويم من اليمين: السبت ← الجمعة - the calendar columns from the right: Saturday → Friday
const WEEK = [6, 0, 1, 2, 3, 4, 5];

export const cairoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(
    new Date(),
  );
const parts = (d: string) =>
  [
    Number(d.slice(0, 4)),
    Number(d.slice(5, 7)),
    Number(d.slice(8, 10)),
  ] as const;
const weekday = (d: string) => {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
};
const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
};
export const shiftDay = (d: string, n: number) => {
  const [y, m, day] = parts(d);
  return iso(y, m, day + n);
};
// "الثلاثاء 22 ديسمبر 2026"
export const arabicDate = (d: string) => {
  const [y, m, day] = parts(d);
  return `${DAYS[weekday(d)]} ${day} ${MONTHS[m - 1]} ${y}`;
};
// "الثلاثاء 22/12"
export const shortDate = (d: string) =>
  `${DAYS[weekday(d)]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const inRange = (d: string, min?: string, max?: string) =>
  (!min || d >= min) && (!max || d <= max);

type Size = "md" | "lg";
const QUICK: [number, string][] = [
  [0, "النهارده"],
  [-1, "امبارح"],
  [-2, "أول امبارح"],
];

// الشيبس السريعة (بتظهر بس لو اليوم مسموح) - the quick chips (only allowed days)
function QuickChips({
  value,
  onPick,
  min,
  max,
  size,
}: {
  value: string;
  onPick: (d: string) => void;
  min?: string;
  max?: string;
  size: Size;
}) {
  const today = cairoToday();
  const big = size === "lg";
  return (
    <>
      {QUICK.map(([n, label]) => {
        const d = shiftDay(today, n);
        if (!inRange(d, min, max)) return null;
        const on = d === value;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(d)}
            className={`shrink-0 rounded-xl border font-bold whitespace-nowrap transition-colors ${big ? "min-h-[48px] px-3 text-[16px]" : "h-9 px-2.5 text-[14px]"} ${
              on
                ? "border-brandOrange bg-brandOrange/20 text-white"
                : "border-cardBorder bg-background/60 text-gray-300 hover:text-white hover:border-brandOrange/60"
            }`}
          >
            {label} <span className="text-gray-400">·</span>{" "}
            <span className="font-numbers">{shortDate(d)}</span>
          </button>
        );
      })}
    </>
  );
}

// ===== التقويم (popup) - the calendar (popup) =====
export function CalendarPopup({
  value,
  min,
  max,
  title,
  onPick,
  onClose,
  quick = true,
  range,
}: {
  value: string | null;
  min?: string;
  max?: string;
  title?: string;
  onPick: (d: string) => void;
  onClose: () => void;
  quick?: boolean;
  range?: { from: string; to: string; onRange: (from: string, to: string) => void }; // ↔️ ممكن كذا يوم - several days allowed
}) {
  const today = cairoToday();
  const start = value ?? (max && max < today ? max : today);
  const [ym, setYm] = useState<[number, number]>([
    parts(start)[0],
    parts(start)[1],
  ]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && (e.stopPropagation(), onClose());
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const [y, m] = ym;
  const first = iso(y, m, 1);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = WEEK.indexOf(weekday(first)); // خانات فاضية قبل أول يوم - blanks before the 1st
  const cells: (string | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length: daysIn }, (_, i) => iso(y, m, i + 1)),
  ];
  while (cells.length % 7) cells.push(null);
  const prevMonth = iso(y, m, 0); // آخر يوم في الشهر اللي قبل - the previous month's last day
  const nextMonth = iso(y, m + 1, 1);
  const canPrev = !min || prevMonth >= min;
  const canNext = !max || nextMonth <= max;
  const move = (n: number) =>
    setYm(([yy, mm]) =>
      mm + n < 1 ? [yy - 1, 12] : mm + n > 12 ? [yy + 1, 1] : [yy, mm + n],
    );
  // ↔️ من يوم لـ يوم: ضغطة للأول وضغطة للآخر (بأي ترتيب) - from / to: one tap for each end, in any order
  const [several, setSeveral] = useState(!!range && range.from !== range.to);
  const [firstDay, setFirstDay] = useState<string | null>(null);
  const setRange = (a: string, b: string) => {
    range!.onRange(a < b ? a : b, a < b ? b : a);
    onClose();
  };
  const inside = (d: string) => several && !!range && (firstDay ? d === firstDay : d >= range.from && d <= range.to);
  const pick = (d: string) => {
    if (several && range) return firstDay ? setRange(firstDay, d) : setFirstDay(d);
    onPick(d);
    onClose();
  };
  if (!mounted) return null;
  return createPortal(
    <div
      className="m-keep fixed inset-0 z-[300] flex overflow-y-auto bg-black/70 p-3"
      dir="rtl"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "اختار اليوم"}
    >
      {/* شاشة قصيرة (موبايل بالعرض): الشيبس جنب التقويم - a short screen (landscape phone): the chips beside the calendar */}
      <div
        className="m-auto w-full max-w-[440px] rounded-2xl border border-cardBorder bg-card p-4 shadow-2xl flex flex-col gap-3 [@media(max-height:560px)]:grid [@media(max-height:560px)]:max-w-[800px] [@media(max-height:560px)]:grid-cols-[1fr_1.15fr] [@media(max-height:560px)]:items-start [@media(max-height:560px)]:gap-x-4 [@media(max-height:560px)]:p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[19px] font-extrabold text-white">
              📅 {title ?? "اختار اليوم"}
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"
            >
              <X size={22} />
            </button>
          </div>
          {range && (
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={several} onClick={() => (setSeveral((x) => !x), setFirstDay(null))} className={`min-h-[44px] rounded-xl border px-3 text-[15px] font-bold ${several ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/60 text-gray-300"}`}>↔️ من يوم لـ يوم</button>
              {several && ([["آخر 7 أيام", shiftDay(today, -6)], ["الشهر ده", `${today.slice(0, 8)}01`]] as const).map(([label, from]) => (
                <button key={label} type="button" onClick={() => setRange(from, today)} className="min-h-[44px] rounded-xl border border-cardBorder bg-background/60 px-3 text-[15px] font-bold text-gray-300">{label}</button>
              ))}
            </div>
          )}
          {quick && !several && (
            <div className="flex flex-wrap gap-2">
              <QuickChips
                value={value ?? ""}
                onPick={pick}
                min={min}
                max={max}
                size="lg"
              />
            </div>
          )}
          <p className="text-center text-[15px] font-bold text-gray-300">
            {several ? (firstDay ? `من ${arabicDate(firstDay)} — اختار آخر يوم` : "اختار أول يوم") : value ? arabicDate(value) : "ما اخترتش يوم"}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canPrev}
              onClick={() => move(-1)}
              aria-label="الشهر اللي قبل"
              className="flex h-12 w-12 [@media(max-height:560px)]:h-10 items-center justify-center rounded-xl border border-cardBorder text-gray-200 hover:text-white disabled:opacity-30"
            >
              <ChevronRight size={26} />
            </button>
            <p className="flex-1 text-center text-[20px] font-extrabold text-white">
              {MONTHS[m - 1]} <span className="font-numbers">{y}</span>
            </p>
            <button
              type="button"
              disabled={!canNext}
              onClick={() => move(1)}
              aria-label="الشهر اللي بعد"
              className="flex h-12 w-12 [@media(max-height:560px)]:h-10 items-center justify-center rounded-xl border border-cardBorder text-gray-200 hover:text-white disabled:opacity-30"
            >
              <ChevronLeft size={26} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEK.map((w) => (
              <span
                key={w}
                className="py-1 text-[13px] font-bold text-gray-400"
              >
                {DAYS[w].replace(/^ال/, "")}
              </span>
            ))}
            {cells.map((d, i) => {
              if (!d) return <span key={`e${i}`} />;
              const ok = inRange(d, min, max);
              const on = several ? inside(d) : d === value;
              const isToday = d === today;
              return (
                <button
                  key={d}
                  type="button"
                  disabled={!ok}
                  onClick={() => pick(d)}
                  aria-pressed={on}
                  aria-label={arabicDate(d)}
                  className={`h-12 [@media(max-height:560px)]:h-[38px] rounded-xl font-numbers text-[18px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-25 ${
                    on
                      ? "bg-brandOrange text-white"
                      : isToday
                        ? "border-2 border-brandOrange text-white hover:bg-brandOrange/20"
                        : "text-gray-100 hover:bg-white/10"
                  }`}
                >
                  {Number(d.slice(8, 10))}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ===== منتقي يوم كامل: شيبس + أسهم + 📅 يوم تاني + التاريخ بالعربي - a full day picker =====
export function DayPick({
  value,
  onChange,
  min,
  max = cairoToday(),
  arrows = false,
  size = "md",
  title,
  showDate = true,
}: {
  value: string;
  onChange: (d: string) => void;
  min?: string;
  max?: string;
  arrows?: boolean; // الداشبورد: ‹ اليوم اللي قبل / اليوم اللي بعد › - the dashboard's previous / next arrows
  size?: Size;
  title?: string;
  showDate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const big = size === "lg";
  const today = cairoToday();
  const quick = QUICK.some(([n]) => shiftDay(today, n) === value);
  const prev = shiftDay(value, -1);
  const next = shiftDay(value, 1);
  const arrow = `shrink-0 flex items-center gap-1 rounded-xl border border-cardBorder bg-background/60 font-bold text-gray-300 hover:text-white disabled:opacity-30 ${big ? "min-h-[48px] px-3 text-[15px]" : "h-9 px-2 text-[13px]"}`;
  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {arrows && (
        <button
          type="button"
          disabled={!inRange(prev, min, max)}
          onClick={() => onChange(prev)}
          className={arrow}
          aria-label="اليوم اللي قبل"
          title="اليوم اللي قبل"
        >
          <ChevronRight size={big ? 22 : 17} />
          <span className="max-[1599px]:sr-only">اليوم اللي قبل</span>
        </button>
      )}
      <QuickChips
        value={value}
        onPick={onChange}
        min={min}
        max={max}
        size={size}
      />
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-pressed={!quick}
        className={`shrink-0 rounded-xl border font-bold whitespace-nowrap transition-colors ${big ? "min-h-[48px] px-3 text-[16px]" : "h-9 px-2.5 text-[14px]"} ${
          !quick
            ? "border-brandOrange bg-brandOrange/20 text-white"
            : "border-cardBorder bg-background/60 text-gray-300 hover:text-white hover:border-brandOrange/60"
        }`}
      >
        📅 يوم تاني
      </button>
      {arrows && (
        <button
          type="button"
          disabled={!inRange(next, min, max)}
          onClick={() => onChange(next)}
          className={arrow}
          aria-label="اليوم اللي بعد"
          title="اليوم اللي بعد"
        >
          <span className="max-[1599px]:sr-only">اليوم اللي بعد</span>
          <ChevronLeft size={big ? 22 : 17} />
        </button>
      )}
      {showDate && (
        <span
          className={`whitespace-nowrap font-extrabold text-white ${big ? "basis-full text-[17px]" : "text-[15px]"}`}
        >
          {arabicDate(value)}
        </span>
      )}
      {open && (
        <CalendarPopup
          value={value}
          min={min}
          max={max}
          title={title}
          onPick={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

// ===== زرار واحد بالتاريخ بالعربي بيفتح التقويم (للأماكن الضيقة ومن / لحد) - one button with the Arabic date (tight spots, from / to) =====
export function DateButton({
  value,
  onChange,
  min,
  max = cairoToday(),
  size = "md",
  title,
  placeholder = "📅 اختار يوم",
  clearable = false,
  className = "",
  active = true,
}: {
  value: string | null;
  onChange: (d: string) => void;
  min?: string;
  max?: string;
  size?: Size;
  title?: string;
  placeholder?: string;
  clearable?: boolean; // ✕ يمسح الاختيار (onChange("")) - ✕ clears it
  className?: string;
  active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const big = size === "lg";
  return (
    <span
      className="inline-flex items-center gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={title}
        className={`whitespace-nowrap rounded-xl border font-bold transition-colors hover:border-brandOrange/70 ${big ? "min-h-[52px] px-3 text-[17px]" : "h-9 px-2.5 text-[14px]"} ${
          value && active
            ? "border-brandOrange/70 bg-brandOrange/10 text-white"
            : "border-cardBorder bg-background/60 text-gray-300"
        } ${className}`}
      >
        📅 {value ? arabicDate(value) : placeholder.replace(/^📅\s*/, "")}
      </button>
      {clearable && value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="امسح التاريخ"
          className="rounded-lg px-1.5 text-gray-400 hover:text-white"
        >
          ✕
        </button>
      )}
      {open && (
        <CalendarPopup
          value={value}
          min={min}
          max={max}
          title={title}
          onPick={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}

// ===== زرار واحد: يوم (أو كذا يوم) من نفس التقويم - one button: a day (or several) from the same calendar =====
export function DaysButton({ from, to, onChange, className = "" }: { from: string; to: string; onChange: (from: string, to: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const today = cairoToday();
  const name = from === today ? "النهارده · " : from === shiftDay(today, -1) ? "امبارح · " : "";
  return (
    <>
      <button type="button" data-days onClick={() => setOpen(true)} className={`whitespace-nowrap rounded-xl border border-brandOrange/70 bg-brandOrange/10 font-bold text-white hover:border-brandOrange ${className}`}>
        📅 {from === to ? `${name}${shortDate(from)}` : `من ${shortDate(from)} لـ ${shortDate(to)}`}
      </button>
      {open && <CalendarPopup value={from === to ? from : null} max={today} title="اختار اليوم" onPick={(d) => onChange(d, d)} onClose={() => setOpen(false)} range={{ from, to, onRange: onChange }} />}
    </>
  );
}
