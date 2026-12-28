"use client";

import { useEffect, useLayoutEffect, useState, type CSSProperties } from "react";

// 💻 اللابتوب الصغير: اللوحة عرضها على الأقل 1366 وطولها على الأقل 700، ومالية الشاشة كلها (من غير فراغ على الأطراف)
// Small laptops: the canvas is at least 1366 wide and 700 tall, and always fills the whole window (no empty edges)
const CANVAS_WIDTH = 1366;
const CANVAS_HEIGHT = 700;

// 📱 موبايل / تابلت = عرض أقل من 1024، أو واقف وعرضه أقل من 1100 (آيباد برو واقف): تصميم الموبايل (عمود واحد + شريط تحت).
// غير كده: شاشة أضيق من 1366 أو أقصر من 650 (لابتوب 1366×768 بتكبير 125% = 1093×615) = تصميم الـ 1366 نفسه متصغّر سنّة
// لحد ما يكفي، بدل ما حاجة تتقص. الشاشات الأكبر مش بتتأثر
// Phone / tablet = narrower than 1024, or portrait and narrower than 1100 (iPad Pro portrait): the mobile layout (one
// column + bottom bar). Otherwise a window narrower than 1366 or shorter than 650 (a 1366×768 laptop at 125% = 1093×615)
// = the 1366 layout itself, scaled down just enough, so nothing is cut. Larger screens are never affected
export const MOBILE_MAX = 1023;
export const MOBILE_QUERY = "(max-width: 1023px), (max-width: 1099px) and (orientation: portrait)";
const PORTRAIT_WIDTH = 1100;
const SMALL_WIDTH = CANVAS_WIDTH;
const SMALL_HEIGHT = 650;

export type Fit = { scale: number | null; width: number; height: number; mobile: boolean; phone: boolean; portrait: boolean };

export function measureFit(): Fit {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const mobile = width <= MOBILE_MAX || (height > width && width < PORTRAIT_WIDTH);
  if (mobile) return { scale: null, width, height, mobile: true, phone: width < 640, portrait: height > width };
  const small = width < SMALL_WIDTH || height < SMALL_HEIGHT;
  if (!small) return { scale: null, width, height, mobile: false, phone: false, portrait: false };
  const scale = Math.min(1, width / CANVAS_WIDTH, height / CANVAS_HEIGHT);
  return { scale, width: width / scale, height: height / scale, mobile: false, phone: false, portrait: false };
}

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

// scale = null يعني الصفحة زي ما هي - scale null = render the page as it is
export function useViewportFit(): Fit {
  const [fit, setFit] = useState<Fit>({ scale: null, width: 0, height: 0, mobile: false, phone: false, portrait: false });
  useIso(() => {
    const update = () =>
      setFit((old) => {
        const next = measureFit();
        return old.scale === next.scale && (next.mobile || (old.width === next.width && old.height === next.height)) && old.mobile === next.mobile && old.phone === next.phone && old.portrait === next.portrait ? old : next;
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

// ستايل اللوحة المتصغّرة. ‎--vh / --vw = 1% من اللوحة نفسها (‎1vh العادي بيتحسب من الشاشة الحقيقية فبيطلع أصغر)
// The scaled canvas style. --vh / --vw = 1% of the canvas itself (a plain 1vh comes from the real window, so it is too small)
export function canvasStyle(fit: Fit): CSSProperties | undefined {
  if (!fit.scale) return undefined;
  return {
    position: "fixed", left: 0, top: 0, width: fit.width, height: fit.height, transformOrigin: "0 0", transform: `scale(${fit.scale})`,
    "--vh": `${fit.height / 100}px`, "--vw": `${fit.width / 100}px`,
  } as CSSProperties;
}

// 💻 صفحة الحضور على لابتوب قصير (شباك المتصفح على شاشة 768 = حوالي 657): الكروت بتصغر سنّة عشان كل الأسامي تبان. من 1600 وطالع = 1
// The attendance page on a short laptop window (a browser on a 768 screen = about 657): the cards shrink a little so every name shows. From 1600 up = 1
export function shortLaptopZoom(fit: Fit): number | undefined {
  if (fit.mobile || !fit.height || (!fit.scale && fit.width >= 1600)) return undefined;
  const zoom = Math.max(0.78, (fit.height - 118) / 650);
  return zoom < 1 ? zoom : undefined;
}
