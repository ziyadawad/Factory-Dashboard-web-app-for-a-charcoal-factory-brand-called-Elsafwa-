"use client";

// 🏪 تعبئة مخزن القطاعي (مصدر البيع التاني في أبلكيشن المصنع): «🔁 تعبئة القطاعي» و«📋 رصيد افتتاحي» للأدمن بس، والسجل بالرصيد بعد كل حركة
// Filling the retail warehouse (the factory app's second source): the filling and the opening balance (admins only), and the history with the
// balance after every movement
import { useState } from "react";
import { useCan } from "@/lib/share-context";
import type { RetailPayload } from "@/lib/retail-fill";
import type { VanMoves } from "@/lib/van-moves";
import { usePolling } from "@/lib/usePolling";
import VanMovesLog from "../VanMovesLog";
import { StockDialog, type FixedStock } from "./StockDialogs";
import { btnGreen, card, errorText, getJson, Modal } from "./ui";

const API = "/api/control/retail";
export type RetailAction = "fill" | "opening";
const TITLE: Record<RetailAction, string> = { fill: "🔁 تعبئة القطاعي", opening: "📋 رصيد افتتاحي للقطاعي" };

// شباك التعبئة / الافتتاحي: بيجيب رصيد الرئيسي والقطاعي أول ما يتفتح - the dialog: reads the main and retail stock when opened
export function RetailDialog({ action, onClose }: { action: RetailAction; onClose: () => void }) {
  const { data, error } = usePolling<RetailPayload>(API, getJson, 60_000, true, { keepPreviousData: true });
  if (!data?.data)
    return (
      <Modal title={TITLE[action]} onClose={onClose}>
        <p className={`py-8 text-center text-[17px] ${error || data ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : data ? data.problem ?? "المخزن مش متاح دلوقتي" : "جاري التحميل…"}</p>
      </Modal>
    );
  const fixed: FixedStock =
    action === "fill"
      ? { title: TITLE.fill, path: API, from: data.main, to: data.warehouse, kinds: ["🛍️ شكاير", "📦 أكياس", "🪵 خشب"].slice(0, data.main.length), reasons: ["تعبئة القطاعي", "طلب المحل"] }
      : { title: TITLE.opening, path: API, from: [data.warehouse], reasons: ["رصيد افتتاحي"], note: "لأول مرة بس: بيسجل اللي موجود فعلا في القطاعي من غير ما يخصم من المخزن الرئيسي. أي تعبئة بعد كده من «🔁 تعبئة القطاعي»" };
  return <StockDialog kind={action === "fill" ? "transfer" : "reco"} data={data.data} fixed={fixed} onClose={onClose} />;
}

export function RetailLog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="🧾 سجل مخزن القطاعي" onClose={onClose} wide>
      <VanMovesLog retail base={`${API}?moves=1`} fetcher={getJson as (url: string) => Promise<VanMoves>} onNow={() => {}} />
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
      {open && <RetailDialog action="fill" onClose={() => setOpen(false)} />}
    </section>
  );
}
