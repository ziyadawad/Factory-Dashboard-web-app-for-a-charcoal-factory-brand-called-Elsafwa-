"use client";

// 💼 خزنتي (تطبيق المناديب) — عرض بس: رصيد خزنته لايف من ERPNext، حركات النهارده (بيع نقدي / تحصيل نقدي / تصفير)،
// آخر تصفير، وتفاصيل الخزنة بالأيام. التصفير من الداشبورد بس (الإدارة)
// My box (the reps' app) — information only: his box's live balance from ERPNext, today's movements (cash sales / cash
// collections / settlements), the last settlement, and the ledger by day. Settling is done from the dashboard only
import { useCallback, useEffect, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import type { RepTreasury } from "@/lib/rep-treasury";
import { formatTime12 } from "@/lib/format";
import { money, repFetch, RepFetchError } from "./api";
import { LedgerSheet, ledgerQs } from "../TreasuryLedger";
import type { RepLedger } from "@/lib/rep-ledger";

const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";
const KIND: Record<string, string> = { sale: "🧾 بيع نقدي", collection: "💵 تحصيل نقدي", settlement: "📤 تصفير", change: "✏️ تغيير طريقة دفع", edit: "✏️ تعديل فاتورة (آجل)", expense: "💸 صرف", in: "⬅️ تحويل داخل", out: "➡️ خارج" };
const dmy = (d: string) => d.split("-").reverse().join("-");

// الرصيد للهيدر وللكارت (طلب واحد) - the balance for the header and the card (one request)
export function useRepTreasury(enabled: boolean) {
  const [data, setData] = useState<RepTreasury | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      setData(await repFetch<RepTreasury>("/api/rep/treasury", { timeoutMs: 20_000 }));
      setError(null);
    } catch (e) {
      setError(e instanceof RepFetchError && e.status > 0 ? e.message : "مش قادر يجيب الخزنة دلوقتي");
    }
  }, [enabled]);
  useRefreshSignal(() => enabled && void load()); // 🔄 زرار التحديث - the refresh button
  useEffect(() => {
    if (!enabled) return;
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [enabled, load]);
  return { data, error, load };
}

export function TreasuryCard({ data, error, onReload }: { data: RepTreasury | null; error: string | null; onReload: () => void }) {
  const [movesOpen, setMovesOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false); // 📒 الكشف بالأيام - the ledger by day

  if (!data) {
    return (
      <div className={`${card} text-center text-[15px] text-gray-400`}>
        💼 خزنتي — {error ?? "جاري التحميل…"}
        {error && (
          <button type="button" onClick={onReload} className="ms-2 font-bold text-brandOrange">
            جرب تاني
          </button>
        )}
      </div>
    );
  }
  if (!data.available) return <div className={`${card} text-[15px] text-statusAmber`}>💼 خزنتي — {data.problem ?? "مش متظبطة"}</div>;

  const balance = data.balance ?? 0;
  return (
    <div className={`${card} flex flex-col gap-3 border-statusGreen/30`}>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[18px] font-extrabold text-white">💼 خزنتي</span>
        <button type="button" onClick={onReload} className="text-[13px] font-bold text-gray-400">
          🔄 تحديث
        </button>
      </div>
      <div>
        <p className="font-numbers text-[40px] font-black leading-none text-statusGreen">
          {money(balance)} <span className="text-[0.4em] font-bold opacity-70">ج.م</span>
        </p>
        <p className="mt-1 text-[13px] text-gray-400">الرصيد دلوقتي في خزنتك (من ERPNext)</p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["بيع نقدي", data.today.sales, "text-white"],
            ["تحصيل نقدي", data.today.collections, "text-white"],
            ["تصفير", data.today.settlements, "text-sky-300"],
          ] as const
        ).map(([label, v, color]) => (
          <div key={label} className="rounded-xl bg-background/60 px-1 py-1.5">
            <p className="text-[12px] font-bold text-gray-400">{label} النهارده</p>
            <p className={`font-numbers text-[17px] font-extrabold ${color}`}>{money(v)}</p>
          </div>
        ))}
      </div>
      {/* 💸 صرف النهارده: سطر لوحده - today's expenses: a line of its own */}
      <div className="flex items-center justify-between rounded-xl bg-background/60 px-3 py-1.5">
        <span className="text-[13px] font-bold text-gray-400">💸 صرف النهارده</span>
        <span className={`font-numbers text-[17px] font-extrabold ${(data.today.expenses ?? 0) > 0 ? "text-statusAmber" : "text-gray-500"}`}>{money(data.today.expenses ?? 0)}</span>
      </div>
      {data.today.moves.length > 0 && (
        <button type="button" onClick={() => setMovesOpen((o) => !o)} className="text-start text-[14px] font-bold text-gray-300">
          حركات النهارده ({data.today.moves.length}) {movesOpen ? "▲" : "▼"}
        </button>
      )}
      {movesOpen && (
        <ul className="flex flex-col gap-1">
          {data.today.moves.map((m) => (
            <li key={m.pe} className="flex items-center gap-2 rounded-lg bg-background/50 px-2 py-1 text-[14px]">
              <span className="w-[62px] shrink-0 text-gray-400">{formatTime12(m.time, true)}</span>
              <span className="min-w-0 flex-1 truncate text-gray-200">
                {KIND[m.kind]} {m.party && <span className="text-gray-400">· {m.party}</span>}
                {m.note && <span className="block text-[12px] font-bold text-sky-300">{m.note}</span>}
              </span>
              <span dir="ltr" className={`font-numbers font-extrabold ${m.amount < 0 ? "text-sky-300" : "text-statusGreen"}`}>
                {m.amount < 0 ? "−" : "+"}
                {money(Math.abs(m.amount))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[14px] text-gray-300">
        آخر تصفير:{" "}
        {data.lastSettlement ? (
          <>
            <span className="font-numbers font-bold text-white">{money(data.lastSettlement.amount)}</span> ج.م يوم <span className="font-numbers">{dmy(data.lastSettlement.date)}</span>
          </>
        ) : (
          "—"
        )}
      </p>
      <button type="button" onClick={() => setLedgerOpen(true)} className="h-11 rounded-xl border border-statusGreen/50 text-[15px] font-bold text-statusGreen">
        📒 تفاصيل الخزنة (بالأيام)
      </button>
      {ledgerOpen && (
        <LedgerSheet title="كشف خزنتي" onClose={() => setLedgerOpen(false)} load={(r) => repFetch<RepLedger>(`/api/rep/treasury/ledger?${ledgerQs(r)}`, { timeoutMs: 25_000 })} />
      )}
    </div>
  );
}
