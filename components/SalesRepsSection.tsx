"use client";

import { CalendarDays, Crown, Factory, Truck, X } from "lucide-react";
import { Cell, Pie, PieChart } from "recharts";
import { RepDebtSummary, RepSales, SalesReps } from "@/lib/types";
import { formatDayName, formatNumber, toEnglishDigits } from "@/lib/format";
import { factorySplitText } from "@/lib/factory-split";
import { dashboardConfig } from "@/config/dashboard.config";
import { OfflineBadge } from "./OfflineBadge";
import RepDetailsPanel from "./RepDetailsPanel";
import type { RepPanelPlace } from "@/lib/customer-link";
import RepAvatar from "./RepAvatar";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { monthName, Num, Percent, noSideOverflow, ProductChips, SummaryStrip, useCompactRows, useFitLevel } from "./SalesCommon";
import { useViewportFit } from "@/lib/useViewportFit";
import { currentMonth } from "@/lib/month";
import { usePolling } from "@/lib/usePolling";
import CancelRequestsPanel, { CancelBadge, type CancelRequestsData } from "./CancelRequestsPanel";
import TransfersPanel, { awaitingConfirm, pendingTransferTotal, TransfersBadge, type TransfersData } from "./TransfersPanel";
import { useOnGoHome } from "@/lib/go-home";
import { useVanLoadOpenRequest, useVanLoadPending } from "@/lib/van-load-alerts";
import VanLoadPanel from "./VanLoadPanel";
import CollectionsPanel, { type CollectionsSummary } from "./CollectionsPanel";
import ExpensesPanel from "./ExpensesPanel";
import AddonsPanel, { AddonsChip, type AddonsData } from "./AddonsPanel";
import CommissionTable from "./CommissionTable";
import { DAYS_ALL, RepLedgerSheet, SettleSheet, TreasuryBox, useCanSettle, type TreasuriesData } from "./RepTreasuries";
import { TasweyaBox, TasweyaSheet } from "./TasweyaSheet";
import { RepCashSheet } from "./WalletInbox";
import { DEBT_REVIEW, DebtReviewButton, DebtReviewSheet } from "./DebtReview";
import { useCanMoney } from "@/lib/share-context";
import { commissionOf, commissionStartText, rateText, type Commission } from "@/lib/commission";

const jsonFetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const { compact: COMPACT, tight: TIGHT, mini: MINI, ...NORMAL } = dashboardConfig.sizes.salesPage;
type Sizes = typeof NORMAL;
// درجات مقاس الكارت: 0 = التلفزيون، 1 = لابتوب، 2 و3 = لسه مش مكفي - the card's size steps: 0 TV, 1 laptop, 2 and 3 when that still doesn't fit
// 🔎 درجات بين اللابتوب والتلفزيون (ملء الشاشة / شباك كبير): الخط بيكبر لحد مقاسات التلفزيون بالتدريج، والمسافات والدايرة
// الأساسية زي اللابتوب (الدايرة بتكبر بعد كده في المساحة اللي فاضلة). الكارت بياخد أكبر درجة بتكفي = بيكبر مع الشاشة من غير ما
// حاجة تركب على حاجة (زي clamp(لابتوب، المساحة، تلفزيون) بس بيتقاس من المساحة الحقيقية)
// Steps between laptop and TV (fullscreen / big windows): text grows gradually up to the TV sizes, gaps and the base ring
// stay as on the laptop (the ring then grows into what is left). A card takes the biggest step that fits = it scales with
// the screen without overlap (like clamp(laptop, room, TV), measured from the real room)
const LAPTOP: Sizes = { ...NORMAL, ...COMPACT };
// 🟢 أكبر مقاس للدايرة وهي بتكبر في المساحة الفاضية (ملء الشاشة) - the largest the ring grows into free room (fullscreen)
const RING_MAX = 110;
const KEEP = new Set<keyof Sizes>(["cardGap", "debtBoxGap", "donutSize", "donutThickness", "donutPercentFontSize", "donutLabelFontSize"]);
const between = (t: number): Sizes => {
  const out = { ...LAPTOP } as Record<string, unknown>;
  for (const k of Object.keys(COMPACT) as (keyof Sizes)[]) {
    if (KEEP.has(k)) continue;
    const a = LAPTOP[k] as number;
    const b = NORMAL[k] as number;
    out[k] = Math.round((a + (b - a) * t) * 2) / 2;
  }
  // الدايرة 104 في الدرجات دي (بتكبر لحد RING_MAX في المساحة الفاضية)، ورقم مبيعات الشهر أكبر من التلفزيون شوية (لحد 68)
  // عشان يبقى قد الدايرة في التقل - the ring is 104 on these steps (it grows up to RING_MAX into free room), and the month
  // number a bit bigger than the TV's (up to 68) so it carries the ring's visual weight
  out.donutSize = 104;
  out.donutThickness = 12;
  out.donutPercentFontSize = 29; // النسبة جوه الدايرة أكبر شوية (الدايرة نفسها زي ما هي) - the % a bit bigger (the ring itself unchanged)
  out.donutLabelFontSize = 11;
  out.monthNumberFontSize = Math.round((LAPTOP.monthNumberFontSize + (68 - LAPTOP.monthNumberFontSize) * t) * 2) / 2;
  out.lastDayNumberFontSize = Math.min(out.lastDayNumberFontSize as number, 28);
  return out as Sizes;
};
// نفس اللابتوب بدايرة أساسها أصغر (بتكبر تاني في المساحة الفاضية): الدايرة هي أطول حاجة في الصف، فده بيخلي الكلام على مقاسه
// قبل ما الخط يصغر - the laptop step with a smaller base ring (it still grows into free room): the ring is the tallest thing
// in its row, so this keeps the text at its size before the font shrinks
const LAPTOP_RING: Sizes = { ...LAPTOP, cardGap: 5, donutSize: 72, donutThickness: 9, donutPercentFontSize: 19, donutLabelFontSize: 9 };
const CARD_SIZES: Sizes[] = [NORMAL, between(1), between(0.75), between(0.5), between(0.25), LAPTOP, LAPTOP_RING, { ...LAPTOP, ...TIGHT }, { ...LAPTOP, ...TIGHT, ...MINI }];
const LAPTOP_LEVEL = CARD_SIZES.indexOf(LAPTOP);
// 🖥️ درجات ملء الشاشة / الشباك الكبير: "مبيعات الشهر" ورقمها و"باكت" أكبر بشوية وسطر العنوان أقل ارتفاع، فالبلوك على قد الدايرة
// (104) وفي نصها بالطول — الدايرة نفسها بنفس مقاسها ومكانها
// The fullscreen / big-window steps: "مبيعات الشهر", its number and "باكت" a bit bigger and the label line shorter, so the
// block stays the ring's height (104) and centred on it — the ring keeps its size and place
const BIG_STEPS = new Set<Sizes>(CARD_SIZES.slice(1, LAPTOP_LEVEL));
const BIG_LABEL = 1.16;
const BIG_NUMBER = 1.12;
const SMALL_LEVEL = CARD_SIZES.indexOf(LAPTOP_RING) + 1; // tight وبعدها - tight and below
// كل حاجة في الكارت واخدة مكانها (بالطول وبالعرض)؟ - does everything in the card have its room (height and width)?
// على اللابتوب (أقل من SAME_SIZE_BELOW عرض) الـ 4 كروت بياخدوا نفس الدرجة، والتلفزيون كل كارت لوحده (رقم كبير ميصغرش عشان شارة في كارت تاني)
// On laptops (narrower than SAME_SIZE_BELOW) all 4 cards share one step; on the TV each card is on its own (a badge on one card never shrinks another's big number)
const SAME_SIZE_BELOW = 1600;
const allCardsFit = (grid: HTMLElement) => window.innerWidth >= SAME_SIZE_BELOW || (Array.from(grid.children) as HTMLElement[]).every(cardFits);
// صفوف الشبكة على قد المحتوى على الأقل (minmax(min-content, 1fr)): عمر الكارت ما بيتعصر فوق بعضه. فالمقاس "بيكفي" لما طول
// المحتوى الطبيعي ≤ المساحة اللي الصف واخدها فعلا من الشاشة (لو آخر درجة ومكفتش: الشبكة بتسكرول شوية بدل ما حاجة تركب على حاجة)
// Grid rows are at least as tall as their content (minmax(min-content, 1fr)): a card is never squeezed into itself. So a
// step "fits" when the natural content height ≤ the room the row really gets on screen (if the last step still doesn't
// fit, the grid scrolls a little instead of anything overlapping)
function naturalHeight(card: HTMLElement): number {
  const cs = getComputedStyle(card);
  // غلاف display: contents مالوش طول: ولاده هم اللي بيتحسبوا - a display: contents wrapper has no box: its children count
  const kids = (Array.from(card.children) as HTMLElement[]).flatMap((kid) => (getComputedStyle(kid).display === "contents" ? (Array.from(kid.children) as HTMLElement[]) : [kid]));
  const gap = parseFloat(cs.rowGap) || 0;
  const body = kids.reduce((sum, kid) => {
    if (kid.dataset.fitMiddle === undefined) return sum + kid.offsetHeight;
    const parts = Array.from(kid.children) as HTMLElement[];
    return sum + (kid.dataset.fitMiddle === "column" ? parts.reduce((s, c) => s + c.offsetHeight + 8, 0) : Math.max(0, ...parts.map((c) => c.offsetHeight)));
  }, 0);
  return body + gap * Math.max(0, kids.length - 1) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
}
// سطر الاسم نزل سطر تاني؟ - did the name row wrap to a second line?
function headWraps(head: HTMLElement): boolean {
  const kids = Array.from(head.children) as HTMLElement[];
  return kids.length > 1 && kids.some((k) => k.offsetTop > kids[0].offsetTop + kids[0].offsetHeight / 2);
}
function cardFits(card: HTMLElement): boolean {
  const grid = card.parentElement;
  // الشارات بالكلام لفّت في الدرجة دي: بنسجل العرض عشان الكارت يحولها أيقونات ويتقاس من تاني من فوق
  // The labelled chips wrapped at this step: note the width so the card turns them into icons and measures again from the top
  const head = card.querySelector<HTMLElement>('[data-head="labels"]');
  if (head && headWraps(head)) card.dataset.headWrap = String(head.clientWidth);
  if (grid && naturalHeight(card) > (grid.clientHeight - (parseFloat(getComputedStyle(grid).rowGap) || 0)) / 2 + 1) return false;
  const middle = card.querySelector<HTMLElement>("[data-fit-middle]");
  if (middle && !noSideOverflow(middle)) return false;
  return Array.from(card.querySelectorAll("[data-fit-line], [data-fit-line] > *")).every(noSideOverflow);
}

// دايرة نسبة التارجت (نفس شكل دونت الحضور): برتقاني تحت التارجت، أخضر ولامع لو وصل، والنسبة الحقيقية في النص
// Target ring (same style as the attendance donut): orange below target, glowing green at 100%+, the real % in the middle
// size: الدايرة بتكبر مع الكارت (المساحة الفاضية في صف النص)، والسُمك والنسبة بنفس النسبة - the ring grows with the card
// (the free height of the middle row); thickness and the % scale with it
function TargetRing({ percent, reached, sizes, size: grown }: { percent: number; reached: boolean; sizes: Sizes; size?: number }) {
  const size = Math.max(sizes.donutSize, Math.round(grown ?? 0));
  const k = size / sizes.donutSize;
  const outerRadius = size / 2 - 2;
  const innerRadius = outerRadius - sizes.donutThickness * k;
  const filled = Math.min(100, Math.max(0, percent));
  const color = reached ? "#22C55E" : "#FF7A00";
  const chartData = [
    { value: filled, color },
    { value: 100 - filled, color: "#232B40" },
  ].filter((part) => part.value > 0);
  return (
    <div
      data-ring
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
          style={{ fontSize: Math.round(sizes.donutPercentFontSize * k) }}
        />
        {/* أصغر دايرة: النسبة بس - the smallest ring: the % only */}
        {sizes.donutLabelFontSize > 0 && (
          <span className="text-gray-400 whitespace-nowrap leading-tight" style={{ fontSize: Math.round(sizes.donutLabelFontSize * k) }}>
            من التارجت
          </span>
        )}
      </div>
    </div>
  );
}

// المديونية برّه (نفس شكل خانة آخر يوم بيع): أخضر لو صفر، برتقاني لو فيه، أحمر لو فيه فاتورة أقدم من debtWarningDays
// Outstanding debt (same style as the last selling day box): green at 0, orange above, red past debtWarningDays
// 💵 الضغط على الخانة = لوحة المديونية (وفيها «💵 التحصيلات») - a click on the box = the debt sheet (with «💵 التحصيلات»)
function DebtBox({ debt, sizes, asOfNow, transfer = 0, onOpen }: { debt: RepDebtSummary | null; sizes: Sizes; asOfNow?: boolean; transfer?: number; onOpen?: () => void }) {
  const color = !debt ? "text-gray-500" : debt.amount <= 0 ? "text-statusGreen" : debt.overdue ? "text-statusRed" : "text-brandOrange";
  return (
    // سطر واحد عشان الكارت ميطولش ويخبط في سطر التارجت - one line so the card row never grows into the target line
    <div
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={
        onOpen
          ? (e) => {
              e.stopPropagation();
              onOpen();
            }
          : undefined
      }
      onKeyDown={onOpen ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), e.stopPropagation(), onOpen()) : undefined}
      title={onOpen ? "المديونية والتحصيلات" : undefined}
      className={`shrink-0 flex items-center gap-1.5 rounded-xl border border-cardBorder bg-background/70 px-3 whitespace-nowrap leading-[1.6] ${onOpen ? "cursor-pointer transition-colors hover:border-brandOrange/60 hover:bg-brandOrange/10" : ""}`}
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

// 💵 صف التحصيلات (ظاهر دايما حتى لو صفر) جنب خزنة المندوب: الشهر (العدد) · النهارده — الصف كله زرار بيفتح التفاصيل (‹)
// The collections row (always shown, even at 0) next to the rep's box: this month (count) · today — the whole row is a button that opens the details (‹)
type CollectedSum = { month: number; monthCount: number; today: number; todayCount: number; pending?: number; pendingCount?: number };
// 💸 نفس الصف للمصروفات (expense) بلون تاني - the same row for the expenses (expense), another color
// compact (أصغر درجة): من غير "ج.م" والعدد عشان ياخد جنب العمولة في نفس السطر - the smallest step: no "ج.م" / count, so it fits beside the commission
function CollectionsBox({ sum, fontSize, numberSize, onDetails, expense = false, compact = false }: { sum: CollectedSum | null; fontSize: number; numberSize: number; onDetails: () => void; expense?: boolean; compact?: boolean }) {
  const v = (n: number | undefined) => (sum ? <Num value={Math.round(n ?? 0)} className={`font-numbers font-extrabold ${expense ? "text-statusAmber" : "text-statusGreen"}`} style={{ fontSize: numberSize }} /> : <span className="text-gray-500">—</span>);
  return (
    <button
      type="button"
      data-fit-line
      onClick={(e) => {
        e.stopPropagation();
        onDetails();
      }}
      className={`group shrink-0 flex items-center gap-2 rounded-xl border px-3 whitespace-nowrap leading-[1.6] text-start cursor-pointer transition-colors active:scale-[0.99] ${expense ? "border-statusAmber/40 bg-statusAmber/[0.06] hover:border-statusAmber/70 hover:bg-statusAmber/[0.12]" : "border-statusGreen/40 bg-statusGreen/[0.06] hover:border-statusGreen/70 hover:bg-statusGreen/[0.12]"}`}
      style={{ fontSize }}
      title={
        expense
          ? `💸 مصروفات المندوب (نقدي من خزنته: بنزين / غسيل / صيانة / ركنة …)${sum ? ` — الشهر ${Math.round(sum.month).toLocaleString("en-US")} ج.م (${sum.monthCount}) · النهارده ${Math.round(sum.today).toLocaleString("en-US")} ج.م` : ""}`
          : "💵 التحصيلات (فلوس على مديونية العملاء من غير بيع) — اضغط للتفاصيل"
      }
    >
      <span className="text-gray-400 font-semibold">{expense ? "💸 مصروفات:" : "💵 التحصيلات:"}</span>
      {compact ? (
        <span style={{ lineHeight: 1.3 }}>
          <span className="text-gray-400">الشهر </span>
          {v(sum?.month)}
          <span className="text-gray-500"> · </span>
          <span className="text-gray-400">النهارده </span>
          {v(sum?.today)}
        </span>
      ) : (
        <span style={{ lineHeight: 1.3 }}>
          <span className="text-gray-400">الشهر </span>
          {v(sum?.month)} <span className="text-gray-400">ج.م ({sum ? <Num value={sum.monthCount} className="font-bold text-gray-200" /> : "—"})</span>
          <span className="text-gray-500"> · </span>
          <span className="text-gray-400">النهارده </span>
          {v(sum?.today)} <span className="text-gray-400">ج.م</span>
        </span>
      )}
      <span aria-hidden className="ms-auto ps-1 shrink-0 font-extrabold text-gray-500 group-hover:text-white">‹</span>
    </button>
  );
}

// id ولون كل مندوب (للصورة) بالاسم - each rep's id and color (for the photo), by name
const REP_META = new Map(
  dashboardConfig.sales.reps.map((r) => [r.name, { id: r.id, color: dashboardConfig.customers.repColors[r.id] ?? "#FF7A00" }])
);

// كارت مندوب - one rep's card
// 🚚 "حمّل العربية" + شارة حمرا بعدد طلبات المندوب المستنية - the load button + a red badge with his pending requests
function VanLoadButton({ count, onClick, size, short }: { count: number; onClick: () => void; size: number; short?: boolean }) {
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
      🚚 <span className={short ? "sr-only" : ""}>حمّل العربية</span>
      {count > 0 && (
        <span dir="ltr" className="absolute -top-2 -end-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[13px] font-extrabold leading-none text-white ring-2 ring-card">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </button>
  );
}

// 💰 العمولة: المبلغ + سعر الشريحة + "باقي X باكت وتوصل <السعر الجاي>". الضغط = جدول الشرايح
// The commission: amount + the tier rate + "X packets left to <next rate>". A click = the tiers table
function CommissionBox({ c, sizes, onOpen }: { c: Commission; sizes: Sizes; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-fit-line
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="group shrink-0 flex items-center gap-2 rounded-xl border border-brandYellow/40 bg-brandYellow/[0.06] px-3 whitespace-nowrap leading-[1.6] text-start cursor-pointer hover:border-brandYellow/70 hover:bg-brandYellow/10 active:scale-[0.99] transition-colors"
      style={{ fontSize: sizes.infoFontSize }}
      title="💰 العمولة — اضغط لجدول الشرايح"
    >
      <span className="text-gray-400 font-semibold">💰 العمولة:</span>
      <span style={{ lineHeight: 1.3 }}>
        <Num value={Math.round(c.amount)} className="font-extrabold text-brandYellow" style={{ fontSize: sizes.debtNumberFontSize }} />{" "}
        <span className="text-gray-400">ج.م</span>
      </span>
      {c.started ? (
        <>
          <span className="text-gray-300 font-semibold">
            · <span className="font-numbers font-bold text-white">{rateText(c.rate)}</span> ج/باكت
          </span>
          <span className="ms-auto ps-1 text-gray-400 truncate">
            {c.next ? (
              <>
                باقي <Num value={c.next.left} className="text-brandOrange font-bold" /> باكت وتوصل <span className="font-numbers font-bold text-gray-200">{rateText(c.next.rate)}</span>
              </>
            ) : (
              <span className="text-statusGreen font-bold">🔥 أعلى شريحة</span>
            )}
          </span>
        </>
      ) : (
        <span className="ms-auto ps-1 text-statusAmber font-semibold">تبدأ من {commissionStartText()}</span>
      )}
      <span aria-hidden className="ms-1 shrink-0 font-extrabold text-gray-500 group-hover:text-white">‹</span>
    </button>
  );
}

function RepCard({ mobile = false, rep, offline, baseLevel, month, pastMonth, onOpen, onDebt, collected, onCollected, spent, onSpent, cancelCount, onCancels, transferCount, transferPending, onTransfers, vanCount, onVan, onCommission, treasury, onSettle, onTreasury, onCash, tasweya, onTasweya, reviewCount = 0, onReview }: { mobile?: boolean; rep: RepSales; offline: boolean; baseLevel: number; month: string; pastMonth: boolean; onOpen: () => void; onCommission: () => void; treasury?: { balance: number | null; openDays?: { count: number; total: number } | null }; tasweya?: number | null; onTasweya?: () => void; reviewCount?: number; onReview?: () => void; onSettle?: () => void; onTreasury?: () => void; onCash?: () => void; onDebt?: () => void; collected?: CollectedSum | null; onCollected?: () => void; spent?: CollectedSum | null; onSpent?: () => void; cancelCount: number; onCancels: () => void; transferCount: number; transferPending: number; onTransfers: () => void; vanCount: number; onVan?: () => void }) {
  const percent = rep.target > 0 ? Math.round((rep.monthPackets / rep.target) * 100) : 0;
  const reached = rep.target > 0 && rep.monthPackets >= rep.target;
  // الكارت بياخد أكبر مقاسات بتكفي من غير ما حاجة تركب على حاجة (لابتوب، شباك مش ملء الشاشة، شارات كتير)
  // The card takes the biggest sizes at which nothing overlaps (laptops, a windowed browser, many badges)
  const [narrow, setNarrow] = useState(false); // 💸 (تحت) - see below
  // 🏷️ الشارات بقت أيقونات (تحت): الكارت بيتقاس من تاني من أكبر درجة - the chips became icons (below): the card is measured again from the top step
  const [iconsAt, setIconsAt] = useState<number | null>(null);
  const sig = `${JSON.stringify(rep)}|${cancelCount}|${transferCount}|${transferPending}|${vanCount}|${offline}|${pastMonth}|${JSON.stringify(collected ?? null)}|${JSON.stringify(spent ?? null)}|${treasury?.balance ?? ""}|${tasweya ?? ""}|${reviewCount}|${narrow}|${iconsAt !== null}`;
  const fitted = useFitLevel(CARD_SIZES.length, sig, cardFits, baseLevel);
  const cardRef = fitted.ref;
  // 📱 موبايل / تابلت: الكارت طوله على قد محتواه، فدرجة ثابتة مقروءة (مفيش تصغير) - phone / tablet: the card grows with its
  // content, so one fixed readable step (no shrinking)
  const level = mobile ? LAPTOP_LEVEL : fitted.level;
  const sizes = CARD_SIZES[level];
  const big = BIG_STEPS.has(sizes);
  const small = level >= SMALL_LEVEL;
  // آخر يوم بيع في سطر واحد (زي الدرجات الصغيرة) من درجة الدايرة الأصغر - the last selling day on one line (as on the small steps) from the smaller-ring step
  const oneLineDay = level >= SMALL_LEVEL - 1;
  // أصغر درجة (لابتوب قصير): الشارات أيقونة + رقم (الاسم كامل في التلميح) عشان سطر الشارات ميبقاش سطرين، ومسافة الكارت أقل
  // The smallest step (short laptop): badges as icon + number (full text in the tooltip) so the badge row stays one line; tighter padding
  const mini = level >= CARD_SIZES.length - 1;
  // 💸 أصغر درجة: لو العمولة والخزنة مش واخدين سطر واحد (كارت ضيق)، المصروفات المختصرة بتاخد جنب العمولة؛ غير كده بتيجي في الآخر جنب
  // التحصيلات. بيتقاس من عرض الكارت - the smallest step: on a narrow card (commission + cash box can't share a line) the compact
  // expenses sit beside the commission; otherwise last, beside the collections. Measured from the card's width
  const [cardEl, setCardEl] = useState<HTMLElement | null>(null);
  const cardRefs = useCallback(
    (el: HTMLElement | null) => {
      cardRef(el);
      setCardEl(el);
    },
    [cardRef]
  );
  useEffect(() => {
    if (!cardEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setNarrow(cardEl.clientWidth < 700));
    ro.observe(cardEl);
    return () => ro.disconnect();
  }, [cardEl]);
  // 🏷️ سطر الاسم: لو الشارات بالكلام هتنزل سطر تاني، بتبقى أيقونة بس (الاسم في التلميح). بنفتكر العرض اللي حصل عنده اللف
  // عشان الكلام يرجع بس لما الكارت يوسع فعلا (من غير رعشة) - the name row: if the labelled chips would wrap to a second
  // line they become icons (the name in the tooltip). The width where it wrapped is remembered so labels come back only
  // when the card really gets wider (no flicker)
  const [headEl, setHeadEl] = useState<HTMLDivElement | null>(null);
  const iconsOnly = iconsAt !== null;
  useLayoutEffect(() => {
    if (!headEl) return;
    const card = headEl.closest<HTMLElement>("[data-rep-grid] > *");
    const check = () => {
      const w = headEl.clientWidth;
      // لفّت هنا أو في درجة أكبر اتجربت قبل كده - it wraps here, or did at a bigger step tried earlier
      const noted = card?.dataset.headWrap;
      if (card) delete card.dataset.headWrap;
      const wrapped = headWraps(headEl) || noted !== undefined;
      setIconsAt((at) => (at === null ? (wrapped ? Math.max(w, Number(noted) || 0) : null) : w > at + 24 ? null : at));
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(headEl);
    return () => ro.disconnect();
  }, [headEl, level, sig]);
  // 💼 الخزنة + 🧾 التسوية: في سطر واحد لو فيه مكان، وإلا التسوية تحت - the box + the تسوية: one line when there is room, else below
  const boxRow = () =>
    treasury && (
      <div className="shrink-0 flex flex-wrap gap-x-2 [&>*]:grow" style={{ rowGap: sizes.cardGap }}>
        <TreasuryBox balance={treasury.balance} openDays={treasury.openDays} pending={spent?.pending} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onSettle={onSettle} onDetails={onTreasury} onCash={onCash} cashLabel={!small && !narrow} />
        {onTasweya && tasweya !== undefined && <TasweyaBox balance={tasweya} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onTasweya} />}
      </div>
    );
  // ⚠️ مديونيات مش في الكشف: بيختفي لما كل السطور تتراجع - debts not on the sheet: gone once every line is handled
  const reviewBox = () => onReview && reviewCount > 0 && <DebtReviewButton count={reviewCount} fontSize={sizes.infoFontSize} short={mini && narrow && !mobile} onOpen={onReview} />;
  const spentBox = (compact: boolean) => onSpent && spent !== undefined && <CollectionsBox expense compact={compact} sum={spent} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onSpent} />;
  const remaining = Math.max(0, rep.target - rep.monthPackets);
  const empty = rep.lastDay === null && rep.monthPackets === 0;
  const pill = "shrink-0 flex items-center gap-1.5 rounded-full border px-3 font-semibold leading-[1.75]";
  const commission = commissionOf(rep.monthPackets, month);
  // ⭕ الدايرة بتكبر مع الكارت (لحد 130 بكسل) في المساحة الفاضية بس (طول صف النص، والعرض اللي رقم الشهر مش محتاجه)، وبعد ما
  // درجة المقاس تستقر: وقت اختيار الدرجة بتبقى بمقاسها العادي، فعمرها ما تخلّي الكارت ينزل درجة. ولو الشبكة بتسكرول: مقاسها العادي
  // ⭕ The ring grows with the card (up to 130 px) into free room only (the middle row's height, and the width the month
  // number doesn't need), after the size step settles: while the step is chosen it is at its normal size, so it never
  // pushes the card down a step. When the grid scrolls: its normal size
  const [middleEl, setMiddleEl] = useState<HTMLDivElement | null>(null);
  const [ring, setRing] = useState<{ level: number; size?: number }>({ level: -1 });
  useEffect(() => {
    if (!middleEl) return;
    const measure = () => {
      const grid = middleEl.closest<HTMLElement>("[data-rep-grid]");
      const ringEl = middleEl.querySelector<HTMLElement>("[data-ring]");
      const text = middleEl.firstElementChild as HTMLElement | null;
      if (!ringEl || !text || (grid && grid.scrollHeight > grid.clientHeight + 1)) return setRing({ level });
      // عرض الكلام الفعلي (الفقرات block بتاخد العرض كله، فـ scrollWidth بتاعها = عرض الخانة) - the real text width
      // (block paragraphs take the full width, so their scrollWidth = the box width)
      const range = document.createRange();
      const need = Math.max(
        0,
        ...(Array.from(text.children) as HTMLElement[]).map((c) => {
          range.selectNodeContents(c);
          return Math.ceil(range.getBoundingClientRect().width);
        })
      );
      const byWidth = ringEl.offsetWidth + text.clientWidth - need - 8;
      const size = Math.min(RING_MAX, middleEl.clientHeight - 4, byWidth);
      setRing({ level, size: size >= Math.max(96, sizes.donutSize + 4) ? Math.floor(size) : undefined });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(middleEl);
    return () => observer.disconnect();
  }, [middleEl, level, sizes.donutSize]);
  const ringSize = ring.level === level ? ring.size : undefined;

  return (
    // الضغط على الكارت (أو الاسم أو العربية) يفتح التفاصيل - clicking the card (name / van included) opens the details
    <div
      ref={cardRefs}
      onClick={onOpen}
      className={`cursor-pointer bg-card border rounded-2xl ${mini ? "px-3 py-2" : "p-4"} h-full min-h-0 flex flex-col overflow-hidden ${
        reached ? "border-statusGreen/60 shadow-[0_0_22px_rgba(34,197,94,0.25)]" : "border-cardBorder"
      }`}
      style={{ gap: sizes.cardGap }}
    >
      {/* الاسم والعربية والترتيب. لو الشارات مش واخدة في سطر بتنزل سطر تاني جوه الكارت (عمرها ما تطلع برّه)
          Name, van and rank. When the badges don't fit on one line they wrap to a second line inside the card (never outside) */}
      <div ref={setHeadEl} data-fit-line data-head={iconsOnly ? "icons" : "labels"} className={`shrink-0 flex flex-wrap items-center min-w-0 ${small ? "gap-x-2 gap-y-1" : "gap-x-3 gap-y-2"}`}>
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
            🏷️ {!mini && !iconsOnly && "خصومات "}<Num value={Math.round(rep.monthDiscount ?? 0)} className="font-bold" />{!mini && " ج.م"}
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
          <CancelBadge count={cancelCount} onClick={onCancels} size={sizes.vanFontSize} short={small || iconsOnly} />
          {/* 💸 تحويلات آجلة المندوب قال وصلت - later transfers the rep reported as received */}
          <TransfersBadge count={transferCount} onClick={onTransfers} size={sizes.vanFontSize} short={small || iconsOnly} />
          {onVan && <VanLoadButton count={vanCount} onClick={onVan} size={sizes.vanFontSize} short={mini || iconsOnly} />}
          {reached && (
            <span
              className={`${pill} font-bold border-statusGreen/70 bg-statusGreen/20 text-statusGreen shadow-[0_0_14px_rgba(34,197,94,0.55)] animate-pulse-dot`}
              style={{ fontSize: sizes.vanFontSize + 1 }}
              title="وصل للتارجت"
            >
              ✅{!mini && !iconsOnly && " وصل للتارجت"}
            </span>
          )}
          {offline && <OfflineBadge />}
        </div>
      </div>

      {empty ? (
        // لسه مفيش بيع (الشهر الحالي) أو الشهر المختار فاضي - no sales yet (current month) or the picked month is empty
        <div data-fit-middle="column" className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-cardBorder">
          <p className="text-gray-300 font-bold leading-[1.75]" style={{ fontSize: sizes.lastDayNumberFontSize + 4 }}>
            {month === currentMonth() ? "لسه مفيش بيع الشهر ده" : `مفيش بيع في ${monthName(month)}`}
          </p>
          <p className="text-gray-500" style={{ fontSize: sizes.infoFontSize }}>
            الشهر اللي فات: <Num value={rep.lastMonthPackets} className="text-gray-300 font-bold" /> باكت
          </p>
          <DebtBox debt={rep.debt} sizes={sizes} asOfNow={pastMonth} transfer={transferPending} onOpen={onDebt} />
          <CommissionBox c={commission} sizes={sizes} onOpen={onCommission} />
          {reviewBox()}
          {boxRow()}
          {/* 💵 التحصيلات: الشهر · النهارده (الصف كله بيفتح التفاصيل) - collections: month · today (the whole row opens the details) */}
          {onCollected && collected !== undefined && <CollectionsBox sum={collected} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onCollected} />}
          {/* 💸 مصروفات: الشهر · النهارده (الصف كله بيفتح التفاصيل) - expenses: month · today (the whole row opens the details) */}
          {onSpent && spent !== undefined && <CollectionsBox expense sum={spent} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onSpent} />}
        </div>
      ) : (
        <>
          {/* مبيعات الشهر ودايرة التارجت وآخر يوم بيع - month packets, target ring and the last selling day */}
          <div ref={setMiddleEl} data-fit-middle="row" className={`flex-1 min-h-0 flex items-center ${mobile ? "flex-wrap gap-y-3" : ""} ${small ? "gap-3" : "gap-4"}`}>
            <div data-fit-line className="flex-1 min-w-0">
              <p className="text-gray-400 font-semibold whitespace-nowrap" style={{ fontSize: big ? Math.round(sizes.labelFontSize * BIG_LABEL) : sizes.labelFontSize, lineHeight: big ? 1.2 : 1.5 }}>
                مبيعات الشهر
              </p>
              <p className="whitespace-nowrap" style={{ lineHeight: big ? 1.05 : 1.1 }}>
                <Num
                  value={rep.monthPackets}
                  className={`font-extrabold ${reached ? "text-statusGreen" : "text-white"}`}
                  style={{ fontSize: big ? Math.round(sizes.monthNumberFontSize * BIG_NUMBER) : sizes.monthNumberFontSize }}
                />{" "}
                <span className="text-gray-400 font-semibold" style={{ fontSize: big ? Math.round((sizes.labelFontSize + 2) * BIG_LABEL) : sizes.labelFontSize + 2 }}>
                  باكت
                </span>
              </p>
            </div>
            <TargetRing percent={percent} reached={reached} sizes={sizes} size={ringSize} />
            {/* آخر يوم بيع وتحته المديونية برّه - the last selling day, with the outstanding debt under it */}
            <div className={`shrink-0 flex flex-col ${mobile ? "basis-full" : ""}`} style={{ gap: sizes.debtBoxGap }}>
              <div
                className={`shrink-0 rounded-xl border border-cardBorder bg-background/70 px-3 ${oneLineDay || mobile ? "flex items-center justify-between gap-3" : "py-1"}`}
                style={{ fontSize: sizes.infoFontSize }}
              >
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
              <DebtBox debt={rep.debt} sizes={sizes} asOfNow={pastMonth} transfer={transferPending} onOpen={onDebt} />
            </div>
          </div>

          {/* التارجت - target progress */}
          <div className="shrink-0 flex flex-col gap-1">
            <div data-fit-line className="flex items-center gap-2 whitespace-nowrap leading-[1.5]" style={{ fontSize: sizes.infoFontSize }}>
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

          {/* أصغر درجة: العمولة والخزنة والتحصيلات بيلفّوا (اللي ياخد جنب اللي قبله في نفس السطر)، بنفس الترتيب
              The smallest step: commission, cash box and collections wrap (one sits beside the previous when it fits), same order */}
          <div className={mini ? "shrink-0 flex flex-wrap gap-x-2 [&>*]:grow" : "contents"} style={mini ? { rowGap: sizes.cardGap } : undefined}>
            <CommissionBox c={commission} sizes={sizes} onOpen={onCommission} />
            {/* 💸 أصغر درجة: المصروفات مختصرة جنب العمولة في نفس السطر - the smallest step: expenses, compact, beside the commission */}
            {mini && narrow && spentBox(true)}
            {/* 💼 خزنة المندوب (رصيد لايف) - the rep's cash box (live balance) */}
            {/* أصغر درجة وضيق: الخزنة و🧾 (مختصرة) والتحصيلات (مختصرة) جنب بعض زي الأول - the smallest narrow step: the box, 🧾
                (compact) and collections (compact) side by side as before */}
            {mini && narrow ? (
              <>
                {treasury && <TreasuryBox balance={treasury.balance} openDays={treasury.openDays} pending={spent?.pending} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onSettle={onSettle} onDetails={onTreasury} onCash={onCash} />}
                {treasury && onTasweya && tasweya !== undefined && <TasweyaBox compact balance={tasweya} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onTasweya} />}
              </>
            ) : (
              boxRow()
            )}
            {/* 💵 التحصيلات + 💸 المصروفات: في سطر واحد لو فيه مكان (من غير ما الكارت يطول)، وإلا كل واحدة في سطر
                Collections + expenses: one line when there is room (the card doesn't grow), else one each */}
            {mini && reviewBox()}
            {mini && narrow ? (
              onCollected && collected !== undefined && <CollectionsBox compact sum={collected} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onCollected} />
            ) : (
              <div className="shrink-0 flex flex-wrap gap-x-2 [&>*]:grow" style={{ rowGap: sizes.cardGap }}>
                {onCollected && collected !== undefined && <CollectionsBox sum={collected} fontSize={sizes.infoFontSize} numberSize={sizes.debtNumberFontSize} onDetails={onCollected} />}
                {spentBox(mini)}
                {!mini && reviewBox()}
              </div>
            )}
          </div>

          {/* المنتجات: صف العادي بالباكت وتحته صف الكراتين بعددها - per product: regular row (packets), then cartons (count) */}
          <div className={`shrink-0 flex flex-col ${small ? "gap-1" : "gap-1.5"}`}>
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
  const { ref, sizes } = useCompactRows<Sizes>(NORMAL, COMPACT, NORMAL.compactBelowCardHeight);
  // اللوحة بتتفتح بالضغط بس - the panel opens only on click
  const [openRep, setOpenRep] = useState<string | null>(restore?.rep ?? null);
  // 💵 من خانة المديونية: اللوحة بتفتح على تاب المديونية - from the debt box: the panel opens on the debt tab
  const [openTab, setOpenTab] = useState<"days" | "debt" | undefined>(undefined);
  const [collectionsFor, setCollectionsFor] = useState<string | null>(null);
  const [expensesFor, setExpensesFor] = useState<string | null>(null); // 💸 مصروفات مندوب - a rep's expenses
  // 🗑️ طلبات الإلغاء: undefined = مقفولة، null = كل المناديب، id = مندوب واحد - cancel requests: closed / all / one rep
  const [cancelsFor, setCancelsFor] = useState<string | null | undefined>(undefined);
  // 💸 التحويلات الآجلة: نفس الفكرة - later transfers: same idea
  const [transfersFor, setTransfersFor] = useState<string | null | undefined>(undefined);
  // 🚚 لوحة تحميل العربية (الداشبورد ولينك المبيعات، زي بعض بالظبط) - the van-load sheet (dashboard and the sales link, identical)
  const [vanFor, setVanFor] = useState<string | null>(null);
  // ✏️ التعديلات (الإضافات على الفواتير) و💰 جدول عمولة مندوب - add-ons to invoices and a rep's commission table
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [commissionFor, setCommissionFor] = useState<string | null>(null);
  // 💼 خزن المناديب: لستة طلبات التصفير، وتصفير مندوب من غير طلب - the settlement requests list, and settling a rep without a request
  const [settleFor, setSettleFor] = useState<string | null>(null);
  const [ledgerFor, setLedgerFor] = useState<string | null>(null); // 📒 كشف خزنة مندوب - a rep's cash ledger
  const [tasweyaFor, setTasweyaFor] = useState<string | null>(null); // 🧾 تسوية مندوب - a rep's تسوية
  const [cashFor, setCashFor] = useState<string | null>(null); // 💰 المعاملات النقدية - a rep's cash panel
  const [reviewFor, setReviewFor] = useState<string | null>(null); // ⚠️ مديونيات مش في الكشف - debts not on the sheet
  const canMoney = useCanMoney();
  const canSettle = useCanSettle();
  const vanPending = useVanLoadPending(true);
  useVanLoadOpenRequest(setVanFor, true);
  useOnGoHome(() => {
    setOpenRep(null);
    setOpenTab(undefined);
    setCollectionsFor(null);
    setExpensesFor(null);
    onRestored?.();
    setCancelsFor(undefined);
    setTransfersFor(undefined);
    setVanFor(null);
    setAddonsOpen(false);
    setCommissionFor(null);
    setSettleFor(null);
    setLedgerFor(null);
    setCashFor(null);
    setTasweyaFor(null);
    setReviewFor(null);
  });
  // ⚠️ عدد المديونيات اللي مش في الكشف لكل مندوب (مستخدمين ALL بس) - debts not on the sheet per rep ("ALL" users only)
  const review = usePolling<{ counts: Record<string, number> }>(canMoney ? DEBT_REVIEW : null, jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const treasuries = usePolling<TreasuriesData>("/api/sales/treasuries", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  // 🧾 رصيد التسوية لكل مندوب - each rep's تسوية balance
  const tasweyaBal = usePolling<{ balances: Record<string, number> }>("/api/sales/treasuries/tasweya", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const tasweyaOf = (repId: string | undefined): number | null | undefined =>
    !repId || !dashboardConfig.sales.repApp.tasweya?.accounts[repId] ? undefined : tasweyaBal.data ? tasweyaBal.data.balances[repId] ?? 0 : null;
  // 📅 الأيام المفتوحة لكل مندوب (رصيد الخزنة = مجموع المتبقي فيها) - each rep's open cash days (the box = their remaining sum)
  const cashDays = usePolling<{ reps: Record<string, { count: number; total: number }> }>(DAYS_ALL, jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const treasuryOf = (repId: string | undefined) => {
    const t = repId ? treasuries.data?.reps.find((r) => r.repId === repId) : undefined;
    const d = repId ? cashDays.data?.reps[repId] : undefined;
    return t && (t.account || t.balance !== null) ? { balance: t.balance, openDays: d ? { count: d.count, total: d.total } : null } : undefined;
  };
  const addons = usePolling<AddonsData>("/api/sales/addons", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const transfers = usePolling<TransfersData>("/api/sales/transfers", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  // 💵 تحصيلات النهارده لكل مندوب - today's collections per rep
  const collections = usePolling<CollectionsSummary>("/api/sales/collections?summary=1", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  // 💸 مصروفات الشهر / النهارده لكل مندوب - this month's / today's expenses per rep
  const expenses = usePolling<CollectionsSummary>("/api/sales/expenses?summary=1", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const confirmOf = (repId: string | undefined) => (transfers.data?.transfers ?? []).filter((t) => awaitingConfirm(t) && (repId === undefined || t.repId === repId)).length;
  const cancels = usePolling<CancelRequestsData>("/api/sales/cancel-requests", jsonFetcher, 60_000, true, { revalidateOnFocus: true });
  const pendingOf = (repId: string | undefined) =>
    (cancels.data?.requests ?? []).filter((r) => r.status === "pending" && (repId === undefined || r.repId === repId)).length;
  useEffect(
    () => onDetailsChange?.(openRep !== null || cancelsFor !== undefined || transfersFor !== undefined || vanFor !== null || collectionsFor !== null || expensesFor !== null || addonsOpen || commissionFor !== null || settleFor !== null || ledgerFor !== null || cashFor !== null || reviewFor !== null),
    [openRep, cancelsFor, transfersFor, vanFor, collectionsFor, expensesFor, addonsOpen, commissionFor, settleFor, ledgerFor, cashFor, reviewFor, onDetailsChange]
  );
  const closeVan = useCallback(() => setVanFor(null), []);
  const closeTransfers = useCallback(() => setTransfersFor(undefined), []);
  const closeCancels = useCallback(() => setCancelsFor(undefined), []);
  const closeDetails = useCallback(() => {
    setOpenRep(null);
    setOpenTab(undefined);
    onRestored?.();
  }, [onRestored]);
  // 🏭 المصنع: لوحة التفاصيل بنفس شكل المندوب (من غير تارجت ولا مديونية) - the factory: the same panel (no target / debt)
  const factory = data?.factory ?? null;
  const factoryRep: RepSales | null = factory
    ? { name: factory.name, van: factory.van, target: 0, monthPackets: factory.packets, products: [], cartons: [], lastDay: null, sellingDays: 0, lastMonthPackets: 0, isTop: false, debt: null }
    : null;
  const detailsRep = openRep ? data?.reps.find((r) => r.name === openRep) ?? (factoryRep?.name === openRep ? factoryRep : undefined) : undefined;

  // الشريط اللي فوق: بيقصر درجة درجة لحد ما كله يبان (العرض بس) - the top strip shortens step by step until all of it shows
  // 1 = كارت المصنع بالاسم والباكت، 2 = مسافات أقل، 3 = الشارات أيقونة وعدد، 4 = خط أصغر، 5 = من غير شريط النسبة (الرقم كفاية)
  // 1 = short factory chip, 2 = tighter gaps, 3 = badges as icon + count, 4 = smaller text, 5 = no progress bar (the % is there)
  // أول درجتين (كارت المصنع كامل / مختصر) كل واحدة بتتجرب الأول بأرقام أكبر شوية (ملء الشاشة / شباك كبير)، وبعدها نفس الدرجات القديمة
  // The first two steps (factory chip full / short) are each tried first with slightly bigger numbers (fullscreen / big window), then the old steps
  const mobile = useViewportFit().mobile;
  const { ref: stripRef, level: stripLevel } = useFitLevel(
    9,
    `${data?.month}|${data?.totalPackets}|${data?.totalDebt}|${data?.offline}|${JSON.stringify(factory)}|${pendingOf(undefined)}|${confirmOf(undefined)}|${addons.data?.unseen ?? 0}|${addons.data?.available}|${collections.data?.available}|${Math.round(collections.data?.total.month ?? 0)}`,
    (el) => noSideOverflow(el) && el.offsetHeight <= sizes.summaryHeight + 1
  );
  const { ref: gridRef, level: cardsLevel } = useFitLevel(
    CARD_SIZES.length,
    `${month}|${JSON.stringify(data?.reps)}|${data?.offline}|${JSON.stringify(cancels.data?.requests?.map((r) => r.status))}|${JSON.stringify(transfers.data?.transfers?.map((t) => t.status))}|${JSON.stringify(vanPending.data?.byRep)}|${JSON.stringify(collections.data?.byRep)}|${JSON.stringify(expenses.data?.byRep)}|${JSON.stringify(review.data?.counts)}`,
    allCardsFit,
    sizes === NORMAL ? 0 : LAPTOP_LEVEL
  );
  const setGrid = useCallback(
    (el: HTMLDivElement | null) => {
      ref(el);
      gridRef(el);
    },
    [ref, gridRef]
  );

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
  // 📱 موبايل / تابلت: الشريط بيلف على سطور (مفيش تصغير لحد ما يدخل في سطر) - phone / tablet: the strip wraps
  const stripAt = mobile ? 8 : stripLevel;
  const big = stripAt <= 3 && stripAt % 2 === 0;
  const strip = stripAt <= 3 ? stripAt >> 1 : stripAt - 2;
  const stripText = strip >= 6 ? "text-[13px]" : strip >= 4 ? "text-[15px]" : "text-lg";
  const stripNumber = sizes.summaryNumberFontSize * (strip >= 6 ? 0.65 : strip >= 4 ? 0.8 : big ? 1.12 : 1);

  return (
    // شباك قصير (≤ 700 بكسل طول): الشريط والمسافات أصغر شوية - a short window (≤ 700 px tall): a slightly lower strip and gaps
    <div className={`h-full min-h-0 flex flex-col gap-4 [@media(max-height:700px)]:gap-3 transition-opacity duration-300 ${stale ? "opacity-50" : ""}`}>
      <SummaryStrip height={sizes.summaryHeight} shortClass="[@media(max-height:700px)]:!h-[52px]" fitRef={stripRef} gapClass={strip >= 5 ? "gap-x-3 gap-y-1" : strip >= 2 ? "gap-4" : "gap-6"} wrap={strip >= 6}>
        <div className={`p-2 rounded-xl bg-brandOrange/15 text-brandOrange ${strip >= 6 ? "hidden" : ""}`}>
          <Truck size={26} />
        </div>
        <p className={`text-gray-300 font-semibold whitespace-nowrap ${stripText}`}>إجمالي مبيعات المناديب — شهر {monthName(data.month)}</p>
        <p className="whitespace-nowrap" style={{ lineHeight: 1.1 }}>
          <Num value={data.totalPackets} className="font-extrabold text-white" style={{ fontSize: stripNumber }} />
          <span className={`text-gray-400 font-semibold ${stripText}`}> من </span>
          <Num value={data.totalTarget} className="font-bold text-gray-300" style={{ fontSize: stripNumber * 0.75 }} />
          <span className={`text-gray-400 font-semibold ${stripText}`}> باكت</span>
        </p>
        {data.totalDebt !== null && (
          <p className={`whitespace-nowrap text-gray-300 font-semibold ${stripText}`} style={{ lineHeight: 1.1 }}>
            إجمالي المديونية:{" "}
            <Num value={Math.round(data.totalDebt)} className="font-extrabold text-brandOrange" style={{ fontSize: stripNumber * 0.75 }} />
            <span className="text-gray-400"> ج.م</span>
            {pastMonth && <span className="text-gray-500 text-sm font-semibold"> (حتى الآن)</span>}
          </p>
        )}
        <div className={`flex-1 h-3 rounded-full ${strip >= 5 ? "hidden" : strip >= 2 ? "min-w-[60px]" : big ? "min-w-[60px]" : "min-w-[120px]"} bg-background border border-cardBorder overflow-hidden`}>
          <div
            className={`h-full rounded-full ${percent >= 100 ? "bg-statusGreen" : "bg-gradient-to-l from-brandYellow to-brandOrange"}`}
            style={{ width: `${Math.min(100, percent)}%` }}
          />
        </div>
        <Percent
          value={percent}
          className={`font-extrabold ${percent >= 100 ? "text-statusGreen" : "text-brandOrange"}`}
          style={{ fontSize: stripNumber * 0.8 }}
        />
        {/* إجمالي طلبات الإلغاء المستنية - all pending cancel requests */}
        {/* 💵 تحصيلات الشهر لكل المناديب - this month's collections, all reps */}
        {collections.data?.available && (
          <p className={`whitespace-nowrap text-gray-300 font-semibold ${stripText}`} style={{ lineHeight: 1.1 }} title={`💵 تحصيلات الشهر (${collections.data.total.count}) — النهارده ${Math.round(collections.data.total.today).toLocaleString("en-US")} ج.م`}>
            💵 تحصيلات الشهر:{" "}
            <Num value={Math.round(collections.data.total.month)} className="font-extrabold text-statusGreen" style={{ fontSize: stripNumber * 0.75 }} />
            <span className="text-gray-400"> ج.م</span>
          </p>
        )}
        <CancelBadge count={pendingOf(undefined)} onClick={() => setCancelsFor(null)} size={strip >= 4 ? 15 : 17} short={strip >= 3} />
        <TransfersBadge count={confirmOf(undefined)} onClick={() => setTransfersFor(null)} size={strip >= 4 ? 15 : 17} short={strip >= 3} />
        {addons.data?.available !== false && <AddonsChip count={addons.data?.unseen ?? 0} onClick={() => setAddonsOpen(true)} size={strip >= 4 ? 15 : 17} short={strip >= 3} />}
        {/* 🏭 مبيعات المصنع المباشرة: برّه إجمالي المناديب، والضغط = فواتيرها زي المندوب - outside the reps' total; tap = its invoices */}
        {factory && (
          <button
            type="button"
            onClick={() => setOpenRep(factory.name)}
            className="shrink-0 ms-auto flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-2 min-[1700px]:px-3 py-1.5 text-start hover:bg-cyan-400/20 transition-colors"
            title={`🏭 المصنع = كل بيع مش من عربيات المناديب${factory.split ? ` — ${factorySplitText(factory.split)}` : ""} — كل بيع الشهر ${formatNumber(data.totalPackets + factory.packets)} باكت`}
          >
            <Factory size={22} className="shrink-0 text-cyan-300" />
            {/* لو فيه مكان: العنوان + باكت + ج.م + فواتير، ولو ضيق: "المصنع" + الباكت بس (التفاصيل في اللوحة)
                With room: title + packets + EGP + invoices; narrower: "المصنع" + packets only (the rest in the panel) */}
            <span className="flex flex-col leading-tight">
              <span className="text-[13px] font-bold text-cyan-200 whitespace-nowrap">
                {strip >= 1 ? factory.name : factory.split ? `المصنع: ${factorySplitText(factory.split)}` : "مبيعات المصنع"}
              </span>
              <span className="whitespace-nowrap text-[15px] font-semibold text-gray-300">
                <Num value={factory.packets} className="font-extrabold text-white text-[18px]" /> باكت
                <span className={strip >= 1 ? "hidden" : ""}>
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
      <div
        ref={setGrid}
        data-rep-grid
        className={mobile ? "m-rep-grid grid grid-cols-1 gap-3 min-[700px]:grid-cols-2" : "flex-1 min-h-0 grid grid-cols-2 gap-4 [@media(max-height:700px)]:gap-3 overflow-y-auto overflow-x-hidden"}
        style={mobile ? undefined : { gridTemplateRows: "repeat(2, minmax(min-content, 1fr))" }}
      >
        {data.reps.map((rep) => (
          <RepCard
            mobile={mobile}
            key={rep.name}
            rep={rep}
            offline={data.offline}
            baseLevel={cardsLevel}
            month={month ?? data.month}
            pastMonth={pastMonth}
            onOpen={() => (setOpenTab(undefined), setOpenRep(rep.name))}
            onDebt={() => (setOpenTab("debt"), setOpenRep(rep.name))}
            collected={collections.data?.available === false ? undefined : collections.data ? collections.data.byRep[REP_META.get(rep.name)?.id ?? "—"] ?? { month: 0, monthCount: 0, today: 0, todayCount: 0 } : null}
            onCollected={REP_META.get(rep.name)?.id ? () => setCollectionsFor(REP_META.get(rep.name)!.id) : undefined}
            spent={!treasuryOf(REP_META.get(rep.name)?.id) || expenses.data?.available === false ? undefined : expenses.data ? expenses.data.byRep[REP_META.get(rep.name)?.id ?? "—"] ?? { month: 0, monthCount: 0, today: 0, todayCount: 0 } : null}
            onSpent={REP_META.get(rep.name)?.id ? () => setExpensesFor(REP_META.get(rep.name)!.id) : undefined}
            cancelCount={pendingOf(REP_META.get(rep.name)?.id ?? "—")}
            onCancels={() => setCancelsFor(REP_META.get(rep.name)?.id ?? null)}
            transferCount={confirmOf(REP_META.get(rep.name)?.id ?? "—")}
            transferPending={pendingTransferTotal(transfers.data?.transfers, REP_META.get(rep.name)?.id ?? "—")}
            onTransfers={() => setTransfersFor(REP_META.get(rep.name)?.id ?? null)}
            vanCount={vanPending.data?.byRep[REP_META.get(rep.name)?.id ?? "—"] ?? 0}
            onVan={REP_META.get(rep.name)?.id ? () => setVanFor(REP_META.get(rep.name)!.id) : undefined}
            onCommission={() => setCommissionFor(rep.name)}
            treasury={treasuryOf(REP_META.get(rep.name)?.id)}
            onSettle={canSettle && REP_META.get(rep.name)?.id ? () => setSettleFor(REP_META.get(rep.name)!.id) : undefined}
            onTreasury={REP_META.get(rep.name)?.id ? () => setLedgerFor(REP_META.get(rep.name)!.id) : undefined}
            onCash={REP_META.get(rep.name)?.id ? () => setCashFor(REP_META.get(rep.name)!.id) : undefined}
            tasweya={tasweyaOf(REP_META.get(rep.name)?.id)}
            reviewCount={review.data?.counts?.[REP_META.get(rep.name)?.id ?? "—"] ?? 0}
            onReview={canMoney && REP_META.get(rep.name)?.id ? () => setReviewFor(REP_META.get(rep.name)!.id) : undefined}
            onTasweya={REP_META.get(rep.name)?.id ? () => setTasweyaFor(REP_META.get(rep.name)!.id) : undefined}
          />
        ))}
      </div>

      {detailsRep && (
        <RepDetailsPanel
          key={`${detailsRep.name}|${openTab ?? ""}`}
          rep={detailsRep}
          onClose={closeDetails}
          restore={restore?.rep === detailsRep.name ? restore : undefined}
          initialTab={openTab}
          repId={REP_META.get(detailsRep.name)?.id}
        />
      )}
      {expensesFor && <ExpensesPanel repId={expensesFor} repName={dashboardConfig.sales.reps.find((r) => r.id === expensesFor)?.name} onClose={() => setExpensesFor(null)} />}
      {collectionsFor && <CollectionsPanel repId={collectionsFor} repName={dashboardConfig.sales.reps.find((r) => r.id === collectionsFor)?.name} onClose={() => setCollectionsFor(null)} />}
      {cashFor && <RepCashSheet repId={cashFor} repName={dashboardConfig.sales.reps.find((r) => r.id === cashFor)?.name ?? cashFor} onClose={() => setCashFor(null)} />}
      {tasweyaFor && (
        <TasweyaSheet
          repId={tasweyaFor}
          repName={dashboardConfig.sales.reps.find((r) => r.id === tasweyaFor)?.name ?? tasweyaFor}
          onClose={() => setTasweyaFor(null)}
          onChanged={() => (tasweyaBal.mutate(), treasuries.mutate())}
        />
      )}
      {reviewFor && (
        <DebtReviewSheet
          repId={reviewFor}
          repName={dashboardConfig.sales.reps.find((r) => r.id === reviewFor)?.name ?? reviewFor}
          onClose={() => setReviewFor(null)}
          onChanged={() => review.mutate()}
        />
      )}
      {ledgerFor && <RepLedgerSheet repId={ledgerFor} repName={dashboardConfig.sales.reps.find((r) => r.id === ledgerFor)?.name ?? ledgerFor} onClose={() => setLedgerFor(null)} />}
      {settleFor && (
        <SettleSheet
          repId={settleFor}
          repName={dashboardConfig.sales.reps.find((r) => r.id === settleFor)?.name ?? settleFor}
          balance={treasuries.data?.reps.find((r) => r.repId === settleFor)?.balance ?? null}
          onClose={() => setSettleFor(null)}
          onDone={() => {
            void treasuries.mutate();
            void expenses.mutate();
            void cashDays.mutate();
          }}
        />
      )}
      {addonsOpen && <AddonsPanel data={addons.data} onClose={() => setAddonsOpen(false)} onChanged={() => addons.mutate()} />}
      {commissionFor && (() => {
        const r = data.reps.find((x) => x.name === commissionFor);
        return r ? <CommissionSheet rep={r} month={month ?? data.month} onClose={() => setCommissionFor(null)} /> : null;
      })()}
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

// 💰 جدول شرايح العمولة لمندوب (الشهر المختار)، والشريحة الحالية متعلّم عليها - a rep's commission tiers (the picked month)
function CommissionSheet({ rep, month, onClose }: { rep: RepSales; month: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const c = commissionOf(rep.monthPackets, month);
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="العمولة">
      <div className="relative w-full max-w-[560px] max-h-full overflow-y-auto flex flex-col gap-4 rounded-2xl border border-cardBorder bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h2 className="text-[22px] font-extrabold text-white">💰 العمولة — {toEnglishDigits(rep.name)}</h2>
          <span className="text-[15px] text-gray-400">شهر {monthName(month)}</span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-cardBorder bg-background/60 py-2">
            <p className="text-[13px] text-gray-400">باكت الشهر</p>
            <Num value={Math.round(c.packets)} className="text-[24px] font-extrabold text-white" />
          </div>
          <div className="rounded-xl border border-cardBorder bg-background/60 py-2">
            <p className="text-[13px] text-gray-400">ج.م للباكت</p>
            <p className="font-numbers text-[24px] font-extrabold text-brandOrange">{c.started ? rateText(c.rate) : "—"}</p>
          </div>
          <div className="rounded-xl border border-brandYellow/40 bg-brandYellow/[0.06] py-2">
            <p className="text-[13px] text-gray-400">العمولة</p>
            <Num value={Math.round(c.amount)} className="text-[24px] font-extrabold text-brandYellow" />
          </div>
        </div>
        {c.started && c.next && (
          <p className="text-center text-[16px] text-gray-300">
            باقي <Num value={c.next.left} className="font-extrabold text-brandOrange" /> باكت ويوصل <b className="font-numbers text-white">{rateText(c.next.rate)}</b> ج.م للباكت
          </p>
        )}
        <CommissionTable c={c} big />
      </div>
    </div>
  );
}
