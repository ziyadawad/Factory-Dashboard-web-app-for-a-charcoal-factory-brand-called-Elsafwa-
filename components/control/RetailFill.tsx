"use client";

// 🏪 مخزن القطاعي (مصدر البيع التاني في أبلكيشن المصنع)، للأدمن بس: «زوّد منتج» = تحويل من المخزن الرئيسي، و«اسحب منتج» بسببه (والبيع بفاتورة المصنع)
// The retail warehouse (the factory app's second source), admins only: adding = a transfer from the main one; pulling out with a reason (a sale goes
// through the factory invoice)
import { useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { openApp } from "@/lib/factory-open";
import { RETAIL } from "@/lib/retail";
import { useCan } from "@/lib/share-context";
import type { RetailPayload } from "@/lib/retail-fill";
import type { StockPayload } from "@/lib/stock-admin-types";
import { usePolling } from "@/lib/usePolling";
import { StockDialog, type FixedStock } from "./StockDialogs";
import { btnGreen, btnMain, btnPlain, card, errorText, getJson, Modal } from "./ui";

const API = "/api/control/retail";
const TITLE = "➕ زوّد منتج للقطاعي";

// بيجيب رصيد الرئيسي والقطاعي أول ما يتفتح - reads the main and retail stock when opened
export function RetailDialog({ onClose }: { onClose: () => void }) {
  const { data, error } = usePolling<RetailPayload>(API, getJson, 60_000, true, { keepPreviousData: true });
  if (!data?.data)
    return (
      <Modal title={TITLE} onClose={onClose}>
        <p className={`py-8 text-center text-[17px] ${error || data ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : data ? data.problem ?? "المخزن مش متاح دلوقتي" : "جاري التحميل…"}</p>
      </Modal>
    );
  const fixed: FixedStock = { title: TITLE, path: API, from: data.main, to: data.warehouse, kinds: ["🛍️ شكاير", "📦 أكياس", "🪵 خشب"].slice(0, data.main.length), reasons: ["تعبئة القطاعي", "طلب المحل"] };
  return <StockDialog kind="transfer" data={data.data} fixed={fixed} onClose={onClose} />;
}

// ➖ اسحب منتج: السبب الأول. البيع بيفتح فاتورة المصنع عشان الفلوس تتسجل - the reason first; a sale opens the factory invoice so the money is recorded
const WHY = [{ icon: "🎁", text: "هدية" }, { icon: "🗑️", text: "تالف / إهلاك" }, { icon: "🧪", text: "عينة" }];
const factory = dashboardConfig.sales.factory;
export function RetailPull({ data, onClose }: { data: StockPayload; onClose: () => void }) {
  const [why, setWhy] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (why) return <StockDialog kind="issue" data={data} fixed={{ title: `➖ اسحب من القطاعي — ${why}`, from: [RETAIL.warehouse], reasons: [why], groups: () => false }} onClose={onClose} />;
  const sell = async () => {
    setBusy(true);
    setError(await openApp({ id: factory.id, name: factory.name }));
    setBusy(false);
  };
  const box = "flex min-h-[96px] py-3 flex-col items-center justify-center gap-1 rounded-2xl border-2 text-[19px] font-extrabold text-white transition-colors";
  return (
    <Modal title="➖ اسحب منتج من القطاعي" onClose={onClose}>
      <div data-pull className="flex flex-col gap-4">
        <p className="text-[16px] font-bold text-gray-300">خارج ليه؟</p>
        <div className="grid grid-cols-2 gap-3">
          {WHY.map((w) => <button key={w.text} type="button" data-why={w.text} onClick={() => setWhy(w.text)} className={`${box} border-cardBorder bg-background/50 hover:border-brandOrange`}><span className="text-[30px] leading-none" aria-hidden>{w.icon}</span>{w.text}</button>)}
          <button type="button" data-why="بيع" aria-pressed={selling} onClick={() => setSelling(true)} className={`${box} ${selling ? "border-statusGreen bg-statusGreen/15" : "border-statusGreen/50 bg-statusGreen/5 hover:border-statusGreen"}`}><span className="text-[30px] leading-none" aria-hidden>💰</span>بيع</button>
        </div>
        {selling && (
          <div className="flex flex-col gap-3 rounded-xl border border-statusGreen/50 bg-statusGreen/10 p-3">
            <p className="text-[16px] text-gray-100">البيع بيتعمل بفاتورة المصنع عشان الفلوس تتسجل. اختار «🏪 قطاعي» في الفاتورة والرصيد بيتخصم لوحده.</p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void sell()} className={`${btnMain} min-h-[48px] flex-1`}>{busy ? "بيفتح…" : "🧾 افتح فاتورة المصنع"}</button>
              <button type="button" disabled={busy} onClick={() => setSelling(false)} className={btnPlain}>رجوع</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="font-bold text-statusRed">{error}</p>}
      </div>
    </Modal>
  );
}

// ⚙️ اختصار التعبئة في الإعدادات - the filling shortcut in the settings
export default function RetailFill() {
  const can = useCan("retail_fill");
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <section data-retail-fill className={`${card} flex flex-col gap-2 self-start p-4`}>
      <h2 className="text-[18px] font-extrabold text-white">🏪 مخزن القطاعي</h2>
      <button type="button" onClick={() => setOpen(true)} className={`${btnGreen} min-h-[46px] !text-[16px]`}>🔁 تعبئة القطاعي</button>
      {open && <RetailDialog onClose={() => setOpen(false)} />}
    </section>
  );
}
