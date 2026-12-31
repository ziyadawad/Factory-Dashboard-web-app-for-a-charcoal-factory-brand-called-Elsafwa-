"use client";

// 🚚 طلبات التحميل المستنية في الداشبورد: الملخص (نفس الطلب للهيدر وصفحة المناديب، SWR بيجمعهم)، وإشارة "افتح لوحة
// المندوب ده" (من شارة الهيدر لصفحة المناديب حتى لو لسه ما اتفتحتش)
// Pending van-load requests on the dashboard: the summary (one request shared by the header and the sales page), and an
// "open this rep's sheet" signal (from the header badge to the sales page, even before that page is mounted)
import { useEffect, useRef } from "react";
import { usePolling } from "./usePolling";
import type { PendingLoad } from "./van-loads";

export type VanLoadSummary = { total: number; byRep: Record<string, number>; ids: number[]; oldestRep: string | null; loads: PendingLoad[] };
export const VAN_LOADS_URL = "/api/sales/van-loads";

const fetcher = async (url: string): Promise<VanLoadSummary> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
export function useVanLoadPending(active: boolean) {
  return usePolling<VanLoadSummary>(active ? VAN_LOADS_URL : null, fetcher, 20_000, active, { revalidateOnFocus: true });
}

const EVENT = "elsafwa:van-load-open";
// load = صف التحميل ده في السجل - load = that load's row in the history
type OpenLoad = { rep: string; load?: number };
let waiting: OpenLoad | null = null;
export function requestVanLoadOpen(rep: string, load?: number) {
  waiting = { rep, load };
  window.dispatchEvent(new CustomEvent(EVENT, { detail: waiting }));
}
// صفحة المناديب: افتح اللوحة اللي اتطلبت (حتى لو الطلب جه قبل ما الصفحة تتفتح) - the sales page opens the requested sheet
export function useVanLoadOpenRequest(onOpen: (rep: string, load?: number) => void, enabled: boolean) {
  const cb = useRef(onOpen);
  cb.current = onOpen;
  useEffect(() => {
    if (!enabled) return;
    if (waiting) {
      cb.current(waiting.rep, waiting.load);
      waiting = null;
    }
    const on = (e: Event) => {
      waiting = null;
      const d = (e as CustomEvent<OpenLoad>).detail;
      cb.current(d.rep, d.load);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [enabled]);
}
