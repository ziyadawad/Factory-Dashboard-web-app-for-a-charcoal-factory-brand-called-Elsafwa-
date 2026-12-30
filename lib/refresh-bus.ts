"use client";

// 🔄 «تحديث البيانات»: يجيب كل داتا الصفحة دلوقتي من غير reload (ملء الشاشة والشيتات المفتوحة بيفضلوا زي ما هما)
// 1) لمدة 15 ثانية كل GET على /api/ بيروح بـ x-dash-refresh: 1 + no-store = السيرفر بيعدّي كاشه (ERPNext + Neon)
// 2) كل مفاتيح SWR اللي على الشاشة بتتعاد (من غير ما الداتا القديمة تتمسح)  3) حدث «dash:refresh» للي بيحمّل لوحده (useRefreshSignal)
// "Refresh data": refetch everything on the page now without a reload (fullscreen and open sheets stay as they are)
// 1) for 15 s every GET to /api/ carries x-dash-refresh: 1 + no-store = the server skips its caches (ERPNext + Neon)
// 2) every SWR key on screen revalidates (the old data is not cleared)  3) a «dash:refresh» event for self-loading parts
import { useEffect, useRef } from "react";
import { mutate as globalMutate } from "swr";

export const REFRESH_EVENT = "dash:refresh";
const REFRESH_HEADER = "x-dash-refresh";
const WINDOW_MS = 15_000;
let freshUntil = 0;
let installed = false;

// fetch بيعدّي الكاش وقت التحديث بس (GET على /api/ من نفس الموقع) - fetch skips caches during a refresh only (same-site GET /api/)
function installFreshFetch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (Date.now() < freshUntil) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      let path = "";
      try {
        const u = new URL(url, window.location.href);
        if (u.origin === window.location.origin) path = u.pathname;
      } catch {}
      if (method === "GET" && path.startsWith("/api/")) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        headers.set(REFRESH_HEADER, "1");
        return original(input, { ...init, headers, cache: "no-store" });
      }
    }
    return original(input, init);
  };
}

// 📦 بعد عملية مخزن: دقيقة كاملة من غير كاش (كل الصفحات اللي هتتفتح بعدها كمان) - after a stock action: a full minute without
// caches, so pages opened next are fresh too
export const keepFresh = (ms = 65_000) => void (freshUntil = Math.max(freshUntil, Date.now() + ms));

type Result = { ok: boolean; failed: number };
// تحديث اتطلب والأولاني لسه شغال = واحد جديد بيبدأ بعده بلحظة (عمره ما بيتساب: الأولاني ممكن يكون بدأ قبل آخر عملية). SWR بياخد نتيجة الأحدث
// A refresh asked for while one is running starts a new one a moment later (never dropped: the first may have begun before the last
// action). SWR keeps the newest answer
const GAP_MS = 1_500;
let lastStart = 0;
let waiting: Promise<Result> | null = null;
// 📦 كذا عملية ورا بعض (نقل كذا فاتورة): تحديث واحد في الآخر - several actions in a row (moving several): one refresh, at the end
let holds = 0;
export function holdRefresh(): () => void {
  holds += 1;
  let done = false;
  return () => {
    if (!done) holds -= 1;
    done = true;
  };
}
// التحديث نفسه (زرار / F5 / R / بعد أي كتابة). بيرجع لما SWR يخلص - the refresh itself (button / F5 / R / after any write)
export function refreshAll(): Promise<Result> {
  if (waiting) return waiting;
  const wait = lastStart + GAP_MS - Date.now();
  if (wait <= 0) return refreshNow();
  waiting = new Promise<void>((next) => setTimeout(next, wait)).then(() => {
    waiting = null;
    return refreshNow();
  });
  return waiting;
}
async function refreshNow(): Promise<Result> {
  lastStart = Date.now();
  const before = errorsNow(); // خطأ قديم على شاشة اتقفلت مش بيتحسب على التحديث ده - an old error of a closed screen doesn't count against this refresh
  installFreshFetch();
  freshUntil = Math.max(freshUntil, Date.now() + WINDOW_MS);
  window.dispatchEvent(new Event(REFRESH_EVENT));
  // مِتغيّر واحد بس = إعادة طلب من غير ما الداتا تتمسح - one argument only = revalidate without clearing the data
  const failed = await globalMutate(() => true).then(() => errorsNow().filter((e) => !before.includes(e)).length, () => 1);
  return { ok: failed === 0, failed };
}
// 🧾 كام مفتاح SWR في حالة خطأ بعد التحديث (الزرار بيدّيها كاش SWR) - SWR keys in error after the refresh (given by the button)
let errorList: (() => unknown[]) | null = null;
export function setErrorList(fn: (() => unknown[]) | null): void {
  errorList = fn;
}
const errorsNow = (): unknown[] => {
  try {
    return errorList?.() ?? [];
  } catch {
    return [];
  }
};

// ✍️ بعد أي كتابة (POST / PUT / PATCH / DELETE على /api/ نجحت) الصفحة بتتحدث لوحدها - after any successful write the page refreshes
let autoInstalled = false;
export function installAutoRefreshAfterWrites(skip: (path: string) => boolean = () => false) {
  if (autoInstalled || typeof window === "undefined") return;
  autoInstalled = true;
  installFreshFetch();
  const inner = window.fetch;
  let timer: ReturnType<typeof setTimeout> | null = null;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await inner(input, init);
    try {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (method !== "GET" && method !== "HEAD" && res.ok) {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const u = new URL(url, window.location.href);
        if (!holds && u.origin === window.location.origin && u.pathname.startsWith("/api/") && !skip(u.pathname)) {
          // كذا كتابة ورا بعض = تحديث واحد - several writes in a row = one refresh
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => void refreshAll(), 400);
        }
      }
    } catch {}
    return res;
  };
}

// 🔔 للي بيحمّل داتاه لوحده (مش SWR): بينادي cb مع كل تحديث - for parts loading their own data (not SWR): cb on every refresh
export function useRefreshSignal(cb: () => void) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const on = () => ref.current();
    window.addEventListener(REFRESH_EVENT, on);
    return () => window.removeEventListener(REFRESH_EVENT, on);
  }, []);
}
