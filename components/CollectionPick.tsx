"use client";

// ☑️ اختيار كذا تحصيل من نفس اليوم ونقلهم مع بعض (قايمة اليوم في مبيعات المناديب + شيت التحصيلات)
// Ticking several collections of one day and moving them together (the reps' day list + the collections sheet)
import type { RepCollectionRow } from "@/lib/rep-types";
import { toEnglishDigits } from "@/lib/format";
import type { RepInvoice } from "@/lib/types";
import type { SaleItem } from "./BatchMove";
import type { MoveItem } from "./DateMoveDialog";

export type Picked = { day: string; ids: number[] };
// يوم تاني = اختيار جديد - another day starts a new selection
export const togglePick = (p: Picked, day: string, id: number): Picked => (p.day !== day ? { day, ids: [id] } : { day, ids: p.ids.includes(id) ? p.ids.filter((x) => x !== id) : [...p.ids, id] });
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const moveItems = (rows: RepCollectionRow[]): MoveItem[] => rows.map((c) => ({ target: { kind: "collection", id: c.id }, label: `${toEnglishDigits(c.customerName)} — ${money(c.amount)}` }));

export function PickBox({ checked, name, onChange, what = "تحصيل" }: { checked: boolean; name: string; onChange: () => void; what?: string }) {
  return (
    <label className="-my-2 inline-grid shrink-0 cursor-pointer place-items-center p-2 max-[1023px]:h-11 max-[1023px]:w-11" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={onChange} aria-label={`اختار ${what} ${name}`} className="h-[18px] w-[18px] accent-brandOrange" />
    </label>
  );
}

export function PickedBar({ rows, onMove, onClear }: { rows: RepCollectionRow[]; onMove: (items: MoveItem[]) => void; onClear: () => void }) {
  if (!rows.length) return null;
  return (
    <div className="my-1 flex flex-wrap items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 py-1.5 text-[15px] text-gray-100" onClick={(e) => e.stopPropagation()}>
      <b>
        ☑️ <span className="font-numbers">{rows.length}</span> متحدد · <span className="font-numbers text-statusGreen">{money(rows.reduce((t, c) => t + c.amount, 0))}</span> ج.م
      </b>
      <button type="button" onClick={() => onMove(moveItems(rows))} className="min-h-[36px] rounded-lg bg-sky-500 px-3 font-extrabold text-black max-[1023px]:min-h-[44px]">
        📅 انقلهم ليوم تاني
      </button>
      <button type="button" onClick={onClear} className="min-h-[36px] rounded-lg border border-cardBorder px-3 font-bold text-gray-300 max-[1023px]:min-h-[44px]">
        إلغاء التحديد
      </button>
    </div>
  );
}

// 🧾 نفس الحاجة لمبيعات اليوم - the same for a day's sales
export type PickedSales = { day: string; ids: string[] };
export function SalesBar({ rows, onMove, onClear }: { rows: RepInvoice[]; onMove: (items: SaleItem[]) => void; onClear: () => void }) {
  return (
    <div data-sales-bar className="sticky start-0 my-1 flex w-fit max-w-[calc(100vw-48px)] flex-wrap items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 py-1.5 text-[15px] text-gray-100" onClick={(e) => e.stopPropagation()}>
      <b>
        ☑️ <span className="font-numbers">{rows.length}</span> متحدد · <span className="font-numbers text-statusGreen">{money(rows.reduce((t, i) => t + i.amount, 0))}</span> ج.م
      </b>
      <button type="button" onClick={() => onMove(rows.map((i) => ({ name: i.id, label: `${toEnglishDigits(i.customer)} — ${money(i.amount)}` })))} className="min-h-[36px] rounded-lg bg-sky-500 px-3 font-extrabold text-black max-[1023px]:min-h-[44px]">
        📅 انقل لـ يوم…
      </button>
      <button type="button" onClick={onClear} className="min-h-[36px] rounded-lg border border-cardBorder px-3 font-bold text-gray-300 max-[1023px]:min-h-[44px]">
        إلغاء التحديد
      </button>
    </div>
  );
}
