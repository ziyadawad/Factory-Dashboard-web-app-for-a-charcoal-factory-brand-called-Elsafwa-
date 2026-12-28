"use client";

// ⚙️ إعدادات طباعة المصنع: مقاس الورق، الطباعة لوحدها بعد الحفظ، سطر آخر الفاتورة، ومعاينة / طباعة تجربة
// The factory's print settings: paper size, auto-print after saving, the invoice's last line, and a preview / test print
import { useEffect, useState } from "react";
import { type FactoryPrintSettings, loadPrintSettings, printFactory, savePrintSettings } from "@/lib/factory-print";
import type { RepOptions, RepReceipt } from "@/lib/rep-types";
import { PaperButtons, PaperPreview } from "./FactoryReceipt";
import { PrinterSettings } from "./Printing";

const card = "rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3";

export default function FactorySettings({ options }: { options: RepOptions }) {
  const [s, setS] = useState<FactoryPrintSettings | null>(null);
  const [bluetooth, setBluetooth] = useState(false);
  const [sample, setSample] = useState<RepReceipt | null>(null);
  useEffect(() => {
    setS(loadPrintSettings());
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
      <section className={card}>
        <h3 className="text-[19px] font-extrabold text-white">🖨️ مقاس الورق</h3>
        <PaperButtons value={s.paper} onChange={(paper) => change({ paper })} />
        <button type="button" role="switch" aria-checked={s.auto} onClick={() => change({ auto: !s.auto })} className="flex min-h-14 items-center gap-3 rounded-xl border border-cardBorder bg-background/60 px-4 py-2 text-start">
          <span className="flex-1">
            <b className="block text-[17px] text-white">اطبع لوحدها بعد الحفظ</b>
            <span className="text-[13px] text-gray-400">شباك الطباعة بيفتح أول ما الفاتورة أو التحصيل يتسجل</span>
          </span>
          <span className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${s.auto ? "bg-statusGreen" : "bg-white/15"}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${s.auto ? "start-7" : "start-1"}`} />
          </span>
        </button>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-bold text-gray-300">ملاحظة بتتطبع آخر كل فاتورة (اختياري)</span>
          <textarea value={s.note} onChange={(e) => change({ note: e.target.value.slice(0, 160) })} rows={2} placeholder="مثلا: البضاعة المباعة ترد خلال 3 أيام" className="rounded-xl border border-cardBorder bg-background/60 px-4 py-2 text-[16px] text-white outline-none focus:border-brandOrange" />
        </label>
        <p className="rounded-xl bg-sky-400/10 px-3 py-2 text-[14px] leading-[1.7] text-sky-200">
          ℹ️ الطباعة من شباك المتصفح على أي طابعة متوصلة بالجهاز. اختارها أول مرة والمتصفح بيفتكرها؛ ولو عايزها دايما، خليها الطابعة الافتراضية من إعدادات الجهاز. للحراري: اختار مقاس الرول نفسه و«الهوامش: بدون».
        </p>
        <button type="button" disabled={!sample} onClick={() => sample && printFactory(sample, s)} className="h-14 rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-[18px] font-extrabold text-white">
          🧪 طباعة تجربة
        </button>
        {sample && <PaperPreview receipt={sample} settings={s} />}
      </section>
      {/* الطابعة البلوتوث القديمة لسه شغالة للي عنده واحدة - the Bluetooth printer still works for whoever has one */}
      <button type="button" aria-expanded={bluetooth} onClick={() => setBluetooth(!bluetooth)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
        🔵 طابعة بلوتوث (اختياري) {bluetooth ? "▲" : "▼"}
      </button>
      {bluetooth && <PrinterSettings rep={options.rep} companyName={options.companyName} thanks={options.thanks} />}
    </div>
  );
}
