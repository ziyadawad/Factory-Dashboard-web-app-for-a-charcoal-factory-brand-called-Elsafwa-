"use client";

// الشهر المختار مشترك بين الصفحات: نفس القيمة في المتجر و?month=YYYY-MM في اللينك
// The selected month shared across pages: one store value mirrored in the ?month=YYYY-MM query
import { useSyncExternalStore } from "react";
import { currentMonth, isMonth } from "./month";

const listeners = new Set<() => void>();
let current: string | null = null;

function fromUrl(): string {
  const value = new URLSearchParams(window.location.search).get("month");
  return isMonth(value) ? value : currentMonth();
}

function snapshot(): string {
  if (current === null) current = typeof window === "undefined" ? currentMonth() : fromUrl();
  return current;
}

// بيحفظ في اللينك من غير ما يمسح باقي الباراميترات (زي ?page=) - keeps other params (like ?page=) intact
export function setSelectedMonth(month: string) {
  if (!isMonth(month)) return;
  current = month;
  if (typeof window !== "undefined") {
    const url = new URL(window.location.href);
    url.searchParams.set("month", month);
    window.history.replaceState(null, "", url);
  }
  listeners.forEach((listener) => listener());
}

export function useSelectedMonth(): [string, (month: string) => void] {
  const month = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    snapshot,
    () => currentMonth()
  );
  return [month, setSelectedMonth];
}
