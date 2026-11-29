"use client";

// عجلة المناطق الجديدة: شريحتين (محافظة في النص، منطقة في برّه) - بدون "مناطق صغيرة"
// The new areas wheel: two rings (governorate inner, area outer) - no "small areas" bucket
// كل محافظة ليها لون أساسي، ومناطقها بتستخدم درجات من نفس اللون - each governorate has a base hue, its areas use shades of it
// SVG only, CSS transforms for hover, ResizeObserver for sizing - smooth on TV PC

import { ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber } from "@/lib/format";
import { isGovernorate } from "@/lib/customer-insights";
import { normalizeArabic } from "@/lib/arabic";
import type { CustomerRow } from "@/lib/customer-types";
import { Money, N } from "./common";

// ===== بايتة الألوان للمحافظات - governorate color palette =====
// كل محافظة ليها hue أساسي، ومناطقها بتستخدم درجات أفتح/أغمق من نفس الـ hue
// Each governorate has a base hue; its areas use lighter/darker shades of the same hue
const GOV_PALETTE: Record<string, { h: number; s: number; l: number }> = {
  "القاهرة": { h: 210, s: 70, l: 55 }, // أزرق - blue
  "الجيزة": { h: 270, s: 60, l: 60 }, // بنفسجي - purple
  "القليوبية": { h: 160, s: 65, l: 50 }, // أخضر مائي - teal
  "الشرقية": { h: 30, s: 75, l: 55 }, // برتقالي - orange
  "الإسكندرية": { h: 200, s: 60, l: 60 }, // سماوي - sky
  "المنوفية": { h: 140, s: 55, l: 55 }, // أخضر - green
  "الغربية": { h: 350, s: 65, l: 60 }, // وردي - pink
  "الدقهلية": { h: 45, s: 70, l: 55 }, // ذهبي - gold
  "البحيرة": { h: 190, s: 50, l: 55 }, // أزرق فاتح - light blue
  "كفر الشيخ": { h: 80, s: 60, l: 50 }, // زيتوني - olive
  "دمياط": { h: 25, s: 65, l: 58 }, // برتقالي محمر - burnt orange
  "بورسعيد": { h: 175, s: 55, l: 55 }, // فيروزي - turquoise
  "الإسماعيلية": { h: 300, s: 50, l: 60 }, // بنفسجي فاتح - light purple
  "السويس": { h: 15, s: 70, l: 55 }, // أحمر برتقالي - red-orange
  "الفيوم": { h: 50, s: 65, l: 55 }, // أصفر - yellow
  "بني سويف": { h: 320, s: 55, l: 60 }, // ماجنتا - magenta
  "المنيا": { h: 60, s: 60, l: 55 }, // أصفر مخضر - yellow-green
  "أسيوط": { h: 230, s: 55, l: 60 }, // نيلي - indigo
  "سوهاج": { h: 280, s: 55, l: 60 }, // بنفسجي غامق - dark purple
  "قنا": { h: 180, s: 60, l: 55 }, // أخضر مزرق - cyan
  "الأقصر": { h: 10, s: 65, l: 55 }, // أحمر - red
  "أسوان": { h: 130, s: 60, l: 55 }, // أخضر فاتح - light green
  "مطروح": { h: 55, s: 70, l: 55 }, // برتقالي فاتح - light orange
};

const DEFAULT_GOV = { h: 220, s: 40, l: 55 }; // افتراضي - default

// تحويل HSV إلى hex - HSV to hex
function hsvToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  return `#${Math.round((r + m) * 255).toString(16).padStart(2, "0")}${Math.round((g + m) * 255).toString(16).padStart(2, "0")}${Math.round((b + m) * 255).toString(16).padStart(2, "0")}`;
}

// تحديد المحافظة للعميل - determine the governorate for a customer
function governorateOf(r: CustomerRow): string {
  // أولاً: state في العنوان (محافظة ERPNext) - first: state in address (ERPNext governorate)
  if (r.addr?.state && isGovernorate(r.addr.state)) {
    return normalizeArabic(r.addr.state);
  }
  // ثانياً: المنطقة نفسها لو هي محافظة - second: the area itself if it's a governorate
  if (r.area && isGovernorate(r.area)) {
    return normalizeArabic(r.area);
  }
  // ثالثاً: ابحث عن المحافظة في اسم المنطقة - third: search for governorate in area name
  const areaNorm = normalizeArabic(r.area ?? "");
  for (const gov of dashboardConfig.customers.governorates) {
    const govNorm = normalizeArabic(gov);
    if (areaNorm.includes(govNorm)) {
      return govNorm;
    }
  }
  return "غير محدد"; // unknown
}

// ===== البيانات - data structure =====
export type GovSlice = {
  key: string;
  label: string;
  count: number;
  areas: AreaSlice[];
};

export type AreaSlice = {
  key: string;
  label: string;
  count: number;
  active: number;
  notActive: number;
  stopped: number;
  packets: number;
  debt: number;
  gov: string;
};

// تجميع العملاء حسب المحافظة ثم المنطقة - group customers by governorate then area
export function groupByGov(rows: CustomerRow[]): GovSlice[] {
  const govMap = new Map<string, Map<string, AreaSlice>>();
  
  for (const r of rows) {
    const gov = governorateOf(r);
    const areaKey = r.areaKey || "بدون منطقة";
    const areaLabel = r.area || "بدون منطقة";
    
    if (!govMap.has(gov)) {
      govMap.set(gov, new Map());
    }
    const areaMap = govMap.get(gov)!;
    
    if (!areaMap.has(areaKey)) {
      areaMap.set(areaKey, {
        key: areaKey,
        label: areaLabel,
        count: 0,
        active: 0,
        notActive: 0,
        stopped: 0,
        packets: 0,
        debt: 0,
        gov,
      });
    }
    
    const area = areaMap.get(areaKey)!;
    area.count += 1;
    if (r.activity === "active") area.active += 1;
    else if (r.activity === "notActive") area.notActive += 1;
    else area.stopped += 1;
    area.packets += r.month.packets;
    area.debt += r.debt;
  }
  
  // تحويل إلى GovSlice[] - convert to GovSlice[]
  const result: GovSlice[] = [];
  for (const [govKey, areaMap] of Array.from(govMap.entries())) {
    const areas = Array.from(areaMap.values()).sort((a, b) => b.count - a.count);
    const govCount = areas.reduce((sum, a) => sum + a.count, 0);
    
    // إيجاد اسم المحافظة الأصلي - find original governorate name
    const govName = dashboardConfig.customers.governorates.find(g => normalizeArabic(g) === govKey) || govKey;
    
    result.push({
      key: govKey,
      label: govName,
      count: govCount,
      areas,
    });
  }
  
  return result.sort((a, b) => b.count - a.count);
}

// ===== الألوان - colors =====
// لون المحافظة الأساسي - governorate base color
function govColor(gov: string): string {
  const palette = GOV_PALETTE[gov] || DEFAULT_GOV;
  return hsvToHex(palette.h, palette.s, palette.l);
}

// لون المنطقة داخل المحافظة (درجات أفتح/أغمق حسب الحجم) - area color within governorate (lighter/darker by size)
function areaColor(gov: string, area: AreaSlice, allAreas: AreaSlice[]): string {
  const palette = GOV_PALETTE[gov] || DEFAULT_GOV;
  const index = allAreas.indexOf(area);
  const total = allAreas.length;
  
  // الأضخم = أغمق، الأصغر = أفتح - biggest = darker, smallest = lighter
  const lightness = palette.l + (index / Math.max(1, total - 1)) * 20 - 10;
  const saturation = palette.s - (index / Math.max(1, total - 1)) * 15;
  
  return hsvToHex(palette.h, Math.max(30, saturation), Math.max(30, Math.min(80, lightness)));
}

// ===== الهندسة - geometry =====
const SIZE = 640;
const C = SIZE / 2;
const R_OUTER = 280; // نصف القطر الخارجي للحلقة الخارجية - outer ring outer radius
const R_INNER_OUTER = 180; // نصف القطر الخارجي للحلقة الداخلية - inner ring outer radius
const R_INNER_INNER = 100; // نصف القطر الداخلي للحلقة الداخلية - inner ring inner radius
const LABEL_MARGIN = 90; // هامش للتسميات الخارجية - margin for outside labels

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, rOuter: number, rInner: number, startAngle: number, endAngle: number) {
  const startOuter = polarToCartesian(cx, cy, rOuter, endAngle);
  const endOuter = polarToCartesian(cx, cy, rOuter, startAngle);
  const startInner = polarToCartesian(cx, cy, rInner, endAngle);
  const endInner = polarToCartesian(cx, cy, rInner, startAngle);
  
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  
  return [
    "M", startOuter.x, startOuter.y,
    "A", rOuter, rOuter, 0, largeArcFlag, 0, endOuter.x, endOuter.y,
    "L", endInner.x, endInner.y,
    "A", rInner, rInner, 0, largeArcFlag, 1, startInner.x, startInner.y,
    "Z"
  ].join(" ");
}

// ===== المكون الرئيسي - main component =====
export default function AreasSunburst({ rows, center, onPick }: { rows: CustomerRow[]; center: ReactNode; onPick: (key: string) => void }) {
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [touched, setTouched] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  // ResizeObserver للحجم - ResizeObserver for size
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize({ w: width, h: height });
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

  // تجميع البيانات - group data
  const govSlices = useMemo(() => groupByGov(rows), [rows]);
  const total = govSlices.reduce((sum, g) => sum + g.count, 0);

  // حساب الزوايا - calculate angles
  const geometry = useMemo(() => {
    let currentAngle = -90; // ابدأ من الأعلى - start from top
    const govArcs: { gov: GovSlice; start: number; end: number; areas: { area: AreaSlice; start: number; end: number }[] }[] = [];
    
    for (const gov of govSlices) {
      const govSpan = (gov.count / total) * 360;
      const govEnd = currentAngle + govSpan;
      
      // حساب زوايا المناطق داخل المحافظة - calculate area angles within governorate
      const areaArcs: { area: AreaSlice; start: number; end: number }[] = [];
      let areaAngle = currentAngle;
      
      for (const area of gov.areas) {
        const areaSpan = (area.count / gov.count) * govSpan;
        const areaEnd = areaAngle + areaSpan;
        areaArcs.push({ area, start: areaAngle, end: areaEnd });
        areaAngle = areaEnd;
      }
      
      govArcs.push({ gov, start: currentAngle, end: govEnd, areas: areaArcs });
      currentAngle = govEnd;
    }
    
    return govArcs;
  }, [govSlices, total]);

  const activeKey = hover?.key ?? touched;

  const select = (key: string, pointerType: string) => {
    if (pointerType === "touch" && touched !== key) {
      setTouched(key);
      return;
    }
    onPick(key);
  };

  // حساب حجم الرسم - calculate drawing size
  const scale = Math.min(size.w, size.h) / (SIZE + LABEL_MARGIN * 2);
  const offsetX = (size.w - SIZE * scale) / 2;
  const offsetY = (size.h - SIZE * scale) / 2;

  return (
    <div ref={containerRef} className="flex-1 min-h-0 flex items-center justify-center relative">
      <svg
        viewBox={`0 0 ${SIZE + LABEL_MARGIN * 2} ${SIZE + LABEL_MARGIN * 2}`}
        className="w-full h-full overflow-visible"
        style={{ transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})` }}
      >
        <g transform={`translate(${LABEL_MARGIN}, ${LABEL_MARGIN})`}>
          {/* الحلقة الداخلية (المحافظات) - inner ring (governorates) */}
          {geometry.map(({ gov, start, end }) => (
            <path
              key={`gov-${gov.key}`}
              d={describeArc(C, C, R_INNER_OUTER, R_INNER_INNER, start, end)}
              fill={govColor(gov.label)}
              fillOpacity={activeKey === `gov-${gov.key}` ? 1 : activeKey ? 0.4 : 0.85}
              stroke="#0B1220"
              strokeWidth={2}
              className="cursor-pointer transition-all duration-200 hover:scale-105"
              style={{ transformOrigin: `${C}px ${C}px` }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                if (rect) {
                  setHover({ key: `gov-${gov.key}`, x: e.clientX - rect.left, y: e.clientY - rect.top });
                }
              }}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => select(`gov-${gov.key}`, (e.nativeEvent as PointerEvent).pointerType ?? "mouse")}
            >
              <title>{`${gov.label}: ${gov.count} عميل`}</title>
            </path>
          ))}

          {/* الحلقة الخارجية (المناطق) - outer ring (areas) */}
          {geometry.map(({ gov, areas }) =>
            areas.map(({ area, start, end }) => {
              const color = areaColor(gov.label, area, gov.areas);
              return (
                <path
                  key={`area-${area.key}`}
                  d={describeArc(C, C, R_OUTER, R_INNER_OUTER, start, end)}
                  fill={color}
                  fillOpacity={activeKey === `area-${area.key}` ? 1 : activeKey ? 0.4 : 0.9}
                  stroke="#0B1220"
                  strokeWidth={2}
                  className="cursor-pointer transition-all duration-200 hover:scale-105"
                  style={{ transformOrigin: `${C}px ${C}px` }}
                  onPointerMove={(e) => {
                    const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                    if (rect) {
                      setHover({ key: `area-${area.key}`, x: e.clientX - rect.left, y: e.clientY - rect.top });
                    }
                  }}
                  onPointerLeave={() => setHover(null)}
                  onClick={(e) => select(`area-${area.key}`, (e.nativeEvent as PointerEvent).pointerType ?? "mouse")}
                >
                  <title>{`${area.label}: ${area.count} عميل`}</title>
                </path>
              );
            })
          )}

          {/* التسميات - labels */}
          {geometry.map(({ gov, start, end }) => {
            // تسمية المحافظة في المنتصف - governorate label in center
            const midAngle = (start + end) / 2;
            const labelRadius = (R_INNER_INNER + R_INNER_OUTER) / 2;
            const labelPos = polarToCartesian(C, C, labelRadius, midAngle);
            const labelAngle = midAngle + 90;
            
            return (
              <g key={`label-gov-${gov.key}`} transform={`translate(${labelPos.x}, ${labelPos.y}) rotate(${labelAngle})`}>
                <text
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#FFFFFF"
                  fontSize="14"
                  fontWeight="bold"
                  fontFamily="Cairo, sans-serif"
                  style={{ paintOrder: "stroke", stroke: "#0B1220", strokeWidth: 3 }}
                >
                  {gov.label}
                </text>
              </g>
            );
          })}

          {geometry.map(({ areas }) =>
            areas.map(({ area, start, end }) => {
              // تسمية المنطقة برّه - area label outside
              const midAngle = (start + end) / 2;
              const labelRadius = R_OUTER + 25;
              const labelPos = polarToCartesian(C, C, labelRadius, midAngle);
              const labelAngle = midAngle + 90;
              
              // حساب حجم الخط حسب حجم الشريحة - calculate font size by slice size
              const span = end - start;
              const fontSize = span > 30 ? 14 : span > 15 ? 12 : 10;
              
              return (
                <g key={`label-area-${area.key}`} transform={`translate(${labelPos.x}, ${labelPos.y}) rotate(${labelAngle})`}>
                  <text
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#F3F4F6"
                    fontSize={fontSize}
                    fontWeight="bold"
                    fontFamily="Cairo, sans-serif"
                    style={{ paintOrder: "stroke", stroke: "#0B1220", strokeWidth: 2 }}
                  >
                    {area.label} ({formatNumber(area.count)})
                  </text>
                </g>
              );
            })
          )}
        </g>
      </svg>

      {/* النص في المنتصف - center text */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="flex flex-col items-center justify-center text-center" style={{ width: 160, height: 160 }}>
          {center}
          <p className="leading-[1.1] mt-2">
            <N value={total} className="text-[28px] font-extrabold text-white" />
          </p>
          <p className="text-[12px] text-gray-400 font-bold">
            عميل · {formatNumber(govSlices.length)} محافظة · {formatNumber(govSlices.reduce((sum, g) => sum + g.areas.length, 0))} منطقة
          </p>
        </div>
      </div>

      {/* Tooltip - tooltip */}
      {hover && (
        <div className="absolute z-10 pointer-events-none" style={{ left: hover.x + 15, top: hover.y + 15 }}>
          <AreaTooltip govSlices={govSlices} activeKey={hover.key} />
        </div>
      )}
    </div>
  );
}

// ===== Tooltip component =====
function AreaTooltip({ govSlices, activeKey }: { govSlices: GovSlice[]; activeKey: string }) {
  const [type] = activeKey.split("-");
  
  if (type === "gov") {
    const gov = govSlices.find(g => `gov-${g.key}` === activeKey);
    if (!gov) return null;
    
    return (
      <div className="min-w-[180px] rounded-xl border border-cardBorder bg-card/95 backdrop-blur px-3 py-2 text-[13px] shadow-2xl">
        <p className="text-[15px] font-extrabold text-white mb-1">🗺️ {gov.label}</p>
        <div className="space-y-1">
          <div className="flex justify-between gap-4">
            <span className="text-gray-400">العملاء</span>
            <span className="font-bold text-white"><N value={gov.count} /></span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-gray-400">المناطق</span>
            <span className="font-bold text-white">{formatNumber(gov.areas.length)}</span>
          </div>
        </div>
      </div>
    );
  }
  
  // منطقة - area
  for (const gov of govSlices) {
    const area = gov.areas.find(a => `area-${a.key}` === activeKey);
    if (area) {
      return (
        <div className="min-w-[200px] rounded-xl border border-cardBorder bg-card/95 backdrop-blur px-3 py-2 text-[13px] shadow-2xl">
          <p className="text-[15px] font-extrabold text-white mb-1">📍 {area.label}</p>
          <p className="text-[12px] text-gray-400 mb-2">{gov.label}</p>
          <div className="space-y-1">
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">العملاء</span>
              <span className="font-bold text-white"><N value={area.count} /></span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">🟢 نشط</span>
              <span className="font-bold text-statusGreen"><N value={area.active} /></span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">🟡 مش نشط</span>
              <span className="font-bold text-statusAmber"><N value={area.notActive} /></span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">🔴 متوقف</span>
              <span className="font-bold text-statusRed"><N value={area.stopped} /></span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">📦 باكت الشهر</span>
              <span className="font-bold text-brandYellow"><N value={area.packets} /></span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-400">💰 المديونية</span>
              <span className="font-bold text-brandOrange"><Money value={area.debt} /></span>
            </div>
          </div>
        </div>
      );
    }
  }
  
  return null;
}
