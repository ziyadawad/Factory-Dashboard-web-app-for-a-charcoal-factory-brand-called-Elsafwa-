"use client";

// عجلة مناطق الخط: دونت كبير (SVG) شريحة لكل منطقة بحجم عدد عملاؤها ولونها حسب نشاطها، بيلف ببطء (60 ثانية) ويقف لما
// تقف عليه، والكلام فاضل معدول. جنبها قايمة المناطق مترتبة. الضغط على شريحة أو سطر بيفتح صفحة المنطقة
// The route's areas wheel: a big SVG donut, a slice per area sized by its customers and colored by activity; it spins
// slowly (60 s a turn), pauses on hover / touch and keeps its labels upright. Beside it a ranked list of the areas.
// A slice or a list row opens that area's page

import { ReactNode, useMemo, useState } from "react";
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

const SIZE = 400;
const C = SIZE / 2;
const R = 190;
const RI = 108;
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

function SliceCard({ a }: { a: AreaSlice }) {
  const row = (label: string, value: ReactNode, cls = "text-white") => (
    <div className="flex items-center justify-between gap-4">
      <span className="text-gray-400">{label}</span>
      <span className={`font-bold ${cls}`}>{value}</span>
    </div>
  );
  return (
    <div className="min-w-[200px] rounded-xl border border-cardBorder bg-card/95 backdrop-blur px-3 py-2 text-[13px] shadow-2xl">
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

export default function AreasWheel({ slices, center, onPick }: { slices: AreaSlice[]; center: ReactNode; onPick: (key: string) => void }) {
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // أول لمسة بتعرض الكارت، التانية بتفتح - first tap shows, second opens
  const total = slices.reduce((t, s) => t + s.count, 0);
  const geom = useMemo(() => {
    let at = 0;
    return slices.map((s) => {
      const span = total > 0 ? (s.count / total) * 360 : 0;
      const g = { s, a0: at, a1: at + span, mid: at + span / 2, span };
      at += span;
      return g;
    });
  }, [slices, total]);
  const shown = hover ? slices.find((s) => s.key === hover.key) : touched ? slices.find((s) => s.key === touched) : undefined;
  const paused = !!hover || !!touched;
  const maxCount = Math.max(1, ...slices.map((s) => s.count));

  const select = (key: string, pointerType: string) => {
    if (pointerType === "touch" && touched !== key) {
      setTouched(key);
      return;
    }
    onPick(key);
  };

  return (
    <div className="flex-1 min-h-0 flex gap-4 items-stretch">
      {/* العجلة - the wheel */}
      <div className="relative shrink-0 h-full max-w-[62%] aspect-square" onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className={`w-full h-full areas-wheel ${paused ? "areas-wheel-paused" : ""}`}
          style={{ ["--wheel-spin" as string]: `${W.spinSeconds}s` }}
          role="img"
          aria-label="عجلة مناطق الخط"
        >
          <g className="wheel-spin">
            {geom.map(({ s, a0, a1 }) => (
              <path
                key={s.key}
                d={arc(a0, a1)}
                fill={sliceColor(s)}
                fillOpacity={hover?.key === s.key || touched === s.key ? 1 : 0.82}
                stroke="#0B0F1A"
                strokeWidth={geom.length > 1 ? 2.5 : 0}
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
            {/* الكلام (معدول دايما وهي بتلف) - the labels (kept upright while it spins) */}
            {geom
              .filter((g) => g.span >= W.labelMinDegrees)
              .map(({ s, mid }) => {
                const [x, y] = pt((R + RI) / 2, mid);
                const name = s.label.length > 11 ? `${s.label.slice(0, 10)}…` : s.label;
                return (
                  <g key={`t-${s.key}`} transform={`translate(${x} ${y})`} className="pointer-events-none">
                    <g className="wheel-counter">
                      <text textAnchor="middle" y={-3} fontSize={13} fontWeight={800} fill="#FFFFFF" fontFamily="Cairo, sans-serif" style={{ paintOrder: "stroke" }} stroke="#0B0F1A" strokeWidth={3}>
                        {name}
                      </text>
                      <text textAnchor="middle" y={14} fontSize={13} fontWeight={800} fill="#FDE68A" fontFamily="Cairo, sans-serif" style={{ paintOrder: "stroke" }} stroke="#0B0F1A" strokeWidth={3}>
                        {formatNumber(s.count)}
                      </text>
                    </g>
                  </g>
                );
              })}
          </g>
        </svg>
        {/* النص: لافتة الخط والمندوب والإجمالي (مش بيلف) - the center: route sign, rep and total (doesn't spin) */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-1 text-center" style={{ width: `${((RI * 2) / SIZE) * 82}%` }}>
            {center}
            <p className="leading-[1.1]">
              <N value={total} className="text-[34px] max-[1599px]:text-[24px] font-extrabold text-white" />
            </p>
            <p className="text-[13px] text-gray-400 font-bold">عميل · {formatNumber(slices.length)} شريحة</p>
          </div>
        </div>
        {/* كارت المنطقة جنب الماوس (أو فوق لو باللمس) - the area card by the pointer (or on top for touch) */}
        {shown && (
          <div
            className="absolute z-10 pointer-events-none"
            style={hover && hover.x >= 0 ? { left: hover.x + 14, top: hover.y + 14 } : { left: "50%", top: 8, transform: "translateX(-50%)" }}
          >
            <SliceCard a={shown} />
            {touched && !hover && <p className="mt-1 text-center text-[12px] text-gray-300">المس تاني عشان تفتح المنطقة</p>}
          </div>
        )}
      </div>

      {/* قايمة المناطق مترتبة (نفس الأرقام) - the areas ranked (same numbers) */}
      <div className="flex-1 min-w-0 min-h-0 overflow-y-auto rounded-2xl border border-cardBorder bg-card/90">
        <table className="w-full border-separate border-spacing-0 text-[14px] leading-[2]">
          <thead className="sticky top-0 z-[1] bg-card">
            <tr className="text-gray-400 text-[12px]">
              <th className="px-2 py-1.5 text-start font-semibold border-b border-cardBorder">المنطقة</th>
              <th className="px-2 py-1.5 font-semibold border-b border-cardBorder">العملاء</th>
              <th className="px-2 py-1.5 font-semibold border-b border-cardBorder min-w-[120px]">نشط · مش نشط · متوقف</th>
              <th className="px-2 py-1.5 font-semibold border-b border-cardBorder">باكت الشهر</th>
              <th className="px-2 py-1.5 font-semibold border-b border-cardBorder">المديونية</th>
            </tr>
          </thead>
          <tbody>
            {slices.map((s, i) => (
              <tr
                key={s.key}
                onClick={() => onPick(s.key)}
                onPointerEnter={() => setHover({ key: s.key, x: -9999, y: -9999 })}
                onPointerLeave={() => setHover(null)}
                className={`cursor-pointer ${hover?.key === s.key ? "bg-white/[0.07]" : "hover:bg-white/5"}`}
              >
                <td className="px-2 border-b border-cardBorder/60">
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 w-5 text-center text-[12px] text-gray-500 font-numbers">{s.key === SMALL_AREAS ? "…" : i + 1}</span>
                    <span className="shrink-0 w-3 h-3 rounded-sm" style={{ background: sliceColor(s) }} />
                    <span className="truncate font-bold text-white">
                      {s.label}
                      {s.areas ? <span className="text-gray-400 font-semibold text-[12px]"> ({formatNumber(s.areas)})</span> : null}
                    </span>
                  </span>
                </td>
                <td className="px-2 border-b border-cardBorder/60 text-center">
                  <span className="inline-flex items-center gap-1.5">
                    <N value={s.count} className="font-bold text-white" />
                    <span className="hidden min-[1600px]:inline-block h-1.5 rounded-full bg-gray-500/60" style={{ width: Math.max(4, (s.count / maxCount) * 48) }} />
                  </span>
                </td>
                <td className="px-2 border-b border-cardBorder/60">
                  {/* شريط النشاط: أخضر / كهرماني / أحمر - the activity bar: green / amber / red */}
                  <div className="flex h-2 rounded-full overflow-hidden bg-background gap-[1px]" title={`نشط ${s.active} · مش نشط ${s.notActive} · متوقف ${s.stopped}`}>
                    {s.active > 0 && <div className="bg-statusGreen" style={{ width: `${(s.active / s.count) * 100}%` }} />}
                    {s.notActive > 0 && <div className="bg-statusAmber" style={{ width: `${(s.notActive / s.count) * 100}%` }} />}
                    {s.stopped > 0 && <div className="bg-statusRed" style={{ width: `${(s.stopped / s.count) * 100}%` }} />}
                  </div>
                  <p className="text-[11px] text-gray-400 text-center leading-[1.6] font-numbers">
                    {s.active} · {s.notActive} · {s.stopped}
                  </p>
                </td>
                <td className="px-2 border-b border-cardBorder/60 text-center">
                  <N value={s.packets} className={s.packets ? "text-brandYellow font-bold" : "text-gray-600"} />
                </td>
                <td className="px-2 border-b border-cardBorder/60 text-center">
                  <N value={s.debt} className={s.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
