"use client";

// 📑 معاينة التقارير الجاهزة: الورقة زي ما هتطلع + التنزيل + ⚠️ فروقات البيانات + ✏️ التعديل / 👁️ الإخفاء (الأدمن).
// اللقطة المحفوظة بتظهر على طول، وفي الخلفية بتتقارن بـ ERPNext لايف وأي رقم اتغير بيتكتب
// The ready reports' preview: the page as it will come out + downloads + the differences box + overrides / hiding (admin). The
// saved snapshot shows at once and is compared with live ERPNext in the background; every changed number is listed
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cellLabel, flatCells, modelChecks, REPORTS, reportModel, type Cell, type ReadyCheck, type ReadyPayload, type ReportId } from "@/lib/ready-reports-types";
import { arabicDate, cairoToday, DayPick } from "../DatePick";
import { saveBlob } from "../ExportPreview";
import { EditContext, ReportPaper, sizeOf } from "./papers";
import { excelOf, pdfOf, pngOf, printShots, shootPapers } from "./export";

export async function call<T>(url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, body ? { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  } catch {
    throw new Error("غير متصل — جرب تاني بعد شوية");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "حصلت مشكلة — جرب تاني");
  return data;
}
const n = (v: number | string | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-US") : v ?? "—");
type Kind = "pdf" | "png" | "xlsx" | "print" | "wa-pdf" | "wa-png" | "all";

export default function ReadyViewer({ day, onDay, report, downloadAll = false, onReport, onChanged, onClose }: { day: string; onDay: (d: string) => void; report: ReportId; downloadAll?: boolean; onReport: (r: ReportId) => void; onChanged: () => void; onClose: () => void }) {
  const [data, setData] = useState<ReadyPayload | null>(null);
  const [live, setLive] = useState<ReadyPayload | null>(null);
  const [liveState, setLiveState] = useState<"off" | "checking" | "done" | "failed">("off");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [cell, setCell] = useState<Cell | null>(null);
  const [partsOpen, setPartsOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [readyFiles, setReadyFiles] = useState<File[] | null>(null); // 📤 ملف جاهز مستني لمسة - a file waiting for a fresh tap
  const [zoom, setZoom] = useState(false);
  const [boxOpen, setBoxOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1024); // الموبايل: الفروقات سطر واحد بيتفتح - phones: one line that opens
  const [logo, setLogo] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [boxW, setBoxW] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let on = true;
    setData(null);
    setLive(null);
    setLiveState("off");
    setError(null);
    setNote(null);
    setReadyFiles(null);
    setCell(null);
    call<ReadyPayload>(`/api/ready-reports?day=${day}`)
      .then((x) => {
        if (!on) return;
        setData(x);
        // لسه متولد حالا = مفيش داعي للمقارنة - just generated = nothing to compare
        if (Date.now() - Date.parse(x.snapshot.generatedAt) < 90_000) return;
        setLiveState("checking");
        call<ReadyPayload>(`/api/ready-reports?day=${day}&live=1`)
          .then((y) => on && (setLive(y), setLiveState("done")))
          .catch(() => on && setLiveState("failed"));
      })
      .catch((e: Error) => on && setError(e.message));
    return () => {
      on = false;
    };
  }, [day, nonce]);
  // اللوجو كـ data URL عشان الآيفون يصوره من أول مرة - the logo as a data URL so iPhones capture it the first time
  useEffect(() => {
    fetch("/brand/logo-round.png")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo"))))
      .then((b) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = no; f.readAsDataURL(b); }))
      .then(setLogo)
      .catch(() => setLogo("/brand/logo-round.png"));
  }, []);

  const snapshot = data?.snapshot ?? null;
  const model = useMemo(() => (data ? reportModel(data.snapshot, data.overrides) : null), [data]);
  const hidden = useMemo(() => new Set(data?.hidden ?? []), [data]);
  const reports = REPORTS.filter((r) => data?.canEdit || !hidden.has(r.id));
  const visible = REPORTS.filter((r) => !hidden.has(r.id));
  const def = REPORTS.find((r) => r.id === report)!;
  const checks: ReadyCheck[] = useMemo(() => (snapshot && model ? [...snapshot.checks, ...modelChecks(model).filter((c) => !snapshot.checks.some((x) => x.report === c.report && Math.abs(x.a - x.b) === Math.abs(c.a - c.b)))] : []), [snapshot, model]);
  const changed = useMemo(() => {
    if (!snapshot || !live) return [];
    const [a, b] = [flatCells(snapshot), flatCells(live.snapshot)];
    return Array.from(new Set([...Array.from(a.keys()), ...Array.from(b.keys())]))
      .filter((k) => (a.get(k) ?? 0) !== (b.get(k) ?? 0))
      .map((k) => ({ id: k, was: a.get(k) ?? 0, now: b.get(k) ?? 0, label: cellLabel(a.has(k) ? snapshot : live.snapshot, k) }));
  }, [snapshot, live]);

  const shown = !!(snapshot && logo);
  useLayoutEffect(() => {
    const size = () => box.current && setBoxW(box.current.clientWidth);
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [mounted, shown]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // التقويم المفتوح بيقفل نفسه الأول - an open calendar closes itself first
      if (e.key !== "Escape" || busy || document.querySelector(".m-keep[role=dialog]:not([data-ready])")) return;
      if (cell) return setCell(null);
      if (partsOpen || waOpen) return setPartsOpen(false), setWaOpen(false);
      onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, cell, partsOpen, waOpen, onClose]);

  const share = useCallback(async (files: File[]) => {
    try {
      await navigator.share({ files });
      setReadyFiles(null);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      if (e instanceof DOMException && e.name === "NotAllowedError") return setReadyFiles(files);
      files.forEach((f) => saveBlob(f, f.name));
      setNote("المشاركة مش شغالة على الجهاز ده — الملف اتنزل، ابعته من واتساب 📎");
    }
  }, []);
  const run = async (kind: Kind) => {
    if (busy || !snapshot || !model || !holder.current || !logo) return;
    setWaOpen(false);
    setNote(null);
    setReadyFiles(null);
    setBusy("بيجهز الملف…");
    const all = kind === "all";
    const ids = all ? visible.map((r) => r.id) : [report];
    const date = `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
    const base = `${all ? "تقارير-الصفوة" : def.file}-${date}`;
    try {
      if (!ids.length) throw new Error("كل التقارير مخفية");
      if (kind === "xlsx") {
        saveBlob(await excelOf(snapshot, model, ids, hidden, holder.current, logo), `${base}.xlsx`);
        return;
      }
      const nodes = ids.map((id) => holder.current!.querySelector<HTMLElement>(`[data-paper="${id}"]`)).filter((x): x is HTMLElement => !!x);
      const shots = await shootPapers(nodes, (i) => setBusy(nodes.length > 1 ? `بيجهز صفحة ${i} من ${nodes.length}…` : "بيجهز الملف…"));
      if (kind === "print") await printShots(shots, base);
      else if (kind === "png") saveBlob(await pngOf(shots[0]), `${base}.png`);
      else if (kind === "pdf" || all) saveBlob(await pdfOf(shots, base), `${base}.pdf`);
      else {
        const files = [kind === "wa-pdf" ? new File([await pdfOf(shots, base)], `${base}.pdf`, { type: "application/pdf" }) : new File([await pngOf(shots[0])], `${base}.png`, { type: "image/png" })];
        if (navigator.canShare?.({ files })) await share(files);
        else {
          files.forEach((f) => saveBlob(f, f.name));
          setNote("الجهاز ده مش بيشارك الملف على طول — اتنزل، ابعته من واتساب 📎");
        }
      }
    } catch (e) {
      console.error("[ready-reports] export failed:", e);
      setNote(`⚠️ ${e instanceof Error && /[\u0600-\u06ff]/.test(e.message) ? e.message : "الملف ما اتعملش — جرب تاني"}`);
    } finally {
      setBusy(null);
    }
  };
  // ⬇️ «الكل في PDF واحد» من التاب: بينزل مرة واحدة أول ما الورق يجهز - "all in one PDF" from the tab: downloads once, when the papers are ready
  const askedAll = useRef(downloadAll);
  useEffect(() => {
    if (!askedAll.current || !shown || !model) return;
    askedAll.current = false;
    void run("all");
  });
  // 🔄 الأدمن: لقطة جديدة بتتحفظ | غيره (أو يوم قبل الأرشيف): بيعرض اللايف من غير حفظ - admin: a new saved snapshot | others (or a day before the archive): shows live, unsaved
  const regenerate = async () => {
    if (busy || !data) return;
    setBusy("بيحسب من ERPNext…");
    setNote(null);
    try {
      if (data.canEdit && data.saved) {
        await call("/api/ready-reports", { action: "generate", day });
        onChanged();
        setNonce((x) => x + 1);
      } else {
        const y = await call<ReadyPayload>(`/api/ready-reports?day=${day}&live=1`);
        setData({ ...y, saved: data.saved });
        setLive(null);
        setLiveState("done");
        setNote(data.saved ? "✅ دي الأرقام اللايف دلوقتي (الأرشيف لسه باللقطة القديمة)" : "✅ اتحسب من ERPNext دلوقتي");
      }
    } catch (e) {
      setNote(`⚠️ ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };
  const toggleHidden = async (id: string) => {
    if (busy || !data) return;
    setBusy("بيحفظ…");
    try {
      const next = hidden.has(id) ? data.hidden.filter((x) => x !== id) : [...data.hidden, id];
      const done = await call<{ hidden: string[] }>("/api/ready-reports", { action: "hide", hidden: next });
      setData((d) => d && { ...d, hidden: done.hidden });
      onChanged();
    } catch (e) {
      setNote(`⚠️ ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  if (!mounted) return null;
  const btn = "h-10 max-[1023px]:h-11 rounded-xl px-3 text-[15px] font-extrabold whitespace-nowrap disabled:opacity-40 max-[639px]:px-2.5 max-[639px]:text-[14px]";
  const plain = `${btn} border border-cardBorder bg-background text-gray-100 hover:bg-cardBorder`;
  const blocked = !shown || !!busy;
  const size = sizeOf(report);
  const fit = boxW ? Math.min(1.25, boxW / size.w) : 0;
  const scale = zoom ? Math.max(1, fit) : fit;
  const mine = checks.filter((c) => c.report === report);
  const rest = checks.length - mine.length;
  return createPortal(
    <div data-ready className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]/[0.97]" dir="rtl" role="dialog" aria-modal="true" aria-label="تقارير جاهزة" onClick={(e) => e.stopPropagation()}>
      <div className="shrink-0 max-[1023px]:max-h-[46vh] overflow-y-auto border-b border-cardBorder bg-card px-3 py-2 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white">
            📑 {def.title} — <span className="text-brandOrange">{arabicDate(day)}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white">
            <X size={24} />
          </button>
        </div>
        <div className={`flex flex-wrap items-center gap-1.5 max-[1023px]:[&_button]:min-h-[44px] max-[639px]:[&>div]:flex-nowrap max-[639px]:overflow-x-auto ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <DayPick value={day} onChange={onDay} min="2026-01-01" title="يوم التقرير" showDate={false} />
        </div>
        <div className="tab-bar !mb-0 flex flex-wrap max-[639px]:flex-nowrap max-[639px]:overflow-x-auto items-center gap-1.5" role="tablist" aria-label="التقارير">
          {reports.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={r.id === report} disabled={!!busy} onClick={() => (onReport(r.id), setCell(null), setReadyFiles(null))} className={`${btn} shrink-0 border ${r.id === report ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:text-white"} ${hidden.has(r.id) ? "opacity-50" : ""}`}>
              {r.icon} {r.title}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={blocked} onClick={() => run("pdf")} className={`${btn} bg-brandOrange text-white`}>⬇️ PDF</button>
          <button type="button" disabled={blocked} onClick={() => run("png")} className={plain}>🖼️ صورة</button>
          <button type="button" disabled={blocked} onClick={() => run("xlsx")} className={`${btn} bg-green-700 text-white hover:bg-green-600`}>📊 Excel</button>
          <button type="button" disabled={blocked} onClick={() => run("print")} className={plain}>🖨️ طباعة</button>
          <button type="button" disabled={blocked} aria-expanded={waOpen} onClick={() => setWaOpen((v) => !v)} className={`${btn} border border-green-500/60 bg-green-500/10 text-green-300`}>📤 واتساب</button>
          {waOpen && (
            <>
              <button type="button" disabled={blocked} onClick={() => run("wa-png")} className={`${btn} border border-green-500/60 bg-green-500/25 text-white`}>📤 صورة</button>
              <button type="button" disabled={blocked} onClick={() => run("wa-pdf")} className={`${btn} border border-green-500/60 bg-green-500/25 text-white`}>📤 PDF</button>
            </>
          )}
          <button type="button" disabled={blocked} onClick={() => run("all")} className={`${btn} border border-brandOrange/70 bg-brandOrange/10 text-brandOrange`}>⬇️ الكل في PDF واحد</button>
          <button type="button" disabled={!data || !!busy} onClick={regenerate} className={plain}>🔄 توليد دلوقتي</button>
          {data?.canEdit && (
            <>
              <button type="button" disabled={blocked} aria-pressed={editing} onClick={() => (setEditing((v) => !v), setCell(null))} className={editing ? `${btn} bg-sky-600 text-white` : plain}>✏️ تعديل</button>
              <button type="button" disabled={blocked} aria-expanded={partsOpen} onClick={() => setPartsOpen((v) => !v)} className={plain}>👁️ إظهار/إخفاء</button>
            </>
          )}
          <button type="button" onClick={() => setZoom((z) => !z)} className={`${plain} lg:hidden`}>{zoom ? "🔍 صفحة كاملة" : "🔍 تكبير"}</button>
          {busy && <span role="status" className="text-[15px] font-extrabold text-brandYellow">⏳ {busy}</span>}
        </div>
        {partsOpen && data?.canEdit && (
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-cardBorder p-2">
            {[{ id: def.id as string, title: "التقرير كله" }, ...def.sections].map((x) => (
              <button key={x.id} type="button" role="switch" aria-checked={!hidden.has(x.id)} disabled={!!busy} onClick={() => toggleHidden(x.id)} className={`${btn} border ${hidden.has(x.id) ? "border-cardBorder text-gray-400" : "border-green-500/60 text-white"}`}>
                {hidden.has(x.id) ? "🚫" : "👁️"} {x.title}
              </button>
            ))}
          </div>
        )}
        {readyFiles && (
          <button type="button" onClick={() => share(readyFiles)} className={`${btn} self-start bg-green-600 text-white`}>📤 الملف جاهز — اضغط تبعته</button>
        )}
        {note && <p role="status" className="text-[15px] font-bold text-brandYellow">{note}</p>}
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-3 lg:grid lg:grid-cols-[1fr_340px] lg:gap-3 max-[1023px]:flex max-[1023px]:flex-col max-[1023px]:gap-3">
        <aside className="lg:order-2 min-w-0 flex flex-col gap-2 text-[15px] font-bold" data-checks>
          {snapshot && (
            <div className={`rounded-xl border p-3 ${checks.length || changed.length ? "border-statusRed/60 bg-statusRed/10" : "border-green-500/50 bg-green-500/10"}`}>
              <button type="button" aria-expanded={boxOpen} onClick={() => setBoxOpen((v) => !v)} className="flex w-full max-[1023px]:min-h-[44px] items-center justify-between gap-2 text-[17px] font-extrabold text-white">
                <span>⚠️ فروقات البيانات</span>
                <span className={checks.length + changed.length ? "text-statusRed" : "text-statusGreen"}>{checks.length + changed.length ? `${checks.length + changed.length} فرق` : "✅ مفيش"} {boxOpen ? "▴" : "▾"}</span>
              </button>
              {boxOpen && <>
              {!mine.length && <p className="mt-1 text-statusGreen">✅ التقرير ده أرقامه متطابقة</p>}
              <ul className="mt-1 flex flex-col gap-2">
                {mine.map((c, i) => (
                  <li key={i} className="border-t border-white/10 pt-2 text-gray-100">
                    <span className="text-statusRed">{c.title}: فرق <span dir="ltr" className="font-numbers">{n(Math.round((c.a - c.b) * 100) / 100)}</span> {c.unit}</span>
                    <br />
                    <span className="text-[14px]">{c.aLabel} <span className="font-numbers">{n(c.a)}</span> · {c.bLabel} <span className="font-numbers">{n(c.b)}</span></span>
                    {c.note && <span className="block text-[13px] text-gray-400">{c.note}</span>}
                    {c.href && <a href={c.href} target="_blank" rel="noreferrer" className="inline-flex min-h-[32px] max-[1023px]:min-h-[44px] items-center text-sky-300 underline">🔗 افتح المصدر</a>}
                  </li>
                ))}
              </ul>
              {rest > 0 && <p className="mt-2 text-[14px] text-gray-300">و{rest} فرق في التقارير التانية: {REPORTS.filter((r) => r.id !== report && checks.some((c) => c.report === r.id)).map((r) => r.title).join("، ")}</p>}
              {liveState === "checking" && <p className="mt-2 text-[14px] text-gray-400">⏳ بيتقارن بـ ERPNext لايف…</p>}
              {liveState === "failed" && <p className="mt-2 text-[14px] text-brandYellow">ERPNext مردش — المقارنة اللايف ما اتعملتش</p>}
              {live && !changed.length && <p className="mt-2 text-[14px] text-statusGreen">✅ اللقطة زي ERPNext دلوقتي بالظبط</p>}
              {changed.length > 0 && (
                <details open className="mt-2">
                  <summary className="cursor-pointer text-statusRed">اتغير في ERPNext بعد اللقطة ({changed.length}) — اضغط 🔄 توليد دلوقتي</summary>
                  <ul className="mt-1 flex max-h-[240px] flex-col gap-1 overflow-y-auto text-[14px] text-gray-200">
                    {changed.map((c) => (
                      <li key={c.id}>{c.label}: <span className="font-numbers">{n(c.was)}</span> ← <span className="font-numbers text-white">{n(c.now)}</span></li>
                    ))}
                  </ul>
                </details>
              )}
              {snapshot.passed.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[14px] text-gray-300">الفحوصات السليمة ({snapshot.passed.length})</summary>
                  <ul className="mt-1 text-[14px] text-gray-300">{snapshot.passed.map((p) => <li key={p}>✓ {p}</li>)}</ul>
                </details>
              )}
              {snapshot.notes.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[14px] text-gray-300">ملاحظات ({snapshot.notes.length})</summary>
                  <ul className="mt-1 text-[14px] text-gray-300">{snapshot.notes.map((p) => <li key={p}>• {p}</li>)}</ul>
                </details>
              )}
              </>}
            </div>
          )}
          {day === cairoToday() && snapshot && <p className="text-[14px] text-brandYellow">النهارده لسه مخلصش — التقرير بيتولد لوحده آخر اليوم، وبيتراجع تاني يوم بعده.</p>}
          {data && data.overrides.length > 0 && (
            <div className="rounded-xl border border-purple-400/50 bg-purple-400/10 p-3">
              <p className="font-extrabold text-white">✎ تعديلات يدوي ({data.overrides.length})</p>
              <ul className="mt-1 flex flex-col gap-1.5 text-[14px] text-gray-200">
                {data.overrides.map((o) => (
                  <li key={o.cell}>{snapshot && cellLabel(snapshot, o.cell)}: الأصل <span className="font-numbers">{n(o.original)}</span> ← <span className="font-numbers text-white">{n(o.value)}</span> — {o.reason} ({o.by})</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
        <div ref={box} className={`min-w-0 lg:order-1 ${zoom ? "overflow-x-auto" : "overflow-hidden"}`}>
          {error ? (
            <div className="grid place-items-center gap-3 py-16 text-center text-[17px] font-bold text-gray-200">
              ⚠️ {error}
              <button type="button" onClick={() => setNonce((x) => x + 1)} className={plain}>🔄 جرب تاني</button>
            </div>
          ) : !shown || !model ? (
            <p role="status" className="py-16 text-center text-[17px] font-bold text-gray-300">⏳ بيحسب التقارير من ERPNext… (ممكن ياخد 10–20 ثانية أول مرة)</p>
          ) : (
            <div data-preview style={{ width: size.w * scale, height: size.h * scale, margin: "0 auto", position: "relative" }}>
              <div style={{ width: size.w, height: size.h, transform: `scale(${scale})`, transformOrigin: "top left", position: "absolute", top: 0, left: 0 }}>
                <EditContext.Provider value={editing && data?.canEdit ? setCell : null}>
                  <ReportPaper id={report} s={snapshot!} m={model} logo={logo!} hidden={hidden} />
                </EditContext.Provider>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* الورق اللي بيتصور: بالمقاس الحقيقي وبرّه الشاشة - the captured papers: real size, off screen */}
      {shown && model && (
        <div ref={holder} aria-hidden style={{ position: "fixed", top: 0, left: -20000, width: 1123, pointerEvents: "none" }}>
          {visible.map((r) => <ReportPaper key={r.id} id={r.id} s={snapshot!} m={model} logo={logo!} hidden={hidden} />)}
          {hidden.has(report) && <ReportPaper id={report} s={snapshot!} m={model} logo={logo!} hidden={hidden} />}
        </div>
      )}
      {cell && snapshot && <EditCell key={cell.id} cell={cell} label={cellLabel(snapshot, cell.id)} day={day} onClose={() => setCell(null)} onSaved={async () => {
        const y = await call<ReadyPayload>(`/api/ready-reports?day=${day}`);
        setData(y);
        setCell(null);
        onChanged();
      }} />}
    </div>,
    document.body
  );
}

function EditCell({ cell, label, day, onClose, onSaved }: { cell: Cell; label: string; day: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const text = cell.text !== undefined;
  const original = cell.over ? cell.over.original : text ? cell.text! : cell.v;
  const [value, setValue] = useState(String(cell.text ?? cell.v));
  const [reason, setReason] = useState(cell.over?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await call("/api/ready-reports", { day, cell: cell.id, ...body });
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const input = "h-12 w-full rounded-xl border border-cardBorder bg-background px-3 text-[17px] font-bold text-white";
  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-black/60 p-3" onClick={() => !busy && onClose()}>
      <form data-edit-cell className="w-full max-w-[420px] rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()} onSubmit={(e) => (e.preventDefault(), void send({ action: "override", value, reason }))}>
        <p className="text-[17px] font-extrabold text-white">✏️ {label}</p>
        <p className="text-[15px] font-bold text-gray-300">الرقم الأصلي: <span dir="ltr" className="font-numbers text-white">{n(original)}</span></p>
        <label className="text-[14px] font-bold text-gray-300">
          القيمة الجديدة
          <input autoFocus dir="ltr" inputMode={text ? "text" : "decimal"} value={value} onChange={(e) => setValue(e.target.value)} className={input} />
        </label>
        <label className="text-[14px] font-bold text-gray-300">
          السبب (إجباري)
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={input} />
        </label>
        {error && <p className="text-[15px] font-bold text-statusRed">⚠️ {error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || reason.trim().length < 3 || !value.trim()} className="h-11 flex-1 rounded-xl bg-brandOrange px-4 text-[16px] font-extrabold text-white disabled:opacity-40">{busy ? "⏳ بيحفظ…" : "حفظ"}</button>
          {cell.over && <button type="button" disabled={busy} onClick={() => send({ action: "clear" })} className="h-11 rounded-xl border border-cardBorder px-3 text-[15px] font-bold text-gray-100">↩️ رجّع الأصلي</button>}
          <button type="button" disabled={busy} onClick={onClose} className="h-11 rounded-xl border border-cardBorder px-3 text-[15px] font-bold text-gray-300">إلغاء</button>
        </div>
      </form>
    </div>
  );
}
