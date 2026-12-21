"use client";

// شاشة "ملخص الشهر" (من كارت ملخص الشهر في صفحة البداية): صفين دواير متساوية (حلقة مفتوحة، الرسمة فوق والرقم الكبير
// الملون جوه الدايرة، والاسم + النسبة تحتها)، وكارت رصيد الخشب بدواير صغيرة في صف واحد. منتقي شهر، وأي دايرة بتتداس
// = بوب أب تفاصيلها (MonthBreakdownModal). البيانات من /api/month-summary (جاهزة على السيرفر) وآخر نسخة محفوظة على
// الجهاز فبتظهر على طول
// The "ملخص الشهر" view (from the launcher tile): two rows of equal circles (an open ring, the drawing on top and the
// big colored number inside, title + trend below) and the wood stock card with small circles in one row. A month
// picker; tapping any circle opens its breakdown (MonthBreakdownModal). Data from /api/month-summary (ready on the
// server), the last copy kept on the device so it shows at once
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import MonthPicker from "@/components/customers/MonthPicker";
import { formatTime12 } from "@/lib/format";
import { currentMonth } from "@/lib/month";
import { fetchMonthSummary, monthSummaryKey, readSavedMonthSummary } from "@/lib/month-summary-client";
import type { CircleId, MonthSummary, SummaryCircle } from "@/lib/month-summary-types";
import { breakdownKey, fetchBreakdown } from "@/lib/month-breakdown-client";
import type { BreakdownId } from "@/lib/month-breakdown-types";
import TileArt from "./TileArt";
import MonthBreakdownModal, { type BreakdownTarget } from "./MonthBreakdownModal";

type Meta = { id: CircleId; title: string; unit: string; art: string; color: string; decimals?: number };
const C = (id: CircleId, title: string, unit: string, art: string, color: string, decimals?: number): Meta => ({ id, title, unit, art, color, decimals });

// بالترتيب (يمين ← شمال): صف أول 7 دواير (الفلوس والمبيعات والشكاير)، صف تاني 4 دواير الخشب والأفران + كارت رصيد
// الخشب (3 أعمدة على الشمال)
// In order (right → left): row 1 = 7 circles (money, sales, sacks), row 2 = 4 wood / kiln circles + the wood stock
// card (3 columns, on the left)
const CIRCLES: Meta[] = [
  C("collected", "إجمالي الوارد", "ج.م", "treasury", "#22C55E"),
  C("expenses", "إجمالي المنصرف", "ج.م", "expenses", "#EF4444"),
  C("vehicleMaint", "صيانة عربيات", "ج.م", "vehicle", "#06B6D4"),
  C("factoryMaint", "صيانة مصنع", "ج.م", "factory", "#F59E0B"),
  C("packets", "باكت مبيوع الشهر", "باكت", "stock", "#FF7A00"),
  C("salesValue", "قيمة المبيعات", "ج.م", "sales", "#38BDF8"),
  C("sacks", "شكاير منتجة الشهر", "شكارة", "sacks", "#10B981"),
  C("production", "خشب دخل الأفران", "طن خشب", "production", "#3B82F6", 2),
  C("woodUsed", "خشب مستهلك", "طن", "fire", "#F97316", 1),
  C("charcoal", "فحم طالع من الأفران", "طن فحم", "charcoal", "#94A3B8", 1),
  C("woodIn", "خشب وارد", "طن", "logs", "#C8873A", 1),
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

const RING_W = 11;

// دايرة بتتداس (لمس / ماوس / Enter) من غير ما الشكل يتغير - a tappable circle (touch / mouse / Enter), same look
const tappable = (onOpen: () => void) => ({
  role: "button" as const,
  tabIndex: 0,
  onClick: onOpen,
  onKeyDown: (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  },
});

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


// ▲ أخضر / ▼ أحمر بالنسبة عن الشهر اللي فات - ▲ green / ▼ red with the % vs last month
function Trend({ pct }: { pct: number | null | undefined }) {
  // مفيش مقارنة = مفيش شارة (مكانها محجوز فاضي عشان الاسم يفضل على نفس خط الباقيين)
  // No comparison = no badge (its space is kept empty so the title stays level with the others)
  if (pct === null || pct === undefined) return <span className="mc-trend is-flat" style={{ visibility: "hidden" }} aria-hidden>&nbsp;</span>;
  const up = pct > 0;
  return (
    <span className={`mc-trend font-numbers ${pct === 0 ? "is-flat" : up ? "is-up" : "is-down"}`} dir="ltr">
      {pct === 0 ? "■" : up ? "▲" : "▼"} {Math.abs(pct).toLocaleString("en-US", { maximumFractionDigits: 1 })}%
    </span>
  );
}


function Circle({ meta, data, loading, index, onOpen }: { meta: Meta; data: SummaryCircle | null | undefined; loading: boolean; index: number; onOpen: () => void }) {
  const value = data?.value ?? null;
  const shown = useCountTo(value);
  const frac = value === null ? 0 : data?.prev && data.prev > 0 ? value / data.prev : value > 0 ? 1 : 0;
  // الأرقام الطويلة بتصغر شوية عشان تفضل جوه الدايرة - long numbers shrink a little to stay inside the circle
  const len = (value === null ? "—" : fmt(value, meta.decimals)).length;
  return (
    <div className="mc-cell mc-tap" style={{ "--accent": meta.color, "--i": index } as CSSProperties} aria-label={`${meta.title} - التفاصيل`} {...tappable(onOpen)}>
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
                {data?.split && (
                  <span className="mc-split">
                    مناديب <b className="font-numbers">{fmt(data.split.reps)}</b> · مصنع <b className="font-numbers">{fmt(data.split.factory)}</b>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <span className={`mc-title${meta.title.length > 18 ? " is-long" : ""}`}>{meta.title}</span>
      {loading ? <span className="mc-trend is-flat">…</span> : <Trend pct={data?.pct} />}
    </div>
  );
}

// ألوان دواير الخشب (نفس الترتيب في الكارت والبوب أب) - the wood circle colors (same in the card and the popup)
const woodColor = (name: string, i: number) => WOOD_COLORS[name] ?? WOOD_FALLBACK[i % WOOD_FALLBACK.length];

function WoodCard({ wood, loading, onOpen }: { wood: MonthSummary["wood"] | undefined; loading: boolean; onOpen: (name: string, color: string, qty: number) => void }) {
  const types = wood?.types ?? [];
  const max = Math.max(1, ...types.map((t) => t.qty));
  const items = types.length > 0 ? types : Array.from({ length: 5 }, () => ({ name: "", qty: NaN }));
  return (
    <div className="mc-wood">
      <span className="mc-wood-title">
        🪵 رصيد الخشب الحالي <span className="mc-wood-unit">({wood?.unit ?? "طن"})</span>
      </span>
      <div className="mc-wood-row">
        {items.map((t, i) => {
          const ok = Number.isFinite(t.qty);
          const color = ok ? woodColor(t.name, i) : "#C8873A";
          const tap = ok ? { className: "mc-mini mc-tap", "aria-label": `رصيد ${t.name} - التفاصيل`, ...tappable(() => onOpen(t.name, color, t.qty)) } : { className: "mc-mini" };
          return (
            <div key={t.name || i} {...tap} style={{ "--accent": color } as CSSProperties}>
              <div className="mc-mini-box">
                <div className="mc-ring">
                  <span aria-hidden className="mc-ring-glow" />
                  <Ring frac={ok ? t.qty / max : 0} color={color} width={14} />
                  <div className="mc-center">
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
              </div>
              <span className="mc-mini-title">{t.name || "…"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// فتح / قفل البوب أب بيتبلغ للصفحة (عشان توقف عد 🏠 و"خلصت؟") - the popup open state goes up (pauses 🏠 and "خلصت؟")
export default function MonthSummaryView({ onDetailChange }: { onDetailChange?: (open: boolean) => void }) {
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
  // تفاصيل إجمالي الوارد / المنصرف لكل حساب في الكونسول (للمراجعة) - the per-account in / out breakdown in the console
  const money = view?.money;
  useEffect(() => {
    if (!money) return;
    console.log(`[ملخص الشهر] الفلوس ${money.from} → ${money.to}: وارد ${money.totalIn} · منصرف ${money.totalOut} · تحويلات داخلية متشالة ${money.transfers}`);
    console.table(money.accounts);
  }, [money]);

  // البوب أب - the popup
  const [target, setTarget] = useState<BreakdownTarget | null>(null);
  const changeRef = useRef(onDetailChange);
  changeRef.current = onDetailChange;
  useEffect(() => {
    changeRef.current?.(target !== null);
  }, [target]);
  useEffect(() => () => changeRef.current?.(false), []);
  useEffect(() => setTarget(null), [month]);
  const closeDetail = useCallback(() => setTarget(null), []);
  // التفاصيل أحدث من الدايرة = نسخة جديدة من الملخص - the breakdown is newer than the circle = a fresh summary
  const reloadSummary = useCallback(() => {
    globalMutate(key, fetchMonthSummary(`${key}&fresh=1`), { revalidate: false }).catch(() => {});
  }, [key]);

  // التفاصيل بتتجهز في الخلفية بعد ما الصفحة تظهر (واحدة ورا التانية، مرة لكل شهر) فالبوب أب بيفتح على طول
  // The breakdowns load in the background after the page shows (one after another, once per month) so the popup opens at once
  const woodNames = (view?.wood?.types ?? []).map((t) => t.name).join("|");
  const warmed = useRef(new Set<string>());
  useEffect(() => {
    if (!view) return;
    let stop = false;
    const ids: BreakdownId[] = [...CIRCLES.map((c) => c.id), ...(woodNames ? woodNames.split("|").map((n) => `wood:${n}` as BreakdownId) : [])];
    const timer = window.setTimeout(async () => {
      for (const id of ids) {
        const k = breakdownKey(month, id);
        if (stop) return;
        if (warmed.current.has(k)) continue;
        warmed.current.add(k);
        await globalMutate(k, fetchBreakdown(k), { revalidate: false }).catch(() => warmed.current.delete(k));
      }
    }, 2500);
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [view, month, woodNames]);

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
          <Circle
            key={c.id}
            meta={c}
            data={view?.circles[c.id]}
            loading={loading}
            index={i}
            onOpen={() =>
              setTarget({ id: c.id, title: c.title, color: c.color, art: <TileArt art={c.art} />, circleValue: view?.circles[c.id]?.value ?? null, decimals: c.decimals ?? 0 })
            }
          />
        ))}
        <WoodCard
          wood={view?.wood}
          loading={loading}
          onOpen={(name, color, qty) => setTarget({ id: `wood:${name}`, title: `رصيد خشب ${name}`, color, art: <span className="mb-emoji">🪵</span>, circleValue: qty, decimals: 1 })}
        />
      </div>
      {target && (
        <MonthBreakdownModal
          month={month}
          target={{ ...target, circleValue: target.id.startsWith("wood:") ? (view?.wood?.types.find((t) => `wood:${t.name}` === target.id)?.qty ?? target.circleValue) : (view?.circles[target.id as keyof MonthSummary["circles"]]?.value ?? target.circleValue) }}
          summaryUpdatedAt={view?.updatedAt ?? null}
          onSummaryStale={reloadSummary}
          onClose={closeDetail}
        />
      )}
    </div>
  );
}
