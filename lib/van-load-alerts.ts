"use client";

// 🚚 طلبات التحميل المستنية في الداشبورد: الملخص (نفس الطلب للهيدر وصفحة المناديب، SWR بيجمعهم)، وإشارة "افتح لوحة
// المندوب ده" (من شارة الهيدر لصفحة المناديب حتى لو لسه ما اتفتحتش)
// Pending van-load requests on the dashboard: the summary (one request shared by the header and the sales page), and an
// "open this rep's sheet" signal (from the header badge to the sales page, even before that page is mounted)
import { useEffect, useRef } from "react";
import { usePolling } from "./usePolling";

export type VanLoadSummary = { total: number; byRep: Record<string, number>; ids: number[]; oldestRep: string | null };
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
let waiting: string | null = null;
export function requestVanLoadOpen(repId: string) {
  waiting = repId;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: repId }));
}
// صفحة المناديب: افتح اللوحة اللي اتطلبت (حتى لو الطلب جه قبل ما الصفحة تتفتح) - the sales page opens the requested sheet
export function useVanLoadOpenRequest(onOpen: (repId: string) => void, enabled: boolean) {
  const cb = useRef(onOpen);
  cb.current = onOpen;
  useEffect(() => {
    if (!enabled) return;
    if (waiting) {
      cb.current(waiting);
      waiting = null;
    }
    const on = (e: Event) => {
      waiting = null;
      cb.current(String((e as CustomEvent).detail));
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [enabled]);
}
