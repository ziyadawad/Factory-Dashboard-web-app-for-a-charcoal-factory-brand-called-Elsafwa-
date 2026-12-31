"use client";

// ✏️ كروت الحضور ليوم معيّن + تغيير الحالة بضغطة على الاسم. النهارده من بيانات الداشبورد، واليوم اللي فات بطلب لوحده
// The attendance cards of a day + one-tap status changes on a name. Today comes from the dashboard's data, a past day from its own request
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { MARK_STATES, markName, markText, STATUS_API, UNDO_MS, withMark, type ManualMark, type MarkState } from "@/lib/attendance-marks";
import { useViewer } from "@/lib/share-context";
import type { Attendance, AttendanceGroup, AttendancePerson } from "@/lib/types";
import { btnPlain, errorText, field, getJson, postJson } from "../control/ui";
import { arabicDate, cairoToday, DateButton } from "../DatePick";

const everyone = (a: Attendance): AttendanceGroup[] => [a.management, ...Object.values(a.workers.productionFactory.groups), a.workers.packing, a.workers.daily, a.drivers, a.reps, a.guards, a.outside];
const stateOf = (p: AttendancePerson): MarkState => (p.half ? "half" : p.quarter ? "quarter" : p.status);
type Done = { id: string; day: string; until: number };

export default function AttendanceDay({ live, enabled, active, onReload, onProfile, onOverlayChange, children }: {
  live: Attendance;
  enabled: boolean; // لينك مشاركة = كروت النهارده بس - a share link: today's cards only
  active: boolean;
  onReload: () => Promise<unknown>;
  onProfile: (id: string) => void;
  onOverlayChange: (open: boolean) => void;
  children: (attendance: Attendance, onPerson: ((id: string) => void) | undefined, dayButton: ReactNode) => ReactNode;
}) {
  const viewer = useViewer();
  const canEdit = enabled && viewer.can.attendance_edit === true;
  const today = cairoToday();
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  const past = useSWR<{ attendance: Attendance }>(picked ? `${STATUS_API}?day=${picked}` : null, getJson, { revalidateOnFocus: false, keepPreviousData: false });
  const [marks, setMarks] = useState<Record<string, ManualMark>>({}); // `${day}|${id}` لحد ما السيرفر يرد - until the server's data has it
  const [open, setOpen] = useState<{ id: string; at: DOMRect } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tapped = useRef<DOMRect | null>(null);
  useEffect(() => onOverlayChange(open !== null), [open, onOverlayChange]);
  useEffect(() => {
    if (!active) setOpen(null);
  }, [active]);

  const base = picked ? past.data?.attendance : live;
  const shown = base && Object.entries(marks).reduce((a, [key, m]) => (key.startsWith(`${day}|`) ? withMark(a, key.slice(day.length + 1), m) : a), base);
  const person = open && shown ? everyone(shown).flatMap((g) => g.people).find((p) => p.id === open.id) : undefined;
  const reload = useCallback(() => (picked ? past.mutate() : onReload()), [picked, past, onReload]);
  const run = async (id: string, optimistic: ManualMark, body: Record<string, unknown>, after: (mark: ManualMark | null) => void) => {
    const key = `${day}|${id}`;
    const drop = () => setMarks((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== key)));
    setBusy(id);
    setError(null);
    setMarks((m) => ({ ...m, [key]: optimistic }));
    try {
      const { mark } = await postJson<{ ok: true; mark: ManualMark | null }>(STATUS_API, { id, day, ...body });
      if (mark) setMarks((m) => ({ ...m, [key]: mark }));
      after(mark);
      setBusy(null);
      await Promise.resolve(reload()).catch(() => undefined);
      drop();
    } catch (e) {
      drop();
      setBusy(null);
      setError(errorText(e));
      void reload();
    }
  };
  const choose = (p: AttendancePerson, to: MarkState, reason: string) =>
    run(p.id!, { from: stateOf(p), to, by: viewer.name, at: new Date().toISOString(), reason }, { status: to, reason }, () => setDone({ id: p.id!, day, until: Date.now() + UNDO_MS }));
  const undo = (p: AttendancePerson) =>
    run(p.id!, { from: stateOf(p), to: p.manual?.from ?? "absent", by: viewer.name, at: new Date().toISOString(), reason: "" }, { undo: true }, () => setDone(null));

  const dayButton = enabled && (
    <span className="flex items-center gap-2 max-[639px]:col-span-2">
      <DateButton value={day} onChange={(d: string) => (setOpen(null), setPicked(d === cairoToday() ? null : d))} min={dashboardConfig.attendance.trackingStartDate} title="حضور يوم" />
      {picked && <button type="button" data-day-today onClick={() => (setOpen(null), setPicked(null))} className={btnPlain}>رجوع للنهارده</button>}
    </span>
  );
  const onPerson = !enabled ? undefined : canEdit ? (id: string) => (setError(null), tapped.current && setOpen({ id, at: tapped.current })) : onProfile;
  return (
    <div className="contents" onClickCapture={(e) => (tapped.current = (e.target as HTMLElement).getBoundingClientRect())}>
      {shown ? children(shown, onPerson, dayButton) : (
        <>
          {children(live, undefined, dayButton)}
          {createPortal(<p role="status" className="fixed inset-x-0 top-1/2 z-[70] mx-auto w-fit rounded-2xl border border-cardBorder bg-card px-6 py-4 text-[17px] font-bold text-white shadow-2xl">{past.error ? "⚠️ ERPNext مش بيرد — جرب تاني" : `⏳ حضور ${arabicDate(day)}…`}</p>, document.body)}
        </>
      )}
      {open && person && (
        <StatusPopover
          key={open.id}
          person={person} at={open.at} day={day} busy={busy === open.id} error={error}
          undoUntil={done && done.id === open.id && done.day === day ? done.until : null}
          onChoose={(to, reason) => void choose(person, to, reason)} onUndo={() => void undo(person)}
          onProfile={() => (setOpen(null), onProfile(open.id))} onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

const TONE: Record<MarkState, string> = {
  present: "border-statusGreen/60 bg-statusGreen/10 hover:bg-statusGreen/25",
  absent: "border-statusRed/60 bg-statusRed/10 hover:bg-statusRed/25",
  leave: "border-gray-400/50 bg-gray-500/10 hover:bg-gray-500/25",
  half: "border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/25",
  quarter: "border-violet-400/60 bg-violet-400/10 hover:bg-violet-400/25 last:col-span-2",
};
function StatusPopover({ person, at, day, busy, error, undoUntil, onChoose, onUndo, onProfile, onClose }: {
  person: AttendancePerson; at: DOMRect; day: string; busy: boolean; error: string | null; undoUntil: number | null;
  onChoose: (to: MarkState, reason: string) => void; onUndo: () => void; onProfile: () => void; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [left, setLeft] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const place = () => {
      const el = box.current;
      if (!el) return;
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      // تحت الهيدر دايمًا (هو فوق كل الشبابيك) - always below the header (it sits above every panel)
      const min = Math.max(8, (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0) + 6);
      const top = at.bottom + 8 + h <= innerHeight - 8 ? at.bottom + 8 : at.top - 8 - h;
      setPos({ left: Math.min(Math.max(8, at.left + at.width / 2 - w / 2), innerWidth - w - 8), top: Math.max(min, Math.min(top, innerHeight - h - 8)) });
    };
    place();
    const watch = new ResizeObserver(place);
    if (box.current) watch.observe(box.current);
    window.addEventListener("resize", place);
    return () => (watch.disconnect(), window.removeEventListener("resize", place));
  }, [at]);
  useEffect(() => {
    if (!undoUntil) return setLeft(0);
    const tick = () => setLeft(Math.max(0, Math.ceil((undoUntil - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [undoUntil]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const now = stateOf(person);
  return createPortal(
    <div data-status-layer className="m-keep fixed inset-0 z-[85]" dir="rtl" onClick={onClose}>
      <div ref={box} data-status-popover role="dialog" aria-label={`حالة ${person.name}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}
        className="absolute flex w-[300px] max-w-[calc(100vw-16px)] flex-col gap-2.5 rounded-2xl border border-cardBorder bg-card p-3 shadow-[0_18px_60px_rgba(0,0,0,0.65)]" style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}>
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1"><b className="block truncate text-[17px] text-white">{person.name}</b><span className="text-[13px] text-gray-400">{arabicDate(day)}</span></p>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-gray-400 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        {person.manual && <p data-manual-note className="text-[13px] leading-snug text-brandYellow">✏️ {markText(person.manual)}</p>}
        <div className="grid grid-cols-2 gap-2">
          {MARK_STATES.map((s) => (
            <button key={s.id} type="button" data-mark={s.id} aria-pressed={now === s.id} disabled={busy || (now === s.id && !(s.id === "present" && !person.manual && day < cairoToday()))} onClick={() => onChoose(s.id, reason.trim())}
              className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border text-[16px] font-extrabold text-white transition-colors ${TONE[s.id]} ${now === s.id ? "ring-2 ring-white/70" : ""} disabled:cursor-default ${busy ? "opacity-50" : ""}`}>
              <span aria-hidden>{s.icon}</span>{s.name}
            </button>
          ))}
        </div>
        {left > 0 && !busy ? (
          <button type="button" data-undo onClick={onUndo} className={`${btnPlain} min-h-[44px]`}>↩️ تراجع <span className="font-numbers text-gray-400">{left}</span></button>
        ) : (
          <input value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} maxLength={200} placeholder="السبب (اختياري)" aria-label="السبب" className={`${field} py-1.5 text-[15px]`} />
        )}
        {(busy || left > 0 || error) && <p role="status" className={`text-[14px] font-bold ${error ? "text-statusRed" : busy ? "text-gray-300" : "text-statusGreen"}`}>{error ? `⚠️ ${error}` : busy ? "⏳ بيتسجل في ERPNext…" : `✅ اتسجل ${markName(now)}`}</p>}
        <button type="button" data-open-profile onClick={onProfile} className="self-start text-[14px] font-bold text-gray-400 hover:text-white max-[1023px]:min-h-[36px]">👤 ملف الموظف</button>
      </div>
    </div>,
    document.body
  );
}
