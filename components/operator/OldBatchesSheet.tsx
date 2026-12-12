"use client";

// "طرحات قديمة": اختار يوم ← طرحاته ← اضغط على طرحة عشان تشوفها وتعدّلها
// "طرحات قديمة": pick a day → its batches → tap one to see and edit it
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { usePolling } from "@/lib/usePolling";
import { BatchMember, groupBatches } from "@/lib/batches";
import { OperatorExit, OperatorOptions } from "@/lib/types";
import BatchCard, { kgText } from "./BatchCard";
import BatchEditSheet from "./BatchEditSheet";

const RULES = { windowMinutes: dashboardConfig.production.batchWindowMinutes, maxTrolleys: dashboardConfig.production.maxTrolleysPerBatch };
const member = (e: OperatorExit): BatchMember => ({
  id: e.name, date: e.date, time: e.time, kiln: e.kiln, room: e.room, type: e.type, trolley: e.trolley, kg: e.netKg, batchId: e.batchId, batchSize: e.batchSize,
});
const cairoDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(at));
const shiftDay = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function fetcher(url: string): Promise<{ exits: OperatorExit[] }> {
  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 401) {
    window.location.reload();
    throw new Error("login required");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export default function OldBatchesSheet({ options, onClose, onSaved }: { options: OperatorOptions; onClose: () => void; onSaved: () => void }) {
  const today = cairoDay(Date.now());
  const [day, setDay] = useState(() => shiftDay(today, -1));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const data = usePolling<{ exits: OperatorExit[] }>(`/api/operator/today?date=${day}`, fetcher, 5 * 60_000, true);
  const exits = useMemo(() => data.data?.exits ?? [], [data.data]);
  const batches = useMemo(() => groupBatches(exits.map(member), RULES), [exits]);
  const manual = new Set(exits.filter((e) => e.manual).map((e) => e.name));
  const opened = batches.find((b) => b.key === openKey) ?? null;
  const net = exits.reduce((s, e) => s + (e.netKg ?? 0), 0);

  return (
    <div className="fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-background" role="dialog" aria-modal="true" aria-label="طرحات قديمة">
      <div className="relative mx-auto flex min-h-full w-full max-w-[560px] flex-col gap-5 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <div className="h-12 w-12" />
          <h2 className="text-[22px] font-extrabold text-white">📅 طرحات قديمة</h2>
          <button type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cardBorder bg-card text-gray-200" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>

        {/* اليوم: قبل / التاريخ / بعد - the day: previous / date / next */}
        <div className="grid grid-cols-[56px_1fr_56px] gap-2">
          <button type="button" onClick={() => setDay((d) => shiftDay(d, -1))} className="flex h-[56px] items-center justify-center rounded-2xl border border-cardBorder bg-card text-gray-200" aria-label="اليوم اللي قبله">
            <ChevronRight size={26} />
          </button>
          <input
            type="date"
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="h-[56px] rounded-2xl border border-cardBorder bg-card px-3 text-center font-numbers text-[19px] font-bold text-white outline-none focus:border-brandOrange"
          />
          <button
            type="button"
            disabled={day >= today}
            onClick={() => setDay((d) => shiftDay(d, 1))}
            className="flex h-[56px] items-center justify-center rounded-2xl border border-cardBorder bg-card text-gray-200 disabled:opacity-30"
            aria-label="اليوم اللي بعده"
          >
            <ChevronLeft size={26} />
          </button>
        </div>

        {exits.length > 0 && (
          <p className="text-center text-[15px] text-gray-400">
            <b className="font-numbers text-gray-200">{batches.length}</b> طرحة · <b className="font-numbers text-gray-200">{exits.length}</b> ترول ·{" "}
            <b className="font-numbers text-gray-200">{kgText(Math.round(net))}</b> كجم
          </p>
        )}
        {!data.data && !data.error && <Loader2 size={28} className="mx-auto animate-spin text-gray-500" />}
        {data.error && !data.data && <p className="text-center text-[15px] text-statusRed">ERPNext مش بيرد — بنحاول تاني…</p>}
        {data.data && exits.length === 0 && (
          <p className="rounded-2xl border border-dashed border-cardBorder px-5 py-5 text-center text-[16px] text-gray-500">مفيش طرحات في اليوم ده</p>
        )}
        <div className="flex flex-col gap-2.5">
          {batches.map((b) => (
            <BatchCard key={b.key} batch={b} manual={manual} onOpen={() => setOpenKey(b.key)} />
          ))}
        </div>
      </div>

      {opened && (
        <BatchEditSheet
          batch={opened}
          exits={opened.trolleys.map((t) => exits.find((e) => e.name === t.id)!).filter(Boolean)}
          options={options}
          onClose={() => setOpenKey(null)}
          onSaved={() => {
            data.mutate();
            onSaved();
          }}
        />
      )}
    </div>
  );
}
