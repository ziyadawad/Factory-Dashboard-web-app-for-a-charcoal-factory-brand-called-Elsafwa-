"use client";
import { useEffect, useState } from "react";

// 📡 «مفيش إنترنت»: شريط فوق لما النت يقطع (مفيش كتابة وإحنا أوفلاين — كل حاجة بتتسجل على السيرفر بس)
// "No internet": a top banner while offline (no offline writes — everything is recorded on the server only)
export default function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[100] bg-statusRed px-3 py-2 text-center text-[15px] font-extrabold text-white shadow-lg" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
      📡 مفيش إنترنت — مفيش حاجة بتتسجل لحد ما النت يرجع
    </div>
  );
}
