"use client";

// 🏪 مخزن القطاعي (مصدر البيع التاني في أبلكيشن المصنع): الرصيد + «🔁 تعبئة القطاعي» و«رصيد افتتاحي» للأدمن بس + السجل
// The retail warehouse (the factory app's second source): its stock + filling and the opening balance (admins only) + the history
import { useState } from "react";
import { useCan } from "@/lib/share-context";
import { bagsPer, stockText } from "@/lib/retail";
import type { RetailPayload } from "@/lib/retail-fill";
import type { VanMoves } from "@/lib/van-moves";
import { usePolling } from "@/lib/usePolling";
import VanMovesLog from "../VanMovesLog";
import { StockDialog, type FixedStock } from "./StockDialogs";
import { btnGreen, btnPlain, card, errorText, getJson, Modal } from "./ui";

const API = "/api/control/retail";
export default function RetailFill({ active = true, shortcut = false }: { active?: boolean; shortcut?: boolean }) {
  const can = useCan("retail_fill");
  const { data, error } = usePolling<RetailPayload>(API, getJson, 60_000, active && (!shortcut || can), { keepPreviousData: true });
  const [open, setOpen] = useState<"fill" | "opening" | "log" | null>(null);
  if (shortcut && !can) return null;
  const stock = data?.data;
  const own = (stock?.bins ?? []).filter((b) => b.warehouse === data!.warehouse && b.qty > 0);
  const item = (code: string) => stock?.items.find((i) => i.code === code);
  const title = "🏪 مخزن القطاعي";
  const fixed: FixedStock | null =
    !data || !stock || (open !== "fill" && open !== "opening") ? null
    : open === "fill" ? { title: "🔁 تعبئة القطاعي", path: API, from: data.main, to: data.warehouse, kinds: ["📦 باكتات", "🛍️ شكاير"], reasons: ["تعبئة القطاعي", "طلب المحل"] }
    : { title: "📋 رصيد افتتاحي للقطاعي", path: API, from: [data.warehouse], reasons: ["رصيد افتتاحي"], note: "لأول مرة بس: بيسجل اللي موجود فعلا في القطاعي من غير ما يخصم من المخزن الرئيسي. أي تعبئة بعد كده من «🔁 تعبئة القطاعي»" };
  return (
    <section data-retail-fill className={`${card} flex flex-col gap-2 ${shortcut ? "self-start p-4" : "p-3"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-extrabold text-white">{title}</h2>
        {!shortcut && <span className="text-[14px] text-gray-400">بيتباع منه في أبلكيشن المصنع</span>}
      </div>
      {!data && <p className={`text-[15px] ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>}
      {data?.problem && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⏳ {data.problem}</p>}
      {!shortcut && stock && (
        <p data-retail-stock className="flex flex-wrap gap-1.5 text-[15px] text-gray-200">
          {own.map((b) => (
            <span key={b.code} className="rounded-xl border border-cardBorder bg-background/50 px-2.5 py-1">
              {item(b.code)?.name ?? b.code} <b className="font-numbers text-brandOrange">{bagsPer(b.code) ? stockText(b.qty, bagsPer(b.code)) : `${b.qty.toLocaleString("en-US")} ${item(b.code)?.uom ?? ""}`}</b>
            </span>
          ))}
          {!own.length && <span className="text-gray-400">المخزن فاضي</span>}
        </p>
      )}
      <div className="flex flex-wrap gap-2 max-[639px]:[&>button]:flex-1">
        {can && <button type="button" disabled={!stock} onClick={() => setOpen("fill")} className={`${btnGreen} min-h-[46px] !text-[16px]`}>🔁 تعبئة القطاعي</button>}
        {can && !shortcut && <button type="button" disabled={!stock} onClick={() => setOpen("opening")} className={`${btnPlain} min-h-[46px] !text-[16px]`}>📋 رصيد افتتاحي</button>}
        {!shortcut && <button type="button" disabled={!stock} onClick={() => setOpen("log")} className={`${btnPlain} min-h-[46px] !text-[16px]`}>🧾 السجل</button>}
      </div>
      {fixed && stock && <StockDialog kind={open === "fill" ? "transfer" : "reco"} data={stock} fixed={fixed} onClose={() => setOpen(null)} />}
      {open === "log" && (
        <Modal title={`🧾 سجل ${title}`} onClose={() => setOpen(null)} wide>
          <VanMovesLog retail base={`${API}?moves=1`} fetcher={getJson as (url: string) => Promise<VanMoves>} onNow={() => {}} />
        </Modal>
      )}
    </section>
  );
}
