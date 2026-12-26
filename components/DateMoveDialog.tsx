"use client";

// 📅 تغيير تاريخ العملية (أي حد عنده صفحة مبيعات المناديب): زرار + نافذة. ضغطة على اليوم (النهارده · امبارح · أول امبارح ·
// يوم تاني) = فحص على السيرفر ونقل على طول (إلغاء + amend في ERPNext)، والقوايم بتتحدث
// Change an operation's date (anyone with the reps' sales page): a button + a dialog. One tap on the day = the server checks
// and moves it at once (cancel + amend in ERPNext), then every list refreshes
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { refreshAll } from "@/lib/refresh-bus";
import { useCanMoveDates } from "@/lib/share-context";
import PeriodChips, { dayOfPeriod, type Period } from "./PeriodChips";
import { shortDate } from "./DatePick";
import type { MoveResult } from "@/lib/date-move";

export type MoveTargetInput = { kind: "collection" | "expense"; id: number } | { kind: "invoice"; name: string } | { doctype: string; name: string };

type Answer = { result?: MoveResult; error?: string; crossMonth?: boolean };
async function post(body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch("/api/audit/move", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as Answer;
  return res.ok || out.result || out.error ? out : { error: res.status === 504 ? "ERPNext اتأخر — استنى دقيقة وحدّث الصفحة قبل ما تجرّب تاني" : `HTTP ${res.status}` };
}

// الزرار: لمستخدمين مبيعات المناديب (ومش في لينك مشاركة) - the button: the sales page's users (never on a share link)
export function DateMoveButton({ target, compact = false, className = "" }: { target: MoveTargetInput; compact?: boolean; className?: string }) {
  const can = useCanMoveDates();
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title="📅 تغيير تاريخ العملية (إلغاء + amend في ERPNext بالتاريخ الجديد)"
        aria-label="تغيير تاريخ العملية"
        className={`rounded-lg border border-sky-400/40 bg-sky-400/10 font-bold text-sky-200 whitespace-nowrap hover:bg-sky-400/20 ${compact ? "px-1.5 py-0.5 text-[12px]" : "px-2 py-1 text-[13px]"} ${className}`}
      >
        📅{compact ? "" : " تغيير التاريخ"}
      </button>
      {open && <DateMoveDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

// 👆 ضغطة واحدة: اختيار اليوم = النقل على طول. السيرفر بيفحص كل حاجة الأول، ولو فيه مانع مفيش حاجة بتتلغى والسبب بيبان
// One tap: picking the day moves it. The server checks everything first; if anything blocks, nothing is cancelled and the reason shows
export default function DateMoveDialog({ target, onClose }: { target: MoveTargetInput; onClose: () => void }) {
  const [period, setPeriod] = useState<Period | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askCross, setAskCross] = useState(false);
  const [result, setResult] = useState<MoveResult | null>(null);
  const done = !!result?.ok;

  // تمام = بتقفل لوحدها - success = it closes by itself
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(onClose, 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const move = async (p: Period, crossMonth = false) => {
    const date = dayOfPeriod(p);
    if (busy || done || !date) return;
    setPeriod(p);
    setBusy(true);
    setError(null);
    setAskCross(false);
    setResult(null);
    try {
      const out = await post({ action: "apply", ...target, date, crossMonth });
      if (out.result) setResult(out.result);
      if (out.crossMonth) setAskCross(true);
      else if (!out.result?.ok) setError(out.result?.error ?? out.error ?? "النقل مكملش");
      if (out.result) void refreshAll(); // القوايم والتقارير من غير كاش - lists and reports, skipping the caches
    } catch {
      setError("مفيش نت — استنى دقيقة وحدّث الصفحة قبل ما تجرّب تاني");
    } finally {
      setBusy(false);
    }
  };
  const day = period ? dayOfPeriod(period) : null;

  const body = (
    // الكليك مبيطلعش للسطر اللي تحت (كشف الخزنة بيفتح تفاصيل السطر) - clicks never reach the row below (the ledger opens row details)
    <div
      className="fixed inset-0 z-[260] grid place-items-center bg-black/70 p-3"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      dir="rtl"
    >
      <div className="flex max-h-full w-full max-w-2xl flex-col gap-3 overflow-auto rounded-2xl border border-cardBorder bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[20px] font-extrabold text-white">📅 تغيير تاريخ العملية</h3>
          <button type="button" disabled={busy} onClick={onClose} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-cardBorder disabled:opacity-40" aria-label="اقفل">
            <X className="h-5 w-5 text-gray-300" />
          </button>
        </div>
        <p className="text-[15px] text-gray-300">اضغط على اليوم الجديد وهتتنقل على طول (بنفس كل حاجة، وبتتسجل في سجل العمليات).</p>
        <fieldset disabled={busy || done} className="disabled:opacity-50 max-[639px]:[&_button]:min-h-[44px]">
          <PeriodChips value={period} onChange={(p) => void move(p)} ids={["today", "yesterday", "before", "day"]} size="lg" />
        </fieldset>
        {busy && <p className="text-[15px] font-bold text-brandOrange">⏳ بينقل لـ {day ? shortDate(day) : ""}… ثواني</p>}
        {askCross && period && (
          <div className="flex flex-col gap-2 rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[14px] text-statusAmber">
            <b>⚠️ اليوم ده في شهر تاني: العمولة وإجماليات الشهرين هيتغيروا.</b>
            <button type="button" onClick={() => void move(period, true)} className="h-11 self-start rounded-xl bg-brandOrange px-4 text-[15px] font-extrabold text-black">
              موافق، انقلها
            </button>
          </div>
        )}
        {error && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⛔ {error}</p>}
        {done && result && (
          <div className="flex flex-col gap-1 rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[15px] text-gray-100">
            <b className="text-statusGreen">✅ اتنقلت لـ {shortDate(result.preview.newDate)}</b>
            {result.preview.notes.map((n) => (
              <span key={n} className="text-[13px] text-gray-300">
                {n}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
