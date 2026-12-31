"use client";

// 📅 تغيير تاريخ العملية (أي حد عنده صفحة مبيعات المناديب): زرار + نافذة. ضغطة على اليوم (النهارده · امبارح · أول امبارح ·
// يوم تاني) = فحص على السيرفر ونقل على طول (إلغاء + amend في ERPNext)، والقوايم بتتحدث
// Change an operation's date (anyone with the reps' sales page): a button + a dialog. One tap on the day = the server checks
// and moves it at once (cancel + amend in ERPNext), then every list refreshes
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { holdRefresh, refreshAll } from "@/lib/refresh-bus";
import { useCanMoveDates } from "@/lib/share-context";
import PeriodChips, { dayOfPeriod, type Period } from "./PeriodChips";
import { shortDate } from "./DatePick";
import type { MoveResult } from "@/lib/date-move";

export type MoveTargetInput = { kind: "collection"; id: number } | { kind: "invoice"; name: string } | { doctype: string; name: string };

type Answer = { result?: MoveResult; error?: string; crossMonth?: boolean };
async function post(body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch("/api/audit/move", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as Answer;
  return res.ok || out.result || out.error ? out : { error: res.status === 504 ? "ERPNext اتأخر — استنى دقيقتين وحدّث؛ لو ظهر «⚠️ وقفت في النص» فوق افتحه واضغط «رجّعها»" : `HTTP ${res.status}` };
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

// 👆 ضغطة واحدة: اختيار اليوم = النقل على طول. السيرفر بيفحص كل حاجة الأول، ولو فيه مانع مفيش حاجة بتتلغى والسبب بيبان.
// many = كذا عملية مع بعض: واحدة ورا التانية، واللي متنقلش بيبان بسببه والباقي بيكمل (الضغطة التانية بتعيد اللي فاضل بس)
// One tap: picking the day moves it. The server checks everything first; if anything blocks, nothing is cancelled and the reason
// shows. many = several operations: one after another; one that can't move shows why and the rest go on (tapping again retries
// only what is left)
export type MoveItem = { target: MoveTargetInput; label: string };
export default function DateMoveDialog({ target, many, onClose }: { target?: MoveTargetInput; many?: MoveItem[]; onClose: () => void }) {
  // نسخة ثابتة: القوايم بتتحدث وإحنا شغالين - a fixed copy: the lists refresh while we work
  const [items] = useState<MoveItem[]>(() => many ?? (target ? [{ target, label: "" }] : []));
  const [period, setPeriod] = useState<Period | null>(null);
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState<number[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [askCross, setAskCross] = useState(false);
  const done = moved.length === items.length;
  const several = items.length > 1;

  // تمام = بتقفل لوحدها - success = it closes by itself
  useEffect(() => {
    if (!done || busy) return;
    const t = setTimeout(onClose, 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, busy]);

  const move = async (p: Period, crossMonth = false) => {
    const date = dayOfPeriod(p);
    if (busy || done || !date) return;
    setPeriod(p);
    setBusy(true);
    setErrors([]);
    setAskCross(false);
    let any = false;
    const release = holdRefresh();
    try {
      for (let i = 0; i < items.length; i++) {
        if (moved.includes(i)) continue;
        const { target: one, label } = items[i];
        const say = (m: string) => setErrors((x) => [...x, label ? `${label}: ${m}` : m]);
        let out: Answer;
        try {
          out = await post({ action: "apply", ...one, date, crossMonth });
        } catch {
          any = true; // ممكن يكون اتنقل والرد ضاع - it may have moved and the answer got lost
          say("مفيش نت — استنى دقيقة وحدّث الصفحة قبل ما تجرّب تاني");
          break;
        }
        if (out.crossMonth) {
          setAskCross(true);
          break;
        }
        if (out.result) any = true;
        if (out.result?.ok) {
          setMoved((x) => [...x, i]);
          setNotes((x) => [...x, ...out.result!.preview.notes]);
        } else say(out.result?.error ?? out.error ?? "النقل مكملش");
      }
    } finally {
      setBusy(false);
      release();
      if (any) void refreshAll(); // القوايم والتقارير من غير كاش - lists and reports, skipping the caches
    }
  };
  const day = period ? dayOfPeriod(period) : null;

  // Esc بيقفل النافذة دي بس، ومش وإحنا بننقل - Esc closes only this dialog, and not while moving
  const esc = useRef(() => {});
  esc.current = () => !busy && onClose();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      esc.current();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const body = (
    // الكليك مبيطلعش للسطر اللي تحت (كشف الخزنة بيفتح تفاصيل السطر) - clicks never reach the row below (the ledger opens row details)
    <div
      data-date-move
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
          <h3 className="text-[20px] font-extrabold text-white">📅 {several ? `تغيير تاريخ ${items.length} عمليات` : "تغيير تاريخ العملية"}</h3>
          <button type="button" disabled={busy} onClick={onClose} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-cardBorder disabled:opacity-40" aria-label="اقفل">
            <X className="h-5 w-5 text-gray-300" />
          </button>
        </div>
        <p className="text-[15px] text-gray-300">اضغط على اليوم الجديد وهتتنقل على طول (بنفس كل حاجة، وبتتسجل في سجل العمليات).</p>
        {several && (
          <ul className="flex flex-col gap-0.5 text-[15px] text-gray-200">
            {items.map((x, i) => (
              <li key={i}>
                {moved.includes(i) ? "✅" : "•"} {x.label}
              </li>
            ))}
          </ul>
        )}
        <fieldset disabled={busy || done} className="disabled:opacity-50 max-[639px]:[&_button]:min-h-[44px]">
          <PeriodChips value={period} onChange={(p) => void move(p)} ids={["today", "yesterday", "before", "day"]} size="lg" />
        </fieldset>
        {busy && (
          <p className="text-[15px] font-bold text-brandOrange">
            ⏳ بينقل لـ {day ? shortDate(day) : ""}… {several ? `(${moved.length} من ${items.length})` : "ثواني"}
          </p>
        )}
        {askCross && period && (
          <div className="flex flex-col gap-2 rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[14px] text-statusAmber">
            <b>⚠️ اليوم ده في شهر تاني: العمولة وإجماليات الشهرين هيتغيروا.</b>
            <button type="button" onClick={() => void move(period, true)} className="h-11 self-start rounded-xl bg-brandOrange px-4 text-[15px] font-extrabold text-black">
              موافق، {several ? "انقلهم" : "انقلها"}
            </button>
          </div>
        )}
        {errors.map((e, i) => (
          <p key={i} className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">
            ⛔ {e}
          </p>
        ))}
        {done && day && (
          <div className="flex flex-col gap-1 rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[15px] text-gray-100">
            <b className="text-statusGreen">
              ✅ {several ? "اتنقلوا كلهم" : "اتنقلت"} لـ {shortDate(day)}
            </b>
            {notes.map((n, i) => (
              <span key={i} className="text-[13px] text-gray-300">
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
