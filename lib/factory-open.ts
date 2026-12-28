"use client";

// 🧾 كارت «البيع»: معاه الصلاحية = السيرفر بيفتح جلسة للمصنع ويدخل على طول، غيره = شاشة رقم المصنع العادية
// The sell tile: with the permission the server opens a factory session and he is in; anyone else gets the factory's normal PIN screen
import { dashboardConfig } from "@/config/dashboard.config";
import { forgetProfiles } from "@/components/rep/api";

const PIN_URL = "/rep?login=factory";
const OPTIONS_KEY = "elsafwa:rep:options";
export async function openFactoryApp(allowed: boolean): Promise<string | null> {
  if (!allowed) {
    window.location.assign(PIN_URL);
    return null;
  }
  // فواتير مندوب لسه متبعتتش على الجهاز ده: متتبعتش باسم المصنع - another user's unsent invoices on this device must never go out as the factory's
  const { queued } = await import("./rep-queue");
  const other = (await queued().catch(() => [])).find((q) => q.receipt.repName !== dashboardConfig.sales.factory.name);
  if (other) return `فيه فاتورة لسه متبعتتش باسم ${other.receipt.repName} على الجهاز ده — افتح التطبيق بدخوله لحد ما تتبعت`;
  const res = await fetch("/api/factory-sell", { method: "POST" }).catch(() => null);
  if (!res) return "مفيش نت — جرب تاني";
  if (!res.ok) return String(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "حصلت مشكلة — جرب تاني");
  // نسخة مندوب تاني على الجهاز متتعرضش - another user's cached copy never shows
  try {
    const old = JSON.parse(window.localStorage.getItem(OPTIONS_KEY) ?? "null") as { rep?: { factory?: boolean } } | null;
    if (!old?.rep?.factory) {
      for (const k of Object.keys(window.localStorage)) if (k === OPTIONS_KEY || k.startsWith("elsafwa:rep:list:")) window.localStorage.removeItem(k);
      forgetProfiles();
    }
  } catch {}
  window.location.assign("/rep");
  return null;
}
