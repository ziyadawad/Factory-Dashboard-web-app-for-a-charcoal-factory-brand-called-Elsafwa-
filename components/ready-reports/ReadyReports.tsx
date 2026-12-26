"use client";

// 📑 تقارير جاهزة: الكارت اللي في صفحة الواتساب (يوم + 5 تقارير + أرشيف) والمعاينة اللي بتتفتح منه.
// بيشوفها readyReports.users بس (والسيرفر بيفحص تاني)؛ التعديل / الإخفاء / الحفظ للأدمن
// Ready reports: the card on the WhatsApp page (day + 5 reports + archive) and the preview it opens. Only readyReports.users
// see it (the server checks again); overrides / hiding / saving are the admin's
import { useEffect, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { useViewer } from "@/lib/share-context";
import { useOnGoHome } from "@/lib/go-home";
import { REPORTS, type ReadyListPayload, type ReportId } from "@/lib/ready-reports-types";
import { cairoToday, DayPick, shortDate } from "../DatePick";
import ReadyViewer, { call } from "./ReadyViewer";

export function useCanReadyReports(): boolean {
  const viewer = useViewer();
  return !viewer.scope && (dashboardConfig.readyReports.users.includes(viewer.name.toLowerCase()) || (viewer.name === "dev" && viewer.admin));
}
const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

export default function ReadyReports({ active, onOverlayChange }: { active: boolean; onOverlayChange: (open: boolean) => void }) {
  const [day, setDay] = useState(cairoToday);
  const [open, setOpen] = useState<ReportId | null>(null);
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
  useEffect(() => {
    if (!active) setOpen(null);
  }, [active]);
  useOnGoHome(() => setOpen(null));
  const hidden = new Set(list?.hidden ?? []);
  const reports = REPORTS.filter((r) => list?.canEdit || !hidden.has(r.id));
  const saved = list?.days.find((d) => d.day === day);
  return (
    <section data-ready-reports className="min-h-0 h-full max-[1023px]:h-auto flex flex-col gap-3 rounded-2xl border border-brandOrange/50 bg-card/80 p-3 overflow-y-auto max-[1023px]:overflow-visible">
      <h2 className="text-[20px] font-extrabold text-white">📑 تقارير جاهزة</h2>
      <div className="max-[1023px]:[&_button]:min-h-[44px]">
        <DayPick value={day} onChange={setDay} min="2026-01-01" title="يوم التقرير" />
      </div>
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
      <div className="grid gap-2 min-[640px]:max-[1023px]:grid-cols-2">
        {reports.map((r) => (
          <button key={r.id} type="button" data-report={r.id} onClick={() => setOpen(r.id)} className={`min-h-[48px] rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-right text-[16px] font-extrabold text-white hover:border-brandOrange/70 ${hidden.has(r.id) ? "opacity-45" : ""}`}>
            {r.icon} {r.title} {hidden.has(r.id) && <span className="text-[13px] text-gray-400">(مخفي)</span>}
          </button>
        ))}
      </div>
      {error && <p className="text-[14px] font-bold text-statusRed">⚠️ {error}</p>}
      <h3 className="text-[15px] font-extrabold text-gray-200">🗂️ الأرشيف</h3>
      <ul className="flex flex-col gap-1.5 max-[1023px]:max-h-[260px] max-[1023px]:overflow-y-auto">
        {list?.days.map((d) => (
          <li key={d.day}>
            <button type="button" onClick={() => setDay(d.day)} aria-pressed={d.day === day} className={`w-full min-h-[40px] max-[1023px]:min-h-[44px] flex items-center justify-between gap-2 rounded-lg border px-2.5 text-[14px] font-bold ${d.day === day ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`}>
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
      {open && <ReadyViewer day={day} onDay={setDay} report={open} onReport={setOpen} onChanged={() => setNonce((n) => n + 1)} onClose={() => setOpen(null)} />}
    </section>
  );
}
