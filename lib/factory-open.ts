"use client";

// 🧾 «أبلكيشن البيع»: فتح التطبيق باسم المصنع أو مندوب من الداشبورد - opening the sales app as the factory or a rep from the dashboard
import { forgetProfiles } from "@/components/rep/api";

// رقم يوزر معين، وfrom = زرار «رجوع للداشبورد» جوه الأبلكيشن - a given user's PIN; from = the "back to the dashboard" button inside the app
const pinUrl = (id: string) => `/rep?login=${encodeURIComponent(id)}&from=dashboard`;
const OPTIONS_KEY = "elsafwa:rep:options";
// فواتير لسه متبعتتش باسم حد تاني على الجهاز ده؟ - another user's unsent invoices on this device?
async function heldBy(name: string): Promise<string | null> {
  // فواتير مندوب لسه متبعتتش على الجهاز ده: متتبعتش باسم غيره - another user's unsent invoices on this device must never go out under another name
  const { queued } = await import("./rep-queue");
  const other = (await queued().catch(() => [])).find((q) => q.receipt.repName !== name);
  return other ? `فيه فاتورة لسه متبعتتش باسم ${other.receipt.repName} على الجهاز ده — افتح التطبيق بدخوله لحد ما تتبعت` : null;
}
// 🔑 معاه صلاحية «دخول أبلكيشن البيع بدون باسورد» (allowed) = السيرفر بيفتح الجلسة، وغيره = شاشة الرقم السري العادية
// With the "enter the sales app with no password" permission (allowed) the server opens the session; anyone else gets the normal PIN screen
export async function openApp(user: { id: string; name: string }, allowed: boolean): Promise<string | null> {
  const held = await heldBy(user.name);
  if (held) return held;
  if (!allowed) {
    window.location.assign(pinUrl(user.id));
    return null;
  }
  const res = await fetch("/api/factory-sell", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: user.id }) }).catch(() => null);
  if (!res) return "مفيش نت — جرب تاني";
  if (!res.ok) return String(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "حصلت مشكلة — جرب تاني");
  // نسخة يوزر تاني على الجهاز متتعرضش - another user's cached copy never shows
  try {
    const old = JSON.parse(window.localStorage.getItem(OPTIONS_KEY) ?? "null") as { rep?: { id?: string } } | null;
    if (old?.rep?.id !== user.id) {
      for (const k of Object.keys(window.localStorage)) if (k === OPTIONS_KEY || k.startsWith("elsafwa:rep:list:")) window.localStorage.removeItem(k);
      forgetProfiles();
    }
  } catch {}
  window.location.assign("/rep?from=dashboard");
  return null;
}
