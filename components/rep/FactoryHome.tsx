"use client";

// 🏭 الشاشة الرئيسية للمصنع: 🛍️ شكاير / 📦 باكتات، ملخص اليوم، وكل العمليات (فواتير وتحصيلات، الأحدث فوق) لأي يوم
// The factory's home: the sacks / packets tiles, the day's summary, and every operation (invoices and collections, newest first) for any day
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import type { FactoryDay, RepReceipt, RepSaleKind } from "@/lib/rep-types";
import { cairoToday, DayPick } from "../DatePick";
import { money, repFetch } from "./api";

const KEY = "elsafwa:rep:list:factory-day"; // بتتمسح مع الخروج (LIST_KEY) - cleared on logout (LIST_KEY)
type Filter = "all" | "sacks" | "packets" | "collect";
const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
};
const count = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

export default function FactoryHome({ wide = false, refreshKey, waiting, onNew, onDetails, onWaiting }: {
  wide?: boolean; // 💻 لابتوب: الكروت والعمليات في ناحية والملخص في ناحية - laptop: tiles and operations on one side, the summary on the other
  refreshKey: number;
  waiting: number; // فواتير لسه على الجهاز - invoices still on the device
  onNew: (kind: RepSaleKind) => void;
  onDetails: (r: RepReceipt, invoice: string | null) => void;
  onWaiting: () => void;
}) {
  const [day, setDay] = useState(cairoToday);
  const [data, setData] = useState<FactoryDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [opening, setOpening] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const again = useCallback(() => setTick((t) => t + 1), []);
  useRefreshSignal(again);
  useEffect(() => {
    let live = true;
    // آخر نسخة لليوم ده على طول، والجديدة وراها - the last copy of this day at once, the fresh one after
    setData((d) => {
      if (d?.day === day) return d;
      try {
        const old = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as FactoryDay | null;
        return old?.day === day ? old : null;
      } catch {
        return null;
      }
    });
    setError(null);
    repFetch<FactoryDay>(`/api/rep/factory-day?day=${day}`, { timeoutMs: 30_000 })
      .then((d) => {
        if (!live) return;
        setData(d);
        try {
          if (d.day === d.today) window.localStorage.setItem(KEY, JSON.stringify(d));
        } catch {}
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
  }, [day, refreshKey, tick]);

  const rows = useMemo(() => {
    if (!data) return [];
    const inv = data.invoices.map((i) => ({ key: i.name, kind: (i.saleKind ?? "packets") as Filter, time: i.time, customer: i.customerName, amount: i.total, invoice: i, collection: null }));
    const col = data.collections.map((c) => ({ key: `c${c.id}`, kind: "collect" as Filter, time: c.time, customer: c.customerName, amount: c.amount, invoice: null, collection: c }));
    return [...inv, ...col].sort((a, b) => b.time.localeCompare(a.time) || b.key.localeCompare(a.key));
  }, [data]);
  const shown = rows.filter((r) => filter === "all" || r.kind === filter);
  const open = async (r: (typeof rows)[number]) => {
    if (opening) return;
    setOpening(r.key);
    setRowError(null);
    try {
      const url = r.invoice ? `/api/rep/invoice?name=${encodeURIComponent(r.invoice.name)}` : `/api/rep/collection?id=${r.collection!.id}`;
      onDetails((await repFetch<{ receipt: RepReceipt }>(url)).receipt, r.invoice?.name ?? null);
    } catch (e) {
      setRowError(e instanceof Error ? e.message : "مفتحتش — جرب تاني");
    } finally {
      setOpening(null);
    }
  };

  const s = data?.summary;
  const Tile = ({ kind, icon, label, hint, cls }: { kind: RepSaleKind; icon: string; label: string; hint: string; cls: string }) => (
    <button type="button" data-tile={kind} onClick={() => onNew(kind)} className={`flex min-h-[150px] flex-col items-center justify-center gap-1 rounded-3xl border-2 p-3 shadow-[0_10px_40px_rgba(0,0,0,0.35)] transition-transform active:scale-[0.97] ${cls}`}>
      <span className="text-[54px] leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]" aria-hidden>{icon}</span>
      <span className="mt-1 text-[25px] font-black leading-tight text-white">{label}</span>
      <span className="text-[14px] font-bold text-gray-200/80">{hint}</span>
    </button>
  );
  const Cell = ({ label, value, sub, cls = "text-white" }: { label: string; value: string; sub?: string; cls?: string }) => (
    <div className="min-w-0 rounded-xl bg-background/60 px-1 py-2">
      <p className="text-[13px] text-gray-400">{label}</p>
      <p className={`font-numbers text-[20px] font-extrabold leading-tight max-[380px]:text-[17px] ${cls}`}>{value}</p>
      {sub && <p className="text-[12px] text-gray-400">{sub}</p>}
    </div>
  );
  const isToday = day === (data?.today ?? cairoToday());
  return (
    <div className={wide ? "grid min-h-full grid-cols-[minmax(0,1fr)_minmax(360px,30%)] grid-rows-[auto_auto_1fr] items-start gap-x-5 gap-y-4 pb-2" : "flex flex-col gap-4 pb-4"}>
      <div className={`grid grid-cols-2 ${wide ? "col-start-1 row-start-1 gap-4 [&>button]:min-h-[190px]" : "gap-3"}`}>
        <Tile kind="sacks" icon="🛍️" label="شكاير" hint="فاتورة شكاير فحم" cls="border-emerald-400/50 bg-gradient-to-b from-emerald-500/25 to-emerald-950/40" />
        <Tile kind="packets" icon="📦" label="باكتات" hint="فاتورة باكتات" cls="border-brandOrange/60 bg-gradient-to-b from-brandOrange/25 to-orange-950/40" />
      </div>
      {waiting > 0 && (
        <button type="button" onClick={onWaiting} className={`${wide ? "col-start-1 row-start-2" : ""} rounded-2xl border border-statusAmber/60 bg-statusAmber/10 px-4 py-2.5 text-[15px] font-extrabold text-statusAmber`}>
          ⏳ {waiting} فاتورة لسه على الجهاز ومتبعتتش — اضغط تشوفها
        </button>
      )}

      <section data-summary className={`${wide ? "sticky top-0 col-start-2 row-span-3 row-start-1" : ""} flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 p-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-extrabold text-white">📊 {isToday ? "ملخص النهارده" : "ملخص اليوم"}</h2>
          <DayPick value={day} onChange={setDay} title="اختار اليوم" />
        </div>
        {!s ? (
          <p className={`py-6 text-center ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "جاري التحميل…"}</p>
        ) : (
          <>
            {error && <p className="text-center text-[13px] text-statusAmber">آخر نسخة محفوظة — {error}</p>}
            <div className="grid grid-cols-3 gap-2 text-center">
              <Cell label="فواتير" value={count(s.invoices)} />
              <Cell label="🛍️ شكاير" value={count(s.sacks)} sub={money(s.sacksTotal)} cls="text-emerald-300" />
              <Cell label="📦 باكتات" value={count(s.packets)} sub={money(s.packetsTotal)} cls="text-brandOrange" />
            </div>
            <div className="rounded-xl border border-brandOrange/40 bg-brandOrange/10 py-2 text-center">
              <p className="text-[13px] text-gray-300">إجمالي المبيعات</p>
              <p className="font-numbers text-[30px] font-black leading-tight text-white">{money(s.total)} <span className="text-[15px] text-gray-400">ج.م</span></p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Cell label="💵 نقدي" value={money(s.cash)} cls="text-statusGreen" />
              <Cell label="📱 محافظ" value={money(s.wallets)} cls="text-sky-300" />
              <Cell label="📒 آجل" value={money(s.credit)} cls="text-statusAmber" />
            </div>
            <div className="text-center">
              <Cell label="💵 تحصيل من العملاء" value={data!.collectionsOk ? `${money(s.collected)} ج.م` : "مش متاح دلوقتي"} sub={data!.collectionsOk ? `${s.collections} تحصيل` : undefined} cls="text-statusGreen" />
            </div>
          </>
        )}
      </section>

      <section data-operations className={`${wide ? "col-start-1 row-start-3" : ""} flex flex-col gap-2`}>
        <h2 className="text-[18px] font-extrabold text-white">🧾 كل العمليات {data && <span className="font-numbers text-[15px] text-gray-400">({shown.length})</span>}</h2>
        <div className="grid grid-cols-4 gap-1.5">
          {([["all", "الكل"], ["sacks", "🛍️ شكاير"], ["packets", "📦 باكتات"], ["collect", "💵 تحصيل"]] as [Filter, string][]).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`h-11 rounded-xl border px-0.5 text-[14px] font-bold max-[380px]:text-[12.5px] ${filter === id ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-card/70 text-gray-300"}`}>
              {label}
            </button>
          ))}
        </div>
        {rowError && <p role="alert" className="text-center text-[15px] font-bold text-statusRed">{rowError}</p>}
        {data && shown.length === 0 && <p className="py-8 text-center text-gray-400">{isToday ? "لسه مفيش عمليات النهارده" : "مفيش عمليات في اليوم ده"}</p>}
        {shown.map((r) => {
          const off = !!r.invoice?.cancelled;
          return (
            <button key={r.key} type="button" data-op={r.kind} disabled={opening === r.key} onClick={() => open(r)} className={`flex items-center gap-3 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2.5 text-start active:bg-white/5 ${off || opening === r.key ? "opacity-60" : ""}`}>
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-[26px] ${r.kind === "sacks" ? "bg-emerald-400/15" : r.kind === "packets" ? "bg-brandOrange/15" : "bg-statusGreen/15"}`} aria-hidden>
                {r.kind === "sacks" ? "🛍️" : r.kind === "packets" ? "📦" : "💵"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-extrabold text-white">{r.customer}</span>
                <span className="block text-[13px] text-gray-400">
                  {r.kind === "collect" ? "تحصيل" : r.kind === "sacks" ? `فاتورة شكاير · ${count(r.invoice!.sacks ?? 0)} شيكارة` : `فاتورة باكتات · ${count(r.invoice!.packets)} باكت`}
                  {off && <b className="text-statusRed"> · ملغية</b>}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <span className={`block font-numbers text-[19px] font-extrabold ${off ? "text-gray-400 line-through" : r.kind === "collect" ? "text-statusGreen" : "text-white"}`}>{money(r.amount)}</span>
                <span className="block text-[13px] text-gray-400">{opening === r.key ? "بيفتح…" : time12(r.time)}</span>
              </span>
            </button>
          );
        })}
      </section>
    </div>
  );
}
