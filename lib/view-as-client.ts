"use client";

// 👁️ وضع المعاينة في المتصفح (جوه إطار /view-as): أي كتابة بتقف قبل ما تتبعت وبتطلع رسالة، والتخزين المحلي معزول عن حساب
// الأدمن. المنع الحقيقي على السيرفر
// Preview mode in the browser (inside the /view-as frame): every write stops before it is sent and shows a message, and
// local storage is kept apart from the admin's own. The real protection is on the server
import { VIEW_AS_BLOCKED } from "./view-as";

export const BLOCKED_EVENT = "elsafwa:view-as-blocked";
export const PREFIX = "va:";
type PreviewWindow = Window & { __viewAs?: number };
export const inPreview = (): boolean => typeof window !== "undefined" && !!(window as PreviewWindow).__viewAs;

// بيتركب وقت الـ render قبل أي حاجة تقرا التخزين أو تطلب داتا - installed during render, before anything reads storage or fetches
export function installPreview(start: number): void {
  if (typeof window === "undefined" || inPreview()) return;
  (window as PreviewWindow).__viewAs = start;
  const key = (k: string) => `${PREFIX}${start}:${k}`;
  try {
    const p = Storage.prototype;
    const { getItem, setItem, removeItem } = p;
    p.getItem = function (k: string) {
      return getItem.call(this, key(k));
    };
    p.setItem = function (k: string, v: string) {
      setItem.call(this, key(k), v);
    };
    p.removeItem = function (k: string) {
      removeItem.call(this, key(k));
    };
  } catch {}
  const plain = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return plain(input, init);
    // «اتقرت» بتتبعت لوحدها من غير ضغطة: من غير رسالة - "read" receipts are sent on their own, not by a click: no message
    const quiet = typeof init?.body === "string" && init.body.includes('"action":"read"');
    if (!quiet) window.dispatchEvent(new Event(BLOCKED_EVENT));
    return Promise.resolve(new Response(JSON.stringify({ error: VIEW_AS_BLOCKED, viewAs: true }), { status: 403, headers: { "Content-Type": "application/json" } }));
  };
}

// تنضيف اللي المعاينة خزنته (من الصفحة الأصلية) - clear what a preview stored (from the outer page)
export function clearPreviewStorage(): void {
  try {
    for (const s of [window.localStorage, window.sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith(PREFIX)) s.removeItem(k);
  } catch {}
}
// التابات التانية المفتوحة بتتحدث لوحدها - other open tabs reload on their own
export const TABS_KEY = "elsafwa:view-as";
export function tellTabs(): void {
  try {
    window.localStorage.setItem(TABS_KEY, String(Date.now()));
  } catch {}
}
