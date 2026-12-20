"use client";

// 🛎️ طلبات العملاء الجديدة في الداشبورد: ملخص الشارة (كل prices.orders.refreshSeconds) - the new order requests' badge summary
import { dashboardConfig } from "@/config/dashboard.config";
import type { OrderSummary } from "./order-requests";
import { usePolling } from "./usePolling";

export const ORDERS_URL = "/api/sales/order-requests";
export const ORDERS_REFRESH_MS = dashboardConfig.prices.orders.refreshSeconds * 1000;
export const badgeText = (n: number) => (n > 9 ? "9+" : String(n));

export async function ordersFetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(body.error ?? `HTTP ${res.status}`));
  return body as T;
}
export function useNewOrders(active: boolean) {
  return usePolling<OrderSummary>(active ? ORDERS_URL : null, ordersFetcher, ORDERS_REFRESH_MS, active);
}
