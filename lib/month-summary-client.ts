"use client";

// ملخص الشهر في المتصفح: نفس المفتاح في صفحة البداية (بتجهزه في الخلفية) وفي شاشة الملخص، وآخر نسخة بتتحفظ على
// الجهاز (localStorage) فبتظهر على طول وقت الفتح وبعدين بتتحدث من غير ما حد يحس
// The month summary in the browser: one SWR key shared by the launcher (prefetches it in the background) and the
// summary view; the last copy is kept on the device (localStorage) so it shows at once on open, then updates quietly
import type { MonthSummary } from "./month-summary-types";

const STORE_PREFIX = "elsafwa:month-summary:v3:";

export const monthSummaryKey = (month: string) => `/api/month-summary?month=${month}`;

export function readSavedMonthSummary(month: string): MonthSummary | undefined {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + month);
    const saved = raw ? (JSON.parse(raw) as MonthSummary) : undefined;
    return saved?.month === month && saved.circles ? saved : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchMonthSummary(url: string): Promise<MonthSummary> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as MonthSummary;
  try {
    localStorage.setItem(STORE_PREFIX + data.month, JSON.stringify(data));
  } catch {}
  return data;
}
