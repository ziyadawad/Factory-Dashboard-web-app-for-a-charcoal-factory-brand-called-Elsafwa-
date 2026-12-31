"use client";

// 📑 التقارير: مربعات بس ← يوم / شهر / موظف ← التقرير ورقة على طول. نفسها في صفحة الحضور وفي إدارة المصنع
// The reports: tiles only → a day / month / employee → the report as a page. The same tiles on the attendance page and the control page
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { X } from "lucide-react";
import { HR_API, HR_REPORTS, hrModel, type HrDayPayload, type HrReportId } from "@/lib/hr-daily-types";
import type { HrMonth } from "@/lib/hr-month-types";
import type { PersonReport, ReportEmployee } from "@/lib/hr-report-types";
import { PAYROLL_API, type Payroll } from "@/lib/payroll-types";
import { useSection, useViewer, type ViewerInfo } from "@/lib/share-context";
import { AttendanceReport, reportMonth } from "../AttendanceReport";
import { btnMain, btnPlain, errorText, field, getJson, Modal } from "../control/ui";
import MonthPicker from "../customers/MonthPicker";
import { arabicDate, cairoToday, DateButton } from "../DatePick";
import { dayPapers, MonthPaper, monthPages, untilDay, WIDE } from "../ready-reports/hr-papers";
import { normalizeSearch } from "./search";
import { payrollExcel } from "./payroll-excel";
import { payrollPapers } from "./PayrollPaper";
import ReportViewer from "./ReportViewer";

type TileId = HrReportId | "month" | "person" | "all" | "pay";
interface Tile { id: TileId; icon: string; name: string; file: string; needs: "day" | "staff" | "pay" }
const TILES: Tile[] = [
  { id: "h1", icon: "🏭", name: "حضور وغياب مصنع الانتاج", file: "حضور-الانتاج", needs: "day" },
  { id: "h2", icon: "📦", name: "حضور وغياب مصنع التعبئة", file: "حضور-التعبئة", needs: "day" },
  { id: "h3", icon: "👷", name: "يومية عمال اليومية", file: "عمال-اليومية", needs: "day" },
  { id: "h4", icon: "⏱️", name: "إضافي العمال", file: "إضافي-العمال", needs: "day" },
  { id: "month", icon: "📅", name: "الحضور الشهري", file: "الحضور-الشهري", needs: "staff" },
  { id: "person", icon: "👤", name: "تقرير الموظف", file: "تقرير-موظف", needs: "staff" },
  { id: "all", icon: "🗂️", name: "التقرير اليومي المفصل", file: "التقرير-اليومي", needs: "day" },
  { id: "pay", icon: "💰", name: "كشف المرتبات", file: "كشف-المرتبات", needs: "pay" },
];
const FIRST_DAY = "2026-01-01";
interface Asked { tile: Tile; day: string; month: string; person: ReportEmployee | null }

const seesDay = (v: ViewerInfo) => v.settings.readyReports && (!!v.can.hr_input || (v.control && !!v.can.ready_hr));
export function useReportTiles() {
  const viewer = useViewer();
  const day = seesDay(viewer);
  const staff = useSection("main.reports") && (viewer.scope?.pages.includes("main") ?? true);
  // 🔒 نفس صلاحية زرار «💰 المرتبات» (والسيرفر بيرفض غيرها) - the "💰 المرتبات" button's permission (the server refuses the rest)
  const pay = useSection("main.salaries") && staff;
  return useMemo(() => TILES.filter((t) => ({ day, staff, pay })[t.needs]), [day, staff, pay]);
}

export function ReportGrid({ day, onOverlayChange }: { day?: string; onOverlayChange?: (open: boolean) => void }) {
  const tiles = useReportTiles();
  const [ask, setAsk] = useState<Tile | null>(null);
  const [open, setOpen] = useState<Asked | null>(null);
  const over = !!ask || !!open;
  useEffect(() => onOverlayChange?.(over), [over, onOverlayChange]);
  useEffect(() => () => onOverlayChange?.(false), [onOverlayChange]);
  return (
    <>
      <div className="mx-auto grid w-full max-w-[1100px] grid-cols-2 gap-3 min-[640px]:grid-cols-4 min-[1024px]:gap-4">
        {tiles.map((t) => (
          <button key={t.id} type="button" data-tile={t.id} onClick={() => setAsk(t)} className="flex min-h-[132px] min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-cardBorder bg-card px-2 py-4 text-center transition-colors hover:border-brandOrange hover:bg-brandOrange/10 min-[1024px]:min-h-[170px]">
            <span className="text-[40px] leading-none min-[1024px]:text-[50px]" aria-hidden>{t.icon}</span>
            <span className="text-[17px] font-extrabold leading-snug text-white min-[1024px]:text-[19px]">{t.name}</span>
          </button>
        ))}
      </div>
      {ask && createPortal(<Ask tile={ask} day={day} onClose={() => setAsk(null)} onOpen={(x) => (setAsk(null), setOpen(x))} />, document.body)}
      {open && (open.tile.id === "month" ? <MonthReport ask={open} onClose={() => setOpen(null)} /> : open.tile.id === "pay" ? <Pay ask={open} onClose={() => setOpen(null)} /> : open.tile.id === "person" ? <Person ask={open} onClose={() => setOpen(null)} /> : <Day ask={open} onClose={() => setOpen(null)} />)}
    </>
  );
}

export default function ReportTiles({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div data-hr-reports-panel className="m-keep fixed inset-0 below-hdr z-[80] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="التقارير">
      <div className="flex shrink-0 items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <h3 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">📑 التقارير</h3>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4"><ReportGrid /></div>
    </div>,
    document.body
  );
}

function Ask({ tile, day: start, onClose, onOpen }: { tile: Tile; day?: string; onClose: () => void; onOpen: (x: Asked) => void }) {
  const today = cairoToday();
  const [day, setDay] = useState(start && start <= today ? start : today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [person, setPerson] = useState<ReportEmployee | null>(null);
  const [text, setText] = useState("");
  const who = tile.id === "person";
  const { data, error } = useSWR<ReportEmployee[]>(who ? "/api/hr-reports?kind=employees" : null, getJson, { revalidateOnFocus: false });
  const want = normalizeSearch(text);
  const found = (data ?? []).filter((p) => !want || normalizeSearch(`${p.name} ${p.code ?? ""}`).includes(want));
  const line = "flex items-center justify-between gap-3 text-[16px] font-bold text-gray-300";
  return (
    <Modal title={`${tile.icon} ${tile.name}`} onClose={onClose}>
      <div data-report-ask className="flex flex-col gap-4">
        {who ? (
          <>
            <div className={line}>الشهر<MonthPicker value={month} onChange={setMonth} /></div>
            <input autoFocus value={text} onChange={(e) => (setText(e.target.value), setPerson(null))} placeholder="🔍 اسم الموظف أو الكود" aria-label="الموظف" className={field} />
            <div className="flex max-h-[38vh] flex-col gap-1.5 overflow-y-auto">
              {!data ? <p className={`py-4 text-center font-bold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? `⚠️ ${errorText(error)}` : "⏳ بيقرا الموظفين…"}</p>
                : found.map((p) => <button key={p.id} type="button" data-person={p.id} aria-pressed={person?.id === p.id} onClick={() => setPerson(p)} className={`${btnPlain} !justify-start !min-h-[44px] shrink-0 text-start ${person?.id === p.id ? "!border-brandOrange !text-brandOrange" : ""}`}><span className="min-w-0 flex-1 truncate">{p.name}</span><span className="text-[13px] font-normal text-gray-400">{p.section}</span></button>)}
            </div>
          </>
        ) : tile.id === "pay" ? (
          <>
            <div className={line}>الشهر<MonthPicker value={month} onChange={setMonth} /></div>
            <p className="text-center text-[15px] font-bold text-gray-400">{month === today.slice(0, 7) ? `من يوم 1 لحد النهارده (${arabicDate(today)})` : "الشهر كله"}</p>
          </>
        ) : (
          <div className={line}>{tile.id === "month" ? "من يوم 1 لحد يوم" : "اليوم"}<DateButton size="lg" value={day} min={FIRST_DAY} max={today} title="اختار اليوم" onChange={setDay} /></div>
        )}
        <button type="button" data-report-open disabled={who && !person} onClick={() => onOpen({ tile, day, month, person })} className={`${btnMain} !min-h-[52px] !text-[18px]`}>افتح التقرير</button>
      </div>
    </Modal>
  );
}

const fetchOnce = { revalidateOnFocus: false, revalidateOnReconnect: false } as const;
const dmy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
interface OpenProps { ask: Asked; onClose: () => void }
function Day({ ask: { tile, day }, onClose }: OpenProps) {
  const { data, error } = useSWR<HrDayPayload>(`${HR_API}?day=${day}`, getJson, fetchOnce);
  const m = useMemo(() => (data ? hrModel(data) : null), [data]);
  const ids = tile.id === "all" ? HR_REPORTS.map((r) => r.id) : [tile.id as HrReportId];
  return <ReportViewer title={`${tile.icon} ${tile.name} — ${arabicDate(day)}`} file={`${tile.file}-${dmy(day)}`} error={error ? errorText(error) : null} onClose={onClose} pages={m && ((logo) => dayPapers(ids, day, m, logo))} />;
}
function MonthReport({ ask: { tile, day }, onClose }: OpenProps) {
  const { data, error } = useSWR<HrMonth>(`/api/hr-reports?kind=month&month=${day.slice(0, 7)}`, getJson, fetchOnce);
  const m = useMemo(() => (data ? untilDay(data, day) : null), [data, day]);
  const sheets = useMemo(() => (m ? monthPages(m) : []), [m]);
  const empty = m && !m.sections.length ? "مفيش حضور متسجل في الأيام دي" : null;
  return <ReportViewer title={`${tile.icon} ${tile.name} — لحد ${arabicDate(day)}`} file={`${tile.file}-${dmy(day)}`} error={error ? errorText(error) : empty} onClose={onClose} pages={!m || empty ? null : (logo) => sheets.map((rows, i) => ({ key: `m${i}`, ...WIDE, paper: <MonthPaper m={m} rows={rows} page={i + 1} pages={sheets.length} logo={logo} /> }))} />;
}
function Person({ ask: { tile, month, person }, onClose }: OpenProps) {
  const { data, error } = useSWR<PersonReport>(`/api/hr-reports?kind=person&employee=${encodeURIComponent(person!.id)}&month=${month}`, getJson, fetchOnce);
  return <ReportViewer title={`${tile.icon} ${person!.name} — ${reportMonth(month)}`} file={`تقرير-${person!.name}-${month}`.replace(/[\\/:*?"<>|]+/g, " ")} error={error ? errorText(error) : null} onClose={onClose} pages={data ? (logo) => [{ key: "person", ...WIDE, paper: <AttendanceReport person={data.person} month={data.month} salary={data.salary} openToday={data.openToday} logo={logo} /> }] : null} />;
}
function Pay({ ask: { tile, month }, onClose }: OpenProps) {
  const { data, error } = useSWR<Payroll>(`${PAYROLL_API}?month=${month}`, getJson, fetchOnce);
  const empty = data && !data.sections.length ? "مفيش موظفين في الشهر ده" : null;
  return <ReportViewer title={`${tile.icon} ${tile.name} — ${reportMonth(month)}`} file={`${tile.file}-${month}`} error={error ? errorText(error) : empty} onClose={onClose} pages={data && !empty ? (logo) => payrollPapers(data, logo) : null} excel={(logo) => payrollExcel(data!, reportMonth(month), logo)} />;
}
