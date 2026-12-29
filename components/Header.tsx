"use client";

import RefreshButton from "./RefreshButton";
import { useState, useEffect, useLayoutEffect, useRef, ReactNode, RefObject } from "react";
import { Bell, BellOff, ChartColumn, Factory, HandCoins, HandHeart, Globe, ReceiptText,
  House, UserCheck, LucideIcon, Maximize2, Minimize2, Network, Store, Truck, Users, Wallet, Warehouse, SlidersHorizontal, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { DATE_LOCALE } from "@/lib/format";
import { useShareHref } from "@/lib/share-context";
import { clearLaunchMark, hasLaunchMark, HOME_PAGE_ID, HOME_URL, RETURN_SECONDS } from "@/lib/home-launch";
import HomeReturnButton from "@/components/HomeReturnButton";
import { dashboardConfig } from "@/config/dashboard.config";
import UserChip, { type UserFit } from "./UserChip";
import MobileHeader from "./MobileHeader";
import { useViewportFit } from "@/lib/useViewportFit";

// 🪙 اللوجو المجسّم: 16 طبقة من نفس الصورة كل 0.5px (≈7.5px سُمك، من غير فراغات بينها حتى على الريتنا)، الوش اللي قدام
// واللي ورا في الطرفين والطبقات اللي في النص أغمق شوية = الحرف - the 3D logo: 16 layers of the same image every 0.5px
// (≈7.5px thick, no gaps even on retina), front and back faces at the ends and the middle layers a bit darker = the edge
const LOGO_LAYERS = 16;
const LOGO_STEP = 0.5;
const LOGO_HALF = ((LOGO_LAYERS - 1) * LOGO_STEP) / 2;
const LOGO_EDGE = Array.from({ length: LOGO_LAYERS - 2 }, (_, i) => +(LOGO_HALF - (i + 1) * LOGO_STEP).toFixed(2));
// أغمق في النص وأفتح ناحية الوشين - darkest in the middle, lighter toward the faces
const LOGO_EDGE_LIGHT = LOGO_EDGE.map((z) => +(0.42 + 0.28 * (Math.abs(z) / LOGO_HALF)).toFixed(2));

interface HeaderProps {
  // false بس لو جلب البيانات فشل - false only when the data fetch failed
  isConnected: boolean;
  // أزرار التنقل بين الصفحات (بتظهر في أقصى الشمال) - page navigation, shown at the far left
  nav?: ReactNode;
  // الصفحة الحالية (اسمها بيظهر في نص الهيدر) - current page, its title is shown in the header center
  page?: { id: string; title: string };
  // رقم الصفحة الحالية (من 1) وعدد الصفحات - current page number (1-based) and page count
  pageNumber?: number;
  pageCount?: number;
  // الصفحة متثبتة (التقليب واقف) - the page is pinned (rotation stopped)
  pinned?: boolean;
  // 🔕 تنبيهات الواتساب مكتومة على الشاشة دي - WhatsApp alerts are muted on this screen
  waMuted?: boolean;
  // 🔕 كتم الرئيسية (بيظهر على الرئيسية بس، جنب ملء الشاشة) - the launcher mute (launcher only, next to fullscreen)
  launcherMute?: { muted: boolean; onToggle: () => void };
  // الضغط على نقطة صفحة بيروح لها (index من 0) - clicking a page dot goes to that page (0-based index)
  onPageChange?: (index: number, dir: 1 | -1) => void;
  // أسامي الصفحات (للتلميح على النقط) - page titles (dot tooltips)
  pageTitles?: string[];
  // أزرار خاصة بالصفحة الحالية (جنب ملء الشاشة) - buttons for the current page (next to fullscreen)
  actions?: ReactNode;
  // مرجع اختياري لزرار ملء الشاشة (لقياس عناصر تانية) - optional ref to the fullscreen button (for measuring other elements)
  fullscreenButtonRef?: RefObject<HTMLButtonElement>;
  // حاجة جنب حبة اسم الصفحة من اليمين (ناحية اللوجو) من غير ما تحرّك الحبة - something just right of the page pill (toward the logo), the pill stays put
  besidePill?: ReactNode;
  // صفحة اتفتحت من كارت في صفحة البداية: 🏠 بحلقة عد (null = لأ). من غير البروب ده (صفحات برّه الداشبورد زي
  // /customers) الهيدر بيعرف لوحده من علامة sessionStorage
  // A page opened from a launcher tile: 🏠 with a countdown ring (null = no). Without this prop (pages outside the
  // dashboard such as /customers) the header reads the sessionStorage mark itself
  // seconds / onExpire / paused اختياري (شاشة ملخص الشهر: 60 ثانية وبعدين بتسأل) - optional (the month summary: 60 s, then asks)
  launch?: { key: number; onHome: () => void; seconds?: number; onExpire?: () => void; paused?: boolean } | null;
  // 🏠 من غير عد (الصفحة متفتحتش من كارت) - 🏠 without a countdown (the page wasn't opened from a tile)
  onHome?: () => void;
  onAudit?: () => void; // 🛡️ زرار سجل العمليات (الأدمن) - the operations-log button (the admin)
  bell?: React.ReactNode; // 🔔 جرس الصفحة دي بس (مبيعات المناديب: العملاء الجدد، الويب سايت: الطلبات) - this page's own bell only (reps' sales: new customers; website: orders)
}

// عرض خانة كل نقطة (مساحة الضغط) - each dot's slot width (click area)
const DOT_SLOT = "var(--dot-slot, 18px)";
// نفس ارتفاع الحبة في كل الصفحات (الرئيسية من غير نقط) - the same pill height on every page (the launcher has no dots)
const PILL_MIN_HEIGHT = 65;
// الشارة بتكبر تاني لما يبقى فيه مكان زيادة بالقدر ده - the badge grows back only with this much room to spare
const GROW_ROOM = 20;

// نقط الصفحات: نقطة لكل صفحة، والحالية حبة برتقاني بتتزحلق لمكانها - page dots; the current one is an orange pill that slides
function PageDots({ current, count, titles, onPick }: { current: number; count: number; titles?: string[]; onPick?: (index: number) => void }) {
  const { pageDotSize, pageDotActiveWidth } = dashboardConfig.sizes.header;
  return (
    <span className="relative flex items-center" style={{ height: DOT_SLOT }}>
      {/* الحبة البرتقاني (بتتحرك بـ transform) - the orange pill (moves by transform) */}
      <span
        aria-hidden
        className="page-dot-active absolute top-1/2 rounded-full bg-brandOrange shadow-[0_0_8px_rgba(255,122,0,0.75),0_0_16px_rgba(255,122,0,0.35)]"
        style={{
          right: `calc((${DOT_SLOT} - ${pageDotActiveWidth}px) / 2)`,
          width: pageDotActiveWidth,
          height: pageDotSize,
          marginTop: -pageDotSize / 2,
          transform: `translateX(calc(${-current} * ${DOT_SLOT}))`,
        }}
      />
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onPick?.(i)}
          title={titles?.[i] ? `${i + 1}. ${titles[i]}` : String(i + 1)}
          aria-label={`صفحة ${i + 1}${titles?.[i] ? ` — ${titles[i]}` : ""}`}
          aria-current={i === current ? "page" : undefined}
          className="group relative z-[1] flex items-center justify-center pointer-events-auto cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brandOrange/60"
          style={{ width: DOT_SLOT, height: DOT_SLOT }}
        >
          <span
            className={`rounded-full transition-colors duration-300 ${i === current ? "bg-transparent" : "bg-gray-500 group-hover:bg-gray-300"}`}
            style={{ width: pageDotSize, height: pageDotSize }}
          />
        </button>
      ))}
    </span>
  );
}

// أيقونة كل صفحة حسب الـ id بتاعها - icon for each page id
const PAGE_ICONS: Record<string, LucideIcon> = {
  home: House, // صفحة البداية - the launcher
  month: ChartColumn, // شاشة ملخص الشهر - the month summary view
  debtors: HandCoins, // شاشة المدينون المتنوعون - the sundry debtors view
  main: UserCheck, // الحضور - attendance
  production: Factory,
  stock: Warehouse,
  sales: Truck,
  distributors: Store,
  wallets: Wallet,
  charity: HandHeart,
  it: Network,
  audit: SlidersHorizontal, // ⚙️ إدارة المصنع - the control page
  whatsapp: MessageCircle,
  sell: ReceiptText, // 🧾 أبلكيشن البيع - the sales app chooser
  website: Globe, // 🌐 ويب سايت المصنع - the factory website
  customers: Users, // صفحة العملاء (/customers) برّه التقليب - the customers page (outside the rotation)
};

// يفتح أو يقفل ملء الشاشة (لو المتصفح رفض مفيش حاجة بتحصل) - enter or leave fullscreen (ignored if the browser refuses)
function toggleFullscreen() {
  const request = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  request?.catch((error) => console.log("Fullscreen error:", error));
}

export default function Header({ isConnected, nav, page, pageNumber, pageCount, pinned, waMuted, launcherMute, onPageChange, pageTitles, actions, fullscreenButtonRef, besidePill, launch, onHome, onAudit, bell }: HeaderProps) {
  const mobile = useViewportFit().mobile; // 📱 موبايل / تابلت: الهيدر المختصر (تحت) - phone / tablet: the compact header (below)
  const shareHref = useShareHref(); // لينك مشاركة: 🏠 بيفضل تحت /link/<اللينك> - a share link: 🏠 stays under /link/<link>
  const sizes = dashboardConfig.sizes.header;
  const [currentTime, setCurrentTime] = useState("");
  const [currentDate, setCurrentDate] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  // صفحة برّه الداشبورد اتفتحت من كارت (العلامة في sessionStorage) - a page outside the dashboard opened from a tile
  const router = useRouter();
  const [markedLaunch, setMarkedLaunch] = useState(false);
  // الساعة ثابتة في نفس المكان على كل الصفحات. أزرار الصفحة (بين الساعة وحبة الصفحة) بتصغر لو هتخبط في الحبة:
  // long = الاسم كامل، short = اسم قصير، icon = الأيقونة بس. بترجع long لما الصفحة أو عرض الشاشة يتغير
  // The clock is fixed on every page. The page's buttons (between the clock and the page pill) shrink if they would
  // hit the pill: long = full label, short = short label, icon = icon only. Back to long on page or width change
  const pillRef = useRef<HTMLDivElement>(null);
  // ارتفاع الهيدر في --hdr-h: كل اللوحات والبوب أب بتبدأ تحته، فالهيدر (و🏠) دايما باين ويتداس
  // The header height in --hdr-h: every modal / popup starts below it, so the header (and 🏠) stays visible and tappable
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    // على اللوحة المتصغّرة: اللي جواها بمقاسها هي، واللي برّاها (على الـ body) بمقاس الشاشة
    // On the scaled canvas: what is inside uses the canvas size, what sits on the body uses the screen size
    const canvas = el.closest<HTMLElement>("[data-canvas]");
    const set = () => {
      root.style.setProperty("--hdr-h", `${el.getBoundingClientRect().height}px`);
      canvas?.style.setProperty("--hdr-h", `${el.offsetHeight}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--hdr-h");
    };
  }, []);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<"long" | "short" | "icon" | "min">("long");
  useEffect(() => {
    const pill = pillRef.current?.getBoundingClientRect();
    const box = actionsRef.current?.getBoundingClientRect();
    if (!pill || !box || box.width === 0) return;
    // ولو الأيقونات مش كفاية: الحاجات الاختيارية (زي "فعّل الصوت") بتستخبى - if icons aren't enough: optional items hide
    if (box.right > pill.left - 8 && fit !== "min") setFit(fit === "long" ? "short" : fit === "short" ? "icon" : "min");
  });
  // 👤 شارة الأدمن: بتاخد أكبر مقاس يسيب 8px بينها وبين حبة الصفحة (كاملة ← الصورة + الاسم ← الصورة بس). بتتقاس تاني مع
  // أي تغيير في مقاس الهيدر أو الحبة (النقط بتترسم بعدين)، وبتكبر تاني لو المكان رجع
  // The admin badge takes the biggest size that leaves 8px to the page pill (full → photo + name → photo only).
  // Re-measured on any header / pill resize (the dots render later), and grows back when room returns
  const userRef = useRef<HTMLSpanElement>(null);
  const besideRef = useRef<HTMLDivElement>(null); // اللي جنب الحبة (الشهر في صفحة المناديب) - beside the pill (the month on the sales page)
  const [userFit, setUserFit] = useState<UserFit>("full");
  const userWidths = useRef<Partial<Record<UserFit, number>>>({});
  const [userTick, setUserTick] = useState(0);
  // المراقب بيتابع العناصر الحالية (الحبة ممكن تتبني من جديد) - the observer follows the current nodes (the pill may be re-created)
  const userRo = useRef<ResizeObserver | null>(null);
  const watched = useRef<Element[]>([]);
  useEffect(() => () => userRo.current?.disconnect(), []);
  useLayoutEffect(() => {
    const nodes = [headerRef.current, pillRef.current, besideRef.current, actionsRef.current, userRef.current].filter((n): n is NonNullable<typeof n> => !!n);
    if (nodes.length !== watched.current.length || nodes.some((n, i) => n !== watched.current[i])) {
      userRo.current?.disconnect();
      userRo.current = new ResizeObserver(() => setUserTick((t) => t + 1));
      nodes.forEach((n) => userRo.current!.observe(n));
      watched.current = nodes;
    }
  });
  useLayoutEffect(() => {
    const el = userRef.current;
    const box = el?.getBoundingClientRect();
    if (!el || !box || box.width === 0) return;
    userWidths.current[userFit] = box.width;
    const pill = pillRef.current?.getBoundingClientRect();
    // من غير حبة (مفيش صفحة): أزرار الشمال هي الحد - no pill: the left group is the limit
    const beside = besideRef.current?.getBoundingClientRect();
    const limit = Math.max(pill && pill.width > 0 ? pill.right : actionsRef.current?.getBoundingClientRect().right ?? 0, beside && beside.width > 0 ? beside.right : 0) + 8;
    const room = box.right - limit;
    const order: UserFit[] = ["full", "compact", "mini", "photo"];
    const i = order.indexOf(userFit);
    if (box.width > room && i < order.length - 1) return setUserFit(order[i + 1]);
    // أكبر مقاس اتقاس قبل كده وبيكفي. بزيادة GROW_ROOM: المكان نفسه بيفرق 12px بين المقاسات، ومن غيرها الشارة كانت بتكبر وتصغر
    // بلا نهاية عند عروض معينة والصفحة تقع - the biggest size measured before that fits, with GROW_ROOM to spare: the room itself
    // differs by 12px between sizes, and without it the badge grew and shrank forever at some widths and the page crashed
    const up = order.slice(0, i).find((f) => (userWidths.current[f] ?? Infinity) + GROW_ROOM <= room);
    if (up) setUserFit(up);
  }, [userFit, userTick, page?.id, page?.title]);
  useEffect(() => {
    setFit("long");
    const onResize = () => setFit("long");
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [page?.id, page?.title]);
  useEffect(() => {
    if (launch === undefined) setMarkedLaunch(hasLaunchMark());
  }, [launch]);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString(DATE_LOCALE, {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        })
      );
      setCurrentDate(
        now.toLocaleDateString(DATE_LOCALE, {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      );
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Wake Lock API to prevent screen from sleeping
  useEffect(() => {
    let wakeLock: WakeLockSentinel | null = null;

    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator) {
          wakeLock = await (navigator as Navigator & { wakeLock: { request: (type: string) => Promise<WakeLockSentinel> } }).wakeLock.request("screen");
        }
      } catch (err) {
        console.log("Wake Lock error:", err);
      }
    };

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (wakeLock !== null && document.visibilityState === "visible") {
        requestWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    // 🪙 اللوجو بيقف لما التاب يستخبى - the logo pauses while the tab is hidden
    const markHidden = () => document.documentElement.classList.toggle("tab-hidden", document.hidden);
    markHidden();
    document.addEventListener("visibilitychange", markHidden);

    return () => {
      document.removeEventListener("visibilitychange", markHidden);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (wakeLock) {
        wakeLock.release();
      }
    };
  }, []);

  // ملء الشاشة: الأيقونة بتتظبط من fullscreenchange (حتى لو خرجت بـ Esc)، وزرار F بيفتح/يقفل
  // Fullscreen: the icon follows fullscreenchange (also when leaving with Esc); the F key toggles it
  useEffect(() => {
    const update = () => setIsFullscreen(!!document.fullscreenElement);
    update();
    document.addEventListener("fullscreenchange", update);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "f" && e.key !== "F" && e.code !== "KeyF") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      e.preventDefault();
      toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const PageIcon = page ? PAGE_ICONS[page.id] : undefined;
  // 🔕 كتم الرئيسية (في مكان 🏠 على الرئيسية): الجرس مشطوب + "مكتوم" بالأحمر وهو شغال
  // The launcher mute (in the 🏠 spot on the launcher): crossed bell + red "مكتوم" when on
  const launcherMuteButton = launcherMute ? (
    <button
      type="button"
      onClick={launcherMute.onToggle}
      aria-pressed={launcherMute.muted}
      className={`w-[56px] h-[52px] rounded-xl border transition-colors flex flex-col items-center justify-center gap-0.5 ${
        launcherMute.muted ? "bg-statusRed/15 border-statusRed/70 text-statusRed hover:bg-statusRed/25" : "bg-background border-cardBorder text-gray-300 hover:bg-cardBorder"
      }`}
      title={launcherMute.muted ? "مكتوم: مفيش تنقل ولا صوت على الرئيسية — اضغط عشان ترجّع التنبيهات" : "كتم الرئيسية (مفيش تنقل ولا توست ولا صوت)"}
    >
      {launcherMute.muted ? <BellOff className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
      <span className="text-[11px] font-extrabold leading-none">{launcherMute.muted ? "مكتوم" : "كتم"}</span>
    </button>
  ) : null;

  // 📱 موبايل / تابلت: صف واحد (اللوجو + اسم الصفحة + 🔄 + المستخدم) وأزرار الصفحة تحته — الديسكتوب زي ما هو بالظبط
  // Phone / tablet: one row (logo + page title + 🔄 + user) with the page's buttons under it — the desktop exactly as it was
  if (mobile)
    return (
      <MobileHeader
        title={page?.title ?? "لوحة متابعة المصنع"}
        bell={bell}
        isConnected={isConnected}
        actions={besidePill || actions ? <>{besidePill}{actions}</> : undefined}
        onAudit={onAudit}
        auditActive={page?.id === "audit"}
      />
    );
  return (
    <header ref={headerRef} data-page={page?.id} data-many={(pageCount ?? 0) > 12 || undefined} className="hdr relative z-[110] shrink-0 bg-card border-b border-cardBorder px-6 py-3 flex items-center justify-between">
      {/* اسم الصفحة الحالية في النص (مش بيزود ارتفاع الهيدر) - current page title, centered without adding height */}
      {page && (
        <div ref={pillRef} style={{ minHeight: PILL_MIN_HEIGHT }} className="hdr-pill absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3 bg-background border border-brandOrange/50 shadow-[0_0_14px_rgba(255,122,0,0.35),0_0_44px_rgba(255,122,0,0.12)] rounded-full px-6 max-[1399px]:px-4 max-[1399px]:gap-2 py-1 pointer-events-none">
          {PageIcon && <PageIcon className="text-brandOrange shrink-0" size={sizes.pageTitleIconSize} />}
          <div className="flex flex-col items-center">
            <span
              className="font-extrabold whitespace-nowrap leading-tight max-[1399px]:!text-[22px] bg-gradient-to-l from-brandYellow to-brandOrange bg-clip-text text-transparent"
              style={{ fontSize: `${sizes.pageTitleFontSize}px` }}
            >
              {page.title}
            </span>
            {pageNumber && pageCount && (
              // نقط الصفحات + "1 / 6" - page dots + "1 / 6"
              <span className="flex items-center gap-2.5 whitespace-nowrap leading-none mt-0.5">
                <PageDots
                  current={pageNumber - 1}
                  count={pageCount}
                  titles={pageTitles}
                  onPick={(i) => i !== pageNumber - 1 && onPageChange?.(i, i > pageNumber - 1 ? 1 : -1)}
                />
                <span dir="ltr" className="font-numbers tabular-nums font-extrabold" style={{ fontSize: `${sizes.pageNumberFontSize}px` }}>
                  <span key={pageNumber} className="page-num-fade inline-block text-brandOrange">
                    {pageNumber}
                  </span>
                  <span className="text-gray-500"> / {pageCount}</span>
                </span>
              </span>
            )}
          </div>
          {/* "متثبتة" على شمال الحبة عشان متزحمش الرقم - the pinned chip on the pill's left so it doesn't crowd the number */}
          {pinned && (
            // تحت 1600 عرض مستخبي (زرار 📌 البرتقاني كفاية) عشان الساعة متستخباش - hidden under 1600 wide (the orange 📌 button says it) so the clock stays
            <span className="rounded-full bg-brandOrange/15 px-2 py-0.5 text-[13px] font-bold text-brandOrange whitespace-nowrap max-[1599px]:hidden">📌 متثبتة</span>
          )}
          {waMuted && (
            <span className="text-[16px] leading-none" title="تنبيهات الواتساب مكتومة على الشاشة دي" aria-label="الواتساب مكتوم">
              🔕
            </span>
          )}
          {besidePill && <div ref={besideRef} className="absolute left-full top-1/2 -translate-y-1/2 ml-4 pointer-events-auto">{besidePill}</div>}
        </div>
      )}

      {/* أضيق درجة للشارة: المسافة بينها وبين العنوان أصغر - the badge's tightest step: a smaller gap to the title */}
      <div className={`hdr-right flex items-center ${userFit === "photo" ? "gap-6 [&>.hdr-user]:-ms-3" : "gap-6"}`}>
        {/* اللوجو بيلف حوالين محوره الرأسي (3D) في كل الصفحات: وشين (قدام وورا) فالخلفية بتبان اللوجو نفسه مش مقلوب،
            أكبر 15% من غير ما يزود ارتفاع الهيدر
            The logo turns around its vertical axis (3D) on every page: two faces (front and back) so the back shows the
            logo itself, not a mirror; 15% bigger without adding header height */}
        {/* 🪙 سُمك حقيقي: نسخ من نفس الصورة ورا بعض على محور Z (الوسطانية أغمق = حرف مجسّم)، فلما يبقى بالجنب بيبان قرص
            مصمت مش بيختفي - real thickness: copies of the same image stacked along Z (the middle ones darker = an extruded
            edge), so edge-on it reads as a solid badge instead of vanishing */}
        <span className="home-logo-stage relative shrink-0" style={{ width: sizes.logoHeight, height: sizes.logoHeight }}>
          <span className="home-logo-tilt">
            <span className="home-logo">
              {LOGO_EDGE.map((z, i) => (
                <img
                  key={i}
                  src="/logo.png"
                  alt=""
                  aria-hidden
                  draggable={false}
                  className="home-logo-layer"
                  style={{ transform: `translateZ(${z}px)`, filter: `brightness(${LOGO_EDGE_LIGHT[i]})` }}
                />
              ))}
              <img src="/logo.png" alt="" aria-hidden draggable={false} className="home-logo-face home-logo-back" style={{ transform: `translateZ(${-LOGO_HALF}px) rotateY(180deg)` }} />
              <img src="/logo.png" alt="الصفوة" draggable={false} className="home-logo-face" style={{ transform: `translateZ(${LOGO_HALF}px)` }} />
            </span>
          </span>
        </span>
        <div>
          <h1
            className="font-bold text-white"
            style={{ fontSize: `${sizes.titleFontSize}px` }}
          >
            لوحة متابعة المصنع
          </h1>
          <p
            className="text-gray-400"
            style={{ fontSize: `${sizes.subtitleFontSize}px` }}
          >
            الصفوة
          </p>
        </div>
        {/* 👤 المستخدم الداخل + خروج - the signed-in user + sign out */}
        <span ref={userRef} className="hdr-user"><UserChip fit={userFit} onAudit={onAudit} auditActive={page?.id === "audit"} /></span>
      </div>

      {/* الشمال (من الطرف): ▲▼📌، ملء الشاشة، 🏠، مسافة، الساعة (ثابتة في كل الصفحات)، وبعدين أزرار الصفحة ناحية النص
          Left (from the edge): ▲▼📌, fullscreen, 🏠, a gap, the clock (fixed on every page), then the page's buttons */}
      <div className="hdr-left flex items-center gap-5 max-[1599px]:gap-3">
        {/* أزرار الصفحة + "غير متصل": بين الساعة وحبة الصفحة - the page buttons + "offline": between the clock and the pill */}
        <div ref={actionsRef} data-fit={fit} className="hdr-actions flex items-center gap-3 max-[1599px]:gap-2">
          {!isConnected && (
            <div title="غير متصل" className="hdr-offline flex items-center gap-2 bg-statusRed/10 px-3 py-1.5 rounded-xl border border-statusRed/50 whitespace-nowrap">
              <div className="w-2.5 h-2.5 rounded-full bg-statusRed" />
              <span className="text-statusRed text-sm font-semibold">غير متصل</span>
            </div>
          )}
          {actions}
        </div>

        {/* الساعة في صندوق عرضه ثابت (الثواني مش بتزقها) - the clock in a fixed-width box (seconds never shift it) */}
        <div className="hdr-clock text-left ml-6 shrink-0">
          <p className="font-bold text-white tabular-nums whitespace-nowrap max-[1599px]:!text-[26px]" style={{ fontSize: `${sizes.clockFontSize}px` }}>
            {currentTime}
          </p>
          <p className="text-gray-400 text-sm whitespace-nowrap">{currentDate}</p>
        </div>

        {/* 🏠 دايما في نفس المكان (جنب ملء الشاشة) على كل الصفحات، وعلى الرئيسية مكانه محجوز فاضي عشان مفيش حاجة تتحرك.
            الحلقة بتظهر بس لو الصفحة اتفتحت من كارت
            🏠 always in the same spot (next to fullscreen) on every page; on the launcher its space is kept empty so nothing
            shifts. The ring shows only when the page was opened from a tile */}
        {page?.id === HOME_PAGE_ID ? (
          <span className="home-return-slot">{launcherMuteButton}</span>
        ) : launch ? (
          <HomeReturnButton key={launch.key} seconds={launch.seconds ?? RETURN_SECONDS} onHome={launch.onHome} onExpire={launch.onExpire} paused={launch.paused} />
        ) : launch === undefined ? (
          <HomeReturnButton
            key={markedLaunch ? "marked" : "plain"}
            seconds={markedLaunch ? RETURN_SECONDS : undefined}
            onHome={() => {
              clearLaunchMark();
              router.push(shareHref(HOME_URL));
            }}
          />
        ) : (
          <HomeReturnButton key="plain" onHome={onHome ?? (() => router.push(shareHref(HOME_URL)))} />
        )}

        {/* 🔄 تحديث البيانات (جنب ملء الشاشة، نفس الشكل) - refresh data (next to fullscreen, same look) */}
        <RefreshButton />
        {bell}

        {/* زرار ملء الشاشة دايما ظاهر - the fullscreen button is always shown */}
        <button
          ref={fullscreenButtonRef}
          onClick={toggleFullscreen}
          className="p-2 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors"
          title={isFullscreen ? "خروج من ملء الشاشة (F)" : "ملء الشاشة (F)"}
        >
          {isFullscreen ? (
            <Minimize2 className="w-5 h-5 text-gray-300" />
          ) : (
            <Maximize2 className="w-5 h-5 text-gray-300" />
          )}
        </button>

        {/* مفيش ▲▼ (صفحة برّه التقليب): مكانها محجوز عشان الساعة و🏠 يفضلوا في نفس المكان
            No ▲▼ (a page outside the rotation): its space is kept so the clock and 🏠 stay put */}
        {nav ?? <span aria-hidden className="hdr-nav-slot" />}
      </div>
    </header>
  );
}
