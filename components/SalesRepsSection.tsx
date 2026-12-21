"use client";

import { CalendarDays, Crown, Factory, Truck } from "lucide-react";
import { Cell, Pie, PieChart } from "recharts";
import { RepDebtSummary, RepSales, SalesReps } from "@/lib/types";
import { formatDayName, formatNumber, toEnglishDigits } from "@/lib/format";
import { dashboardConfig } from "@/config/dashboard.config";
import { OfflineBadge } from "./OfflineBadge";
import RepDetailsPanel from "./RepDetailsPanel";
import type { RepPanelPlace } from "@/lib/customer-link";
import RepAvatar from "./RepAvatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { monthName, Num, Percent, ProductChips, SummaryStrip, useCompactRows } from "./SalesCommon";
import { currentMonth } from "@/lib/month";
import { usePolling } from "@/lib/usePolling";
import CancelRequestsPanel, { CancelBadge, type CancelRequestsData } from "./CancelRequestsPanel";
import TransfersPanel, { awaitingConfirm, pendingTransferTotal, TransfersBadge, type TransfersData } from "./TransfersPanel";
import { useOnGoHome } from "@/lib/go-home";
import { useVanLoadOpenRequest, useVanLoadPending } from "@/lib/van-load-alerts";
import VanLoadPanel from "./VanLoadPanel";

const jsonFetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

type Sizes = Omit<typeof dashboardConfig.sizes.salesPage, "compact">;
// المقاسات الصغيرة (اللابتوب) كاملة - the full compact (laptop) sizes
const COMPACT_SIZES: Sizes = (({ compact, ...normal }) => ({ ...normal, ...compact }))(dashboardConfig.sizes.salesPage);

// دايرة نسبة التارجت (نفس شكل دونت الحضور): برتقاني تحت التارجت، أخضر ولامع لو وصل، والنسبة الحقيقية في النص
// Target ring (same style as the attendance donut): orange below target, glowing green at 100%+, the real % in the middle
function TargetRing({ percent, reached, sizes }: { percent: number; reached: boolean; sizes: Sizes }) {
  const size = sizes.donutSize;
  const outerRadius = size / 2 - 2;
  const innerRadius = outerRadius - sizes.donutThickness;
  const filled = Math.min(100, Math.max(0, percent));
  const color = reached ? "#22C55E" : "#FF7A00";
  const chartData = [
    { value: filled, color },
    { value: 100 - filled, color: "#232B40" },
  ].filter((part) => part.value > 0);
  return (
    <div
      className="relative shrink-0"
      style={{
        width: size,
        height: size,
        filter: reached ? "drop-shadow(0 0 10px rgba(34,197,94,0.55))" : undefined,
      }}
    >
      <PieChart width={size} height={size}>
        <Pie
          data={chartData}
          cx="50%"
          cy="50%"
          innerRadius={innerRadius}
          outerRadius={outerRadius}
          startAngle={90}
          endAngle={-270}
          paddingAngle={chartData.length > 1 ? 5 : 0}
          dataKey="value"
          stroke="none"
          isAnimationActive={false}
        >
          {chartData.map((part, index) => (
            <Cell key={index} fill={part.color} />
          ))}
        </Pie>
      </PieChart>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <Percent
          value={percent}
          className={`font-extrabold leading-tight ${reached ? "text-statusGreen" : "text-brandOrange"}`}
          style={{ fontSize: sizes.donutPercentFontSize }}
        />
        <span className="text-gray-400 whitespace-nowrap leading-tight" style={{ fontSize: sizes.donutLabelFontSize }}>
          من التارجت
        </span>
      </div>
    </div>
  );
}

// المديونية برّه (نفس شكل خانة آخر يوم بيع): أخضر لو صفر، برتقاني لو فيه، أحمر لو فيه فاتورة أقدم من debtWarningDays
// Outstanding debt (same style as the last selling day box): green at 0, orange above, red past debtWarningDays
function DebtBox({ debt, sizes, asOfNow, transfer = 0 }: { debt: RepDebtSummary | null; sizes: Sizes; asOfNow?: boolean; transfer?: number }) {
  const color = !debt ? "text-gray-500" : debt.amount <= 0 ? "text-statusGreen" : debt.overdue ? "text-statusRed" : "text-brandOrange";
  return (
    // سطر واحد عشان الكارت ميطولش ويخبط في سطر التارجت - one line so the card row never grows into the target line
    <div
      className="shrink-0 flex items-center gap-1.5 rounded-xl border border-cardBorder bg-background/70 px-3 whitespace-nowrap leading-[1.6]"
      style={{ fontSize: sizes.infoFontSize }}
    >
      <span className="text-gray-400 font-semibold">💰 مديونية برّه:</span>
      {debt ? (
        <>
          <span style={{ lineHeight: 1.3 }}>
            <Num value={Math.round(debt.amount)} className={`font-bold ${color}`} style={{ fontSize: sizes.debtNumberFontSize }} />{" "}
            <span className="text-gray-400">ج.م</span>
          </span>
          {/* ⏳ منها تحويل آجل لسه موصلش - of which a later transfer not yet received */}
          {transfer > 0 && (
            <span className="text-sky-300 font-semibold" title="تحويل آجل لسه موصلش (جوه المديونية)">
              ⏳ منها تحويل <Num value={Math.round(transfer)} className="font-bold" />
            </span>
          )}
          <span className="ms-auto ps-1 text-gray-400">
            عند <Num value={debt.customers} className="text-gray-200 font-bold" /> عميل
            {asOfNow && <span className="text-gray-500 text-[11px]"> (حتى الآن)</span>}
          </span>
        </>
      ) : (
        <span className="font-bold text-gray-500">—</span>
      )}
    </div>
  );
}

// id ولون كل مندوب (للصورة) بالاسم - each rep's id and color (for the photo), by name
const REP_META = new Map(
  dashboardConfig.sales.reps.map((r) => [r.name, { id: r.id, color: dashboardConfig.customers.repColors[r.id] ?? "#FF7A00" }])
);

// كارت مندوب - one rep's card
// 🚚 "حمّل العربية" + شارة حمرا بعدد طلبات المندوب المستنية - the load button + a red badge with his pending requests
function VanLoadButton({ count, onClick, size }: { count: number; onClick: () => void; size: number }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative shrink-0 flex items-center gap-1 rounded-full border px-3 font-extrabold leading-[1.75] whitespace-nowrap transition-colors ${
        count > 0 ? "border-statusRed/80 bg-statusRed/15 text-white shadow-[0_0_14px_rgba(239,68,68,0.45)] hover:bg-statusRed/25" : "border-brandOrange/50 bg-brandOrange/10 text-brandOrange hover:bg-brandOrange/20"
      }`}
      style={{ fontSize: size }}
      title={count > 0 ? `${count} طلب تحميل مستني المراجعة` : "🚚 حمّل العربية — تحميل / تفريغ عربية المندوب"}
      aria-label="حمّل العربية"
    >
      🚚 حمّل العربية
      {count > 0 && (
        <span dir="ltr" className="absolute -top-2 -end-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[13px] font-extrabold leading-none text-white ring-2 ring-card">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </button>
  );
}

function RepCard({ rep, offline, sizes: baseSizes, compactSizes, month, pastMonth, onOpen, cancelCount, onCancels, transferCount, transferPending, onTransfers, vanCount, onVan }: { rep: RepSales; offline: boolean; sizes: Sizes; compactSizes: Sizes; month: string; pastMonth: boolean; onOpen: () => void; cancelCount: number; onCancels: () => void; transferCount: number; transferPending: number; onTransfers: () => void; vanCount: number; onVan?: () => void }) {
  const percent = rep.target > 0 ? Math.round((rep.monthPackets / rep.target) * 100) : 0;
  const reached = rep.target > 0 && rep.monthPackets >= rep.target;
  // الشارات نزلت سطر تاني والدايرة / خانة آخر يوم بيع مش واخدين مكانهم (لابتوب 900 / 950)؟ الكارت ده بياخد المقاسات
  // الصغيرة (نفس مقاسات اللابتوب) عشان محدش يركب على الشارات. بيتقاس بالمقاسات العادية بس، وبيرجع عادي لو الكارت طوّل
  // (أو الشارات اتغيرت) — فمفيش تذبذب
  // Badges wrapped to a 2nd line and the ring / last-day box don't fit (900 / 950 laptops)? This card takes the compact
  // sizes (the laptop ones) so nothing overlaps the badges. Measured at normal sizes only; back to normal when the card
  // grows (or the badges change), so no flip-flop
  const cardRef = useRef<HTMLDivElement>(null);
  const middleRef = useRef<HTMLDivElement>(null);
  const tightAt = useRef(0); // ارتفاع الكارت لما صغّرنا - the card height when it went compact
  const [tight, setTight] = useState(false);
  const alreadyCompact = baseSizes.donutSize === compactSizes.donutSize;
  const badgeKey = `${cancelCount}|${transferCount}|${vanCount}|${reached}|${rep.isTop}|${(rep.monthDiscount ?? 0) > 0}|${offline}`;
  useEffect(() => setTight(false), [badgeKey, alreadyCompact]);
  useEffect(() => {
    const card = cardRef.current;
    if (!card || alreadyCompact) return;
    const measure = () => {
      if (tight) {
        if (card.clientHeight > tightAt.current + 24) setTight(false);
        return;
      }
      const middle = middleRef.current;
      if (!middle) return;
      const need = Math.max(0, ...Array.from(middle.children).map((c) => (c as HTMLElement).offsetHeight));
      if (need > middle.clientHeight + 1) {
        tightAt.current = card.clientHeight;
        setTight(true);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [tight, alreadyCompact, badgeKey]);
  const sizes = tight ? compactSizes : baseSizes;
  const remaining = Math.max(0, rep.target - rep.monthPackets);
  const empty = rep.lastDay === null && rep.monthPackets === 0;
  const pill = "shrink-0 flex items-center gap-1.5 rounded-full border px-3 font-semibold leading-[1.75]";

  return (
    // الضغط على الكارت (أو الاسم أو العربية) يفتح التفاصيل - clicking the card (name / van included) opens the details
    <div
      ref={cardRef}
      onClick={onOpen}
      className={`cursor-pointer bg-card border rounded-2xl p-4 h-full min-h-0 flex flex-col overflow-hidden ${
        reached ? "border-statusGreen/60 shadow-[0_0_22px_rgba(34,197,94,0.25)]" : "border-cardBorder"
      }`}
      style={{ gap: sizes.cardGap }}
    >
      {/* الاسم والعربية والترتيب. لو الشارات مش واخدة في سطر بتنزل سطر تاني جوه الكارت (عمرها ما تطلع برّه)
          Name, van and rank. When the badges don't fit on one line they wrap to a second line inside the card (never outside) */}
      <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
        {REP_META.has(rep.name) && (
          <RepAvatar id={REP_META.get(rep.name)!.id} name={rep.name} color={REP_META.get(rep.name)!.color} size={sizes.avatarSize} />
        )}
        <h3 className="font-extrabold text-white truncate leading-[1.75]" style={{ fontSize: sizes.nameFontSize }}>
          {toEnglishDigits(rep.name)}
        </h3>
        <span className={`${pill} border-brandOrange/40 bg-brandOrange/10 text-brandOrange`} style={{ fontSize: sizes.vanFontSize }}>
          <Truck size={sizes.vanFontSize + 2} />
          {toEnglishDigits(rep.van)}
        </span>
        {/* خصومات الشهر على فواتيره (لو فيه) - this month's discounts on his invoices (when any) */}
        {(rep.monthDiscount ?? 0) > 0 && (
          <span
            className={`${pill} border-sky-400/40 bg-sky-400/10 text-sky-300 whitespace-nowrap`}
            style={{ fontSize: sizes.vanFontSize }}
            title="خصومات الشهر على فواتير المندوب"
          >
            🏷️ خصومات <Num value={Math.round(rep.monthDiscount ?? 0)} className="font-bold" /> ج.م
          </span>
        )}
        {rep.isTop && (
          <span className={`${pill} font-bold border-brandYellow/60 bg-brandYellow/15 text-brandYellow`} style={{ fontSize: sizes.vanFontSize }}>
            <Crown size={sizes.vanFontSize + 2} />
            الأول
          </span>
        )}
        <div className="ms-auto flex flex-wrap items-center justify-end gap-2 min-w-0 max-w-full">
          {/* 🗑️ طلبات إلغاء مستنية (الضغط بيفتح اللستة مش التفاصيل) - pending cancel requests (opens the list, not the details) */}
          <CancelBadge count={cancelCount} onClick={onCancels} size={sizes.vanFontSize} />
          {/* 💸 تحويلات آجلة المندوب قال وصلت - later transfers the rep reported as received */}
          <TransfersBadge count={transferCount} onClick={onTransfers} size={sizes.vanFontSize} />
          {onVan && <VanLoadButton count={vanCount} onClick={onVan} size={sizes.vanFontSize} />}
          {reached && (
            <span
              className={`${pill} font-bold border-statusGreen/70 bg-statusGreen/20 text-statusGreen shadow-[0_0_14px_rgba(34,197,94,0.55)] animate-pulse-dot`}
              style={{ fontSize: sizes.vanFontSize + 1 }}
            >
              ✅ وصل للتارجت
            </span>
          )}
          {offline && <OfflineBadge />}
        </div>
      </div>

      {empty ? (
        // لسه مفيش بيع (الشهر الحالي) أو الشهر المختار فاضي - no sales yet (current month) or the picked month is empty
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-cardBorder">
          <p className="text-gray-300 font-bold leading-[1.75]" style={{ fontSize: sizes.lastDayNumberFontSize + 4 }}>
            {month === currentMonth() ? "لسه مفيش بيع الشهر ده" : `مفيش بيع في ${monthName(month)}`}
          </p>
          <p className="text-gray-500" style={{ fontSize: sizes.infoFontSize }}>
            الشهر اللي فات: <Num value={rep.lastMonthPackets} className="text-gray-300 font-bold" /> باكت
          </p>
          <DebtBox debt={rep.debt} sizes={sizes} asOfNow={pastMonth} transfer={transferPending} />
        </div>
      ) : (
        <>
          {/* مبيعات الشهر ودايرة التارجت وآخر يوم بيع - month packets, target ring and the last selling day */}
          <div ref={middleRef} className="flex-1 min-h-0 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <p className="text-gray-400 font-semibold leading-[1.5]" style={{ fontSize: sizes.labelFontSize }}>
                مبيعات الشهر
              </p>
              <p className="whitespace-nowrap" style={{ lineHeight: 1.1 }}>
                <Num
                  value={rep.monthPackets}
                  className={`font-extrabold ${reached ? "text-statusGreen" : "text-white"}`}
                  style={{ fontSize: sizes.monthNumberFontSize }}
                />{" "}
                <span className="text-gray-400 font-semibold" style={{ fontSize: sizes.labelFontSize + 2 }}>
                  باكت
                </span>
              </p>
            </div>
            <TargetRing percent={percent} reached={reached} sizes={sizes} />
            {/* آخر يوم بيع وتحته المديونية برّه - the last selling day, with the outstanding debt under it */}
            <div className="shrink-0 flex flex-col" style={{ gap: sizes.debtBoxGap }}>
              <div className="shrink-0 rounded-xl border border-cardBorder bg-background/70 px-3 py-1" style={{ fontSize: sizes.infoFontSize }}>
                <p className="flex items-center gap-1.5 text-gray-400 font-semibold whitespace-nowrap leading-[1.6]">
                  <CalendarDays size={sizes.infoFontSize} />
                  آخر يوم بيع
                  <span className="text-gray-200">{rep.lastDay ? formatDayName(rep.lastDay.date) : "—"}</span>
                </p>
                <p className="whitespace-nowrap" style={{ lineHeight: 1.2 }}>
                  <Num value={rep.lastDay?.packets ?? 0} className="font-bold text-brandYellow" style={{ fontSize: sizes.lastDayNumberFontSize }} />{" "}
                  <span className="text-gray-400">باكت</span>
                </p>
              </div>
              <DebtBox debt={rep.debt} sizes={sizes} asOfNow={pastMonth} transfer={transferPending} />
            </div>
          </div>

          {/* التارجت - target progress */}
          <div className="shrink-0 flex flex-col gap-1">
            <div className="flex items-center gap-2 whitespace-nowrap leading-[1.5]" style={{ fontSize: sizes.infoFontSize }}>
              <span className="text-gray-400">
                التارجت <Num value={rep.target} className="text-gray-200 font-bold" /> باكت
              </span>
              <span className={`ms-auto font-semibold ${reached ? "text-statusGreen" : "text-gray-300"}`}>
                {reached ? (
                  <>
                    زيادة <Num value={rep.monthPackets - rep.target} /> باكت
                  </>
                ) : (
                  <>
                    باقي <Num value={remaining} className="text-brandOrange font-bold" /> باكت
                  </>
                )}
              </span>
              <Percent
                value={percent}
                className={`font-extrabold ${reached ? "text-statusGreen" : "text-brandOrange"}`}
                style={{ fontSize: sizes.percentFontSize, lineHeight: 1.1 }}
              />
            </div>
            <div className="w-full rounded-full bg-background border border-cardBorder overflow-hidden" style={{ height: sizes.progressHeight }}>
              <div
                className={`h-full rounded-full transition-[width] duration-700 ${
                  reached ? "bg-statusGreen shadow-[0_0_12px_rgba(34,197,94,0.8)]" : "bg-gradient-to-l from-brandYellow to-brandOrange"
                }`}
                style={{ width: `${Math.min(100, percent)}%` }}
              />
            </div>
          </div>

          {/* المنتجات: صف العادي بالباكت وتحته صف الكراتين بعددها - per product: regular row (packets), then cartons (count) */}
          <div className="shrink-0 flex flex-col gap-1.5">
            <ProductChips products={rep.products} fontSize={sizes.chipFontSize} accent="text-brandYellow" />
            <ProductChips products={rep.cartons ?? []} fontSize={sizes.chipFontSize} accent="text-brandYellow" />
          </div>
        </>
      )}
    </div>
  );
}

export default function SalesRepsSection({ data, month, stale, onDetailsChange, restore, onRestored }: {
  data: SalesReps | null;
  month?: string; // الشهر المختار من منتقي الهيدر (للنصوص الفاضية وملاحظة المديونية) - the header picker's month
  stale?: boolean; // داتا شهر قديم لسه بتتحمّل - showing the previous month while the new one loads
  onDetailsChange?: (open: boolean) => void; // عشان التقليب يقف واللوحة مفتوحة - pauses the rotation while open
  // راجعين من تفاصيل عميل اتفتحت من فاتورة: لوحة المندوب بترجع زي ما كانت - back from a customer opened from an invoice: the rep panel as it was
  restore?: RepPanelPlace;
  onRestored?: () => void; // اللوحة اتقفلت = خلاص - the panel closed = done
}) {
  const { compact, ...normal } = dashboardConfig.sizes.salesPage;
  const { ref, sizes } = useCompactRows<Sizes>(normal, compact, normal.compactBelowCardHeight);
  // اللوحة بتتفتح بالضغط بس - the panel opens only on click
  const [openRep, setOpenRep] = useState<string | null>(restore?.rep ?? null);
  // 🗑️ طلبات الإلغاء: undefined = مقفولة، null = كل المناديب، id = مندوب واحد - cancel requests: closed / all / one rep
  const [cancelsFor, setCancelsFor] = useState<string | null | undefined>(undefined);
  // 💸 التحويلات الآجلة: نفس الفكرة - later transfers: same idea
  const [transfersFor, setTransfersFor] = useState<string | null | undefined>(undefined);
  // 🚚 لوحة تحميل العربية (الداشبورد ولينك المبيعات، زي بعض بالظبط) - the van-load sheet (dashboard and the sales link, identical)
  const [vanFor, setVanFor] = useState<string | null>(null);
  const vanPending = useVanLoadPending(true);
  useVanLoadOpenRequest(setVanFor, true);
  useOnGoHome(() => {
    setOpenRep(null);
    onRestored?.();
    setCancelsFor(undefined);
    setTransfersFor(undefined);
    setVanFor(null);
  });
  const transfers = usePolling<TransfersData>("/api/sales/transfers", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const confirmOf = (repId: string | undefined) => (transfers.data?.transfers ?? []).filter((t) => awaitingConfirm(t) && (repId === undefined || t.repId === repId)).length;
  const cancels = usePolling<CancelRequestsData>("/api/sales/cancel-requests", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const pendingOf = (repId: string | undefined) =>
    (cancels.data?.requests ?? []).filter((r) => r.status === "pending" && (repId === undefined || r.repId === repId)).length;
  useEffect(() => onDetailsChange?.(openRep !== null || cancelsFor !== undefined || transfersFor !== undefined || vanFor !== null), [openRep, cancelsFor, transfersFor, vanFor, onDetailsChange]);
  const closeVan = useCallback(() => setVanFor(null), []);
  const closeTransfers = useCallback(() => setTransfersFor(undefined), []);
  const closeCancels = useCallback(() => setCancelsFor(undefined), []);
  const closeDetails = useCallback(() => {
    setOpenRep(null);
    onRestored?.();
  }, [onRestored]);
  // 🏭 المصنع: لوحة التفاصيل بنفس شكل المندوب (من غير تارجت ولا مديونية) - the factory: the same panel (no target / debt)
  const factory = data?.factory ?? null;
  const factoryRep: RepSales | null = factory
    ? { name: factory.name, van: factory.van, target: 0, monthPackets: factory.packets, products: [], cartons: [], lastDay: null, sellingDays: 0, lastMonthPackets: 0, isTop: false, debt: null }
    : null;
  const detailsRep = openRep ? data?.reps.find((r) => r.name === openRep) ?? (factoryRep?.name === openRep ? factoryRep : undefined) : undefined;

  if (!data) {
    return (
      <div className="h-full bg-card border border-cardBorder rounded-2xl flex flex-col items-center justify-center gap-4">
        <Truck size={56} className="text-brandOrange/60" />
        <OfflineBadge />
      </div>
    );
  }

  const percent = data.totalTarget > 0 ? Math.round((data.totalPackets / data.totalTarget) * 100) : 0;
  // المديونية رصيد لحد النهارده دايماً - the debt is always a balance as of today
  const pastMonth = (month ?? data.month) !== currentMonth();

  return (
    <div className={`h-full min-h-0 flex flex-col gap-4 transition-opacity duration-300 ${stale ? "opacity-50" : ""}`}>
      <SummaryStrip height={sizes.summaryHeight}>
        <div className="p-2 rounded-xl bg-brandOrange/15 text-brandOrange">
          <Truck size={26} />
        </div>
        <p className="text-gray-300 font-semibold text-lg whitespace-nowrap">إجمالي مبيعات المناديب — شهر {monthName(data.month)}</p>
        <p className="whitespace-nowrap" style={{ lineHeight: 1.1 }}>
          <Num value={data.totalPackets} className="font-extrabold text-white" style={{ fontSize: sizes.summaryNumberFontSize }} />
          <span className="text-gray-400 text-lg font-semibold"> من </span>
          <Num value={data.totalTarget} className="font-bold text-gray-300" style={{ fontSize: sizes.summaryNumberFontSize * 0.75 }} />
          <span className="text-gray-400 text-lg font-semibold"> باكت</span>
        </p>
        {data.totalDebt !== null && (
          <p className="whitespace-nowrap text-gray-300 font-semibold text-lg" style={{ lineHeight: 1.1 }}>
            إجمالي المديونية:{" "}
            <Num value={Math.round(data.totalDebt)} className="font-extrabold text-brandOrange" style={{ fontSize: sizes.summaryNumberFontSize * 0.75 }} />
            <span className="text-gray-400"> ج.م</span>
            {pastMonth && <span className="text-gray-500 text-sm font-semibold"> (حتى الآن)</span>}
          </p>
        )}
        <div className="flex-1 min-w-[120px] h-3 rounded-full bg-background border border-cardBorder overflow-hidden">
          <div
            className={`h-full rounded-full ${percent >= 100 ? "bg-statusGreen" : "bg-gradient-to-l from-brandYellow to-brandOrange"}`}
            style={{ width: `${Math.min(100, percent)}%` }}
          />
        </div>
        <Percent
          value={percent}
          className={`font-extrabold ${percent >= 100 ? "text-statusGreen" : "text-brandOrange"}`}
          style={{ fontSize: sizes.summaryNumberFontSize * 0.8 }}
        />
        {/* إجمالي طلبات الإلغاء المستنية - all pending cancel requests */}
        <CancelBadge count={pendingOf(undefined)} onClick={() => setCancelsFor(null)} size={17} />
        <TransfersBadge count={confirmOf(undefined)} onClick={() => setTransfersFor(null)} size={17} />
        {/* 🏭 مبيعات المصنع المباشرة: برّه إجمالي المناديب، والضغط = فواتيرها زي المندوب - outside the reps' total; tap = its invoices */}
        {factory && (
          <button
            type="button"
            onClick={() => setOpenRep(factory.name)}
            className="shrink-0 flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-2 min-[1700px]:px-3 py-1.5 text-start hover:bg-cyan-400/20 transition-colors"
            title={`🏭 المصنع = كل بيع مش من عربيات المناديب${factory.split ? ` — موزعين ${formatNumber(factory.split.distributors)} · عملاء المصنع ${formatNumber(factory.split.factory)} · أخرى ${formatNumber(factory.split.other)}` : ""} — كل بيع الشهر ${formatNumber(data.totalPackets + factory.packets)} باكت`}
          >
            <Factory size={22} className="shrink-0 text-cyan-300" />
            {/* الشاشة الواسعة (1700+): العنوان + باكت + ج.م + فواتير، والأضيق: "المصنع" + الباكت بس (التفاصيل في اللوحة)
                Wide (1700+): title + packets + EGP + invoices; narrower: "المصنع" + packets only (the rest in the panel) */}
            <span className="flex flex-col leading-tight">
              <span className="text-[13px] font-bold text-cyan-200 whitespace-nowrap">
                <span className="hidden min-[1700px]:inline">
                  {factory.split
                    ? `المصنع: موزعين ${formatNumber(factory.split.distributors)} · عملاء المصنع ${formatNumber(factory.split.factory)} · أخرى ${formatNumber(factory.split.other)}`
                    : "مبيعات المصنع"}
                </span>
                <span className="min-[1700px]:hidden">{factory.name}</span>
              </span>
              <span className="whitespace-nowrap text-[15px] font-semibold text-gray-300">
                <Num value={factory.packets} className="font-extrabold text-white text-[18px]" /> باكت
                <span className="hidden min-[1700px]:inline">
                  {" · "}
                  <Num value={Math.round(factory.amount)} className="font-extrabold text-white text-[18px]" /> ج.م ·{" "}
                  <Num value={factory.invoices} className="font-bold text-gray-200" /> فاتورة
                </span>
              </span>
            </span>
          </button>
        )}
        {data.offline && <OfflineBadge />}
      </SummaryStrip>

      {/* 4 كروت 2×2 - 4 equal cards */}
      <div ref={ref} className="flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-4">
        {data.reps.map((rep) => (
          <RepCard
            key={rep.name}
            rep={rep}
            compactSizes={COMPACT_SIZES}
            offline={data.offline}
            sizes={sizes}
            month={month ?? data.month}
            pastMonth={pastMonth}
            onOpen={() => setOpenRep(rep.name)}
            cancelCount={pendingOf(REP_META.get(rep.name)?.id ?? "—")}
            onCancels={() => setCancelsFor(REP_META.get(rep.name)?.id ?? null)}
            transferCount={confirmOf(REP_META.get(rep.name)?.id ?? "—")}
            transferPending={pendingTransferTotal(transfers.data?.transfers, REP_META.get(rep.name)?.id ?? "—")}
            onTransfers={() => setTransfersFor(REP_META.get(rep.name)?.id ?? null)}
            vanCount={vanPending.data?.byRep[REP_META.get(rep.name)?.id ?? "—"] ?? 0}
            onVan={REP_META.get(rep.name)?.id ? () => setVanFor(REP_META.get(rep.name)!.id) : undefined}
          />
        ))}
      </div>

      {detailsRep && <RepDetailsPanel rep={detailsRep} onClose={closeDetails} restore={restore?.rep === detailsRep.name ? restore : undefined} />}
      {vanFor && <VanLoadPanel repId={vanFor} onClose={closeVan} onChanged={() => vanPending.mutate()} />}
      {cancelsFor !== undefined && (
        <CancelRequestsPanel
          data={cancels.data}
          repId={cancelsFor}
          repName={cancelsFor ? dashboardConfig.sales.reps.find((r) => r.id === cancelsFor)?.name : undefined}
          onClose={closeCancels}
          onChanged={() => cancels.mutate()}
        />
      )}
      {transfersFor !== undefined && (
        <TransfersPanel
          data={transfers.data}
          repId={transfersFor}
          repName={transfersFor ? dashboardConfig.sales.reps.find((r) => r.id === transfersFor)?.name : undefined}
          onClose={closeTransfers}
          onChanged={() => transfers.mutate()}
        />
      )}
    </div>
  );
}
