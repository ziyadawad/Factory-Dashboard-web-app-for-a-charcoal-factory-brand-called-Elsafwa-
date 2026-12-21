"use client";

// 📉 شريط سلّم الأسعار والسعر القديم المشطوب: نفس الشكل على /prices وفي تطبيق الفواتير (.pr-ladder في globals.css)
// The tier strip and the struck-through old price: the same look on /prices and in the invoice app (.pr-ladder in globals.css)
import { useEffect, useRef, type ReactNode } from "react";
import { tierRange, type GroupState } from "@/lib/price-tiers";

const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function TierStrip({ state, title, compact }: { state: GroupState; title?: ReactNode; compact?: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const at = state.count > 0 ? state.at : -1;
  const moved = useRef(false);
  useEffect(() => {
    const el = strip.current;
    const step = el?.querySelectorAll("li")[Math.max(0, at)];
    if (!el || !step || (at < 0 && !moved.current)) return;
    moved.current = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: step.offsetLeft - (el.clientWidth - step.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [at]);
  const { name, tiers } = state.group;
  return (
    <div className={`pr-ladder${compact ? " pr-ladder-sm" : ""}`}>
      {title}
      <div ref={strip} className="pr-ladder-strip" role="group" aria-label={`سلّم أسعار ${name}`} tabIndex={0}>
        <ol>
          {tiers.map((t, i) => {
            const last = i === tiers.length - 1;
            return (
              <li key={t.from} className={`${i <= at ? "pr-rung-on" : ""}${i === at ? " pr-rung-now" : ""}${last ? " pr-rung-best" : ""}`} aria-current={i === at ? "step" : undefined}>
                <span className="pr-rung-range">
                  <span className="font-numbers" dir="ltr">{tierRange(tiers, i)}</span> باكت
                </span>
                <b className="font-numbers">{money(t.price)}</b>
                {!compact && <small>{last ? "🔥 أحسن سعر" : i === at ? "✓ سعرك دلوقتي" : "ج.م للباكت"}</small>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

export function OldPrice({ value }: { value: number }) {
  return (
    <del className="pr-old font-numbers">
      <span className="pr-sr">بدل </span>
      {money(value)}
    </del>
  );
}
