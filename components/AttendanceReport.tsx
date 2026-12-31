"use client";

// ورقة تقرير الموظف لشهر (صفحة A4 عرضي واحدة، خلفية بيضا للطباعة)
// One employee's monthly report (one landscape A4 page, white and print-friendly)
import { DayStatus, EmployeeAttendance, EmployeeDay, EmployeeSalary } from "@/lib/types";
import { formatDayName, formatNumber, formatTime12 } from "@/lib/format";
import { HrSheet, INK, Ltr, slashDate, TONE, WIDE } from "./ready-reports/hr-sheet";
import { monthName } from "./SalesCommon";

type Tone = { bg: string; border: string; text: string; note: string };

// ألوان فاتحة للطباعة - light print colours
const T = {
  card: "#f6f8fb",
  border: "#d5dde8",
  text: "#0f172a",
  muted: "#4b5870",
  heading: "#1e293b",
  green: "#15803d",
  red: "#dc2626",
  amber: "#b45309",
  sky: "#0369a1",
  // فاتحة، والغياب بس غامق: بيتميز في الطباعة الأبيض وأسود - light, absence alone is dark: it stands out in a black and white print
  cell: {
    present: { bg: TONE.present.background, border: "#5FAF7C", text: TONE.present.color, note: TONE.present.color },
    absent: { bg: TONE.absent.background, border: "#8E1414", text: "#ffffff", note: "#ffffff" },
    half: { bg: TONE.half.background, border: "#D98A06", text: TONE.half.color, note: TONE.half.color },
    quarter: { bg: TONE.quarter.background, border: "#8B5CF6", text: TONE.quarter.color, note: TONE.quarter.color },
    leave: { bg: TONE.leave.background, border: "#5B86D6", text: TONE.leave.color, note: TONE.leave.color },
    friday: { bg: "#CDEFEA", border: "#0F766E", text: "#0B4F49", note: "#0B4F49" },
    off: { bg: TONE.off.background, border: "#B4BAC6", text: TONE.off.color, note: TONE.off.color },
    empty: { bg: "#ffffff", border: "#d9e0ea", text: "#a3aec0", note: "#a3aec0" },
  } satisfies Record<string, Tone>,
};

const WEEK_HEADER = ["السبت", "الأحد", "الاتنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
const CELL_NOTE: Partial<Record<DayStatus, string>> = { absent: "غائب", leave: "إجازة", off: "جمعة", holiday: "إجازة رسمية" };

const fmt = (value: number) => formatNumber(Math.round(value * 100) / 100);

// "نوفمبر 2026"
export const reportMonth = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;

function dayTone(day: EmployeeDay, open: boolean): Tone {
  if (day.quarter) return T.cell.quarter;
  if (day.fridayWork) return T.cell.friday;
  if (day.half) return T.cell.half;
  if (open) return T.cell.empty;
  if (day.status === "present") return T.cell.present;
  if (day.status === "absent") return T.cell.absent;
  if (day.status === "leave") return T.cell.leave;
  if (day.status === "off" || day.status === "holiday") return T.cell.off;
  return T.cell.empty;
}

// التقويم بيملا العمود كله (الصفوف 1fr) - the calendar fills its whole column (rows are 1fr)
function Calendar({ person, openToday }: { person: EmployeeAttendance; openToday: string | null }) {
  const first = person.days[0]?.date;
  const offset = first ? (new Date(`${first}T00:00:00Z`).getUTCDay() + 1) % 7 : 0; // السبت = 0
  const weeks = Math.ceil((offset + person.days.length) / 7);
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6 }}>
        {WEEK_HEADER.map((d) => (
          <p key={d} style={{ textAlign: "center", color: T.heading, fontWeight: 800, fontSize: 14, margin: 0 }}>
            {d}
          </p>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gridTemplateRows: `repeat(${weeks}, 1fr)`, gap: 6 }}>
        {Array.from({ length: offset }, (_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {person.days.map((day) => {
          const open = day.date === openToday && day.status === "absent";
          const tone = dayTone(day, open);
          const punch = !day.fridayWork && !!day.firstPunch && day.status !== "future";
          const note = day.fridayWork ? "جمعة شغل" : punch ? formatTime12(day.firstPunch) : open ? "النهارده" : CELL_NOTE[day.status] ?? "";
          const half = day.half || day.fridayWork === 0.5;
          return (
            <div
              key={day.date}
              style={{
                borderRadius: 8,
                border: `1.5px solid ${tone.border}`,
                background: tone.bg,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                lineHeight: 1.3,
              }}
            >
              <span dir="ltr" style={{ fontWeight: 800, fontSize: 20, color: tone.text }}>
                {Number(day.date.slice(8))}
                {half && <span style={{ fontSize: 14, color: tone.note }}> ½</span>}
                {day.quarter && <span style={{ fontSize: 14, color: tone.note }}> ¼</span>}
              </span>
              {note && (
                <span dir={punch ? "ltr" : undefined} style={{ fontSize: 13, fontWeight: 700, color: tone.note }}>
                  {note}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <Legend />
    </div>
  );
}

function Legend() {
  const item = (tone: Tone, label: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <i style={{ width: 14, height: 14, borderRadius: 4, background: tone.bg, border: `1.5px solid ${tone.border}`, display: "inline-block" }} />
      {label}
    </span>
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", fontSize: 12.5, color: T.muted }}>
      {item(T.cell.present, "حاضر (وقت أول بصمة)")}
      {item(T.cell.absent, "غائب")}
      {item(T.cell.half, "نص يوم")}
      {item(T.cell.quarter, "ربع يوم")}
      {item(T.cell.friday, "جمعة شغل")}
      {item(T.cell.leave, "إجازة")}
      {item(T.cell.off, "جمعة / إجازة رسمية")}
      {item(T.cell.empty, "لسه / قبل البصمة أو التعيين")}
    </div>
  );
}

type Row = [label: string, value: number, sign: "" | "+" | "−", color: string, unit?: string];

// ملخص المرتب (نفس أرقام لوحة المرتب) - the salary summary (same numbers as the salary panel)
// salary: undefined = مش متسجل، null = المرتبات مش متاحة - undefined = not recorded, null = salaries unavailable
function SalaryBox({ salary }: { salary: EmployeeSalary | null | undefined }) {
  const box = {
    flex: 1,
    minHeight: 0,
    border: `2.5px solid ${T.amber}`,
    borderRadius: 12,
    background: "#fffbf3",
    padding: "10px 16px",
    display: "flex",
    flexDirection: "column",
  } as const;
  const title = <p style={{ margin: "0 0 4px", color: "#92400e", fontWeight: 900, fontSize: 18 }}>💰 ملخص المرتب</p>;
  if (!salary || salary.kind === "none") {
    return (
      <div style={box}>
        {title}
        <p style={{ margin: "auto 0", textAlign: "center", color: T.muted, fontSize: 16, fontWeight: 600 }}>
          {salary === null ? "المرتبات مش متاحة دلوقتي" : salary?.kind === "daily" ? "اليومية مش متسجلة" : "المرتب مش متسجل في السيستم"}
        </p>
      </div>
    );
  }
  const daily = salary.kind === "daily";
  const week = daily ? salary.weeks.find((w) => w.shown) : undefined;
  const rows: Row[] = daily
    ? [
        ["قيمة اليوم (اليومية)", salary.dailyRate, "", T.text, " ج.م / يوم"],
        ["أيام الحضور", salary.presentDays, "", T.green],
        ["أيام الغياب", salary.absentDays, "", T.red],
        ["أجر الأيام (الأيام × اليومية)", salary.presentDays * salary.dailyRate, "", T.text],
        // خصومات اليومية جواها السلف، والسلف ليها سطرها - a daily worker's deductions include the advances, which have their own line
        ["الخصومات", salary.deductions - salary.advanceTotal, "−", T.red],
        ["السلف", salary.advanceTotal, "−", T.red],
        ["المكافآت", salary.bonuses, "+", T.green],
      ]
    : [
        ["الأجر الشامل", salary.total, "", T.text],
        ["قيمة اليوم (الشامل ÷ 30)", salary.perDay, "", T.text, " ج.م / يوم"],
        ["أيام الغياب", salary.absentDays, "", T.red],
        ["خصم الغياب", salary.absence, "−", T.red],
        ["الخصومات", salary.deductions, "−", T.red],
        ["السلف", salary.advanceTotal, "−", T.red],
        ["الأقساط", salary.installments, "−", T.red],
        ["المكافآت", salary.bonuses, "+", T.green],
        ...(salary.friday.amount > 0 ? ([["بدل الجمعة", salary.friday.amount, "+", T.sky]] as Row[]) : []),
      ];
  return (
    <div style={box}>
      {title}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-evenly" }}>
        {rows.map(([label, value, sign, color, unit]) => (
          <p
            key={label}
            style={{ margin: 0, display: "flex", justifyContent: "space-between", borderBottom: `1px solid ${T.border}`, padding: "1px 0", fontSize: 14.5, lineHeight: 1.45 }}
          >
            <span style={{ color: T.heading, fontWeight: 600 }}>{label}</span>
            <span dir="ltr" style={{ fontWeight: 800, color: value ? color : T.muted }}>
              {value && sign ? `${sign} ` : ""}
              {fmt(value)}
              {unit && <span dir="rtl" style={{ marginLeft: 5 }}>{unit}</span>}
            </span>
          </p>
        ))}
        {week && (
          <p style={{ margin: 0, display: "flex", justifyContent: "space-between", padding: "2px 0", fontSize: 15 }}>
            <span style={{ color: T.text, fontWeight: 700 }}>
              مستحق الأسبوع ({formatDayName(week.start)} ← {formatDayName(week.end)})
            </span>
            <span dir="ltr" style={{ fontWeight: 800, color: T.green }}>
              {fmt(week.total)}
            </span>
          </p>
        )}
      </div>
      <div
        style={{
          marginTop: 6,
          borderRadius: 10,
          background: "#16A34A",
          border: "2px solid #128a3e",
          padding: "2px 14px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span style={{ fontWeight: 900, fontSize: 20, color: "#ffffff" }}>المرتب حتى الآن</span>
        <span style={{ fontWeight: 900, fontSize: 34, color: "#ffffff", lineHeight: 1.5 }}>
          <span dir="ltr">{fmt(salary.earned)}</span> <span style={{ fontSize: 16, color: "#e7f8ee" }}>ج.م</span>
        </span>
      </div>
      {salary.overtime.unpaid > 0 && (
        <p style={{ margin: "3px 0 0", display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 800, color: T.text }}>
          <span>+ إضافي الأسبوع ده {fmt(salary.overtime.unpaid)} = الإجمالي</span>
          <span dir="ltr">{fmt(salary.totalWithOvertime)}</span>
        </p>
      )}
    </div>
  );
}

export function AttendanceReport({
  person,
  month,
  openToday,
  salary,
  logo,
}: {
  logo: string;
  person: EmployeeAttendance;
  month: string;
  openToday: string | null;
  salary: EmployeeSalary | null | undefined;
}) {
  // قيمة اليوم: الشامل ÷ 30 (زي لوحة المرتب)، أو اليومية لعمال اليومية - the day value (the daily rate for daily workers)
  const dayValue = !salary || salary.kind === "none" ? 0 : salary.kind === "daily" ? salary.dailyRate : salary.perDay;
  const fridays = person.days.reduce((s, d) => s + (d.fridayWork ?? 0), 0);
  const halves = person.days.filter((d) => d.half).length;
  const quarters = person.days.filter((d) => d.quarter).length;
  const info = (label: string, value: string | null, ltr = false) => (
    <span style={{ display: "inline-flex", gap: 6, whiteSpace: "nowrap", background: T.card, border: `1px solid ${T.border}`, borderRadius: 999, padding: "0 12px" }}>
      <span style={{ color: T.muted }}>{label}</span>
      <span dir={ltr ? "ltr" : undefined} style={{ color: T.text, fontWeight: 700 }}>
        {value || "—"}
      </span>
    </span>
  );
  const first = person.days[0]?.date;
  const last = person.days.filter((d) => d.status !== "future").at(-1)?.date;
  return (
    <HrSheet size={WIDE} logo={logo} title="تقرير الموظف" sub={`شهر ${reportMonth(month)}`} date={first && last ? <>من <Ltr>{slashDate(first)}</Ltr> إلى <Ltr>{slashDate(last)}</Ltr></> : reportMonth(month)} stats={[
      { label: "أيام الحضور", value: fmt(person.presentDays), tone: "present" },
      { label: "أيام الغياب", value: fmt(person.absentDays), tone: "absent" },
      { label: "إجازة", value: fmt(person.leaveDays), tone: "leave" },
      { label: "جمع اشتغلها", value: fmt(fridays), tone: "off" },
      { label: "نص يوم", value: fmt(halves), tone: "half" },
      ...(quarters ? [{ label: "ربع يوم", value: fmt(quarters), tone: "quarter" as const }] : []),
    ]}>
     <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: 8, textAlign: "right", color: T.text, fontWeight: 500, lineHeight: 1.5 }}>
      {/* الاسم والبيانات - the name and details */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, background: INK.tint, borderInlineStart: `6px solid ${INK.orange}`, borderRadius: 6, padding: "2px 12px" }}>
        <p style={{ margin: 0, minWidth: 0, fontSize: 21, fontWeight: 900, lineHeight: 1.5, color: INK.navy, whiteSpace: "nowrap" }}>{person.name}</p>
        <div style={{ marginInlineStart: "auto", flexShrink: 0, display: "flex", gap: 8, fontSize: 13, lineHeight: 1.8 }}>
          {info("كود البصمة", person.code, true)}
          {dayValue > 0 && (
            <span
              style={{ display: "inline-flex", gap: 6, whiteSpace: "nowrap", background: "#fff7e6", border: `1.5px solid ${T.amber}`, borderRadius: 999, padding: "0 12px" }}
            >
              <span style={{ color: "#92400e", fontWeight: 700 }}>قيمة اليوم</span>
              <span style={{ color: T.text, fontWeight: 800 }}>
                <span dir="ltr">{fmt(dayValue)}</span> ج.م / يوم
              </span>
            </span>
          )}
          {info("Employee ID", person.id, true)}
          {info("القسم", person.section)}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 20 }}>
        {/* الملخص والمرتب (اليمين) - summary + salary (right) */}
        <div style={{ width: 430, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: T.card, border: `1.5px solid ${T.border}`, borderRadius: 12, padding: "4px 14px" }}>
            <p style={{ margin: 0, fontWeight: 900, color: T.heading, fontSize: 14 }}>أيام الغياب</p>
            <p style={{ margin: 0, lineHeight: 1.7, fontSize: 14, fontWeight: 600, color: person.absentDates.length ? T.red : T.muted }}>
              {person.absentDates.length ? person.absentDates.map(formatDayName).join("، ") : "مفيش غياب الشهر ده"}
            </p>
          </div>
          <SalaryBox salary={salary} />
        </div>

        {/* التقويم (الشمال) - calendar (left) */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <Calendar person={person} openToday={openToday} />
        </div>
      </div>
     </div>
    </HrSheet>
  );
}
