"use client";

// 📄 التقرير ورقة على طول: طباعة · PDF · صورة. الورق المعروض هو نفسه اللي بيتصور - the report opens as a page: print, PDF, picture. The
// papers on screen are the very ones captured
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useOnGoHome } from "@/lib/go-home";
import { btnMain, btnPlain } from "../control/ui";
import { saveBlob } from "../ExportPreview";
import { pdfOf, pngOf, printShots, shootPapers } from "../ready-reports/export";

export interface ViewerPage { key: string; w: number; h: number; paper: ReactNode }
const LOGO = "/brand/logo-paper.png";
// excel = التقرير ده ليه ملف إكسيل كمان - this report also has an Excel file
export default function ReportViewer({ title, file, pages, error, onClose, excel }: { title: string; file: string; pages: ((logo: string) => ViewerPage[]) | null; error: string | null; onClose: () => void; excel?: (logo: string) => Promise<Blob> }) {
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useOnGoHome(onClose);
  // اللوجو كـ data URL عشان الآيفون يصوره من أول مرة - the logo as a data URL so iPhones capture it the first time
  useEffect(() => {
    fetch(LOGO)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo"))))
      .then((b) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = no; f.readAsDataURL(b); }))
      .then(setLogo)
      .catch(() => setLogo(LOGO));
  }, []);
  useLayoutEffect(() => {
    const size = () => box.current && setWidth(box.current.clientWidth);
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);
  const list = logo && pages ? pages(logo) : null;
  const run = async (kind: "print" | "pdf" | "png" | "xlsx") => {
    const nodes = Array.from(box.current?.querySelectorAll<HTMLElement>("[data-page]") ?? []).map((n) => n.firstElementChild as HTMLElement);
    if (busy || !nodes.length) return;
    setNote(null);
    setBusy("بيجهز…");
    try {
      if (kind === "xlsx") return saveBlob(await excel!(logo!), `${file}.xlsx`);
      const shots = await shootPapers(nodes, (n) => nodes.length > 1 && setBusy(`صفحة ${n} من ${nodes.length}…`));
      if (kind === "print") await printShots(shots, file);
      else saveBlob(kind === "pdf" ? await pdfOf(shots, file) : await pngOf(shots), `${file}.${kind}`);
    } catch (e) {
      console.error("[hr-report] export failed:", e);
      setNote("⚠️ الملف ما اتعملش — جرب تاني");
    } finally {
      setBusy(null);
    }
  };
  const off = !list || !!busy;
  return createPortal(
    <div data-ready data-hr-report className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]/[0.97]" dir="rtl" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <h3 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white max-[639px]:basis-[calc(100%-60px)]">{title}</h3>
        {(busy || note) && <span role="status" className="text-[15px] font-bold text-brandYellow max-[639px]:order-3 max-[639px]:basis-full">{busy ? `⏳ ${busy}` : note}</span>}
        <button type="button" disabled={off} onClick={() => run("print")} className={`${btnMain} max-[639px]:order-2 max-[639px]:flex-1`}>🖨️ طباعة</button>
        <button type="button" disabled={off} onClick={() => run("pdf")} className={`${btnPlain} max-[639px]:order-2 max-[639px]:flex-1`}>⬇️ PDF</button>
        <button type="button" disabled={off} onClick={() => run("png")} className={`${btnPlain} max-[639px]:order-2 max-[639px]:flex-1`}>🖼️ صورة</button>
        {excel && <button type="button" disabled={off} onClick={() => run("xlsx")} className={`${btnPlain} max-[639px]:order-2 max-[639px]:flex-1`}>📊 Excel</button>}
        <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white max-[639px]:order-1"><X className="h-5 w-5" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div ref={box} className={`min-w-0 ${zoom ? "overflow-x-auto" : "overflow-hidden"}`}>
          {!list ? (
            <p role="status" className={`py-16 text-center text-[17px] font-bold ${error ? "text-statusRed" : "text-gray-300"}`}>{error ? `⚠️ ${error}` : "⏳ بيجهز التقرير…"}</p>
          ) : (
            list.map((p) => {
              const fit = width ? Math.min(1.25, width / p.w) : 0;
              const scale = zoom ? Math.max(1, fit) : fit;
              return (
                // الضغط على الورقة في الموبايل = تكبير - on a phone a tap on the paper zooms
                <div key={p.key} data-preview={p.key} onClick={() => fit < 1 && setZoom((z) => !z)} style={{ width: p.w * scale, height: p.h * scale, margin: "0 auto 12px", position: "relative" }}>
                  <div data-page style={{ width: p.w, height: p.h, transform: `scale(${scale})`, transformOrigin: "top left", position: "absolute", top: 0, left: 0 }}>{p.paper}</div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
