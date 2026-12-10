"use client";

// تفاصيل دواير ملخص الشهر في المتصفح: مفتاح SWR لكل دايرة وشهر - the circle breakdowns in the browser: one SWR key per circle and month
import type { BreakdownId, MonthBreakdown } from "./month-breakdown-types";

export const breakdownKey = (month: string, id: BreakdownId) => `/api/month-summary/breakdown?month=${month}&id=${encodeURIComponent(id)}`;

export async function fetchBreakdown(url: string): Promise<MonthBreakdown> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as MonthBreakdown;
}
