"use client";

import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DATE_LOCALE, formatNumber } from "@/lib/format";
import { ProductPackets } from "@/lib/types";
import { useViewportFit } from "@/lib/useViewportFit";

// رقم بأرقام إنجليزي وخط الأرقام - a number in Latin digits with the numbers font
export function Num({ value, className = "", style }: { value: number; className?: string; style?: React.CSSProperties }) {
  return (
    <span dir="ltr" className={`font-numbers tabular-nums whitespace-nowrap ${className}`} style={style}>
      {formatNumber(value)}
    </span>
  );
}

// نسبة "92%" (الرقم والعلامة مع بعض شمال لليمين) - a percentage, number and sign kept together
export function Percent({ value, className = "", style }: { value: number; className?: string; style?: React.CSSProperties }) {
  return (
    <span dir="ltr" className={`font-numbers tabular-nums whitespace-nowrap ${className}`} style={style}>
      {formatNumber(value)}%
    </span>
  );
}

// "2026-11" -> "نوفمبر" - month name
export function monthName(month: string): string {
  const [year, m] = month.split("-").map(Number);
  if (!year || !m) return "";
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString(DATE_LOCALE, { month: "long", timeZone: "UTC" });
}

// "من 3 أيام" - how long ago, in days
export function daysAgoText(days: number): string {
  if (days <= 0) return "النهارده";
  if (days === 1) return "امبارح";
  if (days === 2) return "من يومين";
  if (days <= 10) return `من ${days} أيام`;
  return `من ${days} يوم`;
}

// كبسولات المنتجات (ربع / نص / كيلو / 2 كيلو / 3 كيلو)، في سطر واحد - product chips, one line
export function ProductChips({ products, fontSize, accent, center = false, wrap = false }: {
  products: ProductPackets[];
  fontSize: number;
  accent: string;
  center?: boolean;
  wrap?: boolean; // الصف بينزل سطر تاني بدل ما يوسّع العمود - a 2nd line instead of widening the column
}) {
  return (
    <div data-chips className={`flex gap-1.5 ${center ? "flex-wrap justify-center" : wrap ? "flex-wrap" : ""}`}>
      {products.map((p) => (
        <div
          key={p.label}
          className={`flex items-center justify-center gap-1.5 rounded-lg border border-cardBorder bg-background/70 px-2 leading-[1.75] whitespace-nowrap ${
            center ? "" : wrap ? "flex-auto" : "flex-1 min-w-0"
          }`}
          style={{ fontSize }}
        >
          <span className="text-gray-400 font-semibold">{p.label}</span>
          <Num value={p.packets} className={`font-bold ${p.packets > 0 ? accent : "text-gray-600"}`} />
        </div>
      ))}
    </div>
  );
}

// الشريط اللي فوق الصفحة - the strip at the top of a page
// wrap: آخر درجة ولسه مش واخد في سطر: بينزل سطر تاني بدل ما حاجة تتقص - wrap: the last step and still too wide: a 2nd line, nothing cut
export function SummaryStrip({ height, children, fitRef, gapClass = "gap-6", wrap: wrapProp = false, shortClass = "" }: { height: number; children: ReactNode; fitRef?: (el: HTMLElement | null) => void; gapClass?: string; wrap?: boolean; shortClass?: string }) {
  // 📱 على الموبايل / التابلت الشريط بيلف بدل ما يتقص - on mobile / tablet the strip wraps instead of clipping
  const mobile = useViewportFit().mobile;
  const wrap = wrapProp || mobile;
  return (
    <div
      ref={fitRef}
      className={`shrink-0 bg-card border border-cardBorder rounded-2xl px-5 flex items-center ${mobile ? "gap-x-4 gap-y-2 px-4 [&>.ms-auto]:ms-0 [&>.ms-auto]:flex-wrap [&_.whitespace-nowrap]:whitespace-normal" : gapClass} ${wrap ? "flex-wrap py-2" : `overflow-hidden ${shortClass}`}`}
      style={wrap ? { minHeight: height } : { height }}
    >
      {children}
    </div>
  );
}

// أكبر درجة مقاس بتكفي: بيبدأ من base وينزل درجة درجة لحد ما fits تقول تمام أو آخر درجة. بيتحسب من الأول لما المحتوى (sig) أو
// مقاس العنصر يتغير، وقبل ما الشاشة تترسم فمفيش رعشة. العنصر لازم مقاسه ميعتمدش على الدرجة (صف في grid مثلا)
// The biggest size step that fits: starts at base and steps down until fits() is happy or the last step. Worked out again
// when the content (sig) or the element's size changes, before paint, so nothing flickers. The element's own size must
// not depend on the step (e.g. a grid row)
export function useFitLevel(levels: number, sig: string, fits: (el: HTMLElement) => boolean, base = 0): { ref: (el: HTMLElement | null) => void; level: number } {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState("");
  const [found, setFound] = useState({ key: "", level: 0 });
  const check = useRef(fits);
  check.current = fits;
  useEffect(() => {
    if (!el) return;
    let fonts = 0;
    const measure = () => setBox(`${el.clientWidth}x${el.clientHeight}/${fonts}`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // الخط وصل بعد أول رسمة: الكلام عرضه اتغير - the web font arrived after the first paint: the text widths changed
    document.fonts?.ready.then(() => {
      fonts = 1;
      if (el.isConnected) measure();
    });
    return () => observer.disconnect();
  }, [el]);
  const key = `${sig}|${box}|${base}`;
  const level = found.key === key ? found.level : base;
  useLayoutEffect(() => {
    if (el && level < levels - 1 && !check.current(el)) setFound({ key, level: level + 1 });
  }, [el, key, level, levels]);
  return { ref, level };
}
export const noSideOverflow = (el: Element) => el.scrollWidth <= el.clientWidth + 1;

// المقاسات الصغيرة لو صف الكروت أقصر من threshold (clientHeight مش بيتأثر بالـ scale)
// Compact sizes when a card row is shorter than threshold (clientHeight ignores the scale() canvas)
export function useCompactRows<T extends object>(
  normal: T,
  compact: Partial<T>,
  threshold: number,
  rows = 2,
  gap = 16
): { ref: (el: HTMLDivElement | null) => void; sizes: T } {
  // callback ref عشان الشبكة ممكن تظهر بعد أول render (لما البيانات توصل) - the grid may mount after the first render
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [isCompact, setCompact] = useState(false);
  useEffect(() => {
    if (!el) return;
    const measure = () => setCompact((el.clientHeight - gap * (rows - 1)) / rows < threshold);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, threshold, rows, gap]);
  return { ref, sizes: isCompact ? { ...normal, ...compact } : normal };
}
