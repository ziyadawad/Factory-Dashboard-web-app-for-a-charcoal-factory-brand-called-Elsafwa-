"use client";

// 🗓️ ورق التقرير لوحده (من غير أزرار) عشان السيرفر يطبعه PDF: نفس مكونات الورق اللي في التقارير الجاهزة وصفحة الحضور
// A report's papers alone (no buttons) for the server's PDF: the same paper components as the ready reports and the attendance page
import { Fragment } from "react";
import { HR_REPORTS, hrModel, type HrDayPayload, type HrReportId } from "@/lib/hr-daily-types";
import type { HrMonth } from "@/lib/hr-month-types";
import type { PersonReport } from "@/lib/hr-report-types";
import { REPORTS, reportModel, type ReadyOverride, type ReadySnapshot, type ReportId } from "@/lib/ready-reports-types";
import { AttendanceReport } from "../AttendanceReport";
import type { ViewerPage } from "../hr/ReportViewer";
import { HrPaper, MonthPaper, monthPages, TALL, untilDay, WIDE } from "./hr-papers";
import { ReportPaper, sizeOf } from "./papers";

export type PaperData =
  | { kind: "sales"; ids: ReportId[]; snapshot: ReadySnapshot; overrides: ReadyOverride[]; hidden: string[] }
  | { kind: "day"; ids: HrReportId[]; day: string; data: HrDayPayload }
  | { kind: "month"; day: string; data: HrMonth }
  | { kind: "person"; data: PersonReport };

const ROUND = "/brand/logo-round.png";
const LOGO = "/brand/logo-paper.png";
function sheetsOf(d: PaperData): ViewerPage[] {
  if (d.kind === "sales") {
    const m = reportModel(d.snapshot, d.overrides);
    const hidden = new Set(d.hidden);
    return REPORTS.filter((r) => d.ids.includes(r.id)).map((r) => ({ key: r.id, ...sizeOf(r.id), paper: <ReportPaper id={r.id} s={d.snapshot} m={m} logo={ROUND} hidden={hidden} /> }));
  }
  if (d.kind === "day") {
    const m = hrModel(d.data);
    return HR_REPORTS.filter((r) => d.ids.includes(r.id)).map((r) => ({ key: r.id, ...TALL, paper: <HrPaper id={r.id} day={d.day} m={m} logo={LOGO} /> }));
  }
  if (d.kind === "month") {
    const m = untilDay(d.data, d.day);
    const pages = m.sections.length ? monthPages(m) : [];
    return pages.map((rows, i) => ({ key: `m${i}`, ...WIDE, paper: <MonthPaper m={m} rows={rows} page={i + 1} pages={pages.length} logo={LOGO} /> }));
  }
  return [{ key: "person", ...WIDE, paper: <AttendanceReport person={d.data.person} month={d.data.month} salary={d.data.salary} openToday={d.data.openToday} logo={LOGO} /> }];
}
// كل ورقة باتجاهها - every page in its own orientation
const CSS = `@page rp-t{size:794px 1123px;margin:0}@page rp-w{size:1123px 794px;margin:0}html,body{height:auto!important;min-height:0!important;overflow:visible!important;background:#fff!important}.rp-t,.rp-w{overflow:hidden;break-after:page}.rp-t{page:rp-t;width:794px;height:1123px}.rp-w{page:rp-w;width:1123px;height:794px}.rp-last{break-after:auto}`;
export default function ServerPapers({ data }: { data: PaperData }) {
  const list = sheetsOf(data);
  return (
    <Fragment>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div dir="ltr">
        {list.map((p, i) => <div key={p.key} data-paper-sheet={p.key} className={`${p.w > p.h ? "rp-w" : "rp-t"} ${i === list.length - 1 ? "rp-last" : ""}`}>{p.paper}</div>)}
      </div>
    </Fragment>
  );
}
