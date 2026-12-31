"use client";

// صفحة البداية (الصفحة 1 في الداشبورد): كروت كبيرة للمس، كل كارت فيه رسمة ملونة كبيرة واسم الصفحة ورقم حي واحد
// (من نفس الـ APIs، كل home.refreshSeconds، وبتسأل بس والصفحة دي ظاهرة). مفيش سكرول: الكروت بتتقسم على المساحة،
// والصف الأخير لو ناقص بيتوسّط
// The launcher (dashboard page 1): big touch tiles, each with a large colorful drawing, the page name and one live
// number (from the existing APIs every home.refreshSeconds, only while this page is shown). No scrolling: tiles split
// the space evenly and a short last row is centered

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { suppliersFetcher } from "@/lib/fetch-json";
import { usePolling } from "@/lib/usePolling";
import { formatNumber } from "@/lib/format";
import { formatTons, summarize } from "@/lib/production-stats";
import { dashboardConfig } from "@/config/dashboard.config";
import type { DashboardData, HomeMetric, HomeTileConfig, ProductionData, SuppliersData, WaGroupsResponse } from "@/lib/types";
import type { CustomersData } from "@/lib/customer-types";
import type { MonthSummary } from "@/lib/month-summary-types";
import { fetchMonthSummary, monthSummaryKey } from "@/lib/month-summary-client";
import { currentMonth } from "@/lib/month";
import TileArt from "./TileArt";
import useSWR from "swr";
import type { MessagesPayload } from "@/lib/control-types";
import { isUnread } from "@/components/control/Threads";
import { useAccess, useShareHref, useShareScope, useViewer } from "@/lib/share-context";
import { DEBTORS_KEY, debtorsFetcher, SITE_STATS_URL } from "@/lib/page-keys";
import type { DebtorsData } from "@/lib/debtors";
import { shortWhen, syncIsLate } from "@/components/whatsapp/wa-common";

import { useNewOrders } from "@/lib/order-alerts";
import type { SiteStats } from "@/lib/order-requests";
import { SELL_URL, type SellToday } from "@/lib/sell-types";
import { navTiles } from "@/lib/nav-pages";
import { usePendingNewCustomers } from "@/components/NewCustomerBell";

const home = dashboardConfig.home;
const REFRESH_MS = home.refreshSeconds * 1000;
// العملاء متكيشين على السيرفر 5 دقايق، فمفيش لازمة نسأل أكتر من كده - customers are cached 5 min on the server anyway
const SITE_REFRESH_MS = Math.max(REFRESH_MS, 300_000); // زيارات الويب سايت كل 5 دقايق (الطلبات الجديدة أسرع) - website visits every 5 min (new orders are faster)
const CUSTOMERS_REFRESH_MS = Math.max(REFRESH_MS, dashboardConfig.customers.cacheMinutes * 60_000);
const SALES_TARGET_FALLBACK = 4000;

// لو الـ API رجّع error بنرمي عشان SWR يسيب آخر داتا سليمة - throw on an error status so SWR keeps the last good data
const fetcher = async <T,>(url: string): Promise<T> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// نص الليل النهارده بتوقيت القاهرة (ISO) - today's midnight in Cairo, as ISO
function cairoMidnightIso(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  const offset = wall - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")) - offset).toISOString();
}

// رسايل النهارده: الجروبات مرة، وبعدين نفس الـ API بـ seen = نص الليل لكل جروب (unread = رسايل النهارده). بعد أول مرة طلب واحد بس
// Today's messages: the groups once, then the same API with seen = midnight for every group (unread = today's messages).
// After the first time it is a single request
type WaToday = { messages: number; lastSyncAt: string | null };
let waGroupIds: string[] = [];
async function waTodayFetcher(): Promise<WaToday> {
  const load = (ids: string[]) => {
    const since = cairoMidnightIso();
    const seen = ids.map((id) => `${id}~${since}`).join(",");
    return fetcher<WaGroupsResponse>(`/api/wa/groups${seen ? `?seen=${encodeURIComponent(seen)}` : ""}`);
  };
  // اللي اتبعت في الطلب ده بالذات (طلب تاني ممكن يغيّر waGroupIds في نفس الوقت) - what this very request sent (another one may change waGroupIds meanwhile)
  const sent = waGroupIds;
  let data = await load(sent);
  // جروب جديد لسه مش معدود - a new group that was not counted yet
  if (data.groups.some((g) => !sent.includes(g.id))) {
    waGroupIds = data.groups.map((g) => g.id);
    data = await load(waGroupIds);
  }
  return { messages: data.groups.reduce((n, g) => n + (g.unread ?? 0), 0), lastSyncAt: data.lastSyncAt };
}

// ===== الرقم الحي - the live number =====
// syncAt = سطر «آخر مزامنة» بدل sub (الواتساب بس) - the "last sync" line instead of sub (WhatsApp only)
type Metric = { value: string; unit?: string; negative?: boolean; sub?: string; syncAt?: string | null };
// undefined = لسه بيحمّل، null = فشل (بيكتب "—") - undefined = loading, null = failed (shows "—")
type MetricState = Metric | null | undefined;

const money = (v: number) => formatNumber(Math.round(v));

function useHomeMetrics(active: boolean, tiles: HomeTileConfig[], shared: boolean, ordersOn: boolean): Record<HomeMetric, MetricState> {
  const needs = useMemo(() => new Set(tiles.map((t) => t.metric)), [tiles]);
  const needDashboard = ["attendance", "wood", "packaged", "sales", "wallets", "treasury", "charity"].some((m) => needs.has(m as HomeMetric));
  const needProduction = needs.has("production") || needs.has("productionMonth");
  const opts = { revalidateOnReconnect: true, refreshWhenOffline: true, shouldRetryOnError: true, errorRetryInterval: 20_000 };

  // نفس مفاتيح الداشبورد (/api/dashboard و /api/production) فـ SWR بيشارك الداتا ومفيش طلب زيادة
  // The same keys as the dashboard (/api/dashboard, /api/production): SWR shares the data, no extra requests
  const dash = usePolling<DashboardData>(needDashboard ? "/api/dashboard" : null, fetcher, REFRESH_MS, active, opts);
  const prod = usePolling<ProductionData>(needProduction ? "/api/production" : null, fetcher, REFRESH_MS, active, opts);
  const sup = usePolling<SuppliersData>(needs.has("suppliers") ? "/api/suppliers" : null, suppliersFetcher, REFRESH_MS, active, opts);
  const cust = usePolling<CustomersData>(needs.has("customers") ? "/api/customers" : null, fetcher, CUSTOMERS_REFRESH_MS, active, opts);
  const wa = usePolling<WaToday>(needs.has("whatsapp") ? "home:wa-summary" : null, waTodayFetcher, REFRESH_MS, active, opts);
  // نفس مفتاح شاشة المدينين فبتفتح جاهزة - the debtors view's own key, so it opens ready
  const debt = usePolling<DebtorsData>(needs.has("debtors") ? DEBTORS_KEY : null, debtorsFetcher, REFRESH_MS, active, opts);
  // ⚙️ إدارة المصنع: كام أونلاين + الرسايل الجديدة (من الجرس نفسه: null = قراية من الكاش من غير طلب) - the control tile: who is
  // online + the new messages (the bell's own data: null = read the cache, no request)
  const ctl = usePolling<{ online: number | null }>(needs.has("control") ? "/api/control?summary=1" : null, fetcher, REFRESH_MS, active, opts);
  const sell = usePolling<SellToday>(needs.has("sell") ? SELL_URL : null, fetcher, REFRESH_MS, active, opts);
  const site = usePolling<SiteStats>(needs.has("website") && ordersOn ? SITE_STATS_URL : null, fetcher, SITE_REFRESH_MS, active, opts);
  const { data: inbox } = useSWR<MessagesPayload>(needs.has("control") ? "/api/control/messages" : null, null);
  // ملخص الشهر بيتجهز في الخلفية (نفس مفتاح الشاشة) فبيفتح جاهز - the month summary is prefetched (the view's own key)
  // (لينك المشاركة مفيهوش ملخص الشهر - a share link has no month summary)
  usePolling<MonthSummary>(shared ? null : monthSummaryKey(currentMonth()), fetchMonthSummary, REFRESH_MS, active, opts);

  return useMemo(() => {
    // آخر داتا سليمة بتفضل ظاهرة لو التحديث فشل؛ مفيش داتا + فشل = "—" - the last good data stays; no data + error = "—"
    const state = <T,>(r: { data?: T; error?: unknown }, make: (d: T) => Metric | null): MetricState => {
      if (r.data !== undefined && r.data !== null) {
        try {
          return make(r.data);
        } catch {
          return null;
        }
      }
      return r.error ? null : undefined;
    };

    const out = {} as Record<HomeMetric, MetricState>;
    out.none = { value: "" };
    out.attendance = state(dash, (d) => {
      if (d.sections?.attendance === "missing") return null;
      const a = d.attendance;
      const groups = [a.management, a.workers, a.drivers, a.reps, a.guards];
      const present = groups.reduce((n, g) => n + (g?.present ?? 0), 0);
      const total = groups.reduce((n, g) => n + (g?.total ?? 0), 0);
      return { value: formatNumber(present), unit: `من ${formatNumber(total)}`, sub: "حاضر النهارده" };
    });
    out.wood = state(dash, (d) => {
      const wood = d.stock?.rawMaterials?.wood;
      if (!wood) return null;
      const q = (v?: number) => (typeof v === "number" ? v : 0);
      const total = wood.types.reduce((n, t) => n + (t.subTypes ? t.subTypes.reduce((s, x) => s + q(x.quantity), 0) : q(t.quantity)), 0);
      return { value: formatNumber(Math.round(total * 10) / 10), unit: wood.unit || "طن", negative: total < 0, sub: "إجمالي الخشب" };
    });
    // كل المنتجات اللي بالباكت مع بعض (كرتونة الفحم المضغوط برّه: وحدتها كرتونة) - every product counted in packets
    // together (the compressed carton is left out: its unit is a carton)
    out.packaged = state(dash, (d) => {
      const packaged = d.stock?.packaged;
      if (!packaged) return null;
      const total = packaged.filter((p) => p.unit === "باكت").reduce((n, p) => n + p.variants.reduce((s, v) => s + (Number.isFinite(v.quantity) ? v.quantity : 0), 0), 0);
      return { value: formatNumber(Math.round(total)), unit: "باكت", negative: total < 0, sub: "إجمالي المنتجات المعبأة" };
    });
    out.sales = state(dash, (d) => {
      if (!d.sales) return null;
      const target = d.sales.totalTarget > 0 ? d.sales.totalTarget : SALES_TARGET_FALLBACK;
      return { value: formatNumber(Math.round(d.sales.totalPackets)), unit: "باكت", negative: d.sales.totalPackets < 0, sub: `الشهر ده من ${formatNumber(target)}` };
    });
    out.wallets = state(dash, (d) => {
      const nums = (d.wallets?.list ?? []).map((w) => w.numbers).filter((n): n is NonNullable<typeof n> => !!n);
      if (nums.length === 0) return null;
      const total = nums.reduce((n, x) => n + x.balance, 0);
      return { value: money(total), unit: "ج.م", negative: total < 0 };
    });
    out.treasury = state(dash, (d) => {
      if (d.sections?.treasury === "missing") return null;
      return { value: money(d.treasury.balance), unit: "ج.م", negative: d.treasury.balance < 0 };
    });
    out.charity = state(dash, (d) => {
      if (!d.charity) return null;
      return { value: money(d.charity.totalBalance), unit: "ج.م", negative: d.charity.totalBalance < 0 };
    });
    out.production = state(prod, (d) => {
      return { value: formatTons(summarize(d).today.kg), unit: "طن خشب", sub: "خشب دخل الأفران النهارده" };
    });
    out.productionMonth = state(prod, (d) => ({ value: formatTons(summarize(d).month.kg), unit: "طن خشب", sub: "خشب دخل الأفران الشهر ده" }));
    out.suppliers = state(sup, (d) => {
      const settle = dashboardConfig.suppliers.settleThreshold;
      const owe = d.suppliers.filter((s) => s.balance >= settle).reduce((n, s) => n + s.balance, 0);
      return { value: money(owe), unit: "ج.م", sub: "لهم عندنا" };
    });
    out.customers = state(cust, (d) => ({ value: formatNumber(d.customers.length), unit: "عميل", sub: "إجمالي العملاء" }));
    out.whatsapp = state(wa, (d) => ({ value: formatNumber(d.messages), unit: "رسالة جديدة\nالنهارده", syncAt: d.lastSyncAt }));
    out.sell = state(sell, (d) => (d.invoices === null || d.total === null ? null : { value: formatNumber(d.invoices), unit: "فاتورة\nالنهارده", sub: `${money(d.total)} ج.م` }));
    out.website = ordersOn ? state(site, (d) => ({ value: formatNumber(d.visits.today), unit: "زيارة\nالنهارده", sub: `${formatNumber(d.orders.today)} طلب النهارده` })) : { value: "🔳", sub: "اللينك والـ QR" };
    out.debtors = state(debt, (d) => ({ value: money(d.total), unit: "ج.م", negative: d.total < 0, sub: "الرصيد لحد النهارده" }));
    out.control = state(ctl, (d) => {
      const fresh = inbox ? inbox.messages.filter((m) => isUnread(m, inbox.me)).length : null;
      const sub = fresh === null ? undefined : `${formatNumber(fresh)} رسالة جديدة`;
      return d.online === null ? { value: formatNumber(fresh ?? 0), unit: "رسالة جديدة" } : { value: formatNumber(d.online), unit: "أونلاين", sub };
    });
    return out;
  }, [dash, prod, sup, cust, wa, debt, ctl, inbox, sell, site, ordersOn]);
}

// آخر أرقام الكروت محفوظة على الجهاز: بتظهر على طول وقت الفتح (من غير skeleton) لحد ما الجديد يوصل، ولو طلب فشل
// بيفضل آخر رقم بدل "—"
// The tiles' last numbers kept on the device: shown at once on open (no skeleton) until fresh ones arrive, and kept
// instead of "—" when a request fails
const METRICS_KEY = "elsafwa:home-metrics";
function useSavedMetrics(live: Record<HomeMetric, MetricState>): Record<HomeMetric, MetricState> {
  const [saved, setSaved] = useState<Partial<Record<HomeMetric, Metric>>>({});
  useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem(METRICS_KEY) ?? "{}"));
    } catch {}
  }, []);
  useEffect(() => {
    const fresh = Object.fromEntries(Object.entries(live).filter(([, m]) => m)) as Partial<Record<HomeMetric, Metric>>;
    if (Object.keys(fresh).length === 0) return;
    try {
      const merged = { ...JSON.parse(localStorage.getItem(METRICS_KEY) ?? "{}"), ...fresh };
      localStorage.setItem(METRICS_KEY, JSON.stringify(merged));
    } catch {}
  }, [live]);
  return useMemo(() => {
    const out = { ...live };
    for (const key of Object.keys(saved) as HomeMetric[]) if (!out[key] && saved[key]) out[key] = saved[key];
    return out;
  }, [live, saved]);
}

// ===== كارت بيتضغط (موجة + scale) - a pressable card (ripple + scale); also used by the month summary boxes =====
export function PressCard({
  color,
  index,
  href,
  newTab,
  onActivate,
  onWarm,
  className = "",
  children,
}: {
  color: string;
  index: number;
  href: string;
  newTab?: boolean;
  onActivate: () => void;
  onWarm?: () => void; // الماوس فوقيه: الصفحة تبدأ تنزل قبل الضغطة - hovered: the page starts loading before the tap
  className?: string;
  children: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const ref = useRef<HTMLAnchorElement>(null);

  const down = (e: PointerEvent<HTMLAnchorElement>) => {
    setPressed(true);
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const id = Date.now() + Math.random();
    setRipples((r) => [...r.slice(-2), { id, x: e.clientX - rect.left, y: e.clientY - rect.top }]);
    window.setTimeout(() => setRipples((r) => r.filter((x) => x.id !== id)), 650);
  };
  const up = () => setPressed(false);

  return (
    <a
      ref={ref}
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener" : undefined}
      draggable={false}
      onPointerEnter={onWarm}
      onPointerDown={down}
      onPointerUp={up}
      onPointerLeave={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (newTab) return; // التاب الجديد لازم يتفتح من الضغطة نفسها - a new tab must open from the tap itself
        e.preventDefault();
        onActivate();
      }}
      className={`lt-tile${pressed ? " is-pressed" : ""} ${className}`}
      style={{ "--accent": color, "--i": index } as CSSProperties}
    >
      <span aria-hidden className="lt-glow" />
      {ripples.map((r) => (
        <span key={r.id} aria-hidden className="lt-ripple" style={{ left: r.x, top: r.y }} />
      ))}
      {children}
    </a>
  );
}

// 💬 «آخر مزامنة 2:05 م»: برتقالي لو كمبيوتر الـ IT متأخر (نفس قاعدة صفحة الواتساب)، وبيتفحص كل نص دقيقة حتى لو مفيش داتا جديدة
// "آخر مزامنة 2:05 م": orange when the IT PC is late (the WhatsApp page's own rule), re-checked every 30s even with no new data
function SyncLine({ at }: { at: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className={`lt-sub${syncIsLate(at, Math.max(now, Date.now())) ? " lt-late" : ""}`}>{at ? `آخر مزامنة ${shortWhen(at)}` : "لسه مفيش مزامنة"}</span>;
}

// عرض الكلام بالنسبة لحجم خطه (--len): الـ CSS بيصغر الخط بس لو الكلام أعرض من الكارت (.lt-title / .lt-value / .lt-sub)
// The text's width relative to its font size (--len): the CSS shrinks the type only when the text is wider than the tile
function useFitLen(text: string) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let live = true;
    const measure = () => {
      const el = ref.current;
      const size = el ? parseFloat(getComputedStyle(el).fontSize) : 0;
      if (live && el && size) el.style.setProperty("--len", ((el.scrollWidth + 1) / size).toFixed(3));
    };
    ref.current?.style.removeProperty("--len");
    measure();
    void document.fonts?.ready.then(() => (ref.current?.style.removeProperty("--len"), measure()));
    return () => {
      live = false;
    };
  }, [text]);
  return ref;
}

// ===== الكارت - a tile =====
function Tile({ tile, index, metric, badge, onOpen, onWarm }: { tile: HomeTileConfig; index: number; metric: MetricState; badge?: { n: number; label: string }; onOpen: (tile: HomeTileConfig) => void; onWarm: (tile: HomeTileConfig) => void }) {
  const shareHref = useShareHref();
  const title = useFitLen(tile.title);
  const value = useFitLen(`${metric?.value}${metric?.unit}`);
  const sub = useFitLen(metric?.sub ?? "");
  let number;
  if (tile.metric === "none") {
    number = <span className="lt-sub">{tile.newTab ? "بيفتح في تاب جديد ↗" : ""}</span>;
  } else if (metric === undefined) {
    number = <span className="lt-skel" aria-busy="true" />;
  } else {
    number = (
      <>
        <span className="lt-value" ref={value}>
          <b dir="ltr" className={`font-numbers${metric?.negative ? " lt-neg" : ""}`}>
            {metric?.value ?? "—"}
          </b>
          {metric?.unit && <span className={`lt-unit${metric.unit.includes("\n") ? " lt-unit-2" : ""}`}>{metric.unit}</span>}
        </span>
        {metric?.sub && <span className="lt-sub" ref={sub}>{metric.sub}</span>}
        {metric?.syncAt !== undefined && <SyncLine at={metric.syncAt} />}
      </>
    );
  }

  return (
    <PressCard color={tile.color} index={index} href={shareHref(tile.href)} newTab={tile.newTab} onActivate={() => onOpen(tile)} onWarm={() => onWarm(tile)}>
      {/* 🔴 مستني حد يفتحه - waiting to be opened */}
      {badge && badge.n > 0 && (
        <span className="lt-badge font-numbers" data-badge={tile.id} role="status" aria-label={`${badge.n} ${badge.label}`} title={`${badge.n} ${badge.label}`}>
          {badge.n > 99 ? "99+" : badge.n}
        </span>
      )}
      <span className="lt-art">
        <TileArt art={tile.art} />
      </span>
      <span className="lt-title" ref={title}>{tile.title}</span>
      <span className="lt-number">{number}</span>
    </PressCard>
  );
}

// كام كارت في كل صف: home.rows لو مجموعها = عدد الكروت، وإلا بتتوزع بالتساوي (الفرق كارت واحد) وكل صف مليان من غير فراغات
// Tiles per row: home.rows when it sums to the count, else spread evenly (a difference of one) with every row full, no gaps
function rowsOf(n: number): number[] {
  const set = home.rows ?? [];
  if (set.length > 0 && set.every((x) => x > 0) && set.reduce((a, b) => a + b, 0) === n) return set;
  const rows = n <= 4 ? 1 : n <= 10 ? 2 : Math.ceil(n / 5);
  return Array.from({ length: rows }, (_, r) => Math.floor(n / rows) + (r >= rows - (n % rows) ? 1 : 0));
}

export default function LauncherPage({ active, onOpen, onWarm }: { active: boolean; onOpen: (tile: HomeTileConfig) => void; onWarm: (tile: HomeTileConfig) => void }) {
  // كروت الصفحات المسموحة بترتيبها (لينك المشاركة: نطاقه بس) - the allowed pages' tiles in their order (a share link: its scope only)
  const access = useAccess();
  const { control, sells, hide, settings } = useViewer();
  const sell = sells.length > 0;
  const share = useShareScope();
  const tiles = useMemo(() => navTiles(access, control && !share, sell), [access, control, sell, share]);
  const rows = rowsOf(tiles.length);
  // 3 صفوف: الخط والرسمة أصغر سنة عشان كله يبان - three rows: slightly smaller type and art so everything fits
  const fit = rows.length >= 3 ? " lt-three" : "";
  const ordersOn = tiles.some((t) => t.id === "website") && (!!share || !hide.includes("sales.orders"));
  const metrics = useSavedMetrics(useHomeMetrics(active, tiles, !!access && !access.tiles.includes("month"), ordersOn));
  const orders = useNewOrders(ordersOn).data?.unopened ?? 0;
  const waiting = usePendingNewCustomers().pending;
  const pending = settings.newCustomerBell ? waiting : 0; // ⚙️ نفس إعداد الجرس - follows the bell's setting
  const badges: Record<string, { n: number; label: string }> = { website: { n: orders, label: "طلب جديد لسه متفتحش" }, sales: { n: pending, label: "عميل جديد مستني التأكيد" } };
  // كل صف لوحده (عرض الكارت = عرض الصف ÷ عدد كروته) - each row on its own (tile width = row width ÷ its tiles)
  let start = 0;
  return (
    <div className={`lt-grid${fit}`} data-n2={tiles.length % 2} data-n3={tiles.length % 3} style={{ "--rows": rows.length } as CSSProperties}>
      {rows.map((count, r) => {
        const row = tiles.slice(start, start + count);
        const first = start;
        start += count;
        return (
          <div key={r} className="lt-row" style={{ "--cols": count } as CSSProperties}>
            {row.map((tile, j) => (
              <Tile key={tile.id} tile={tile} index={first + j} metric={metrics[tile.metric]} badge={badges[tile.id]} onOpen={onOpen} onWarm={onWarm} />
            ))}
          </div>
        );
      })}
    </div>
  );
}
