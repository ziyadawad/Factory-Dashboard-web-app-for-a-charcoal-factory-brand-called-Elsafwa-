"use client";

// شاشة "ملخص الشهر" (من كارت ملخص الشهر في صفحة البداية): دواير كبيرة متحركة (حلقة بتتملي + الرقم بيعد) لكل رقم،
// ومجموعة دواير صغيرة لرصيد الخشب بالنوع. منتقي شهر، ومفيش ضغط على الدواير. البيانات من /api/month-summary (كاش 5 دقايق)
// The "ملخص الشهر" view (from the launcher tile): big animated circles (a filling ring + a counting number), one per
// figure, and a group of small circles for the wood stock by type. A month picker; the circles aren't tappable.
// Data from /api/month-summary (5 min cache)
import { useEffect, useRef, useState, type CSSProperties } from "react";
import useSWR from "swr";
import MonthPicker from "@/components/customers/MonthPicker";
import { formatTime12 } from "@/lib/format";
import { currentMonth } from "@/lib/month";
import type { CircleId, MonthSummary, SummaryCircle } from "@/lib/month-summary-types";
import TileArt from "./TileArt";

// الحلقة بتتملي على قد الرقم مقارنة بنفس الفترة الشهر اللي فات (أكتر منها = مليانة) - the ring fills relative to last month
const CIRCLES: { id: CircleId; title: string; unit: string; art: string; color: string; decimals?: number }[] = [
  { id: "packets", title: "باكت مبيوع الشهر", unit: "باكت", art: "stock", color: "#FF7A00" },
  { id: "salesValue", title: "قيمة المبيعات", unit: "ج.م", art: "sales", color: "#38BDF8" },
  { id: "collected", title: "المحصّل الشهر ده", unit: "ج.م", art: "treasury", color: "#22C55E" },
  { id: "production", title: "إنتاج الشهر", unit: "طن فحم", art: "production", color: "#3B82F6", decimals: 2 },
  { id: "woodIn", title: "خشب وارد", unit: "طن", art: "logs", color: "#C8873A", decimals: 1 },
  { id: "woodUsed", title: "خشب مستهلك", unit: "طن", art: "fire", color: "#F97316", decimals: 1 },
  { id: "charity", title: "صرف الصدقات", unit: "ج.م", art: "charity", color: "#EC4899" },
  { id: "vehicleMaint", title: "صيانة عربيات", unit: "ج.م", art: "vehicle", color: "#06B6D4" },
  { id: "factoryMaint", title: "صيانة مصنع", unit: "ج.م", art: "factory", color: "#F59E0B" },
  { id: "salaries", title: "رواتب لحد النهارده", unit: "ج.م", art: "salary", color: "#A78BFA" },
  { id: "expenses", title: "مصروفات الشهر الإجمالية", unit: "ج.م", art: "expenses", color: "#EF4444" },
];
// ألوان أنواع الخشب (زي ألوان الأنواع في الإنتاج) - wood type colors (like the production type colors)
const WOOD_COLORS: Record<string, string> = { برتقال: "#F97316", مانجو: "#FACC15", جوافة: "#F43F5E", بلدي: "#22C55E", "بيت نار": "#C8873A" };
const WOOD_FALLBACK = ["#14B8A6", "#A78BFA", "#38BDF8"];

const REFRESH_MS = 5 * 60_000;
const fetcher = async (url: string): Promise<MonthSummary> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const fmt = (v: number, decimals = 0) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

// الرقم بيعد من القديم للجديد (~1.2 ثانية) - the number counts from the old value to the new one (~1.2 s)
function useCountTo(target: number | null): number | null {
  const [shown, setShown] = useState<number | null>(target === null ? null : 0);
  const from = useRef(0);
  useEffect(() => {
    if (target === null) {
      setShown(null);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1200);
      const eased = 1 - (1 - t) ** 3;
      setShown(a + (target - a) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

// حلقة: بتبدأ فاضية وتتملي لحد frac - a ring that starts empty and fills to frac
function Ring({ frac, color, width = 11 }: { frac: number; color: string; width?: number }) {
  const R = 100 - width / 2 - 4;
  const C = 2 * Math.PI * R;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(Math.max(0, Math.min(1, frac))));
    return () => cancelAnimationFrame(id);
  }, [frac]);
  return (
    <svg viewBox="0 0 200 200" className="mc-ring-svg" aria-hidden>
      <circle cx="100" cy="100" r={R} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={width} />
      <circle
        cx="100"
        cy="100"
        r={R}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - shown)}
        className="mc-ring-arc"
        transform="rotate(-90 100 100)"
      />
    </svg>
  );
}

// ▲ أخضر / ▼ أحمر بالنسبة عن الشهر اللي فات - ▲ green / ▼ red with the % vs last month
function Trend({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) return <span className="mc-trend is-flat">— مفيش مقارنة</span>;
  const up = pct > 0;
  return (
    <span className={`mc-trend font-numbers ${pct === 0 ? "is-flat" : up ? "is-up" : "is-down"}`} dir="ltr">
      {pct === 0 ? "■" : up ? "▲" : "▼"} {Math.abs(pct).toLocaleString("en-US", { maximumFractionDigits: 1 })}%
    </span>
  );
}

function BigCircle({ meta, data, loading, index }: { meta: (typeof CIRCLES)[number]; data: SummaryCircle | null | undefined; loading: boolean; index: number }) {
  const value = data?.value ?? null;
  const shown = useCountTo(value);
  const frac = value === null ? 0 : data?.prev && data.prev > 0 ? value / data.prev : value > 0 ? 1 : 0;
  const text = shown === null ? "—" : fmt(shown, meta.decimals);
  // الأرقام الطويلة بتصغر شوية عشان تفضل جوه الدايرة - long numbers shrink a little to stay inside the circle
  const len = (value === null ? "—" : fmt(value, meta.decimals)).length;
  return (
    <div className="mc-cell" style={{ "--accent": meta.color, "--i": index } as CSSProperties}>
      <div className="mc-ring-box">
        <div className="mc-ring">
          <span aria-hidden className="mc-ring-glow" />
          <Ring frac={frac} color={meta.color} />
          <div className="mc-center">
            <span className="mc-art">
              <TileArt art={meta.art} />
            </span>
            {loading ? (
              <span className="lt-skel mc-skel" aria-busy="true" />
            ) : (
              <>
                <b dir="ltr" className={`mc-value font-numbers${value !== null && value < 0 ? " lt-neg" : ""}`} style={{ "--len": Math.max(len, 5) } as CSSProperties}>
                  {text}
                </b>
                <span className="mc-unit">{meta.unit}</span>
                {data?.extra && (
                  <span className="mc-extra">
                    <b className="font-numbers">{fmt(data.extra.value)}</b> {data.extra.label}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <span className="mc-title">{meta.title}</span>
      {!loading && <Trend pct={data?.pct} />}
    </div>
  );
}

function WoodGroup({ wood, loading }: { wood: MonthSummary["wood"] | undefined; loading: boolean }) {
  const types = wood?.types ?? [];
  const max = Math.max(1, ...types.map((t) => t.qty));
  return (
    <div className="mc-wood" style={{ "--accent": "#C8873A" } as CSSProperties}>
      <span className="mc-wood-title">
        🪵 رصيد الخشب الحالي <span className="mc-wood-unit">({wood?.unit ?? "طن"})</span>
      </span>
      <div className="mc-wood-row">
        {loading || types.length === 0
          ? Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="mc-mini">
                <div className="mc-ring-box">
                  <div className="mc-ring">
                    <Ring frac={0} color="#C8873A" width={14} />
                    <div className="mc-center">{loading ? <span className="lt-skel mc-skel" /> : <b className="mc-mini-value">—</b>}</div>
                  </div>
                </div>
              </div>
            ))
          : types.map((t, i) => {
              const color = WOOD_COLORS[t.name] ?? WOOD_FALLBACK[i % WOOD_FALLBACK.length];
              return (
                <div key={t.name} className="mc-mini" style={{ "--accent": color } as CSSProperties}>
                  <div className="mc-ring-box">
                    <div className="mc-ring">
                      <span aria-hidden className="mc-ring-glow" />
                      <Ring frac={t.qty / max} color={color} width={14} />
                      <div className="mc-center">
                        <b dir="ltr" className={`mc-mini-value font-numbers${t.qty < 0 ? " lt-neg" : ""}`}>
                          {fmt(t.qty, 1)}
                        </b>
                      </div>
                    </div>
                  </div>
                  <span className="mc-mini-title">{t.name}</span>
                </div>
              );
            })}
      </div>
    </div>
  );
}

export default function MonthSummaryView() {
  const [month, setMonth] = useState(currentMonth());
  const { data, error, isValidating } = useSWR<MonthSummary>(`/api/month-summary?month=${month}`, fetcher, {
    refreshInterval: REFRESH_MS,
    keepPreviousData: true,
    revalidateOnFocus: false,
    errorRetryInterval: 30_000,
  });
  const view = data && data.month === month ? data : undefined;
  const loading = !view && !error;

  return (
    <div className="ms-root">
      <div className="ms-bar">
        <span className="ms-bar-title">📊 ملخص الشهر</span>
        <MonthPicker variant="header" value={month} onChange={setMonth} loading={isValidating && !view} />
        {view && <span className="ms-bar-updated">آخر تحديث {formatTime12(view.updatedAt)}</span>}
        {view?.isCurrent && <span className="ms-bar-updated">· النسبة = مقارنة بنفس الأيام من الشهر اللي فات</span>}
      </div>
      <div className="mc-grid">
        {CIRCLES.map((c, i) => (
          <BigCircle key={c.id} meta={c} data={view?.circles[c.id]} loading={loading} index={i} />
        ))}
        <WoodGroup wood={view?.wood} loading={loading} />
      </div>
    </div>
  );
}
