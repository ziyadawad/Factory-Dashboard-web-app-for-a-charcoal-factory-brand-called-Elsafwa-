"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { ArrowRight, ChevronDown, ChevronLeft, Download, ExternalLink, Loader2, Users, X } from "lucide-react";
import {
  AdvanceDue,
  AttendanceDetails,
  DailyWeek,
  DayStatus,
  DuplicateInfo,
  EmployeeAttendance,
  EmployeeSalary,
  OvertimeEntry,
  OvertimeSummary,
  OvertimeWeek,
  PersonStatus,
  SalaryAdjustment,
  SalaryDuplicate,
  SalaryValue,
  SectionSalaries,
} from "@/lib/types";
import { formatDayName, formatNumber, formatTime12 } from "@/lib/format";
import { useIdleClose } from "@/lib/useIdleClose";
import { useSelectedMonth } from "@/lib/use-selected-month";
import { currentMonth } from "@/lib/month";
import MonthPicker from "./customers/MonthPicker";
import AdvanceDueBox from "./AdvanceDueBox";
import { exportPdf, exportPng } from "./AttendanceReport";

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// أول الأسبوع السبت - weeks start on Saturday
// القسم جه منين - where the section came from
const SECTION_FROM: Record<EmployeeAttendance["sectionFrom"], string> = {
  bio: "البايو",
  code: "كود البصمة",
  branch: "الفرع",
  daily: "قاعدة اليومية",
  config: "الإعدادات (خارج البصمة)",
};

const WEEK_HEADER =["السبت", "الأحد", "الاتنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

const n = (value: number) => (
  <span dir="ltr" className="font-numbers tabular-nums">
    {formatNumber(value)}
  </span>
);

// حالة النهارده: حاضر + وقت أول بصمة / غائب / إجازة - today's status pill
function TodayPill({ status, punch }: { status: PersonStatus; punch: string | null }) {
  if (status === "present") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-statusGreen/15 text-statusGreen px-3 font-bold">
        حاضر
        {punch && (
          <span dir="ltr" className="font-numbers tabular-nums text-gray-200 font-semibold">
            {formatTime12(punch)}
          </span>
        )}
      </span>
    );
  }
  if (status === "leave") return <span className="inline-flex rounded-full bg-gray-500/20 text-gray-300 px-3 font-bold">إجازة</span>;
  return <span className="inline-flex rounded-full bg-statusRed/15 text-statusRed px-3 font-bold">غائب</span>;
}

// مبصمش النهارده: عشان الـ HR يسجلهم في ERPNext (اللينك بيفتح بحساب الـ HR نفسه في تابة جديدة)
// Not punched today: for HR to mark in ERPNext (the link opens with HR's own login in a new tab)
function NotPunchedToday({ data }: { data: AttendanceDetails }) {
  if (data.todayOff) return null;
  const list = data.notPunchedToday;
  return (
    <div className="mx-3 mt-3 rounded-xl border border-statusRed/40 bg-statusRed/5 px-4 py-2 text-[16px]">
      <p className="font-extrabold text-statusRed">
        مبصمش النهارده {n(list.length)}
        {list.length === 0 && <span className="text-gray-400 font-semibold"> — كله بصم أو متسجل</span>}
      </p>
      {list.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-1.5 mb-1">
          {list.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-2 rounded-full border border-cardBorder bg-background/70 px-3 leading-[2]">
              <span className="text-white font-semibold">{p.name}</span>
              {p.code && (
                <span dir="ltr" className="font-numbers tabular-nums text-gray-500 text-[14px]">
                  {p.code}
                </span>
              )}
              {data.erpUrl && (
                <a
                  href={`${data.erpUrl}/app/attendance/new?employee=${encodeURIComponent(p.id)}&attendance_date=${data.today}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-brandOrange font-bold hover:underline"
                >
                  سجّل حضور
                  <ExternalLink size={14} />
                </a>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// قايمة القسم - the section list
function SectionList({ data, onPick }: { data: AttendanceDetails; onPick: (id: string) => void }) {
  const th = "px-3 py-2 font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  if (data.people.length === 0) {
    return <div className="h-full flex items-center justify-center text-xl text-gray-400">لا يوجد</div>;
  }
  return (
    <table className="w-full border-separate border-spacing-0 text-[17px] leading-[2.2]">
      <thead className="sticky top-0 z-10 bg-card">
        <tr>
          <th className={`${th} text-center w-[140px]`}>كود البصمة</th>
          <th className={`${th} text-start`}>الاسم الكامل</th>
          <th className={`${th} text-center`}>حالة النهارده</th>
          <th className={`${th} text-center`}>أيام الحضور الشهر ده</th>
          <th className={`${th} text-center`}>أيام الغياب الشهر ده</th>
        </tr>
      </thead>
      <tbody>
        {data.people.map((person) => (
          <tr key={person.id} onClick={() => onPick(person.id)} className="cursor-pointer hover:bg-white/5">
            <td className="px-3 text-center border-b border-cardBorder/60 text-gray-300">
              {person.code ? (
                <span dir="ltr" className="font-numbers tabular-nums">
                  {person.code}
                </span>
              ) : (
                <span className="text-gray-600">—</span>
              )}
            </td>
            <td className="px-3 border-b border-cardBorder/60 text-white font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <span>
                  {person.name}
                  {person.erpName && <span className="block text-[12px] font-normal text-gray-400">{person.erpName}</span>}
                </span>
                <ChevronLeft size={16} className="text-gray-600" />
              </span>
            </td>
            <td className="px-3 text-center border-b border-cardBorder/60">
              <TodayPill status={person.today} punch={person.todayFirstPunch} />
            </td>
            <td className="px-3 text-center border-b border-cardBorder/60 text-statusGreen font-bold">{n(person.presentDays)}</td>
            <td className={`px-3 text-center border-b border-cardBorder/60 font-bold ${person.absentDays ? "text-statusRed" : "text-gray-600"}`}>
              {person.absentDays ? n(person.absentDays) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CELL_STYLE: Record<DayStatus, string> = {
  present: "bg-statusGreen/20 border-statusGreen/50 text-white",
  absent: "bg-statusRed/20 border-statusRed/60 text-white",
  leave: "bg-gray-500/20 border-gray-500/40 text-gray-300",
  off: "bg-gray-500/20 border-gray-500/40 text-gray-300",
  holiday: "bg-gray-500/20 border-gray-500/40 text-gray-300",
  none: "border-cardBorder/60 text-gray-600",
  future: "border-cardBorder/60 text-gray-600",
};

// جمعة اشتغلها (أزرق) - a worked Friday (blue)
const FRIDAY_STYLE = "bg-sky-500/25 border-sky-400/70 text-white";

const CELL_NOTE: Partial<Record<DayStatus, string>> = { absent: "غائب", leave: "إجازة", off: "جمعة", holiday: "إجازة رسمية" };

// تقويم الشهر - the month calendar
// openToday (عمال اليومية): النهارده من غير بصمة مش غياب لحد ما اليوم يخلص - today with no punch is not absent yet
function MonthCalendar({ person, openToday }: { person: EmployeeAttendance; openToday: string | null }) {
  const first = person.days[0]?.date;
  const offset = first ? (new Date(`${first}T00:00:00Z`).getUTCDay() + 1) % 7 : 0; // السبت = 0
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-7 gap-1.5">
        {WEEK_HEADER.map((day) => (
          <p key={day} className="text-center text-gray-400 font-semibold text-[15px]">
            {day}
          </p>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {person.days.map((day) => {
          const open = day.date === openToday && day.status === "absent";
          const friday = !!day.fridayWork;
          return (
          <div
            key={day.date}
            className={`h-[62px] rounded-lg border flex flex-col items-center justify-center leading-tight ${
              friday
                ? FRIDAY_STYLE
                : day.half
                  ? "bg-amber-400/15 border-amber-400/70 text-white"
                  : open
                    ? "border-2 border-gray-300/70 text-white"
                    : CELL_STYLE[day.status]
            }`}
          >
            <span dir="ltr" className="font-numbers tabular-nums font-bold text-[18px]">
              {Number(day.date.slice(8))}
              {day.half && <span className="text-amber-300 text-[14px]"> ½</span>}
              {day.fridayWork === 0.5 && <span className="text-sky-200 text-[14px]"> ½</span>}
            </span>
            {friday ? (
              <span className="text-[12px] text-sky-200 font-semibold">جمعة شغل</span>
            ) : day.firstPunch && day.status !== "future" ? (
              <span dir="ltr" className="font-numbers tabular-nums text-[13px] text-gray-300">
                {formatTime12(day.firstPunch)}
              </span>
            ) : open ? (
              <span className="text-[12px] text-gray-300">النهارده</span>
            ) : (
              CELL_NOTE[day.status] && <span className="text-[12px] opacity-80">{CELL_NOTE[day.status]}</span>
            )}
          </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-[14px] text-gray-400">
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-statusGreen/60" /> حاضر (وقت أول بصمة)</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-statusRed/60" /> غائب</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-amber-400/60" /> نص يوم (بصمة واحدة الصبح)</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-sky-500/70" /> جمعة شغل</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-gray-500/60" /> إجازة / جمعة / إجازة رسمية</span>
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded border border-cardBorder" /> لسه / قبل البصمة أو التعيين</span>
      </div>
    </div>
  );
}

// ===== المرتبات (بتظهر بس بعد زرار "💰 المرتب") - salaries (only after the button) =====
const money = (value: number) => (
  <span dir="ltr" className="font-numbers tabular-nums">
    {formatNumber(Math.round(value * 100) / 100)}
  </span>
);

// مصدر الأجر الشامل - where the salary came from
const SOURCE_LABEL = { structure: "من هيكل المرتب", employee: "من ملف الموظف" } as const;
const SourceTag = ({ salary }: { salary: EmployeeSalary }) =>
  salary.source ? <span className="ms-2 text-gray-500 text-[13px] font-normal">{SOURCE_LABEL[salary.source]}</span> : null;

// "2026-11-09" -> "9/11"
const shortDate = (date: string) => {
  const [, m, d] = date.split("-").map(Number);
  return (
    <span dir="ltr" className="font-numbers tabular-nums">
      {d}/{m}
    </span>
  );
};

// تحذير برتقالي: Salary Adjustment متكررة واتحسبت مرة واحدة، بلينك لكل مستند عشان الـ HR يلغي الزيادة
// Orange warning: a duplicated Salary Adjustment counted once, with a link per document so HR can cancel the extra one
function DupWarning({ dup }: { dup: DuplicateInfo | null | undefined }) {
  if (!dup) return null;
  return (
    <div className="mt-0.5 rounded-lg border border-orange-400/50 bg-orange-400/10 px-2 py-1 text-[13px] leading-[1.7] text-orange-300">
      <b>⚠ مكررة ×{dup.count} — اتحسبت مرة واحدة</b>
      <span className="flex flex-wrap gap-x-3 gap-y-0.5">
        {dup.docs.map((d) => (
          <span key={d.name} className="inline-flex items-center gap-1.5">
            <span dir="ltr" className="font-numbers text-gray-200">
              {d.name}
            </span>
            <a
              href={d.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-0.5 font-bold text-orange-300 underline-offset-2 hover:underline"
            >
              <ExternalLink size={12} />
              افتح في ERPNext
            </a>
          </span>
        ))}
      </span>
    </div>
  );
}

// "يدوي" = مش متسجل في ERPNext (0 ولازم يتراجع) - "manual" = not in ERPNext (shown as 0)
const ManualTag = () => <span className="ms-2 rounded-full bg-amber-400/15 text-amber-300 px-2 text-[13px] font-bold">يدوي</span>;

type SalaryState = { data: SectionSalaries | null; error: boolean };

function SalaryMessage({ text }: { text: string }) {
  return <div className="rounded-xl bg-background border border-cardBorder p-4 text-center text-[18px] text-gray-300">{text}</div>;
}

// "1/11 — 4 س × 25" (من غير ساعات لو المبلغ ثابت) - one overtime entry's description
const overtimeText = (e: OvertimeEntry) => (
  <>
    {shortDate(e.date)}
    {e.hours > 0 && e.rate > 0 && (
      <>
        {" "}— {money(e.hours)} س × {money(e.rate)}
      </>
    )}
  </>
);

// أسبوع إضافي واحد: التواريخ، كل إضافي (ساعات × سعر)، وإجمالي الأسبوع - one overtime week
function OvertimeWeekRow({ week, paidToday }: { week: OvertimeWeek; paidToday: boolean }) {
  return (
    <div
      className={`rounded-lg border px-3 py-2 flex flex-col ${
        week.shown ? "border-sky-400/70 bg-sky-400/[0.08]" : "border-cardBorder/70 opacity-80"
      }`}
    >
      <p className="flex items-center justify-between gap-3 text-[15px]">
        <span className="text-gray-300 font-semibold">
          السبت {shortDate(week.start)} ← الجمعة {shortDate(week.end)}
        </span>
        {week.shown && (
          <span className="rounded-full bg-sky-400/20 text-sky-300 px-2.5 text-[13px] font-bold">
            {paidToday ? "💵 بيتقبض النهارده" : "هذا الأسبوع (لحد النهارده)"}
          </span>
        )}
      </p>
      {week.entries.length === 0 ? (
        <p className="text-gray-500 text-[14px]">مفيش إضافي</p>
      ) : (
        week.entries.map((e, i) => (
          <div key={i}>
            <p className="flex items-center justify-between gap-4 text-[15px]">
              <span className="text-gray-300">{overtimeText(e)}</span>
              <span className="text-sky-300">= {money(e.amount)} ج.م</span>
            </p>
            <DupWarning dup={e.duplicate} />
          </div>
        ))
      )}
      <p className="flex items-center justify-between gap-4 border-t border-cardBorder/60 mt-1 pt-1">
        <span className="text-gray-400 text-[15px]">إجمالي الأسبوع{week.hours > 0 && <> ({money(week.hours)} س)</>}</span>
        <span className={`font-extrabold text-[20px] ${week.shown ? "text-sky-300" : "text-gray-300"}`}>{money(week.total)} ج.م</span>
      </p>
    </div>
  );
}

// إضافي الأسبوع ده بس (بيتقبض كاش السبت؛ يوم السبت لسه الأسبوع اللي بيتقبض) - مش داخل في المرتب النهائي
// This week's overtime only (paid in cash on Saturday; on Saturday it is still the week being paid) - never in the final salary
function OvertimeBox({ overtime, paidToday }: { overtime: OvertimeSummary; paidToday: boolean }) {
  const week = overtime.weeks.find((w) => w.shown);
  return (
    <div className="rounded-xl bg-background border border-sky-400/30 p-4 flex flex-col gap-2 text-[17px]">
      <p className="flex items-center justify-between gap-3">
        <span className="text-sky-300 font-extrabold text-[19px]">💵 إضافي — بيتقبض كاش كل سبت</span>
        <span className="text-[13px] text-gray-500">مش داخل في المرتب النهائي</span>
      </p>
      {!week || week.entries.length === 0 ? (
        <p className="text-gray-400 text-[16px]">مفيش إضافي الأسبوع ده</p>
      ) : (
        <OvertimeWeekRow week={week} paidToday={paidToday} />
      )}
    </div>
  );
}

// أسابيع الإضافي في الشهر ده بس (السبت → الجمعة): الإضافي اللي قبل أول الشهر مش بيتحسب هنا - عرض بس
// This month's overtime weeks only (Saturday → Friday); entries before the 1st are left out - display only
function monthOvertimeWeeks(overtime: OvertimeSummary, month: string): OvertimeWeek[] {
  const monthStart = `${month}-01`;
  return overtime.weeks
    .filter((w) => w.end >= monthStart)
    .map((w) => {
      const entries = w.entries.filter((e) => e.date >= monthStart);
      const sum = (pick: (e: OvertimeEntry) => number) => Math.round(entries.reduce((s, e) => s + pick(e), 0) * 100) / 100;
      return { ...w, entries, total: sum((e) => e.amount), hours: sum((e) => e.hours) };
    });
}

// سطر "الإضافي الشهر ده" بيتفتح (▾) على الإضافي أسبوع بأسبوع - the "this month's overtime" line, expands week by week
function OvertimeMonthLine({ overtime, month, paidToday }: { overtime: OvertimeSummary; month: string; paidToday: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center justify-between gap-4 text-start rounded-lg -mx-1 px-1 hover:bg-white/5"
      >
        <span className="flex items-center gap-1.5 text-gray-300">
          الإضافي الشهر ده
          <ChevronDown size={18} className={`text-sky-300 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
        <span className="font-bold text-sky-300">
          {money(overtime.total)} ج.م
          {overtime.hours > 0 && <span className="ms-2 text-[14px] font-normal text-gray-400">({money(overtime.hours)} س)</span>}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-1.5 pb-1">
          {monthOvertimeWeeks(overtime, month).map((w) => (
            <OvertimeWeekRow key={w.start} week={w} paidToday={paidToday} />
          ))}
        </div>
      )}
    </div>
  );
}

// السلف والقروض: كل سلفة / قرض مفتوح بميعاد استحقاقه، والمتأخر بالأحمر - open advances / loans with their due dates, overdue in red
function LoansSection({ loans }: { loans: AdvanceDue[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!loans || loans.length === 0) return null;
  return (
    <div className="rounded-xl bg-background border border-sky-400/30 p-4 flex flex-col gap-2 text-[17px]">
      <p className="text-sky-300 font-extrabold text-[19px]">🗓 السلف والقروض</p>
      {loans.map((l) => {
        const key = `${l.kind}|${l.id}|${l.date}`;
        const expanded = open === key;
        return (
          <div key={key} className={`rounded-lg border px-3 py-2 ${l.overdue ? "border-statusRed/60 bg-statusRed/[0.07]" : "border-cardBorder/70"}`}>
            <button type="button" onClick={() => setOpen(expanded ? null : key)} className="w-full flex flex-col gap-0.5 text-start">
              <span className="flex items-center justify-between gap-3 text-[15px]">
                <span className="text-gray-300 font-semibold">
                  {l.label} <span className="text-gray-500 font-normal">· اتصرفت {shortDate(l.date)}</span>
                </span>
                {l.schedule.length > 0 && <ChevronDown size={16} className={`text-sky-300 transition-transform ${expanded ? "rotate-180" : ""}`} />}
              </span>
              <span className={`font-bold ${l.overdue ? "text-statusRed" : "text-white"}`}>{l.text}</span>
              <span className="flex flex-wrap gap-x-4 text-[14px] text-gray-400">
                {l.monthly !== null && <span>القسط الشهري: <b className="text-gray-100">{money(l.monthly)} ج.م</b></span>}
                {l.remaining !== null && <span>الباقي: <b className="text-gray-100">{money(l.remaining)} ج.م</b></span>}
                {l.left !== null && <span>أقساط فاضلة: <b className="text-gray-100">{money(l.left)}</b></span>}
                {l.overdue && <span className="text-statusRed font-bold">⚠ متأخر {money(l.overdueCount)} قسط ({money(l.overdueAmount)} ج.م)</span>}
              </span>
            </button>
            {l.note && <p className="text-[13px] text-gray-500">{l.note}</p>}
            {expanded && <div className="mt-2"><AdvanceDueBox due={l} /></div>}
          </div>
        );
      })}
    </div>
  );
}

// كارت مرتب موظف + صندوق الإضافي - one employee's salary card + the overtime box
function SalaryCard({ salary, state }: { salary: EmployeeSalary | undefined; state: SalaryState }) {
  if (state.error) return <SalaryMessage text="المرتبات مش متاحة دلوقتي — جرب تاني بعد شوية" />;
  if (!state.data) return <SalaryMessage text="جاري تحميل المرتب..." />;
  const hasOvertime = !!salary && salary.overtime.weeks.some((w) => w.entries.length > 0);
  const paidToday = state.data.dailyPay.paidToday;
  const month = state.data.month;
  if (salary?.kind === "daily" && salary.dailyRate > 0) {
    return (
      <div className="flex flex-col gap-3">
        <DailySalaryCard salary={salary} paidToday={paidToday} today={state.data.today} month={month} />
        <OvertimeBox overtime={salary.overtime} paidToday={paidToday} />
        <LoansSection loans={salary.loans} />
      </div>
    );
  }
  if (!salary || salary.kind !== "monthly") {
    return (
      <div className="flex flex-col gap-3">
        <SalaryMessage text={salary?.kind === "daily" ? NO_DAILY_RATE : "المرتب مش متسجل في السيستم"} />
        {salary && hasOvertime && (
          <>
            <div className="rounded-xl bg-background border border-cardBorder p-4 text-[17px]">
              <OvertimeMonthLine overtime={salary.overtime} month={month} paidToday={paidToday} />
            </div>
            <OvertimeBox overtime={salary.overtime} paidToday={paidToday} />
        <LoansSection loans={salary.loans} />
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <MonthlySalaryCard salary={salary} perDay={state.data.daysPerMonth} month={month} paidToday={paidToday} />
      <OvertimeBox overtime={salary.overtime} paidToday={paidToday} />
        <LoansSection loans={salary.loans} />
    </div>
  );
}

const NO_DAILY_RATE = "اليومية مش متسجلة في السيستم";

// سطور المكافآت والخصومات (Salary Adjustment / Additional Salary) - the bonus / deduction lines
function AdjustmentLines({ salary, empty }: { salary: EmployeeSalary; empty: string }) {
  if (salary.adjustments.length === 0) {
    return (
      <p className="flex items-center justify-between gap-4 border-b border-cardBorder/60 py-1.5">
        <span className="text-gray-400">{empty}</span>
        <span className="font-semibold text-gray-500">مفيش الشهر ده</span>
      </p>
    );
  }
  return (
    <>
      {salary.adjustments.map((a, i) => (
        <div key={i} className="border-b border-cardBorder/60 py-1.5">
          <p className="flex items-center justify-between gap-4">
            <span className="text-gray-400">
              {a.label}
              {a.detail && <span className="ms-1.5 text-[15px] text-gray-300">: {a.detail} =</span>}
              {a.units && (
                <span className="ms-1.5 text-[14px] text-gray-500">
                  ({money(a.units.count)} {a.units.unit === "day" ? "يوم" : "ساعة"})
                </span>
              )}
            </span>
            <span className="font-semibold">
              <span className={a.sign > 0 ? "text-statusGreen" : a.kind === "installment" ? "text-amber-400" : "text-statusRed"}>
                {a.sign > 0 ? "+" : "−"} {money(a.amount)} ج.م
              </span>
              {a.kind !== "installment" && <span className="ms-2 text-[14px] text-gray-500">({shortDate(a.date)})</span>}
            </span>
          </p>
          {(a.reason || a.remaining) && (
            <p className="text-[14px] text-gray-500 leading-snug">
              {a.remaining &&
                (a.remaining.amount > 0 ? (
                  <>
                    متبقي من القسط: <b className="text-gray-300">{money(a.remaining.amount)} ج.م</b> ({money(a.remaining.months)} شهر)
                  </>
                ) : (
                  <b className="text-gray-300">آخر قسط ✓</b>
                ))}
              {a.remaining && a.reason && " — "}
              {a.reason && <>السبب: {a.reason}</>}
            </p>
          )}
          <DupWarning dup={a.duplicate} />
        </div>
      ))}
    </>
  );
}

// آخر 3 سطور: المرتب النهائي، الإضافي، الإجمالي مع الإضافي - the last 3 lines: final, overtime, total with overtime
function FinalLines({ salary, formula, month, paidToday }: { salary: EmployeeSalary; formula: React.ReactNode; month: string; paidToday: boolean }) {
  return (
    <>
      {/* المرتب النهائي = اللي اتكسب لحد النهارده (بيزيد كل يوم، وآخر الشهر هو اللي بيتقبض بالظبط)
          Final salary = earned until today (grows daily; at month end it is exactly what is paid) */}
      <div className="flex items-center justify-between gap-4 pt-2 border-b border-cardBorder/60 pb-2">
        <span className="text-white font-bold">المرتب النهائي (لحد النهارده)</span>
        <span className="text-end leading-tight">
          <span className="block text-[30px] font-extrabold text-emerald-300">
            {money(salary.earned)} <span className="text-[18px] text-gray-300">ج.م</span>
          </span>
          <span className="block text-[13px] text-gray-400">({formula})</span>
        </span>
      </div>
      <div className="flex flex-col gap-1 pt-2">
        <OvertimeMonthLine overtime={salary.overtime} month={month} paidToday={paidToday} />
        <p className="flex items-center justify-between gap-4 border-t border-cardBorder/60 pt-1">
          <span className="text-white font-bold">الإجمالي مع الإضافي</span>
          <span className="text-[26px] font-extrabold text-white leading-tight">{money(salary.totalWithOvertime)} ج.م</span>
        </p>
      </div>
    </>
  );
}

// النهارده ولسه مبصمش: مش غياب لحد ما اليوم يخلص - today with no punch yet: not absent until the day ends
const isOpenToday = (d: DailyWeek["days"][number], today: string) => d.date === today && d.worked === 0;

// لون يوم في أسبوع اليومية - a day's colour in a daily worker's week
const isFridayWork = (d: DailyWeek["days"][number]) => (d.status === "off" || d.status === "holiday") && d.worked > 0;
const weekDayStyle = (d: DailyWeek["days"][number], today: string) =>
  isFridayWork(d)
    ? FRIDAY_STYLE
    : d.worked === 1
    ? "bg-statusGreen/20 border-statusGreen/60 text-statusGreen"
    : d.worked === 0.5
      ? "bg-amber-400/15 border-amber-400/60 text-amber-300"
      : isOpenToday(d, today)
        ? "border-2 border-gray-300/70 text-gray-200"
        : d.status === "absent" || d.status === "leave"
          ? "bg-statusRed/15 border-statusRed/50 text-statusRed"
          : d.status === "off" || d.status === "holiday"
            ? "bg-white/[0.04] border-cardBorder text-gray-500"
            : "border-cardBorder/50 text-gray-600";

// سطر في حساب الأسبوع - one line of a week's calculation
function WeekLine({ label, value, sign, tone, sub }: { label: React.ReactNode; value: number; sign: "+" | "−" | ""; tone: string; sub?: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <p className="flex items-center justify-between gap-3">
        <span className="text-gray-300">
          {sign && <b className={tone}>{sign} </b>}
          {label}
        </span>
        <span className={`font-bold ${tone}`}>
          {sign && sign !== "+" ? "−" : sign === "+" ? "+" : ""}
          {money(value)}
        </span>
      </p>
      {sub}
    </div>
  );
}

// بنود بتواريخها تحت سطر (خصم نص يوم 10/11، سلفة 9/11...) - dated items under a line
function ItemList({ items, tone }: { items: SalaryAdjustment[]; tone: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="ps-5 text-[13px] text-gray-400 leading-[1.7]">
      {items.map((a, i) => (
        <li key={i}>
          <span className="flex items-center justify-between gap-3">
            <span>
              {a.label} {shortDate(a.date)}
              {a.reason && <span className="text-gray-500"> — {a.reason}</span>}
            </span>
            <span className={tone}>{money(a.amount)}</span>
          </span>
          <DupWarning dup={a.duplicate} />
        </li>
      ))}
    </ul>
  );
}

// أسبوع واحد (السبت ← الجمعة) بحسابه كامل: الأيام، اليومية، الإضافي، المكافآت، الخصومات، السلف، والصافي
// One week (Saturday → Friday) with its full calculation: days, pay, overtime, bonuses, deductions, advances, net
function DailyWeekRow({ week, rate, paidToday, today }: { week: DailyWeek; rate: number; paidToday: boolean; today: string }) {
  const bonuses = week.items.filter((a) => a.kind === "addition");
  const deductions = week.items.filter((a) => a.kind === "deduction");
  const advances = week.items.filter((a) => a.kind === "advance");
  return (
    <div
      className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${
        week.shown ? "border-emerald-400/70 bg-emerald-400/[0.08]" : "border-cardBorder/70"
      }`}
    >
      <p className="flex items-center justify-between gap-3 text-[15px]">
        <span className="text-gray-300 font-semibold">
          السبت {shortDate(week.start)} ← الجمعة {shortDate(week.end)}
        </span>
        {week.shown && (
          <span className="rounded-full bg-emerald-400/20 text-emerald-300 px-2.5 text-[13px] font-bold">
            {paidToday ? "💵 بيتقبض النهارده" : "هذا الأسبوع (لحد النهارده)"}
          </span>
        )}
        {!week.shown && week.current && (
          <span className="rounded-full bg-white/10 text-gray-300 px-2.5 text-[13px] font-bold">الأسبوع الجديد (لحد النهارده)</span>
        )}
      </p>
      <div className="grid grid-cols-7 gap-1">
        {week.days.map((d) => (
          <div key={d.date} className={`rounded border text-center text-[12px] leading-[1.7] font-semibold ${weekDayStyle(d, today)}`}>
            {shortDate(d.date)}
            {d.worked === 0.5 && <span className="block text-[10px] leading-none pb-0.5">نص</span>}
            {isOpenToday(d, today) && <span className="block text-[10px] leading-none pb-0.5">النهارده</span>}
            {isFridayWork(d) && <span className="block text-[10px] leading-none pb-0.5 text-sky-200">جمعة شغل</span>}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-0.5 text-[15px]">
        <WeekLine
          label={
            <>
              {money(week.presentDays)} يوم × {money(rate)}
            </>
          }
          value={week.pay}
          sign=""
          tone="text-gray-100"
        />
        {week.overtime > 0 && (
          <WeekLine
            label={<>إضافي{week.overtimeHours > 0 && <> ({money(week.overtimeHours)} س)</>}</>}
            value={week.overtime}
            sign="+"
            tone="text-sky-300"
          />
        )}
        {week.bonuses > 0 && (
          <WeekLine label="مكافآت" value={week.bonuses} sign="+" tone="text-statusGreen" sub={<ItemList items={bonuses} tone="text-statusGreen" />} />
        )}
        {week.deductions > 0 && (
          <WeekLine label="خصومات" value={week.deductions} sign="−" tone="text-statusRed" sub={<ItemList items={deductions} tone="text-statusRed" />} />
        )}
        {week.advances > 0 && (
          <WeekLine label="سلف" value={week.advances} sign="−" tone="text-amber-400" sub={<ItemList items={advances} tone="text-amber-400" />} />
        )}
      </div>
      <p className="flex items-center justify-between gap-3 border-t border-cardBorder/70 pt-1">
        <span className="text-white font-bold">= صافي الأسبوع</span>
        <span className={`font-extrabold text-[24px] leading-tight ${week.shown ? "text-emerald-300" : "text-gray-100"}`}>
          {money(week.total)} <span className="text-[14px] text-gray-400">ج.م</span>
        </span>
      </p>
    </div>
  );
}

// عامل اليومية: أسبوع بأسبوع بس (مستحق هذا الأسبوع فوق، وتحته باقي الأسابيع) - مفيش إجمالي شهر
// Daily worker: week by week only (this week on top, then the other weeks) - no month total
function DailySalaryCard({ salary, paidToday, today, month }: { salary: EmployeeSalary; paidToday: boolean; today: string; month: string }) {
  const shown = salary.weeks.find((w) => w.shown);
  // الأحدث الأول - newest first
  const others = salary.weeks.filter((w) => !w.shown).reverse();
  return (
    <div className="rounded-xl bg-background border border-amber-400/30 p-4 flex flex-col gap-2 text-[17px]">
      <p className="flex items-center justify-between gap-3">
        <span className="text-amber-300 font-extrabold text-[19px]">💰 اليومية — بتتقبض كاش كل سبت</span>
        <span className="font-semibold text-white">{money(salary.dailyRate)} ج.م / يوم</span>
      </p>
      {shown && (
        <>
          <p className="flex items-center justify-between gap-3">
            <span className="text-white font-bold">مستحق هذا الأسبوع</span>
            <span className="text-[30px] font-extrabold text-emerald-300 leading-tight">
              {money(shown.total)} <span className="text-[18px] text-gray-300">ج.م</span>
            </span>
          </p>
          <DailyWeekRow week={shown} rate={salary.dailyRate} paidToday={paidToday} today={today} />
        </>
      )}
      {others.length > 0 && <p className="text-gray-400 font-semibold text-[15px] mt-1">الأسابيع التانية</p>}
      {others.map((w) => (
        <DailyWeekRow key={w.start} week={w} rate={salary.dailyRate} paidToday={paidToday} today={today} />
      ))}
      {/* الإضافي الشهر ده (بيتفتح أسبوع بأسبوع) - this month's overtime (expands week by week) */}
      <div className="border-t border-cardBorder/60 pt-2 mt-1">
        <OvertimeMonthLine overtime={salary.overtime} month={month} paidToday={paidToday} />
      </div>
    </div>
  );
}

// المرتب الشهري - the monthly salary card
function MonthlySalaryCard({ salary, perDay, month, paidToday }: { salary: EmployeeSalary; perDay: number; month: string; paidToday: boolean }) {
  const row = (label: string, value: React.ReactNode, tone = "text-white") => (
    <p className="flex items-center justify-between gap-4 border-b border-cardBorder/60 py-1.5">
      <span className="text-gray-400">{label}</span>
      <span className={`font-semibold ${tone}`}>{value}</span>
    </p>
  );
  const deduction = (label: string, v: SalaryValue) =>
    row(
      label,
      <>
        {v.value ? <span className="text-statusRed">− {money(v.value)}</span> : money(0)}
        {v.manual && <ManualTag />}
      </>
    );
  return (
    <div className="rounded-xl bg-background border border-amber-400/30 p-4 flex flex-col text-[17px]">
      <p className="text-amber-300 font-extrabold text-[19px] mb-1">💰 المرتب — الشهر ده لحد النهارده</p>
      {salary.mismatch && (
        <p className="mb-1 rounded-lg bg-amber-500/10 border border-amber-500/40 px-3 py-1 text-[14px] text-amber-400 font-semibold">
          ⚠ المرتب في ملف الموظف ({money(salary.mismatch.ctc)}) مختلف عن هيكل المرتب ({money(salary.mismatch.structure)})
        </p>
      )}
      {row(
        "الأجر الشامل",
        <>
          {money(salary.total)}
          <SourceTag salary={salary} />
        </>
      )}
      {salary.outsideMode === "fixed" && (
        <p className="mb-1 rounded-lg bg-sky-500/10 border border-sky-500/40 px-3 py-1 text-[14px] text-sky-300 font-semibold">
          خارج البصمة (ثابت): حاضر دايما ومرتبه كامل — مفيش خصم غياب
        </p>
      )}
      {salary.outsideMode === "default_present" && (
        <p className="mb-1 rounded-lg bg-sky-500/10 border border-sky-500/40 px-3 py-1 text-[14px] text-sky-300 font-semibold">
          خارج البصمة: حاضر كل يوم شغل، وغائب بس لو الـ HR سجّل Absent
        </p>
      )}
      {row("أيام الغياب حتى النهارده", money(salary.absentDays), salary.absentDays ? "text-statusRed" : "text-gray-400")}
      {row(
        `خصم الغياب حتى النهارده (الشامل ÷ ${perDay} × الأيام)`,
        salary.absence ? <span className="text-statusRed">− {money(salary.absence)}</span> : money(0)
      )}
      {deduction("سلف الشهر", salary.advances)}
      {deduction("قسط القرض", salary.loan)}
      {deduction("التأمينات", salary.insurance)}
      {/* بنود الشهر (Additional Salary + Salary Adjustment، من غير الإضافي)
          This month's items (Additional Salary + Salary Adjustment, overtime excluded) */}
      <AdjustmentLines salary={salary} empty="مكافآت / خصومات / أقساط" />
      {salary.friday.days > 0 && (
        <p className="flex items-center justify-between gap-4 border-b border-cardBorder/60 py-1.5">
          <span className="text-gray-400">
            بدل الجمعة: {money(salary.friday.days)} جمعة × {money(salary.friday.rate)}
            <span className="ms-1.5 text-[14px] text-gray-500">
              ({salary.friday.dates.map((d, i) => (
                <span key={d.date}>
                  {i > 0 && "، "}
                  {shortDate(d.date)}
                  {d.half && " ½"}
                </span>
              ))})
            </span>
          </span>
          <span className="font-semibold text-sky-300">+ {money(salary.friday.amount)} ج.م</span>
        </p>
      )}
      <FinalLines
        salary={salary}
        month={month}
        paidToday={paidToday}
        formula={
          <>
            {money(salary.daysPassed)} يوم × {money(salary.perDay)} ج.م − خصم غياب {money(salary.absence)} ج.م
            {salary.deductions > 0 && <> − خصومات {money(salary.deductions)} ج.م</>}
            {salary.advanceTotal > 0 && <> − سلف {money(salary.advanceTotal)} ج.م</>}
            {salary.installments > 0 && <> − أقساط {money(salary.installments)} ج.م</>}
            {salary.bonuses > 0 && <> + مكافآت {money(salary.bonuses)} ج.م</>}
            {salary.friday.amount > 0 && <> + بدل الجمعة {money(salary.friday.amount)} ج.م</>}
          </>
        }
      />
    </div>
  );
}

// جدول مرتبات القسم: الشهريين، وتحتهم عمال اليومية في جدول لوحده
// The section salaries: the monthly table, and the daily workers in their own table under it
function SectionSalaryList({ data, state, onPick }: { data: AttendanceDetails; state: SalaryState; onPick: (id: string) => void }) {
  if (state.error) {
    return <div className="h-full flex items-center justify-center text-xl text-gray-400">المرتبات مش متاحة دلوقتي — جرب تاني بعد شوية</div>;
  }
  if (!state.data) return <div className="h-full flex items-center justify-center text-xl text-gray-400">جاري تحميل المرتبات...</div>;
  const salaries = state.data;
  const byId = new Map(salaries.people.map((p) => [p.id, p]));
  const isDaily = (id: string) => byId.get(id)?.kind === "daily";
  const monthlyPeople = data.people.filter((p) => !isDaily(p.id));
  const dailyPeople = data.people.filter((p) => isDaily(p.id));
  return (
    <div className="flex flex-col gap-6">
      {salaries.duplicates.length > 0 && <DuplicatesChip duplicates={salaries.duplicates} />}
      {monthlyPeople.length > 0 && <MonthlySalaryTable people={monthlyPeople} salaries={salaries} onPick={onPick} />}
      {dailyPeople.length > 0 && <DailySalaryTable people={dailyPeople} salaries={salaries} onPick={onPick} />}
    </div>
  );
}

// "⚠ X تسويات مكررة": بالضغط بتطلع القايمة - the duplicates chip; click to list them

function DuplicatesChip({ duplicates }: { duplicates: SalaryDuplicate[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 -mb-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="self-start inline-flex items-center gap-1.5 rounded-full border border-orange-400/60 bg-orange-400/15 px-3 py-0.5 text-[15px] font-bold text-orange-300 hover:bg-orange-400/25"
      >
        ⚠ {duplicates.length} تسويات مكررة
        <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="rounded-xl border border-orange-400/40 bg-background p-3 flex flex-col gap-2 text-[15px]">
          {duplicates.map((d) => (
            <div key={d.docs[0].name} className="flex flex-col">
              <p className="flex flex-wrap items-baseline gap-x-3 text-gray-200">
                <b className="text-white">{d.employeeName}</b>
                <span>{d.type}</span>
                <span>{shortDate(d.date)}</span>
                <span className="text-gray-100">
                  {money(d.amount)} ج.م{d.type === "إضافي" && d.hours > 0 && <> ({money(d.hours)} س)</>}
                </span>
              </p>
              <DupWarning dup={d} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const salaryTh = "px-2 min-[1600px]:px-3 py-2 font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
const salaryTd = "px-2 min-[1600px]:px-3 text-center whitespace-nowrap border-b border-cardBorder/60";
const salaryFoot = "px-2 min-[1600px]:px-3 text-center whitespace-nowrap border-t border-cardBorder font-extrabold";

// خانة الكود والاسم - the code and name cells
function NameCells({ person }: { person: EmployeeAttendance }) {
  return (
    <>
      <td className={`${salaryTd} text-gray-300`}>
        {person.code ? (
          <span dir="ltr" className="font-numbers tabular-nums">
            {person.code}
          </span>
        ) : (
          <span className="text-gray-600">—</span>
        )}
      </td>
      <td className="px-3 border-b border-cardBorder/60 text-white font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <span>
            {person.name}
            {person.erpName && <span className="block text-[12px] font-normal text-gray-400">{person.erpName}</span>}
          </span>
          <ChevronLeft size={16} className="text-gray-600" />
        </span>
      </td>
    </>
  );
}

// عمال اليومية: بيتقبضوا كاش كل سبت عن الأسبوع اللي فات (السبت → الجمعة)
// Daily workers: paid in cash every Saturday for the last full week (Saturday → Friday)
function DailySalaryTable({ people, salaries, onPick }: { people: EmployeeAttendance[]; salaries: SectionSalaries; onPick: (id: string) => void }) {
  const byId = new Map(salaries.people.map((p) => [p.id, p]));
  const { totals, dailyPay } = salaries;
  const th = `${salaryTh} text-center !whitespace-normal leading-tight`;
  const td = salaryTd;
  const pay = "text-center font-extrabold text-emerald-300 bg-emerald-400/[0.07]";
  const extras = (w: DailyWeek | undefined) =>
    w && (w.overtime > 0 || w.deductions > 0 || w.bonuses > 0 || w.advances > 0) ? (
      <span className="block text-[12px] font-normal leading-tight">
        {w.overtime > 0 && <span className="text-sky-300">+إضافي {money(w.overtime)} </span>}
        {w.bonuses > 0 && <span className="text-statusGreen">+مكافأة {money(w.bonuses)} </span>}
        {w.deductions > 0 && <span className="text-statusRed">−خصم {money(w.deductions)} </span>}
        {w.advances > 0 && <span className="text-amber-400">−سلف {money(w.advances)}</span>}
      </span>
    ) : null;
  const advancesWeek = people.reduce((sum, p) => sum + (byId.get(p.id)?.weeks.find((w) => w.shown)?.advances ?? 0), 0);
  const range = (a: string, b: string) => (
    <span className="block text-[13px] font-normal text-gray-500">
      ({shortDate(a)} – {shortDate(b)})
    </span>
  );
  return (
    <table className="w-full border-separate border-spacing-0 text-[15px] min-[1600px]:text-[17px] leading-[2.2]">
      <thead className="sticky top-0 z-10 bg-card">
        <tr>
          <th colSpan={7} className="px-3 pt-2 pb-1 text-start text-amber-300 font-extrabold text-[18px]">
            💵 عمال اليومية — بيتقبضوا كاش كل سبت عن الأسبوع اللي فات (السبت ← الجمعة)
          </th>
        </tr>
        <tr>
          <th className={`${salaryTh} text-center w-[140px]`}>كود البصمة</th>
          <th className={`${salaryTh} text-start`}>الاسم</th>
          <th className={th}>اليومية</th>
          <th className={th}>
            أيام هذا الأسبوع
            {range(dailyPay.week.start, dailyPay.week.end)}
          </th>
          <th className={th} title="السلف اللي تاريخها في الأسبوع ده (بتتخصم من مستحق الأسبوع)">
            سلف
            {range(dailyPay.week.start, dailyPay.week.end)}
          </th>
          <th className={`${th} !text-emerald-300 bg-emerald-400/[0.07]`}>
            مستحق هذا الأسبوع
            {dailyPay.paidToday ? (
              <span className="block text-[13px] font-normal text-emerald-300/80">(💵 بيتقبض النهارده)</span>
            ) : (
              range(dailyPay.week.start, dailyPay.week.end)
            )}
          </th>
          <th className={th} title="كل أيام الحضور الشهر ده × اليومية + الإضافي − الخصومات + المكافآت (للمرجع)">
            إجمالي الشهر
          </th>
        </tr>
      </thead>
      <tbody>
        {people.map((person) => {
          const s = byId.get(person.id);
          const week = s?.weeks.find((w) => w.shown);
          return (
            <tr key={person.id} onClick={() => onPick(person.id)} className="cursor-pointer hover:bg-white/5">
              <NameCells person={person} />
              {!s || s.dailyRate <= 0 ? (
                <>
                  <td colSpan={5} className={`${td} text-gray-500`}>
                    {NO_DAILY_RATE}
                  </td>
                </>
              ) : (
                <>
                  <td className={`${td} text-white font-bold`}>{money(s.dailyRate)} ج.م</td>
                  <td className={`${td} font-bold ${week?.presentDays ? "text-statusGreen" : "text-gray-600"}`}>{money(week?.presentDays ?? 0)}</td>
                  <td className={`${td} font-bold ${week?.advances ? "text-amber-400" : "text-gray-600"}`}>
                    {week?.advances ? <>− {money(week.advances)}</> : "—"}
                  </td>
                  <td className={`${td} ${pay} leading-tight py-1`}>
                    <span className="text-[18px] min-[1600px]:text-[20px]">{money(week?.total ?? 0)}</span>
                    {extras(week)}
                  </td>
                  <td className={`${td} font-bold text-gray-300`}>{money(s.totalWithOvertime)}</td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
      <tfoot className="sticky bottom-0 bg-card">
        <tr>
          <td className="border-t border-cardBorder" />
          <td colSpan={3} className="px-3 border-t border-cardBorder text-emerald-300 font-extrabold text-[20px] min-[1600px]:text-[22px]">
            إجمالي مستحق هذا الأسبوع{" "}
            <span className="text-gray-400 font-semibold text-[15px]">({money(totals.daily)} عامل)</span>
          </td>
          <td className={`${salaryFoot} ${advancesWeek ? "text-amber-400" : "text-gray-600"}`}>{advancesWeek ? <>− {money(advancesWeek)}</> : "—"}</td>
          <td className={`${salaryFoot} ${pay} text-[26px] min-[1600px]:text-[30px] leading-[1.6]`}>{money(totals.dailyWeek)} ج.م</td>
          <td className={`${salaryFoot} text-gray-300 text-[18px]`}>{money(totals.dailyMonth)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

// جدول الشهريين - the monthly staff table
function MonthlySalaryTable({ people, salaries, onPick }: { people: EmployeeAttendance[]; salaries: SectionSalaries; onPick: (id: string) => void }) {
  const byId = new Map(salaries.people.map((p) => [p.id, p]));
  const th = salaryTh;
  const td = salaryTd;
  const foot = salaryFoot;
  const { totals } = salaries;
  const { dailyPay } = salaries;
  // إضافي هذا الأسبوع (بيتقبض كاش السبت) وتحته الساعات - this week's overtime (cash on Saturday) with its hours
  const weekCell = "text-center bg-sky-400/[0.07]";
  const overtimeCell = (s: EmployeeSalary | undefined) => (
    <td className={`${td} ${weekCell} font-bold leading-tight ${s?.overtime.week ? "text-sky-300" : "text-gray-600"}`}>
      {s?.overtime.week ? (
        <>
          {money(s.overtime.week)}
          {s.overtime.weekHours > 0 && <span className="block text-[12px] text-gray-400 font-normal">{money(s.overtime.weekHours)} س</span>}
        </>
      ) : (
        "—"
      )}
    </td>
  );
  // إضافي الشهر كله (صغير) - the whole month's overtime (small)
  const monthOvertimeCell = (s: EmployeeSalary | undefined) => (
    <td className={`${td} text-[14px] ${s?.overtime.total ? "text-sky-200/80" : "text-gray-600"}`}>
      {s?.overtime.total ? money(s.overtime.total) : "—"}
    </td>
  );
  // العمود الأخير: الإجمالي مع الإضافي - the final column: total with overtime
  const grand = "text-center font-extrabold text-white bg-white/[0.04]";
  // المرتب النهائي (لحد النهارده) - final salary (earned until today)
  const final = "text-center font-extrabold text-emerald-300 bg-emerald-400/[0.07]";
  return (
    <table className="w-full border-separate border-spacing-0 text-[15px] min-[1600px]:text-[17px] leading-[2.2]">
      <thead className="sticky top-0 z-10 bg-card">
        <tr>
          <th className={`${th} text-center w-[140px]`}>كود البصمة</th>
          <th className={`${th} text-start`}>الاسم الكامل</th>
          <th className={`${th} text-center`}>الأجر الشامل</th>
          <th className={`${th} text-center`}>أيام الغياب</th>
          <th className={`${th} text-center`}>خصم الغياب حتى النهارده</th>
          <th
            className={`${th} text-center !whitespace-normal leading-tight !text-sky-300 bg-sky-400/[0.07]`}
            title="إضافي (Salary Adjustment) تاريخه في الأسبوع ده (السبت ← الجمعة)، بيتقبض كاش السبت - مش داخل في المرتب النهائي"
          >
            إضافي هذا الأسبوع
            <span className="block text-[13px] font-normal text-sky-300/70">
              {dailyPay.paidToday ? (
                "(💵 بيتقبض النهارده)"
              ) : (
                <>
                  ({shortDate(dailyPay.week.start)} – {shortDate(dailyPay.week.end)})
                </>
              )}
            </span>
          </th>
          <th className={`${th} text-center`} title="مكافأة + حوافز (داخلة في المرتب)">
            مكافآت
          </th>
          <th className={`${th} text-center !whitespace-normal leading-tight`} title="الجمع اللي اشتغلها × (الشامل ÷ 30) - بتتزود على المرتب النهائي">
            جمع
            <br />
            اشتغلها
          </th>
          <th className={`${th} text-center`} title="خصم، جزاء، تأخير">
            خصومات
          </th>
          <th className={`${th} text-center`} title="سلف الشهر (Loan) + سلفة (Salary Adjustment)">
            سلف
          </th>
          <th className={`${th} text-center`} title="قسط (Salary Adjustment) + قسط القرض">
            أقساط
          </th>
          <th className={`${th} text-center !whitespace-normal leading-tight text-[14px]`} title="إضافي الشهر كله (كل الأسابيع)">
            إضافي
            <br />
            الشهر
          </th>
          <th
            className={`${th} text-center !whitespace-normal leading-tight !text-white bg-white/[0.04]`}
            title="المرتب النهائي + إضافي الشهر كله"
          >
            الإجمالي
            <br />
            مع الإضافي
          </th>
          <th
            className={`${th} text-center !whitespace-normal leading-tight !text-emerald-300 bg-emerald-400/[0.07]`}
            title="الشامل ÷ 30 × الأيام اللي عدّت − الغياب − الخصومات − قسط الشهر + المكافآت + بدل الجمعة (من غير الإضافي)"
          >
            المرتب
            <br />
            النهائي
          </th>
        </tr>
      </thead>
      <tbody>
        {people.map((person) => {
          const s = byId.get(person.id);
          return (
            <tr key={person.id} onClick={() => onPick(person.id)} className="cursor-pointer hover:bg-white/5">
              <NameCells person={person} />
              {!s || s.kind !== "monthly" ? (
                <>
                  <td colSpan={3} className={`${td} text-gray-500`}>
                    المرتب مش متسجل في السيستم
                  </td>
                  {overtimeCell(s)}
                  <td colSpan={5} className={td} />
                  {monthOvertimeCell(s)}
                  <td className={`${td} ${grand} !text-gray-600`}>—</td>
                  <td className={`${td} ${final} !text-gray-600`}>—</td>
                </>
              ) : (
                <>
                  <td className={`${td} text-white font-bold`}>
                    {money(s.total)}
                    {s.mismatch && <span className="ms-1 text-amber-400" title="المرتب في ملف الموظف مختلف عن هيكل المرتب">⚠</span>}
                    <span className="block text-gray-500 text-[12px] font-normal leading-tight">{s.source ? SOURCE_LABEL[s.source] : ""}</span>
                  </td>
                  <td className={`${td} font-bold ${s.absentDays ? "text-statusRed" : "text-gray-600"}`}>{s.absentDays ? money(s.absentDays) : "—"}</td>
                  <td className={`${td} font-bold ${s.absence ? "text-statusRed" : "text-gray-600"}`}>{s.absence ? money(s.absence) : "—"}</td>
                  {overtimeCell(s)}
                  <td className={`${td} font-bold ${s.bonuses ? "text-statusGreen" : "text-gray-600"}`}>
                    {s.bonuses ? <>+ {money(s.bonuses)}</> : "—"}
                  </td>
                  <td className={`${td} font-bold leading-tight ${s.friday.days ? "text-sky-300" : "text-gray-600"}`}>
                    {s.friday.days ? (
                      <>
                        {money(s.friday.days)}
                        <span className="block text-[12px] font-semibold">+ {money(s.friday.amount)}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={`${td} font-bold ${s.deductions ? "text-statusRed" : "text-gray-600"}`}>
                    {s.deductions ? <>− {money(s.deductions)}</> : "—"}
                  </td>
                  <td className={`${td} font-bold ${s.advanceTotal ? "text-statusRed" : "text-gray-600"}`}>
                    {s.advanceTotal ? <>− {money(s.advanceTotal)}</> : "—"}
                  </td>
                  <td className={`${td} font-bold ${s.installments ? "text-amber-400" : "text-gray-600"}`}>
                    {s.installments ? <>− {money(s.installments)}</> : "—"}
                  </td>
                  {monthOvertimeCell(s)}
                  <td className={`${td} ${grand}`}>{money(s.totalWithOvertime)}</td>
                  <td className={`${td} ${final}`}>{money(s.earned)}</td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
      <tfoot className="sticky bottom-0 bg-card">
        <tr className="text-[18px]">
          <td className="border-t border-cardBorder" />
          <td className="px-3 border-t border-cardBorder text-white font-extrabold">
            إجمالي القسم <span className="text-gray-400 font-semibold text-[15px]">({money(totals.monthly)} شهري)</span>
          </td>
          <td className={`${foot} text-white`}>{money(totals.total)}</td>
          <td className="border-t border-cardBorder" />
          <td className={`${foot} text-statusRed`}>{money(totals.absence)}</td>
          <td className={`${foot} ${weekCell} text-sky-300`}>{money(totals.overtimeWeek)}</td>
          <td className={`${foot} text-statusGreen`}>{money(totals.bonuses)}</td>
          <td className={`${foot} text-sky-300 leading-tight`}>
            {money(totals.fridayDays)}
            <span className="block text-[13px]">+ {money(totals.fridayPay)}</span>
          </td>
          <td className={`${foot} text-statusRed`}>{money(totals.deductions)}</td>
          <td className={`${foot} text-statusRed`}>{money(totals.advances)}</td>
          <td className={`${foot} text-amber-400`}>{money(totals.installments)}</td>
          <td className={`${foot} text-sky-200/80 text-[15px]`}>{money(totals.overtime)}</td>
          <td className={`${foot} ${grand}`}>{money(totals.totalWithOvertime)}</td>
          <td className={`${foot} ${final}`}>{money(totals.earned)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

// زرار "📥 تحميل": تقرير حضور الشهر (PNG / PDF) لموظف، أو PDF لكل موظفين القسم (صفحة لكل موظف)
// The "📥 تحميل" button: the month's attendance report (PNG / PDF) for one employee, or a PDF of the whole section
function ReportMenu({
  people,
  month,
  openToday,
  title,
  loadSalaries,
  className,
}: {
  people: EmployeeAttendance[];
  month: string;
  openToday: string | null;
  title: string; // اسم الملف: اسم الموظف أو القسم - the file name: the employee or the section
  loadSalaries: () => Promise<SectionSalaries>;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const single = people.length === 1;
  const run = async (kind: "png" | "pdf") => {
    if (busy) return;
    setOpen(false);
    setFailed(false);
    setBusy(single ? "جاري التجهيز..." : `0/${people.length}`);
    try {
      // ملخص المرتب دايما؛ لو المرتبات مجتش التقرير بيطلع برضه ومكتوب فيه "مش متاحة"
      // The salary summary is always in; if salaries fail the report still comes out, marked "unavailable"
      const salaries = await loadSalaries().catch(() => null);
      const items = people.map((person) => ({ person, salary: salaries ? salaries.people.find((s) => s.id === person.id) : null }));
      const common = { month, openToday };
      if (kind === "png") await exportPng(items[0], common);
      else await exportPdf(items, common, title, (done) => !single && setBusy(`${done}/${people.length}`));
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };
  const option = "w-full text-start rounded-lg px-3 py-1.5 text-[16px] font-semibold text-gray-100 hover:bg-white/10";
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => !busy && setOpen((v) => !v)}
        disabled={!!busy}
        title={failed ? "التحميل فشل — جرب تاني" : undefined}
        className={`${className} flex items-center gap-2 border border-cardBorder bg-background/70 text-gray-200 hover:border-gray-500`}
      >
        {busy ? <Loader2 size={18} className="animate-spin" /> : <span>📥</span>}
        {busy ?? (failed ? "⚠ جرب تاني" : "تحميل")}
      </button>
      {open && (
        <div className="absolute z-30 top-full mt-2 end-0 w-[240px] rounded-xl border border-cardBorder bg-card p-2 shadow-2xl flex flex-col gap-1">
          {single && (
            <button type="button" className={option} onClick={() => run("png")}>
              🖼️ صورة (PNG)
            </button>
          )}
          <button type="button" className={option} onClick={() => run("pdf")}>
            📄 ملف (PDF){!single && <span className="text-gray-400 text-[14px]"> — كل الموظفين</span>}
          </button>
        </div>
      )}
    </div>
  );
}

// تفاصيل موظف - one employee
function EmployeeView({
  person,
  onBack,
  showSalary,
  onToggleSalary,
  salary,
  salaryState,
  openToday,
  month,
  loadSalaries,
}: {
  person: EmployeeAttendance;
  openToday: string | null;
  month: string;
  loadSalaries: () => Promise<SectionSalaries>;
  onBack: () => void;
  showSalary: boolean;
  onToggleSalary: () => void;
  salary: EmployeeSalary | undefined;
  salaryState: SalaryState;
}) {
  const info = (label: string, value: string | null, ltr = false) => (
    <p className="flex items-center justify-between gap-4 border-b border-cardBorder/60 py-1.5">
      <span className="text-gray-400">{label}</span>
      <span dir={ltr ? "ltr" : undefined} className={`text-white font-semibold ${ltr ? "font-numbers tabular-nums" : ""}`}>
        {value || "—"}
      </span>
    </p>
  );
  return (
    <div className="p-5 flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="self-start flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-4 py-1.5 text-gray-200 font-semibold text-[17px] hover:border-gray-500"
      >
        <ArrowRight size={20} />
        رجوع للقايمة
      </button>
      <div className="grid gap-5" style={{ gridTemplateColumns: "minmax(0,5fr) minmax(0,7fr)" }}>
        <div className="flex flex-col gap-4 text-[17px]">
          <div>
            <h3 className="text-[26px] font-extrabold text-white leading-[1.6]">{person.name}</h3>
            {/* اسمه في ERPNext لو اسم العرض مختلف - his ERPNext name when the display name differs */}
            {person.erpName && <p className="text-[14px] text-gray-400 -mt-1 mb-1">{person.erpName}</p>}
            {info("كود البصمة", person.code, true)}
            {info("Employee ID", person.id, true)}
            {info("القسم", person.section)}
            {/* القسم جه منين - where the section came from */}
            <p className="text-[14px] text-gray-500 py-1">القسم من: {SECTION_FROM[person.sectionFrom]}</p>
            <div className="flex items-center justify-between gap-4 py-1.5">
              <span className="text-gray-400">النهارده</span>
              <TodayPill status={person.today} punch={person.todayFirstPunch} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-background border border-cardBorder text-center py-2">
              <p className="text-[34px] font-extrabold text-statusGreen leading-tight">{n(person.presentDays)}</p>
              <p className="text-gray-400">يوم حضور</p>
            </div>
            <div className="rounded-xl bg-background border border-cardBorder text-center py-2">
              <p className={`text-[34px] font-extrabold leading-tight ${person.absentDays ? "text-statusRed" : "text-gray-500"}`}>
                {n(person.absentDays)}
              </p>
              <p className="text-gray-400">يوم غياب</p>
            </div>
          </div>
          <div className="rounded-xl bg-background border border-cardBorder p-3">
            <p className="text-gray-400 font-semibold mb-1">أيام الغياب</p>
            <p className={`leading-[1.9] ${person.absentDates.length ? "text-statusRed font-semibold" : "text-gray-500"}`}>
              {person.absentDates.length ? person.absentDates.map(formatDayName).join("، ") : "مفيش غياب الشهر ده"}
            </p>
            {person.leaveDays > 0 && <p className="text-gray-400 mt-1">إجازة: {n(person.leaveDays)} يوم</p>}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <MonthCalendar person={person} openToday={openToday} />
          <div className="self-start flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleSalary}
              className={`rounded-xl border px-4 py-1.5 font-bold text-[17px] ${
                showSalary ? "border-amber-400/60 bg-amber-400/15 text-amber-300" : "border-cardBorder bg-background/70 text-gray-200 hover:border-gray-500"
              }`}
            >
              💰 المرتب
            </button>
            <ReportMenu
              people={[person]}
              month={month}
              openToday={openToday}
              title={person.name}
              loadSalaries={loadSalaries}
              className="rounded-xl px-4 py-1.5 font-bold text-[17px]"
            />
          </div>
          {showSalary && <SalaryCard salary={salary} state={salaryState} />}
        </div>
      </div>
    </div>
  );
}

// زرار تنزيل كشف Excel (بيتعمل على السيرفر من نفس الأرقام) مع spinner لحد ما يخلص
// A download button for an Excel sheet (built on the server from the same numbers), with a spinner while it builds
function ExportButton({ url, label, tone }: { url: string; label: string; tone: "green" | "amber" }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(url, { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // اسم الملف من Content-Disposition (filename*) - the file name from Content-Disposition
      const header = res.headers.get("Content-Disposition") ?? "";
      const match = header.match(/filename\*=UTF-8''([^;]+)/i);
      const name = match ? decodeURIComponent(match[1]) : "export.xlsx";
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      title={failed ? "التنزيل فشل — جرب تاني" : undefined}
      className={`export-btn export-btn--${tone} flex items-center gap-2 rounded-full px-4 font-bold text-[16px] leading-[2.1]`}
    >
      {busy ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
      {failed ? "⚠ جرب تاني" : label}
    </button>
  );
}

// لوحة تفاصيل قسم حضور: قايمة الموظفين، والضغط على اسم يفتح تفاصيله
// An attendance section's panel: the employee list; clicking a name opens that employee
export default function AttendanceDetailsPanel({ section, onClose }: { section: string; onClose: () => void }) {
  // الشهر المختار مشترك مع الداشبورد وهيدر العملاء (نفس المتجر و?month=) - shared picked month (same store + ?month=)
  const [selectedMonth, setSelectedMonth] = useSelectedMonth();
  const { data, error } = useSWR<AttendanceDetails>(`/api/attendance/details?section=${encodeURIComponent(section)}&month=${selectedMonth}`, fetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
    keepPreviousData: true,
  });
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  useIdleClose(onClose);

  // المرتبات: بتتجاب بس بعد الزرار، ومن غير SWR عشان تتمسح من الذاكرة لما اللوحة تتقفل
  // Salaries: fetched only after the button, without SWR so they are gone from memory when the panel closes
  const [showSalary, setShowSalary] = useState(false);
  const [salaryState, setSalaryState] = useState<SalaryState>({ data: null, error: false });
  const salaryLoaded = salaryState.data !== null;
  // تغيير الشهر = المرتبات بتتعاد (الموظف المختار بيفضل) - a month change reloads salaries (the picked employee stays)
  useEffect(() => {
    setSalaryState({ data: null, error: false });
  }, [selectedMonth]);
  useEffect(() => {
    if (!showSalary || salaryLoaded) return;
    let cancelled = false;
    setSalaryState({ data: null, error: false });
    fetch(`/api/salaries?section=${encodeURIComponent(section)}&month=${selectedMonth}`, { cache: "no-store", credentials: "same-origin" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SectionSalaries>;
      })
      .then((data) => !cancelled && setSalaryState({ data, error: false }))
      .catch(() => !cancelled && setSalaryState({ data: null, error: true }));
    return () => {
      cancelled = true;
    };
  }, [showSalary, salaryLoaded, section, selectedMonth]);
  const toggleSalary = () => setShowSalary((v) => !v);
  // للتقرير: المرتبات اللي اتجابت، أو تتجاب دلوقتي من غير ما تتخزن - for the report: the loaded salaries, or fetched now
  const loadSalaries = async (): Promise<SectionSalaries> => {
    if (salaryState.data) return salaryState.data;
    const res = await fetch(`/api/salaries?section=${encodeURIComponent(section)}&month=${selectedMonth}`, { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  const person = employeeId ? data?.people.find((p) => p.id === employeeId) : undefined;
  const pill = "flex items-center gap-2 rounded-full px-4 font-bold text-[18px] leading-[1.9]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="w-full h-full max-w-[1880px] bg-card border border-cardBorder rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* العنوان وإجماليات القسم - header and the section totals */}
        <div className="shrink-0 flex items-center gap-4 px-5 py-3 border-b border-cardBorder">
          <Users size={26} className="text-brandOrange shrink-0" />
          <h2 className="font-extrabold text-white text-[26px] leading-[1.6] whitespace-nowrap">
            حضور {data?.section.label ?? ""}
          </h2>
          {/* منتقي الشهر مكان "شهر …" القديم (نفس المكان والحجم) - the month picker where the old "شهر …" subtitle was */}
          <MonthPicker value={selectedMonth} onChange={setSelectedMonth} />
          <div className="ms-auto flex items-center gap-3 whitespace-nowrap">
            {data && (
              <>
                <span className={`${pill} bg-statusGreen/15 text-statusGreen`}>حاضر {n(data.section.present)}</span>
                <span className={`${pill} bg-statusRed/15 text-statusRed`}>غائب {n(data.section.absent)}</span>
                <span className={`${pill} bg-gray-500/20 text-gray-300`}>إجازة {n(data.section.leave)}</span>
                {!person && (
                  <button
                    type="button"
                    onClick={toggleSalary}
                    className={`${pill} border ${
                      showSalary ? "border-amber-400/60 bg-amber-400/15 text-amber-300" : "border-cardBorder bg-background/70 text-gray-200 hover:border-gray-500"
                    }`}
                  >
                    💰 المرتبات
                  </button>
                )}
                {!person && data.people.length > 0 && (
                  <ReportMenu
                    people={data.people}
                    month={data.month}
                    openToday={section === "daily" && data.month === currentMonth() ? data.today : null}
                    title={data.section.label}
                    loadSalaries={loadSalaries}
                    className={pill}
                  />
                )}
                {/* تصدير الكشوف (بيظهر مع المرتبات بس) - sheet exports (only with the salaries on) */}
                {/* كشف المرتبات (كل الشهريين) في لوحة "خارج البصمة" بس - the full salary sheet, only in the outside panel */}
                {showSalary && section === "outside" && (
                  <ExportButton url={`/api/salaries/export?month=${selectedMonth}`} label="كشف المرتبات (Excel)" tone="green" />
                )}
                {showSalary && section === "daily" && (
                  <ExportButton url={`/api/salaries/export-daily?month=${selectedMonth}`} label="كشف اليومية (Excel)" tone="amber" />
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white hover:border-gray-500"
            >
              <X size={26} />
            </button>
          </div>
        </div>

        {/* المحتوى (بيعمل scroll جوه اللوحة) - content (scrolls inside the panel) */}
        <div className="flex-1 min-h-0 overflow-auto">
          {!data ? (
            <div className="h-full flex items-center justify-center text-xl text-gray-400">
              {error ? "غير متصل — جرب تاني بعد شوية" : "جاري تحميل التفاصيل..."}
            </div>
          ) : person ? (
            <EmployeeView
              person={person}
              onBack={() => setEmployeeId(null)}
              showSalary={showSalary}
              onToggleSalary={toggleSalary}
              salary={salaryState.data?.people.find((p) => p.id === person.id)}
              salaryState={salaryState}
              openToday={section === "daily" && data.month === currentMonth() ? data.today : null}
              month={data.month}
              loadSalaries={loadSalaries}
            />
          ) : showSalary ? (
            <SectionSalaryList data={data} state={salaryState} onPick={setEmployeeId} />
          ) : (
            <>
              <NotPunchedToday data={data} />
              <SectionList data={data} onPick={setEmployeeId} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
