"use client";

// 🧾 سجل عمليات المصنع لأي يوم: فواتير وتحصيلات القطاعي والرئيسي، وحركات مخزن القطاعي، من التطبيق ومن ERPNext يدوي، وكل سطر عليه صاحبه.
// الأحدث فوق
// The factory's operations on any day: retail and main invoices and collections, and the retail warehouse's movements, from the app and by hand in
// ERPNext, each with its owner. Newest first
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import type { FactoryDay, FactoryMove, RepCollectionRow, RepInvoiceRow, RepReceipt, SaleBy } from "@/lib/rep-types";
import { waText } from "@/lib/factory-wa-types";
import { cairoToday, DayPick } from "../DatePick";
import { money, repFetch } from "./api";
import { sendInvoiceWa, WA_LOOK } from "./InvoiceWaLine";

const KEY = "elsafwa:rep:list:factory-day"; // بتتمسح مع الخروج (LIST_KEY) - cleared on logout (LIST_KEY)
export function useFactoryDay(day: string, refreshKey: number) {
  const [data, setData] = useState<FactoryDay | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  return { data, error };
}

type Filter = "all" | "sacks" | "packets" | "collect";
type Item = { key: string; kind: Filter | "move"; time: string; title: string; amount: number | null; off: boolean; by: SaleBy; invoice?: RepInvoiceRow; collection?: RepCollectionRow; move?: FactoryMove };
const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
};
const count = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const LOOK: Record<Item["kind"], [string, string]> = {
  all: ["🧾", "bg-white/10"], sacks: ["🛍️", "bg-emerald-400/15"], packets: ["📦", "bg-brandOrange/15"], collect: ["💵", "bg-statusGreen/15"], move: ["🔁", "bg-sky-400/15"],
};
const wordsOf = (r: Item) => {
  if (r.invoice) {
    const parts = ([[r.invoice.sacks, "شيكارة"], [r.invoice.packets, "باكت"], [r.invoice.bags, "كيس"], [r.invoice.kg, "كيلو"]] as const).filter(([n]) => !!n).map(([n, u]) => `${count(n!)} ${u}`);
    return `فاتورة ${r.kind === "sacks" ? "شكاير" : r.invoice.bags && !r.invoice.packets ? "أكياس" : "باكتات"}${parts.length ? ` · ${parts.join(" + ")}` : ""}`;
  }
  if (!r.move) return "تحصيل";
  return r.move.dir === "money" ? `تحصيل${r.move.detail ? ` · ${r.move.detail}` : ""}` : `${r.move.lines.slice(0, 3).map((l) => `${count(l.qty)} ${l.name}`).join("، ")}${r.move.lines.length > 3 ? ` +${r.move.lines.length - 3}` : ""}${r.move.detail ? ` · ${r.move.detail}` : ""}`;
};
const Badge = ({ by }: { by: SaleBy }) => (
  <span data-by={by.manual ? "manual" : "app"} className={`inline-block rounded-full border px-2 text-[12px] font-bold leading-[1.7] ${by.manual ? "border-violet-400/60 text-violet-300" : "border-brandOrange/50 text-brandOrange"}`}>
    {by.manual ? "🗂️ ERPNext يدوي" : "📱 التطبيق"}{by.who && <> · <bdi>{by.who}</bdi></>}
  </span>
);

export default function FactoryLog({ day, onDay, data, error, onDetails, onBack }: {
  day: string;
  onDay: (d: string) => void;
  data: FactoryDay | null;
  error: string | null;
  onDetails: (r: RepReceipt, invoice: string | null) => void;
  onBack: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [opening, setOpening] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // 📲 «ابعت تاني» من الكارت: بيبان ⏳ لحد ما السجل يتحدث - "send again" from the card: shows waiting until the log refreshes
  const [sent, setSent] = useState<Record<string, "busy" | "ok" | string>>({});
  useEffect(() => setSent({}), [data]);
  const again = async (name: string) => {
    setSent((s) => ({ ...s, [name]: "busy" }));
    const r = await sendInvoiceWa(name).then(() => "ok", (e) => (e instanceof Error ? e.message : "ما اتبعتتش — جرب تاني"));
    setSent((s) => ({ ...s, [name]: r }));
  };
  const rows = useMemo((): Item[] => {
    if (!data) return [];
    const app: SaleBy = { manual: false, who: null };
    return [
      ...data.invoices.map((i): Item => ({ key: i.name, kind: i.saleKind ?? "packets", time: i.time, title: i.customerName, amount: i.total, off: i.cancelled, by: i.by ?? app, invoice: i })),
      ...data.collections.map((c): Item => ({ key: `c${c.id}`, kind: "collect", time: c.time, title: c.customerName, amount: c.amount, off: false, by: app, collection: c })),
      ...(data.moves ?? []).map((m): Item => ({ key: m.name, kind: m.dir === "money" ? "collect" : "move", time: m.time, title: m.title, amount: m.amount, off: m.cancelled, by: m.by, move: m })),
    ].sort((a, b) => b.time.localeCompare(a.time) || b.key.localeCompare(a.key));
  }, [data]);
  const shown = rows.filter((r) => filter === "all" || r.kind === filter);
  const tap = async (r: Item) => {
    if (r.move) return setOpen((o) => (o === r.key ? null : r.key));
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
  return (
    <div data-factory-log className="mx-auto flex w-full max-w-[1100px] flex-col gap-3 pb-4">
      <div className="flex min-h-11 items-center gap-2">
        <button type="button" onClick={onBack} aria-label="ارجع للرئيسية" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-card/80 text-gray-200"><ArrowRight size={20} /></button>
        <h1 className="text-[21px] font-black text-white">🧾 سجل العمليات {data && <span className="font-numbers text-[15px] text-gray-400">({shown.length})</span>}</h1>
      </div>
      <DayPick value={day} onChange={onDay} title="اختار اليوم" />
      <div className="grid grid-cols-4 gap-1.5">
        {([["all", "الكل"], ["sacks", "🛍️ شكاير"], ["packets", "📦 باكتات"], ["collect", "💵 تحصيل"]] as [Filter, string][]).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`h-11 rounded-xl border px-0.5 text-[14px] font-bold max-[380px]:text-[12.5px] ${filter === id ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-card/70 text-gray-300"}`}>
            {label}
          </button>
        ))}
      </div>
      {rowError && <p role="alert" className="text-center text-[15px] font-bold text-statusRed">{rowError}</p>}
      {error && <p className="text-center text-[14px] font-bold text-statusAmber">{data ? `آخر نسخة محفوظة — ${error}` : error}</p>}
      {data?.movesOk === false && <p className="text-center text-[14px] font-bold text-statusAmber">حركات مخزن القطاعي وتحصيلات ERPNext مش متاحة دلوقتي — حدّث الصفحة</p>}
      {!data && !error && <p className="py-8 text-center text-gray-400">جاري التحميل…</p>}
      {data && shown.length === 0 && <p className="py-8 text-center text-gray-400">{day === (data.today ?? cairoToday()) ? "لسه مفيش عمليات النهارده" : "مفيش عمليات في اليوم ده"}</p>}
      <div data-operations className="flex flex-col gap-2">
        {shown.map((r) => (
          <div key={r.key} className={`rounded-2xl border border-cardBorder bg-card/80 ${r.off || opening === r.key ? "opacity-60" : ""}`}>
            <button type="button" data-op={r.kind} aria-expanded={r.move ? open === r.key : undefined} disabled={opening === r.key} onClick={() => tap(r)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start active:bg-white/5">
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-[26px] ${LOOK[r.kind][1]}`} aria-hidden>{LOOK[r.kind][0]}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[17px] font-extrabold leading-snug text-white">{r.title}</span>
                <span className="block text-[13px] text-gray-400">
                  {wordsOf(r)}
                  {r.off && <b className="text-statusRed"> · ملغية</b>}
                </span>
                <span className="mt-0.5 flex flex-wrap gap-1.5">
                  {(r.invoice || r.move) && <span className={`rounded-full border px-2 text-[12px] font-bold leading-[1.7] ${r.move || r.invoice?.source === "retail" ? "border-sky-400/60 text-sky-300" : "border-cardBorder text-gray-300"}`}>{r.move || r.invoice?.source === "retail" ? "🏪 قطاعي" : "🏭 رئيسي"}</span>}
                  <Badge by={r.by} />
                  {r.invoice && (r.invoice.wa || !r.off) && (() => {
                    const wa = sent[r.invoice.name] === "ok" ? ({ state: "waiting", cancelled: false, groups: [], error: null } as const) : r.invoice.wa;
                    return <span data-wa={wa?.state ?? "none"} className={`rounded-full border px-2 text-[12px] font-bold leading-[1.7] ${WA_LOOK[wa?.state ?? "failed"]}`}>📲 {wa ? waText({ ...wa, groups: [...wa.groups] }) : "❌ ما اتبعتش"}</span>;
                  })()}
                </span>
              </span>
              <span className="shrink-0 text-end">
                {r.amount !== null && <span className={`block font-numbers text-[19px] font-extrabold ${r.off ? "text-gray-400 line-through" : r.kind === "collect" ? "text-statusGreen" : "text-white"}`}>{money(r.amount)}</span>}
                <span className="block text-[13px] text-gray-400">{opening === r.key ? "بيفتح…" : time12(r.time)}</span>
              </span>
            </button>
            {r.invoice && sent[r.invoice.name] !== "ok" && (r.invoice.wa ? r.invoice.wa.state === "failed" : !r.off) && (
              <div className="flex flex-wrap items-center gap-2 border-t border-cardBorder px-3 py-1.5">
                <span className="min-w-0 flex-1 break-words text-[13px] font-bold text-statusRed">{(sent[r.invoice.name] !== "busy" && sent[r.invoice.name]) || r.invoice.wa?.error}</span>
                <button type="button" data-wa-again disabled={sent[r.invoice.name] === "busy"} onClick={() => void again(r.invoice!.name)} className="min-h-11 rounded-xl border border-brandOrange bg-brandOrange/15 px-4 text-[15px] font-extrabold text-brandOrange disabled:opacity-50">
                  {sent[r.invoice.name] === "busy" ? "بيبعت…" : "🔁 ابعت تاني"}
                </button>
              </div>
            )}
            {r.move && open === r.key && (
              <div data-move-details className="flex flex-col gap-1 border-t border-cardBorder px-4 py-2 text-[15px] text-gray-200">
                {r.move.lines.map((l, i) => <p key={i} className="flex justify-between gap-3"><span className="min-w-0 break-words">{l.name}</span><b className="shrink-0 font-numbers text-white">{count(l.qty)} <span className="font-normal text-gray-400">{l.uom}</span></b></p>)}
                <a href={r.move.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[14px] font-bold text-sky-300">↗ <bdi className="ms-1 font-numbers">{r.move.name}</bdi></a>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
