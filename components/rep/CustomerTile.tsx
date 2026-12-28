"use client";

// 📋 قايمة مربع من «عملائي» في البروفايل (على خطي / اشتروا الشهر / متوقفين / جداد الشهر / المديونية): بحث وترتيب، والضغط = كارت العميل.
// القايمة من نفس قاعدة الرقم اللي على المربع (lib/rep-customers.ts) - the list behind a profile tile: search and sort, a tap opens the
// card; built from the very rule behind the tile's number
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import type { RepCustomerInfo, RepCustomerList } from "@/lib/rep-types";
import { money, repFetch } from "./api";
import { ACTIVITY, ContactButtons, digitsOf, dmy, sinceText, useCard } from "./CustomerCard";

export type TileId = "route" | "bought" | "stopped" | "new" | "debt";
export const TILE_TITLE: Record<TileId, string> = { route: "👥 على خطي", bought: "🟢 اشتروا الشهر", stopped: "🔴 متوقفين", new: "✨ جداد الشهر", debt: "💰 المديونية" };
type SortId = "name" | "last" | "debt";
const SORTS: { id: SortId; label: string }[] = [{ id: "name", label: "الاسم" }, { id: "last", label: "آخر شرا" }, { id: "debt", label: "المديونية" }];
const FIRST_SORT: Record<TileId, SortId> = { route: "name", bought: "last", stopped: "last", new: "last", debt: "debt" };
const owed = (c: RepCustomerInfo) => c.vanDebt ?? c.debt;
const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const PAGE = 100;

export function tileRows(list: RepCustomerList, tile: TileId): RepCustomerInfo[] {
  if (tile === "debt") return list.owing ?? [];
  if (tile === "bought") return list.customers.filter((c) => c.activeMonth);
  if (tile === "stopped") return list.customers.filter((c) => c.activity === "stopped");
  if (tile === "new") return list.customers.filter((c) => c.createdMonth);
  return list.customers;
}

export default function CustomerTile({ tile, month, monthLabel, version, onBack }: { tile: TileId; month: string; monthLabel: string; version: number; onBack: () => void }) {
  const card = useCard();
  const [data, setData] = useState<RepCustomerList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortId>(FIRST_SORT[tile]);
  const [shown, setShown] = useState(PAGE);
  const load = useCallback(async () => {
    try {
      setData(await repFetch<RepCustomerList>(`/api/rep/customers?month=${month}`, { timeoutMs: 30_000 }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    }
  }, [month]);
  // version = اتعدّل أو اتشال عميل من الكارت - a customer was edited or removed from the card
  useEffect(() => void load(), [load, version]);
  useRefreshSignal(() => void load());
  useEffect(() => setShown(PAGE), [q, sort]);

  const all = useMemo(() => (data ? tileRows(data, tile) : []), [data, tile]);
  const list = useMemo(() => {
    const n = norm(q);
    const d = digitsOf(q);
    const hits = !n ? all : all.filter((c) => norm(c.name).includes(n) || norm(c.area ?? "").includes(n) || norm(c.address ?? "").includes(n) || (d.length >= 3 && digitsOf(c.phone ?? "").includes(d)));
    const byName = (a: RepCustomerInfo, b: RepCustomerInfo) => a.name.localeCompare(b.name, "ar");
    return [...hits].sort(sort === "name" ? byName : sort === "debt" ? (a, b) => owed(b) - owed(a) || byName(a, b) : (a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? "") || byName(a, b));
  }, [all, q, sort]);
  const total = tile === "debt" ? all.reduce((s, c) => s + owed(c), 0) : 0;

  return (
    <div className="flex flex-col gap-3 pb-24">
      <button type="button" onClick={onBack} className="flex min-h-[44px] items-center gap-2 self-start rounded-full border border-white/10 bg-card/80 py-2 ps-3 pe-4 text-[16px] font-extrabold text-gray-100">
        <ArrowRight size={20} /> {TILE_TITLE[tile]} {data && <span className="font-numbers text-gray-400">({all.length})</span>}
      </button>
      <label className="flex min-w-0 items-center gap-2 rounded-xl border border-cardBorder bg-card/80 px-3">
        <Search size={18} className="text-gray-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر بالاسم أو الموبايل أو المنطقة" className="h-12 min-w-0 flex-1 bg-transparent text-[17px] text-white outline-none" />
        {q && <button type="button" onClick={() => setQ("")} aria-label="امسح" className="-me-3.5 flex h-11 w-11 shrink-0 items-center justify-center text-gray-500"><X size={16} /></button>}
      </label>
      <div className="flex items-center gap-1.5">
        <span className="shrink-0 text-[14px] text-gray-400">رتّب:</span>
        {SORTS.map((s) => (
          <button key={s.id} type="button" aria-pressed={sort === s.id} onClick={() => setSort(s.id)} className={`h-11 flex-1 rounded-xl border px-1 text-[14px] font-bold ${sort === s.id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-card/70 text-gray-300"}`}>{s.label}</button>
        ))}
      </div>
      {data && (
        <p className="text-[14px] text-gray-400">
          {list.length === all.length ? `${all.length} عميل` : `${list.length} من ${all.length}`}
          {(tile === "bought" || tile === "new") && ` · ${monthLabel}`}
          {tile === "stopped" && ` · مشتروش من ${data.stoppedDays}+ يوم أو عمرهم ما اشتروا`}
          {tile === "debt" && <> · إجمالي <b className="font-numbers text-statusRed">{money(total)}</b> ج.م على فواتير عربيتك</>}
        </p>
      )}
      {error && <p className="text-center font-bold text-statusRed">{error} <button type="button" onClick={() => void load()} className="ms-2 min-h-[44px] rounded-xl border border-cardBorder px-3 text-gray-200">جرب تاني</button></p>}
      {!data && !error && <p className="py-10 text-center text-gray-400">جاري التحميل…</p>}
      {list.slice(0, shown).map((c) => (
        <div key={c.id} className="flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2.5">
          <button type="button" onClick={() => card?.(c)} className="flex flex-col gap-1.5 text-start" aria-label={`كارت ${c.name}`}>
            <span className="flex w-full items-center gap-1.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${ACTIVITY[c.activity].dot}`} title={ACTIVITY[c.activity].text} />
              <span className="min-w-0 flex-1 truncate text-[18px] font-bold text-white">{c.name}</span>
              <span className="text-gray-400">←</span>
            </span>
            <span className="flex flex-wrap gap-x-2 text-[14px] text-gray-400">
              <span>📍 {c.area ?? "من غير منطقة"}</span>
              {c.offRoute && <span className="font-bold text-statusAmber">مش على خطك</span>}
              {c.activity === "stopped" && <span className="font-bold text-statusRed">{c.daysSince === null ? "عمره ما اشترى" : `متوقف من ${c.daysSince} يوم`}</span>}
            </span>
            <span className="grid w-full grid-cols-3 gap-1.5 text-center">
              <span className="rounded-lg bg-background/60 px-1 py-1">
                <span className="block text-[12px] text-gray-400">آخر فاتورة</span>
                <span className="block font-numbers text-[15px] font-bold text-white">{c.lastDate ? dmy(c.lastDate) : "—"}</span>
                {c.lastDate && <span className="block text-[12px] text-gray-400"><b className="font-numbers text-gray-200">{money(c.lastAmount ?? 0)}</b> ج.م</span>}
                {c.lastDate && c.activity !== "stopped" && <span className="block text-[11px] text-gray-400">{sinceText(c.daysSince)}</span>}
              </span>
              <span className="rounded-lg bg-background/60 px-1 py-1">
                <span className="block text-[12px] text-gray-400">باكت الشهر</span>
                <span className="block font-numbers text-[18px] font-extrabold text-brandYellow">{c.monthPackets}</span>
              </span>
              <span className="rounded-lg bg-background/60 px-1 py-1">
                <span className="block text-[12px] text-gray-400">مديونية</span>
                <span className={`block font-numbers text-[17px] font-extrabold ${owed(c) > 0.5 ? "text-brandOrange" : "text-statusGreen"}`}>{owed(c) > 0.5 ? money(owed(c)) : "0"}</span>
                {c.vanDebt !== undefined && !c.offRoute && Math.abs(c.vanDebt - c.debt) > 0.5 && <span className="block text-[11px] text-gray-400">رصيده الكلي {money(c.debt)}</span>}
              </span>
            </span>
          </button>
          <ContactButtons phone={c.phone} />
        </div>
      ))}
      {list.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-200">اعرض أكتر ({list.length - shown})</button>}
      {data && list.length === 0 && <p className="py-8 text-center text-gray-400">{q ? "مفيش عميل بالبحث ده" : "مفيش عملاء هنا"}</p>}
    </div>
  );
}
