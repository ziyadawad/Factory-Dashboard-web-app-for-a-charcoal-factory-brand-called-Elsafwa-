"use client";

import { useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";

// التحميل فشل: السبب بالعربي وزرار "حاول تاني" (بدل التحميل اللي مبيخلصش) - loading failed: the reason and a retry button
export default function LoadError({ title, reason, onRetry }: { title: string; reason?: string; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-6 text-center">
      <WifiOff size={40} className="text-statusRed" />
      <p className="text-[20px] font-extrabold text-white">{title}</p>
      {reason && <p className="text-[16px] text-gray-400">{reason}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          onRetry()
            .catch(() => {})
            .finally(() => setBusy(false));
        }}
        className="flex items-center gap-2 rounded-xl border border-brandOrange/60 bg-brandOrange/15 px-5 py-2 text-[17px] font-extrabold text-brandOrange hover:bg-brandOrange/25 disabled:opacity-60"
      >
        <RefreshCw size={18} className={busy ? "animate-spin" : ""} />
        {busy ? "بيحاول تاني…" : "حاول تاني"}
      </button>
    </div>
  );
}
