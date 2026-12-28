"use client";

// 🏭 فاتورة / تحصيل المصنع: التفاصيل + معاينة الورقة بالظبط (A4 / 80 / 58)، 🖨️ طباعة من شباك المتصفح و📤 مشاركة صورة
// The factory's invoice / collection: details + the exact paper preview (A4 / 80 / 58), print through the browser, and share as a picture
import { useEffect, useRef, useState } from "react";
import { Share2, X } from "lucide-react";
import { loadPrinter, printErrorText, printReceiptAsking, receiptPreview } from "@/lib/rep-print";
import { drawPaper, type FactoryPrintSettings, loadPrintSettings, PAPERS, paperWidthPx, printFactory, savePrintSettings } from "@/lib/factory-print";
import type { RepReceipt } from "@/lib/rep-types";
import { Corrections, ReceiptDetails } from "./Printing";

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

export default function FactoryReceipt({ receipt, invoice, onClose, onError }: { receipt: RepReceipt; invoice: string | null; onClose: () => void; onError: (text: string) => void }) {
  const [settings, setSettings] = useState<FactoryPrintSettings>(loadPrintSettings);
  const [bluetooth, setBluetooth] = useState(false);
  const [busy, setBusy] = useState(false);
  const image = useRef<File | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setBluetooth(!!loadPrinter()), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // صورة المشاركة بتجهز من بدري (المشاركة لازم تفتح من الضغطة نفسها) - the share picture is ready beforehand (sharing must open from the tap itself)
  useEffect(() => {
    let stop = false;
    image.current = null;
    setReady(false);
    receiptPreview(receipt, 80)
      .then((url) => fetch(url))
      .then((r) => r.blob())
      .then((b) => {
        if (stop) return;
        image.current = new File([b], `${receipt.name}.png`, { type: "image/png" });
        setReady(true);
      })
      .catch((e) => console.error("[factory] share picture:", e));
    return () => {
      stop = true;
    };
  }, [receipt]);
  const share = async () => {
    const file = image.current;
    if (!file) return;
    try {
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: `${receipt.name} — ${receipt.customerName}` });
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
    // الجهاز مش بيشارك ملفات: الصورة بتنزل - no file sharing here: the picture downloads
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const viaBluetooth = async () => {
    setBusy(true);
    try {
      await printReceiptAsking(receipt);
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
        {receipt.temporary && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⏳ لسه متسجلتش — هتتبعت لوحدها أول ما النت يرجع</p>}
        {receipt.paymentError && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⚠ {receipt.paymentError}</p>}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
          <ReceiptDetails receipt={receipt} />
          {invoice && <Corrections invoice={invoice} />}
          <p className="text-[14px] font-bold text-gray-400">🧾 معاينة الطباعة</p>
          <PaperButtons
            value={settings.paper}
            onChange={(paper) => {
              const next = { ...settings, paper };
              setSettings(next);
              savePrintSettings(next);
            }}
          />
          <PaperPreview receipt={receipt} settings={settings} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printFactory(receipt, settings)} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
            🖨️ طباعة
          </button>
          <button type="button" disabled={!ready} onClick={share} className={`${btn} bg-brandBlue text-white`}>
            <Share2 size={20} /> مشاركة
          </button>
          {bluetooth && (
            <button type="button" disabled={busy} onClick={viaBluetooth} className={`${btn} col-span-2 !h-12 border border-cardBorder text-[15px] text-gray-200`}>
              {busy ? "بيطبع…" : "🔵 طابعة البلوتوث المحفوظة"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
