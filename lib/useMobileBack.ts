"use client";
import { useEffect } from "react";

// ⬅️ زرار الرجوع (أندرويد) على الموبايل: بيقفل الشيت اللي فوق بدل ما يسيب الصفحة. كل شيت بيتفتح (role="dialog") = خطوة في
// الـ history (بنفس state بتاع Next عشان الراوتر ميعملش reload)؛ الرجوع = Escape + زرار ✕ بتاع آخر شيت. لو الشيت اتقفل من
// جوه، الخطوة بتتشال من غير ما تقفل حاجة تانية
// Android Back on mobile closes the top sheet instead of leaving the page. Every open sheet (role="dialog") = one
// history step (keeping Next's own state so the router doesn't reload); Back = Escape + the top sheet's ✕. A sheet
// closed from inside drops its step without closing anything else
const OPEN = '[role="dialog"]';
const CLOSE_BTN = 'button[aria-label="إغلاق"], button[aria-label="اقفل"], button[aria-label="رجوع"], button[aria-label="Close"]';

export function useMobileBack(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    let ignore = 0;
    const count = () => Array.from(document.querySelectorAll<HTMLElement>(OPEN)).filter((d) => d.offsetParent !== null || getComputedStyle(d).position === "fixed").length;
    const sync = () => {
      const n = count();
      if (n > depth) {
        for (let i = depth; i < n; i++) window.history.pushState({ ...(window.history.state ?? {}), __sheet: i + 1 }, "");
        depth = n;
      } else if (n < depth) {
        ignore += depth - n;
        window.history.go(-(depth - n));
        depth = n;
      }
    };
    const onPop = () => {
      if (ignore > 0) {
        ignore--;
        return;
      }
      if (depth <= 0) return;
      depth--;
      const all = Array.from(document.querySelectorAll<HTMLElement>(OPEN));
      const top = all[all.length - 1];
      if (!top) return;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      window.setTimeout(() => {
        if (top.isConnected) top.querySelector<HTMLButtonElement>(CLOSE_BTN)?.click();
        window.setTimeout(sync, 50);
      }, 30);
    };
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(sync);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("popstate", onPop);
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("popstate", onPop);
    };
  }, [enabled]);
}
