"use client";

// 💵 تحصيلات مندوب (مبيعات المناديب ← المديونية ← 💵 التحصيلات): النهارده (الافتراضي) / امبارح / الشهر، الإجماليات فوق، وكل
// تحصيل بوقته وعميله ومبلغه وطريقته ولينك الـ Payment Entry في ERPNext وحالته (اتسجل / ⏳ تحويل مستني التأكيد). قراية بس
// A rep's collections (reps sales → debt → 💵 collections): today (default) / yesterday / this month, totals on top, and
// each one with its time, customer, amount, method, the ERPNext Payment Entry link and its state. Read only
import { useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import type { RepCollectionRow } from "@/lib/rep-types";

type Range = "today" | "yesterday" | "month";
export type CollectionsData = {
  available: boolean;
  range: Range;
  from: string;
  to: string;
  collections: RepCollectionRow[];
  totals: { count: number; amount: number; posted: number; pending: number };
  byRep: Record<string, { count: number; amount: number }>;
};
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const RANGES: [Range, string][] = [
  ["today", "النهارده"],
  ["yesterday", "امبارح"],
  ["month", "الشهر"],
];

export default function CollectionsPanel({ repId, repName, onClose }: { repId: string; repName?: string; onClose: () => void }) {
  const [range, setRange] = useState<Range>("today");
  const [data, setData] = useState<CollectionsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError(null);
    fetch(`/api/sales/collections?rep=${encodeURIComponent(repId)}&range=${range}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        if (!stopped) setData(body as CollectionsData);
      })
      .catch((e) => !stopped && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !stopped && setLoading(false));
    return () => {
      stopped = true;
    };
  }, [repId, range]);
  useEffect(() => {
    // جوه لوحة المندوب، Esc بيقفلها هي بس (اللوحة اللي تحت عارفة إنها مفتوحة) - inside the rep panel Esc closes only this one
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const shown = data?.range === range ? data : null;
  const rows = shown?.collections ?? [];

  return (
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التحصيلات">
      <div className="relative flex max-h-full w-full max-w-[1000px] flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-cardBorder px-4 py-4 sm:px-5">
          <h2 className="text-[22px] font-extrabold text-white sm:text-[24px]">💵 التحصيلات{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
          <div className="flex gap-1.5">
            {RANGES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`rounded-full border px-3 py-1 text-[15px] font-bold ${range === id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300 hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          {loading && <span className="text-[14px] text-gray-400">بيحمّل…</span>}
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* الإجماليات - the totals */}
        <div className="grid grid-cols-2 gap-2 px-4 pt-4 sm:grid-cols-4 sm:px-5">
          {(
            [
              ["عدد التحصيلات", shown ? String(shown.totals.count) : "—", "text-white"],
              ["الإجمالي", shown ? money(shown.totals.amount) : "—", "text-statusGreen"],
              ["اتسجل في ERPNext", shown ? money(shown.totals.posted) : "—", "text-white"],
              ["⏳ تحويل مستني التأكيد", shown ? money(shown.totals.pending) : "—", "text-sky-300"],
            ] as [string, string, string][]
          ).map(([label, value, cls]) => (
            <div key={label} className="rounded-xl border border-cardBorder bg-background/50 px-3 py-2">
              <p className="text-[13px] font-semibold text-gray-400">{label}</p>
              <p className={`font-numbers text-[24px] font-extrabold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>
        <p className="px-4 pt-2 text-[13px] text-gray-500 sm:px-5">التحصيل مش مبيعات: فلوس على مديونية العميل، والدفعة في ERPNext بتتوزع على أقدم فواتيره. التحويل بيتأكد من «💸 تحويلات آجلة».</p>
        <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-5">
          {error && <p className="py-6 text-center text-lg text-statusRed">{error}</p>}
          {shown && !shown.available && <p className="py-6 text-center text-lg text-statusAmber">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {shown?.available && rows.length === 0 && <p className="py-6 text-center text-lg text-gray-400">مفيش تحصيلات {RANGES.find(([id]) => id === range)?.[1]}</p>}
          {rows.length > 0 && (
            <table className="w-full min-w-[640px] border-separate border-spacing-y-1.5 text-[15px]">
              <thead>
                <tr className="text-[13px] text-gray-400">
                  <th className="px-2 text-start font-semibold">الوقت</th>
                  <th className="px-2 text-start font-semibold">العميل</th>
                  <th className="px-2 text-start font-semibold">المبلغ</th>
                  <th className="px-2 text-start font-semibold">الطريقة / Payment Entry</th>
                  <th className="px-2 text-start font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="bg-background/50 align-top">
                    <td className="rounded-s-xl px-2 py-2 font-numbers text-gray-300" dir="ltr">
                      <span className="block text-end">{range === "month" ? `${c.date.slice(5)} ` : ""}{c.time}</span>
                      <span className="block text-end text-[12px] text-gray-500">{c.receiptNo}</span>
                    </td>
                    <td className="px-2 py-2">
                      <span className="font-bold text-white">{c.customerName}</span>
                      {c.note && <span className="block text-[13px] text-gray-400">📝 {c.note}</span>}
                    </td>
                    <td className="px-2 py-2 font-numbers text-[17px] font-extrabold text-statusGreen">{money(c.amount > 0 ? c.amount : c.failed)}</td>
                    <td className="px-2 py-2">
                      <span className="flex flex-col gap-1">
                        {c.parts.map((p, i) => (
                          <span key={i} className="flex flex-wrap items-center gap-1.5">
                            <span className={p.state === "posted" ? "text-gray-200" : p.state === "transfer" ? "text-sky-300" : "text-statusRed"}>{p.label}</span>
                            <span className="font-numbers text-gray-400">{money(p.amount)}</span>
                            {p.pe &&
                              (p.peUrl ? (
                                <a href={p.peUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-brandBlue/50 px-1.5 font-numbers text-[13px] text-sky-300 hover:bg-brandBlue/15" dir="ltr">
                                  {p.pe} <ExternalLink size={12} />
                                </a>
                              ) : (
                                <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{p.pe}</span>
                              ))}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="rounded-e-xl px-2 py-2">
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-extrabold ${
                          c.status === "posted" ? "bg-statusGreen/15 text-statusGreen" : c.status === "pending" ? "bg-sky-400/15 text-sky-300" : "bg-statusRed/15 text-statusRed"
                        }`}
                      >
                        {c.status === "posted" ? "✅ اتسجل" : c.status === "pending" ? "⏳ مستني تأكيد التحويل" : c.status === "posting" ? "بيتسجل…" : c.status === "partial" ? "⚠ جزء ما اتسجلش" : "⚠ ما اتسجلش"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
