"use client";

// 🚫 نقل من خط مندوب لعملاء المصنع من الداشبورد: السبب إجباري. عليه مديونية: الأدمن بيأكد وهو شايف المبلغ، وغيره بيبعت طلب
// Moving off a rep's route to the factory customers from the dashboard: a reason is required. With a debt: an admin confirms
// seeing the amount, anyone else sends a request
import { useState } from "react";
import { OPEN_DEBT, REMOVE_REASONS, type RemoveReason } from "@/lib/customer-changes-types";
import type { CustomerRow } from "@/lib/customer-types";
import { formatNumber } from "@/lib/format";

export type FactoryReason = { reason: RemoveReason; note: string };
export default function ToFactoryDialog({ rows, admin, onDone }: { rows: CustomerRow[]; admin: boolean; onDone: (r: FactoryReason | null) => void }) {
  const [reason, setReason] = useState<RemoveReason | null>(null);
  const [note, setNote] = useState("");
  const owing = rows.filter((r) => r.debt > OPEN_DEBT);
  const debt = owing.reduce((s, r) => s + r.debt, 0);
  const ready = !!reason && (reason !== "other" || note.trim().length >= 2);
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-3" onClick={() => onDone(null)} role="dialog" aria-modal="true" aria-label="نقل لعملاء المصنع">
      <form className="flex max-h-full w-[min(520px,calc(96*var(--vw,1vw)))] flex-col gap-3 overflow-y-auto rounded-2xl border border-cardBorder bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()} onSubmit={(e) => (e.preventDefault(), ready && onDone({ reason: reason!, note: note.trim() }))}>
        <h2 className="text-[20px] font-extrabold text-white">🏭 {rows.length === 1 ? `تنقل «${rows[0].name}»` : `تنقل ${formatNumber(rows.length)} عميل`} لعملاء المصنع؟</h2>
        <p className="text-[15px] text-gray-300">{rows.length === 1 ? "هيخرج من خط المندوب على طول، وفواتيره القديمة زي ما هي." : "هيخرجوا من خط المندوب على طول، وفواتيرهم القديمة زي ما هي."}</p>
        {owing.length > 0 && (
          <p className="rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2.5 text-[15px] font-bold text-statusAmber">
            {rows.length === 1 ? "عليه" : `${formatNumber(owing.length)} منهم عليهم`} <b className="font-numbers">{formatNumber(Math.round(debt))}</b> ج.م مديونية — {admin ? (rows.length === 1 ? "موافقتك هنا بتنقله على طول" : "موافقتك هنا بتنقلهم على طول") : rows.length === 1 ? "الطلب هيروح للأدمن، وهيفضل على الخط لحد ما يوافق" : "طلباتهم هتروح للأدمن، وهيفضلوا على الخط لحد ما يوافق"}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {REMOVE_REASONS.map((r) => (
            <button key={r.id} type="button" aria-pressed={reason === r.id} onClick={() => setReason(r.id)} className={`min-h-[44px] rounded-xl border px-2 text-[15px] font-bold ${reason === r.id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-200"}`}>{r.label}</button>
          ))}
        </div>
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={reason === "other" ? "اكتب السبب" : "ملاحظة (اختياري)"} aria-label="ملاحظة" className="h-11 rounded-xl border border-cardBorder bg-background px-3 text-[16px] text-white outline-none focus:border-brandOrange" />
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" disabled={!ready} className="h-11 rounded-xl bg-statusRed text-[16px] font-extrabold text-white disabled:opacity-45">🚫 انقل لعملاء المصنع</button>
          <button type="button" onClick={() => onDone(null)} className="h-11 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">رجوع</button>
        </div>
      </form>
    </div>
  );
}
