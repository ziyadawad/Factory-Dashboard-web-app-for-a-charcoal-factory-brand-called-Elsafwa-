"use client";

// 🏭 فاتورة / تحصيل المصنع: التفاصيل + معاينة الورقة، 🖨️ طباعة على الطابعة الحرارية على طول، و⬇️ PDF / صورة و📤 مشاركة؛ والمتصفح / A4 احتياطي
// The factory's invoice / collection: details + the paper preview, print straight to the thermal printer, PDF / picture, and share; the browser /
// A4 is a fallback
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { loadPaper, printErrorText } from "@/lib/rep-print";
import { printThermal } from "@/lib/factory-thermal";
import { drawPaper, type FactoryPrintSettings, loadPrintSettings, PAPERS, paperWidthPx, savePrintSettings } from "@/lib/factory-print";
import type { RepReceipt } from "@/lib/rep-types";
import { Corrections, ReceiptDetails } from "./Printing";
import FactoryShare from "./FactoryShare";
import InvoiceWaLine from "./InvoiceWaLine";
import { BrowserPrintButton, FactoryPrinterLine, ThermalPreview } from "./FactoryPrinter";
import { SOURCE_TEXT } from "@/lib/retail";

const btn = "h-14 rounded-2xl text-[18px] font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50";

export function PaperButtons({ value, onChange }: { value: string; onChange: (p: FactoryPrintSettings["paper"]) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="مقاس الورق">
      {PAPERS.map((p) => (
        <button key={p.id} type="button" aria-pressed={value === p.id} onClick={() => onChange(p.id)} className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1 ${value === p.id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}>
          <b className="text-[17px] leading-tight">{p.label}</b>
          <span className="text-[12px] text-gray-400">{p.hint}</span>
        </button>
      ))}
    </div>
  );
}

// المعاينة = نفس الورقة اللي بتتطبع، متصغّرة لعرض الشاشة - the preview = the printed paper itself, scaled to the screen
export function PaperPreview({ receipt, settings }: { receipt: RepReceipt; settings: Pick<FactoryPrintSettings, "paper" | "note"> }) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 300, width: 300 });
  const { paper, note } = settings;
  useEffect(() => {
    let stop = false;
    let doc: HTMLElement | null = null;
    const measure = () => {
      if (stop || !doc || !box.current) return;
      const w = paperWidthPx(paper);
      const scale = Math.min(paper === "a4" ? 1 : 1.25, box.current.clientWidth / w);
      setFit({ scale, width: w * scale, height: doc.offsetHeight * scale });
    };
    drawPaper(host.current!, receipt, { paper, note }).then((d) => {
      doc = d;
      measure();
    });
    window.addEventListener("resize", measure);
    return () => {
      stop = true;
      window.removeEventListener("resize", measure);
    };
  }, [receipt, paper, note]);
  return (
    <div ref={box} data-paper-preview={paper} className="w-full">
      <div className="mx-auto overflow-hidden rounded-lg bg-white" style={{ width: fit.width, height: fit.height }}>
        <div ref={host} style={{ width: paperWidthPx(paper), transform: `scale(${fit.scale})`, transformOrigin: "top right" }} />
      </div>
    </div>
  );
}

export default function FactoryReceipt({ receipt, invoice, onClose, onError, onSettings }: { receipt: RepReceipt; invoice: string | null; onClose: () => void; onError: (text: string) => void; onSettings: () => void }) {
  const [settings, setSettings] = useState<FactoryPrintSettings>(loadPrintSettings);
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const print = async () => {
    setBusy(true);
    try {
      await printThermal(receipt);
    } catch (e) {
      onError(await printErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const collection = receipt.kind === "collection";
  return (
    <div data-factory-receipt className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur" role="dialog" aria-modal="true" aria-label={collection ? "تفاصيل التحصيل" : "تفاصيل الفاتورة"}>
      <div className="mx-auto flex w-full max-w-[640px] flex-1 min-h-0 flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[21px] font-extrabold text-white">{collection ? "💵 تفاصيل التحصيل" : receipt.saleKind === "sacks" ? "🛍️ فاتورة شكاير" : "📦 فاتورة باكتات"}</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>
        {receipt.source && <p data-source={receipt.source} className={`self-start rounded-full border px-3 text-[15px] font-extrabold leading-[1.9] ${receipt.source === "retail" ? "border-sky-400/60 bg-sky-400/10 text-sky-300" : "border-cardBorder bg-white/5 text-gray-200"}`}>المصدر: {SOURCE_TEXT[receipt.source]}</p>}
        {receipt.temporary && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⏳ لسه متسجلتش — هتتبعت لوحدها أول ما النت يرجع</p>}
        {!collection && !receipt.temporary && <InvoiceWaLine invoice={receipt.name} old />}
        {receipt.paymentError && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⚠ {receipt.paymentError}</p>}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
          <ReceiptDetails receipt={receipt} />
          {invoice && <Corrections invoice={invoice} />}
          <p className="text-[14px] font-bold text-gray-400">🧾 معاينة الطباعة</p>
          <ThermalPreview receipt={receipt} paper={loadPaper()} note={settings.note} />
          <button type="button" aria-expanded={browser} onClick={() => setBrowser(!browser)} className="min-h-11 rounded-xl border border-cardBorder text-[14px] font-bold text-gray-300">
            🖥️ طباعة المتصفح / A4 ومقاس الـ PDF {browser ? "▲" : "▼"}
          </button>
          {browser && (
            <>
              <PaperButtons
                value={settings.paper}
                onChange={(paper) => {
                  const next = { ...settings, paper };
                  setSettings(next);
                  savePrintSettings(next);
                }}
              />
              <BrowserPrintButton receipt={receipt} className="shrink-0" />
              <PaperPreview receipt={receipt} settings={settings} />
            </>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <FactoryPrinterLine onSettings={onSettings} />
          <button type="button" data-thermal-print disabled={busy} onClick={print} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
            {busy ? "بيطبع…" : "🖨️ طباعة"}
          </button>
          <FactoryShare receipt={receipt} />
        </div>
      </div>
    </div>
  );
}
