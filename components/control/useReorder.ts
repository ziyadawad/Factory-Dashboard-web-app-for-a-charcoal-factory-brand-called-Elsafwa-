"use client";

// ↕️ ترتيب كروت بالسحب: الماوس بيسحب على طول، والموبايل ضغطة مطوّلة وبعدين سحب (السكرول العادي بيفضل شغال)
// Reordering cards by dragging: a mouse drags at once; on a phone a long press, then drag (normal scrolling keeps working)
import { useEffect, useRef, useState } from "react";

const HOLD_MS = 380;
const SLOP = 8;
const EDGE = 90; // قرب طرف الشاشة = الصفحة بتتحرك - near the screen's edge the page scrolls
export const moved = (ids: string[], id: string, to: number): string[] => {
  const from = ids.indexOf(id);
  if (from < 0 || to < 0 || to >= ids.length || from === to) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
};
function scroller(el: HTMLElement | null): HTMLElement {
  for (let e = el?.parentElement; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return document.scrollingElement as HTMLElement;
}

export function useReorder({ ids, enabled, onMove, onDrop }: { ids: string[]; enabled: boolean; onMove: (ids: string[]) => void; onDrop: () => void }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const live = useRef({ ids, onMove, onDrop });
  live.current = { ids, onMove, onDrop };
  const stop = useRef<(() => void) | null>(null);
  const justDragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const start = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (!enabled || e.button !== 0) return;
    stop.current?.();
    justDragged.current = false;
    const card = e.currentTarget;
    const list = card.closest<HTMLElement>("[data-order-list]");
    const pointer = e.pointerId;
    const from = { x: e.clientX, y: e.clientY };
    let at = { ...from };
    let on = false;
    let frame = 0;
    const box = scroller(card);
    const place = () => {
      const over = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-order-id]");
      if (!over || over.closest("[data-order-list]") !== list || over.dataset.orderId === id) return;
      const { ids: now, onMove: move } = live.current;
      const next = moved(now, id, now.indexOf(over.dataset.orderId!));
      if (next !== now) move(next);
    };
    const tick = () => {
      const by = at.y < EDGE ? -10 : at.y > window.innerHeight - EDGE ? 10 : 0;
      if (by) {
        box.scrollBy(0, by);
        place();
      }
      frame = requestAnimationFrame(tick);
    };
    const begin = () => {
      on = true;
      justDragged.current = true;
      setDragging(id);
      if (e.pointerType !== "mouse") navigator.vibrate?.(20);
      frame = requestAnimationFrame(tick);
    };
    const timer = e.pointerType === "mouse" ? 0 : window.setTimeout(begin, HOLD_MS);
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointer) return;
      at = { x: m.clientX, y: m.clientY };
      if (!on) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < SLOP) return;
        if (e.pointerType !== "mouse") return end(); // اتحرك قبل الضغطة المطوّلة = سكرول - moved before the long press = a scroll
        begin();
      }
      place();
    };
    const end = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("touchmove", hold);
      window.removeEventListener("contextmenu", menu);
      stop.current = null;
      if (on) setDragging(null);
    };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== pointer) return;
      const was = on;
      end();
      if (was) live.current.onDrop();
    };
    const hold = (t: TouchEvent) => on && t.cancelable && t.preventDefault(); // بيسحب = الصفحة متتحركش - dragging: the page stays still
    const menu = (m: Event) => m.preventDefault();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("touchmove", hold, { passive: false });
    if (e.pointerType !== "mouse") window.addEventListener("contextmenu", menu);
    stop.current = end;
  };
  // السحب مش ضغطة: الكارت ميتفتحش - a drag is not a tap: the card doesn't open
  const wasDrag = () => {
    const was = justDragged.current;
    justDragged.current = false;
    return was;
  };
  return { dragging, start, wasDrag };
}
