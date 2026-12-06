"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dashboardConfig } from "@/config/dashboard.config";

// شاشة البداية /home بتعلّم التاب ده (sessionStorage، يعني التاب ده بس ولحد ما يتقفل). أي صفحة في التاب ده بعد كده:
// 🏠 في الهيدر، التقليب التلقائي واقف، وترجع لـ /home لوحدها بعد idleReturnSeconds من غير لمس.
// شاشة التلفزيون عمرها ما بتفتح /home، فالعلامة مش موجودة عندها وكل حاجة زي ما هي
// /home marks this tab (sessionStorage: this tab only, until it closes). Every page in the tab afterwards shows 🏠 in
// the header, stops auto-rotating and returns to /home after idleReturnSeconds without a touch. The TV never opens
// /home, so it never has the mark and nothing changes there
export const HOME_KEY = "elsafwa:from-home";
export const HOME_PATH = "/home";

export function markFromHome() {
  try {
    window.sessionStorage.setItem(HOME_KEY, "1");
  } catch {}
}

export function useFromHome(): boolean {
  const [fromHome, setFromHome] = useState(false);
  useEffect(() => {
    try {
      setFromHome(window.sessionStorage.getItem(HOME_KEY) === "1");
    } catch {}
  }, []);
  return fromHome;
}

// مفيش لمس / ماوس / كيبورد المدة دي = رجوع لـ /home - no touch / mouse / key for that long = back to /home
export function useIdleReturnHome(enabled: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    const ms = dashboardConfig.home.idleReturnSeconds * 1000;
    let timer = window.setTimeout(goHome, ms);
    function goHome() {
      router.push(HOME_PATH);
    }
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(goHome, ms);
    };
    const events = ["pointerdown", "touchstart", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true, capture: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset, { capture: true }));
    };
  }, [enabled, router]);
}
