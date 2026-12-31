"use client";

// 📲 حالة فاتورة المصنع على الواتساب: ✅ اتبعت / ⏳ مستني / ❌ + «ابعت تاني». بتتحدث لوحدها وهي مستنية
// The factory invoice's WhatsApp state: sent / waiting / failed + "send again". It refreshes itself while waiting
import { useCallback, useEffect, useState } from "react";
import { waText, type InvoiceWa, type WaAgent, type WaState } from "@/lib/factory-wa-types";
import { repFetch } from "./api";

export const WA_LOOK: Record<WaState, string> = {
  sent: "border-statusGreen/60 text-statusGreen",
  waiting: "border-statusAmber/60 text-statusAmber",
  failed: "border-statusRed/60 text-statusRed",
  dropped: "border-cardBorder text-gray-400",
};
const URL = "/api/rep/invoice-wa";
export const sendInvoiceWa = (name: string) => repFetch(URL, { json: { name } });

// fresh = لسه متحفظة حالا (صفها بيتكتب في الخلفية)، old = من السجل: مفيش صف = ممكن تتبعت دلوقتي
// fresh = saved this second (its row is written in the background); old = from the log: no row = it can be sent now
export default function InvoiceWaLine({ invoice, fresh = false, old = false }: { invoice: string; fresh?: boolean; old?: boolean }) {
  const [data, setData] = useState<{ wa: InvoiceWa | null; agent: WaAgent } | null>(null);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      repFetch<{ wa: InvoiceWa | null; agent: WaAgent }>(`${URL}?name=${encodeURIComponent(invoice)}`)
        .then(setData)
        .catch(() => undefined)
        .finally(() => setTries((t) => t + 1)),
    [invoice]
  );
  useEffect(() => {
    void load();
  }, [load]);
  const wa = data?.wa ?? null;
  const again = wa?.state === "waiting" || (!wa && fresh && tries < 5);
  useEffect(() => {
    if (!again || !tries) return;
    const id = setTimeout(load, tries < 6 ? 3_000 : tries < 30 ? 10_000 : 60_000);
    return () => clearTimeout(id);
  }, [again, tries, load]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendInvoiceWa(invoice);
      setTries(1);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ما اتبعتتش — جرب تاني");
    } finally {
      setBusy(false);
    }
  };
  if (!data || (!wa && !old && !again)) return null;
  const why = !wa ? null : wa.state === "waiting" && !wa.cancelled && data.agent !== "on" ? (data.agent === "old" ? "برنامج الواتساب القديم مبيعرفش يبعت صور — لازم برنامج إرسال الفواتير" : "برنامج إرسال الفواتير مقفول أو الواتساب مفصول على كمبيوتر الـ IT — هتتبعت أول ما يرجع") : wa.error;
  return (
    <div data-wa-line={wa?.state ?? "none"} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-background/50 px-3 py-2 text-[15px] font-bold ${wa ? WA_LOOK[wa.state] : "border-cardBorder text-gray-300"}`}>
      <span className="min-w-0 flex-1 break-words">
        📲 {wa ? waText(wa) : again ? "⏳ بتتجهز…" : "ما اتبعتتش على الواتساب"}
        {wa && wa.groups.length > 0 && <span className="font-semibold text-gray-300"> — {wa.groups.join(" + ")}</span>}
        {(error ?? why) && <span className={`block text-[13px] font-semibold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ?? why}</span>}
      </span>
      {(wa?.state === "failed" || (!wa && old)) && (
        <button type="button" data-wa-again disabled={busy} onClick={send} className="min-h-11 rounded-xl border border-brandOrange bg-brandOrange/15 px-4 font-extrabold text-brandOrange disabled:opacity-50">
          {busy ? "بيبعت…" : wa ? "🔁 ابعت تاني" : "📲 ابعتها"}
        </button>
      )}
    </div>
  );
}
