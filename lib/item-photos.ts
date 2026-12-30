"use client";

// 🖼️ صور الأصناف اللي الأدمن رفعها: نفسها في الأسعار وعرض المخازن وأرصدة المخازن وأبلكيشن البيع. الصورة المرفوعة بتكسب أي صورة أصلية
// The item photos an admin uploaded, the same on the prices tab, the stock views, the stock page and the sales app. An uploaded one always wins
import useSWR from "swr";
import { dashboardConfig } from "@/config/dashboard.config";
import { useShareScope } from "./share-context";

type Photos = { photos: Record<string, string> };
const get = (url: string) => fetch(url).then((r) => (r.ok ? (r.json() as Promise<Photos>) : ({ photos: {} } as Photos)));
const KEYS = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.image, p.name]));
export const photosUrl = () => (typeof window !== "undefined" && window.location.pathname.startsWith("/rep") ? "/api/rep/item-photos" : "/api/item-photos");
export function useItemPhotos() {
  const share = useShareScope();
  const url = photosUrl();
  const { data } = useSWR(share ? null : url, get, { dedupingInterval: 60_000, revalidateOnFocus: false, keepPreviousData: true });
  const of = (code: string): string | null => {
    const v = data?.photos?.[code];
    return v ? `${url}?code=${encodeURIComponent(code)}&v=${v}` : null;
  };
  // صورة مقاس (ربع / نص …) ← المرفوعة لأي صنف من نفس المقاس - a size's picture → the one uploaded for an item of that size
  const swap = <T extends string | null | undefined>(image: T): T | string => {
    const size = image ? KEYS.get(image) : undefined;
    const found = size && dashboardConfig.prices.products.filter((p) => p.image === size).map((p) => of(p.itemCode)).find(Boolean);
    return found || image;
  };
  return { of, swap };
}
