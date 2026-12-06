"use client";

// سؤال "خلصت؟" فوق شاشة ملخص الشهر بعد ما المدة تخلص: كارت زجاج في النص والخلفية مغبشة، وزرارين كبار للمس.
// "لا لسه" = المدة تتجدد، "🏠 روح للرئيسية" = رجوع. لو محدش رد في seconds بيرجع لوحده (عد تنازلي على الزرار)
// The "خلصت؟" question over the month summary when its time is up: a centered glass card over a blurred background
// with two big touch buttons. "لا لسه" = another round, "🏠 روح للرئيسية" = go home. No answer within seconds = go home
// by itself (a countdown on that button)
import { useEffect, useRef, useState } from "react";

export default function StillHerePrompt({ seconds, onStay, onHome }: { seconds: number; onStay: () => void; onHome: () => void }) {
  const [left, setLeft] = useState(seconds);
  const onHomeRef = useRef(onHome);
  onHomeRef.current = onHome;

  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    const tick = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (s <= 0) {
        window.clearInterval(tick);
        onHomeRef.current();
      }
    }, 200);
    return () => window.clearInterval(tick);
  }, [seconds]);

  return (
    <div className="sh-backdrop" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <div className="sh-card">
        <span className="sh-emoji" aria-hidden>
          ⏳
        </span>
        <h2 id="sh-title" className="sh-title">
          خلصت؟
        </h2>
        <p className="sh-sub">لو محدش رد، هنرجع للرئيسية لوحدنا</p>
        <div className="sh-actions">
          <button type="button" className="sh-btn sh-primary" onClick={onHome} style={{ ["--p" as string]: left / seconds }}>
            <span className="sh-btn-fill" aria-hidden />
            <span className="relative">🏠 روح للرئيسية</span>
            <span className="sh-count font-numbers relative">{left}</span>
          </button>
          <button type="button" className="sh-btn sh-secondary" onClick={onStay}>
            لا لسه
          </button>
        </div>
      </div>
    </div>
  );
}
