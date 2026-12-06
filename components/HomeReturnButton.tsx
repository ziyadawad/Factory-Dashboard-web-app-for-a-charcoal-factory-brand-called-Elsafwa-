"use client";

import { useEffect, useRef, useState } from "react";

// زرار 🏠 بحلقة عد تنازلي: لما الحلقة تخلص بيرجع لصفحة البداية لوحده، وأي لمسة / ماوس / زرار في الصفحة بيبدأ العد
// من الأول. الحلقة CSS animation (من غير re-render كل ثانية)
// The 🏠 button with a countdown ring: when it runs out it returns to the launcher by itself; any touch / mouse / key
// on the page restarts it. The ring is a CSS animation (no re-render every second)
const R = 20;
const C = 2 * Math.PI * R;

// onExpire = اللي بيحصل لما العد يخلص (افتراضي = الرجوع)، paused = العد واقف (الحلقة مليانة)
// onExpire = what happens when the count runs out (default = go home); paused = the count is stopped (full ring)
export default function HomeReturnButton({ seconds, onHome, onExpire, paused = false }: { seconds: number; onHome: () => void; onExpire?: () => void; paused?: boolean }) {
  const [cycle, setCycle] = useState(0);
  const onHomeRef = useRef(onHome);
  onHomeRef.current = onHome;
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (paused) return;
    const ms = seconds * 1000;
    const expire = () => (onExpireRef.current ?? onHomeRef.current)();
    let timer = window.setTimeout(expire, ms);
    let last = 0;
    const reset = () => {
      const now = Date.now();
      if (now - last < 300) return; // عجلة الماوس بتبعت كتير - the wheel fires a lot
      last = now;
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, ms);
      setCycle((c) => c + 1);
    };
    const events = ["pointerdown", "touchstart", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true, capture: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset, { capture: true }));
    };
  }, [seconds, paused]);

  return (
    <button
      type="button"
      onClick={() => onHomeRef.current()}
      className="home-return relative flex items-center justify-center shrink-0 rounded-full bg-background border border-cardBorder active:scale-95 transition-transform"
      title={`الرجوع لصفحة البداية (لوحده بعد ${seconds} ثانية من غير لمس)`}
      aria-label="الرجوع لصفحة البداية"
    >
      <svg viewBox="0 0 48 48" className="absolute inset-0 w-full h-full -rotate-90" aria-hidden>
        <circle cx="24" cy="24" r={R} fill="none" stroke="#232B40" strokeWidth="3.5" />
        <circle
          key={paused ? "paused" : cycle}
          cx="24"
          cy="24"
          r={R}
          fill="none"
          stroke="#FF7A00"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={C}
          className={paused ? undefined : "home-return-ring"}
          style={{ animationDuration: `${seconds}s`, ["--ring" as string]: `${C}px` }}
        />
      </svg>
      <span className="relative text-[22px] leading-none">🏠</span>
    </button>
  );
}
