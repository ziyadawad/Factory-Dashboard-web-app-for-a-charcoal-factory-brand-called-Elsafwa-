"use client";

// 👥 قسم الـ HR في التقارير الجاهزة = نفس مربعات صفحة الحضور - the HR department of the ready reports: the attendance page's own tiles
import { ReportGrid } from "../hr/ReportTiles";

export default function HrReports({ day, onOverlayChange }: { day: string; onDay: (d: string) => void; active: boolean; onOverlayChange: (open: boolean) => void }) {
  return <ReportGrid day={day} onOverlayChange={onOverlayChange} />;
}
