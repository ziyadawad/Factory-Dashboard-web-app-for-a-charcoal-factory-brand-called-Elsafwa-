"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها، ولكل منطقة لونها (ألوان جواهر هادية، ثابتة لنفس الاسم،
// بتدرج خفيف) وبينهم فواصل غامقة. الاسم والعدد جوه الشريحة لو قدّها، وإلا برّه في عمودين (يمين / شمال) بخط ونقطة بلون الشريحة،
// من غير تداخل. تحتها مفتاح الألوان، وجنبها قايمة المناطق بنفس الألوان (بتتقفل عشان العجلة تكبر). الضغط بيفتح المنطقة
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers, each area its own color (calm jewel
// tones, stable per name, a soft gradient) with dark separators. Name and count sit inside the slice when they fit, else
// outside in two columns (right / left) with a leader and dot in the slice color, never overlapping. A color legend below,
// and the area list beside it in the same colors (collapsible so the wheel can grow). A click opens that area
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
// ألوان جواهر هادية (مطفية شوية) تمشي مع الداشبورد الغامق: تيل، نيلي، كهرماني، وردي، زمردي، سماوي، بنفسجي... - muted jewel tones
// [درجة اللون، التشبع، الإضاءة] - [hue, saturation, lightness]
const JEWELS: [number, number, number][] = [
  [174, 48, 40], [234, 42, 56], [38, 62, 50], [345, 45, 54], [152, 44, 40], [199, 52, 48], [265, 38, 58],
  [16, 50, 50], [292, 32, 52], [92, 34, 42], [212, 40, 46], [48, 52, 46], [322, 36, 50], [186, 40, 36],
];
const HUES = JEWELS.map(([h]) => h);
const PALETTE = JEWELS.map(([h, sat, l]) => `hsl(${h} ${sat}% ${l}%)`);
// نفس اللون أفتح (لوسط التدرج) - the same color lighter (the gradient's inner stop)
export const lighter = (c: string) => c.replace(/hsl\((\d+) (\d+)% (\d+)%\)/, (_, h, sat, l) => `hsl(${h} ${Math.min(70, Number(sat) + 8)}% ${Math.min(72, Number(l) + 14)}%)`);
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const hash = (s: string) => Array.from(s).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
export function areaColors(slices: AreaSlice[]): Map<string, string> {
  const used: number[] = [];
  const out = new Map<string, string>();
  let prev: number | null = null;
  const firstHue = { v: null as number | null };
  slices.forEach((s, n) => {
    if (s.key === SMALL_AREAS) {
      out.set(s.key, "hsl(220 9% 46%)"); // رمادي لـ "مناطق صغيرة" بس - gray for "small areas" only
      return;
    }
    // اللون المفضل للمنطقة (ثابت لنفس الاسم)، ولو قريب من اللي جنبه أو مستخدم: اللي بعده
    // The area's preferred color (stable per name); if close to its neighbour or already used: the next one
    const start = hash(s.key) % PALETTE.length;
    let pick = start;
    for (let k = 0; k < PALETTE.length; k++) {
      const i = (start + k) % PALETTE.length;
      const h = HUES[i];
      const nearPrev = prev !== null && hueGap(h, prev) < 34;
      const nearFirst = n === slices.length - 1 && firstHue.v !== null && hueGap(h, firstHue.v) < 34;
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

// ===== الهندسة بالبكسل: الدونت في نص مساحته، والكلام اللي برّه في عمودين (يمين وشمال) - geometry in px =====
// الدونت ثابت (مش بيلف لو customers.wheel.spin = false): الكلام اللي برّه بيتحط في عمودين على جنب الحلقة، مترص من فوق لتحت
// من غير ما حد يركب على حد، وكل واحد بخط بلون شريحته من طرفها (نقطة) لحد الكلام. كده الكلام بياخد العرض الفاضي والحلقة بتكبر
// The donut stands still (unless customers.wheel.spin): outside labels sit in two columns beside the ring, stacked top to
// bottom without overlap, each with a leader in its slice color from the slice edge (a dot) to the label. Labels use the
// free width, so the ring can grow
const OUT_PX = [13, 16]; // مقاس الكلام اللي برّه على الشاشة (بكسل) - the outside label size on screen (px)
const RI_SHARE = 118 / 232; // نص قطر الفتحة ÷ نص قطر الحلقة - inner ÷ outer radius
const pt = (cx: number, cy: number, rad: number, deg: number) => [cx + rad * Math.sin((deg * Math.PI) / 180), cy - rad * Math.cos((deg * Math.PI) / 180)];
function arc(cx: number, cy: number, r: number, ri: number, a0: number, a1: number): string {
  // شريحة واحدة بس = دايرة كاملة (نصين) - a single slice = a full ring (two halves)
  if (a1 - a0 >= 359.99) return `${arc(cx, cy, r, ri, 0, 180)} ${arc(cx, cy, r, ri, 180, 360)}`;
  const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = pt(cx, cy, r, a0);
  const [x1, y1] = pt(cx, cy, r, a1);
  const [x2, y2] = pt(cx, cy, ri, a1);
  const [x3, y3] = pt(cx, cy, ri, a0);
  return `M${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${ri} ${ri} 0 ${large} 0 ${x3} ${y3} Z`;
}
const labelText = (s: AreaSlice) => `${s.label}${s.areas ? ` (${s.areas})` : ""}`;
const textW = (text: string, px: number) => text.length * px * 0.56;

// الكلام جوه الشريحة لو قدّه (أكبر خط يدخل، والكلام مش بيلف): مستطيل الاسم + العدد جوه القطاع
// The label inside the slice when it fits (the biggest type that does; the label doesn't turn): the name + count box inside the wedge
function insideFont(s: AreaSlice, span: number, r: number, ri: number): number | null {
  const rm = (r + ri) / 2;
  const chord = span >= 180 ? 2 * rm : 2 * rm * Math.sin(((span / 2) * Math.PI) / 180);
  for (const px of [26, 22, 19, 16.5, 14.5].map((x) => (x * r) / 232)) {
    const w = textW(labelText(s), px);
    const h = px * 2.2;
    // العرض جوه وتر الشريحة، والارتفاع جوه تخن الحلقة (بالاتجاهين عشان الشرايح اللي على الجنب) - width within the chord, height within the ring
    if (Math.max(w, h) * 0.92 <= Math.min(chord, r - ri) || (w <= chord * 0.9 && h <= (r - ri) * 0.9 && span >= 40)) return px;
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

  const areaW = area.w;
  const areaH = area.h;
  const geom = useMemo(() => {
    const w = areaW;
    const h = areaH;
    const cx = w / 2;
    const cy = h / 2;
    let at = 0;
    const base = slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const item = { s, a0: at, a1: at + span, mid: at + span / 2, span };
      at += span;
      return item;
    });
    // الحلقة: أكبر حاجة تسيب جنبها مكان لأعرض كلام برّه في عموده - the ring: the biggest that leaves room for the widest outside label
    const build = (r: number, small: boolean) => {
      const ri = r * RI_SHARE;
      const g = base.map((x) => ({ ...x, fs: insideFont(x.s, x.span, r, ri) }));
      const outer = g
        .filter((x) => x.fs === null)
        .map((x) => {
          const px = small ? OUT_PX[0] : x.span >= 14 ? OUT_PX[1] : x.span >= 6 ? 14.5 : OUT_PX[0];
          const right = Math.sin((x.mid * Math.PI) / 180) >= 0;
          const [ax, ay] = pt(cx, cy, r + 16, x.mid);
          return { key: x.s.key, mid: x.mid, px, right, w: textW(`${labelText(x.s)} · ${x.s.count}`, px), h: px * 1.5, ax, ay };
        });
      return { r, ri, g, outer };
    };
    const fitR = (small: boolean) => {
      // تقريب: نص الارتفاع، ومش أوسع من العرض ناقص أعرض كلام في كل جنب - estimate: half the height, within the width minus the widest label each side
      let r = Math.max(40, h / 2 - 8);
      for (let k = 0; k < 4; k++) {
        const b = build(r, small);
        const widest = (side: boolean) => Math.max(0, ...b.outer.filter((o) => o.right === side).map((o) => o.w));
        const lim = Math.min(h / 2 - 8, cx - 34 - Math.max(widest(true), widest(false)));
        r = Math.max(40, Math.min(r, lim));
      }
      return build(r, small);
    };
    let b = fitR(false);
    // كتير على العمود؟ الخط 13 للكل - too many for a column? 13 px for all
    const colH = (side: boolean) => b.outer.filter((o) => o.right === side).reduce((t, o) => t + o.h, 0);
    if (Math.max(colH(true), colH(false)) > h - 8) b = fitR(true);
    const yRight = stack(b.outer.filter((o) => o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), 4, h - 4);
    const yLeft = stack(b.outer.filter((o) => !o.right).map((o) => ({ key: o.key, y: o.ay, h: o.h })), 4, h - 4);
    const labels = new Map(
      b.outer.map((o) => {
        const y = (o.right ? yRight : yLeft).get(o.key) ?? o.ay;
        // عمود الكلام بعد الحلقة بشوية - the label column a little past the ring
        const x = o.right ? cx + b.r + 30 : cx - b.r - 30;
        return [o.key, { ...o, x, y }];
      })
    );
    return { ...b, cx, cy, labels };
  }, [slices, total, areaW, areaH]);
  const activeKey = hover?.key ?? touched;
  const shown = activeKey ? slices.find((s) => s.key === activeKey) : undefined;
  const select = (key: string, pointerType: string) => {
    if (pointerType === "touch" && touched !== key) {
      setTouched(key);
      return;
    }
    onPick(key);
  };
  const textStyle = { paintOrder: "stroke" as const };
  const spin = W.spin === true;
  // محتوى النص (مصمم على 240×240) بيكبر ويصغر مع الفتحة - the center content (designed at 240×240) scales with the hole
  const centerScale = (geom.ri * 2 * 0.8) / 240;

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
        <div className="relative shrink-0" style={{ width: area.w, height: area.h }} onPointerLeave={() => setHover(null)}>
          <svg
            viewBox={`0 0 ${Math.max(1, area.w)} ${Math.max(1, area.h)}`}
            className={`w-full h-full overflow-visible ${spin ? "areas-wheel" : ""} ${spin && (hover || touched) ? "areas-wheel-paused" : ""}`}
            style={{ ["--wheel-spin" as string]: `${W.spinSeconds}s` }}
            role="img"
            aria-label="عجلة مناطق الخط"
          >
            {/* تدرج دايري هادي لكل لون (أفتح جوه الحلقة) - a soft radial gradient per color (lighter toward the hole) */}
            <defs>
              {slices.map((s, i) => (
                <radialGradient key={s.key} id={`aw-g${i}`} cx={geom.cx} cy={geom.cy} r={geom.r} gradientUnits="userSpaceOnUse">
                  <stop offset={RI_SHARE} stopColor={lighter(colors.get(s.key) ?? "")} />
                  <stop offset={1} stopColor={colors.get(s.key)} />
                </radialGradient>
              ))}
            </defs>
            <g className={spin ? "wheel-spin" : ""} style={spin ? { transformOrigin: `${geom.cx}px ${geom.cy}px` } : undefined}>
              {geom.g.map(({ s, a0, a1 }, i) => (
                <path
                  key={s.key}
                  d={arc(geom.cx, geom.cy, geom.r, geom.ri, a0, a1)}
                  fill={`url(#aw-g${i})`}
                  fillOpacity={activeKey === s.key ? 1 : activeKey ? 0.45 : 0.95}
                  stroke={activeKey === s.key ? "#FFFFFF" : "#0B0F1A"}
                  strokeWidth={activeKey === s.key ? 3 : geom.g.length > 1 ? 2 : 0}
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
              {/* الكلام جوه الشريحة لو قدّه - the label inside the slice when it fits */}
              {geom.g.map(({ s, mid, fs }) => {
                if (fs === null) return null;
                const [x, y] = pt(geom.cx, geom.cy, (geom.r + geom.ri) / 2, mid);
                const dim = activeKey && activeKey !== s.key ? 0.4 : 1;
                return (
                  <g key={`t-${s.key}`} transform={`translate(${x} ${y})`} className="pointer-events-none" opacity={dim}>
                    <g className={spin ? "wheel-counter" : ""}>
                      <text textAnchor="middle" y={-fs * 0.15} fontSize={fs} fontWeight={800} fill="#FFFFFF" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={fs * 0.2}>
                        {labelText(s)}
                      </text>
                      <text textAnchor="middle" y={fs * 0.95} fontSize={fs} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={textStyle} stroke="#0B0F1A" strokeWidth={fs * 0.2}>
                        {formatNumber(s.count)}
                      </text>
                    </g>
                  </g>
                );
              })}
            </g>
            {/* الكلام برّه: عمودين على جنب الحلقة، كل واحد بخط بلون شريحته من طرفها (نقطة) - outside labels: two columns, leaders in the slice color */}
            {!spin &&
              geom.g.map(({ s, mid }) => {
                const l = geom.labels.get(s.key);
                if (!l) return null;
                const col = colors.get(s.key) ?? "#9CA3AF";
                const dim = activeKey && activeKey !== s.key ? 0.35 : 1;
                const [sx, sy] = pt(geom.cx, geom.cy, geom.r + 2, mid);
                const [ex, ey] = pt(geom.cx, geom.cy, geom.r + 14, mid);
                const lx = l.right ? l.x - 6 : l.x + 6;
                return (
                  <g key={`o-${s.key}`} className="cursor-pointer" opacity={dim} onClick={() => onPick(s.key)} onPointerEnter={() => setHover({ key: s.key, x: -1, y: -1 })} onPointerLeave={() => setHover(null)}>
                    <path d={`M${sx} ${sy} L${ex} ${ey} L${lx} ${l.y}`} fill="none" stroke={col} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
                    {/* النقطة على طرف الشريحة - the dot on the slice edge */}
                    <circle cx={sx} cy={sy} r={3.6} fill={col} stroke="#0B0F1A" strokeWidth={1.2} />
                    <text
                      x={l.x}
                      y={l.y + l.px * 0.36}
                      textAnchor={l.right ? "start" : "end"}
                      direction="ltr"
                      fontSize={l.px}
                      fontWeight={800}
                      fill="#F3F4F6"
                      fontFamily="Cairo, sans-serif"
                      style={textStyle}
                      stroke="#0B0F1A"
                      strokeWidth={l.px * 0.18}
                    >
                      {l.right ? (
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
          {/* النص: لافتة الخط والمندوب والإجمالي - the center: route sign, rep and total */}
          <div className="absolute pointer-events-none flex items-center justify-center" style={{ left: geom.cx - 120, top: geom.cy - 120, width: 240, height: 240 }}>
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
        {/* مفتاح الألوان (سطر واحد بيتزحلق): نفس ألوان العجلة والقايمة - the color legend (one scrolling line): the same colors */}
        <div ref={legendRef} className="mt-2 w-full overflow-x-auto flex flex-nowrap gap-x-3 px-2 pb-1 [&>*]:shrink-0" style={{ justifyContent: "safe center" }}>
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
