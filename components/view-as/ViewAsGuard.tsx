"use client";

// 👁️ حوالين كل صفحة: في المعاينة بيركّب منع الكتابة (والرسالة) وبيرجّع الصفحة جوه إطار /view-as لو اتفتحت لوحدها. من غير
// معاينة = مبيعملش حاجة غير إنه يحدّث التاب لو المعاينة بدأت أو خلصت في تاب تاني
// Around every page: in a preview it installs the write block (and its message) and puts a page opened on its own back into
// the /view-as frame. Without a preview it only reloads the tab when a preview starts or ends in another one
import { useEffect, useState, type ReactNode } from "react";
import { VIEW_AS_BLOCKED, VIEW_AS_PAGE } from "@/lib/view-as";
import { BLOCKED_EVENT, installPreview, TABS_KEY } from "@/lib/view-as-client";

export default function ViewAsGuard({ start, children }: { start: number | null; children: ReactNode }) {
  if (start) installPreview(start);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (start) {
      if (window.self === window.top) window.location.replace(`${VIEW_AS_PAGE}?to=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      const show = () => setShown(Date.now());
      window.addEventListener(BLOCKED_EVENT, show);
      return () => window.removeEventListener(BLOCKED_EVENT, show);
    }
    const onStorage = (e: StorageEvent) => e.key === TABS_KEY && window.self === window.top && window.location.reload();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [start]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(0), 3500);
    return () => clearTimeout(timer);
  }, [shown]);
  return (
    <>
      {children}
      {shown > 0 && (
        <div key={shown} role="alert" dir="rtl" className="pointer-events-none fixed inset-x-0 top-4 z-[10000] flex justify-center px-4">
          <span className="rounded-2xl border-2 border-black bg-amber-400 px-5 py-3 text-center text-[18px] font-extrabold text-black shadow-2xl">👁️ {VIEW_AS_BLOCKED}</span>
        </div>
      )}
    </>
  );
}
