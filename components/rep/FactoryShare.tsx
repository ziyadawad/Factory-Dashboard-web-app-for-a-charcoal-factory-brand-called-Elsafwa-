"use client";

// ⬇️ PDF / صورة و📤 مشاركة لفاتورة المصنع: بعد الحفظ على طول، ومن أي فاتورة قديمة - the factory invoice as a PDF / picture, and sharing: right after
// saving and from any older invoice
import { useEffect, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { receiptPreview } from "@/lib/rep-print";
import { factoryPdf, saveFile } from "@/lib/factory-print";
import type { RepReceipt } from "@/lib/rep-types";

const btn = "flex h-[52px] items-center justify-center gap-2 rounded-2xl text-[16px] font-extrabold active:scale-[0.98] disabled:opacity-50";
export default function FactoryShare({ receipt }: { receipt: RepReceipt }) {
  // الصورة بتجهز من بدري (المشاركة لازم تفتح من الضغطة نفسها) - the picture is ready beforehand (sharing must open from the tap itself)
  const image = useRef<File | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    image.current = null;
    setReady(false);
    setError(null);
    receiptPreview(receipt, 80)
      .then((url) => fetch(url))
      .then((r) => r.blob())
      .then((b) => {
        if (stop) return;
        image.current = new File([b], `${receipt.name}.png`, { type: "image/png" });
        setReady(true);
      })
      .catch((e) => {
        console.error("[factory] share picture:", e);
        if (!stop) setError("صورة الفاتورة ما جهزتش — اقفلها وافتحها تاني");
      });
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
    saveFile(file); // الجهاز مش بيشارك ملفات: الصورة بتنزل - no file sharing here: the picture downloads
  };
  const pdf = async () => {
    if (!image.current || busy) return;
    setBusy(true);
    setError(null);
    try {
      saveFile(await factoryPdf(receipt, image.current));
    } catch (e) {
      console.error("[factory] pdf:", e);
      setError("الـ PDF ما نفعش — نزّل الصورة أو اطبع من 🖨️");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-factory-share className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
        <button type="button" disabled={!ready || busy} onClick={() => void pdf()} className={`${btn} border border-cardBorder bg-card/80 text-white`}>{busy ? "بيجهز…" : "⬇️ PDF"}</button>
        <button type="button" disabled={!ready} onClick={() => image.current && saveFile(image.current)} className={`${btn} border border-cardBorder bg-card/80 text-white`}>⬇️ صورة</button>
        <button type="button" disabled={!ready} onClick={() => void share()} className={`${btn} bg-brandBlue text-white`}>
          <Share2 size={18} /> مشاركة
        </button>
      </div>
      {error && <p role="alert" className="text-center text-[14px] font-bold text-statusRed">{error}</p>}
    </div>
  );
}
