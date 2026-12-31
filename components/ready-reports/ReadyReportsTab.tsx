"use client";

// 📑 تاب «التقارير الجاهزة» في إدارة المصنع: يوم واحد لكل الأقسام، وكل قسم كارت بيفتح تقاريره. كل قسم بصلاحيته (والسيرفر بيفحص
// تاني)؛ التعديل / الإخفاء / الحفظ للأدمن
// The ready reports tab on the control page: one day for every department, and each department is a card opening its reports. Each
// has its own permission (the server checks again); overrides / hiding / saving are the admin's
import { Fragment, useEffect, useState, type ComponentType } from "react";
import { useOnGoHome } from "@/lib/go-home";
import { READY_DEPTS, type ReadyDeptId } from "@/lib/ready-departments";
import { REPORTS, type ReadyListPayload, type ReportId } from "@/lib/ready-reports-types";
import { useViewer, type ViewerInfo } from "@/lib/share-context";
import { arabicDate, cairoToday, DayPick, shortDate } from "../DatePick";
import DailyReports from "./DailyReports";
import HrReports from "./HrReports";
import ReadyViewer, { call } from "./ReadyViewer";

export const readyDeptsOf = (viewer: ViewerInfo) => READY_DEPTS.filter((d) => viewer.control && viewer.can[d.action]);
interface PanelProps {
  day: string;
  onDay: (d: string) => void;
  active: boolean;
  onOverlayChange: (open: boolean) => void;
}
// null = لسه هتتضاف - null = still to be added
const PANELS: Record<ReadyDeptId, ComponentType<PanelProps> | null> = { sales: SalesReports, hr: HrReports, production: null, packing: null };

export default function ReadyReportsTab({ active, onOverlayChange }: Pick<PanelProps, "active" | "onOverlayChange">) {
  const viewer = useViewer();
  const depts = readyDeptsOf(viewer);
  const [day, setDay] = useState(cairoToday);
  const [dept, setDept] = useState<ReadyDeptId | null>(null);
  return (
    <div data-ready-reports className="flex flex-col gap-3">
      {viewer.manage.includes("control.reports") && <DailyReports active={active} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-cardBorder bg-card p-3 max-[1023px]:[&_button]:min-h-[44px]">
        <h2 className="text-[18px] font-extrabold text-white">📅 يوم التقارير</h2>
        <DayPick value={day} onChange={setDay} min="2026-01-01" title="يوم التقرير" />
      </div>
      {/* الشاشة الواسعة: الكروت جنب بعض والتقارير تحتهم. الموبايل: التقارير تحت الكارت نفسه - wide: cards in a row with the reports below; phones: right under the card */}
      <div className="grid grid-cols-1 gap-3 min-[640px]:grid-cols-2">
        {depts.map((d) => {
          const on = dept === d.id;
          const Panel = PANELS[d.id];
          return (
            <Fragment key={d.id}>
              <button type="button" data-dept={d.id} aria-expanded={on} onClick={() => setDept(on ? null : d.id)} style={{ borderColor: on ? d.color : `${d.color}80`, background: `${d.color}${on ? "33" : "14"}` }} className="flex min-h-[96px] items-center gap-3 rounded-2xl border-2 p-4 text-start transition-colors min-[640px]:order-1 min-[640px]:min-h-[120px] min-[640px]:max-[1023px]:flex-col min-[640px]:max-[1023px]:justify-center min-[640px]:max-[1023px]:text-center">
                <span className="text-[40px] leading-none">{d.icon}</span>
                <span className="min-w-0 flex-1 min-[640px]:max-[1023px]:flex-none">
                  <b className="block text-[21px] font-extrabold text-white">{d.title}</b>
                  <span className="block text-[15px] font-bold text-gray-300">{Panel ? "اضغط تفتح التقارير" : "لسه هتتضاف"}</span>
                </span>
                <span className="text-[20px]" style={{ color: d.color }} aria-hidden>{on ? "▴" : "▾"}</span>
              </button>
              {on && (
                <section aria-label={d.title} style={{ borderColor: `${d.color}80` }} className="rounded-2xl border bg-card/80 p-3 min-[640px]:order-2 min-[640px]:col-span-full">
                  <h3 className="mb-3 text-[18px] font-extrabold text-white">{d.icon} {d.title} — <span style={{ color: d.color }}>{arabicDate(day)}</span></h3>
                  {Panel ? <Panel day={day} onDay={setDay} active={active} onOverlayChange={onOverlayChange} /> : <p className="py-10 text-center text-[17px] font-bold text-gray-400">🕓 لسه هتتضاف</p>}
                </section>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

// 💰 المبيعات: الـ 5 تقارير + الكل في PDF واحد + الأرشيف - sales: the 5 reports + all in one PDF + the archive
function SalesReports({ day, onDay, active, onOverlayChange }: PanelProps) {
  const [open, setOpen] = useState<{ report: ReportId; all?: boolean } | null>(null);
  const [list, setList] = useState<ReadyListPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!active) return;
    let live = true;
    call<ReadyListPayload>("/api/ready-reports")
      .then((x) => live && (setList(x), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [active, nonce]);
  useEffect(() => onOverlayChange(open !== null), [open, onOverlayChange]);
  useEffect(() => () => onOverlayChange(false), [onOverlayChange]);
  useEffect(() => {
    if (!active) setOpen(null);
  }, [active]);
  useOnGoHome(() => setOpen(null));
  const hidden = new Set(list?.hidden ?? []);
  const reports = REPORTS.filter((r) => list?.canEdit || !hidden.has(r.id));
  const first = REPORTS.find((r) => !hidden.has(r.id));
  const saved = list?.days.find((d) => d.day === day);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] font-bold text-gray-300">
        {saved ? (
          <>
            محفوظ — آخر توليد <span className="font-numbers" dir="ltr">{time(saved.generatedAt)}</span>
          </>
        ) : list && day < list.startDay ? (
          "قبل بداية الأرشيف — بيتحسب لايف"
        ) : (
          "هيتولد أول ما تفتحه"
        )}
      </p>
      <div className="grid gap-2 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3">
        {reports.map((r) => (
          <button key={r.id} type="button" data-report={r.id} onClick={() => setOpen({ report: r.id })} className={`min-h-[56px] rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-right text-[16px] font-extrabold text-white hover:border-brandOrange/70 ${hidden.has(r.id) ? "opacity-45" : ""}`}>
            {r.icon} {r.title} {hidden.has(r.id) && <span className="text-[13px] text-gray-400">(مخفي)</span>}
          </button>
        ))}
        {first && (
          <button type="button" data-report="all" onClick={() => setOpen({ report: first.id, all: true })} className="min-h-[56px] rounded-xl border border-brandOrange/70 bg-brandOrange/10 px-3 py-2 text-[16px] font-extrabold text-brandOrange">
            ⬇️ الكل في PDF واحد
          </button>
        )}
      </div>
      {error && <p className="text-[14px] font-bold text-statusRed">⚠️ {error}</p>}
      <h4 className="text-[15px] font-extrabold text-gray-200">🗂️ الأرشيف</h4>
      <ul className="grid max-h-[260px] gap-1.5 overflow-y-auto min-[640px]:grid-cols-2 min-[1024px]:grid-cols-4">
        {list?.days.map((d) => (
          <li key={d.day}>
            <button type="button" onClick={() => onDay(d.day)} aria-pressed={d.day === day} className={`w-full min-h-[40px] max-[1023px]:min-h-[44px] flex items-center justify-between gap-2 rounded-lg border px-2.5 text-[14px] font-bold ${d.day === day ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`}>
              <span>{shortDate(d.day)}</span>
              <span className="flex items-center gap-1.5 text-[13px]">
                {d.overrides > 0 && <span title="خانات متعدلة يدوي">✎ {d.overrides}</span>}
                {d.diffs > 0 ? <span className="text-statusRed">⚠️ {d.diffs}</span> : <span className="text-statusGreen">✓</span>}
              </span>
            </button>
          </li>
        ))}
        {list && !list.days.length && <li className="text-[14px] text-gray-400">لسه فاضي — أول يوم {shortDate(list.startDay)}</li>}
      </ul>
      {open && <ReadyViewer day={day} onDay={onDay} report={open.report} downloadAll={open.all} onReport={(report) => setOpen({ report })} onChanged={() => setNonce((n) => n + 1)} onClose={() => setOpen(null)} />}
    </div>
  );
}
