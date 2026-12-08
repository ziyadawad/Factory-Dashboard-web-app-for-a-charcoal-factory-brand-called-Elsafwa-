"use client";

// لوحة "📥 تقارير الحضور والمرتبات" (من عنوان كارت "حضور عمال"): 5 دواير كبيرة، كل واحدة بتطلع تقرير PDF أو Excel
// الأرقام كلها من السيرفر (/api/hr-reports) بنفس دوال الداشبورد - every number comes from the server's dashboard functions
// The "📥 تقارير الحضور والمرتبات" panel (from the "حضور عمال" card title): 5 big round tiles, each a PDF or Excel report
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { CalendarDays, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Loader2, Search, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { useIdleClose } from "@/lib/useIdleClose";
import { formatDayName } from "@/lib/format";
import type { HrReport, ReportEmployee, ReportKind } from "@/lib/hr-report-types";
import MonthPicker from "./customers/MonthPicker";
import { downloadReportPdf, saveBlob } from "./hr-report-pdf";

const ambient = dashboardConfig.sizes.ambient;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// تاريخ النهارده بتوقيت القاهرة - today's date in Cairo
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
// أول أسبوع القبض (السبت) - the pay week's first day (Saturday)
const weekStartOf = (date: string) => {
  const start = Math.max(0, WEEKDAYS.indexOf(dashboardConfig.salaries.dailyWeekStart));
  return addDays(date, -((weekdayOf(date) - start + 7) % 7));
};
// يوم القبض = الأسبوع اللي خلص؛ غير كده = الأسبوع ده (نفس قاعدة اللوحة) - pay day = the finished week; else this week
const defaultWeek = () => {
  const today = cairoToday();
  return WEEKDAYS[weekdayOf(today)] === dashboardConfig.salaries.dailyPayDay ? weekStartOf(addDays(today, -1)) : weekStartOf(today);
};
const dm = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`;

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// اسم الملف من Content-Disposition - the file name from Content-Disposition
function fileNameOf(res: Response, fallback: string) {
  const header = res.headers.get("Content-Disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  return star ? decodeURIComponent(star[1]) : fallback;
}

type Format = "pdf" | "xlsx";
type Busy = { kind: ReportKind; format: Format; note: string } | null;

// ===== المنتقيات - pickers =====
const controlClass =
  "h-[38px] rounded-xl border border-cardBorder bg-card/80 text-white px-3 max-[1599px]:px-2 font-bold text-[15px] max-[1599px]:text-[13px] focus:outline-none focus:border-brandOrange";

// يوم: أسهم لليوم اللي قبل / بعد، والتاريخ بالعربي، والضغط عليه يفتح تقويم المتصفح
// A day: arrows for the previous / next day, the date in Arabic; clicking it opens the browser's calendar
function DatePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const today = cairoToday();
  const inputRef = useRef<HTMLInputElement>(null);
  const openCalendar = () => {
    try {
      inputRef.current?.showPicker();
    } catch {
      inputRef.current?.focus();
    }
  };
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={() => onChange(addDays(value, -1))} className={`${controlClass} !px-2`} aria-label="اليوم اللي قبل">
        <ChevronRight size={18} />
      </button>
      <button type="button" onClick={openCalendar} className={`${controlClass} relative flex items-center gap-2 whitespace-nowrap`}>
        <CalendarDays size={16} className="text-brandOrange shrink-0" />
        {formatDayName(value)}/{value.slice(0, 4)}
        <input
          ref={inputRef}
          type="date"
          value={value}
          max={today}
          tabIndex={-1}
          aria-hidden
          onChange={(e) => e.target.value && onChange(e.target.value > today ? today : e.target.value)}
          className="absolute inset-0 opacity-0 pointer-events-none [color-scheme:dark]"
        />
      </button>
      <button
        type="button"
        disabled={value >= today}
        onClick={() => onChange(addDays(value, 1))}
        className={`${controlClass} !px-2 disabled:opacity-30`}
        aria-label="اليوم اللي بعد"
      >
        <ChevronLeft size={18} />
      </button>
    </div>
  );
}

function WeekPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const latest = weekStartOf(cairoToday());
  const end = addDays(value, 6);
  return (
    <div className="flex items-center gap-1.5">
      {/* RTL: السهم اليمين = الأسبوع اللي قبل - in RTL the right arrow goes back */}
      <button type="button" onClick={() => onChange(addDays(value, -7))} className={`${controlClass} !px-2`} aria-label="الأسبوع اللي قبل">
        <ChevronRight size={18} />
      </button>
      <span className={`${controlClass} flex items-center whitespace-nowrap`}>
        السبت {dm(value)} ← الجمعة {dm(end)}
      </span>
      <button
        type="button"
        disabled={value >= latest}
        onClick={() => onChange(addDays(value, 7))}
        className={`${controlClass} !px-2 disabled:opacity-30`}
        aria-label="الأسبوع اللي بعد"
      >
        <ChevronLeft size={18} />
      </button>
    </div>
  );
}

function EmployeePicker({ value, onChange }: { value: ReportEmployee | null; onChange: (v: ReportEmployee) => void }) {
  const { data, error, isLoading } = useSWR<ReportEmployee[]>("/api/hr-reports?kind=employees", fetcher, { revalidateOnFocus: false });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);
  const matches = useMemo(() => {
    const q = query.trim();
    const list = data ?? [];
    return (q ? list.filter((e) => e.name.includes(q) || (e.code ?? "").includes(q) || e.section.includes(q)) : list).slice(0, 60);
  }, [data, query]);
  return (
    <div ref={boxRef} className="relative w-full max-w-[280px]">
      <div className={`${controlClass} flex items-center gap-2`}>
        <Search size={16} className="text-gray-400 shrink-0" />
        <input
          value={open ? query : value ? `${value.name}${value.code ? ` (${value.code})` : ""}` : query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setQuery("");
            setOpen(true);
          }}
          placeholder={isLoading ? "بيحمّل الموظفين…" : error ? "الموظفين مش متاحين" : "دوّر بالاسم أو الكود"}
          className="flex-1 min-w-0 bg-transparent focus:outline-none placeholder:text-gray-500 placeholder:font-normal"
        />
      </div>
      {open && data && (
        <div className="absolute z-20 top-[42px] inset-x-0 max-h-[260px] overflow-y-auto rounded-xl border border-cardBorder bg-card shadow-2xl">
          {matches.length === 0 ? (
            <p className="px-3 py-2 text-gray-400">مفيش نتايج</p>
          ) : (
            matches.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  onChange(e);
                  setOpen(false);
                }}
                className={`w-full text-start px-3 py-1.5 hover:bg-white/5 flex items-baseline gap-2 ${value?.id === e.id ? "bg-brandOrange/10" : ""}`}
              >
                <span className="font-bold text-white truncate">{e.name}</span>
                <span className="text-gray-500 text-sm whitespace-nowrap">
                  {e.code ? <span dir="ltr">{e.code}</span> : null} · {e.section}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ===== الدايرة - a report tile =====
function Tile({
  emoji,
  title,
  description,
  glow,
  control,
  disabled,
  busy,
  error,
  onRun,
  hint,
}: {
  emoji: string;
  title: string;
  description: string;
  glow: string;
  control: ReactNode;
  disabled?: boolean;
  busy: { format: Format; note: string } | null;
  error: string | null;
  onRun: (format: Format) => void;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3 min-w-0">
      <button
        type="button"
        disabled={disabled || !!busy}
        onClick={() => onRun("pdf")}
        title="تنزيل PDF"
        className="report-tile w-[172px] h-[172px] min-[1600px]:w-[210px] min-[1600px]:h-[210px] shrink-0 rounded-full border-2 border-cardBorder flex flex-col items-center justify-center text-center px-4 min-[1600px]:px-5 gap-1 disabled:cursor-progress"
        style={{ ["--glow" as string]: glow, background: `radial-gradient(circle at 50% 30%, color-mix(in srgb, ${glow} 22%, #161b26), #10141c 72%)` }}
      >
        <span className="text-[38px] min-[1600px]:text-[46px] leading-none">{emoji}</span>
        <span className="font-extrabold text-white text-[14.5px] min-[1600px]:text-[16px] leading-snug">{title}</span>
        <span className="text-gray-400 text-[11.5px] min-[1600px]:text-[12.5px] leading-snug">{description}</span>
      </button>
      <div className="flex flex-col items-center gap-2 w-full">
        {control}
        <div className="flex items-center gap-2">
          {(["pdf", "xlsx"] as Format[]).map((format) => (
            <button
              key={format}
              type="button"
              disabled={disabled || !!busy}
              onClick={() => onRun(format)}
              className={`export-btn ${format === "pdf" ? "export-btn--amber" : "export-btn--green"} h-[36px] rounded-xl px-4 flex items-center gap-1.5 font-bold text-[14px]`}
            >
              {busy?.format === format ? <Loader2 size={16} className="animate-spin" /> : format === "pdf" ? <FileText size={16} /> : <FileSpreadsheet size={16} />}
              {format === "pdf" ? "PDF" : "Excel"}
            </button>
          ))}
        </div>
        <p className={`text-[13px] min-h-[20px] text-center ${error ? "text-statusRed" : "text-gray-400"}`}>{error ?? busy?.note ?? hint ?? ""}</p>
      </div>
    </div>
  );
}

export default function HrReportsPanel({ onClose }: { onClose: () => void }) {
  const [date, setDate] = useState(cairoToday);
  const [week, setWeek] = useState(defaultWeek);
  const [salaryMonth, setSalaryMonth] = useState(() => cairoToday().slice(0, 7));
  const [employeeMonth, setEmployeeMonth] = useState(() => cairoToday().slice(0, 7));
  const [employee, setEmployee] = useState<ReportEmployee | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<Partial<Record<ReportKind, string>>>({});
  // وهو بيجهّز التقرير اللوحة متقفلش لوحدها - the panel never idles out while a report is being built
  const busyRef = useRef(false);
  busyRef.current = busy !== null;
  useIdleClose(() => (busyRef.current ? false : onClose()));

  const run = async (kind: ReportKind, params: Record<string, string>, format: Format) => {
    if (busyRef.current) return;
    setErrors((e) => ({ ...e, [kind]: undefined }));
    setBusy({ kind, format, note: "بيجمع الأرقام من ERPNext…" });
    const query = new URLSearchParams({ kind, ...params, ...(format === "xlsx" ? { format: "xlsx" } : {}) });
    try {
      const res = await fetch(`/api/hr-reports?${query}`);
      if (!res.ok) throw new Error(res.status === 401 ? "لازم تسجّل دخول تاني" : res.status === 404 ? "مش لاقي البيانات" : "ERPNext مش بيرد، جرّب تاني");
      if (format === "xlsx") {
        saveBlob(await res.blob(), fileNameOf(res, `${kind}.xlsx`));
      } else {
        const report = (await res.json()) as HrReport;
        setBusy({ kind, format, note: "بيجهّز الصفحات…" });
        await downloadReportPdf(report, (done, total) => setBusy({ kind, format, note: `صفحة ${done} من ${total}` }));
      }
    } catch (error) {
      setErrors((e) => ({ ...e, [kind]: error instanceof Error && /[ء-ي]/.test(error.message) ? error.message : "حصلت مشكلة، جرّب تاني" }));
    } finally {
      setBusy(null);
    }
  };
  const busyFor = (kind: ReportKind) => (busy?.kind === kind ? { format: busy.format, note: busy.note } : null);
  const weekLabel = `${formatDayName(week)} ← ${formatDayName(addDays(week, 6))}`;

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/80 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="relative w-full h-full max-w-[1880px] bg-background border border-cardBorder rounded-2xl flex flex-col overflow-hidden shadow-2xl text-[15px] min-[1600px]:text-[17px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* نفس إضاءة الداشبورد - the dashboard's ambient light */}
        {ambient.enabled && (
          <div className="ambient-light" aria-hidden style={{ opacity: ambient.opacity }}>
            <span className="ambient-blob ambient-blob-1" />
            <span className="ambient-blob ambient-blob-2" />
            <span className="ambient-blob ambient-blob-3" />
          </div>
        )}

        <div className="relative shrink-0 flex items-center gap-4 px-6 py-4 border-b border-cardBorder bg-card/60">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="w-12 h-12 object-contain shrink-0" />
          <div className="min-w-0">
            <h2 className="text-2xl font-extrabold text-white">📥 تقارير الحضور والمرتبات</h2>
            <p className="text-gray-400 text-sm">PDF للطباعة (A4) أو Excel — نفس أرقام الداشبورد بالظبط</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ms-auto p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white hover:border-gray-500"
            aria-label="قفل"
          >
            <X size={22} />
          </button>
        </div>

        <div className="relative flex-1 min-h-0 overflow-y-auto px-4 min-[1600px]:px-6 py-6 min-[1600px]:py-8">
          <div className="min-h-full grid content-center grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1280px]:grid-cols-5 gap-x-3 min-[1600px]:gap-x-6 gap-y-10">
            <Tile
              emoji="📅"
              title="حضور وغياب اليوم"
              description="كل قسم: البصمات والحالة وقائمة الغياب"
              glow="#22c55e"
              control={<DatePicker value={date} onChange={setDate} />}
              busy={busyFor("day")}
              disabled={busy !== null && busy.kind !== "day"}
              error={errors.day ?? null}
              onRun={(f) => run("day", { date }, f)}
            />
            <Tile
              emoji="⏱️"
              title="الإضافي — كشف السبت"
              description="كل اللي ليهم إضافي في الأسبوع بالساعات والمبلغ"
              glow="#3b82f6"
              control={<WeekPicker value={week} onChange={setWeek} />}
              busy={busyFor("overtime")}
              disabled={busy !== null && busy.kind !== "overtime"}
              error={errors.overtime ?? null}
              onRun={(f) => run("overtime", { week }, f)}
            />
            <Tile
              emoji="👷"
              title="عمال اليومية — كشف السبت"
              description="الأيام والخصومات والسلف والصافي لكل عامل"
              glow="#f59e0b"
              control={<WeekPicker value={week} onChange={setWeek} />}
              busy={busyFor("daily")}
              disabled={busy !== null && busy.kind !== "daily"}
              error={errors.daily ?? null}
              onRun={(f) => run("daily", { week }, f)}
            />
            <Tile
              emoji="💰"
              title="رواتب الشهر — المصنع كله"
              description="كل الشهريين بالأقسام: الخصومات والمرتب النهائي"
              glow="#f97316"
              control={<MonthPicker value={salaryMonth} onChange={setSalaryMonth} />}
              busy={busyFor("salaries")}
              disabled={busy !== null && busy.kind !== "salaries"}
              error={errors.salaries ?? null}
              onRun={(f) => run("salaries", { month: salaryMonth }, f)}
            />
            <Tile
              emoji="👤"
              title="ملف موظف"
              description="الحضور والإضافي والسلف والمرتب لموظف واحد"
              glow="#a855f7"
              control={
                <div className="flex flex-col items-center gap-2 w-full">
                  <EmployeePicker value={employee} onChange={setEmployee} />
                  <MonthPicker value={employeeMonth} onChange={setEmployeeMonth} />
                </div>
              }
              busy={busyFor("employee")}
              disabled={!employee || (busy !== null && busy.kind !== "employee")}
              error={errors.employee ?? null}
              onRun={(f) => employee && run("employee", { employee: employee.id, month: employeeMonth }, f)}
              hint={employee ? undefined : "اختار موظف الأول"}
            />
          </div>
          <p className="relative text-center text-gray-500 text-sm mt-8">
            أسبوع الكشوف: {weekLabel} — يوم القبض بيطلع الأسبوع اللي خلص، وأي يوم تاني بيطلع الأسبوع ده لحد النهارده
          </p>
        </div>
      </div>
    </div>
  );
}
