"use client";

// 👤 بروفايلي: صفحة المندوب لنفسه (قراية بس، من غير مرتبات): مبيعات الشهر والتارجت، عملاء الخط والمديونية، الحضور بالبصمة،
// والتحصيل. طلب واحد /api/rep/profile?month= (كاش 60 ثانية على السيرفر)
// My profile: the rep's own page (read-only, no salary): the month's sales and target, route customers and debt,
// biometric attendance and collections. One request /api/rep/profile?month= (60 s server cache)
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { RepProfile, RepProfileCalendarDay } from "@/lib/rep-types";
import RepAvatar from "../RepAvatar";
import { cachedProfile, fetchProfile, money } from "./api";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const dayName = (d: string) => DAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const num = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";

function Stat({ label, value, tone = "text-white", sub }: { label: string; value: string; tone?: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-background/60 px-3 py-2">
      <p className="text-[13px] font-bold text-gray-400">{label}</p>
      <p className={`font-numbers text-[22px] font-extrabold leading-tight ${tone}`}>{value}</p>
      {sub && <p className="text-[12px] text-gray-500">{sub}</p>}
    </div>
  );
}

// حلقة التارجت - the target ring
function Ring({ percent, color }: { percent: number; color: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, percent / 100));
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0 -rotate-90" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#1F2937" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} />
    </svg>
  );
}

// 🏆 مركزه بين المناديب (الأول ذهبي بتاج، التاني فضي، التالت برونزي) - his place among the reps (gold + crown, silver, bronze)
const ORDINALS = ["الأول", "التاني", "التالت", "الرابع"];
const RANK_TONE: Record<number, { color: string; glow?: string }> = {
  1: { color: "#FACC15", glow: "drop-shadow(0 0 6px rgba(250,204,21,0.55))" },
  2: { color: "#CBD5E1" },
  3: { color: "#D08B4E" },
};
function RankBadge({ rank }: { rank: number }) {
  const tone = RANK_TONE[rank] ?? { color: "#E5E7EB" };
  const text = ORDINALS[rank - 1] ?? `المركز ${rank}`;
  return (
    // عرض ثابت 48 (ولازق شوية في الأرقام) عشان رقم 4 خانات يفضل داخل على 360؛ أصغر من 340 بيستخبى ومبيزقش حاجة
    // A fixed 48 px (pulled 8 px in) so a 4-digit number still fits at 360 wide; under 340 it hides instead of pushing
    <div className="-ms-2 flex w-[48px] shrink-0 flex-col items-center text-center max-[339px]:hidden" style={{ filter: tone.glow }}>
      <span className="text-[22px] leading-none" aria-hidden style={{ visibility: rank === 1 ? "visible" : "hidden" }}>
        👑
      </span>
      <span className={`mt-1 whitespace-nowrap font-black leading-tight ${text.length > 6 ? "text-[15px]" : "text-[20px]"}`} style={{ color: tone.color }}>
        {text}
      </span>
      <span className="text-[11px] text-gray-400">بين المناديب</span>
    </div>
  );
}

const CAL: Record<RepProfileCalendarDay["status"], string> = {
  present: "bg-statusGreen/80 text-black",
  absent: "bg-statusRed/80 text-white",
  off: "bg-gray-600/70 text-gray-200",
  holiday: "bg-gray-600/70 text-gray-200",
  leave: "bg-statusAmber/70 text-black",
  future: "border border-cardBorder text-gray-600",
  none: "bg-background/40 text-gray-600",
};

// customersCount = عدد عملاء القايمة اللي على الموبايل (null = لسه)؛ onOpenCustomers(اسم) = يفتح 👥 عملائي (متدوّر لو فيه اسم)
// customersCount = the phone's customer list size (null = not yet); onOpenCustomers(name) = opens My customers (searched)
export default function MyProfile({ customersCount, onOpenCustomers }: { customersCount: number | null; onOpenCustomers: (name?: string) => void }) {
  const [month, setMonth] = useState<string | null>(null);
  // ⚡ آخر نسخة على الموبايل على طول، والجديدة بتيجي في الخلفية من غير ما الصفحة ترمش
  // The phone's last copy at once; the fresh one comes in the background without the page flickering
  const [data, setData] = useState<RepProfile | null>(() => cachedProfile<RepProfile>(""));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (m: string | null) => {
    const key = m ?? "";
    const saved = cachedProfile<RepProfile>(key);
    if (saved) setData(saved);
    setLoading(true);
    setError(null);
    try {
      setData(await fetchProfile<RepProfile>(key));
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load(month);
  }, [load, month]);

  if (!data) {
    return (
      <div className="py-16 text-center text-gray-500">
        {error ? (
          <>
            <p className="font-bold text-statusRed">{error}</p>
            <button type="button" onClick={() => load(month)} className="mt-3 rounded-xl border border-cardBorder px-4 py-2 text-gray-200">
              جرب تاني
            </button>
          </>
        ) : (
          "جاري التحميل…"
        )}
      </div>
    );
  }

  const { rep, sales, customers, debt, attendance, collections } = data;
  const percent = sales && sales.target > 0 ? Math.round((sales.packets / sales.target) * 100) : 0;
  const maxDay = Math.max(1, ...(sales?.days.map((d) => d.packets) ?? [1]));
  // التقويم بيبدأ يوم السبت - the calendar starts on Saturday
  const lead = attendance?.calendar.length ? (new Date(`${attendance.calendar[0].date}T00:00:00Z`).getUTCDay() + 1) % 7 : 0;

  return (
    <div className="flex flex-col gap-3 pb-6">
      {/* الهيدر - the header */}
      <div className={`${card} flex items-center gap-3`} style={{ borderTopColor: rep.color, borderTopWidth: 3 }}>
        <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={64} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[21px] font-extrabold text-white">{rep.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] text-gray-400">
            {rep.route && (
              <span className="rounded-lg border px-1.5 text-[13px] font-black leading-[22px]" style={{ color: rep.color, borderColor: `${rep.color}AA`, background: `${rep.color}22` }}>
                {rep.route}
              </span>
            )}
            <span>🚚 {rep.van}</span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <select
            value={data.month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="الشهر"
            className="h-10 rounded-xl border border-cardBorder bg-background px-2 text-[14px] font-bold text-white outline-none focus:border-brandOrange"
          >
            {data.months.map((m) => (
              <option key={m} value={m}>
                {monthText(m)}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => load(data.month)} aria-label="تحديث" className="text-gray-400">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>


      {/* 📦 المبيعات - sales */}
      <div className={`${card} flex flex-col gap-3`}>
        <p className="text-[18px] font-extrabold text-white">📦 مبيعات {monthText(data.month)}</p>
        {!sales ? (
          <p className="text-gray-500">مش قادر يجيب المبيعات دلوقتي</p>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <div className="relative">
                <Ring percent={percent} color={percent >= 100 ? "#22C55E" : "#FF7A00"} />
                <span className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className={`font-numbers text-[24px] font-extrabold ${percent >= 100 ? "text-statusGreen" : "text-brandOrange"}`}>{percent}%</span>
                  <span className="text-[11px] text-gray-400">من التارجت</span>
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-numbers text-[44px] font-black leading-none text-white">{num(sales.packets)}</p>
                <p className="text-[14px] text-gray-400">باكت من <span className="font-numbers text-gray-200">{num(sales.target)}</span></p>
                <p className="mt-1 font-numbers text-[18px] font-bold text-gray-200">{money(sales.amount)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></p>
              </div>
              {data.rank && <RankBadge rank={data.rank.rank} />}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="فاضل" value={num(sales.remaining)} tone={sales.remaining > 0 ? "text-statusAmber" : "text-statusGreen"} />
              <Stat label="متوسط اليوم" value={num(sales.avgPerDay)} sub={`${sales.sellingDays} يوم بيع`} />
              <Stat label="أحسن يوم" value={sales.bestDay ? num(sales.bestDay.packets) : "—"} sub={sales.bestDay ? `${dayName(sales.bestDay.date)} ${dm(sales.bestDay.date)}` : undefined} />
            </div>
            {/* الأيام - the daily bars */}
            <div className="flex h-24 items-end gap-[2px] rounded-xl bg-background/60 px-2 pt-2 pb-1" dir="ltr" aria-label="الباكت كل يوم">
              {sales.days.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col justify-end" title={`${dm(d.date)}: ${num(d.packets)}`}>
                  <div
                    className={`w-full rounded-t-sm ${sales.bestDay?.date === d.date ? "bg-statusGreen" : d.packets > 0 ? "bg-brandOrange" : d.date > data.asOf ? "bg-gray-800" : "bg-gray-600"}`}
                    style={{ height: d.packets > 0 ? `${Math.max(6, (d.packets / maxDay) * 100)}%` : 2 }}
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {sales.products.map((p) => (
                <div key={p.label} className="rounded-xl bg-background/60 px-2 py-1.5 text-center">
                  <p className="text-[13px] font-bold text-gray-400">{p.label}</p>
                  <p className="font-numbers text-[18px] font-extrabold text-white">{num(p.packets)}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 👥 العملاء والمديونية - customers and debt */}
      <div className={`${card} flex flex-col gap-3`}>
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[18px] font-extrabold text-white">👥 عملائي</p>
          <button
            type="button"
            disabled={customersCount === null}
            onClick={() => onOpenCustomers()}
            className="flex h-11 items-center gap-1.5 rounded-xl bg-brandOrange px-3.5 text-[15px] font-extrabold text-white shadow-[0_6px_20px_rgba(255,122,0,0.35)] disabled:opacity-50"
          >
            👥 عملائي <span className="font-numbers">({customersCount ?? "…"})</span> ←
          </button>
        </div>
        {!customers ? (
          <p className="text-gray-500">مش قادر يجيب العملاء دلوقتي</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Stat label="على خطي" value={num(customers.total)} />
            <Stat label="اشتروا الشهر" value={num(customers.bought)} tone="text-statusGreen" />
            <Stat label="جداد الشهر" value={num(customers.new)} tone="text-sky-300" />
            <Stat label="متوقفين" value={num(customers.stopped)} tone="text-statusRed" sub={`مشتروش من ${customers.stoppedDays}+ يوم`} />
          </div>
        )}
        {debt && (
          <>
            <div className="flex items-baseline justify-between rounded-xl bg-statusRed/10 px-3 py-2">
              <span className="text-[15px] font-bold text-gray-200">
                المديونية <span className="text-[12px] text-gray-400">(لحد النهارده · {debt.customers} عميل)</span>
              </span>
              <span className="font-numbers text-[22px] font-extrabold text-statusRed">{money(debt.amount)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></span>
            </div>
            {debt.top.map((c, i) => (
              <button key={c.name} type="button" onClick={() => onOpenCustomers(c.name)} className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2 text-start">
                <span className="font-numbers text-[13px] text-gray-500">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[16px] font-bold text-white">{c.name}</span>
                <span className="font-numbers text-[16px] font-extrabold text-statusRed">{money(c.amount)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></span>
                <span className="text-gray-500">←</span>
              </button>
            ))}
          </>
        )}
      </div>

      {/* 🕘 الحضور - attendance */}
      <div className={`${card} flex flex-col gap-3`}>
        <p className="text-[18px] font-extrabold text-white">🕘 الحضور</p>
        {!attendance ? (
          <p className="text-gray-500">مفيش بيانات بصمة ليك</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="حاضر" value={num(attendance.present)} tone="text-statusGreen" sub="يوم" />
              <Stat label="غايب" value={num(attendance.absent)} tone={attendance.absent ? "text-statusRed" : "text-white"} sub="يوم" />
              <Stat label="جمع اشتغلتها" value={num(attendance.fridays)} tone="text-sky-300" />
              <Stat label="أول بصمة النهارده" value={attendance.todayFirstPunch ?? "—"} tone={attendance.todayFirstPunch ? "text-white" : "text-gray-500"} />
            </div>
            {attendance.absentDates.length > 0 && (
              <p className="text-[14px] text-gray-300">
                <span className="font-bold text-statusRed">أيام الغياب: </span>
                {attendance.absentDates.map((d) => `${dayName(d)} ${dm(d)}`).join(" · ")}
              </p>
            )}
            <div className="grid grid-cols-7 gap-1 text-center">
              {["س", "ح", "ن", "ث", "ر", "خ", "ج"].map((d) => (
                <span key={d} className="text-[12px] font-bold text-gray-500">
                  {d}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`b${i}`} />
              ))}
              {attendance.calendar.map((d) => (
                <span
                  key={d.date}
                  title={d.date}
                  className={`relative flex h-9 items-center justify-center rounded-lg font-numbers text-[14px] font-bold ${d.fridayWork ? "bg-sky-400/80 text-black" : d.status === "future" && new Date(`${d.date}T00:00:00Z`).getUTCDay() === 5 ? "bg-gray-700/60 text-gray-400" : CAL[d.status]}`}
                >
                  {Number(d.date.slice(8, 10))}
                  {d.half && <span className="absolute bottom-0.5 text-[9px] leading-none">½</span>}
                </span>
              ))}
            </div>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-gray-400">
              <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusGreen/80" /> حاضر</span>
              <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusRed/80" /> غايب</span>
              <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-gray-600/70" /> جمعة / إجازة</span>
              <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-400/80" /> جمعة اشتغلتها</span>
              <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusAmber/70" /> إذن / إجازة</span>
            </p>
          </>
        )}
      </div>

      {/* 💰 التحصيل - collections */}
      <div className={`${card} flex flex-col gap-2`}>
        <p className="text-[18px] font-extrabold text-white">💰 التحصيل</p>
        {!collections ? (
          <p className="text-gray-500">مش قادر يجيب التحصيل دلوقتي</p>
        ) : (
          <>
            {(
              [
                ["💵 نقدي", collections.cash],
                ["📱 فودافون كاش", collections.vodafone],
                ["🏦 انستاباي", collections.instapay],
                ...(collections.other > 0 ? ([["أخرى", collections.other]] as [string, number][]) : []),
              ] as [string, number][]
            ).map(([label, v]) => (
              <p key={label} className="flex justify-between rounded-xl bg-background/60 px-3 py-2 text-[16px]">
                <span className="font-bold text-gray-200">{label}</span>
                <span className="font-numbers font-extrabold text-white">{money(v)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></span>
              </p>
            ))}
            <p className="flex justify-between rounded-xl bg-statusGreen/10 px-3 py-2 text-[17px]">
              <span className="font-extrabold text-statusGreen">الإجمالي</span>
              <span className="font-numbers font-extrabold text-statusGreen">{money(collections.total)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></span>
            </p>
            <p className="text-center text-[13px] text-gray-400">
              {num(collections.payments)} دفعة{sales ? ` · ${num(sales.invoices)} فاتورة الشهر` : ""}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
