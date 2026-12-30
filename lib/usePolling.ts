"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import useSWR, { type Fetcher, type SWRConfiguration } from "swr";

// التاب ظاهر؟ (document.visibilityState) - is the tab visible?
function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.visibilityState !== "hidden",
    () => true
  );
}

// كل اللي بيستخدموا نفس الطلب (الرئيسية وصفحة الموردين مثلا): SWR عنده طلب واحد للكل، وmutate() بيروح لأول واحد فيهم.
// لو ده كان واقف (صفحته مش ظاهرة) الطلب مكانش بيتبعت والخطأ كان بيضيع، فالصفحة اللي ظاهرة كانت بتفضل "جاري التحميل".
// دلوقتي الطلب واقف بس لو كلهم مش ظاهرين
// Every hook on the same request (the launcher and the suppliers page, say): SWR keeps one request for all of them and
// mutate() goes to the first one. When that one was paused (its page hidden) nothing was sent and errors were dropped,
// so the page on screen stayed on its loader. A request is now paused only when none of its hooks is on screen
const users = new Map<string, Set<{ readonly current: boolean }>>();
const anyActive = (key: string | null) => !!key && Array.from(users.get(key) ?? []).some((r) => r.current);

// طلب بيتكرر كل everyMs بس والتاب ظاهر والصفحة دي هي اللي على الشاشة (active). غير كده مفيش ولا طلب خالص.
// أول ما الصفحة ترجع تظهر: لو آخر رد أقدم من everyMs بيسأل حالا، وبعدين كل everyMs. الداتا القديمة بتفضل ظاهرة.
// Polls every everyMs only while the tab is visible AND this page is the one on screen (active); otherwise no request
// at all. When it becomes visible again: refetches at once if the last answer is older than everyMs, then every
// everyMs. The previous data stays on screen meanwhile.
export function usePolling<T>(
  key: string | null,
  fetcher: Fetcher<T, string>,
  everyMs: number,
  active: boolean,
  options: SWRConfiguration<T> = {}
) {
  const visible = usePageVisible();
  const on = active && visible;
  const onRef = useRef(on);
  onRef.current = on;
  const lastAt = useRef(0);
  useEffect(() => {
    if (!key) return;
    const set = users.get(key) ?? new Set();
    users.set(key, set.add(onRef));
    return () => {
      set.delete(onRef);
      if (!set.size && users.get(key) === set) users.delete(key);
    };
  }, [key]);

  const swr = useSWR<T>(key, fetcher, {
    dedupingInterval: 2000,
    errorRetryInterval: 15_000,
    ...options,
    refreshInterval: on ? everyMs : 0,
    refreshWhenHidden: false,
    // الفوكس مش بيعمل طلب (الظهور بيتعمل تحت) - focus never refetches (visibility is handled below)
    revalidateOnFocus: false,
    isPaused: () => !onRef.current && !anyActive(key),
    onSuccess: (data, k, config) => {
      lastAt.current = Date.now();
      options.onSuccess?.(data, k, config);
    },
  });

  const { mutate } = swr;
  // المفتاح جديد والصفحة ظاهرة = SWR نفسه بيبعت الطلب: من غير السطر ده كل طلب كان بيتبعت مرتين - a new key while on screen: SWR sends
  // the request itself; without this every request went out twice
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (key !== asked.current) {
      asked.current = key;
      if (on) {
        lastAt.current = Date.now();
        return;
      }
      lastAt.current = 0;
    }
    if (on && key && Date.now() - lastAt.current >= everyMs) mutate();
  }, [on, key, everyMs, mutate]);

  return swr;
}
