"use client";

import { useEffect, useRef } from "react";

// 🏠 (أو الرجوع لوحده): الداشبورد بيبعت الحدث ده، وأي كومبوننت عنده لوحة / بوب أب جواه بيقفله
// 🏠 (or the auto-return): the dashboard fires this event, and any component with its own modal / popup closes it
export const GO_HOME_EVENT = "elsafwa:go-home";
export function announceGoHome() {
  window.dispatchEvent(new Event(GO_HOME_EVENT));
}
export function useOnGoHome(close: () => void) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    const on = () => ref.current();
    window.addEventListener(GO_HOME_EVENT, on);
    return () => window.removeEventListener(GO_HOME_EVENT, on);
  }, []);
}
