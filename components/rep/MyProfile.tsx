"use client";

// 👤 بروفايلي: صفحة المندوب لنفسه (قراية بس، من غير مرتبات): مبيعات الشهر والتارجت، عملاء الخط والمديونية، الحضور بالبصمة،
// والتحصيل. طلب واحد /api/rep/profile?month= (كاش 60 ثانية على السيرفر)
// My profile: the rep's own page (read-only, no salary): the month's sales and target, route customers and debt,
// biometric attendance and collections. One request /api/rep/profile?month= (60 s server cache)
import { useCallback, useEffect, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { RefreshCw } from "lucide-react";
import type { RepProfile, RepProfileCalendarDay, RepProfileLeader } from "@/lib/rep-types";
import { Camera } from "lucide-react";
import RepAvatar, { repInitials } from "../RepAvatar";
import { cachedProfile, fetchProfile, money } from "./api";
import { useCard } from "./CustomerCard";
import type { TileId } from "./CustomerTile";
import CommissionTable from "../CommissionTable";
import { commissionStartText, rateText, type Commission } from "@/lib/commission";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const dayName = (d: string) => DAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const num = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";

// onClick = المربع بيفتح قايمة - onClick = the tile opens a list
function Stat({ label, value, tone = "text-white", sub, onClick }: { label: string; value: string; tone?: string; sub?: string; onClick?: () => void }) {
  if (onClick)
    return (
      <button type="button" onClick={onClick} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-start active:border-brandOrange">
        <span className="flex items-center text-[13px] font-bold text-gray-400"><span className="flex-1">{label}</span><span aria-hidden>←</span></span>
        <span className={`block font-numbers text-[22px] font-extrabold leading-tight ${tone}`}>{value}</span>
        {sub && <span className="block text-[12px] text-gray-400">{sub}</span>}
      </button>
    );
  return (
    <div className="rounded-xl bg-background/60 px-3 py-2">
      <p className="text-[13px] font-bold text-gray-400">{label}</p>
      <p className={`font-numbers text-[22px] font-extrabold leading-tight ${tone}`}>{value}</p>
      {sub && <p className="text-[12px] text-gray-400">{sub}</p>}
    </div>
  );
}

// حلقة التارجت - the target ring
// 💰 عمولتك: المبلغ والسعر، والتقدم للشريحة الجاية، والضغط = جدول الشرايح - the amount and rate, progress to the next tier
function CommissionCard({ c }: { c: Commission }) {
  const [open, setOpen] = useState(false);
  const from = c.tiers[c.tier].from;
  const pct = c.next ? Math.max(0, Math.min(100, ((c.packets - from) / (c.next.from - from)) * 100)) : 100;
  return (
    <div className={`${card} flex flex-col gap-3 border-brandYellow/30`}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex flex-col gap-3 text-start" aria-expanded={open}>
        <span className="flex items-center gap-2">
          <span className="flex-1 text-[18px] font-extrabold text-white">💰 عمولتك</span>
          <span className="text-[13px] font-bold text-gray-400">{open ? "اقفل الشرايح ▲" : "الشرايح ▼"}</span>
        </span>
        <span className="flex items-end gap-3">
          <span className="font-numbers text-[40px] font-black leading-none text-brandYellow">
            {money(c.amount)} <span className="text-[0.4em] font-bold opacity-70">ج.م</span>
          </span>
          <span className="flex-1" />
          {c.started && (
            <span className="text-end">
              <span className="block font-numbers text-[22px] font-extrabold text-white">{rateText(c.rate)}</span>
              <span className="text-[12px] text-gray-400">ج.م للباكت</span>
            </span>
          )}
        </span>
        {c.started ? (
          <>
            <span className="h-3 w-full overflow-hidden rounded-full border border-cardBorder bg-background">
              <span className="block h-full rounded-full bg-gradient-to-l from-brandYellow to-brandOrange transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </span>
            <span className="text-[15px] font-bold text-gray-200">
              {c.next ? (
                <>
                  باقي <span className="font-numbers text-brandOrange">{num(c.next.left)}</span> باكت وتوصل <span className="font-numbers text-white">{rateText(c.next.rate)}</span> ج.م للباكت
                </>
              ) : (
                <span className="text-statusGreen">🔥 وصلت أعلى شريحة</span>
              )}
            </span>
          </>
        ) : (
          <span className="rounded-lg bg-statusAmber/10 px-3 py-1.5 text-center text-[15px] font-bold text-statusAmber">العمولة تبدأ من {commissionStartText()}</span>
        )}
      </button>
      {open && <CommissionTable c={c} />}
    </div>
  );
}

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

// 🏆 ترتيب المناديب (مراكز وأسامي وصور بس، من غير أي أرقام): الأول ذهبي بتاج، التاني فضي، التالت برونزي، والباقي عادي.
// صفي أنا بخلفية برتقاني (لون حلقة التارجت) و"انت"، وبيدخل بحركة خفيفة أول ما الكارت يفتح أو الشهر يتغير.
// الشاشة العريضة (480+): عمود صغير شمال الرقم الكبير. الموبايل: شريط 4 كروت تحت صف الرقم عشان الحلقة والرقم ميتزنقوش
// The reps' order (positions, names, photos only, never numbers): gold + crown, silver, bronze, then neutral. My row has an
// orange pill (the target ring's orange) and "انت", sliding in when the card loads or the month changes.
// Wide (480+): a small column left of the big number. Phones: a strip of 4 chips under that row, so nothing gets squeezed
const ORDINALS = ["الأول", "التاني", "التالت", "الرابع"];
const RANK_COLOR: Record<number, string> = { 1: "#FACC15", 2: "#CBD5E1", 3: "#D08B4E" };
const ORANGE = "#FF7A00";
const ordinal = (n: number) => ORDINALS[n - 1] ?? `المركز ${n}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

function LeaderPhoto({ leader, size }: { leader: RepProfileLeader; size: number }) {
  const [failed, setFailed] = useState(false);
  const color = RANK_COLOR[leader.position] ?? "#4B5563";
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className="inline-flex items-center justify-center overflow-hidden rounded-full bg-gray-700 font-extrabold text-white"
        style={{ width: size, height: size, boxShadow: `0 0 0 1.5px ${color}`, fontSize: Math.round(size * 0.42) }}
        aria-hidden
      >
        {failed ? (
          <span className="leading-none">{repInitials(leader.repName)}</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={leader.photo} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} draggable={false} />
        )}
      </span>
      {leader.position === 1 && (
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 text-[11px] leading-none" style={{ filter: "drop-shadow(0 0 3px rgba(250,204,21,0.8))" }} aria-hidden>
          👑
        </span>
      )}
    </span>
  );
}

const meStyle = { background: `${ORANGE}30`, boxShadow: `inset 0 0 0 1.5px ${ORANGE}`, animation: "rank-in 0.5s ease-out both" };

// العمود الصغير (شاشة عريضة) - the small column (wide screens)
function LeaderColumn({ board }: { board: RepProfileLeader[] }) {
  return (
    <div className="hidden w-[132px] shrink-0 flex-col gap-1 min-[480px]:flex" aria-label="ترتيب المناديب">
      {board.map((l) => (
        <div key={l.photo} className="flex items-center gap-1.5 rounded-full px-1.5 py-[3px]" style={l.isMe ? meStyle : undefined}>
          <span className="w-[30px] shrink-0 text-[11px] font-black leading-none" style={{ color: RANK_COLOR[l.position] ?? "#9CA3AF" }}>{ordinal(l.position)}</span>
          <LeaderPhoto leader={l} size={20} />
          <span className={`min-w-0 truncate text-[12px] leading-none ${l.isMe ? "font-black text-white" : "font-bold text-gray-300"}`}>{firstName(l.repName)}</span>
          {l.isMe && <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px] text-black" style={{ background: ORANGE }}>انت</span>}
        </div>
      ))}
    </div>
  );
}

// الشريط (موبايل) - the strip (phones)
function LeaderStrip({ board }: { board: RepProfileLeader[] }) {
  return (
    <div className="grid grid-cols-4 gap-1.5 min-[480px]:hidden" aria-label="ترتيب المناديب">
      {board.map((l) => (
        <div key={l.photo} className="relative flex min-w-0 flex-col items-center gap-1 rounded-xl bg-background/60 px-1 pb-1.5 pt-2.5" style={l.isMe ? meStyle : undefined}>
          <LeaderPhoto leader={l} size={26} />
          <span className="text-[12px] font-black leading-none" style={{ color: RANK_COLOR[l.position] ?? "#9CA3AF" }}>{ordinal(l.position)}</span>
          <span className={`max-w-full truncate text-[12px] leading-none ${l.isMe ? "font-black text-white" : "font-bold text-gray-300"}`}>{firstName(l.repName)}</span>
          {l.isMe && <span className="absolute left-1 top-1 rounded px-1 text-[9px] font-black leading-[14px] text-black" style={{ background: ORANGE }}>انت</span>}
        </div>
      ))}
    </div>
  );
}

const CAL: Record<RepProfileCalendarDay["status"], string> = {
  present: "bg-statusGreen/80 text-black",
  absent: "bg-statusRed/80 text-white",
  off: "bg-gray-600/70 text-gray-200",
  holiday: "bg-gray-600/70 text-gray-200",
  leave: "bg-statusAmber/70 text-black",
  future: "border border-cardBorder text-gray-400",
  none: "bg-background/40 text-gray-400",
};

// customersCount = عدد عملاء القايمة اللي على الموبايل (null = لسه)؛ onOpenCustomers(اسم) = يفتح 👥 عملائي (متدوّر لو فيه اسم)
// customersCount = the phone's customer list size (null = not yet); onOpenCustomers(name) = opens My customers (searched)
export default function MyProfile({ photo, onEditPhoto, customersCount, onOpenCustomers, onOpenTile, version = 0, treasury = null }: { photo: string | null; onEditPhoto?: () => void; customersCount: number | null; onOpenCustomers: (name?: string) => void; onOpenTile: (tile: TileId, month: string, monthLabel: string) => void; version?: number; treasury?: React.ReactNode }) {
  const card = useCard();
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
  }, [load, month, version]); // version = اتشال / اتعدّل عميل - a customer was removed / edited
  useRefreshSignal(() => void load(month)); // 🔄 زرار التحديث - the refresh button

  if (!data) {
    return (
      <div className="py-16 text-center text-gray-400">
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
  // 🏭 المصنع: النهارده + الشهر بس (من غير تارجت ولا ترتيب ولا عملاء ولا حضور ولا تحصيل)
  // The factory: today + the month only (no target, ranking, customers, attendance or collections)
  const factory = !!rep.factory;
  const tile = (id: TileId) => () => onOpenTile(id, data.month, monthText(data.month));
  const board = data.leaderboard?.length ? data.leaderboard : null;
  const percent = sales && sales.target > 0 ? Math.round((sales.packets / sales.target) * 100) : 0;
  // التقويم بيبدأ يوم السبت - the calendar starts on Saturday
  const lead = attendance?.calendar.length ? (new Date(`${attendance.calendar[0].date}T00:00:00Z`).getUTCDay() + 1) % 7 : 0;

  return (
    <div className="flex flex-col gap-3 pb-6">
      {/* الهيدر - the header */}
      <div className={`${card} flex items-center gap-2.5`} style={{ borderTopColor: rep.color, borderTopWidth: 3 }}>
        <button type="button" data-edit-photo disabled={!onEditPhoto} onClick={onEditPhoto} aria-label="غيّر صورتي" className="relative shrink-0 rounded-full">
          {factory ? (
            <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-brandOrange/70 bg-brandOrange/15 text-[34px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photo ? <img src={photo} alt="" className="h-full w-full bg-white object-contain p-1" /> : "🏭"}
            </span>
          ) : (
            <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={64} photo={photo} />
          )}
          {onEditPhoto && (
            <span className="absolute -bottom-1 -start-1 grid h-7 w-7 place-items-center rounded-full border-2 border-card bg-brandOrange text-white">
              <Camera size={14} />
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[21px] font-extrabold text-white">{rep.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] text-gray-400">
            {rep.route && (
              <span className="rounded-lg border px-1.5 text-[13px] font-black leading-[22px]" style={{ color: rep.color, borderColor: `${rep.color}AA`, background: `${rep.color}22` }}>
                {rep.route}
              </span>
            )}
            <span>{factory ? `🏭 ${rep.van}` : `🚚 ${rep.van}`}</span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {/* 16px: a smaller field makes iOS zoom in on focus (pinch-zoom stays enabled) */}
          <select
            value={data.month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="الشهر"
            className="h-10 rounded-xl border border-cardBorder bg-background px-1 text-[16px] font-bold text-white outline-none focus:border-brandOrange"
          >
            {data.months.map((m) => (
              <option key={m} value={m}>
                {monthText(m)}
              </option>
            ))}
          </select>
          {/* 44x44 hit area around the 16px icon; the negative margins keep the icon at the card's edge */}
          <button type="button" onClick={() => load(data.month)} aria-label="تحديث" className="-mb-3.5 -me-3.5 flex h-11 w-11 items-center justify-center text-gray-400">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>


      {/* 🏭 المصنع: مبيعات النهارده (الشهر الحالي بس) - the factory: today's sales (current month only) */}
      {factory && data.month === data.currentMonth && (
        <div className={`${card} flex flex-col gap-3`}>
          <p className="text-[18px] font-extrabold text-white">📅 النهارده</p>
          {!data.today ? (
            <p className="text-gray-400">مش قادر يجيب مبيعات النهارده دلوقتي</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <Stat label="باكت" value={num(data.today.packets)} />
              <Stat label="ج.م" value={money(data.today.amount)} tone="text-brandOrange" />
              <Stat label="فاتورة" value={num(data.today.invoices)} />
            </div>
          )}
        </div>
      )}

      {/* 📦 المبيعات - sales */}
      <div className={`${card} flex flex-col gap-3`}>
        <p className="text-[18px] font-extrabold text-white">📦 مبيعات {monthText(data.month)}</p>
        {!sales ? (
          <p className="text-gray-400">مش قادر يجيب المبيعات دلوقتي</p>
        ) : factory ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="باكت" value={num(sales.packets)} />
              <Stat label="ج.م" value={money(sales.amount)} tone="text-brandOrange" />
              <Stat label="فاتورة" value={num(sales.invoices)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="متوسط اليوم" value={num(sales.avgPerDay)} sub={`${sales.sellingDays} يوم بيع`} />
              <Stat label="أحسن يوم" value={sales.bestDay ? num(sales.bestDay.packets) : "—"} sub={sales.bestDay ? `${dayName(sales.bestDay.date)} ${dm(sales.bestDay.date)}` : undefined} />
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
              {board && <LeaderColumn key={data.month} board={board} />}
            </div>
            {board && <LeaderStrip key={data.month} board={board} />}
            <div className="grid grid-cols-3 gap-2">
              <Stat label="فاضل" value={num(sales.remaining)} tone={sales.remaining > 0 ? "text-statusAmber" : "text-statusGreen"} />
              <Stat label="متوسط اليوم" value={num(sales.avgPerDay)} sub={`${sales.sellingDays} يوم بيع`} />
              <Stat label="أحسن يوم" value={sales.bestDay ? num(sales.bestDay.packets) : "—"} sub={sales.bestDay ? `${dayName(sales.bestDay.date)} ${dm(sales.bestDay.date)}` : undefined} />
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

      {/* 💰 عمولتك (مش للمصنع) - your commission (not for the factory) */}
      {/* 💼 خزنتي - my box */}
      {!factory && treasury}

      {!factory && data.commission && <CommissionCard c={data.commission} />}

      {/* 👥 العملاء والمديونية - customers and debt (مش للمصنع - not for the factory) */}
      {!factory && (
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
            <p className="text-gray-400">مش قادر يجيب العملاء دلوقتي</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Stat label="على خطي" value={num(customers.total)} onClick={tile("route")} />
              <Stat label="اشتروا الشهر" value={num(customers.bought)} tone="text-statusGreen" onClick={tile("bought")} />
              <Stat label="جداد الشهر" value={num(customers.new)} tone="text-sky-300" onClick={tile("new")} />
              <Stat label="متوقفين" value={num(customers.stopped)} tone="text-statusRed" sub={`مشتروش من ${customers.stoppedDays}+ يوم`} onClick={tile("stopped")} />
            </div>
          )}
          {debt && (
            <>
              <button type="button" onClick={tile("debt")} className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-statusRed/30 bg-statusRed/10 px-3 py-2 text-start active:border-brandOrange">
                <span className="text-[15px] font-bold text-gray-200">
                  المديونية <span className="text-[12px] text-gray-400">(لحد النهارده · {debt.customers} عميل)</span>
                </span>
                <span className="shrink-0 font-numbers text-[22px] font-extrabold text-statusRed">{money(debt.amount)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span> <span className="text-[16px] text-gray-400" aria-hidden>←</span></span>
              </button>
              {debt.top.map((c, i) => (
                <button key={c.name} type="button" onClick={() => (c.id && card ? card({ id: c.id, name: c.name }) : onOpenCustomers(c.name))} className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2 text-start">
                  <span className="font-numbers text-[13px] text-gray-400">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[16px] font-bold text-white">{c.name}</span>
                  <span className="font-numbers text-[16px] font-extrabold text-statusRed">{money(c.amount)} <span className="text-[0.7em] font-bold opacity-70">ج.م</span></span>
                  <span className="text-gray-400">←</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* الحضور والتحصيل (مش للمصنع) - attendance and collections (not for the factory) */}
      {!factory && (
        <>
          {/* 🕘 الحضور - attendance */}
          <div className={`${card} flex flex-col gap-3`}>
            <p className="text-[18px] font-extrabold text-white">🕘 الحضور</p>
            {!attendance ? (
              <p className="text-gray-400">مفيش بيانات بصمة ليك</p>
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
                    <span key={d} className="text-[12px] font-bold text-gray-400">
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
                      className={`relative flex h-9 items-center justify-center rounded-lg font-numbers text-[14px] font-bold ${d.quarter ? "bg-violet-400/90 text-black" : d.fridayWork ? "bg-sky-400/80 text-black" : d.status === "future" && new Date(`${d.date}T00:00:00Z`).getUTCDay() === 5 ? "bg-gray-700/60 text-gray-400" : CAL[d.status]}`}
                    >
                      {Number(d.date.slice(8, 10))}
                      {d.half && <span className="absolute bottom-0.5 text-[9px] leading-none">½</span>}
                      {d.quarter && <span className="absolute bottom-0.5 text-[9px] leading-none">¼</span>}
                    </span>
                  ))}
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-gray-400">
                  <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusGreen/80" /> حاضر</span>
                  <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusRed/80" /> غايب</span>
                  <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-gray-600/70" /> جمعة / إجازة</span>
                  <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-400/80" /> جمعة اشتغلتها</span>
                  <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-statusAmber/70" /> إذن / إجازة</span>
                  {attendance.calendar.some((d) => d.quarter) && <span><span className="inline-block h-2.5 w-2.5 rounded-sm bg-violet-400/90" /> ربع يوم</span>}
                </p>
              </>
            )}
          </div>

          {/* 💰 التحصيل - collections */}
          <div className={`${card} flex flex-col gap-2`}>
            <p className="text-[18px] font-extrabold text-white">💰 التحصيل</p>
            {!collections ? (
              <p className="text-gray-400">مش قادر يجيب التحصيل دلوقتي</p>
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
          {/* 🕘 آخر العمليات: الفواتير والتحصيلات - the last operations: invoices and collections */}
          {!!data.ops?.length && (
            <div data-profile-ops className="flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 p-4">
              <h3 className="text-[18px] font-extrabold text-white">🕘 آخر العمليات</h3>
              {data.ops.map((o) => (
                <div key={`${o.kind}-${o.id}`} className={`flex items-center gap-2 rounded-xl px-3 py-2 ${o.gone ? "bg-statusRed/10" : "bg-background/60"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-bold text-white">{o.customer}</span>
                    <span className="block text-[13px] text-gray-400">
                      {o.kind === "collection" ? "💵 تحصيل" : o.kind === "return" ? "↩️ مرتجع" : "🧾 فاتورة"} · <bdi dir="ltr" className="font-numbers">{Number(o.date.slice(8, 10))}/{Number(o.date.slice(5, 7))} {o.time}</bdi>
                      {o.gone && <b className="block text-statusRed">⚠️ مش محسوب — راجع الإدارة</b>}
                    </span>
                  </span>
                  <b className={`shrink-0 font-numbers text-[17px] ${o.gone ? "text-statusRed line-through" : o.kind === "collection" ? "text-statusGreen" : o.kind === "return" ? "text-statusRed" : "text-white"}`}>{money(o.amount)}</b>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
