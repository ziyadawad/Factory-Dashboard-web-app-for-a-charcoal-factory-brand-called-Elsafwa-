"use client";

import { useEffect, useRef, useState } from "react";
import { House } from "lucide-react";

// زرار 🏠 بحلقة عد تنازلي: لما الحلقة تخلص بيرجع لصفحة البداية لوحده، وأي لمسة / ماوس / زرار في الصفحة بيبدأ العد
// من الأول. الحلقة CSS animation (من غير re-render كل ثانية)
// The 🏠 button with a countdown ring: when it runs out it returns to the launcher by itself; any touch / mouse / key
// on the page restarts it. The ring is a CSS animation (no re-render every second)
const R = 28.5; // الحلقة على حافة الزرار (64px) - the ring on the button edge (64 px)
const C = 2 * Math.PI * R;

// onExpire = اللي بيحصل لما العد يخلص (افتراضي = الرجوع)، paused = العد واقف (الحلقة مليانة)
// seconds مش موجود = زرار عادي (من غير حلقة ولا عد) - الصفحة متفتحتش من كارت
// onExpire = what happens when the count runs out (default = go home); paused = the count is stopped (full ring)
// no seconds = a plain button (no ring, no countdown): the page wasn't opened from a tile
export default function HomeReturnButton({ seconds, onHome, onExpire, paused = false }: { seconds?: number; onHome: () => void; onExpire?: () => void; paused?: boolean }) {
  const counting = seconds !== undefined && seconds > 0;
  const [cycle, setCycle] = useState(0);
  const onHomeRef = useRef(onHome);
  onHomeRef.current = onHome;
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (paused || !counting || seconds === undefined) return;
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
  }, [seconds, paused, counting]);

  return (
    <button
      type="button"
      onClick={() => onHomeRef.current()}
      className={counting ? "home-return" : "home-return home-return--plain"}
      title={counting ? `الرجوع لصفحة البداية (لوحده بعد ${seconds} ثانية من غير لمس)` : "الرجوع لصفحة البداية"}
      aria-label="الرجوع لصفحة البداية"
    >
      <span className="home-return-disc">
        {counting && (
        <svg viewBox="0 0 64 64" className="home-return-svg" aria-hidden>
          <circle cx="32" cy="32" r={R} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="4.5" />
          <circle
            key={paused ? "paused" : cycle}
            cx="32"
            cy="32"
            r={R}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={C}
            className={paused ? undefined : "home-return-ring"}
            style={{ animationDuration: `${seconds}s`, ["--ring" as string]: `${C}px` }}
            transform="rotate(-90 32 32)"
          />
        </svg>
        )}
        <House className="home-return-icon" strokeWidth={2.4} aria-hidden />
      </span>
      <span className="home-return-label">الرئيسية</span>
    </button>
  );
}
