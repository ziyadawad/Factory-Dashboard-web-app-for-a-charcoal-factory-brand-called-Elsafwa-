"use client";

import { useEffect, useLayoutEffect, useState } from "react";

// لوحة ثابتة 1920×1080 للشاشات الصغيرة بالعرض بس - a fixed 1920x1080 canvas, for small landscape screens only
export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

// 📱 موبايل / تابلت = عرض أقل من 1024، أو واقف وعرضه أقل من 1100 (آيباد برو واقف): تصميم الموبايل (عمود واحد + شريط تحت).
// غير كده: شاشة قصيرة (أقل من 650) أو أضيق من 1100 بالعرض = اللوحة المتصغرة زي ما كانت. اللابتوب والتلفزيون مش بيتأثروا
// Phone / tablet = narrower than 1024, or portrait and narrower than 1100 (iPad Pro portrait): the mobile layout (one
// column + bottom bar). Otherwise a short (<650) or <1100-wide landscape screen = the scaled canvas as before. Laptops and
// TVs are never affected
export const MOBILE_MAX = 1023;
export const MOBILE_QUERY = "(max-width: 1023px), (max-width: 1099px) and (orientation: portrait)";
const SMALL_WIDTH = 1100;
const SMALL_HEIGHT = 650;

export type Fit = { scale: number | null; mobile: boolean; phone: boolean; portrait: boolean };

export function measureFit(): Fit {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const mobile = width <= MOBILE_MAX || (height > width && width < SMALL_WIDTH);
  if (mobile) return { scale: null, mobile: true, phone: width < 640, portrait: height > width };
  const small = width < SMALL_WIDTH || height < SMALL_HEIGHT;
  if (!small) return { scale: null, mobile: false, phone: false, portrait: false };
  return { scale: Math.min(width / CANVAS_WIDTH, height / CANVAS_HEIGHT), mobile: false, phone: false, portrait: false };
}

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

// scale = null يعني الصفحة زي ما هي - scale null = render the page as it is
export function useViewportFit(): Fit {
  const [fit, setFit] = useState<Fit>({ scale: null, mobile: false, phone: false, portrait: false });
  useIso(() => {
    const update = () =>
      setFit((old) => {
        const next = measureFit();
        return old.scale === next.scale && old.mobile === next.mobile && old.phone === next.phone && old.portrait === next.portrait ? old : next;
      });
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return fit;
}
