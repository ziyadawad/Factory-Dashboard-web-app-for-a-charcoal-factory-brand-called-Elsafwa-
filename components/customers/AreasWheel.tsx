"use client";

// عجلة مناطق الخط: دونت (SVG) شريحة لكل منطقة بحجم عدد عملاؤها (حتى لو عميل واحد)، بباليتة هادية ثابتة لنفس الاسم. الحلقة الكبيرة
// وكلامها ثابتين: جوه الشريحة لو قدّه، والصغيرين برّه في عمودين يمين / شمال بخط بلونهم. جوه منها حلقة زينة رفيعة (من غير كلام، نفس
// الألوان الهادية) بتلف ببطء. المقاس من الصندوق بتاعها نفسه (ResizeObserver) بمسافة للكلام، ومقصوصة عليه فعمرها ما تغطي حاجة
// The route's areas wheel: an SVG donut, a slice per area sized by its customers (even one), a calm palette stable per name.
// The big ring and its labels stay still: inside the slice when they fit, tiny slices outside in two side columns with a
// leader in their color. Inside it a thin decorative ring (no labels, same soft colors) turns slowly. Sized from its own box
// (ResizeObserver) with room for the labels, and clipped to it, so it never covers anything around it
import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber } from "@/lib/format";
import type { CustomerRow } from "@/lib/customer-types";
import { Money, N } from "./common";

const W = dashboardConfig.customers.wheel;

export type AreaSlice = { key: string; label: string; count: number; active: number; notActive: number; stopped: number; packets: number; debt: number };

// شريحة لكل منطقة (الأكبر الأول) - a slice per area (biggest first)
export function areaSlices(rows: CustomerRow[]): AreaSlice[] {
  const map = new Map<string, AreaSlice>();
  for (const r of rows) {
    const a = map.get(r.areaKey) ?? { key: r.areaKey, label: r.area ?? "بدون منطقة", count: 0, active: 0, notActive: 0, stopped: 0, packets: 0, debt: 0 };
    a.count += 1;
    if (r.activity === "active") a.active += 1;
    else if (r.activity === "notActive") a.notActive += 1;
    else a.stopped += 1;
    a.packets += r.month.packets;
    a.debt += r.debt;
    map.set(r.areaKey, a);
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ar"));
}

// ===== الألوان: باليتة هادية (10 ألوان)، ثابتة لنفس اسم المنطقة، ونفسها في العجلة والمفتاح ونقط القايمة =====
// Colors: a calm 10-color palette, stable per area name, the same in the wheel, the legend and the list dots
const PALETTE = ["#7C9CFF", "#5ED3C4", "#F2B45C", "#E27D9F", "#9B8CFF", "#6CC48B", "#5AB0E8", "#E89A6B", "#B48AD9", "#7FB8A4"];
const FALLBACK = "#4A5568"; // لون احتياطي - a fallback color
const PAGE_BG = "#0B0F1A"; // لون خلفية الصفحة (الفواصل بين الشرايح) - the page background (slice separators)
const hash = (s: string) => Array.from(s).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
export function areaColors(slices: AreaSlice[]): Map<string, string> {
  const used = new Set<number>();
  const out = new Map<string, string>();
  let prev = -1;
  let first = -1;
  slices.forEach((s, n) => {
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
// الكلام جوه الشريحة لو قدّه (بيصغر لحد 12 بكسل قبل ما يطلع برّه)، وإلا برّه في عمودين ثابتين يمين / شمال بخط بلون الشريحة
// Labels inside the slice when they fit (shrinking to 12 px before going outside), else outside in two fixed columns
// (right / left) with a leader in the slice color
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
const labelText = (s: AreaSlice) => s.label;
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
      <p className="text-[15px] font-extrabold text-white mb-1">📍 {a.label}</p>
      {row("العملاء", <N value={a.count} />)}
      {row("🟢 نشط", <N value={a.active} />, "text-statusGreen")}
      {row("🟡 مش نشط", <N value={a.notActive} />, "text-statusAmber")}
      {row("🔴 متوقف", <N value={a.stopped} />, "text-statusRed")}
      {row("📦 باكت الشهر", <N value={a.packets} />, "text-brandYellow")}
      {row("💰 المديونية", <Money value={a.debt} />, "text-brandOrange")}
    </div>
  );
}

// ===== الدونت نفسه - the donut itself =====
type DonutProps = {
  slices: AreaSlice[];
  total: number;
  w: number;
  h: number;
  glow: string;
  activeKey: string | null;
  center: ReactNode;
  onHover: (h: { key: string; x: number; y: number } | null) => void;
  onSelect: (key: string, pointerType: string) => void;
  onNeedHeight: (h: number) => void; // الارتفاع اللازم عشان الكلام اللي برّه يدخل - the height the outside labels need
};
const COL_GAP = 30; // المسافة بين الحلقة وعمود الكلام اللي برّه - the gap between the ring and an outside label column
const EDGE = 8; // هامش من حرف الصندوق - margin from the box edge
function Donut({ slices, total, w, h, glow, activeKey, center, onHover, onSelect, onNeedHeight }: DonutProps) {
  const reduced = useReducedMotion();
  const spin = W.spin !== false && !reduced;

  // كله ثابت (الحلقة الكبيرة مش بتلف): نص القطر، مقاس كلام كل شريحة، وأماكن العمودين - all static (the big ring doesn't turn)
  const layout = useMemo(() => {
    const cx = w / 2;
    const cy = h / 2;
    const spanOf = (s: AreaSlice) => (total > 0 ? (s.count / total) * 360 : 0);
    const build = (order: AreaSlice[], r: number, px: number, offset: number) => {
      const ri = r * RI_SHARE;
      let at = offset;
      const g = order.map((s) => {
        const span = spanOf(s);
        const item = { s, a0: at, span, mid: at + span / 2, fs: insideFont(s, span, r, ri) };
        at += span;
        return item;
      });
      const outer = g
        .filter((x) => x.fs === null)
        .map((x) => {
          const right = Math.sin((x.mid * Math.PI) / 180) >= 0;
          const [, ay] = pt(cx, cy, r + 16, x.mid);
          const cw = String(x.s.count).length * px * 0.62; // عرض الرقم - the count's width
          return { key: x.s.key, mid: x.mid, right, ay, px, cw, w: cw + 8 + textW(labelText(x.s), px), h: px * (px <= 12 ? 1.3 : 1.45) };
        });
      return { r, ri, g, outer };
    };
    // أكبر حلقة: جوه الارتفاع (بمسافة للهالة) وتسيب جنبها مكان لأعرض كلام برّه - the biggest ring within the height that leaves room for the widest outside label
    const fit = (order: AreaSlice[], px: number, offset: number) => {
      let r = Math.max(40, h / 2 - 16);
      let b = build(order, r, px, offset);
      for (let k = 0; k < 5; k++) {
        const widest = Math.max(0, ...b.outer.map((o) => o.w));
        r = Math.max(40, Math.min(h / 2 - 16, cx - COL_GAP - widest - EDGE));
        b = build(order, r, px, offset);
      }
      return b;
    };
    // ترتيب الحلقة: الصغيرين (اللي كلامهم برّه) نصين، واحد متوسط على 3 والتاني على 9، والكبار فوق وتحت. كده خطوط الكلام قصيرة
    // وأفقي تقريبا ومش بتعدّي على الشرايح - Ring order: the tiny slices (outside labels) in two halves centered at 3 and 9
    // o'clock, the big ones at the top and bottom, so leaders stay short, nearly horizontal and never cross the slices
    const arrange = (px: number): { order: AreaSlice[]; offset: number } => {
      const probe = fit(slices, px, 0);
      const outKeys = new Set(probe.outer.map((o) => o.key));
      const tiny = slices.filter((s) => outKeys.has(s.key));
      const big = slices.filter((s) => !outKeys.has(s.key));
      if (tiny.length === 0) return { order: slices, offset: 0 };
      // الصغيرين بالتبادل (عشان النصين يبقوا قد بعض) - tiny ones alternated (two equal halves)
      const t1 = tiny.filter((_, i) => i % 2 === 0);
      const t2 = tiny.filter((_, i) => i % 2 === 1);
      const sum = (l: AreaSlice[]) => l.reduce((t, s) => t + spanOf(s), 0);
      // الكبار: B2 (تحت) لحد ما مركز T2 ييجي على 270 تقريبا، والباقي B1 (فوق) - big ones: B2 (bottom) until T2's center is near 270, the rest B1 (top)
      const target = 180 - (sum(t1) + sum(t2)) / 2;
      const b1: AreaSlice[] = [];
      const b2: AreaSlice[] = [];
      let acc = 0;
      for (const s of big) {
        if (acc + spanOf(s) / 2 <= target) {
          b2.push(s);
          acc += spanOf(s);
        } else b1.push(s);
      }
      // B1 فوق متقسمة نصين حوالين الصفر، T1 يمين، B2 تحت، T2 شمال - B1 split around the top, T1 right, B2 bottom, T2 left
      const order = [...b1, ...t1, ...b2, ...t2];
      return { order, offset: 90 - (sum(b1) + sum(t1) / 2) };
    };
    const fits = (b: ReturnType<typeof build>) =>
      [true, false].every((side) => b.outer.filter((o) => o.right === side).reduce((t, o) => t + o.h, 0) <= h - 2 * EDGE);
    let best = build(slices, 40, 16, 0);
    let order = slices;
    for (const px of [16, 14.5, 13, 12, 11, 10]) {
      const a = arrange(px);
      order = a.order;
      best = fit(order, px, a.offset);
      if (fits(best)) break;
    }
    const yR = stack(best.outer.filter((o) => o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), EDGE, h - EDGE);
    const yL = stack(best.outer.filter((o) => !o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), EDGE, h - EDGE);
    // لو مش داخلين حتى بأصغر خط: الصندوق بيطول (الصفحة بتسكرول) بدل ما الكلام يتقص أو يغطي - still too tall: the box grows (the page scrolls)
    const need = Math.ceil(Math.max(...[true, false].map((side) => best.outer.filter((o) => o.right === side).reduce((t, o) => t + o.h, 0)), 0) + 2 * EDGE);
    // الألوان بترتيب الحلقة الجديد (مفيش شريحتين جنب بعض بنفس اللون) - colors in the final ring order (no two neighbours alike)
    return { ...best, cx, cy, yR, yL, need, colors: areaColors(order) };
  }, [slices, total, w, h]);
  useEffect(() => onNeedHeight(layout.need), [layout.need, onNeedHeight]);

  const { cx, cy, r, ri, g, outer, yR, yL, colors } = layout;
  const lift = (key: string, mid: number) => (activeKey === key ? pt(0, 0, 6, mid) : [0, 0]);
  // حلقة الزينة جوه (من غير كلام) - the inner decorative ring (no labels)
  const dOut = Math.max(10, ri - 9);
  const dIn = Math.max(6, ri - 15);
  // محتوى النص (مصمم على 240×240) بيكبر ويصغر جوه حلقة الزينة - the center content (designed at 240×240) scales inside the decorative ring
  const centerScale = (dIn * 2 * 0.82) / 240;

  return (
    <>
      {/* إضاءة ناعمة ورا الدونت بلون الخط بتتنفس - a soft breathing glow behind the donut in the route color */}
      <div
        className="areas-glow absolute pointer-events-none rounded-full"
        style={{ left: cx - r * 1.15, top: cy - r * 1.15, width: r * 2.3, height: r * 2.3, background: `radial-gradient(circle, ${glow} 0%, ${glow}00 68%)`, filter: "blur(48px)" }}
      />
      <svg viewBox={`0 0 ${Math.max(1, w)} ${Math.max(1, h)}`} width={w} height={h} className="relative block" role="img" aria-label="عجلة مناطق الخط">
        <defs>
          {/* تدرج لكل شريحة: أفتح عند الحرف الخارجي وأغمق شوية جوه - per slice: lighter at the outer edge, a bit darker inside */}
          {g.map((x, i) => {
            const [x1, y1] = pt(cx, cy, ri, x.mid);
            const [x2, y2] = pt(cx, cy, r, x.mid);
            const c = colors.get(x.s.key) ?? FALLBACK;
            return (
              <linearGradient key={x.s.key} id={`aw-l${i}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
                <stop offset={0} stopColor={shade(c, -0.22)} />
                <stop offset={1} stopColor={shade(c, 0.1)} />
              </linearGradient>
            );
          })}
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
        <circle cx={cx} cy={cy} r={r + 7} fill="none" stroke={glow} strokeOpacity={0.22} strokeWidth={5} filter="url(#aw-halo)" />
        {g.map((x, i) => {
          const [dx, dy] = lift(x.s.key, x.mid);
          return (
            <path
              key={x.s.key}
              d={arc(cx, cy, r, ri, x.a0, x.a0 + x.span)}
              transform={`translate(${dx} ${dy})`}
              fill={`url(#aw-l${i})`}
              fillOpacity={activeKey && activeKey !== x.s.key ? 0.5 : 1}
              stroke={PAGE_BG}
              strokeWidth={g.length > 1 ? 2 : 0}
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
        {/* 💫 حلقة الزينة: نفس الشرايح والألوان الهادية (أبهت)، من غير كلام، بتلف ببطء - the decorative ring: same slices and soft colors (dimmer), no labels, turning slowly */}
        <g className="pointer-events-none" opacity={0.55}>
          {spin && <animateTransform attributeName="transform" type="rotate" from={`0 ${cx} ${cy}`} to={`360 ${cx} ${cy}`} dur={`${W.spinSeconds}s`} repeatCount="indefinite" />}
          {g.map((x) => (
            <path key={`d-${x.s.key}`} d={arc(cx, cy, dOut, dIn, x.a0 + (g.length > 1 ? 0.8 : 0), x.a0 + x.span - (g.length > 1 ? 0.8 : 0))} fill={colors.get(x.s.key) ?? FALLBACK} />
          ))}
        </g>
        {/* الكلام جوه الشريحة: أبيض بضل غامق ناعم - inside labels: white with a soft dark shadow */}
        {g.map((x) => {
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
        {/* الصغيرين برّه: عمودين ثابتين يمين / شمال، بخط بلون الشريحة من طرفها - tiny slices outside: two fixed side columns, leaders in the slice color */}
        {outer.map((o) => {
          const col = colors.get(o.key) ?? FALLBACK;
          const y = (o.right ? yR : yL).get(o.key) ?? o.ay;
          const x = o.right ? cx + r + COL_GAP : cx - r - COL_GAP;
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
              <path d={`M${sx} ${sy} L${ex} ${ey} L${o.right ? x - 6 : x + 6} ${y}`} fill="none" stroke={col} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={sx} cy={sy} r={3.4} fill={col} stroke={PAGE_BG} strokeWidth={1.2} />
              {/* الرقم جنب الخط، والاسم لوحده RTL (عشان الأسامي اللي فيها أرقام متتلخبطش) - the count next to the leader, the name as its own RTL text */}
              <text x={x} y={y + o.px * 0.36} textAnchor={o.right ? "start" : "end"} direction="ltr" fontSize={o.px} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" filter="url(#aw-shadow)">
                {formatNumber(s.count)}
              </text>
              <text
                x={o.right ? x + o.cw + 8 : x - o.cw - 8}
                y={y + o.px * 0.36}
                direction="rtl"
                textAnchor={o.right ? "end" : "start"}
                fontSize={o.px}
                fontWeight={800}
                fill="#F3F4F6"
                fontFamily="Cairo, sans-serif"
                filter="url(#aw-shadow)"
              >
                {labelText(s)}
              </text>
            </g>
          );
        })}
      </svg>
      {/* النص: لافتة الخط والمندوب والإجمالي - the center: route sign, rep and total */}
      <div className="absolute pointer-events-none flex items-center justify-center" style={{ left: cx - 120, top: cy - 120, width: 240, height: 240 }}>
        <div className="wheel-center shrink-0 flex flex-col items-center justify-center gap-1.5 text-center" style={{ width: 240, height: 240, transform: `scale(${centerScale})` }}>
          {center}
        </div>
      </div>
    </>
  );
}

export default function AreasWheel({ slices, center, onPick, glow = "#EE7000" }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void; glow?: string }) {
  // hover = شريحة عليها الماوس (x < 0 = من الكلام اللي برّه) - the slice under the pointer (x < 0 = from an outside label)
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  const total = slices.reduce((t, s) => t + s.count, 0);

  // المقاس من الصندوق نفسه (تغيير الحجم / ملء الشاشة / الزوم) - the size from the box itself (resize / fullscreen / zoom)
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // الارتفاع اللي الكلام اللي برّه محتاجه (بيطوّل الصندوق لو أكبر) - the height the outside labels need (grows the box)
  const [need, setNeed] = useState(0);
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
  useEffect(() => setTouched(null), [slices]);
  const centerContent = (
    <>
      {center}
      <p className="leading-[1.1]">
        <N value={total} className="text-[34px] font-extrabold text-white" />
      </p>
      <p className="text-[14px] text-gray-400 font-bold whitespace-nowrap">عميل · {formatNumber(slices.length)} منطقة</p>
    </>
  );
  // الكارت جنب الماوس، جوه الصندوق - the card next to the pointer, kept inside the box
  const cardPos =
    hover && hover.x >= 0
      ? { left: Math.max(4, Math.min(hover.x + 14, box.w - 224)), top: Math.max(4, Math.min(hover.y + 14, box.h - 176)) }
      : { left: "50%", top: 4, transform: "translateX(-50%)" };

  return (
    <div
      ref={boxRef}
      className="relative flex-1 min-h-[340px] overflow-hidden"
      style={{ minHeight: Math.max(340, need) }}
      onPointerLeave={() => setHover(null)}
    >
      {box.w > 0 && box.h > 0 && (
        <Donut slices={slices} total={total} w={box.w} h={box.h} glow={glow} activeKey={activeKey} center={centerContent} onHover={setHover} onSelect={select} onNeedHeight={setNeed} />
      )}
      {shown && (
        <div className="absolute z-10 pointer-events-none" style={cardPos}>
          <SliceCard a={shown} />
          {touched && !hover && <p className="mt-1 text-center text-[12px] text-gray-300">المس تاني عشان تفتح المنطقة</p>}
        </div>
      )}
    </div>
  );
}
