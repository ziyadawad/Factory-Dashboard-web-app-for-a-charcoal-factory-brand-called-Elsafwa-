"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها، ولكل منطقة لونها (ثابت لنفس الاسم) وبينهم فواصل رفيعة
// غامقة. بيلف ببطء (60 ثانية) ويقف لما تقف عليه، والكلام فاضل معدول. الاسم والعدد جوه الشريحة لو قدّها، وإلا برّه بخط ونقطة
// بلونها (مفيش كلام بيركب على التاني). تحتها مفتاح الألوان، وجنبها قايمة المناطق بنفس الألوان (بتتقفل عشان العجلة تكبر)
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers, each area its own color (stable per
// name) with thin dark separators. It spins slowly, pauses on hover / touch and keeps its labels upright. Name and count sit
// inside the slice when they fit, else outside with a leader line and dot in its color (never overlapping). A color legend
// below, and the area list beside it in the same colors (collapsible so the wheel can grow)

import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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


// ===== لون كل منطقة: من باليتة، ثابت لنفس اسم المنطقة (hash)، ولو اتنين في نفس الخط وقعوا على نفس اللون التاني بياخد اللي بعده
// Each area's color: from a palette, stable per area name (hash); two areas of one route on the same color = the next free one
// 18 درجة لون متباعدة (الدرجة hue + التشبع والإضاءة) - 18 well-spaced hues (hue + saturation / lightness)
const HUES = [24, 210, 130, 48, 275, 330, 175, 0, 90, 195, 38, 255, 155, 345, 225, 300, 110, 15];
const PALETTE = HUES.map((h, i) => `hsl(${h} ${i % 2 ? 72 : 82}% ${i % 3 === 2 ? 58 : 50}%)`);
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const hash = (s: string) => Array.from(s).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
export function areaColors(slices: AreaSlice[]): Map<string, string> {
  const used: number[] = [];
  const out = new Map<string, string>();
  let prev: number | null = null;
  const firstHue = { v: null as number | null };
  slices.forEach((s, n) => {
    if (s.key === SMALL_AREAS) {
      out.set(s.key, "#6B7280");
      return;
    }
    // اللون المفضل للمنطقة (ثابت لنفس الاسم)، ولو قريب من اللي جنبه أو مستخدم: اللي بعده
    // The area's preferred color (stable per name); if close to its neighbour or already used: the next one
    const start = hash(s.key) % PALETTE.length;
    let pick = start;
    for (let k = 0; k < PALETTE.length; k++) {
      const i = (start + k) % PALETTE.length;
      const h = HUES[i];
      const nearPrev = prev !== null && hueGap(h, prev) < 40;
      const nearFirst = n === slices.length - 1 && firstHue.v !== null && hueGap(h, firstHue.v) < 40;
      if (!used.includes(i) && !nearPrev && !nearFirst) {
        pick = i;
        break;
      }
    }
    used.push(pick);
    prev = HUES[pick];
    if (firstHue.v === null) firstHue.v = HUES[pick];
    out.set(s.key, PALETTE[pick]);
  });
  return out;
}

// الهندسة (وحدات الـ viewBox): حلقة تخينة عشان الكلام يتكتب جوه الشرايح الكبيرة - geometry: a thick ring so labels fit inside
const SIZE = 640;
const C = SIZE / 2;
const R = 232; // نص قطر الحلقة من برّه - the ring's outer radius
const RI = 118; // من جوه - the inner radius
const RM = (R + RI) / 2;
const SIDE_ROOM = 0.14; // هامش على كل جنب للكلام اللي برّه (نسبة من العجلة) - room on each side for outside labels
// الكلام بيلف مع العجلة وبيفضل معدول، فمقاسه = دايرة بنص قطره (عمره ما يخرج منها في أي زاوية)
// Labels turn with the wheel and stay upright, so their size is a circle of their half-diagonal (never leaving it at any angle)
const halfDiag = (text: string, fs: number) => Math.hypot((text.length * fs * 0.52) / 2, fs * 1.05);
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
const labelText = (s: AreaSlice) => `${s.label}${s.areas ? ` (${s.areas})` : ""}`;

// الكلام جوه الشريحة لو قدّه (أكبر خط يدخل)، وإلا برّه - the label inside the slice when it fits (the biggest type that does), else outside
function insideFont(s: AreaSlice, span: number): number | null {
  const room = Math.min((R - RI) / 2, span >= 180 ? RM : RM * Math.sin(((span / 2) * Math.PI) / 180)) - 3;
  for (const fs of [26, 22, 19, 16.5, 14.5]) if (halfDiag(labelText(s), fs) <= room) return fs;
  return null;
}

// الكلام برّه: بالترتيب حوالين الدايرة، وكل اتنين جنب بعض في نفس الصف بينهم مسافة قد مقاسهم (مفيش تداخل)؛ مفيش مكان = 2 أو 3 صفوف
// Outside labels: in order around the circle, neighbours on a row spaced by their own size (no overlap); no room = 2 or 3 rows
type Outer = { key: string; mid: number; hd: number };
function placeOuter(list: Outer[]): Map<string, { ang: number; r: number }> {
  const out = new Map<string, { ang: number; r: number }>();
  if (list.length === 0) return out;
  const tryRows = (rows: number) => {
    const rOf = (i: number) => R + 10 + list[i].hd + (i % rows) * 34;
    const ang = list.map((x) => x.mid);
    // الزاوية اللازمة بين كلامين في نفس الصف - the angle needed between two labels on one row
    const need = (i: number, j: number) => {
      const r = Math.min(rOf(i), rOf(j));
      return (2 * Math.asin(Math.min(1, (list[i].hd + list[j].hd + 4) / (2 * r))) * 180) / Math.PI;
    };
    for (let i = rows; i < list.length; i++) ang[i] = Math.max(ang[i], ang[i - rows] + need(i - rows, i));
    // ولا يركب على أول الصف بعد لفة كاملة - nor wrap onto the start of its row after a full turn
    let fits = true;
    for (let i = Math.max(0, list.length - rows); i < list.length; i++) {
      const first = i % rows;
      if (first !== i && ang[i] + need(i, first) > ang[first] + 360) fits = false;
    }
    return { fits, ang, rOf };
  };
  let best = tryRows(1);
  if (!best.fits) best = tryRows(2);
  if (!best.fits) best = tryRows(3);
  list.forEach((x, i) => out.set(x.key, { ang: best.ang[i], r: best.rOf(i) }));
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

// كارت منطقة في القايمة: لون المنطقة (زي العجلة)، الاسم والعدد، وتحته شرايح النشاط والباكت والمديونية
// An area card: the area color (as on the wheel), name and count, then activity / packets / debt chips
function AreaRow({ s, color, rank, on, onPick, onHover }: { s: AreaSlice; color: string; rank: string; on: boolean; onPick: () => void; onHover: (on: boolean) => void }) {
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
      <span className="shrink-0 mt-1.5 w-3.5 h-3.5 rounded-full" style={{ background: color, boxShadow: on ? `0 0 0 3px ${color}55` : undefined }} />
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

const LIST_KEY = "elsafwa:areas-list-open";
export default function AreasWheel({ slices, center, onPick }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void }) {
  // hover = شريحة أو كارت عليه الماوس (x < 0 = جاي من القايمة / المفتاح) - the slice / card under the pointer (x < 0 = from the list / legend)
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  // قايمة المناطق تتقفل عشان العجلة تاخد مكانها (محفوظة في المتصفح) - the list can collapse so the wheel takes its room (remembered)
  const [listOpen, setListOpen] = useState(true);
  useEffect(() => {
    try {
      setListOpen(window.localStorage.getItem(LIST_KEY) !== "0");
    } catch {}
  }, []);
  const toggleList = () =>
    setListOpen((was) => {
      try {
        window.localStorage.setItem(LIST_KEY, was ? "0" : "1");
      } catch {}
      return !was;
    });
  const total = slices.reduce((t, s) => t + s.count, 0);
  const colors = useMemo(() => areaColors(slices), [slices]);
  const geom = useMemo(() => {
    let at = 0;
    const g = slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const item = { s, a0: at, a1: at + span, mid: at + span / 2, span, fs: insideFont(s, span) };
      at += span;
      return item;
    });
    // اللي مش قد الشريحة برّه، بخط أصغر للشرايح الصغيرة - the ones that don't fit go outside, smaller type for small slices
    const outer = g
      .filter((x) => x.fs === null)
      .map((x) => {
        const fs = x.span >= 18 ? 17 : x.span >= 8 ? 15 : 13.5;
        return { key: x.s.key, mid: x.mid, hd: halfDiag(labelText(x.s), fs), fs };
      });
    const placed = placeOuter(outer);
    const outerFs = new Map(outer.map((o) => [o.key, { fs: o.fs, hd: o.hd }]));
    return { g, placed, outerFs };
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

  // مقاس العجلة من المساحة الفاضية فعلا (ResizeObserver)، والمفتاح تحتها - the wheel size from the real free space, the legend below it
  const rootRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setBox({ w: width, h: height });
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
  const legendH = legendRef.current?.getBoundingClientRect().height ?? 60;
  // القايمة مفتوحة: العجلة لحد 64% من العرض؛ مقفولة: كل العرض - list open: up to 64% of the width; closed: the whole width
  const share = listOpen ? 0.64 : 1;
  const side = Math.max(0, Math.floor(Math.min(box.h - legendH - 8, (box.w * share - 40) / (1 + 2 * SIDE_ROOM))));
  // الفتحة اللي في النص بالبكسل، ومحتواها (مصمم على 240×240) بيكبر ويصغر معاها - the center hole in px; its content scales with it
  const hole = (side * 2 * RI) / SIZE;
  const centerScale = (hole * 0.8) / 240;

  return (
    <div ref={rootRef} className="flex-1 min-h-0 flex gap-3 items-stretch">
      {/* العجلة + المفتاح تحتها - the wheel + the legend below it */}
      <div className="relative min-w-0 flex flex-col items-center justify-start" style={{ flex: listOpen ? `0 0 ${share * 100}%` : "1 1 auto" }}>
        <button
          type="button"
          onClick={toggleList}
          className="absolute top-0 end-0 z-[2] rounded-lg border border-cardBorder bg-card/90 px-2 py-0.5 text-[12px] font-bold text-gray-300 hover:text-white hover:bg-white/5"
          title={listOpen ? "اقفل قايمة المناطق عشان العجلة تكبر" : "افتح قايمة المناطق"}
        >
          {listOpen ? "◀ اقفل القايمة" : "▶ قايمة المناطق"}
        </button>
        <div className="relative shrink-0" style={{ width: side, height: side, marginInline: side * SIDE_ROOM }} onPointerLeave={() => setHover(null)}>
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
                  fill={colors.get(s.key)}
                  fillOpacity={activeKey === s.key ? 1 : activeKey ? 0.45 : 0.9}
                  stroke={activeKey === s.key ? "#FFFFFF" : "#0B0F1A"}
                  strokeWidth={activeKey === s.key ? 3 : geom.g.length > 1 ? 1.6 : 0}
                  className="cursor-pointer transition-[fill-opacity]"
                  onPointerMove={(e) => {
                    const b = (e.currentTarget.ownerSVGElement?.parentElement as HTMLElement).getBoundingClientRect();
                    setHover({ key: s.key, x: e.clientX - b.left, y: e.clientY - b.top });
                  }}
                  onPointerDown={(e) => {
                    if (e.pointerType === "touch") e.preventDefault();
                  }}
                  onClick={(e) => select(s.key, (e.nativeEvent as PointerEvent).pointerType ?? "mouse")}
                >
                  <title>{`${s.label}: ${s.count} عميل`}</title>
                </path>
              ))}
              {/* الكلام: جوه الشريحة لو قدّه، وإلا برّه بخط بلون الشريحة ونقطة بلونها (معدول دايما وهي بتلف)
                  Labels: inside the slice when they fit, else outside with a leader line and a dot in the slice color (always upright) */}
              {geom.g.map(({ s, mid, fs }) => {
                const dim = activeKey && activeKey !== s.key ? 0.4 : 1;
                const col = colors.get(s.key) ?? "#9CA3AF";
                const lines = (size: number, fill: string) => (
                  <>
                    <text textAnchor="middle" y={-size * 0.15} fontSize={size} fontWeight={800} fill={fill} fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={size * 0.2}>
                      {labelText(s)}
                    </text>
                    <text textAnchor="middle" y={size * 0.95} fontSize={size} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={size * 0.2}>
                      {formatNumber(s.count)}
                    </text>
                  </>
                );
                if (fs !== null) {
                  const [x, y] = pt(RM, mid);
                  return (
                    <g key={`t-${s.key}`} transform={`translate(${x} ${y})`} className="pointer-events-none" opacity={dim}>
                      <g className="wheel-counter">{lines(fs, "#FFFFFF")}</g>
                    </g>
                  );
                }
                const p = geom.placed.get(s.key)!;
                const o = geom.outerFs.get(s.key)!;
                // الخط: من طرف الشريحة لبرّه، ولو الكلام اتزق بعيد بيلف على قوس برّه الحلقة لحد زاويته
                // The leader: straight out from the slice, and along an arc just outside the ring when the label was pushed away
                const ARC_R = R + 8;
                const [sx, sy] = pt(R + 1, mid);
                const [bx, by] = pt(ARC_R, mid);
                const [ax, ay] = pt(ARC_R, p.ang);
                const [ex, ey] = pt(p.r - o.hd + 2, p.ang);
                const diff = p.ang - mid;
                const leader =
                  Math.abs(diff) < 0.5
                    ? `M${sx} ${sy} L${ex} ${ey}`
                    : `M${sx} ${sy} L${bx} ${by} A${ARC_R} ${ARC_R} 0 ${Math.abs(diff) > 180 ? 1 : 0} ${diff > 0 ? 1 : 0} ${ax} ${ay} L${ex} ${ey}`;
                const [lx, ly] = pt(p.r, p.ang);
                return (
                  <g key={`t-${s.key}`} className="pointer-events-none" opacity={dim}>
                    <path d={leader} fill="none" stroke={col} strokeWidth={1.8} />
                    <circle cx={sx} cy={sy} r={2.6} fill={col} />
                    <circle cx={ex} cy={ey} r={4} fill={col} stroke="#0B0F1A" strokeWidth={1.5} />
                    <g transform={`translate(${lx} ${ly})`}>
                      <g className="wheel-counter">{lines(o.fs, "#F3F4F6")}</g>
                    </g>
                  </g>
                );
              })}
            </g>
          </svg>
          {/* النص: لافتة الخط والمندوب والإجمالي (مش بيلف) - the center: route sign, rep and total (doesn't spin) */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="wheel-center shrink-0 flex flex-col items-center justify-center gap-1.5 text-center" style={{ width: 240, height: 240, transform: `scale(${centerScale})` }}>
              {center}
              <p className="leading-[1.1]">
                <N value={total} className="text-[34px] font-extrabold text-white" />
              </p>
              <p className="text-[14px] text-gray-400 font-bold whitespace-nowrap">عميل · {formatNumber(slices.length)} منطقة</p>
            </div>
          </div>
          {shown && (
            <div className="absolute z-10 pointer-events-none" style={hover && hover.x >= 0 ? { left: hover.x + 14, top: hover.y + 14 } : { left: "50%", top: 4, transform: "translateX(-50%)" }}>
              <SliceCard a={shown} />
              {touched && !hover && <p className="mt-1 text-center text-[12px] text-gray-300">المس تاني عشان تفتح المنطقة</p>}
            </div>
          )}
        </div>
        {/* مفتاح الألوان: نفس ألوان العجلة والقايمة - the color legend: the same colors as the wheel and the list */}
        <div ref={legendRef} className="mt-2 w-full max-h-[76px] overflow-y-auto flex flex-wrap justify-center gap-x-3 gap-y-1 px-2">
          {slices.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onPick(s.key)}
              onPointerEnter={() => setHover({ key: s.key, x: -1, y: -1 })}
              onPointerLeave={() => setHover(null)}
              className={`inline-flex items-center gap-1.5 text-[13px] font-bold whitespace-nowrap ${activeKey === s.key ? "text-white" : "text-gray-300 hover:text-white"}`}
            >
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: colors.get(s.key) }} />
              {s.label} <span className="text-gray-500 font-numbers">{formatNumber(s.count)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* كروت المناطق بنفس ترتيب العجلة وألوانها (بتتقفل) - the area cards in the wheel's order and colors (collapsible) */}
      {listOpen && (
        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto rounded-2xl border border-cardBorder bg-card/90 p-2 flex flex-col gap-1.5">
          {slices.map((s, i) => (
            <AreaRow
              key={s.key}
              s={s}
              color={colors.get(s.key) ?? "#9CA3AF"}
              rank={s.key === SMALL_AREAS ? "…" : String(i + 1)}
              on={activeKey === s.key}
              onPick={() => onPick(s.key)}
              onHover={(on) => setHover(on ? { key: s.key, x: -1, y: -1 } : null)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
