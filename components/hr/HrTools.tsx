"use client";

// 🧰 شريط صفحة الحضور: التاريخ، التقارير، الموظفين، موظف جديد. اللوحات كلها هنا - the attendance page's toolbar and all its panels
import { ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import useSWR, { useSWRConfig } from "swr";
import { EMPLOYEES_API, type RosterPayload } from "@/lib/employees-types";
import { useOnGoHome } from "@/lib/go-home";
import { useViewer } from "@/lib/share-context";
import { btn, btnGreen, btnPlain, getJson } from "../control/ui";
import { readyDeptsOf } from "../ready-reports/ReadyReportsTab";
import EmployeeForm from "./EmployeeForm";
import EmployeeProfile from "./EmployeeProfile";
import EmployeesPanel from "./EmployeesPanel";
import ReportTiles from "./ReportTiles";

type Panel = "reports" | "people" | "new" | null;
export default function HrTools({ person, onPerson, onSalaryReports, onOverlayChange, dayButton }: { dayButton?: ReactNode; person: string | null; onPerson: (id: string | null) => void; onSalaryReports?: (day: string) => void; onOverlayChange: (open: boolean) => void }) {
  const viewer = useViewer();
  const { mutate: refresh } = useSWRConfig();
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<string | null>(null);
  const canInput = viewer.can.hr_input && viewer.settings.readyReports;
  const canReports = viewer.settings.readyReports && (viewer.can.hr_input || readyDeptsOf(viewer).some((d) => d.id === "hr"));
  // القايمة بتتقرا لما حاجة محتاجاها تتفتح - the roster is read only when something needs it
  const people = useSWR<RosterPayload>(panel === "people" || panel === "new" || person ? EMPLOYEES_API : null, getJson, { revalidateOnFocus: false });
  const over = panel !== null || person !== null;
  useEffect(() => onOverlayChange(over), [over, onOverlayChange]);
  useEffect(() => () => onOverlayChange(false), [onOverlayChange]);
  useOnGoHome(() => (setPanel(null), onPerson(null)));
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 12_000);
    return () => clearTimeout(t);
  }, [note]);
  const changed = useCallback(async () => {
    await people.mutate();
    void refresh((key) => typeof key === "string" && key.startsWith("/api/dashboard"));
  }, [people, refresh]);
  return (
    <>
      <div data-hr-tools className="flex shrink-0 flex-wrap items-center gap-2 min-[1024px]:-mt-1 min-[1024px]:[&>button]:py-0.5 max-[639px]:grid max-[639px]:grid-cols-2">
        {dayButton}
        {(canReports || canInput || onSalaryReports) && <button type="button" data-hr-reports onClick={() => setPanel("reports")} className={`${btn} border-brandOrange bg-brandOrange/15 text-white hover:bg-brandOrange/25`}>📑 التقارير</button>}
        <button type="button" data-hr-people onClick={() => setPanel("people")} className={btnPlain}>👥 الموظفين والأقسام</button>
        {viewer.can.hr_employees && <button type="button" data-hr-new onClick={() => setPanel("new")} className={btnGreen}>➕ موظف جديد</button>}
        {note && <p role="status" className="min-w-0 text-[15px] font-bold text-statusGreen max-[639px]:col-span-2">{note}</p>}
      </div>
      {panel === "reports" && <ReportTiles can={{ salary: !!onSalaryReports, reports: !!canReports, input: !!canInput }} onSalary={(day) => (setPanel(null), onSalaryReports?.(day))} onClose={() => setPanel(null)} />}
      {panel === "people" && <EmployeesPanel data={people.data} error={people.error} onRefresh={changed} onOpen={onPerson} onNew={() => setPanel("new")} onClose={() => setPanel(null)} />}
      {panel === "new" && people.data && createPortal(<EmployeeForm roster={people.data} edit={null} onClose={() => setPanel(null)} onDone={(id, text) => (setNote(text), setPanel(null), void changed(), onPerson(id))} />, document.body)}
      {panel === "new" && !people.data && <p role="status" className={people.error ? "text-statusRed" : "text-gray-400"}>{people.error ? "⚠️ ERPNext مش بيرد — جرب تاني" : "⏳ بيجهز الفورم…"}</p>}
      {person && createPortal(<EmployeeProfile key={person} id={person} roster={people.data} onClose={() => onPerson(null)} onChanged={() => void changed()} />, document.body)}
    </>
  );
}
