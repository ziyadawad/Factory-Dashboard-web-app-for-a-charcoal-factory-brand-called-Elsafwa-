"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها ولونها حسب نشاطها، بيلف ببطء (60 ثانية) ويقف لما
// تقف عليه، والكلام فاضل معدول. كل شريحة عليها اسمها وعددها: الكبيرة جوه الحلقة، والرفيعة برّه بخط رفيع (متوزعة عشان
// متركبش على بعض). جنبها قايمة كروت المناطق بنفس الترتيب. الضغط على شريحة أو كارت بيفتح صفحة المنطقة
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers and colored by activity; it spins
// slowly (60 s a turn), pauses on hover / touch and keeps its labels upright. Every slice shows its name and count: big
// ones inside the ring, thin ones outside with a thin leader line (spread so they never overlap). Beside it a list of
// area cards in the same order. A slice or a card opens that area's page

import { ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber } from "@/lib/format";
import type { CustomerRow } from "@/lib/customer-types";
import { Money, N } from "./common";

const W = dashboardConfig.customers.wheel;
export const SMALL_AREAS = "__small__"; // شريحة "مناطق صغيرة" - the "small areas" slice

export type AreaSlice = {
  key: string; label: string; count: number; active: number; notActive: number; stopped: number; packets: number; debt: number; areas?: number;
};

// المناطق اللي فيها أقل من minCustomers عميل بتتجمع في شريحة واحدة - areas under minCustomers are grouped into one slice
export function smallAreaKeys(rows: CustomerRow[]): Set<string> {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.areaKey, (counts.get(r.areaKey) ?? 0) + 1);
  return new Set(Array.from(counts.entries()).filter(([, n]) => n < W.minCustomers).map(([k]) => k));
}

export function areaSlices(rows: CustomerRow[], small: Set<string>): AreaSlice[] {
  const map = new Map<string, AreaSlice>();
  const smallAreas = new Set<string>();
  for (const r of rows) {
    const isSmall = small.has(r.areaKey);
    const key = isSmall ? SMALL_AREAS : r.areaKey;
    if (isSmall) smallAreas.add(r.areaKey);
    const a = map.get(key) ?? { key, label: isSmall ? "مناطق صغيرة" : r.area ?? "بدون منطقة", count: 0, active: 0, notActive: 0, stopped: 0, packets: 0, debt: 0 };
    a.count += 1;
    if (r.activity === "active") a.active += 1;
    else if (r.activity === "notActive") a.notActive += 1;
    else a.stopped += 1;
    a.packets += r.month.packets;
    a.debt += r.debt;
    map.set(key, a);
  }
  const small_ = map.get(SMALL_AREAS);
  if (small_) small_.areas = smallAreas.size;
  // الأكبر الأول، و"مناطق صغيرة" في الآخر - biggest first, "small areas" last
  return Array.from(map.values()).sort((a, b) => (a.key === SMALL_AREAS ? 1 : b.key === SMALL_AREAS ? -1 : b.count - a.count));
}

// لون الشريحة: أخضر لو أغلبها نشط، كهرماني لو نشط + مش نشط كتير، أحمر لو أغلبها متوقف
// The slice color: green when mostly active, amber when active + not active is high, red when mostly stopped
export function sliceColor(a: AreaSlice): string {
  if (a.count === 0) return "#4B5563";
  if (a.active / a.count >= W.greenActiveShare) return "#16A34A";
  if ((a.active + a.notActive) / a.count >= W.amberLiveShare) return "#D97706";
  return "#DC2626";
}

// الهندسة (وحدات الـ viewBox): مساحة برّه الحلقة للكلام الخارجي - geometry (viewBox units): room outside the ring for outer labels
// الحلقة واخدة أغلب المساحة، وحواليها هامش للكلام الخارجي (بيكبر ويصغر مع العجلة لأنه جوه الـ viewBox)
// The ring takes most of the box, with a margin around it for the outer labels (scales with the wheel: it's in the viewBox)
const SIZE = 560;
const C = SIZE / 2;
const R = 196; // نص قطر الحلقة من برّه - the ring's outer radius
const RI = 118; // من جوه - the inner radius
const LABEL_R = [222, 250]; // نصفين أقطار متبادلين للكلام الخارجي (عشان ميتركبش) - alternating radii for outer labels (no overlap)
const MIN_GAP = 19; // أقل مسافة بالدرجات بين كلامين برّه (متبادلين بين نصفين قطرين) - the smallest gap between outer labels (alternating radii)
const pt = (rad: number, deg: number) => [C + rad * Math.sin((deg * Math.PI) / 180), C - rad * Math.cos((deg * Math.PI) / 180)];
function arc(a0: number, a1: number): string {
  // شريحة واحدة بس = دايرة كاملة (نصين) - a single slice = a full ring (two halves)
  if (a1 - a0 >= 359.99) return `${arc(0, 180)} ${arc(180, 360)}`;
  const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = pt(R, a0);
  const [x1, y1] = pt(R, a1);
  const [x2, y2] = pt(RI, a1);
  const [x3, y3] = pt(RI, a0);
  return `M${x0} ${y0} A${R} ${R} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${RI} ${RI} 0 ${large} 0 ${x3} ${y3} Z`;
}

// زوايا الكلام الخارجي: بالترتيب، وكل واحد بعد اللي قبله بـ MIN_GAP على الأقل (ولو لفت الدايرة بترجع لورا)
// Outer label angles: in order, each at least MIN_GAP after the previous (pushed back if they wrap the circle)
function spreadAngles(desired: number[]): number[] {
  const n = desired.length;
  if (n === 0) return [];
  const gap = Math.min(MIN_GAP, 360 / n);
  const out = desired.slice();
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] + gap);
  const limit = out[0] + 360 - gap;
  if (out[n - 1] > limit) {
    out[n - 1] = limit;
    for (let i = n - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] - gap);
  }
  return out;
}

function SliceCard({ a }: { a: AreaSlice }) {
  const row = (label: string, value: ReactNode, cls = "text-white") => (
    <div className="flex items-center justify-between gap-4">
      <span className="text-gray-400">{label}</span>
      <span className={`font-bold ${cls}`}>{value}</span>
    </div>
  );
  return (
    <div className="slice-card min-w-[200px] rounded-xl border border-cardBorder bg-card/95 backdrop-blur px-3 py-2 text-[13px] shadow-2xl">
      <p className="text-[15px] font-extrabold text-white mb-1">
        📍 {a.label}
        {a.areas ? <span className="text-gray-400 text-[12px]"> ({formatNumber(a.areas)} منطقة)</span> : null}
      </p>
      {row("العملاء", <N value={a.count} />)}
      {row("🟢 نشط", <N value={a.active} />, "text-statusGreen")}
      {row("🟡 مش نشط", <N value={a.notActive} />, "text-statusAmber")}
      {row("🔴 متوقف", <N value={a.stopped} />, "text-statusRed")}
      {row("📦 باكت الشهر", <N value={a.packets} />, "text-brandYellow")}
      {row("💰 المديونية", <Money value={a.debt} />, "text-brandOrange")}
    </div>
  );
}

// كارت منطقة في القايمة: الاسم والعدد، وتحته شرايح النشاط والباكت والمديونية - an area card: name and count, then chips
function AreaRow({ s, rank, on, onPick, onHover }: { s: AreaSlice; rank: string; on: boolean; onPick: () => void; onHover: (on: boolean) => void }) {
  const chipCls = "inline-flex items-center gap-1 rounded-full px-2 text-[12px] font-bold leading-[1.7] whitespace-nowrap";
  return (
    <button
      type="button"
      onClick={onPick}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={`w-full text-start rounded-xl border px-3 py-2 flex items-start gap-2.5 transition-colors ${
        on ? "border-white/40 bg-white/[0.08]" : "border-cardBorder bg-background/50 hover:bg-white/[0.05]"
      }`}
    >
      <span className="shrink-0 w-6 pt-0.5 text-center text-[13px] font-extrabold text-gray-500 font-numbers">{rank}</span>
      <span className="shrink-0 mt-1.5 w-3.5 h-3.5 rounded-full" style={{ background: sliceColor(s), boxShadow: on ? `0 0 0 3px ${sliceColor(s)}55` : undefined }} />
      <span className="flex-1 min-w-0">
        <span className="block text-[16px] max-[1599px]:text-[15px] font-extrabold text-white leading-[1.5] truncate">
          {s.label}
          {s.areas ? <span className="text-gray-400 font-bold text-[13px]"> ({formatNumber(s.areas)} منطقة)</span> : null}
          <span className="text-gray-400 font-bold"> — </span>
          <N value={s.count} className="text-white" /> <span className="text-gray-400 font-bold text-[14px]">عميل</span>
        </span>
        <span className="flex flex-wrap gap-1 mt-0.5">
          <span className={`${chipCls} bg-statusGreen/15 text-statusGreen`}>🟢 نشط {formatNumber(s.active)}</span>
          <span className={`${chipCls} bg-statusAmber/15 text-statusAmber`}>🟡 مش نشط {formatNumber(s.notActive)}</span>
          <span className={`${chipCls} bg-statusRed/15 text-statusRed`}>🔴 متوقف {formatNumber(s.stopped)}</span>
          <span className={`${chipCls} bg-brandYellow/10 text-brandYellow`}>📦 {formatNumber(Math.round(s.packets))} باكت</span>
          <span className={`${chipCls} bg-brandOrange/10 text-brandOrange`}>💰 {formatNumber(Math.round(s.debt))} ج.م</span>
        </span>
      </span>
    </button>
  );
}

export default function AreasWheel({ slices, center, onPick }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void }) {
  // hover = شريحة أو كارت عليه الماوس (x < 0 = جاي من القايمة) - the slice / card under the pointer (x < 0 = from the list)
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  const total = slices.reduce((t, s) => t + s.count, 0);
  const geom = useMemo(() => {
    let at = 0;
    const g = slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const item = { s, a0: at, a1: at + span, mid: at + span / 2, span, outer: span < W.labelMinDegrees };
      at += span;
      return item;
    });
    // الكلام الخارجي للشرايح الرفيعة: متوزع ومتبادل بين نصفين قطرين - outer labels for thin slices, spread and alternating
    const outer = g.filter((x) => x.outer);
    const angles = spreadAngles(outer.map((x) => x.mid));
    const placed = new Map(outer.map((x, i) => [x.s.key, { ang: angles[i], r: LABEL_R[i % 2] }]));
    return { g, placed };
  }, [slices, total]);
  const activeKey = hover?.key ?? touched;
  const shown = activeKey ? slices.find((s) => s.key === activeKey) : undefined;
  const paused = !!hover || !!touched;

  const select = (key: string, pointerType: string) => {
    if (pointerType === "touch" && touched !== key) {
      setTouched(key);
      return;
    }
    onPick(key);
  };
  const textStyle = { paintOrder: "stroke" as const };

  // مقاس العجلة بيتحسب من المساحة الفاضية فعلا (ResizeObserver): بيتعاد مع تغيير الحجم وملء الشاشة والزوم
  // The wheel size comes from the real free space (ResizeObserver): recalculated on resize, fullscreen and zoom
  const rootRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(0);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      // العجلة مربعة: أصغر من الارتفاع، ومن 60% من العرض (الباقي لقايمة المناطق) - square: min(height, 60% of the width)
      setSide(Math.max(0, Math.floor(Math.min(height, width * 0.6))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, []);
  // الفتحة اللي في النص بالبكسل، ومحتواها (مصمم على 240×240) بيكبر ويصغر معاها من غير ما يلمس الحلقة
  // The center hole in px; its content (designed at 240×240) scales with it and never touches the ring
  const hole = (side * 2 * RI) / SIZE;
  const centerScale = (hole * 0.78) / 240;

  return (
    <div ref={rootRef} className="flex-1 min-h-0 flex gap-4 items-stretch">
      {/* العجلة - the wheel */}
      <div className="relative shrink-0 self-center" style={{ width: side, height: side }} onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className={`w-full h-full areas-wheel ${paused ? "areas-wheel-paused" : ""}`}
          style={{ ["--wheel-spin" as string]: `${W.spinSeconds}s` }}
          role="img"
          aria-label="عجلة مناطق الخط"
        >
          <g className="wheel-spin">
            {geom.g.map(({ s, a0, a1 }) => (
              <path
                key={s.key}
                d={arc(a0, a1)}
                fill={sliceColor(s)}
                fillOpacity={activeKey === s.key ? 1 : activeKey ? 0.55 : 0.85}
                stroke={activeKey === s.key ? "#FFFFFF" : "#0B0F1A"}
                strokeWidth={activeKey === s.key ? 3 : geom.g.length > 1 ? 2.5 : 0}
                className="cursor-pointer transition-[fill-opacity]"
                onPointerMove={(e) => {
                  const box = (e.currentTarget.ownerSVGElement?.parentElement as HTMLElement).getBoundingClientRect();
                  setHover({ key: s.key, x: e.clientX - box.left, y: e.clientY - box.top });
                }}
                onPointerDown={(e) => {
                  if (e.pointerType === "touch") e.preventDefault();
                }}
                onClick={(e) => select(s.key, (e.nativeEvent as PointerEvent).pointerType ?? "mouse")}
              >
                <title>{`${s.label}: ${s.count} عميل`}</title>
              </path>
            ))}
            {/* الكلام: الشرايح الكبيرة جوه الحلقة، والرفيعة برّه بخط رفيع (معدول دايما وهي بتلف)
                Labels: big slices inside the ring, thin ones outside with a leader line (always upright while spinning) */}
            {geom.g.map(({ s, mid, outer }) => {
              const dim = activeKey && activeKey !== s.key ? 0.45 : 1;
              if (!outer) {
                const [x, y] = pt((R + RI) / 2, mid);
                const name = s.label.length > 12 ? `${s.label.slice(0, 11)}…` : s.label;
                return (
                  <g key={`t-${s.key}`} transform={`translate(${x} ${y})`} className="pointer-events-none" opacity={dim}>
                    <g className="wheel-counter">
                      <text textAnchor="middle" y={-4} fontSize={16} fontWeight={800} fill="#FFFFFF" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3.5}>
                        {name}
                      </text>
                      <text textAnchor="middle" y={15} fontSize={16} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3.5}>
                        {formatNumber(s.count)}
                      </text>
                    </g>
                  </g>
                );
              }
              const p = geom.placed.get(s.key)!;
              // الخط: من طرف الشريحة لبرّه على طول، وبعدين يميل للكلام (عمره ما يعدي فوق الحلقة)
              // The leader: straight out from the slice edge, then bending to the label (never crossing the ring)
              // ...ولو الكلام اتزق بعيد عن الشريحة، الخط بيلف على قوس برّه الحلقة لحد زاويته - ...and if the label was pushed
              // away from its slice, the line follows an arc just outside the ring to the label's angle
              const ARC_R = R + 10;
              const [sx, sy] = pt(R + 2, mid);
              const [bx, by] = pt(ARC_R, mid);
              const [ax, ay] = pt(ARC_R, p.ang);
              const [ex, ey] = pt(p.r - 14, p.ang);
              const diff = p.ang - mid;
              const leader =
                Math.abs(diff) < 0.5
                  ? `M${sx} ${sy} L${ex} ${ey}`
                  : `M${sx} ${sy} L${bx} ${by} A${ARC_R} ${ARC_R} 0 ${Math.abs(diff) > 180 ? 1 : 0} ${diff > 0 ? 1 : 0} ${ax} ${ay} L${ex} ${ey}`;
              const [lx, ly] = pt(p.r, p.ang);
              const name = s.label.length > 10 ? `${s.label.slice(0, 9)}…` : s.label;
              return (
                <g key={`t-${s.key}`} className="pointer-events-none" opacity={dim}>
                  <path d={leader} fill="none" stroke={sliceColor(s)} strokeWidth={1.4} strokeOpacity={0.9} />
                  <circle cx={sx} cy={sy} r={2.2} fill={sliceColor(s)} />
                  <g transform={`translate(${lx} ${ly})`}>
                    <g className="wheel-counter">
                      <text textAnchor="middle" y={-1} fontSize={12.5} fontWeight={800} fill="#E5E7EB" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3}>
                        {name}
                      </text>
                      <text textAnchor="middle" y={13} fontSize={12.5} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3}>
                        {formatNumber(s.count)}
                      </text>
                    </g>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
        {/* النص: لافتة الخط والمندوب والإجمالي (مش بيلف) - the center: route sign, rep and total (doesn't spin) */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div
            className="wheel-center shrink-0 flex flex-col items-center justify-center gap-1.5 text-center"
            style={{ width: 240, height: 240, transform: `scale(${centerScale})` }}
          >
            {center}
            <p className="leading-[1.1]">
              <N value={total} className="text-[34px] font-extrabold text-white" />
            </p>
            <p className="text-[14px] text-gray-400 font-bold whitespace-nowrap">عميل · {formatNumber(slices.length)} شريحة</p>
          </div>
        </div>
        {/* كارت المنطقة جنب الماوس (أو فوق لو من القايمة أو باللمس) - the area card by the pointer (or on top from the list / touch) */}
        {shown && (
          <div
            className="absolute z-10 pointer-events-none"
            style={hover && hover.x >= 0 ? { left: hover.x + 14, top: hover.y + 14 } : { left: "50%", top: 4, transform: "translateX(-50%)" }}
          >
            <SliceCard a={shown} />
            {touched && !hover && <p className="mt-1 text-center text-[12px] text-gray-300">المس تاني عشان تفتح المنطقة</p>}
          </div>
        )}
      </div>

      {/* كروت المناطق بنفس ترتيب العجلة (بتتزحلق جوه لو كتير) - the area cards in the wheel's order (scroll inside when long) */}
      <div className="flex-1 min-w-0 min-h-0 overflow-y-auto rounded-2xl border border-cardBorder bg-card/90 p-2 flex flex-col gap-1.5">
        {slices.map((s, i) => (
          <AreaRow
            key={s.key}
            s={s}
            rank={s.key === SMALL_AREAS ? "…" : String(i + 1)}
            on={activeKey === s.key}
            onPick={() => onPick(s.key)}
            onHover={(on) => setHover(on ? { key: s.key, x: -1, y: -1 } : null)}
          />
        ))}
      </div>
    </div>
  );
}
