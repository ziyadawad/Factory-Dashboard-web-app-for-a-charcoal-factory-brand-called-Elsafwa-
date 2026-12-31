"use client";

// ⚠️ عمليات وقفت في النص (مستند اتلغى والبديل ما اتعملش): زرار أحمر في الهيدر للأدمن بس، وكل واحدة بتترجع بضغطة وتأكيد.
// مفيش حاجة بترجع لوحدها أبدا
// Operations left half-way (a document cancelled, its replacement not made): a red header button for the admins only; each one is
// restored with a press and a confirmation. Nothing ever comes back on its own
import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { usePolling } from "@/lib/usePolling";
import { refreshAll } from "@/lib/refresh-bus";
import type { HalfDone as Half } from "@/lib/erp-amend-safe";
import { getJson, Modal, postJson, when } from "./control/ui";

const API = "/api/control/half-done";
const STATE = { live: "✅ سليم", replaced: "✅ بقى", cancelled: "❌ ملغي ومفيش بديل", unknown: "❔ ERPNext ما ردش" };

export default function HalfDone({ active }: { active: boolean }) {
  const { data, mutate } = usePolling<{ items: Half[] }>(active ? API : null, getJson, 60_000, active, { keepPreviousData: true, revalidateOnFocus: true });
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const close = useCallback(() => (setOpen(false), setAsk(null), setMsg(null)), []);
  const items = data?.items ?? [];
  if (!active || (!items.length && !open)) return null;
  const restore = async (key: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const out = await postJson<{ made: { old: string; name: string }[] }>(API, { key });
      setMsg({ ok: true, text: out.made.length ? `✅ رجعت: ${out.made.map((m) => m.name).join("، ")}` : "✅ كل المستندات سليمة — العملية اتقفلت" });
      void refreshAll();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      setAsk(null);
      void mutate();
    }
  };
  return (
    <>
      <button type="button" data-half-done onClick={() => setOpen(true)} title="عمليات وقفت في النص ومحتاجة ترجع" className="relative whitespace-nowrap rounded-xl border border-statusRed bg-statusRed/20 px-3 py-1.5 text-sm font-extrabold text-white max-[1023px]:min-h-[44px]">
        ⚠️ <span className="font-numbers">{items.length}</span>
        <span className="hdr-long"> وقفت في النص</span>
      </button>
      {open &&
        createPortal(
          <Modal title="⚠️ عمليات وقفت في النص" onClose={close}>
            <div className="flex flex-col gap-3">
              {msg && <p className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${msg.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>{msg.text}</p>}
              {!items.length && <p className="py-4 text-center text-gray-400">مفيش حاجة واقفة ✅</p>}
              {items.map((h) => (
                <div key={h.key} data-half={h.key} className="flex flex-col gap-2 rounded-xl border border-statusRed/50 bg-statusRed/5 p-3">
                  <p className="text-[16px] font-extrabold text-white">{h.what}</p>
                  <p className="text-[14px] text-gray-400">
                    {h.by && <>👤 {h.by} · </>}
                    {when(h.at)}
                  </p>
                  <ul className="flex flex-col gap-1">
                    {h.docs.map((d) => (
                      <li key={d.name} className="flex flex-wrap items-center gap-x-2 text-[14px] text-gray-200">
                        <b dir="ltr" className="font-numbers">{d.name}</b>
                        <span className={d.state === "cancelled" ? "font-bold text-statusRed" : "text-gray-300"}>{STATE[d.state]}</span>
                        {d.state === "replaced" && <b dir="ltr" className="font-numbers">{d.now}</b>}
                      </li>
                    ))}
                  </ul>
                  {ask === h.key ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-full text-[14px] font-bold text-statusAmber">اللي ملغي من غير بديل هيرجع في ERPNext زي ما كان (submit). متأكد؟</span>
                      <button type="button" data-half-yes disabled={busy} onClick={() => restore(h.key)} className="min-h-[44px] flex-1 rounded-xl bg-brandOrange px-4 text-[16px] font-extrabold text-white disabled:opacity-40">
                        {busy ? "جاري الترجيع…" : "أيوه، رجّعها"}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setAsk(null)} className="min-h-[44px] rounded-xl border border-cardBorder px-4 text-[16px] font-bold text-gray-300">
                        لأ
                      </button>
                    </div>
                  ) : (
                    <button type="button" data-half-restore disabled={busy} onClick={() => setAsk(h.key)} className="min-h-[44px] rounded-xl border border-brandOrange bg-brandOrange/15 px-4 text-[16px] font-extrabold text-white disabled:opacity-40">
                      ↩️ رجّعها
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Modal>,
          document.body
        )}
    </>
  );
}
