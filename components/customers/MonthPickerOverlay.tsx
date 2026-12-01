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
  // العنصر اللي الشريحة بتتوسط تحته (زرار التحديث / ستاك اللينكات) - the element the chip centers under
  anchorRef: RefObject<HTMLElement | null>;
}

// نفس MonthPicker بس absolute جوا الهيدر (position:relative) ومقاسًا بـ JS من العنصر المرجعي الحقيقي،
// فمفيش تخمين ثابت ومش بيأثر على الـ layout. القياس بيتعمل بإحداثيات الهيدر المحلية (unscaled)
// عشان scale() بتاع الكانفس مايكسرش المكان - the same picker, absolutely positioned inside the
// (position:relative) header and measured in JS from the real anchor. Measurements use the header's
// local (unscaled) coordinates so the canvas scale() can't break the placement.
export default function MonthPickerOverlay({ anchorRef, ...picker }: MonthPickerOverlayProps) {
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
      const ax = (ar.left - hr.left) / s; // طرف العنصر المرجعي الشمال من الشمال الهيدر - anchor's left edge
      const aw = ar.width / s;
      const ab = (ar.bottom - hr.top) / s; // طرف العنصر المرجعي تحت - anchor's bottom edge

      // المساحة الفاضية بين تحت العنصر المرجعي وخط حدود الهيدر السفلي - free space below the anchor down to the header's bottom border
      const spaceBelow = hh - BOTTOM_SAFE - ab - GAP;
      // لو النسخة العادية مش بتدخل → استخدم الصغيرة - if the normal chip doesn't fit, use the compact one
      if (!compact && spaceBelow < chipH) {
        setCompact(true);
        return; // الـ effect هيعيد القياس بعد ما الـ compact يترندر - re-measure once compact renders
      }

      // أفقيًا: متوسطة تحت العنصر المرجعي ومحصورة جوه الهيدر - horizontally centered under the anchor, clamped inside the header
      const left = Math.max(EDGE, Math.min(ax + aw / 2 - chipW / 2, hw - chipW - EDGE));
      // رأسيًا: تحت العنصر المرجعي بهامش صغير، ولو مفيش مكان بتلتصق بفوق خط الحدود من جوه - vertically below the anchor,
      // hugging the inside of the bottom border when there isn't room
      const top = Math.max(EDGE, Math.min(ab + GAP, hh - BOTTOM_SAFE - chipH));
      setStyle({ left, top, visibility: "visible" });
    };

    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef, compact, picker.value]);

  return (
    <div ref={wrapRef} className="absolute z-30" style={style}>
      <MonthPicker {...picker} compact={compact} />
    </div>
  );
}
