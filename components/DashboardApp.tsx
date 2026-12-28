"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { usePolling } from "@/lib/usePolling";
import Header from "@/components/Header";
import AttendanceSection from "@/components/AttendanceSection";
import StockSection from "@/components/StockSection";
import FloorWorkersSection from "@/components/FloorWorkersSection";
import TreasurySection from "@/components/TreasurySection";
import PageNav from "@/components/PageNav";
import ProductionPage, { ProductionTarget } from "@/components/ProductionPage";
import ActivityFeed from "@/components/ActivityFeed";
import ProductionDetailsPanel from "@/components/ProductionDetailsPanel";
import ProductionMonthPanel from "@/components/ProductionMonthPanel";
import CharitySection from "@/components/CharitySection";
import CharityDetailsPanel, { type CharityPanelTarget } from "@/components/CharityDetailsPanel";
import SalesRepsSection from "@/components/SalesRepsSection";
import OrderRequestsPanel from "@/components/OrderRequestsPanel";
import ReceiptQrModal from "@/components/ReceiptQrModal";
import { QrCode } from "lucide-react";
import AttendanceDetailsPanel from "@/components/AttendanceDetailsPanel";
import HrReportsPanel from "@/components/HrReportsPanel";
import { HrInputPanel } from "@/components/ready-reports/HrReports";
import AccountDetailsPanel from "@/components/AccountDetailsPanel";
import { RepTreasuriesLive } from "@/components/RepTreasuries";
import DistributorsSection from "@/components/DistributorsSection";
import WalletsSection from "@/components/WalletsSection";
import StockDetailsPanel, { StockPanelTarget } from "@/components/StockDetailsPanel";
import WhatsAppPage from "@/components/whatsapp/WhatsAppPage";
import WaSpotlight from "@/components/whatsapp/WaSpotlight";
import SuppliersPage from "@/components/SuppliersPage";
import SupplierDetailsPanel from "@/components/SupplierDetailsPanel";
import LoadError from "@/components/LoadError";
import OperatorQrButton, { REP_APP } from "@/components/OperatorQrButton";
import { useLiveKilnExits, withLiveExits } from "@/lib/kiln-live";
import { ALERTS_ENABLED, sameExit, useChime, useKilnExitAlerts } from "@/lib/kiln-alert";
import { useWhatsAppAlerts, WaSpotGroup } from "@/lib/wa-alert";
import { useViewportFit, CANVAS_WIDTH, CANVAS_HEIGHT } from "@/lib/useViewportFit";
import MobileTabBar, { type MobileNavItem } from "./MobileTabBar";
import { useMobileBack } from "@/lib/useMobileBack";
import { DashboardData, KilnStatus, ProductionData, SalesReps } from "@/lib/types";
import { useSelectedMonth } from "@/lib/use-selected-month";
import MonthPicker from "@/components/customers/MonthPicker";
import { OfflineCard } from "@/components/OfflineBadge";
import { useLastGood } from "@/lib/useLastGood";
import { dashboardConfig } from "@/config/dashboard.config";
import AlertToasts, { type AlertToast } from "@/components/AlertToasts";
import { clearLaunchMark, HOME_PAGE_ID, setLaunchMark } from "@/lib/home-launch";
import { announceGoHome } from "@/lib/go-home";
import { badgeText, useNewOrders } from "@/lib/order-alerts";
import { requestVanLoadOpen, useVanLoadPending } from "@/lib/van-load-alerts";
import LauncherPage from "@/components/home/LauncherPage";
import MonthSummaryView from "@/components/home/MonthSummaryView";
import DebtorsView from "@/components/home/DebtorsView";
import StillHerePrompt from "@/components/home/StillHerePrompt";
import type { HomeTileConfig } from "@/lib/types";
import { useRouter } from "next/navigation";
import { SHARE_SCOPES, shareUrl, type ShareScopeId } from "@/lib/share-scopes";
import { ShareScopeProvider, type AccessView, type ViewerInfo } from "@/lib/share-context";
import ControlPage from "./control/ControlPage";
import { OPEN_PAGE_EVENT } from "./control/MessageBell";
import type { SectionId } from "@/lib/perms";
import { forgetReturn, returningPlace } from "@/lib/customer-link";

// لو الـ API رجّع error بنرمي عشان SWR يسيب آخر داتا سليمة - throw on an error status so SWR keeps the last good data
// دقيقة من غير رد = خطأ (وبيعيد لوحده) بدل ما يفضل مستني - no answer in a minute = an error (it retries by itself), not an endless wait
const fetcher = async (url: string) => {
  // AbortController مش AbortSignal.timeout: متصفح التلفزيون القديم معندوش التانية - AbortController, not AbortSignal.timeout: an older TV browser lacks the latter
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 60_000);
  try {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

// صفحات بتجيب بياناتها لوحدها: بتظهر على طول من غير ما تستنى /api/dashboard - pages with their own data: shown at once, without waiting for /api/dashboard
const OWN_DATA_PAGES = new Set(["production", "whatsapp", "suppliers", "audit"]);
// الإنتاج والأفران بيتحدث أسرع (كل production.refreshSeconds) - production refreshes faster
const PRODUCTION_REFRESH_MS = dashboardConfig.production.refreshSeconds * 1000;
// حالة فرن اتغيرت من هنا بتفضل ظاهرة لحد 3 دقايق لو ERPNext لسه مرجعهاش - a status changed here stays up to 3 min until ERPNext echoes it
const KILN_OVERRIDE_MS = 3 * 60_000;
// حالة الأفران من غير كاش (عشان اللي الأوبريتر غيّره يبان على طول) - kiln statuses without the cache (operator changes show at once)
const KILN_LIVE_MS = 15_000;

// رقم حساب الخزنة (نفس حساب الكارت: "1110 - الخزينة - AC" -> "1110") - the treasury card's account number
const treasuryField = dashboardConfig.erp.treasury.balance;
const TREASURY_ACCOUNT_NUMBER = treasuryField.source === "erp" ? treasuryField.account.split(" - ")[0].trim() : "1110";

// مفتاح حفظ تثبيت الصفحة - localStorage key for the page pin
const PIN_KEY = "elsafwa:pinned";
// الوضع بعد الريفريش: "home" = على الرئيسية (أو صفحة مفتوحة من كارت فيها)، "rotate" = التقليب شغال من الصفحة 2+
// The mode after a reload: "home" = on the launcher (or a page opened from its tile), "rotate" = rotating from page 2+
const MODE_KEY = "elsafwa:mode";
// 🔕 كتم الرئيسية: لا تنقل ولا توست ولا صوت وإحنا على الرئيسية - launcher mute: no jumps, toasts or sounds on the launcher
const LAUNCHER_MUTE_KEY = "elsafwa:launcher-muted";
// 🔕 كتم تنبيهات الواتساب على الشاشة دي (تنبيه الطرحة مش بيتأثر) - WhatsApp alerts muted on this screen (kiln alerts unaffected)
const WA_MUTE_KEY = "elsafwa:wa-muted";
// الإضاءة الخفيفة ورا الكروت - ambient light settings
const ambient = dashboardConfig.sizes.ambient;

// الصفحات الشغالة بس (enabled: false = متوقفة) - enabled pages only
const ALL_PAGES = dashboardConfig.pages.list.filter((page) => page.enabled !== false);

// صفحات الشاشة دي: كلها للـ ALL، ولينك المشاركة / المستخدم المحدود صفحاته بس (+ صفحة البداية). صفحة الأدمن (سجل
// العمليات) للأدمن بس (والسيرفر بيرفضها لأي حد تاني)
// This screen's pages: all of them for ALL; a share link / a restricted user gets its pages only (+ the launcher).
// The admin page (the operations log) for the admin only (and the server refuses it for anyone else)
function pageSet(access: AccessView | null, admin: boolean) {
  const PAGES = ALL_PAGES.filter((page) => (page.adminOnly ? admin : page.id === HOME_PAGE_ID || !access || access.pages.includes(page.id)));
  // الصفحات المتعدّة (من غير الرئيسية): الحضور 1/8 ... - the numbered pages (launcher excluded): الحضور 1/8 ...
  const NUMBERED = PAGES.map((_, i) => i).filter((i) => PAGES[i].id !== HOME_PAGE_ID);
  const NUMBERED_PAGES = NUMBERED.map((i) => PAGES[i]);
  // خطوة بين الصفحات المتعدّة (من الرئيسية: الجاية = الأولى، اللي فاتت = الأخيرة) - a step among the numbered pages
  function stepNumbered(from: number, step: 1 | -1): number {
    const pos = NUMBERED.indexOf(from);
    if (pos < 0) return NUMBERED[step > 0 ? 0 : NUMBERED.length - 1];
    return NUMBERED[(pos + step + NUMBERED.length) % NUMBERED.length];
  }

  // الصفحة الجاية في التقليب التلقائي: بيعدي الصفحات اللي inRotation: false (بتتفتح بالأسهم والنقط بس)
  // The next page for auto-rotation: skips inRotation: false pages (those open by arrows / dots only)
  // والصفحة 1 (الرئيسية) عمرها ما بتدخل التقليب: 2 → 3 → … → 9 → 2 - the launcher (page 1) is never in the cycle
  function nextInRotation(from: number): number {
    for (let step = 1; step <= PAGES.length; step++) {
      const index = (from + step) % PAGES.length;
      if (PAGES[index].inRotation !== false && PAGES[index].id !== HOME_PAGE_ID) return index;
    }
    return from;
  }
  // ?page=2 (رقم الصفحة) أو ?page=stock (اسمها) - page from the URL: 1-based number or page id
  function pageFromUrl(): number {
    const param = new URLSearchParams(window.location.search).get("page");
    if (!param) return 0;
    const byId = PAGES.findIndex((page) => page.id === param);
    if (byId >= 0) return byId;
    const byNumber = parseInt(param, 10) - 1;
    return byNumber >= 0 && byNumber < PAGES.length ? byNumber : 0;
  }

  return { PAGES, NUMBERED, NUMBERED_PAGES, stepNumbered, nextInRotation, pageFromUrl };
}

export default function Dashboard({ share: shareInfo = null, viewer = null }: { share?: { scope: ShareScopeId; base: string } | null; viewer?: ViewerInfo | null }) {
  // لينك مشاركة: النطاق، وكل رابط داخلي بيفضل تحت /link/<اللينك> - a share link: its scope; internal links stay under /link/<link>
  const share = shareInfo?.scope ?? null;
  const shareBase = shareInfo?.base ?? null;
  const inShare = useCallback((path: string) => (shareBase ? shareUrl(shareBase, path) : path), [shareBase]);
  // لينك المشاركة زي الداشبورد بالظبط جوه نطاقه: تنبيهات الطرحة مع التشغيل، وطلبات التحميل مع المبيعات
  // A share link is identical to the dashboard inside its scope: kiln alerts with operations, van loads with sales
  // 👤 الشاشات المسموحة: لينك المشاركة، أو المستخدم لو مش ALL (null = كل حاجة) - allowed screens: the share link, or a non-ALL user
  const access: AccessView | null = share ? SHARE_SCOPES[share] : (viewer?.scope ?? null);
  // ⚙️ «إدارة المصنع»: الأدمن + المشاهدين - the control page: the admin + its viewers
  const admin = !share && !!viewer?.control;
  const shown = (id: SectionId) => !!share || !viewer?.hide.includes(id);
  const REFRESH_MS = (viewer?.settings.refreshSeconds ?? dashboardConfig.erp.refreshSeconds) * 1000;
  const kilnAlertsOn = !access || access.pages.includes("production");
  const vanOn = (!access || access.pages.includes("sales")) && shown("sales.vans");
  const ordersOn = (!access || access.pages.includes("sales")) && shown("sales.orders"); // 🛎️ طلبات العملاء - customer orders
  const customersOn = !access || access.routes.includes("/customers"); // 👥 العملاء - the customers page
  const waAllowed = !access || access.pages.includes("whatsapp");
  const { PAGES, NUMBERED, NUMBERED_PAGES, stepNumbered, nextInRotation, pageFromUrl } = useMemo(() => pageSet(access, admin), [access, admin]);
  // الصفحة الحالية - current page index (data stays in SWR, so switching never refetches)
  const [pageIndex, setPageIndex] = useState(0);
  const pageId = PAGES[pageIndex]?.id;
  // تفاصيل الإنتاج مفتوحة - the production details panel target
  const [productionTarget, setProductionTarget] = useState<ProductionTarget | null>(null);

  // /api/dashboard بيغذي كل الصفحات ما عدا الإنتاج و IT، فبيقف وهما على الشاشة (أو والتاب مستخبي)
  // Polls every refreshSeconds without reloading (old data stays until new data arrives). It feeds every page except
  // production and IT, so it stops while those are on screen, and whenever the tab is hidden
  // بس لحد ما أول رد يوصل بيفضل يسأل على أي صفحة (كان بيقف على الموردين والتحميل مبيخلصش)
  // But until the first answer it keeps asking on any page (it used to stop on the suppliers page and the loader never ended)
  const dashboardLoaded = useRef(false);
  const { data: serverData, error, mutate: reloadDashboard } = usePolling<DashboardData>("/api/dashboard", fetcher, REFRESH_MS, !dashboardLoaded.current || !OWN_DATA_PAGES.has(pageId ?? ""), {
    // النت رجع = اسأل حالا - internet back = refetch right away
    revalidateOnReconnect: true,
    // يفضل يسأل وهو أوفلاين: الطلب بيفشل فتظهر "غير متصل" والأرقام القديمة فاضلة - keep polling offline so the badge shows
    refreshWhenOffline: true,
    // لو الطلب فشل: إعادة كل ~15 ثانية وبتطول لحد دقيقة، ومش بتقف أبدا - on failure retry from ~15 s backing off to 60 s, forever
    onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) => {
      const delay = Math.min(60_000, 15_000 * 2 ** Math.min(retryCount - 1, 2));
      setTimeout(() => revalidate({ retryCount }), delay);
    },
  });

  if (serverData) dashboardLoaded.current = true;

  // كل كارت بيحتفظ بآخر قيمة نجحت لوحده - every card keeps its own last good value
  const { view: data, cards } = useLastGood(serverData);

  // الشهر المختار (مشترك مع صفحة العملاء و?month= في اللينك) - the picked month (shared with customers, kept in ?month=)
  const [selectedMonth, setSelectedMonth] = useSelectedMonth();
  // منتقي الشهر مفتوح = التقليب واقف (لو مش متثبتة) - picker open = rotation paused (unless pinned)
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  // مبيعات المناديب للشهر المختار: بتتسأل بس وصفحة المبيعات ظاهرة (نفس تحديث الداشبورد)
  // Reps sales for the picked month: fetched only while the sales page is shown (same cadence as the dashboard)
  const { data: salesMonth, isValidating: salesMonthLoading } = usePolling<SalesReps | null>(
    `/api/sales/reps?month=${selectedMonth}`,
    fetcher,
    REFRESH_MS,
    pageId === "sales",
    { keepPreviousData: true, revalidateOnReconnect: true, refreshWhenOffline: true }
  );
  const monthPicker = (
    <MonthPicker
      variant="header"
      value={selectedMonth}
      onChange={setSelectedMonth}
      onOpenChange={setMonthPickerOpen}
      loading={!!salesMonthLoading && salesMonth?.month !== selectedMonth}
    />
  );

  // الإنتاج والأفران: طلب لوحده كل production.refreshSeconds وصفحة الإنتاج ظاهرة بس (أو تفاصيلها مفتوحة)، ولو فشل بتفضل آخر داتا مع "غير متصل"
  // Production: its own request every production.refreshSeconds, only while its page is shown (or its panel is open);
  // on failure the last data stays, marked offline
  const { data: productionRaw, error: productionError } = usePolling<ProductionData>(
    "/api/production",
    fetcher,
    PRODUCTION_REFRESH_MS,
    // تنبيه الطرحة الجديدة شغال = بيسأل على كل الصفحات - the new-exit alert on = polled on every page
    // لينك المشاركة: تنبيهات الطرحة للينك التشغيل بس (الإنتاج في نطاقه) - a share link: kiln alerts on the operations link only
    (kilnAlertsOn && ALERTS_ENABLED) || pageId === "production" || productionTarget !== null,
    { revalidateOnReconnect: true, refreshWhenOffline: true }
  );
  // جوه المصنع: الطرحات على طول من الإيجنت بتتدمج فوق بيانات ERPNext (برا المصنع = زي ما هي)
  // Inside the factory: live exits from the agent merged over the ERPNext data (outside = unchanged)
  const liveExits = useLiveKilnExits((kilnAlertsOn && ALERTS_ENABLED) || pageId === "production" || productionTarget !== null);
  // حالة فرن اتغيرت من الداشبورد: بتبان على طول (الرسمة والشارة) لحد ما ERPNext يرجعها (الـ CDN ممكن يتأخر دقيقة)
  // A kiln status changed from the dashboard shows at once (drawing + chip) until ERPNext returns it (the CDN may lag a minute)
  const [kilnOverrides, setKilnOverrides] = useState<Record<string, { status: KilnStatus; at: number }>>({});
  const [kilnEditing, setKilnEditing] = useState(false);
  const setKilnStatus = useCallback((kiln: string, status: KilnStatus) => {
    setKilnOverrides((prev) => ({ ...prev, [kiln]: { status, at: Date.now() } }));
  }, []);
  // حالة الأفران على طول (بما فيها اللي اتغير من شاشة الأوبريتر)، فوق بيانات الإنتاج اللي عليها كاش
  // Kiln statuses straight from ERPNext (incl. changes from the operator screen), over the cached production data
  const { data: kilnLive } = usePolling<{ kilns: { name: string; status: KilnStatus }[] }>(
    "/api/kiln-status?live=1",
    fetcher,
    KILN_LIVE_MS,
    pageId === "production" || productionTarget !== null
  );
  // التعديل المحلي بيتشال أول ما ERPNext يرجعه (من الإنتاج أو من الحالة المباشرة) - the local override goes once ERPNext returns it
  useEffect(() => {
    if (!productionRaw && !kilnLive) return;
    setKilnOverrides((prev) => {
      const keep = Object.entries(prev).filter(
        ([name, o]) =>
          Date.now() - o.at < KILN_OVERRIDE_MS &&
          productionRaw?.kilns.find((k) => k.name === name)?.status !== o.status &&
          kilnLive?.kilns.find((k) => k.name === name)?.status !== o.status
      );
      return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep);
    });
  }, [productionRaw, kilnLive]);
  const production = useMemo(() => {
    if (!productionRaw) return null;
    const base = productionError ? { ...productionRaw, offline: true } : productionRaw;
    const live = new Map((kilnLive?.kilns ?? []).map((k) => [k.name, k.status]));
    const kilns = base.kilns.map((k) =>
      kilnOverrides[k.name] ? { ...k, status: kilnOverrides[k.name].status } : live.has(k.name) ? { ...k, status: live.get(k.name)! } : k
    );
    return withLiveExits({ ...base, kilns }, liveExits.exits);
  }, [productionRaw, productionError, liveExits.exits, kilnOverrides, kilnLive]);
  const [operatorQrOpen, setOperatorQrOpen] = useState(false);
  // QR تطبيق "فواتير مصنع الصفوة" (صفحة مبيعات المناديب) - the invoices app QR (reps sales page)
  const [receiptQrOpen, setReceiptQrOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [repQrOpen, setRepQrOpen] = useState(false);
  // لوحة "📊 ملخص الشهر" (زرار في هيدر صفحة الإنتاج) - the "📊 ملخص الشهر" panel (production page header button)
  const [monthSummaryOpen, setMonthSummaryOpen] = useState(false);
  // صفحة تانية = الـ QR واللوحة يتقفلوا (عشان التقليب ميفضلش واقف) - another page closes them (rotation never stays paused)
  useEffect(() => {
    if (pageId !== "production") {
      setOperatorQrOpen(false);
      setMonthSummaryOpen(false);
    }
  }, [pageId]);
  const closeMonthSummary = useCallback(() => setMonthSummaryOpen(false), []);
  // فرن / نوع من ملخص الشهر: تفاصيله يوم بيوم مكانه - a kiln / type from the month summary opens its day-by-day details
  const openFromMonth = useCallback((target: ProductionTarget) => {
    setMonthSummaryOpen(false);
    setProductionTarget(target);
  }, []);
  const closeProduction = useCallback(() => setProductionTarget(null), []);

  const [flashSection, setFlashSection] = useState<string | null>(null);
  const prevDataRef = useRef<DashboardData | null>(null);
  const cols = dashboardConfig.sizes.topRowColumns;
  const { slideMs, slideDistance } = dashboardConfig.sizes.pageNav;
  const autoRotate = dashboardConfig.pages.autoRotate;

  // بيزيد مع كل تقليب عشان العداد يبدأ من الأول حتى لو الصفحة هي هي - bumps on every switch so the timer restarts
  const [switchCount, setSwitchCount] = useState(0);
  // اتجاه آخر تقليب: 1 = الجاية (من تحت)، -1 = اللي فاتت (من فوق) - last switch direction: 1 next, -1 previous
  const [direction, setDirection] = useState<1 | -1>(1);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const prevPageRef = useRef(0);
  // راجعين من تفاصيل عميل: المكان بيفضل هنا (على الموبايل الأقسام بتتركب مرتين) لحد ما لوحة المندوب تتقفل
  // Back from a customer's details: the place is kept here (on phones the sections mount twice) until the rep panel closes
  const [cameBack, setCameBack] = useState(returningPlace);
  const cameBackRef = useRef(cameBack);
  const onRepRestored = useCallback(() => setCameBack(null), []);
  // بعد الريفريش: لو كنا على الرئيسية (أو صفحة من كارت) نرجع للرئيسية، ولو التقليب كان شغال نكمل من الصفحة اللي في
  // اللينك. صفحة متثبتة (📌) بتفضل زي ما هي - after a reload: launcher mode = back to the launcher; rotating = continue
  // from the page in the URL. A pinned page stays as it is
  useEffect(() => {
    let index = pageFromUrl();
    try {
      const home = PAGES.findIndex((p) => p.id === HOME_PAGE_ID);
      const mode = window.localStorage.getItem(MODE_KEY);
      const pin = window.localStorage.getItem(PIN_KEY) === "1";
      // راجعين من تفاصيل عميل (مش ريفريش): نفضل على نفس الصفحة، ومن غير تقليب زي ما كانت - back from a customer's details
      // (not a reload): stay on the same page, still without rotation
      if (mode === "home" && (cameBackRef.current || new URLSearchParams(window.location.search).has("ctl")) && index !== home) setLaunch(Date.now());
      else if (home >= 0 && mode === "home" && !pin && index !== home) {
        index = home;
        const url = new URL(window.location.href);
        url.searchParams.set("page", HOME_PAGE_ID);
        window.history.replaceState(null, "", url);
      }
    } catch {}
    forgetReturn();
    setPageIndex(index);
  }, [PAGES, pageFromUrl]);
  // لوحة تفاصيل مفتوحة = التقليب واقف (والأسهم كمان) - a details panel is open: rotation (and arrow keys) paused
  const [salesDetailsOpen, setSalesDetailsOpen] = useState(false);
  // تفاصيل حدث من "اللي بيحصل دلوقتي" مفتوحة - an activity event's details are open
  const [activityDetailsOpen, setActivityDetailsOpen] = useState(false);
  // قسم الحضور المفتوح (من كروت الحضور في الرئيسية) - the open attendance section (from the main page cards)
  const [attendanceSection, setAttendanceSection] = useState<string | null>(null);
  const closeAttendance = useCallback(() => setAttendanceSection(null), []);
  // لوحة "📥 تقارير الحضور والمرتبات" (من عنوان كارت حضور عمال) - the reports panel (from the workers card title)
  const [hrReportsOpen, setHrReportsOpen] = useState(false);
  const closeHrReports = useCallback(() => setHrReportsOpen(false), []);
  // ✏️ بيانات الـ HR لليوم: زرار هنا للي بيكتب ومش بيشوف إدارة المصنع (اللي بيشوفها بيكتب من التقارير الجاهزة)
  // The day's HR data: a button here for those who type but don't see the control page (the others type from the ready reports)
  const [hrInputOpen, setHrInputOpen] = useState(false);
  const closeHrInput = useCallback(() => setHrInputOpen(false), []);
  const hrInput = !!viewer?.can.hr_input && !viewer.control && viewer.settings.readyReports;
  // لوحة تفاصيل الخزنة (من كارت رصيد الخزنة) - the treasury details panel (from the treasury card)
  const [treasuryOpen, setTreasuryOpen] = useState(false);
  const closeTreasury = useCallback(() => setTreasuryOpen(false), []);
  // ?open=treasury / ?open=month-summary (من كروت /home): اللوحة بتتفتح على طول مرة واحدة، وبعدين بتتشال من اللينك
  // ?open=treasury / ?open=month-summary (from the /home tiles): opens that panel once, then drops it from the URL
  useEffect(() => {
    const url = new URL(window.location.href);
    const open = url.searchParams.get("open");
    if (!open) return;
    if (open === "treasury") setTreasuryOpen(true);
    if (open === "month-summary") setMonthSummaryOpen(true);
    url.searchParams.delete("open");
    window.history.replaceState(null, "", url);
  }, []);
  // المحفظة المفتوحة (من كروت صفحة الخزن والمحافظ) - the open wallet (from the wallets page cards)
  const [wallet, setWallet] = useState<{ accountNumber: string; title: string } | null>(null);
  const closeWallet = useCallback(() => setWallet(null), []);
  // صندوق الصدقات المفتوح (أو كل الصناديق) - the open charity fund (or all funds)
  const [charityTarget, setCharityTarget] = useState<CharityPanelTarget | null>(null);
  const closeCharity = useCallback(() => setCharityTarget(null), []);
  // تفاصيل كارت في أرصدة المخازن - the open stock card details
  const [stockItem, setStockItem] = useState<StockPanelTarget | null>(null);
  const closeStockItem = useCallback(() => setStockItem(null), []);
  // المورد المفتوح (صفحة الموردين) - the open supplier (suppliers page)
  const [supplierName, setSupplierName] = useState<string | null>(null);
  const closeSupplier = useCallback(() => setSupplierName(null), []);
  // شات واتساب مفتوح صفحة كاملة (صفحة واتساب) - a WhatsApp chat open full page (the WhatsApp page)
  const [waChatOpen, setWaChatOpen] = useState(false);
  // تثبيت الصفحة (محفوظ في المتصفح عشان يفضل بعد الريفرش، وقفل اللوحة مش بيلغيه)
  // Page pin, kept in localStorage so it survives a refresh (closing a panel never unpins)
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    try {
      setPinned(window.localStorage.getItem(PIN_KEY) === "1");
    } catch {}
  }, []);
  const togglePin = useCallback(() => {
    setPinned((was) => {
      const next = !was;
      try {
        window.localStorage.setItem(PIN_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);
  // 🔕 كتم الواتساب (محفوظ لكل شاشة) - WhatsApp mute (remembered per screen)
  const [launcherMuted, setLauncherMuted] = useState(false);
  useEffect(() => {
    try {
      setLauncherMuted(window.localStorage.getItem(LAUNCHER_MUTE_KEY) === "1");
    } catch {}
  }, []);
  const toggleLauncherMute = useCallback(() => {
    setLauncherMuted((was) => {
      try {
        window.localStorage.setItem(LAUNCHER_MUTE_KEY, was ? "0" : "1");
      } catch {}
      return !was;
    });
  }, []);
  const [waMuted, setWaMuted] = useState(false);
  useEffect(() => {
    try {
      setWaMuted(window.localStorage.getItem(WA_MUTE_KEY) === "1");
    } catch {}
  }, []);
  const toggleWaMute = useCallback(() => {
    setWaMuted((was) => {
      const next = !was;
      try {
        window.localStorage.setItem(WA_MUTE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);
  // صفحة اتفتحت من كارت في صفحة البداية: رقم الدورة (بيتغير مع كل فتحة)، null = لأ. وهي مفتوحة الصفحة ثابتة زي 📌
  // (من غير ما تتسجل كتثبيت)، والتنبيهات بتبقى توست صغير. بعد home.returnSeconds من غير لمس بترجع لصفحة البداية
  // A page opened from a launcher tile: a cycle number (new on every open), null = no. While open the page holds still
  // like 📌 (without saving a pin) and alerts become small toasts; after home.returnSeconds untouched it goes home
  const [launch, setLaunch] = useState<number | null>(null);
  // شاشة "ملخص الشهر" مفتوحة (من كارتها في صفحة البداية) - the "ملخص الشهر" view is open (from its launcher tile)
  const [monthView, setMonthView] = useState(false);
  // بعد 60 ثانية في ملخص الشهر: سؤال "خلصت؟" - after 60 s on the month summary: the "خلصت؟" question
  const [askDone, setAskDone] = useState(false);
  // بوب أب تفاصيل دايرة مفتوح = عد 🏠 و"خلصت؟" واقفين - a circle breakdown popup is open = 🏠 and "خلصت؟" paused
  const [monthDetail, setMonthDetail] = useState(false);
  // شاشة "المدينون المتنوعون" مفتوحة (من كارتها، مش في التقليب) - the sundry debtors view is open (from its tile, not rotated)
  const [debtorsView, setDebtorsView] = useState(false);
  const viewOpen = monthView || debtorsView;
  // الرئيسية ثابتة لوحدها (من غير 📌): التقليب مش بيبدأ منها. locked = التقليب واقف
  // The launcher holds still by itself (no 📌): rotation never starts from it. locked = rotation held
  const onLauncher = pageId === HOME_PAGE_ID && !viewOpen;
  // 📱 موبايل / تابلت: مفيش تقليب لوحده ولا نط لصفحة حدث (اللي بيستخدم الموبايل بيتنقل بنفسه) - phone / tablet: no auto
  // rotation and no jumping to an event's page (a phone user navigates by hand)
  const fit = useViewportFit();
  const locked = pinned || launch !== null || pageId === HOME_PAGE_ID || fit.mobile;
  // الأحداث: على الرئيسية (مش مكتومة) بتتصرف زي صفحة مش متثبتة = بتروح لصفحة الحدث وترجع. 📌 / صفحة من كارت = توست
  // Events: on the launcher (unmuted) they act like on an unpinned page = jump to the event's page and come back.
  // 📌 / a tile-opened page = a toast
  const eventLocked = pinned || launch !== null || fit.mobile;
  // 🔕 على الرئيسية: ولا حاجة خالص - muted on the launcher: nothing at all
  const silentHere = onLauncher && launcherMuted;
  const paused =
    salesDetailsOpen || attendanceSection !== null || hrReportsOpen || hrInputOpen || treasuryOpen || wallet !== null || stockItem !== null || productionTarget !== null || activityDetailsOpen || charityTarget !== null || waChatOpen || supplierName !== null || operatorQrOpen || repQrOpen || receiptQrOpen || ordersOpen || monthSummaryOpen || kilnEditing;

  // تنبيهات صغيرة في الركن وقت ما الصفحة متثبتة (📌) - corner toasts while page is pinned
  const [toasts, setToasts] = useState<AlertToast[]>([]);
  // نفس التوست (نفس العنوان والسطر التاني) خلال دقيقة = مرة واحدة - the same toast within a minute = once
  const toastSeen = useRef<{ sig: string; at: number }[]>([]);
  const addToast = useCallback((toast: Omit<AlertToast, "id">) => {
    const now = Date.now();
    const sig = `${toast.icon}|${toast.title}|${toast.sub ?? ""}`;
    toastSeen.current = toastSeen.current.filter((t) => now - t.at < 60_000);
    if (toastSeen.current.some((t) => t.sig === sig)) return;
    toastSeen.current.push({ sig, at: now });
    const id = `${now}-${Math.random()}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);
  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // تنبيه طرحة جديدة: بيستنى لو لوحة تفاصيل مفتوحة - the new kiln exit alert; waits while a details panel is open
  const chime = useChime();
  // من الرئيسية: الوقوف على الحدث home.eventSeconds (15 ثانية) - from the launcher: hold home.eventSeconds (15 s)
  const fromHomeRef = useRef(false);
  const onLauncherRef = useRef(onLauncher);
  onLauncherRef.current = onLauncher;
  // لينك المشاركة: تنبيهات الطرحة مع لينك التشغيل بس، والواتساب لأ (مش في أي نطاق)
  // A share link: kiln alerts on the operations link only; WhatsApp never (it is in no scope)
  const alert = useKilnExitAlerts(kilnAlertsOn ? production : null, paused, chime.play, {
    silent: silentHere,
    holdSeconds: () => (onLauncherRef.current || fromHomeRef.current ? dashboardConfig.home.eventSeconds : null),
  });
  const alertOn = alert.current !== null;
  // تنبيه الواتساب: بعد الطرحة (الطرحة ليها الأولوية)، وبيستنى لو لوحة أو شات مفتوح - the WhatsApp alert (kiln first)
  const waAlert = useWhatsAppAlerts({ blocked: paused, kilnBusy: alertOn || alert.pending > 0, playChime: chime.playSoft, muted: waMuted || silentHere, disabled: !waAllowed });
  const waOn = waAlert.active;
  // الضغط على الكارت بيفتح الشات بتاعه في صفحة الواتساب - clicking the card opens its chat on the WhatsApp page
  const [waOpenRequest, setWaOpenRequest] = useState<{ group: WaSpotGroup; nonce: number } | null>(null);
  // الطرحة بآخر بياناتها (الوزن ممكن يوصل بعدين من ERPNext) - the exit with its latest values (ERPNext may add the weight later)
  const alertExit = useMemo(() => {
    const cur = alert.current;
    if (!cur) return null;
    return production?.exits.find((e) => sameExit(e, cur)) ?? cur;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.current, production]);

  const changePage = useCallback((index: number, dir: 1 | -1 = 1) => {
    setDirection(dir);
    setPageIndex(index);
    setSwitchCount((count) => count + 1);
    const url = new URL(window.location.href);
    // اسم الصفحة مش رقمها، عشان لو الترتيب اتغير التلفزيون يفتح نفس الصفحة بعد الريفريش
    // The page id, not its number, so a reload after reordering still opens the same page
    url.searchParams.set("page", PAGES[index]?.id ?? String(index + 1));
    window.history.replaceState(null, "", url);
  }, [PAGES]);

  // كل اللوحات والبوب أب بتتقفل (🏠، أو تنقل بالأسهم / النقط من الهيدر وهو باين فوق اللوحة)
  // Close every panel / popup (🏠, or arrows / dots in the header, which stays visible above an open panel)
  const closePanels = useCallback(() => {
    setTreasuryOpen(false);
    setMonthSummaryOpen(false);
    setAttendanceSection(null);
    setHrReportsOpen(false);
    setHrInputOpen(false);
    setWallet(null);
    setCharityTarget(null);
    setStockItem(null);
    setSupplierName(null);
    setProductionTarget(null);
    setOperatorQrOpen(false);
    setRepQrOpen(false);
    setReceiptQrOpen(false);
    setOrdersOpen(false);
    setSalesDetailsOpen(false);
    setActivityDetailsOpen(false);
    setWaChatOpen(false);
    setKilnEditing(false);
    // اللوحات اللي جوه الصفحات نفسها (المناديب، الأحداث، الواتساب، حالة الفرن) بتقفل من الحدث ده
    // Modals owned by the pages themselves (reps, activity, WhatsApp, kiln status) close on this event
    announceGoHome();
  }, []);

  // تنقل بإيد (الأسهم / النقط / الكيبورد / السحب): مش "فتحة من كارت"، فمفيش رجوع تلقائي للرئيسية — التقليب بيشتغل
  // Manual navigation (arrows / dots / keys / swipe): not a tile launch, so no auto-return home — rotation runs
  const navigate = useCallback(
    (index: number, dir: 1 | -1 = 1) => {
      fromHomeRef.current = false;
      setLaunch(null);
      setMonthView(false);
      setDebtorsView(false);
      setAskDone(false);
      closePanels();
      changePage(index, dir);
    },
    [changePage, closePanels]
  );

  // ===== صفحة البداية - the launcher =====
  const router = useRouter();
  const homeIndex = PAGES.findIndex((p) => p.id === HOME_PAGE_ID);
  // 🛡️ سجل العمليات (للأدمن بس، من زرار الهيدر) - the operations log (the admin only, from the header button)
  const auditIndex = PAGES.findIndex((p) => p.id === "audit");
  // العلامة دي للصفحات اللي برّه الداشبورد بس (/customers)؛ هنا الحالة في الـ state - the mark is for pages outside only
  useEffect(() => clearLaunchMark(), []);
  // رجوع لصفحة البداية: كل اللوحات بتتقفل - back to the launcher: every panel closes
  const goHome = useCallback(() => {
    setLaunch(null);
    setMonthView(false);
    setDebtorsView(false);
    setAskDone(false);
    closePanels();
    if (homeIndex >= 0) changePage(homeIndex, -1);
  }, [homeIndex, changePage, closePanels]);
  // الضغط على كارت: الضغطة بتبان الأول (~170ms) وبعدين الصفحة (أو اللوحة) بتفتح - a tap shows first, then the page opens
  const launchingRef = useRef(false);
  const openFromLauncher = useCallback(
    (tile: HomeTileConfig) => {
      if (launchingRef.current) return;
      launchingRef.current = true;
      window.setTimeout(() => {
        launchingRef.current = false;
        const url = new URL(tile.href, window.location.origin);
        if (url.pathname === "/" && url.searchParams.get("view") === "month-summary") {
          setDebtorsView(false);
          setMonthView(true);
          setLaunch(Date.now());
          return;
        }
        if (url.pathname === "/" && url.searchParams.get("view") === "debtors") {
          setMonthView(false);
          setDebtorsView(true);
          setLaunch(Date.now());
          return;
        }
        if (url.pathname !== "/") {
          // صفحة تانية في الأبلكيشن (العملاء): الهيدر بتاعها بيعرف من العلامة - another route (customers): its header reads the mark
          setLaunchMark();
          router.push(inShare(tile.href));
          return;
        }
        // لينك الفلوس: الخزنة بتتفتح لوحة فوق صفحة البداية (صفحة الحضور مش في نطاقه)
        // The money link: the treasury opens as a panel over the launcher (the attendance page is out of its scope)
        if (access && !access.pages.includes("main") && url.searchParams.get("open") === "treasury") {
          setTreasuryOpen(true);
          setLaunch(Date.now());
          return;
        }
        const id = url.searchParams.get("page");
        const index = PAGES.findIndex((p) => p.id === id);
        if (index < 0) return;
        changePage(index, 1);
        const open = url.searchParams.get("open");
        if (open === "treasury") setTreasuryOpen(true);
        if (open === "month-summary") setMonthSummaryOpen(true);
        setLaunch(Date.now());
      }, 170);
    },
    [changePage, router, PAGES, access, inShare]
  );
  // 📱 الشريط اللي تحت + «المزيد»: كروت الرئيسية المسموحة (نفس الصلاحيات) + واتساب + سجل العمليات (الأدمن)
  // The bottom bar + "More": the allowed launcher tiles (same permissions) + WhatsApp + the operations log (admin)
  const mobileNav = useMemo<MobileNavItem[]>(() => {
    const tiles = access ? access.tiles.flatMap((id) => dashboardConfig.home.tiles.filter((t) => t.id === id)) : dashboardConfig.home.tiles;
    const items: MobileNavItem[] = homeIndex >= 0 ? [{ id: "home", title: "الرئيسية", onOpen: goHome }] : [];
    for (const t of tiles) items.push({ id: t.id, title: t.title, color: t.color, onOpen: () => (closePanels(), setMonthView(false), setDebtorsView(false), openFromLauncher(t)) });
    for (const id of ["whatsapp", "audit"]) {
      const i = PAGES.findIndex((p) => p.id === id);
      if (i >= 0) items.push({ id, title: PAGES[i].title, color: id === "whatsapp" ? "#22C55E" : "#F59E0B", onOpen: () => (closePanels(), setMonthView(false), setDebtorsView(false), navigate(i, 1)) });
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, PAGES, homeIndex, goHome, openFromLauncher, closePanels]);
  // 💬 لينك صفحة من رسالة: نفس فتح الكارت من غير تحميل - a page link in a message: opens like its tile, no reload
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const tile = dashboardConfig.home.tiles.find((t) => t.id === id);
      const i = PAGES.findIndex((p) => p.id === id);
      if (!tile && i < 0) return;
      e.preventDefault();
      closePanels();
      setMonthView(false);
      setDebtorsView(false);
      if (tile) openFromLauncher(tile);
      else navigate(i, 1);
    };
    window.addEventListener(OPEN_PAGE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PAGE_EVENT, onOpen);
  }, [PAGES, closePanels, openFromLauncher, navigate]);
  const mobileActive = monthView ? "month" : debtorsView ? "debtors" : treasuryOpen ? "treasury" : pageId ?? null;
  useMobileBack(fit.mobile);
  // الوضع بيتحفظ عشان الريفريش - the mode is saved for a reload
  useEffect(() => {
    try {
      window.localStorage.setItem(MODE_KEY, pageId === HOME_PAGE_ID || launch !== null || viewOpen ? "home" : "rotate");
    } catch {}
  }, [pageId, launch, viewOpen]);
  // رجعنا لصفحة البداية بأي طريقة (النقط / الأسهم) = خلاص - back on the launcher by any means = launch over
  useEffect(() => {
    if (pageId === HOME_PAGE_ID && launch !== null && !viewOpen) setLaunch(null);
  }, [pageId, launch, viewOpen]);
  // أي تقليب صفحة بيقفل شاشة ملخص الشهر والمدينين - any page switch closes the month summary / debtors views
  useEffect(() => {
    setMonthView(false);
    setDebtorsView(false);
  }, [pageIndex, switchCount]);
  useEffect(() => {
    if (!monthView) {
      setAskDone(false);
      setMonthDetail(false);
    }
  }, [monthView]);
  // "لا لسه": 60 ثانية كمان (حلقة جديدة) - "not yet": another 60 s (a new ring)
  const stayLonger = useCallback(() => {
    setAskDone(false);
    setLaunch(Date.now());
  }, []);

  // التنبيه: لو الصفحة مش متثبتة يروح لصفحة الإنتاج (والتقليب بيكمل بعده). لو متثبتة (📌) بيفضل مكانه:
  // الصوت بيشتغل وتوست صغير في الركن، والضغط عليه بيروح لصفحة الإنتاج
  // The alert: unpinned = jump to the production page (rotation resumes after). Pinned (📌) = stay put: the chime
  // still plays and a small corner toast shows; clicking it goes to production
  const productionIndex = PAGES.findIndex((p) => p.id === "production");
  const pinnedRef = useRef(eventLocked);
  pinnedRef.current = eventLocked;
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;
  const toastedKiln = useRef<string | null>(null);
  useEffect(() => {
    if (productionIndex < 0) return;
    const cur = alert.current;
    if (!cur) return;
    if (!pinnedRef.current) {
      if (pageIndexRef.current !== productionIndex) {
        if (PAGES[pageIndexRef.current]?.id === HOME_PAGE_ID) fromHomeRef.current = true;
        changePage(productionIndex, 1);
      }
      return;
    }
    // توست واحد لكل طرحة، ومش لو احنا أصلا على صفحة الإنتاج - one toast per exit, none when already on production
    if (pageIndexRef.current === productionIndex || toastedKiln.current === cur.id) return;
    toastedKiln.current = cur.id;
    addToast({
      icon: "🔥",
      title: `طرحة دخلت ${cur.kiln}`,
      sub: cur.type,
      color: "#ff6c00",
      onGo: () => changePage(productionIndex, 1),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.current]);

  // تنبيه الواتساب (spotlight): لو مش متثبتة يروح لصفحة الواتساب طول ما الكروت شغالة واللمعة، وبعدين يرجع للصفحة
  // اللي كان عليها. لو تنبيه طرحة جه في النص هو اللي بيكسب، والواتساب بيرجع بعده. لو متثبتة (📌): مفيش تنقل ولا كارت
  // كبير، توست صغير لكل كارت بس (والصوت زي ما هو، وساعات الهدوء جوه useWhatsAppAlerts)
  // The WhatsApp spotlight: unpinned = on the WhatsApp page while cards play and the flash runs, then back to the
  // previous page; a kiln alert in between wins and WhatsApp resumes after it. Pinned (📌) = no jump and no big card,
  // a small toast per card only (chime unchanged; quiet hours are handled inside useWhatsAppAlerts)
  const whatsappIndex = PAGES.findIndex((p) => p.id === "whatsapp");
  const waReturnRef = useRef<number | null>(null);
  const wasWaOn = useRef(false);
  useEffect(() => {
    if (whatsappIndex < 0) return;
    if (alertOn) {
      wasWaOn.current = false;
      waReturnRef.current = null;
      return;
    }
    if (waOn && !eventLocked) {
      if (!wasWaOn.current) waReturnRef.current = pageIndexRef.current !== whatsappIndex ? pageIndexRef.current : null;
      wasWaOn.current = true;
      if (pageIndexRef.current !== whatsappIndex) {
        if (PAGES[pageIndexRef.current]?.id === HOME_PAGE_ID) fromHomeRef.current = true;
        changePage(whatsappIndex, 1);
      }
    } else if (wasWaOn.current) {
      wasWaOn.current = false;
      const back = waReturnRef.current;
      waReturnRef.current = null;
      if (back !== null && !eventLocked && !fromHomeRef.current) changePage(back, -1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waOn, alertOn, eventLocked]);
  // الأحداث اللي جت من الرئيسية خلصت (كلها، واحدة ورا التانية) = رجوع للرئيسية - events from the launcher all done = home
  useEffect(() => {
    if (alertOn || waOn || !fromHomeRef.current) return;
    fromHomeRef.current = false;
    if (eventLocked) return; // اتثبتت أو اتفتحت من كارت في النص - pinned / opened from a tile meanwhile
    if (homeIndex >= 0 && pageIndexRef.current !== homeIndex) changePage(homeIndex, -1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertOn, waOn]);
  // ===== 🚚 طلبات تحميل العربيات المستنية (الداشبورد ولينك المبيعات) - pending van-load requests (dashboard + sales link) =====
  // الشارة الحمرا في الهيدر، صوت كل vanLoading.alertEveryMinutes طول ما فيه طلب مستني (🔕 على الرئيسية = ساكت)، وطلب
  // جديد وإحنا على الرئيسية (مش مكتومة ولا متثبتة) = نروح لصفحة المناديب home.eventSeconds ونرجع
  // The red header badge, a chime every vanLoading.alertEveryMinutes while one waits (🔕 on the launcher = silent), and a
  // new request while on the launcher (unmuted, not pinned) = jump to the sales page for home.eventSeconds and come back
  const vanPending = useVanLoadPending(vanOn);
  const vanTotal = vanPending.data?.total ?? 0;
  const salesIndex = PAGES.findIndex((p) => p.id === "sales");
  const silentRef = useRef(silentHere);
  silentRef.current = silentHere;
  const vanSeen = useRef<Set<number> | null>(null);
  const vanLastChime = useRef(0);
  const vanIdsKey = (vanPending.data?.ids ?? []).join(",");
  useEffect(() => {
    if (!vanOn || !vanPending.data) return;
    const ids = vanPending.data.ids;
    const first = vanSeen.current === null;
    const fresh = first ? [] : ids.filter((id) => !vanSeen.current!.has(id));
    vanSeen.current = new Set(ids);
    if (!fresh.length) return;
    if (!silentRef.current) {
      chime.play();
      vanLastChime.current = Date.now();
    }
    // من الرئيسية: نروح لصفحة المناديب ونرجع (نفس سلوك الأحداث) - from the launcher: visit the sales page and come back
    if (onLauncherRef.current && !launcherMuted && !pinnedRef.current && salesIndex >= 0 && !alertOn && !waOn) {
      fromHomeRef.current = true;
      changePage(salesIndex, 1);
      window.setTimeout(() => {
        if (!fromHomeRef.current || pageIndexRef.current !== salesIndex) return;
        fromHomeRef.current = false;
        if (homeIndex >= 0) changePage(homeIndex, -1);
      }, dashboardConfig.home.eventSeconds * 1000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanIdsKey]);
  useEffect(() => {
    if (!vanOn || vanTotal <= 0) return;
    const every = dashboardConfig.sales.vanLoading.alertEveryMinutes * 60_000;
    const id = window.setInterval(() => {
      if (silentRef.current || Date.now() - vanLastChime.current < every - 1000) return;
      chime.play();
      vanLastChime.current = Date.now();
    }, 15_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanTotal > 0, vanOn]);
  const openVanLoads = useCallback(() => {
    if (salesIndex >= 0 && pageIndexRef.current !== salesIndex) navigate(salesIndex, 1);
    const rep = vanPending.data?.oldestRep;
    if (rep) requestVanLoadOpen(rep);
  }, [salesIndex, navigate, vanPending.data?.oldestRep]);

  // ===== 🛎️ طلبات العملاء من /prices (الداشبورد ولينك المبيعات): الشارة، ولكل طلب جديد صوت وتوست (🔕 على الرئيسية = ساكت) =====
  // Customer orders from /prices (dashboard + sales link): the badge, and for each new one the chime and a toast (🔕 on the
  // launcher = silent)
  const orders = useNewOrders(ordersOn);
  const newOrders = orders.data?.total ?? 0;
  const ordersSeen = useRef<Set<number> | null>(null);
  const orderIdsKey = (orders.data?.ids ?? []).join(",");
  useEffect(() => {
    if (!ordersOn || !orders.data) return;
    const seen = ordersSeen.current;
    const fresh = seen ? orders.data.ids.filter((id) => !seen.has(id)) : [];
    ordersSeen.current = new Set(orders.data.ids);
    if (!fresh.length || silentRef.current) return;
    chime.play();
    addToast({
      icon: "🛎️",
      title: "طلب جديد من صفحة الأسعار",
      sub: `طلب رقم ${fresh[fresh.length - 1]}`,
      color: "#ff6c00",
      onGo: () => {
        if (salesIndex >= 0 && pageIndexRef.current !== salesIndex) navigate(salesIndex, 1);
        setOrdersOpen(true);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderIdsKey, !!orders.data]);
  const refreshOrders = orders.mutate;
  const ordersChanged = useCallback(() => void refreshOrders(), [refreshOrders]);
  const closeOrders = useCallback(() => setOrdersOpen(false), []);

  // تنقل بإيد في النص = خلاص مش راجعين للرئيسية - manual navigation meanwhile = no return home
  // متثبتة على صفحة تانية غير الواتساب: الكارت الكبير مستخبي - pinned on another page: the big card stays hidden
  const waSpotHidden = eventLocked && pageIndex !== whatsappIndex;
  const toastedWa = useRef<string | null>(null);
  const waKey = waAlert.current?.card.key ?? null;
  useEffect(() => {
    const spot = waAlert.current;
    if (!spot || whatsappIndex < 0 || !pinnedRef.current || pageIndexRef.current === whatsappIndex) return;
    if (toastedWa.current === spot.card.key) return;
    toastedWa.current = spot.card.key;
    const last = [...spot.card.messages].reverse().find((m) => !m.deleted);
    const preview = last?.text?.trim() || (last?.media ? (last.type === "image" ? "📷 صورة" : last.type === "audio" || last.type === "voice" ? "🎤 رسالة صوتية" : last.type === "video" ? "🎬 فيديو" : "📎 ملف") : "");
    addToast({
      icon: "💬",
      title: spot.card.sender || "رسالة جديدة",
      sub: spot.card.group.name,
      preview: spot.card.messages.length > 1 ? `${preview}${preview ? " · " : ""}+${spot.card.messages.length - 1} رسايل` : preview,
      kind: "wa",
      color: "#25D366",
      onGo: () => navigate(whatsappIndex, 1),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waKey]);
  const openFromSpotlight = useCallback(
    (group: WaSpotGroup) => {
      // نفضل على صفحة الواتساب والشات مفتوح - stay on the WhatsApp page with the chat open
      waReturnRef.current = null;
      setWaChatOpen(true);
      waAlert.drop();
      setWaOpenRequest({ group, nonce: Date.now() });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [waAlert.drop]
  );

  // الكيبورد: تحت / PageDown / الشمال = الجاية، فوق / PageUp / اليمين = اللي فاتت (وبتلف)
  // Keyboard: ArrowDown / PageDown / ArrowLeft = next, ArrowUp / PageUp / ArrowRight = previous (wraps around)
  useEffect(() => {
    const NEXT_KEYS = ["ArrowDown", "PageDown", "ArrowLeft"];
    const PREV_KEYS = ["ArrowUp", "PageUp", "ArrowRight"];
    const onKey = (e: KeyboardEvent) => {
      const step = NEXT_KEYS.includes(e.key) ? 1 : PREV_KEYS.includes(e.key) ? -1 : 0;
      if (paused || step === 0) return;
      // مش جوه خانة كتابة - not while typing in a field
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      e.preventDefault();
      navigate(stepNumbered(pageIndex, step as 1 | -1), step as 1 | -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pageIndex, paused, navigate, stepNumbered]);

  // التقليب التلقائي: كل صفحة بمدتها - auto rotate, each page for its own duration
  // (the timer restarts after every switch, manual or automatic)
  useEffect(() => {
    const seconds = PAGES[pageIndex]?.durationSeconds;
    const next = nextInRotation(pageIndex);
    // التنبيه شغال = التقليب واقف، ولما يخلص العداد بيبدأ من الأول - alert on = rotation held; afterwards the timer restarts
    if (paused || locked || alertOn || waOn || monthPickerOpen || !autoRotate || next === pageIndex || !(seconds > 0)) return;
    const timer = setTimeout(() => changePage(next, 1), seconds * 1000);
    return () => clearTimeout(timer);
  }, [pageIndex, switchCount, paused, locked, alertOn, waOn, monthPickerOpen, autoRotate, changePage, PAGES, nextInRotation]);

  // حركة التقليب: الجديدة بتدخل من تحت (الجاية) أو من فوق (اللي فاتت)، والقديمة بتخرج عكسها وهي بتختفي.
  // "حركة أقل" في الجهاز: من غير حركة، ظهور تدريجي بس
  // Switch animation: the new page enters from below (next) or above (previous), the old one leaves the other
  // way while fading. prefers-reduced-motion: no movement, the fade only
  useEffect(() => {
    const previous = prevPageRef.current;
    prevPageRef.current = pageIndex;
    if (switchCount === 0 || previous === pageIndex) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const options: KeyframeAnimationOptions = { duration: slideMs, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    const shift = direction * slideDistance;
    const entering = pageRefs.current[pageIndex]?.animate(
      [{ transform: `translateY(${shift}px)` }, { transform: "translateY(0)" }],
      options
    );
    const leaving = pageRefs.current[previous]?.animate(
      [{ transform: "translateY(0)" }, { transform: `translateY(${-shift}px)` }],
      options
    );
    return () => {
      entering?.finish();
      leaving?.finish();
    };
  }, [pageIndex, switchCount, direction, slideMs, slideDistance]);

  useEffect(() => {
    if (data && prevDataRef.current) {
      const prev = prevDataRef.current;

      // Check for changes in treasury balance
      if (data.treasury.balance !== prev.treasury.balance) {
        setFlashSection("treasury");
        setTimeout(() => setFlashSection(null), 500);
      }

      // Check for changes in management attendance
      if (data.attendance.management.present !== prev.attendance.management.present) {
        setFlashSection("attendance");
        setTimeout(() => setFlashSection(null), 500);
      }

      // Check for changes in workers attendance (with drivers, reps and guards)
      if (JSON.stringify(data.attendance) !== JSON.stringify(prev.attendance)) {
        setFlashSection("floorWorkers");
        setTimeout(() => setFlashSection(null), 500);
      }

      // Check for changes in charity funds
      if (JSON.stringify(data.charity) !== JSON.stringify(prev.charity)) {
        setFlashSection("charity");
        setTimeout(() => setFlashSection(null), 500);
      }
    }

    if (data) {
      prevDataRef.current = data;
    }
  }, [data]);

  // "غير متصل" بيظهر بس لو الجلب أو ERPNext فشل (مش وقت التحميل) - offline only when the fetch or ERPNext failed
  const isConnected = !error && !data?.erpOffline;

  const flashClass = (section: string) =>
    `min-h-0 ${flashSection === section ? "animate-flash" : ""}`;

  const renderPage = (id: string, loaded: DashboardData | undefined) => {
    if (id === HOME_PAGE_ID) return <LauncherPage active={pageId === HOME_PAGE_ID} onOpen={openFromLauncher} />;
    // باقي الصفحات محتاجة بيانات الداشبورد - every other page needs the dashboard data
    if (!loaded && !OWN_DATA_PAGES.has(id)) return null;
    const data = loaded as DashboardData; // صفحات OWN_DATA_PAGES مش بتستخدمه - the OWN_DATA_PAGES never read it
    switch (id) {
      case "main":
        // لينك الحضور: كروت الحضور بكل أزرارها (والتقارير)، من غير الخزنة و"اللي بيحصل دلوقتي" (دول برّه نطاقه)
        // The attendance link: the attendance cards with all their buttons (reports included), without the treasury and the
        // live feed (those are outside its scope)
        if (access && !access.treasury)
          return (
            <div data-m-stack className="grid gap-4 h-full" style={{ gridTemplateColumns: `minmax(0,${cols.management}fr) minmax(0,${cols.workers}fr)`, gridTemplateRows: "minmax(0,1fr)" }}>
              <div className={flashClass("attendance")}>
                {cards.attendance.missing ? (
                  <OfflineCard title="حضور الإدارة" />
                ) : (
                  <AttendanceSection data={data.attendance.management} updatedAt={data.updatedAt} offline={cards.attendance.offline} onOpen={() => setAttendanceSection("management")} />
                )}
              </div>
              <div className={flashClass("floorWorkers")}>
                {cards.attendance.missing ? (
                  <OfflineCard title="حضور عمال" />
                ) : (
                  <FloorWorkersSection data={data.attendance} offline={cards.attendance.offline} onOpenSection={setAttendanceSection} onOpenReports={shown("main.reports") ? () => setHrReportsOpen(true) : undefined} onHrInput={hrInput ? () => setHrInputOpen(true) : undefined} />
                )}
              </div>
            </div>
          );
        return (
          <div
            data-m-stack
            className="grid gap-4 h-full"
            style={{
              gridTemplateColumns: `minmax(0,${cols.treasury}fr) minmax(0,${cols.management}fr) minmax(0,${cols.workers}fr) minmax(0,${cols.activity}fr)`,
              gridTemplateRows: "minmax(0,1fr)",
            }}
          >
            <div className={flashClass("treasury")}>
              {cards.treasury.missing ? (
                <OfflineCard title="رصيد الخزنة" />
              ) : (
                <TreasurySection
                  data={data.treasury}
                  offline={cards.treasury.offline}
                  onOpen={() => setTreasuryOpen(true)}
                />
              )}
            </div>
            <div className={flashClass("attendance")}>
              {cards.attendance.missing ? (
                <OfflineCard title="حضور الإدارة" />
              ) : (
                <AttendanceSection
                  data={data.attendance.management}
                  updatedAt={data.updatedAt}
                  offline={cards.attendance.offline}
                  onOpen={() => setAttendanceSection("management")}
                />
              )}
            </div>
            <div className={flashClass("floorWorkers")}>
              {cards.attendance.missing ? (
                <OfflineCard title="حضور عمال" />
              ) : (
                <FloorWorkersSection
                  data={data.attendance}
                  offline={cards.attendance.offline}
                  onOpenSection={setAttendanceSection}
                  onOpenReports={shown("main.reports") ? () => setHrReportsOpen(true) : undefined} onHrInput={hrInput ? () => setHrInputOpen(true) : undefined}
                />
              )}
            </div>
            {/* اللي بيحصل دلوقتي (بيفضل شغال حتى والصفحة متقلبة) - the live feed (keeps running while pages rotate) */}
            <div className="min-h-0">
              {shown("treasury.activity") && <ActivityFeed active={pageId === "main"} onDetailsChange={setActivityDetailsOpen} />}
            </div>
          </div>
        );
      case "production":
        return (
          <ProductionPage
            data={production}
            lan={liveExits.lan}
            onOpen={setProductionTarget}
            alertExit={alertExit}
            alertPending={alert.pending}
            onDismissAlert={alert.dismiss}
            onKilnStatus={share || viewer?.can.kiln_status ? setKilnStatus : undefined}
            onEditingChange={setKilnEditing}
            active={pageId === "production"}
          />
        );
      case "stock":
        return <StockSection data={data.stock} className="h-full min-h-0" onOpenItem={setStockItem} />;
      case "sales": {
        // بيانات الشهر المختار (أو آخر شهر وصل وهو بيتحمّل — بيبهت شوية لحد ما يجي)
        // The picked month's data (or the last arrived month while loading — dimmed until it lands)
        const view = salesMonth ?? (data.sales && data.sales.month === selectedMonth ? data.sales : null);
        const stale = !!view && view.month !== selectedMonth;
        return (
          <SalesRepsSection
            data={view}
            month={selectedMonth}
            stale={stale || (!!salesMonthLoading && !view)}
            onDetailsChange={setSalesDetailsOpen}
            restore={cameBack?.repPanel}
            onRestored={onRepRestored}
          />
        );
      }
      case "distributors":
        return <DistributorsSection data={data.distributors ?? null} />;
      case "wallets":
        return <WalletsSection
            data={data.wallets ?? null}
            onOpenWallet={(card) => setWallet({ accountNumber: card.accountNumber, title: card.name })}
          />;
      case "suppliers":
        return <SuppliersPage active={pageId === "suppliers"} onOpen={setSupplierName} />;
      case "whatsapp":
        return (
          <WhatsAppPage
            active={pageId === "whatsapp"}
            onOverlayChange={setWaChatOpen}
            flash={waAlert.flash}
            openRequest={waOpenRequest}
            refreshKey={waAlert.activity}
            muted={waMuted}
            onToggleMute={toggleWaMute}
          />
        );
      case "audit":
        // 🛡️ سجل العمليات: للأدمن بس (الصفحة مش في القايمة لغيره، والسيرفر بيرفض) - the operations log: admin only
        return admin ? <ControlPage active={pageId === "audit"} onOverlayChange={setWaChatOpen} /> : null;
      case "charity":
        return (
          <div className={`h-full ${flashClass("charity")}`}>
            <CharitySection data={data.charity} onOpen={setCharityTarget} />
          </div>
        );
      default:
        return null;
    }
  };

  // شاشة صغيرة بالعرض (≥ 1024): الصفحة على لوحة 1920×1080 متصغرة بـ scale. 📱 موبايل / تابلت (واقف أو بالعرض): تصميم
  // الموبايل (الصفحة بتتزحلق لتحت + شريط تحت). الشاشات الكبيرة مفيش أي تغيير
  // A small landscape screen (≥ 1024): the page on a 1920x1080 canvas scaled down. Phone / tablet (portrait or
  // landscape): the mobile layout (the page scrolls down + a bottom bar). Large screens: unchanged
  const mobile = fit.mobile;

  const dashboard = (
    <div
      className={mobile ? "m-root relative min-h-[100dvh] flex flex-col bg-background" : `${fit.scale ? "" : "relative h-screen "}flex flex-col overflow-hidden bg-background`}
      style={
        fit.scale
          ? {
              position: "absolute",
              left: "50%",
              top: "50%",
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              transform: `translate(-50%, -50%) scale(${fit.scale})`,
            }
          : undefined
      }
    >
      {/* إضاءة خفيفة ورا الكروت (CSS بس) - soft ambient glow behind the cards (CSS only) */}
      {/* صفحة البداية: 3 بقع نور ملونة بتتحرك ببطء (برتقالي / تيل / بنفسجي) + ضلمة خفيفة على الأطراف
          The launcher: three slowly drifting colored lights (orange / teal / purple) + a faint vignette */}
      {pageId === HOME_PAGE_ID && (
        <div aria-hidden className="home-ambient">
          <span className="home-blob home-blob-1" />
          <span className="home-blob home-blob-2" />
          <span className="home-blob home-blob-3" />
          <span className="home-vignette" />
        </div>
      )}
      {ambient.enabled && (
        <div className="ambient-light" aria-hidden style={{ opacity: ambient.opacity }}>
          <span className="ambient-blob ambient-blob-1" />
          <span className="ambient-blob ambient-blob-2" />
          <span className="ambient-blob ambient-blob-3" />
        </div>
      )}

      <Header
        pinned={pinned && !onLauncher}
        launcherMute={onLauncher ? { muted: launcherMuted, onToggle: toggleLauncherMute } : undefined}
        waMuted={waMuted}
        isConnected={isConnected}
        page={monthView ? { id: "month", title: "ملخص الشهر" } : debtorsView ? { id: "debtors", title: "المدينون المتنوعون" } : PAGES[pageIndex]}
        pageNumber={viewOpen || NUMBERED.indexOf(pageIndex) < 0 ? undefined : NUMBERED.indexOf(pageIndex) + 1}
        pageCount={NUMBERED.length}
        pageTitles={NUMBERED_PAGES.map((p) => p.title)}
        onHome={goHome}
        onAudit={auditIndex >= 0 ? () => navigate(auditIndex, 1) : undefined}
        actions={
          <>
            {/* 🚚 طلبات تحميل مستنية: الضغط = صفحة المناديب ولوحة أقدم مندوب - pending van loads: tap = the sales page + the oldest rep's sheet */}
            {vanOn && vanTotal > 0 && (
              <button
                type="button"
                onClick={openVanLoads}
                className={`${pageId === "sales" ? "hdr-optional" : ""} relative px-3 py-1.5 rounded-xl border border-statusRed/80 bg-statusRed/15 text-white text-sm font-extrabold whitespace-nowrap shadow-[0_0_14px_rgba(239,68,68,0.5)] hover:bg-statusRed/25 transition-colors animate-pulse-dot`}
                aria-label={`${vanTotal} ${vanTotal === 1 ? "طلب تحميل" : "طلبات تحميل"}`}
                title="طلبات تحميل عربيات مستنية المراجعة"
              >
                🚚 <span className="font-numbers">{vanTotal}</span>
                {/* على صفحة المناديب الشارة على كارت كل مندوب كمان، فبتستخبى في أضيق درجة - on the reps page every card has its own badge, so this one may hide at the tightest step */}
                <span className="hdr-long"> {vanTotal === 1 ? "طلب تحميل" : "طلبات تحميل"}</span>
                <span className="hdr-short"> تحميل</span>
              </button>
            )}
            {/* المتصفح مانع الصوت: ضغطة واحدة بتفعله - the browser blocks sound: one click enables it */}
            {chime.needsUnlock && (
              <button
                type="button"
                onClick={chime.unlock}
                // صفحة الإنتاج على شاشة أضيق من 1600: الزرار ده بيستخبى وبيظهر 🔔 صغير جوه عمود الأزرار (عشان الساعة متتغطاش)
                // On the production page under 1600 wide this one hides; a small 🔔 shows in the button stack instead
                // hdr-optional = أول حاجة بتستخبى لو المكان مش مكفي حتى بالأيقونات - the first thing hidden if even icons don't fit
                className={`hdr-optional px-3 py-1.5 rounded-xl border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-sm font-bold whitespace-nowrap hover:bg-brandOrange/20 transition-colors ${
                  pageId === "production" ? "hidden min-[1600px]:inline-block" : ""
                }`}
                title="المتصفح مانع الصوت - اضغط عشان صوت الطرحة الجديدة يشتغل"
              >
                <span className="hdr-long">🔔 فعّل الصوت</span>
                <span className="hdr-short">🔔 الصوت</span>
                <span className="hdr-icon">🔔</span>
              </button>
            )}
            {/* منتقي الشهر: جنب الساعة بنفس ارتفاع أزرار الهيدر (زي صفحات العملاء). تحت 1800 عرض مفيش مكان جنب الساعة
                (الساعة كانت هتتزق تحت حبة الصفحة) فبيظهر جنب الحبة من اليمين - the month picker next to the clock at button
                height (like the customers pages); under 1800 wide there's no room there, so it sits right of the page pill */}
            {/* صفحة الإنتاج: "📱 شاشة الأوبريتر" وتحته "📊 ملخص الشهر" (فوق بعض، عشان الساعة والتاريخ يفضلوا باينين)
                The production page: the operator button with the month summary under it (stacked, so the clock stays visible) */}
            {/* صفحة المناديب: "📱 أبلكيشن المناديب" (QR) وتحته "👥 العملاء" (صفحة /customers كاملة) - the rep app QR, with the customers page under it */}
            {pageId === "sales" && (
              <div className="flex flex-col items-stretch gap-1">
                <div className="flex items-stretch gap-1">
                  <OperatorQrButton open={repQrOpen} setOpen={setRepQrOpen} app={REP_APP} className="flex-1" />
                  {/* 🔳 QR الفاتورة (نفس اللي على الفواتير ← /prices): صورة / PDF - the receipt QR (→ /prices): PNG / PDF */}
                  <button type="button" onClick={() => setReceiptQrOpen(true)} className="px-2 py-1 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors text-[13px] min-[1600px]:text-[14px] leading-tight font-bold text-gray-200 whitespace-nowrap" title="QR صفحة منتجاتنا وأسعارنا (اللي على الفواتير) — تحميل صورة أو PDF" aria-label="QR الفاتورة">
                    <QrCode size={15} className="inline -mt-0.5" />
                    <span className="hdr-long ms-1">QR</span>
                  </button>
                </div>
                <div className="flex items-stretch gap-1">
                  {/* جوه الأبلكيشن (من غير تحميل من الأول، وملء الشاشة بيفضل)، والصفحة متجهزة مسبقا - in-app, prefetched */}
                  {customersOn && (
                  <Link
                    href={inShare(`/customers?month=${selectedMonth}`)}
                    prefetch
                    className="flex-1 px-2 min-[1600px]:px-3 py-1 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors text-[13px] min-[1600px]:text-[14px] leading-tight font-bold text-gray-200 whitespace-nowrap text-center"
                    title="قاعدة بيانات العملاء بالمندوب والمنطقة"
                    aria-label="العملاء"
                  >
                    <span className="hdr-long">👥 العملاء</span>
                    <span className="hdr-short">👥 العملاء</span>
                    <span className="hdr-icon">👥</span>
                  </Link>
                  )}
                  {/* 🛎️ طلبات العملاء من /prices: الشارة = الجديد بس - customer orders from /prices: the badge = new ones only */}
                  {ordersOn && (
                    <button type="button" onClick={() => setOrdersOpen(true)} className="relative flex-1 px-2 py-1 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors text-[13px] min-[1600px]:text-[14px] leading-tight font-bold text-gray-200 whitespace-nowrap" title="طلبات العملاء من صفحة الأسعار" aria-label={newOrders > 0 ? `طلبات العملاء: ${newOrders} جديد` : "طلبات العملاء"}>
                      <span className="hdr-long">🛎️ الطلبات</span>
                      <span className="hdr-short">🛎️ الطلبات</span>
                      <span className="hdr-icon">🛎️</span>
                      {newOrders > 0 && <span className="absolute -top-1.5 -end-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-statusRed text-white text-[12px] font-extrabold font-numbers grid place-items-center">{badgeText(newOrders)}</span>}
                    </button>
                  )}
                </div>
              </div>
            )}
            {pageId === "production" && (
              <div className="flex flex-col items-stretch gap-1">
                <OperatorQrButton open={operatorQrOpen} setOpen={setOperatorQrOpen} />
                <div className="flex items-stretch gap-1">
                  <button
                    type="button"
                    onClick={() => setMonthSummaryOpen(true)}
                    className="flex-1 px-2 min-[1600px]:px-3 py-1 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors text-[13px] min-[1600px]:text-[14px] leading-tight font-bold text-gray-200 whitespace-nowrap"
                    title="ملخص الشهر والإنتاج بالساعة"
                  >
                    <span className="hdr-long">📊 ملخص الشهر</span>
                    <span className="hdr-short">📊 الشهر</span>
                    <span className="hdr-icon">📊</span>
                  </button>
                  {chime.needsUnlock && (
                    <button
                      type="button"
                      onClick={chime.unlock}
                      className="min-[1600px]:hidden px-2 rounded-xl border border-brandOrange/60 bg-brandOrange/10 text-[14px] leading-tight hover:bg-brandOrange/20"
                      title="فعّل الصوت — المتصفح مانع الصوت"
                      aria-label="فعّل الصوت"
                    >
                      🔔
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        }
        onPageChange={(i, dir) => navigate(NUMBERED[i], dir)}
        besidePill={pageId === "sales" ? monthPicker : undefined}
        nav={
          <PageNav
            pages={NUMBERED_PAGES}
            current={NUMBERED.indexOf(pageIndex)}
            onChange={(i, dir) => navigate(NUMBERED[i], dir)}
            pinned={pinned}
            onTogglePin={togglePin}
            showPin={!onLauncher}
          />
        }
        launch={
          launch === null
            ? null
            : monthView
              ? { key: launch, onHome: goHome, seconds: dashboardConfig.home.monthSummary.stayOpenSeconds, onExpire: () => setAskDone(true), paused: askDone || monthDetail }
              : { key: launch, onHome: goHome }
        }
      />

      <main className={mobile ? "m-main relative flex-1 px-3 pt-3" : "relative flex-1 min-h-0 p-4 overflow-hidden"}>
        {monthView && (
          <div className={mobile ? "m-view" : "absolute inset-0 z-[5] p-4"}>
            <MonthSummaryView onDetailChange={setMonthDetail} />
          </div>
        )}
        {debtorsView && (
          <div className={mobile ? "m-view" : "absolute inset-0 z-[5] p-4"}>
            <DebtorsView />
          </div>
        )}
        {ordersOpen && ordersOn && <OrderRequestsPanel summary={orders.data} canCancel={!share} onClose={closeOrders} onChanged={ordersChanged} />}
        {receiptQrOpen && <ReceiptQrModal onClose={() => setReceiptQrOpen(false)} />}
        {monthView && askDone && <StillHerePrompt seconds={dashboardConfig.home.monthSummary.askSeconds} onStay={stayLonger} onHome={goHome} />}
        {data || pageId === HOME_PAGE_ID || OWN_DATA_PAGES.has(pageId ?? "") ? (
          // كل الصفحات فوق بعض والحالية بس اللي ظاهرة - pages are stacked; only the active one is visible
          <div className={mobile ? "m-pages" : "relative h-full"}>
            {PAGES.map((page, index) => {
              const active = index === pageIndex && !viewOpen;
              // 📱 موبايل: الصفحة الحالية بس في مكانها (الباقي مستخبي بس متشال، عشان حالته تفضل) - mobile: only the active page in
              // the flow (the rest hidden but mounted, so their state stays)
              if (mobile)
                return (
                  <div key={page.id} ref={(el) => { pageRefs.current[index] = el; }} aria-hidden={!active} data-page={page.id} className={active ? "m-page" : "hidden"}>
                    {renderPage(page.id, data)}
                  </div>
                );
              return (
                <div
                  key={page.id}
                  ref={(el) => {
                    pageRefs.current[index] = el;
                  }}
                  aria-hidden={!active}
                  className={`absolute inset-0 transition-[opacity,visibility] ${
                    active ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
                  }`}
                  style={{ transitionDuration: `${slideMs}ms` }}
                >
                  {renderPage(page.id, data)}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-center h-full">
            {error ? (
              <LoadError title="مش قادرين نجيب بيانات الداشبورد" reason="السيرفر أو النت مش بيرد — بنحاول تاني لوحدنا كمان" onRetry={() => reloadDashboard()} />
            ) : (
              <p className="text-gray-400 text-xl">جاري تحميل البيانات...</p>
            )}
          </div>
        )}
      </main>

      {/* رسالة واتساب جديدة: الكارت الكبير - a new WhatsApp message: the big card */}
      <WaSpotlight
        spot={waSpotHidden || !waAllowed ? null : waAlert.current}
        pending={waAlert.pending}
        onDismiss={waAlert.dismiss}
        onOpen={openFromSpotlight}
        onExtend={waAlert.extend}
        onHold={waAlert.hold}
      />
      {/* تنبيهات صغيرة في الركن وقت ما الصفحة متثبتة (📌) - corner toasts while page is pinned */}
      <AlertToasts toasts={toasts} onClose={removeToast} />
      {attendanceSection && <AttendanceDetailsPanel section={attendanceSection} onClose={closeAttendance} />}
      {hrReportsOpen && <HrReportsPanel onClose={closeHrReports} />}
      {hrInputOpen && <HrInputPanel onClose={closeHrInput} />}
      {treasuryOpen && (
        <AccountDetailsPanel accountNumber={TREASURY_ACCOUNT_NUMBER} title="رصيد الخزنة" mode="recent" onClose={closeTreasury} extra={<RepTreasuriesLive />} />
      )}
      {wallet && <AccountDetailsPanel accountNumber={wallet.accountNumber} title={wallet.title} mode="months" onClose={closeWallet} />}
      {charityTarget && <CharityDetailsPanel target={charityTarget} onClose={closeCharity} />}
      {supplierName && <SupplierDetailsPanel key={supplierName} name={supplierName} onClose={closeSupplier} />}
      {monthSummaryOpen && production && <ProductionMonthPanel data={production} onClose={closeMonthSummary} onOpen={openFromMonth} />}
      {productionTarget && production && (
        <ProductionDetailsPanel data={production} target={productionTarget} onClose={closeProduction} />
      )}
      {stockItem && <StockDetailsPanel key={`${stockItem.group}|${stockItem.name}|${stockItem.variant ?? ""}`} target={stockItem} onClose={closeStockItem} />}
      {mobile && <MobileTabBar items={mobileNav} active={mobileActive} />}
    </div>
  );

  return <ShareScopeProvider share={shareInfo} viewer={viewer}>{fit.scale ? <div className="fixed inset-0 overflow-hidden bg-background">{dashboard}</div> : dashboard}</ShareScopeProvider>;
}
