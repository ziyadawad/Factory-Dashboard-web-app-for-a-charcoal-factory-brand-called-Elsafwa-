"use client";

// 🖨️ طباعة إيصال من الداشبورد (فاتورة / تحصيل / صرف): نفس إيصال التطبيق ("نسخة")، معاينة 58/80 مم، طباعة من المتصفح أو
// طابعة بلوتوث لو متوصلة (Chrome). url = مسار الـ API اللي بيرجّع { receipt }
// Print a receipt from the dashboard (invoice / collection / expense): the app's receipt ("copy"), a 58/80mm preview,
// browser print or a Bluetooth printer if connected (Chrome). url = the API path returning { receipt }
import { useState } from "react";
import { ReceiptSheet } from "./rep/Printing";
import type { RepReceipt } from "@/lib/rep-types";

export function ReceiptPrintButton({ url, className = "", label = "🖨️ طباعة" }: { url: string; className?: string; label?: string }) {
  const [receipt, setReceipt] = useState<RepReceipt | null>(null);
  const [state, setState] = useState<string | null>(null);
  const open = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setState("…");
    try {
      const res = await fetch(url, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.receipt) throw new Error(body.error ?? `HTTP ${res.status}`);
      setReceipt(body.receipt);
      setState(null);
    } catch (err) {
      setState(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <>
      <button type="button" disabled={state === "…"} onClick={open} className={className} title={state && state !== "…" ? state : "طباعة الإيصال"}>
        {state === "…" ? "…" : label}
      </button>
      {state && state !== "…" && <span className="block text-[12px] text-statusRed">{state}</span>}
      {receipt && (
        <div className="fixed inset-0 below-hdr z-[70]" onClick={(e) => e.stopPropagation()}>
          <ReceiptSheet receipt={receipt} autoPrint={false} browserPrint onClose={() => setReceipt(null)} onSettings={() => setReceipt(null)} />
        </div>
      )}
    </>
  );
}
