"use client";

// 👤 مربعات ملف الموظف: تقويم الشهر (الأدمن بيضغط على اليوم)، المرتب (الأدمن)، والإضافي بالأسبوع
// The profile's boxes: the month's calendar (an admin taps a day), the salary (admins), and the week's overtime
import { useState } from "react";
import useSWR from "swr";
import { MARK_STATES, STATUS_API, type MarkState } from "@/lib/attendance-marks";
import { EMPLOYEES_API, type EmployeeProfile } from "@/lib/employees-types";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { ADJUST_API, sumOver, weekOf, type AdjustPayload } from "@/lib/hr-adjust-types";
import type { EmployeeDay } from "@/lib/types";
import { useCan } from "@/lib/share-context";
import { btnMain, btnPlain, card, errorText, field, getJson, postJson } from "../control/ui";
import MonthPicker from "../customers/MonthPicker";
import { arabicDate, cairoToday, DateButton, shiftDay, shortDate } from "../DatePick";
import { overText } from "./HrAdjust";

const WEEK = ["سبت", "حد", "اتنين", "تلات", "أربع", "خميس", "جمعة"];
type Said = { ok: boolean; text: string } | null;
const Note = ({ said }: { said: Said }) => said && <p role="status" className={`text-[15px] font-bold ${said.ok ? "text-statusGreen" : "text-statusRed"}`}>{said.ok ? "✅ " : "⚠️ "}{said.text}</p>;

const stateOf = (d: EmployeeDay): MarkState | null => (d.half ? "half" : d.quarter ? "quarter" : d.status === "present" || d.fridayWork ? "present" : d.status === "absent" ? "absent" : d.status === "leave" ? "leave" : null);
const TONE: Record<MarkState, string> = {
  present: "border-statusGreen bg-statusGreen/80 text-white",
  absent: "border-statusRed bg-statusRed/80 text-white",
  half: "border-amber-400 bg-amber-400/80 text-black",
  quarter: "border-violet-300 bg-violet-400/90 text-black",
  leave: "border-gray-400/60 bg-gray-500/50 text-white",
};
export function CalendarBox({ p, month, onMonth, onChanged }: { p: EmployeeProfile; month: string; onMonth: (m: string) => void; onChanged: () => Promise<unknown> }) {
  const canMark = useCan("attendance_edit"); // 🔒 الأدمن بس، والسيرفر بيفحص تاني - admins only; the server checks again
  const [day, setDay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const days = p.month?.month === month ? p.month.days : null;
  const picked = days?.find((d) => d.date === day);
  const offset = days?.[0] ? (new Date(`${days[0].date}T00:00:00Z`).getUTCDay() + 1) % 7 : 0;
  const send = async (body: Record<string, unknown>, text: string, undoable: string | null) => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      await postJson(STATUS_API, { id: p.id, ...body });
      setSaid({ ok: true, text });
      setUndo(undoable);
      await onChanged();
    } catch (e) {
      setSaid({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section data-emp-calendar className={`${card} flex min-w-0 flex-col gap-2 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[17px] font-extrabold text-white">📅 الحضور</h4>
        <MonthPicker value={month} onChange={(m) => (setDay(null), setSaid(null), onMonth(m))} />
        {p.month && days && <p className="ms-auto text-[14px] font-bold"><span className="text-statusGreen">{p.month.present} حضور</span> · <span className="text-statusRed">{p.month.absent} غياب</span> · <span className="text-gray-300">{p.month.leave} إجازة</span></p>}
      </div>
      {!days ? <p className="py-8 text-center font-bold text-gray-400">{p.month ? "⏳" : "مش ظاهر في حضور الشهر ده"}</p> : (
        <div className="grid grid-cols-7 gap-1">
          {WEEK.map((w) => <span key={w} className="text-center text-[12px] font-bold text-gray-400">{w}</span>)}
          {Array.from({ length: offset }, (_, i) => <span key={`x${i}`} />)}
          {days.map((d) => {
            const s = stateOf(d);
            const can = canMark && p.active && d.date <= cairoToday();
            return (
              <button key={d.date} type="button" data-cal={d.date} data-state={s ?? ""} disabled={!can} aria-pressed={day === d.date} onClick={() => (setSaid(null), setUndo(null), setDay(day === d.date ? null : d.date))} title={d.manual ? `✏️ ${d.manual}` : undefined}
                className={`grid h-9 place-items-center rounded-lg border font-numbers text-[15px] font-bold max-[1023px]:h-11 ${s ? TONE[s] : "border-cardBorder bg-background/60 text-gray-500"} ${day === d.date ? "ring-2 ring-white" : ""} ${can ? "hover:brightness-125" : "cursor-default"}`}>
                {Number(d.date.slice(8))}
              </button>
            );
          })}
        </div>
      )}
      {days && (
        <p data-cal-legend className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] font-bold text-gray-300">
          {MARK_STATES.map((s) => <span key={s.id} className="inline-flex items-center gap-1"><i aria-hidden className={`h-3 w-3 rounded border ${TONE[s.id]}`} />{s.name}</span>)}
        </p>
      )}
      {canMark && picked && (
        <div data-cal-edit className="flex flex-col gap-2 border-t border-cardBorder pt-2">
          <p className="text-[15px] font-bold text-white">{arabicDate(picked.date)}</p>
          <div className="grid grid-cols-6 gap-1.5">
            {MARK_STATES.map((s, i) => <button key={s.id} type="button" data-set={s.id} disabled={busy || (stateOf(picked) === s.id && !!picked.manual)} onClick={() => void send({ day: picked.date, status: s.id }, `${shortDate(picked.date)} بقى ${s.name}`, picked.date)} className={`${btnPlain} !min-h-[46px] !px-1 ${i < 3 ? "col-span-2" : "col-span-3"} ${stateOf(picked) === s.id ? "!border-white" : ""}`}>{s.icon} {s.name}</button>)}
          </div>
        </div>
      )}
      {canMark && !day && days && <p className="text-[13px] text-gray-400">اضغط على يوم عشان تغيّر حالته.</p>}
      {busy && <p role="status" className="text-[15px] font-bold text-gray-300">⏳ بيتسجل في ERPNext…</p>}
      <Note said={said} />
      {undo && said?.ok && !busy && <button type="button" data-cal-undo onClick={() => void send({ day: undo, undo: true }, "رجع زي ما كان", null)} className={`${btnPlain} self-start`}>↩️ تراجع</button>}
    </section>
  );
}

export function SalaryBox({ p, onChanged }: { p: EmployeeProfile; onChanged: () => Promise<unknown> }) {
  const s = p.salary!;
  const [open, setOpen] = useState(false);
  const [pay, setPay] = useState<"monthly" | "daily">(s.kind === "daily" ? "daily" : "monthly");
  const [base, setBase] = useState("");
  const [extra, setExtra] = useState("");
  const [from, setFrom] = useState(cairoToday);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const start = () => (setPay(s.kind === "daily" ? "daily" : "monthly"), setBase(String((s.kind === "daily" ? s.amount : s.base) || "")), setExtra(s.extra ? String(s.extra) : ""), setFrom(cairoToday()), setSaid(null), setOpen(!open));
  const clean = (x: string) => toEnglishDigits(x).replace(/[^\d.]/g, "");
  const total = (Number(base) || 0) + (pay === "monthly" ? Number(extra) || 0 : 0);
  const save = async () => {
    if (busy || !window.confirm(`${pay === "daily" ? "يومية" : "مرتب"} «${p.name}» ${formatNumber(total)} ج.م ${pay === "daily" ? "من النهارده" : `من ${arabicDate(from)}`}؟\n\nبيتسجل في ERPNext، والمرتب القديم بيفضل في السجل.`)) return;
    setBusy(true);
    setSaid(null);
    try {
      const done = await postJson<{ summary: string }>(EMPLOYEES_API, { action: "salary", id: p.id, pay, base, extra: pay === "monthly" ? extra : "", from });
      setSaid({ ok: true, text: done.summary });
      setOpen(false);
      await onChanged();
    } catch (e) {
      setSaid({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const label = "flex min-w-0 flex-col gap-1 text-[13px] font-bold text-gray-300";
  return (
    <section data-emp-salary className={`${card} flex min-w-0 flex-col gap-2 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[17px] font-extrabold text-white">💰 {s.kind === "daily" ? "اليومية" : "المرتب"}</h4>
        <b className="font-numbers text-[22px] text-brandOrange">{s.amount ? formatNumber(s.amount) : "—"}</b><span className="text-gray-400">{s.amount ? "ج.م" : "مش متسجل"}</span>
        {p.canPay && p.active && <button type="button" data-salary-edit aria-expanded={open} onClick={start} className={`${btnPlain} ms-auto`}>✏️ تعديل المرتب</button>}
      </div>
      {(s.extra > 0 || s.from) && <p className="text-[14px] text-gray-400">{s.extra > 0 && `أساسي ${formatNumber(s.base)} + بدل ${formatNumber(s.extra)}`}{s.extra > 0 && s.from && " · "}{s.from && `من ${s.from.split("-").reverse().join("/")}`}</p>}
      {open && (
        <div data-salary-form className="grid grid-cols-2 items-end gap-2 border-t border-cardBorder pt-2">
          <div className="col-span-2 flex gap-2">
            {(["monthly", "daily"] as const).map((k) => <button key={k} type="button" data-pay={k} aria-pressed={pay === k} onClick={() => setPay(k)} className={`${btnPlain} !min-h-[44px] flex-1 ${pay === k ? "!border-brandOrange !text-brandOrange" : ""}`}>{k === "monthly" ? "مرتب شهري" : "يومية"}</button>)}
          </div>
          <label className={label}>{pay === "daily" ? "اليومية (ج.م)" : "الأساسي (ج.م)"}<input dir="ltr" inputMode="decimal" data-base value={base} onChange={(e) => setBase(clean(e.target.value))} className={field} /></label>
          {pay === "monthly" && <label className={label}>البدل (ج.م)<input dir="ltr" inputMode="decimal" data-extra value={extra} placeholder="0" onChange={(e) => setExtra(clean(e.target.value))} className={field} /></label>}
          {pay === "monthly" && <div className="col-span-2 flex items-center justify-between gap-2 text-[15px] font-bold text-gray-300">من يوم<DateButton value={from} max={shiftDay(cairoToday(), 62)} title="المرتب الجديد من يوم" onChange={setFrom} /></div>}
          <button type="button" data-salary-save disabled={busy || !(Number(base) > 0)} onClick={() => void save()} className={`${btnMain} col-span-2 !min-h-[48px]`}>{busy ? "⏳ بيتسجل…" : `💾 احفظ ${total ? `${formatNumber(total)} ج.م` : ""}`}</button>
        </div>
      )}
      <Note said={said} />
    </section>
  );
}

export function OvertimeBox({ id }: { id: string }) {
  const now = weekOf(cairoToday());
  const [other, setOther] = useState<{ from: string; to: string } | null>(null);
  const { start: from, end: to } = other ? { start: other.from, end: other.to } : now;
  const { data, error } = useSWR<AdjustPayload>(`${ADJUST_API}?from=${from}&to=${to}&emp=${encodeURIComponent(id)}`, getJson, { revalidateOnFocus: false });
  const list = (data?.entries ?? []).filter((e) => e.kind === "over");
  const total = data ? sumOver(list) : 0;
  return (
    <section data-emp-overtime className={`${card} flex min-w-0 flex-col gap-1.5 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[17px] font-extrabold text-white">⏱️ الإضافي <span className="text-[13px] font-bold text-gray-400">{other ? "فترة مختارة" : "الأسبوع ده"}</span></h4>
        <button type="button" data-other-weeks aria-pressed={!!other} onClick={() => setOther(other ? null : { from: shiftDay(now.start, -7), to: shiftDay(now.end, -7) })} className={`${btnPlain} ms-auto !px-2 !py-1 !text-[13px]`}>{other ? "↩️ الأسبوع ده" : "📅 أسابيع تانية"}</button>
      </div>
      {other && (
        <div className="flex flex-wrap items-center gap-2 text-[14px] font-bold text-gray-300">
          من<DateButton value={other.from} title="من يوم" onChange={(d) => setOther({ from: d, to: d > other.to ? d : other.to })} />
          إلى<DateButton value={other.to} min={other.from} max={now.end} title="إلى يوم" onChange={(d) => setOther({ ...other, to: d })} />
        </div>
      )}
      {!data ? <p className={`font-bold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? `⚠️ ${errorText(error)}` : "⏳"}</p> : !list.length && <p className="text-gray-400">مفيش إضافي</p>}
      {list.map((e) => <p key={e.doc} data-over title={e.note || undefined} className="border-b border-cardBorder/60 py-1 text-[16px] font-bold text-white">{shortDate(e.date)} — <span className="text-sky-300">{overText(e)}</span>{e.repeated && <span className="text-[13px] text-brandYellow"> ⚠️ متكرر</span>}</p>)}
      {list.length > 0 && <p className="flex justify-between text-[17px] font-extrabold text-white">الإجمالي<span className="font-numbers text-brandOrange">{formatNumber(total)} ج.م</span></p>}
    </section>
  );
}
