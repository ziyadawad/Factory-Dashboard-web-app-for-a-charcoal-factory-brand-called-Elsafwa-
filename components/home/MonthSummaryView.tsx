"use client";

// شاشة "ملخص الشهر" (من كارت ملخص الشهر في صفحة البداية): دواير كبيرة متحركة لكل رقم، ودايرتين أكبر متقسمين
// (المحصّل حسب طريقة الدفع، والمصروفات حسب اتصرفت منين) بقايمة جنبهم، وشريط دواير صغيرة لرصيد الخشب بالنوع.
// منتقي شهر، ومفيش ضغط على الدواير. البيانات من /api/month-summary (جاهزة على السيرفر) وآخر نسخة محفوظة على الجهاز
// فبتظهر على طول
// The "ملخص الشهر" view (from the launcher tile): big animated circles, one per figure, two larger split circles
// (collections by payment method, expenses by where they were paid from) with a legend, and a strip of small circles
// for the wood stock by type. A month picker; the circles aren't tappable. Data from /api/month-summary (ready on the
// server) and the last copy kept on the device, so it shows at once
import { useEffect, useRef, useState, type CSSProperties } from "react";
import useSWR from "swr";
import MonthPicker from "@/components/customers/MonthPicker";
import { formatTime12 } from "@/lib/format";
import { currentMonth } from "@/lib/month";
import { fetchMonthSummary, monthSummaryKey, readSavedMonthSummary } from "@/lib/month-summary-client";
import type { CircleId, MonthSummary, SummaryCircle, SummaryPart } from "@/lib/month-summary-types";
import TileArt from "./TileArt";

type Meta = { id: CircleId; title: string; unit: string; art: string; color: string; decimals?: number };
const C = (id: CircleId, title: string, unit: string, art: string, color: string, decimals?: number): Meta => ({ id, title, unit, art, color, decimals });

// الصف الأول والتاني: دايرة متقسمة (عمودين) + 4 دواير - rows 1 and 2: a split circle (2 columns) + 4 circles
const ROWS: { split: Meta; circles: Meta[] }[] = [
  {
    split: C("collected", "المحصّل الشهر ده", "ج.م", "treasury", "#22C55E"),
    circles: [
      C("packets", "باكت مبيوع الشهر", "باكت", "stock", "#FF7A00"),
      C("salesValue", "قيمة المبيعات", "ج.م", "sales", "#38BDF8"),
      C("production", "إنتاج الشهر", "طن فحم", "production", "#3B82F6", 2),
      C("charity", "صرف الصدقات", "ج.م", "charity", "#EC4899"),
    ],
  },
  {
    split: C("expenses", "مصروفات الشهر الإجمالية", "ج.م", "expenses", "#EF4444"),
    circles: [
      C("woodIn", "خشب وارد", "طن", "logs", "#C8873A", 1),
      C("woodUsed", "خشب مستهلك", "طن", "fire", "#F97316", 1),
      C("vehicleMaint", "صيانة عربيات", "ج.م", "vehicle", "#06B6D4"),
      C("factoryMaint", "صيانة مصنع", "ج.م", "factory", "#F59E0B"),
    ],
  },
];
// ألوان أنواع الخشب - wood type colors
const WOOD_COLORS: Record<string, string> = { برتقال: "#F97316", مانجو: "#FACC15", جوافة: "#F43F5E", بلدي: "#22C55E", "بيت نار": "#C8873A" };
const WOOD_FALLBACK = ["#14B8A6", "#A78BFA", "#38BDF8"];

const REFRESH_MS = 5 * 60_000;
const fmt = (v: number, decimals = 0) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

// أول رقم بيظهر على طول؛ لو الرقم اتغير بعد كده بيعد من القديم للجديد - the first value shows at once; later changes count
function useCountTo(target: number | null): number | null {
  const [shown, setShown] = useState<number | null>(target);
  const from = useRef<number | null>(target);
  useEffect(() => {
    const a = from.current;
    from.current = target;
    if (target === null || a === null || a === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1000);
      setShown(a + (target - a) * (1 - (1 - t) ** 3));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

// الحلقة بتتملي وقت الفتح (0 → النسبة) - the ring fills on open (0 → its share)
function useGrow(): number {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setK(1));
    return () => cancelAnimationFrame(id);
  }, []);
  return k;
}

const RING_W = 12;
const R = 100 - RING_W / 2 - 3;
const CIRC = 2 * Math.PI * R;

// حلقة واحدة بتتملي لحد frac - a single ring filled to frac
function Ring({ frac, color, width = RING_W }: { frac: number; color: string; width?: number }) {
  const k = useGrow();
  const r = 100 - width / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 200 200" className="mc-ring-svg" aria-hidden>
      <circle cx="100" cy="100" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={width} />
      <circle
        cx="100"
        cy="100"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - k * Math.max(0, Math.min(1, frac)))}
        className="mc-ring-arc"
        transform="rotate(-90 100 100)"
      />
    </svg>
  );
}

// حلقة متقسمة: قطعة لكل جزء بلونه وفراغ صغير بينهم - a segmented ring: one arc per part in its color, small gaps
function SegmentRing({ parts }: { parts: SummaryPart[] }) {
  const k = useGrow();
  const total = parts.reduce((n, p) => n + p.value, 0);
  const gap = parts.length > 1 ? 5 : 0;
  let at = 0;
  return (
    <svg viewBox="0 0 200 200" className="mc-ring-svg" aria-hidden>
      <circle cx="100" cy="100" r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={RING_W} />
      {total > 0 &&
        parts.map((p) => {
          const len = Math.max(0, (p.value / total) * CIRC - gap);
          const start = at;
          at += (p.value / total) * CIRC;
          return (
            <circle
              key={p.label}
              cx="100"
              cy="100"
              r={R}
              fill="none"
              stroke={p.color}
              strokeWidth={RING_W}
              strokeDasharray={`${len * k} ${CIRC}`}
              strokeDashoffset={-start * k}
              className="mc-ring-arc"
              transform="rotate(-90 100 100)"
            />
          );
        })}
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

// وش الدايرة: الرسمة صغيرة فوق، والرقم تحتها على قرص غامق سادة - the face: a small drawing on top, the number below
// on a solid dark disc
function Face({ meta, data, loading }: { meta: Meta; data: SummaryCircle | null | undefined; loading: boolean }) {
  const value = data?.value ?? null;
  const shown = useCountTo(value);
  const len = (value === null ? "—" : fmt(value, meta.decimals)).length;
  return (
    <div className="mc-face">
      <span className="mc-art">
        <TileArt art={meta.art} />
      </span>
      <div className="mc-disc">
        {loading ? (
          <span className="lt-skel mc-skel" aria-busy="true" />
        ) : (
          <>
            <b dir="ltr" className={`mc-value font-numbers${value !== null && value < 0 ? " is-neg" : ""}`} style={{ "--len": Math.max(len, 5) } as CSSProperties}>
              {shown === null ? "—" : fmt(shown, meta.decimals)}
            </b>
            <span className="mc-unit">
              {meta.unit}
              {data?.extra && (
                <>
                  {" · "}
                  <b className="font-numbers">{fmt(data.extra.value)}</b> {data.extra.label}
                </>
              )}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function Label({ title, pct, loading }: { title: string; pct: number | null | undefined; loading: boolean }) {
  return (
    <div className="mc-label">
      <span className="mc-title">{title}</span>
      {loading ? <span className="mc-trend is-flat">…</span> : <Trend pct={pct} />}
    </div>
  );
}

function BigCircle({ meta, data, loading, index }: { meta: Meta; data: SummaryCircle | null | undefined; loading: boolean; index: number }) {
  const value = data?.value ?? null;
  const frac = value === null ? 0 : data?.prev && data.prev > 0 ? value / data.prev : value > 0 ? 1 : 0;
  return (
    <div className="mc-cell" style={{ "--accent": meta.color, "--i": index } as CSSProperties}>
      <div className="mc-ring-box">
        <div className="mc-ring">
          <Ring frac={frac} color={meta.color} />
          <Face meta={meta} data={data} loading={loading} />
        </div>
      </div>
      <Label title={meta.title} pct={data?.pct} loading={loading} />
    </div>
  );
}

// دايرة متقسمة + قايمة (الاسم، المبلغ، النسبة) - a split circle + legend (label, amount, share)
function SplitCircle({ meta, data, loading, index }: { meta: Meta; data: SummaryCircle | null | undefined; loading: boolean; index: number }) {
  const parts = data?.parts ?? [];
  return (
    <div className="mc-cell mc-split" style={{ "--accent": meta.color, "--i": index } as CSSProperties}>
      <div className="mc-split-body">
        <div className="mc-split-col">
          <div className="mc-split-ring">
            <div className="mc-ring">
              {parts.length > 0 ? <SegmentRing parts={parts} /> : <Ring frac={0} color={meta.color} />}
              <Face meta={meta} data={data} loading={loading} />
            </div>
          </div>
          <Label title={meta.title} pct={data?.pct} loading={loading} />
        </div>
        <ul className="mc-legend">
          {parts.map((p) => (
            <li key={p.label} style={{ "--c": p.color } as CSSProperties}>
              <span className="mc-legend-dot" aria-hidden />
              <span className="mc-legend-label">{p.label}</span>
              <b dir="ltr" className="mc-legend-value font-numbers">
                {fmt(p.value)}
              </b>
              <span dir="ltr" className="mc-legend-pct font-numbers">
                {p.pct.toLocaleString("en-US", { maximumFractionDigits: 1 })}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function WoodStrip({ wood, loading }: { wood: MonthSummary["wood"] | undefined; loading: boolean }) {
  const types = wood?.types ?? [];
  const max = Math.max(1, ...types.map((t) => t.qty));
  const items = types.length > 0 ? types : Array.from({ length: 5 }, (_, i) => ({ name: "", qty: NaN, i }));
  return (
    <div className="mc-wood">
      <span className="mc-wood-title">
        <svg viewBox="0 0 140 110" className="mc-wood-icon" aria-hidden>
          <rect x="14" y="56" width="112" height="22" rx="11" fill="#8B5A2B" />
          <rect x="24" y="32" width="92" height="22" rx="11" fill="#A86B34" />
          <ellipse cx="126" cy="67" rx="7" ry="11" fill="#E8B47A" />
          <ellipse cx="116" cy="43" rx="7" ry="11" fill="#E8B47A" />
        </svg>
        <span>
          رصيد الخشب الحالي
          <span className="mc-wood-unit"> ({wood?.unit ?? "طن"})</span>
        </span>
      </span>
      {items.map((t, i) => {
        const color = WOOD_COLORS[t.name] ?? WOOD_FALLBACK[i % WOOD_FALLBACK.length];
        const ok = Number.isFinite(t.qty);
        return (
          <div key={t.name || i} className="mc-mini" style={{ "--accent": ok ? color : "#C8873A" } as CSSProperties}>
            <div className="mc-mini-ring">
              <Ring frac={ok ? t.qty / max : 0} color={ok ? color : "#C8873A"} width={16} />
              <div className="mc-mini-disc">
                {ok ? (
                  <b dir="ltr" className={`mc-mini-value font-numbers${t.qty < 0 ? " is-neg" : ""}`}>
                    {fmt(t.qty, 1)}
                  </b>
                ) : loading ? (
                  <span className="lt-skel mc-skel" />
                ) : (
                  <b className="mc-mini-value">—</b>
                )}
              </div>
            </div>
            <span className="mc-mini-title">{t.name || "…"}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function MonthSummaryView() {
  const [month, setMonth] = useState(currentMonth());
  const key = monthSummaryKey(month);
  // آخر نسخة على الجهاز بتظهر على طول، والجديدة بتحل محلها من غير ما حد يحس - the saved copy shows at once, then quietly updates
  const [saved] = useState(() => new Map<string, MonthSummary | undefined>());
  if (!saved.has(month)) saved.set(month, readSavedMonthSummary(month));
  const { data, error, isValidating } = useSWR<MonthSummary>(key, fetchMonthSummary, {
    refreshInterval: REFRESH_MS,
    keepPreviousData: true,
    revalidateOnFocus: false,
    revalidateOnMount: true,
    errorRetryInterval: 30_000,
    fallbackData: saved.get(month),
  });
  const view = data && data.month === month ? data : undefined;
  const loading = !view && !error;
  let index = 0;

  return (
    <div className="ms-root">
      <div className="ms-bar">
        <span className="ms-bar-title">📊 ملخص الشهر</span>
        <MonthPicker variant="header" value={month} onChange={setMonth} loading={isValidating && !view} />
        {view && <span className="ms-bar-updated">آخر تحديث {formatTime12(view.updatedAt)}</span>}
        {view?.isCurrent && <span className="ms-bar-updated">· النسبة = مقارنة بنفس الأيام من الشهر اللي فات</span>}
      </div>
      <div className="mc-grid">
        {ROWS.map((row) => (
          <div key={row.split.id} className="contents">
            <SplitCircle meta={row.split} data={view?.circles[row.split.id]} loading={loading} index={index++} />
            {row.circles.map((c) => (
              <BigCircle key={c.id} meta={c} data={view?.circles[c.id]} loading={loading} index={index++} />
            ))}
          </div>
        ))}
        <WoodStrip wood={view?.wood} loading={loading} />
      </div>
    </div>
  );
}
