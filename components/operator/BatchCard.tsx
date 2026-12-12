"use client";

// كارت طرحة في "طرحات النهارده" و"طرحات قديمة": سطر للطرحة وتحته الترولات، والضغط بيفتح تفاصيلها (والتعديل)
// A batch card in "طرحات النهارده" and "طرحات قديمة": one row for the batch and its trolleys; tapping opens its details (and editing)
import { ChevronLeft } from "lucide-react";
import { formatTime12 } from "@/lib/format";
import { Batch, BatchMember, progressText } from "@/lib/batches";
import { TypeBadge } from "../TypeBadge";

export const kgText = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));

export default function BatchCard({ batch: b, manual, onOpen }: { batch: Batch<BatchMember>; manual: Set<string>; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 px-4 py-3 text-start transition-colors active:bg-card"
      aria-label={`تفاصيل طرحة ${b.kiln}`}
    >
      <div className="flex w-full items-center gap-4">
        <span className="font-numbers text-[18px] font-bold text-gray-300">{formatTime12(b.time)}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[17px] font-bold text-white">
            {b.kiln}
            {b.room && <span className="text-[14px] font-semibold text-gray-400">غ {b.room}</span>}
            <TypeBadge label={b.type} iconSize={20} className="text-[15px] font-bold" />
          </p>
          <span
            className={`mt-0.5 inline-block rounded-full px-2 text-[13px] font-bold ${b.complete ? "bg-white/10 text-gray-300" : "bg-statusAmber/15 text-statusAmber"}`}
          >
            {b.complete ? `${b.count} ترول` : progressText(b)}
          </span>
        </div>
        <p className="text-end">
          <span className="block font-numbers text-[24px] font-extrabold text-statusGreen">{kgText(b.weighed > 0 ? b.kg : null)}</span>
          <span className="text-[12px] text-gray-500">كجم صافي</span>
        </p>
        <ChevronLeft size={20} className="shrink-0 text-gray-500" aria-hidden />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {b.trolleys.map((t, i) => (
          <span key={t.id} className="rounded-lg bg-white/[0.06] px-2 py-0.5 text-[14px] text-gray-300">
            ترول {t.trolley || i + 1}: <b className="font-numbers text-gray-100">{kgText(t.kg)}</b>
            {manual.has(t.id) && <span className="ms-1 text-[12px] font-bold text-statusAmber">يدوي</span>}
          </span>
        ))}
      </div>
    </button>
  );
}
