"use client";

// 🧾 كارت «البيع»: معاه الصلاحية = السيرفر بيفتح جلسة للمصنع ويدخل على طول، غيره = شاشة رقم المصنع العادية
// The sell tile: with the permission the server opens a factory session and he is in; anyone else gets the factory's normal PIN screen
import { dashboardConfig } from "@/config/dashboard.config";
import { forgetProfiles } from "@/components/rep/api";

// رقم يوزر معين، وfrom = زرار «رجوع للداشبورد» جوه الأبلكيشن - a given user's PIN; from = the "back to the dashboard" button inside the app
const pinUrl = (id: string) => `/rep?login=${encodeURIComponent(id)}&from=dashboard`;
const OPTIONS_KEY = "elsafwa:rep:options";
// فواتير لسه متبعتتش باسم حد تاني على الجهاز ده؟ - another user's unsent invoices on this device?
async function heldBy(name: string): Promise<string | null> {
  // فواتير مندوب لسه متبعتتش على الجهاز ده: متتبعتش باسم المصنع - another user's unsent invoices on this device must never go out as the factory's
  const { queued } = await import("./rep-queue");
  const other = (await queued().catch(() => [])).find((q) => q.receipt.repName !== name);
  return other ? `فيه فاتورة لسه متبعتتش باسم ${other.receipt.repName} على الجهاز ده — افتح التطبيق بدخوله لحد ما تتبعت` : null;
}
// مندوب (أو المصنع لحد مالوش الصلاحية): شاشة الرقم السري العادية - a rep (or the factory without the permission): the normal PIN screen
export async function openWithPin(user: { id: string; name: string }): Promise<string | null> {
  const held = await heldBy(user.name);
  if (!held) window.location.assign(pinUrl(user.id));
  return held;
}
export async function openFactoryApp(allowed: boolean): Promise<string | null> {
  if (!allowed) return openWithPin(dashboardConfig.sales.factory);
  const held = await heldBy(dashboardConfig.sales.factory.name);
  if (held) return held;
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
  window.location.assign("/rep?from=dashboard");
  return null;
}
