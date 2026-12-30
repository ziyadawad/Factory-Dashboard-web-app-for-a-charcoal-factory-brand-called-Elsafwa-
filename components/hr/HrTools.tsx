"use client";

// 🧰 شريط صفحة الحضور: التقارير، الموظفين، موظف جديد، وقايمتين البصمة. اللوحات كلها هنا - the attendance page's toolbar and all its panels
import { ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import useSWR, { useSWRConfig } from "swr";
import { X } from "lucide-react";
import { EMPLOYEES_API, type RosterPayload } from "@/lib/employees-types";
import { useOnGoHome } from "@/lib/go-home";
import { HR_API, type HrDayPayload } from "@/lib/hr-daily-types";
import { useViewer } from "@/lib/share-context";
import { btn, btnGreen, btnPlain, getJson } from "../control/ui";
import { cairoToday, DayPick } from "../DatePick";
import HrReports, { HrInputPanel } from "../ready-reports/HrReports";
import { readyDeptsOf } from "../ready-reports/ReadyReportsTab";
import EmployeeForm from "./EmployeeForm";
import EmployeeProfile from "./EmployeeProfile";
import EmployeesPanel from "./EmployeesPanel";
import MonthSheet from "./MonthSheet";

type Panel = "reports" | "month" | "people" | "new" | "att" | "unlisted" | null;
export default function HrTools({ active, person, onPerson, onSalaryReports, onOverlayChange, dayButton }: { dayButton?: ReactNode; active: boolean; person: string | null; onPerson: (id: string | null) => void; onSalaryReports?: () => void; onOverlayChange: (open: boolean) => void }) {
  const viewer = useViewer();
  const { mutate: refresh } = useSWRConfig();
  const [panel, setPanel] = useState<Panel>(null);
  const [inner, setInner] = useState(false);
  const [day, setDay] = useState(cairoToday);
  const [note, setNote] = useState<string | null>(null);
  const canInput = viewer.can.hr_input && viewer.settings.readyReports;
  const canReports = viewer.settings.readyReports && (viewer.can.hr_input || readyDeptsOf(viewer).some((d) => d.id === "hr"));
  // القايمة بتتقرا لما حاجة محتاجاها تتفتح - the roster is read only when something needs it
  const people = useSWR<RosterPayload>(panel === "people" || panel === "new" || person ? EMPLOYEES_API : null, getJson, { revalidateOnFocus: false });
  const lists = useSWR<HrDayPayload>(canInput && active ? `${HR_API}?day=${cairoToday()}` : null, getJson, { refreshInterval: 300_000, revalidateOnFocus: false, shouldRetryOnError: false });
  const over = panel !== null || person !== null || inner;
  useEffect(() => onOverlayChange(over), [over, onOverlayChange]);
  useEffect(() => () => onOverlayChange(false), [onOverlayChange]);
  useOnGoHome(() => (setPanel(null), onPerson(null)));
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 12_000);
    return () => clearTimeout(t);
  }, [note]);
  const changed = useCallback(async () => {
    await Promise.all([people.mutate(), lists.mutate()]);
    void refresh((key) => typeof key === "string" && key.startsWith("/api/dashboard"));
  }, [people, lists, refresh]);
  const closeInput = () => (setPanel(null), void lists.mutate());
  const off = lists.data?.people.filter((p) => !p.onDevice).length;
  const unlisted = lists.data?.unlisted.length;
  return (
    <>
      <div data-hr-tools className="flex shrink-0 flex-wrap items-center gap-2 min-[1024px]:-mt-1 min-[1024px]:[&>button]:py-0.5 max-[639px]:grid max-[639px]:grid-cols-2">
        {dayButton}
        {(canReports || onSalaryReports) && <button type="button" data-hr-reports onClick={() => setPanel("reports")} className={`${btn} border-brandOrange bg-brandOrange/15 text-white hover:bg-brandOrange/25`}>📑 التقارير</button>}
        <button type="button" data-hr-people onClick={() => setPanel("people")} className={btnPlain}>👥 الموظفين والأقسام</button>
        {viewer.can.hr_employees && <button type="button" data-hr-new onClick={() => setPanel("new")} className={btnGreen}>➕ موظف جديد</button>}
        {canInput && (
          <>
            <button type="button" data-hr-att onClick={() => setPanel("att")} className={btnPlain}>🕘 مش في البصمة{off !== undefined && <b className="font-numbers text-brandYellow">{off}</b>}</button>
            <button type="button" data-hr-unlisted onClick={() => setPanel("unlisted")} className={btnPlain}>🆕 في البصمة ومش في الشيت{unlisted !== undefined && <b className="font-numbers text-brandYellow">{unlisted}</b>}</button>
          </>
        )}
        {note && <p role="status" className="min-w-0 text-[15px] font-bold text-statusGreen max-[639px]:col-span-2">{note}</p>}
      </div>
      {panel === "reports" &&
        createPortal(
          <div data-hr-reports-panel className="m-keep fixed inset-0 below-hdr z-[80] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="تقارير الـ HR">
            <div className="flex shrink-0 items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
              <h3 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">📑 تقارير الـ HR</h3>
              <button type="button" onClick={() => setPanel(null)} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="mx-auto flex max-w-[1100px] flex-col gap-3 max-[1023px]:[&_button]:min-h-[44px]">
                {onSalaryReports && (
                  <div className="grid gap-3 min-[640px]:grid-cols-2">
                    {([["month", "📅", "حضور وغياب الشهر", "كل موظف × أيام الشهر — طباعة و Excel", () => setPanel("month")], ["salary", "📥", "الحضور والمرتبات", "اليوم، الإضافي، اليومية، الرواتب، ملف موظف", () => (setPanel(null), onSalaryReports())]] as const).map(([id, icon, title, hint, open]) => (
                      <button key={id} type="button" data-hr-open={id} onClick={open} className="flex min-h-[84px] items-center gap-4 rounded-2xl border border-sky-400/50 bg-sky-400/10 px-4 py-3 text-start transition-colors hover:bg-sky-400/20">
                        <span className="text-[34px] leading-none" aria-hidden>{icon}</span>
                        <span className="min-w-0"><b className="block text-[19px] font-extrabold text-white">{title}</b><span className="block text-[14px] text-gray-300">{hint}</span></span>
                      </button>
                    ))}
                  </div>
                )}
                {canReports && (
                  <>
                    <h4 className="mt-2 text-[17px] font-extrabold text-white">📄 تقارير اليوم</h4>
                    <DayPick value={day} onChange={setDay} min="2026-01-01" title="يوم التقرير" />
                    <HrReports day={day} onDay={setDay} active={active} onOverlayChange={setInner} />
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
      {panel === "month" && <MonthSheet onClose={() => setPanel("reports")} />}
      {(panel === "att" || panel === "unlisted") && <HrInputPanel first={panel === "att" ? "att" : "new"} onClose={closeInput} />}
      {panel === "people" && <EmployeesPanel data={people.data} error={people.error} onRefresh={changed} onOpen={onPerson} onNew={() => setPanel("new")} onClose={() => setPanel(null)} />}
      {panel === "new" && people.data && createPortal(<EmployeeForm roster={people.data} edit={null} onClose={() => setPanel(null)} onDone={(id, text) => (setNote(text), setPanel(null), void changed(), onPerson(id))} />, document.body)}
      {panel === "new" && !people.data && <p role="status" className={people.error ? "text-statusRed" : "text-gray-400"}>{people.error ? "⚠️ ERPNext مش بيرد — جرب تاني" : "⏳ بيجهز الفورم…"}</p>}
      {person && createPortal(<EmployeeProfile key={person} id={person} roster={people.data} onClose={() => onPerson(null)} onChanged={() => void changed()} />, document.body)}
    </>
  );
}
