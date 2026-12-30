"use client";

// 👥 قسم الـ HR في التقارير الجاهزة: الأربع تقارير + الكل في PDF واحد + «✏️ بيانات اليوم» للي مسموحله يكتب. لايف دايما
// The HR department of the ready reports: the four reports + all in one PDF + "the day's data" for those allowed to type. Always live
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { HR_API, HR_REPORTS, hrModel, type HrDayPayload, type HrReportId } from "@/lib/hr-daily-types";
import { useOnGoHome } from "@/lib/go-home";
import { useCan } from "@/lib/share-context";
import { arabicDate, cairoToday, DayPick } from "../DatePick";
import { saveBlob } from "../ExportPreview";
import { pdfOf, pngOf, printShots, shootPapers } from "./export";
import { hrExcel } from "./hr-excel";
import HrInput, { type Tab } from "./HrInput";
import { HrPaper, hrSize } from "./hr-papers";
import { call } from "./ReadyViewer";

// لايف: بيتقرا أول ما يتفتح، كل دقيقة، ولما الصفحة ترجع قدام - live: read on open, every minute, and when the page comes back to the front
export function useHrDay(day: string, active: boolean) {
  const [data, setData] = useState<HrDayPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!active) return;
    let on = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      call<HrDayPayload>(`${HR_API}?day=${day}`)
        .then((x) => on && (setData(x), setError(null)))
        .catch((e: Error) => on && setError(e.message));
    };
    load();
    const timer = window.setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      on = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [day, active, nonce]);
  // داتا يوم تاني عمرها ما تبان تحت اليوم ده - another day's data never shows under this day
  return { data: data?.day === day ? data : null, error, setData, retry: () => setNonce((n) => n + 1) };
}

export default function HrReports({ day, onDay, active, onOverlayChange }: { day: string; onDay: (d: string) => void; active: boolean; onOverlayChange: (open: boolean) => void }) {
  const canEdit = useCan("hr_input");
  const [open, setOpen] = useState<{ report: HrReportId; all?: boolean } | null>(null);
  const [input, setInput] = useState(false);
  const { data, error, setData, retry } = useHrDay(day, active);
  const over = open !== null || input;
  useEffect(() => onOverlayChange(over), [over, onOverlayChange]);
  useEffect(() => () => onOverlayChange(false), [onOverlayChange]);
  useEffect(() => {
    if (!active) setOpen(null);
  }, [active]);
  useOnGoHome(() => (setOpen(null), setInput(false)));
  const off = data?.people.filter((p) => !p.onDevice).length ?? 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3">
        {HR_REPORTS.map((r) => (
          <button key={r.id} type="button" data-report={r.id} onClick={() => setOpen({ report: r.id })} className="min-h-[56px] rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-right text-[16px] font-extrabold text-white hover:border-sky-400/70">
            {r.icon} {r.title}
          </button>
        ))}
        <button type="button" data-report="all" onClick={() => setOpen({ report: "h1", all: true })} className="min-h-[56px] rounded-xl border border-brandOrange/70 bg-brandOrange/10 px-3 py-2 text-[16px] font-extrabold text-brandOrange">
          ⬇️ الكل في PDF واحد
        </button>
        {canEdit && (
          <button type="button" data-hr-input onClick={() => setInput(true)} className="min-h-[56px] rounded-xl border border-sky-400/70 bg-sky-400/15 px-3 py-2 text-[16px] font-extrabold text-white">
            ✏️ بيانات اليوم
            {data && (data.unlisted.length > 0 || off > 0) && <span className="ms-2 text-[13px] font-bold text-brandYellow">{data.unlisted.length > 0 && `🆕 ${data.unlisted.length} `}{off > 0 && `⚠️ ${off}`}</span>}
          </button>
        )}
      </div>
      {error && !data && (
        <p className="text-[15px] font-bold text-statusRed">⚠️ {error} <button type="button" onClick={retry} className="min-h-[44px] px-2 text-sky-300 underline">جرب تاني</button></p>
      )}
      {data && <p className="text-[14px] font-bold text-gray-300">{data.savedBy ? `بيانات اليوم مكتوبة (إضافي ${data.overtime.length} · يومية ${data.daily.length}) — ${data.savedBy}` : "بيانات اليوم (الإضافي واليومية) لسه ما اتكتبتش"}</p>}
      {open && <HrViewer day={day} onDay={onDay} data={data} error={error} report={open.report} downloadAll={open.all} onReport={(report) => setOpen({ report })} onClose={() => setOpen(null)} />}
      {input && <HrInput day={day} onDay={onDay} data={data} error={error} onData={setData} onClose={() => setInput(false)} />}
    </div>
  );
}

// ✏️ نفس شاشة الكتابة لوحدها: للي بيكتب ومش بيشوف إدارة المصنع (من صفحة الحضور) - the typing screen on its own: for those who type but don't see the control page (from the attendance page)
export function HrInputPanel({ onClose, first }: { onClose: () => void; first?: Tab }) {
  const [day, setDay] = useState(cairoToday);
  const { data, error, setData } = useHrDay(day, true);
  return <HrInput day={day} onDay={setDay} data={data} error={error} onData={setData} onClose={onClose} first={first} />;
}

type Kind = "pdf" | "png" | "xlsx" | "print" | "all";
function HrViewer({ day, onDay, data, error, report, downloadAll = false, onReport, onClose }: { day: string; onDay: (d: string) => void; data: HrDayPayload | null; error: string | null; report: HrReportId; downloadAll?: boolean; onReport: (r: HrReportId) => void; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [boxW, setBoxW] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const m = useMemo(() => (data ? hrModel(data) : null), [data]);
  const def = HR_REPORTS.find((r) => r.id === report)!;
  // اللوجو كـ data URL عشان الآيفون يصوره من أول مرة - the logo as a data URL so iPhones capture it the first time
  useEffect(() => {
    fetch("/brand/logo-round.png")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo"))))
      .then((b) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = no; f.readAsDataURL(b); }))
      .then(setLogo)
      .catch(() => setLogo("/brand/logo-round.png"));
  }, []);
  useLayoutEffect(() => {
    const size = () => box.current && setBoxW(box.current.clientWidth);
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && !document.querySelector(".m-keep[role=dialog]:not([data-ready])") && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);
  const shown = !!(m && logo);
  const run = useCallback(async (kind: Kind) => {
    if (!m || !logo || !holder.current) return;
    setNote(null);
    setBusy("بيجهز الملف…");
    const ids = kind === "all" ? HR_REPORTS.map((r) => r.id) : [report];
    const base = `${kind === "all" ? "تقارير-HR" : def.file}-${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
    try {
      if (kind === "xlsx") return saveBlob(await hrExcel(day, m, ids, holder.current, logo), `${base}.xlsx`);
      const nodes = ids.map((id) => holder.current!.querySelector<HTMLElement>(`[data-paper="${id}"]`)).filter((x): x is HTMLElement => !!x);
      const shots = await shootPapers(nodes, (i) => nodes.length > 1 && setBusy(`بيجهز صفحة ${i} من ${nodes.length}…`));
      if (kind === "print") await printShots(shots, base);
      else if (kind === "png") saveBlob(await pngOf(shots[0]), `${base}.png`);
      else saveBlob(await pdfOf(shots, base), `${base}.pdf`);
    } catch (e) {
      console.error("[hr-daily] export failed:", e);
      setNote("⚠️ الملف ما اتعملش — جرب تاني");
    } finally {
      setBusy(null);
    }
  }, [m, logo, report, def.file, day]);
  // ⬇️ «الكل في PDF واحد» من التاب: بينزل مرة واحدة أول ما الورق يجهز - from the tab: downloads once, when the papers are ready
  const askedAll = useRef(downloadAll);
  useEffect(() => {
    if (!askedAll.current || !shown) return;
    askedAll.current = false;
    void run("all");
  }, [shown, run]);

  const btn = "h-10 max-[1023px]:h-11 shrink-0 rounded-xl px-3 text-[15px] font-extrabold whitespace-nowrap disabled:opacity-40 max-[639px]:px-2.5 max-[639px]:text-[14px]";
  const plain = `${btn} border border-cardBorder bg-background text-gray-100 hover:bg-cardBorder`;
  const blocked = !shown || !!busy;
  const size = hrSize(report);
  const fit = boxW ? Math.min(1.25, boxW / size.w) : 0;
  const scale = zoom ? Math.max(1, fit) : fit;
  return createPortal(
    <div data-ready className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]/[0.97]" dir="rtl" role="dialog" aria-modal="true" aria-label="تقارير الـ HR">
      <div className="shrink-0 border-b border-cardBorder bg-card px-3 py-2 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white">👥 {def.title} — <span className="text-sky-300">{arabicDate(day)}</span></h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X size={24} /></button>
        </div>
        <div className={`flex flex-wrap items-center gap-1.5 max-[1023px]:[&_button]:min-h-[44px] max-[639px]:[&>div]:flex-nowrap max-[639px]:overflow-x-auto ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <DayPick value={day} onChange={onDay} min="2026-01-01" title="يوم التقرير" showDate={false} />
        </div>
        <div className="tab-bar tab-bar-blue !mb-0 flex flex-wrap max-[639px]:flex-nowrap max-[639px]:overflow-x-auto items-center gap-1.5" role="tablist" aria-label="تقارير الـ HR">
          {HR_REPORTS.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={r.id === report} disabled={!!busy} onClick={() => onReport(r.id)} className={`${btn} border ${r.id === report ? "border-sky-400 bg-sky-400/20 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`}>{r.icon} {r.title}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={blocked} onClick={() => run("pdf")} className={`${btn} bg-brandOrange text-white`}>⬇️ PDF</button>
          <button type="button" disabled={blocked} onClick={() => run("png")} className={plain}>🖼️ صورة</button>
          <button type="button" disabled={blocked} onClick={() => run("xlsx")} className={`${btn} bg-green-700 text-white hover:bg-green-600`}>📊 Excel</button>
          <button type="button" disabled={blocked} onClick={() => run("print")} className={plain}>🖨️ طباعة</button>
          <button type="button" disabled={blocked} onClick={() => run("all")} className={`${btn} border border-brandOrange/70 bg-brandOrange/10 text-brandOrange`}>⬇️ الكل في PDF واحد</button>
          <button type="button" onClick={() => setZoom((z) => !z)} className={`${plain} lg:hidden`}>{zoom ? "🔍 صفحة كاملة" : "🔍 تكبير"}</button>
          {busy && <span role="status" className="text-[15px] font-extrabold text-brandYellow">⏳ {busy}</span>}
        </div>
        {note && <p role="status" className="text-[15px] font-bold text-brandYellow">{note}</p>}
        {day === cairoToday() && <p className="text-[14px] text-brandYellow">النهارده لسه مخلصش — اللي لسه ما بصمش مكتوب «غياب» لحد ما يبصم.</p>}
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-3">
        <div ref={box} className={`min-w-0 ${zoom ? "overflow-x-auto" : "overflow-hidden"}`}>
          {!shown ? (
            <p role="status" className="py-16 text-center text-[17px] font-bold text-gray-300">{error ? `⚠️ ${error}` : "⏳ بيقرا البصمة…"}</p>
          ) : (
            <div data-preview style={{ width: size.w * scale, height: size.h * scale, margin: "0 auto", position: "relative" }}>
              <div style={{ width: size.w, height: size.h, transform: `scale(${scale})`, transformOrigin: "top left", position: "absolute", top: 0, left: 0 }}>
                <HrPaper id={report} day={day} m={m!} logo={logo!} />
              </div>
            </div>
          )}
        </div>
      </div>
      {/* الورق اللي بيتصور: بالمقاس الحقيقي وبرّه الشاشة - the captured papers: real size, off screen */}
      {shown && (
        <div ref={holder} aria-hidden style={{ position: "fixed", top: 0, left: -20000, width: 1123, pointerEvents: "none" }}>
          {HR_REPORTS.map((r) => <HrPaper key={r.id} id={r.id} day={day} m={m!} logo={logo!} />)}
        </div>
      )}
    </div>,
    document.body
  );
}
