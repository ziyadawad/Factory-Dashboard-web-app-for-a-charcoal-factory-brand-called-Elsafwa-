"use client";

// ⚖️ وزن الشيكارة لكل صنف: الخشب بيتكتب، وشكاير الفحم للعرض بس - each item's sack weight: the wood is editable, charcoal sacks are shown only
import { useState } from "react";
import { usePolling } from "@/lib/usePolling";
import type { SackWeight } from "@/lib/sack-weights";
import { btnMain, card, errorText, field, getJson, postJson } from "./ui";

const API = "/api/control/retail";
export default function SackWeights({ admin }: { admin: boolean }) {
  const { data, error, mutate } = usePolling<SackWeight[]>(`${API}?weights=1`, getJson, 300_000, true);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (w: SackWeight, kg: number) => {
    setNote(null);
    try {
      await postJson(API, { confirm: true, weight: { code: w.code, kg } });
      await mutate();
      setNote({ ok: true, text: `✅ ${w.name}: الشيكارة ${kg} كيلو` });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    }
  };
  return (
    <section data-sack-weights className={`${card} flex flex-col gap-2 self-start p-4`}>
      <h2 className="text-[18px] font-extrabold text-white">⚖️ وزن الشيكارة</h2>
      <p className="text-[14px] text-gray-400">الخشب: من غير وزن مش بيتباع بالشيكارة. شكاير الفحم وزنها من وحدتها في ERPNext.</p>
      {note && <p role="status" className={`text-[15px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.text}</p>}
      {!data && <p className={`text-[15px] ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>}
      {data?.filter((w) => !w.fixed).map((w) => <Row key={`${w.code}${w.kg}`} w={w} admin={admin} onSave={(kg) => save(w, kg)} />)}
      {data && (
        <details>
          <summary className="min-h-[44px] cursor-pointer py-2.5 text-[15px] font-bold text-gray-300">🛍️ شكاير الفحم والضرس ({data.filter((w) => w.fixed).length})</summary>
          {data.filter((w) => w.fixed).map((w) => (
            <p key={w.code} className="flex justify-between gap-2 border-t border-cardBorder/50 py-1.5 text-[15px] text-gray-200"><span className="min-w-0 break-words">{w.name}</span><span className="shrink-0"><b className="font-numbers text-white">{w.kg ?? "؟"}</b> كيلو</span></p>
          ))}
        </details>
      )}
    </section>
  );
}
function Row({ w, admin, onSave }: { w: SackWeight; admin: boolean; onSave: (kg: number) => Promise<void> }) {
  const [v, setV] = useState(w.kg ? String(w.kg) : "");
  const [busy, setBusy] = useState(false);
  const n = Number(v);
  const ok = n > 0 && n <= 200;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5">
      <span className="min-w-0 flex-1 text-[15px] font-bold text-gray-100">{w.name}</span>
      {admin ? <input value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))} inputMode="decimal" dir="ltr" placeholder="؟" aria-label={`وزن شيكارة ${w.name}`} className={`${field} w-24 text-center font-numbers`} /> : <b className="font-numbers text-white">{w.kg ?? "لسه"}</b>}
      <span className="text-[14px] text-gray-400">كيلو</span>
      {admin && v !== "" && n !== w.kg && <button type="button" disabled={!ok || busy} onClick={() => { setBusy(true); void onSave(n).finally(() => setBusy(false)); }} className={btnMain}>{busy ? "…" : "احفظ"}</button>}
    </div>
  );
}
