"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها، بباليتة هادية (ثابتة لنفس الاسم، بتدرج خفيف) وفواصل
// بلون الصفحة، وورا منها إضاءة ناعمة بلون الخط بتتنفس. بيلف ببطء (لفة كل 90 ثانية) ويقف لما الماوس عليه أو على منطقة في
// القايمة، والكلام معدول دايما: جوه الشريحة لو قدّه (لحد 12 بكسل)، والصغيرين أوي برّه في عمودين بخط بلونهم. الشريحة اللي عليها
// الماوس بتطلع لبرّه سنة وبتنور. تحتها مفتاح الألوان، وجنبها القايمة بنفس الألوان. "قلل الحركة" في الجهاز = من غير لف
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers, a calm palette (stable per name, soft
// gradient), separators in the page color and a soft breathing glow in the route color behind it. It turns slowly (one
// turn per 90 s), pauses on hover (or a hovered list row), and labels stay upright: inside the slice when they fit (down to
// 12 px), tiny slices outside in two columns with a leader in their color. The hovered slice lifts out and glows. A legend
// below and the list beside it in the same colors. "Reduce motion" = no turning
import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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


// ===== الألوان: باليتة هادية (10 ألوان)، ثابتة لنفس اسم المنطقة، ونفسها في العجلة والمفتاح ونقط القايمة =====
// Colors: a calm 10-color palette, stable per area name, the same in the wheel, the legend and the list dots
const PALETTE = ["#7C9CFF", "#5ED3C4", "#F2B45C", "#E27D9F", "#9B8CFF", "#6CC48B", "#5AB0E8", "#E89A6B", "#B48AD9", "#7FB8A4"];
const SMALL_COLOR = "#4A5568"; // "مناطق صغيرة" - "small areas"
const PAGE_BG = "#0B0F1A"; // لون خلفية الصفحة (الفواصل بين الشرايح) - the page background (slice separators)
const hash = (s: string) => Array.from(s).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
export function areaColors(slices: AreaSlice[]): Map<string, string> {
  const used = new Set<number>();
  const out = new Map<string, string>();
  let prev = -1;
  let first = -1;
  slices.forEach((s, n) => {
    if (s.key === SMALL_AREAS) {
      out.set(s.key, SMALL_COLOR);
      return;
    }
    // اللون المفضل للمنطقة (من اسمها)؛ لو هو نفس لون اللي جنبها أو مستخدم: اللي بعده (ولما الألوان تخلص: بس مش زي جاره)
    // The area's preferred color (from its name); if it equals its neighbour's or is taken: the next one (when all are taken: only not its neighbour's)
    const start = hash(s.key) % PALETTE.length;
    const ok = (i: number, fresh: boolean) => i !== prev && !(n === slices.length - 1 && i === first) && (!fresh || !used.has(i));
    let pick = start;
    for (const fresh of [true, false]) {
      const hit = Array.from({ length: PALETTE.length }, (_, k) => (start + k) % PALETTE.length).find((i) => ok(i, fresh));
      if (hit !== undefined) {
        pick = hit;
        break;
      }
    }
    used.add(pick);
    prev = pick;
    if (first < 0) first = pick;
    out.set(s.key, PALETTE[pick]);
  });
  return out;
}
// نفس اللون أفتح / أغمق (للتدرج) - the same color lighter / darker (for the gradient)
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// ===== الهندسة بالبكسل - geometry in px =====
// الكلام جوه الشريحة لو قدّه (بيصغر لحد 12 بكسل قبل ما يطلع برّه)، وإلا برّه في عمودين يمين / شمال بخط بلون الشريحة.
// العجلة بتلف ببطء (JS، مش CSS): كل لقطة بنعرف زاوية كل شريحة، فالكلام بيتحط معدول، واللي برّه بيترص تاني في عموده
// Labels inside the slice when they fit (shrinking to 12 px before going outside), else outside in two columns with a leader
// in the slice color. The wheel turns slowly (JS, not CSS): each frame knows every slice's angle, so labels are placed
// upright and the outside ones are re-stacked in their column
const OUT_PX = [13, 16]; // مقاس الكلام اللي برّه (بكسل) - the outside label size (px)
const IN_PX = [26, 22, 19, 16, 14, 13, 12]; // مقاسات الكلام جوه، من الأكبر - inside label sizes, biggest first
const RI_SHARE = 118 / 232; // نص قطر الفتحة ÷ نص قطر الحلقة - inner ÷ outer radius
const pt = (cx: number, cy: number, rad: number, deg: number) => [cx + rad * Math.sin((deg * Math.PI) / 180), cy - rad * Math.cos((deg * Math.PI) / 180)];
function arc(cx: number, cy: number, r: number, ri: number, a0: number, a1: number): string {
  // شريحة واحدة بس = دايرة كاملة (نصين) - a single slice = a full ring (two halves)
  if (a1 - a0 >= 359.99) return `${arc(cx, cy, r, ri, a0, a0 + 180)} ${arc(cx, cy, r, ri, a0 + 180, a0 + 360)}`;
  const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = pt(cx, cy, r, a0);
  const [x1, y1] = pt(cx, cy, r, a1);
  const [x2, y2] = pt(cx, cy, ri, a1);
  const [x3, y3] = pt(cx, cy, ri, a0);
  return `M${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${ri} ${ri} 0 ${large} 0 ${x3} ${y3} Z`;
}
const labelText = (s: AreaSlice) => `${s.label}${s.areas ? ` (${s.areas})` : ""}`;
const textW = (text: string, px: number) => text.length * px * 0.56;

// جوه الشريحة: الكلام (سطرين: الاسم + العدد) بيلف معاها ومعدول، فلازم يدخل في أي زاوية: الدايرة اللي حواليه جوه تخن
// الحلقة وجوه طول القوس (بالوتر) - Inside: the label (two lines) turns with the slice and stays upright, so it must fit at any
// angle: its bounding circle within the ring thickness and within the arc (by the chord)
function insideFont(s: AreaSlice, span: number, r: number, ri: number): number | null {
  const rm = (r + ri) / 2;
  const chord = span >= 180 ? 2 * rm : 2 * rm * Math.sin(((span / 2) * Math.PI) / 180);
  const room = Math.min(chord, r - ri) / 2 - 0.5;
  const top = Math.min(IN_PX[0], r / 9);
  // عرض الحروف العربي بخط Cairo العريض ≈ 0.5 من المقاس - Arabic glyph width in bold Cairo ≈ 0.5 of the size
  for (const px of IN_PX.filter((x) => x <= top || x === 12)) {
    if (Math.hypot((labelText(s).length * px * 0.5) / 2, px * 1.05) <= room) return px;
  }
  return null;
}

// العمود: الكلام مترتب بالارتفاع، وكل واحد تحت اللي قبله بمسافة سطره؛ لو عدّى تحت بيترفع لفوق - a column: by height, no overlap
function stack(items: { key: string; y: number; h: number }[], top: number, bottom: number): Map<string, number> {
  const list = items.slice().sort((a, b) => a.y - b.y);
  const ys = list.map((x) => x.y);
  for (let i = 0; i < list.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + (list[i - 1].h + list[i].h) / 2 : top + list[i].h / 2);
  for (let i = list.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i < list.length - 1 ? ys[i + 1] - (list[i + 1].h + list[i].h) / 2 : bottom - list[i].h / 2);
  return new Map(list.map((x, i) => [x.key, ys[i]]));
}

// بيحترم "قلل الحركة" في الجهاز - respects the device's "reduce motion"
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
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

// ===== الدونت نفسه (بيلف لوحده من غير ما يعيد رسم القايمة) - the donut itself (turns without re-rendering the list) =====
type DonutProps = {
  slices: AreaSlice[];
  total: number;
  colors: Map<string, string>;
  w: number;
  h: number;
  glow: string;
  activeKey: string | null;
  paused: boolean;
  center: ReactNode;
  onHover: (h: { key: string; x: number; y: number } | null) => void;
  onSelect: (key: string, pointerType: string) => void;
};
function Donut({ slices, total, colors, w, h, glow, activeKey, paused, center, onHover, onSelect }: DonutProps) {
  const reduced = useReducedMotion();
  const spin = W.spin !== false && !reduced;
  // الزاوية الحالية (لفة كاملة كل spinSeconds ثانية)، بتقف لما الماوس عليها - the current angle (one turn per spinSeconds), paused on hover
  const [rot, setRot] = useState(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    if (!spin) return;
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(100, t - last);
      last = t;
      if (!pausedRef.current && !document.hidden) setRot((r) => (r + (dt * 360) / (W.spinSeconds * 1000)) % 360);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spin]);

  // الثابت: نص القطر، ومقاس كلام كل شريحة (مش بيتغير مع اللف) - the static part: the radius and every label size (rotation-free)
  const base = useMemo(() => {
    const cx = w / 2;
    const cy = h / 2;
    let at = 0;
    const g0 = slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const item = { s, a0: at, span };
      at += span;
      return item;
    });
    const build = (r: number, small: boolean) => {
      const ri = r * RI_SHARE;
      const g = g0.map((x) => ({ ...x, fs: insideFont(x.s, x.span, r, ri) }));
      const outer = g
        .filter((x) => x.fs === null)
        .map((x) => {
          const px = small ? OUT_PX[0] : x.span >= 14 ? OUT_PX[1] : x.span >= 6 ? 14.5 : OUT_PX[0];
          return { key: x.s.key, px, w: textW(`${labelText(x.s)} · ${x.s.count}`, px), h: px * 1.5 };
        });
      return { r, ri, g, outer };
    };
    // الحلقة: أكبر حاجة تسيب جنبها مكان لأعرض كلام برّه (الكلام بيلف فممكن يبقى في أي جنب) - the biggest ring leaving room for the widest outside label (either side)
    const fit = (small: boolean) => {
      let r = Math.max(40, h / 2 - 14);
      for (let k = 0; k < 4; k++) {
        const b = build(r, small);
        const widest = Math.max(0, ...b.outer.map((o) => o.w));
        r = Math.max(40, Math.min(r, h / 2 - 14, cx - 40 - widest));
      }
      return build(r, small);
    };
    let b = fit(false);
    // كتير على العمودين؟ الخط 13 للكل - too many for the two columns? 13 px for all
    if (b.outer.reduce((t, o) => t + o.h, 0) / 2 > h * 0.8) b = fit(true);
    return { ...b, cx, cy };
  }, [slices, total, w, h]);

  // كل لقطة: الزوايا بعد اللف، والكلام اللي برّه بيترص في عموده - each frame: the turned angles; outside labels stacked per column
  const { cx, cy, r, ri } = base;
  const slicesNow = base.g.map((x) => ({ ...x, a0: x.a0 + rot, mid: x.a0 + rot + x.span / 2 }));
  const outerNow = base.outer.map((o) => {
    const sl = slicesNow.find((x) => x.s.key === o.key)!;
    const right = Math.sin((sl.mid * Math.PI) / 180) >= 0;
    const [, ay] = pt(cx, cy, r + 16, sl.mid);
    return { ...o, mid: sl.mid, right, ay };
  });
  const yR = stack(outerNow.filter((o) => o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), 4, h - 4);
  const yL = stack(outerNow.filter((o) => !o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), 4, h - 4);
  const lift = (key: string, mid: number) => (activeKey === key ? pt(0, 0, 6, mid) : [0, 0]);
  // محتوى النص (مصمم على 240×240) بيكبر ويصغر مع الفتحة - the center content (designed at 240×240) scales with the hole
  const centerScale = (ri * 2 * 0.8) / 240;

  return (
    <>
      {/* إضاءة ناعمة ورا الدونت بلون الخط بتتنفس (6 ثواني) - a soft glow behind the donut in the route color, breathing (6 s) */}
      <div
        className="areas-glow absolute pointer-events-none rounded-full"
        style={{ left: cx - r * 1.25, top: cy - r * 1.25, width: r * 2.5, height: r * 2.5, background: `radial-gradient(circle, ${glow} 0%, ${glow}00 68%)`, filter: "blur(70px)" }}
      />
      <svg viewBox={`0 0 ${Math.max(1, w)} ${Math.max(1, h)}`} className="relative w-full h-full overflow-visible" role="img" aria-label="عجلة مناطق الخط">
        <defs>
          {/* تدرج لكل شريحة: أفتح عند الحرف الخارجي وأغمق شوية جوه - per slice: lighter at the outer edge, a bit darker inside */}
          {slicesNow.map((x, i) => {
            const mid = x.a0 + x.span / 2;
            const [x1, y1] = pt(cx, cy, ri, mid);
            const [x2, y2] = pt(cx, cy, r, mid);
            const c = colors.get(x.s.key) ?? SMALL_COLOR;
            return (
              <linearGradient key={x.s.key} id={`aw-l${i}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
                <stop offset={0} stopColor={shade(c, -0.22)} />
                <stop offset={1} stopColor={shade(c, 0.1)} />
              </linearGradient>
            );
          })}
          {/* الزجاج في النص: أفتح سنة وضل جوه ناعم - the center glass: a touch lighter with a soft inner shadow */}
          <radialGradient id="aw-glass" cx={cx} cy={cy} r={ri} gradientUnits="userSpaceOnUse">
            <stop offset={0.7} stopColor="#1A2236" />
            <stop offset={1} stopColor="#0D1220" />
          </radialGradient>
          <filter id="aw-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="1" stdDeviation="1.6" floodColor="#000" floodOpacity="0.75" />
          </filter>
          <filter id="aw-lift" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#FFFFFF" floodOpacity="0.35" />
          </filter>
          <filter id="aw-halo" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>
        {/* هالة خفيفة حوالين الدونت - a faint halo around the donut */}
        <circle cx={cx} cy={cy} r={r + 9} fill="none" stroke={glow} strokeOpacity={0.22} strokeWidth={6} filter="url(#aw-halo)" />
        {slicesNow.map((x, i) => {
          const [dx, dy] = lift(x.s.key, x.mid);
          return (
            <path
              key={x.s.key}
              d={arc(cx, cy, r, ri, x.a0, x.a0 + x.span)}
              transform={`translate(${dx} ${dy})`}
              fill={`url(#aw-l${i})`}
              fillOpacity={activeKey && activeKey !== x.s.key ? 0.5 : 1}
              stroke={PAGE_BG}
              strokeWidth={slicesNow.length > 1 ? 2 : 0}
              filter={activeKey === x.s.key ? "url(#aw-lift)" : undefined}
              className="cursor-pointer transition-[fill-opacity]"
              onPointerMove={(e) => {
                const bx = (e.currentTarget.ownerSVGElement?.parentElement as HTMLElement).getBoundingClientRect();
                onHover({ key: x.s.key, x: e.clientX - bx.left, y: e.clientY - bx.top });
              }}
              onPointerDown={(e) => {
                if (e.pointerType === "touch") e.preventDefault();
              }}
              onClick={(e) => onSelect(x.s.key, (e.nativeEvent as PointerEvent).pointerType ?? "mouse")}
            >
              <title>{`${x.s.label}: ${x.s.count} عميل`}</title>
            </path>
          );
        })}
        {/* الزجاج في النص - the center glass */}
        <circle cx={cx} cy={cy} r={ri - 3} fill="url(#aw-glass)" stroke="#FFFFFF" strokeOpacity={0.1} strokeWidth={1} />
        {/* الكلام جوه الشريحة: أبيض بضل غامق ناعم، معدول وهي بتلف - inside labels: white with a soft dark shadow, upright while turning */}
        {slicesNow.map((x) => {
          if (x.fs === null) return null;
          const [dx, dy] = lift(x.s.key, x.mid);
          const [tx, ty] = pt(cx, cy, (r + ri) / 2, x.mid);
          const fs = x.fs;
          return (
            <g key={`t-${x.s.key}`} transform={`translate(${tx + dx} ${ty + dy})`} className="pointer-events-none" opacity={activeKey && activeKey !== x.s.key ? 0.45 : 1} filter="url(#aw-shadow)">
              <text textAnchor="middle" y={-fs * 0.15} fontSize={fs} fontWeight={800} fill="#FFFFFF" fontFamily="Cairo, sans-serif">
                {labelText(x.s)}
              </text>
              <text textAnchor="middle" y={fs * 0.95} fontSize={fs} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif">
                {formatNumber(x.s.count)}
              </text>
            </g>
          );
        })}
        {/* الصغيرين أوي برّه: عمودين على جنب الحلقة، بخط بلون الشريحة من طرفها (نقطة) - tiny slices outside: two columns, leaders in the slice color */}
        {outerNow.map((o) => {
          const col = colors.get(o.key) ?? SMALL_COLOR;
          const y = (o.right ? yR : yL).get(o.key) ?? o.ay;
          const x = o.right ? cx + r + 30 : cx - r - 30;
          const [sx, sy] = pt(cx, cy, r + 2, o.mid);
          const [ex, ey] = pt(cx, cy, r + 14, o.mid);
          const s = slices.find((q) => q.key === o.key)!;
          return (
            <g
              key={`o-${o.key}`}
              className="cursor-pointer"
              opacity={activeKey && activeKey !== o.key ? 0.35 : 1}
              onClick={() => onSelect(o.key, "mouse")}
              onPointerEnter={() => onHover({ key: o.key, x: -1, y: -1 })}
              onPointerLeave={() => onHover(null)}
            >
              <path d={`M${sx} ${sy} L${ex} ${ey} L${o.right ? x - 6 : x + 6} ${y}`} fill="none" stroke={col} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
              {/* النقطة على طرف الشريحة - the dot on the slice edge */}
              <circle cx={sx} cy={sy} r={3.6} fill={col} stroke={PAGE_BG} strokeWidth={1.2} />
              <text x={x} y={y + o.px * 0.36} textAnchor={o.right ? "start" : "end"} direction="ltr" fontSize={o.px} fontWeight={800} fill="#F3F4F6" fontFamily="Cairo, sans-serif" filter="url(#aw-shadow)">
                {o.right ? (
                  <>
                    <tspan fill="#FDE68A">{formatNumber(s.count)}</tspan> · {labelText(s)}
                  </>
                ) : (
                  <>
                    {labelText(s)} · <tspan fill="#FDE68A">{formatNumber(s.count)}</tspan>
                  </>
                )}
              </text>
            </g>
          );
        })}
      </svg>
      {/* النص: لافتة الخط والمندوب والإجمالي (ثابت) - the center: route sign, rep and total (still) */}
      <div className="absolute pointer-events-none flex items-center justify-center" style={{ left: cx - 120, top: cy - 120, width: 240, height: 240 }}>
        <div className="wheel-center shrink-0 flex flex-col items-center justify-center gap-1.5 text-center" style={{ width: 240, height: 240, transform: `scale(${centerScale})` }}>
          {center}
        </div>
      </div>
    </>
  );
}

const LIST_KEY = "elsafwa:areas-list-open";
export default function AreasWheel({ slices, center, onPick, glow = "#EE7000" }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void; glow?: string }) {
  // hover = شريحة أو كارت عليه الماوس (x < 0 = جاي من القايمة / المفتاح) - the slice / card under the pointer (x < 0 = from the list / legend)
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  const [inside, setInside] = useState(false); // الماوس على العجلة (بتقف) - the pointer is over the wheel (it pauses)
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

  // مقاس العجلة من المساحة الفاضية فعلا (ResizeObserver: تغيير الحجم / ملء الشاشة / الزوم)، والمفتاح تحتها
  // The wheel size from the real free space (ResizeObserver: resize / fullscreen / zoom), the legend below it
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
  const legendH = legendRef.current?.getBoundingClientRect().height ?? 30;
  // القايمة مفتوحة (~42%): العجلة 58% من العرض؛ مقفولة: كل العرض - list open (~42%): the wheel gets 58%; closed: the whole width
  const share = listOpen ? 0.58 : 1;
  const area = { w: Math.max(0, Math.floor(box.w * share - 24)), h: Math.max(0, Math.floor(box.h - legendH - 12)) };
  const activeKey = hover?.key ?? touched;
  const shown = activeKey ? slices.find((s) => s.key === activeKey) : undefined;
  const select = useCallback(
    (key: string, pointerType: string) => {
      if (pointerType === "touch" && touched !== key) {
        setTouched(key);
        return;
      }
      onPick(key);
    },
    [touched, onPick]
  );
  const centerContent = (
    <>
      {center}
      <p className="leading-[1.1]">
        <N value={total} className="text-[34px] font-extrabold text-white" />
      </p>
      <p className="text-[14px] text-gray-400 font-bold whitespace-nowrap">عميل · {formatNumber(slices.length)} منطقة</p>
    </>
  );

  return (
    <div ref={rootRef} className="flex-1 min-h-0 flex gap-3 items-stretch">
      {/* العجلة + المفتاح تحتها - the wheel + the legend below it */}
      <div className="relative min-w-0 flex flex-col items-center justify-center" style={{ flex: listOpen ? `0 0 calc(${share * 100}% - 12px)` : "1 1 auto" }}>
        <button
          type="button"
          onClick={toggleList}
          className="absolute top-0 end-0 z-[2] rounded-lg border border-cardBorder bg-card/90 px-2 py-0.5 text-[12px] font-bold text-gray-300 hover:text-white hover:bg-white/5"
          title={listOpen ? "اقفل قايمة المناطق عشان العجلة تكبر" : "افتح قايمة المناطق"}
        >
          {listOpen ? "◀ اقفل القايمة" : "▶ قايمة المناطق"}
        </button>
        <div
          className="relative shrink-0"
          style={{ width: area.w, height: area.h }}
          onPointerEnter={() => setInside(true)}
          onPointerLeave={() => {
            setInside(false);
            setHover(null);
          }}
        >
          <Donut
            slices={slices}
            total={total}
            colors={colors}
            w={area.w}
            h={area.h}
            glow={glow}
            activeKey={activeKey}
            paused={inside || !!hover || !!touched}
            center={centerContent}
            onHover={setHover}
            onSelect={select}
          />
          {shown && (
            <div className="absolute z-10 pointer-events-none" style={hover && hover.x >= 0 ? { left: hover.x + 14, top: hover.y + 14 } : { left: "50%", top: 4, transform: "translateX(-50%)" }}>
              <SliceCard a={shown} />
              {touched && !hover && <p className="mt-1 text-center text-[12px] text-gray-300">المس تاني عشان تفتح المنطقة</p>}
            </div>
          )}
        </div>
        {/* مفتاح الألوان: سطرين في النص (من غير شريط تمرير) - the color legend: centered, wrapping to two lines (no scrollbar) */}
        <div ref={legendRef} className="mt-2 w-full flex flex-wrap justify-center gap-x-3 max-[1599px]:gap-x-2 gap-y-0 px-1">
          {slices.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onPick(s.key)}
              onPointerEnter={() => setHover({ key: s.key, x: -1, y: -1 })}
              onPointerLeave={() => setHover(null)}
              className={`inline-flex items-center gap-1.5 max-[1599px]:gap-1 text-[13px] max-[1599px]:text-[11px] leading-[1.6] font-bold whitespace-nowrap ${activeKey === s.key ? "text-white" : "text-gray-300 hover:text-white"}`}
            >
              <span className="w-3 h-3 max-[1599px]:w-2.5 max-[1599px]:h-2.5 rounded-full shrink-0" style={{ background: colors.get(s.key) }} />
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
              color={colors.get(s.key) ?? SMALL_COLOR}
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
