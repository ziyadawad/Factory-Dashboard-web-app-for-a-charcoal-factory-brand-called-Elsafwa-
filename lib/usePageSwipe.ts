"use client";

import { useEffect, useRef } from "react";

// 👆 السحب بالعرض على الموبايل: لليمين = الجاية (RTL)، للشمال = اللي فاتت. مش جوه شيت ولا خانة ولا حاجة بتتزحلق بالعرض ولا من حافة الشاشة
// A horizontal swipe on phones: right = next (RTL), left = previous. Never inside a sheet, a field, something that scrolls sideways,
// or from the screen's edge (the system's back gesture)
const SKIP = "input, textarea, select, [role='dialog'], .leaflet-container, .m-tabbar, [data-no-swipe]";
function scrollsSideways(el: Element | null): boolean {
  for (let e = el; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  return false;
}
export function usePageSwipe(enabled: boolean, onStep: (step: 1 | -1) => void) {
  const step = useRef(onStep);
  step.current = onStep;
  useEffect(() => {
    if (!enabled) return;
    let from: { x: number; y: number; at: number } | null = null;
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      const el = e.target as Element | null;
      const edge = t.clientX < 24 || t.clientX > window.innerWidth - 24;
      from = e.touches.length !== 1 || edge || !el?.closest || el.closest(SKIP) || scrollsSideways(el) ? null : { x: t.clientX, y: t.clientY, at: e.timeStamp };
    };
    const end = (e: TouchEvent) => {
      const was = from;
      from = null;
      if (!was || e.touches.length) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - was.x;
      if (Math.abs(dx) < 80 || Math.abs(t.clientY - was.y) > Math.abs(dx) * 0.5 || e.timeStamp - was.at > 1000) return;
      step.current(dx > 0 ? 1 : -1);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchend", end);
    };
  }, [enabled]);
}
