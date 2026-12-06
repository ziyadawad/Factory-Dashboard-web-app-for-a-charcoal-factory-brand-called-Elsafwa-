"use client";

// شاشة البداية /home: لابتوب تاتش 15.6 بوصة، الضغط بالصباع بس. كروت كبيرة (3 صفوف × 4) كل كارت بيفتح صفحة،
// وتحت اسمه رقم حي واحد من نفس الـ APIs (كل home.refreshSeconds). مفيش سكرول خالص: كل حاجة بـ clamp()/vh
// The /home launcher: a 15.6" touch laptop, finger taps only. Big tiles (3 rows x 4), each opens a page and shows one
// live number from the existing APIs (every home.refreshSeconds). No scrolling at all: everything sized with clamp()/vh

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ChartColumn,
  Factory,
  HandHeart,
  Handshake,
  House,
  LayoutGrid,
  Maximize2,
  MessageCircle,
  Minimize2,
  Smartphone,
  Truck,
  Users,
  Vault,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { usePolling } from "@/lib/usePolling";
import { DATE_LOCALE, formatNumber } from "@/lib/format";
import { formatTons, summarize } from "@/lib/production-stats";
import { markFromHome } from "@/lib/home-launch";
import { dashboardConfig } from "@/config/dashboard.config";
import type { DashboardData, HomeMetric, HomeTileConfig, ProductionData, SuppliersData, WaGroupsResponse } from "@/lib/types";
import type { CustomersData } from "@/lib/customer-types";

const home = dashboardConfig.home;
const TILES = home.tiles;
const REFRESH_MS = home.refreshSeconds * 1000;
// العملاء متكيشين على السيرفر 5 دقايق، فمفيش لازمة نسأل أكتر من كده - customers are cached 5 min on the server anyway
const CUSTOMERS_REFRESH_MS = Math.max(REFRESH_MS, dashboardConfig.customers.cacheMinutes * 60_000);
const SALES_TARGET_FALLBACK = 4000;

const ICONS: Record<string, LucideIcon> = {
  House,
  Warehouse,
  Factory,
  Truck,
  Wallet,
  Vault,
  HandHeart,
  Handshake,
  Users,
  MessageCircle,
  ChartColumn,
  Smartphone,
};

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

// رسايل النهارده: الجروبات مرة، وبعدين نفس الـ API بـ seen = نص الليل لكل جروب (unread = رسايل النهارده)
// Today's messages: the groups once, then the same API with seen = midnight for every group (unread = today's messages)
async function waTodayFetcher(): Promise<number> {
  const first = await fetcher<WaGroupsResponse>("/api/wa/groups");
  const since = cairoMidnightIso();
  const seen = first.groups.map((g) => `${g.id}~${since}`).join(",");
  if (!seen) return 0;
  const counted = await fetcher<WaGroupsResponse>(`/api/wa/groups?seen=${encodeURIComponent(seen)}`);
  return counted.groups.reduce((n, g) => n + (g.unread ?? 0), 0);
}

// ===== الرقم الحي - the live number =====
type Metric = { label: string; value?: string; unit?: string; negative?: boolean; sub?: string };
// undefined = لسه بيحمّل، null = فشل (بيكتب "—") - undefined = loading, null = failed (shows "—")
type MetricState = Metric | null | undefined;

const money = (v: number) => formatNumber(Math.round(v));
const LABELS: Record<HomeMetric, string> = {
  attendance: "حاضر",
  wood: "إجمالي الخشب",
  production: "إنتاج النهارده",
  sales: "باكت الشهر",
  wallets: "إجمالي الخزن والمحافظ",
  treasury: "رصيد الخزنة",
  charity: "إجمالي أرصدة الصدقات",
  suppliers: "لهم عندنا",
  customers: "العملاء النشطين",
  whatsapp: "رسائل النهارده",
  productionMonth: "إنتاج الشهر",
  none: "",
};

function useHomeMetrics(): Record<HomeMetric, MetricState> {
  const needs = useMemo(() => new Set(TILES.map((t) => t.metric)), []);
  const needDashboard = ["attendance", "wood", "sales", "wallets", "treasury", "charity"].some((m) => needs.has(m as HomeMetric));
  const needProduction = needs.has("production") || needs.has("productionMonth");
  const opts = { revalidateOnReconnect: true, refreshWhenOffline: true, shouldRetryOnError: true, errorRetryInterval: 20_000 };

  const dash = usePolling<DashboardData>(needDashboard ? "/api/dashboard" : null, fetcher, REFRESH_MS, true, opts);
  const prod = usePolling<ProductionData>(needProduction ? "/api/production" : null, fetcher, REFRESH_MS, true, opts);
  const sup = usePolling<SuppliersData>(needs.has("suppliers") ? "/api/suppliers" : null, fetcher, REFRESH_MS, true, opts);
  const cust = usePolling<CustomersData>(needs.has("customers") ? "/api/customers" : null, fetcher, CUSTOMERS_REFRESH_MS, true, opts);
  const wa = usePolling<number>(needs.has("whatsapp") ? "home:wa-today" : null, waTodayFetcher, REFRESH_MS, true, opts);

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
    const m = (metric: HomeMetric, value: string, extra: Partial<Metric> = {}): Metric => ({ label: LABELS[metric], value, ...extra });

    const out = {} as Record<HomeMetric, MetricState>;
    out.none = { label: "" };
    out.attendance = state(dash, (d) => {
      if (d.sections?.attendance === "missing") return null;
      const a = d.attendance;
      const groups = [a.management, a.workers, a.drivers, a.reps, a.guards];
      const present = groups.reduce((n, g) => n + (g?.present ?? 0), 0);
      const total = groups.reduce((n, g) => n + (g?.total ?? 0), 0);
      return m("attendance", formatNumber(present), { unit: `من ${formatNumber(total)}` });
    });
    out.wood = state(dash, (d) => {
      const wood = d.stock?.rawMaterials?.wood;
      if (!wood) return null;
      const sum = (q?: number) => (typeof q === "number" ? q : 0);
      const total = wood.types.reduce((n, t) => n + (t.subTypes ? t.subTypes.reduce((s, x) => s + sum(x.quantity), 0) : sum(t.quantity)), 0);
      return m("wood", formatNumber(Math.round(total * 10) / 10), { unit: wood.unit || "طن", negative: total < 0 });
    });
    out.sales = state(dash, (d) => {
      if (!d.sales) return null;
      const target = d.sales.totalTarget > 0 ? d.sales.totalTarget : SALES_TARGET_FALLBACK;
      return m("sales", formatNumber(Math.round(d.sales.totalPackets)), { unit: `من ${formatNumber(target)}`, negative: d.sales.totalPackets < 0 });
    });
    out.wallets = state(dash, (d) => {
      const nums = (d.wallets?.list ?? []).map((w) => w.numbers).filter((n): n is NonNullable<typeof n> => !!n);
      if (nums.length === 0) return null;
      const total = nums.reduce((n, x) => n + x.balance, 0);
      return m("wallets", money(total), { unit: "ج.م", negative: total < 0 });
    });
    out.treasury = state(dash, (d) => {
      if (d.sections?.treasury === "missing") return null;
      return m("treasury", money(d.treasury.balance), { unit: "ج.م", negative: d.treasury.balance < 0 });
    });
    out.charity = state(dash, (d) => {
      if (!d.charity) return null;
      return m("charity", money(d.charity.totalBalance), { unit: "ج.م", negative: d.charity.totalBalance < 0 });
    });
    out.production = state(prod, (d) => {
      const s = summarize(d);
      const working = d.kilns.filter((k) => k.status === "working").length;
      return m("production", formatTons(s.today.kg), { unit: "طن", sub: `أفران شغالة ${working}/${d.kilns.length}` });
    });
    out.productionMonth = state(prod, (d) => m("productionMonth", formatTons(summarize(d).month.kg), { unit: "طن" }));
    out.suppliers = state(sup, (d) => {
      const settle = dashboardConfig.suppliers.settleThreshold;
      const owe = d.suppliers.filter((s) => Math.abs(s.balance) >= settle && s.balance > 0).reduce((n, s) => n + s.balance, 0);
      return m("suppliers", money(owe), { unit: "ج.م" });
    });
    out.customers = state(cust, (d) => m("customers", formatNumber(d.customers.filter((c) => c.activity === "active").length), { unit: "عميل" }));
    out.whatsapp = state(wa, (n) => m("whatsapp", formatNumber(n), { unit: "رسالة" }));
    return out;
  }, [dash, prod, sup, cust, wa]);
}

// ===== الهيدر: لوجو بيلف + الاسم يمين، ساعة كبيرة في النص - the header: spinning logo + name right, big clock centered =====
function useClock() {
  const [now, setNow] = useState<{ time: string; date: string } | null>(null);
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow({
        time: d.toLocaleTimeString(DATE_LOCALE, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }),
        date: d.toLocaleDateString(DATE_LOCALE, { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
      });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function FullscreenButton() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement);
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const toggle = () => {
    const req = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    req?.catch(() => {});
  };
  const Icon = full ? Minimize2 : Maximize2;
  return (
    <button type="button" onClick={toggle} className="home-fs" aria-label={full ? "خروج من ملء الشاشة" : "ملء الشاشة"}>
      <Icon className="home-fs-icon" />
    </button>
  );
}

// ===== الكارت - a tile =====
function Tile({ tile, index, metric, onGo }: { tile: HomeTileConfig; index: number; metric: MetricState; onGo: (tile: HomeTileConfig) => void }) {
  const Icon = ICONS[tile.icon] ?? LayoutGrid;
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

  let body;
  if (tile.metric === "none") {
    body = <span className="home-tile-hint">{tile.newTab ? "بيفتح في تاب جديد ↗" : ""}</span>;
  } else if (metric === undefined) {
    body = (
      <span className="home-tile-metric" aria-busy="true">
        <span className="home-skel" />
      </span>
    );
  } else {
    body = (
      <span className="home-tile-metric">
        <span className="home-tile-label">{LABELS[tile.metric]}</span>
        <span className="home-tile-value">
          <b dir="ltr" className={`font-numbers ${metric?.negative ? "text-statusRed" : ""}`}>
            {metric?.value ?? "—"}
          </b>
          {metric?.unit && <span className="home-tile-unit">{metric.unit}</span>}
        </span>
        {metric?.sub && <span className="home-tile-sub">{metric.sub}</span>}
      </span>
    );
  }

  return (
    <a
      ref={ref}
      href={tile.href}
      target={tile.newTab ? "_blank" : undefined}
      rel={tile.newTab ? "noopener" : undefined}
      draggable={false}
      onPointerDown={down}
      onPointerUp={up}
      onPointerLeave={up}
      onPointerCancel={up}
      onClick={(e) => {
        if (tile.newTab) return; // التاب الجديد لازم يتفتح من الضغطة نفسها - a new tab must open from the tap itself
        e.preventDefault();
        onGo(tile);
      }}
      className={`home-tile${pressed ? " is-pressed" : ""}`}
      style={{ "--accent": tile.color, animationDelay: `${index * 45}ms` } as CSSProperties}
    >
      <span aria-hidden className="home-tile-glow" />
      {ripples.map((r) => (
        <span key={r.id} aria-hidden className="home-ripple" style={{ left: r.x, top: r.y }} />
      ))}
      <span className="home-tile-icon">
        <Icon strokeWidth={1.9} />
      </span>
      <span className="home-tile-title">{tile.title}</span>
      {body}
    </a>
  );
}

export default function HomeLauncher() {
  const router = useRouter();
  const clock = useClock();
  const metrics = useHomeMetrics();
  const going = useRef(false);

  // التاب ده اتفتح منه الشاشة الرئيسية: الصفحات بعده فيها 🏠 وبترجع لوحدها - mark the tab: later pages show 🏠 and auto-return
  useEffect(() => {
    markFromHome();
    going.current = false;
    for (const t of TILES) if (!t.newTab) router.prefetch(t.href);
  }, [router]);

  // من غير زووم بالصوابع / Ctrl+عجلة، ومن غير منيو الضغطة الطويلة - no pinch / ctrl+wheel zoom, no long-press menu
  useEffect(() => {
    const noMulti = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const noCtrlWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    const noZoomKeys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "0"].includes(e.key)) e.preventDefault();
    };
    const noMenu = (e: Event) => e.preventDefault();
    document.addEventListener("touchmove", noMulti, { passive: false });
    document.addEventListener("gesturestart", noMenu as EventListener, { passive: false } as AddEventListenerOptions);
    window.addEventListener("wheel", noCtrlWheel, { passive: false });
    window.addEventListener("keydown", noZoomKeys);
    document.addEventListener("contextmenu", noMenu);
    return () => {
      document.removeEventListener("touchmove", noMulti);
      document.removeEventListener("gesturestart", noMenu as EventListener);
      window.removeEventListener("wheel", noCtrlWheel);
      window.removeEventListener("keydown", noZoomKeys);
      document.removeEventListener("contextmenu", noMenu);
    };
  }, []);

  // الضغطة بتبان الأول (scale + موجة) وبعدين بيروح - the press shows first (scale + ripple), then navigates
  const go = useCallback(
    (tile: HomeTileConfig) => {
      if (going.current) return;
      going.current = true;
      window.setTimeout(() => router.push(tile.href), 170);
      // لو الصفحة مافتحتش (مثلا رجع بسرعة) الضغطة الجاية تشتغل - allow another tap if navigation didn't happen
      window.setTimeout(() => (going.current = false), 2500);
    },
    [router]
  );

  const n = TILES.length;
  const cols = n <= 4 ? Math.max(1, n) : n <= 6 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(n / cols));

  return (
    <div className="home-root">
      <div aria-hidden className="home-ambient">
        <span className="home-blob home-blob-1" />
        <span className="home-blob home-blob-2" />
        <span className="home-blob home-blob-3" />
        <span className="home-vignette" />
      </div>

      <header className="home-header">
        <div className="home-brand">
          <span className="home-logo-wrap">
            <span aria-hidden className="home-logo-glow" />
            <img src="/logo.png" alt="الصفوة" className="home-logo" draggable={false} />
          </span>
          <span className="home-brand-text">
            <span className="home-brand-title">لوحة متابعة المصنع</span>
            <span className="home-brand-sub">الصفوة</span>
          </span>
        </div>
        <div className="home-clock">
          <span className="home-clock-time font-numbers">{clock?.time ?? " "}</span>
          <span className="home-clock-date">{clock?.date ?? " "}</span>
        </div>
        <div className="home-header-end">
          <FullscreenButton />
        </div>
      </header>

      <main
        className="home-grid"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
      >
        {TILES.map((tile, i) => (
          <Tile key={tile.id} tile={tile} index={i} metric={metrics[tile.metric]} onGo={go} />
        ))}
      </main>
    </div>
  );
}
