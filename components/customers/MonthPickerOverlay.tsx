"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import MonthPicker from "./MonthPicker";
import type { MonthPickerProps } from "./MonthPicker";

// مسافات الأمان: فراغ تحت العنصر المرجعي، وهوامش من حواف الهيدر، وبعد عن خط الحدود السفلي
// Safety gaps: space below the anchor, margins from the header edges, and clearance above the bottom border
const GAP = 3;
const EDGE = 6;
const BOTTOM_SAFE = 2;

interface MonthPickerOverlayProps extends Omit<MonthPickerProps, "className"> {
  // العنصر المرجعي الرأسي: الشريحة بتحته وبتتلصق بحدود الهيدر - the vertical anchor: the chip sits below it, clamped to the header
  anchorRef: RefObject<HTMLElement | null>;
  // محور التوسيط الأفقي (لو مختلف عن الرأسي — زي النص لوحده) - horizontal center source when it differs from the vertical anchor
  centerRef?: RefObject<HTMLElement | null>;
  // إزاحة أفقية إضافية بالبكسل (سالبة = شمال) - extra horizontal nudge in px (negative = left)
  nudgeX?: number;
}

// نفس MonthPicker بس absolute جوا الهيدر (position:relative) ومقاسًا بـ JS من العناصر المرجعية الحقيقية،
// فمفيش تخمين ثابت ومش بيأثر على الـ layout. القياس بإحداثيات الهيدر المحلية (unscaled) عشان scale()
// بتاع الكانفس مايكسرش المكان، وResizeObserver بيراقب تغيّر عرض النص/الأزرار - the same picker,
// absolutely positioned inside the (position:relative) header and measured in JS from the real anchors.
// Measurements use the header's local (unscaled) coordinates so the canvas scale() can't break the
// placement, and a ResizeObserver re-measures when the anchor's size changes (e.g. the clock text).
export default function MonthPickerOverlay({ anchorRef, centerRef, nudgeX = 0, ...picker }: MonthPickerOverlayProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [style, setStyle] = useState<React.CSSProperties>({ left: -9999, top: 0, visibility: "hidden" });

  useEffect(() => {
    const place = () => {
      const wrap = wrapRef.current;
      const anchor = anchorRef.current;
      if (!wrap || !anchor) return;
      const header = wrap.offsetParent as HTMLElement | null;
      if (!header || header.offsetWidth === 0) return;

      const hr = header.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      // لو في scale على أب (الكانفس المصغر) الـ rects بترجع بكسل الشاشة — نقسم على المعامل
      // If an ancestor scales the canvas, rects are in screen px — divide by the factor
      const s = hr.width / header.offsetWidth || 1;
      const chipW = wrap.offsetWidth;
      const chipH = wrap.offsetHeight;

      // كل المقاسات بإحداثيات الهيدر المحلية (مش الشاشة) - all measurements in header-local px
      const hw = header.offsetWidth;
      const hh = header.offsetHeight;
      const ab = (ar.bottom - hr.top) / s; // طرف العنصر المرجعي تحت - anchor's bottom edge

      // المساحة الفاضية بين تحت العنصر المرجعي وخط حدود الهيدر السفلي - free space below the anchor down to the header's bottom border
      const spaceBelow = hh - BOTTOM_SAFE - ab - GAP;
      // لو النسخة العادية مش بتدخل → استخدم الصغيرة - if the normal chip doesn't fit, use the compact one
      if (!compact && spaceBelow < chipH) {
        setCompact(true);
        return; // الـ effect هيعيد القياس بعد ما الـ compact يترندر - re-measure once compact renders
      }

      // أفقيًا: متوسطة تحت عنصر التوسيط (أو المرجعي) + إزاحة، ومحصورة جوه الهيدر
      // Horizontally: centered under the center anchor (or the anchor) + nudge, clamped inside the header
      const cEl = centerRef?.current ?? anchor;
      const cr = cEl.getBoundingClientRect();
      const cx = (cr.left - hr.left) / s + cr.width / (2 * s);
      const left = Math.max(EDGE, Math.min(cx - chipW / 2 + nudgeX, hw - chipW - EDGE));
      // رأسيًا: تحت العنصر المرجعي بهامش صغير، ولو مفيش مكان بتلتصق بفوق خط الحدود من جوه
      // Vertically: below the anchor, hugging the inside of the bottom border when there isn't room
      const top = Math.max(EDGE, Math.min(ab + GAP, hh - BOTTOM_SAFE - chipH));
      setStyle({ left, top, visibility: "visible" });
    };

    place();
    window.addEventListener("resize", place);
    // إعادة القياس لو حجم المرجع أو اللفافة اتغير (عرض النص بيتغير مع الوقت) - re-place when an anchor or the chip resizes
    const ro = new ResizeObserver(place);
    if (anchorRef.current) ro.observe(anchorRef.current);
    if (centerRef?.current) ro.observe(centerRef.current);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => {
      window.removeEventListener("resize", place);
      ro.disconnect();
    };
  }, [anchorRef, centerRef, nudgeX, compact, picker.value]);

  return (
    <div ref={wrapRef} className="absolute z-30" style={style}>
      <MonthPicker {...picker} compact={compact} />
    </div>
  );
}
