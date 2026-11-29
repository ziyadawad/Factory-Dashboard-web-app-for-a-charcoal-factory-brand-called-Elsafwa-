"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها، كلها بلون الخط وبينها فواصل رفيعة غامقة. بيلف ببطء
// (60 ثانية) ويقف لما تقف عليه، والكلام فاضل معدول. كل منطقة اسمها كامل وعددها برّه الحلقة بخط رفيع (متوزعين على لحد 3
// صفوف عشان محدش يركب على التاني، والخط أصغر للشرايح الصغيرة). ألوان النشاط في القايمة جنبها بس. الضغط بيفتح المنطقة
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers, all in the route color with thin dark
// separators. It spins slowly (60 s), pauses on hover / touch and keeps its labels upright. Every area shows its full name
// and count outside the ring on a leader line (spread over up to 3 rows so none overlap; smaller type for small slices).
// Activity colors live in the list beside it only. A slice or a card opens that area's page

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

// الهندسة (وحدات الـ viewBox): الحلقة في النص، وحواليها 3 صفوف للكلام (بيكبر ويصغر مع العجلة لأنه جوه الـ viewBox)
// Geometry (viewBox units): the ring in the middle, 3 label rows around it (scales with the wheel: it's in the viewBox)
const SIZE = 600;
const C = SIZE / 2;
const R = 200; // نص قطر الحلقة من برّه - the ring's outer radius
const RI = 126; // من جوه - the inner radius
const LABEL_ROW = [0, 26, 52]; // زيادة نص القطر لكل صف كلام (لما يزحموا) - the extra radius per label row (when crowded)
// مقاس الخط حسب حجم الشريحة - the type size by slice size
const fontOf = (span: number) => (span >= 40 ? 20 : span >= 18 ? 17.5 : span >= 9 ? 15.5 : 13.5);
// الكلام بيلف مع العجلة وبيفضل معدول، فبيتحط بعيد عن الحلقة بنص قطره هو (عمره ما يلمسها في أي زاوية)
// Labels turn with the wheel and stay upright, so each sits its own half-diagonal away from the ring (never touching it)
const halfDiag = (text: string, fs: number) => Math.hypot((text.length * fs * 0.52) / 2, fs); // صفوف الكلام برّه (بالتبادل لما يزحموا) - the outer label rows (alternating when crowded)
const ONE_ROW_GAP = 24; // درجات بين كلامين في صف واحد - degrees between two labels on one row
const MIN_GAP = 9;
const SIDE_ROOM = 0.13; // هامش على كل جنب للكلام اللي برّه الحلقة (نسبة من العجلة) - room on each side for outside labels // أقل مسافة بالدرجات بين كلامين جنب بعض (في صفوف مختلفة) - the smallest gap between neighbours (on different rows)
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
function spreadAngles(desired: number[], gapDeg: number): number[] {
  const n = desired.length;
  if (n === 0) return [];
  const gap = Math.min(gapDeg, 360 / n);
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

export default function AreasWheel({ slices, center, onPick, color = "#EE7000" }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void; color?: string }) {
  // hover = شريحة أو كارت عليه الماوس (x < 0 = جاي من القايمة) - the slice / card under the pointer (x < 0 = from the list)
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  const total = slices.reduce((t, s) => t + s.count, 0);
  const geom = useMemo(() => {
    let at = 0;
    const g = slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const item = { s, a0: at, a1: at + span, mid: at + span / 2, span };
      at += span;
      return item;
    });
    // كل الكلام برّه: صف واحد لو فيه مكان، وإلا 2 أو 3 صفوف بالتبادل - every label outside: one row when there is room, else 2 or 3
    const n = g.length;
    const rows = n * ONE_ROW_GAP <= 360 ? 1 : n * (ONE_ROW_GAP / 2) <= 360 ? 2 : 3;
    const angles = spreadAngles(g.map((x) => x.mid), rows === 1 ? ONE_ROW_GAP : Math.max(MIN_GAP, ONE_ROW_GAP / rows));
    const placed = new Map(
      g.map((x, i) => {
        const fs = fontOf(x.span);
        const text = `${x.s.label}${x.s.areas ? ` (${x.s.areas})` : ""}`;
        const hd = halfDiag(text, fs);
        return [x.s.key, { ang: angles[i], r: R + 8 + hd + LABEL_ROW[i % rows], hd, fs }];
      })
    );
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
      // العجلة مربعة: أصغر من الارتفاع، ومن 68% من العرض (مع هامش على الجنبين للكلام اللي برّه) - square: min(height, 68% of the width incl. side room)
      setSide(Math.max(0, Math.floor(Math.min(height * 0.97, (width * 0.68) / (1 + 2 * SIDE_ROOM)))));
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
      <div className="relative shrink-0 self-center" style={{ width: side, height: side, marginInline: side * SIDE_ROOM }} onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className={`w-full h-full overflow-visible areas-wheel ${paused ? "areas-wheel-paused" : ""}`}
          style={{ ["--wheel-spin" as string]: `${W.spinSeconds}s` }}
          role="img"
          aria-label="عجلة مناطق الخط"
        >
          <g className="wheel-spin">
            {geom.g.map(({ s, a0, a1 }) => (
              <path
                key={s.key}
                d={arc(a0, a1)}
                fill={color}
                fillOpacity={activeKey === s.key ? 1 : activeKey ? 0.5 : 0.85}
                stroke={activeKey === s.key ? "#FFFFFF" : "#0B0F1A"}
                strokeWidth={activeKey === s.key ? 3 : geom.g.length > 1 ? 1.6 : 0}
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
            {/* الكلام: كل منطقة برّه الحلقة بخط رفيع، اسمها كامل وعددها (معدول دايما وهي بتلف)
                Labels: every area outside the ring on a leader line, full name and count (always upright while spinning) */}
            {geom.g.map(({ s, mid }) => {
              const dim = activeKey && activeKey !== s.key ? 0.4 : 1;
              const p = geom.placed.get(s.key)!;
              // الخط أصغر للشرايح الصغيرة - smaller type for small slices
              const fs = p.fs;
              // الخط: من طرف الشريحة لبرّه على طول، وبعدين يميل للكلام (عمره ما يعدي فوق الحلقة)؛ لو الكلام اتزق بعيد،
              // بيلف على قوس برّه الحلقة لحد زاويته - The leader: straight out from the slice, then to the label (never crossing
              // the ring); a label pushed away is reached by an arc just outside the ring
              const ARC_R = R + 10;
              const [sx, sy] = pt(R + 2, mid);
              const [bx, by] = pt(ARC_R, mid);
              const [ax, ay] = pt(ARC_R, p.ang);
              const [ex, ey] = pt(p.r - p.hd + 2, p.ang);
              const diff = p.ang - mid;
              const leader =
                Math.abs(diff) < 0.5
                  ? `M${sx} ${sy} L${ex} ${ey}`
                  : `M${sx} ${sy} L${bx} ${by} A${ARC_R} ${ARC_R} 0 ${Math.abs(diff) > 180 ? 1 : 0} ${diff > 0 ? 1 : 0} ${ax} ${ay} L${ex} ${ey}`;
              const [lx, ly] = pt(p.r, p.ang);
              return (
                <g key={`t-${s.key}`} className="pointer-events-none" opacity={dim}>
                  <path d={leader} fill="none" stroke={color} strokeWidth={1.3} strokeOpacity={0.85} />
                  <circle cx={sx} cy={sy} r={2.2} fill={color} />
                  <g transform={`translate(${lx} ${ly})`}>
                    <g className="wheel-counter">
                      <text textAnchor="middle" y={-1} fontSize={fs} fontWeight={800} fill="#F3F4F6" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3.2}>
                        {s.label}
                        {s.areas ? ` (${formatNumber(s.areas)})` : ""}
                      </text>
                      <text textAnchor="middle" y={fs} fontSize={fs} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={3.2}>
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
