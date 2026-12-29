"use client";

// 🧾 «أبلكيشن البيع»: فتح التطبيق باسم المصنع أو مندوب من الداشبورد - opening the sales app as the factory or a rep from the dashboard
import { forgetProfiles } from "@/components/rep/api";

const OPTIONS_KEY = "elsafwa:rep:options";
// فواتير لسه متبعتتش باسم حد تاني على الجهاز ده؟ - another user's unsent invoices on this device?
async function heldBy(name: string): Promise<string | null> {
  // فواتير مندوب لسه متبعتتش على الجهاز ده: متتبعتش باسم غيره - another user's unsent invoices on this device must never go out under another name
  const { queued } = await import("./rep-queue");
  const other = (await queued().catch(() => [])).find((q) => q.receipt.repName !== name);
  return other ? `فيه فاتورة لسه متبعتتش باسم ${other.receipt.repName} على الجهاز ده — افتح التطبيق بدخوله لحد ما تتبعت` : null;
}
// 🔑 بضغطة من غير رقم: السيرفر بيتأكد إنه من الأربعة وبيفتح الجلسة - one tap, no PIN: the server checks he is one of the four and opens the session
export async function openApp(user: { id: string; name: string }): Promise<string | null> {
  const held = await heldBy(user.name);
  if (held) return held;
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
