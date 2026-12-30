"use client";

// ⚙️ إعدادات طباعة المصنع: 🖨️ الطابعة الحرارية، الطباعة لوحدها بعد الحفظ، سطر آخر الفاتورة، والمعاينة؛ وطباعة المتصفح احتياطي مقفول
// The factory's print settings: the thermal printer, auto-print after saving, the invoice's last line and the preview; browser printing is a
// collapsed fallback
import { useEffect, useState } from "react";
import { type FactoryPrintSettings, loadPrintSettings, savePrintSettings } from "@/lib/factory-print";
import type { RepOptions, RepReceipt } from "@/lib/rep-types";
import { PaperButtons, PaperPreview } from "./FactoryReceipt";
import FactoryPrinter, { BrowserPrintButton, ThermalPreview } from "./FactoryPrinter";
import { type PaperWidth, loadPaper } from "@/lib/rep-print";

const card = "rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3";

export default function FactorySettings({ options }: { options: RepOptions }) {
  const [s, setS] = useState<FactoryPrintSettings | null>(null);
  const [browser, setBrowser] = useState(false);
  const [roll, setRoll] = useState<PaperWidth>(80);
  const [sample, setSample] = useState<RepReceipt | null>(null);
  useEffect(() => {
    setS(loadPrintSettings());
    setRoll(loadPaper());
    const now = new Date();
    setSample({
      name: "TEST-0001", temporary: false, date: now.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }), time: now.toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit" }),
      repName: options.rep.name, van: options.rep.van, factory: true, saleKind: "sacks", customerName: "طباعة تجربة", customerPhone: "01000000000", customerAddress: null,
      items: [{ name: "شيكارة فحم برتقال خشن", qty: 5, rate: 600, amount: 3000 }, { name: "شيكارة فحم جازوارينا ناعم", qty: 10, rate: 525, amount: 5250 }],
      subtotal: 8250, discount: 250, total: 8000, paid: 5000, remaining: 3000, payments: [{ text: "فودافون كاش", amount: 5000 }], previousBalance: 1000, newBalance: 4000,
      companyName: options.companyName, thanks: options.thanks,
    });
  }, [options.rep.name, options.rep.van, options.companyName, options.thanks]);
  if (!s) return null;
  const change = (patch: Partial<FactoryPrintSettings>) => {
    const next = { ...s, ...patch };
    setS(next);
    savePrintSettings(next);
  };
  return (
    <div className="flex flex-col gap-4">
      {/* العرض بيتغير جوه القسم، فالمعاينة بتقراه بعد الضغطة - the width changes inside the section; the preview reads it after the tap */}
      <div onClick={() => setTimeout(() => setRoll(loadPaper()), 0)}>
        <FactoryPrinter sample={sample} />
      </div>
      <section className={card}>
        <button type="button" role="switch" aria-checked={s.auto} onClick={() => change({ auto: !s.auto })} className="flex min-h-14 items-center gap-3 rounded-xl border border-cardBorder bg-background/60 px-4 py-2 text-start">
          <span className="flex-1">
            <b className="block text-[17px] text-white">اطبع لوحدها بعد الحفظ</b>
            <span className="text-[13px] text-gray-400">على الطابعة على طول أول ما الفاتورة أو التحصيل يتسجل</span>
          </span>
          <span className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${s.auto ? "bg-statusGreen" : "bg-white/15"}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${s.auto ? "start-7" : "start-1"}`} />
          </span>
        </button>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-bold text-gray-300">ملاحظة بتتطبع آخر كل فاتورة (اختياري)</span>
          <textarea value={s.note} onChange={(e) => change({ note: e.target.value.slice(0, 160) })} rows={2} placeholder="مثلا: البضاعة المباعة ترد خلال 3 أيام" className="rounded-xl border border-cardBorder bg-background/60 px-4 py-2 text-[16px] text-white outline-none focus:border-brandOrange" />
        </label>
        {sample && <ThermalPreview receipt={sample} paper={roll} note={s.note} />}
      </section>
      {/* 🖥️ الاحتياطي: شباك المتصفح، ومقاسه هو مقاس الـ PDF - the fallback: the browser's dialog; its paper is also the PDF's */}
      <button type="button" aria-expanded={browser} onClick={() => setBrowser(!browser)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
        🖥️ طباعة عادية من المتصفح / A4 (احتياطي) {browser ? "▲" : "▼"}
      </button>
      {browser && (
        <section className={card}>
          <p className="text-[14px] text-gray-400">مقاس ورق المتصفح والـ PDF</p>
          <PaperButtons value={s.paper} onChange={(paper) => change({ paper })} />
          {sample && <BrowserPrintButton receipt={sample} />}
          {sample && <PaperPreview receipt={sample} settings={s} />}
        </section>
      )}
    </div>
  );
}
