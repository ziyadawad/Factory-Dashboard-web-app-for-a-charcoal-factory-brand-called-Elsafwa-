"use client";

// 💼 خزن المناديب في الداشبورد: سطر الرصيد على كارت المندوب، «⬆️ توريد للخزنة الرئيسية» (ziyad / hamada بس — مفيش طلبات من
// المندوب)، وقسم «خزن المناديب» في الخزينة الرئيسية. التصفير = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة
// الرئيسية (السيرفر بيمنع التكرار). لينكات المشاركة: عرض بس
// Reps' cash boxes on the dashboard: the balance line on a rep card, «تصفير / استلام نقدية» (settling happens only here —
// no rep requests), and the «خزن المناديب» section on the main treasury. Settling = ONE Internal Transfer (the server
// prevents repeats). Share links: view only
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import type { Settlement, TreasuryOverview } from "@/lib/rep-treasury";
import { useIsTreasurer } from "@/lib/share-context";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import type { LedgerRange, RepLedger } from "@/lib/rep-ledger";
import { LedgerSheet, ledgerQs, SettleSummary, type LedgerQuery } from "./TreasuryLedger";

const loadLedger = async (rep: string, q: LedgerQuery): Promise<RepLedger> => {
  const res = await fetch(`/api/sales/treasuries/ledger?rep=${encodeURIComponent(rep)}&${ledgerQs(q)}`, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as RepLedger;
};
// 📒 كشف خزنة مندوب (من أي مكان في الداشبورد) - a rep's cash ledger (from anywhere on the dashboard)
export function RepLedgerSheet({ repId, repName, onClose, range = "today" }: { repId: string; repName: string; onClose: () => void; range?: LedgerRange }) {
  return <LedgerSheet title={`كشف خزنة ${toEnglishDigits(repName)}`} initialRange={range} onClose={onClose} load={(r) => loadLedger(repId, r)} />;
}
// ملخص من آخر تصفير (للتأكيد وانت فاهم) - the summary since the last settlement (to confirm with full knowledge)
function useSettleLedger(repId: string) {
  const [l, setL] = useState<RepLedger | null>(null);
  useEffect(() => {
    let live = true;
    loadLedger(repId, { range: "settle" }).then((d) => live && setL(d)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [repId]);
  return l;
}

export type TreasuriesData = TreasuryOverview;
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
// ⬆️ التوريد للخزنة الرئيسية: ziyad / hamada بس (والسيرفر بيفحص تاني) - deposits: ziyad / hamada only (the server checks again)
export const useCanSettle = () => useIsTreasurer();

async function settle(body: Record<string, unknown>): Promise<Settlement> {
  const res = await fetch("/api/sales/treasuries/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.settlement as Settlement;
}

// ===== سطر الخزنة على كارت المندوب - the box line on a rep card =====
// cashLabel: فيه مكان = "💰 المعاملات النقدية"، ضيق = 💰 بس (والاسم في التلميح) - room = the full label, narrow = the icon (name in the tooltip)
export function TreasuryBox({ balance, fontSize, numberSize, onSettle, onDetails, onCash, cashLabel = false }: { balance: number | null; fontSize: number; numberSize: number; onSettle?: () => void; onDetails?: () => void; onCash?: () => void; cashLabel?: boolean }) {
  return (
    // الجزء الرئيسي (الاسم + الرصيد + ‹) زرار بيفتح الكشف، و💰 / ⬆️ توريد زراير جنبه (مش جواه)
    // The main part (label + balance + ‹) is a button that opens the statement; 💰 / ⬆️ deposit are buttons beside it (not inside)
    <div
      data-fit-line
      onClick={(e) => e.stopPropagation()}
      className={`shrink-0 flex items-center gap-2 rounded-xl border border-statusGreen/40 bg-statusGreen/[0.06] whitespace-nowrap leading-[1.6] cursor-default overflow-hidden ${onDetails ? "pe-3" : "px-3"}`}
      style={{ fontSize }}
      title="💼 خزنة المندوب (رصيد لايف من ERPNext)"
    >
      {(() => {
        const inner = (
          <>
            <span className="relative text-gray-400 font-semibold">💼 خزنة المندوب:</span>
            <span style={{ lineHeight: 1.3 }}>
              {balance === null ? <span className="text-gray-500">—</span> : <span className="font-numbers font-extrabold text-statusGreen" style={{ fontSize: numberSize }}>{money(balance)}</span>}{" "}
              <span className="text-gray-400">ج.م</span>
            </span>
          </>
        );
        if (!onDetails) return inner;
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDetails();
            }}
            title="📒 كشف الخزنة — اضغط للتفاصيل"
            className={`group flex items-center gap-2 self-stretch ps-3 pe-2 text-start cursor-pointer transition-colors hover:bg-statusGreen/[0.12] active:bg-statusGreen/[0.18] flex-1`}
          >
            {inner}
            <span aria-hidden className="ms-auto ps-1 shrink-0 font-extrabold text-gray-500 group-hover:text-white">‹</span>
          </button>
        );
      })()}
      {/* 💰 المعاملات النقدية (يوم / شهر + المحافظ) - the cash panel (day / month + wallets) */}
      {onCash && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCash();
          }}
          title="💰 المعاملات النقدية"
          aria-label="المعاملات النقدية"
          className={`${onSettle ? "" : "ms-auto "}shrink-0 rounded-full border border-cardBorder px-1.5 text-gray-300 hover:text-white whitespace-nowrap`}
        >
          💰{cashLabel && <span className="font-bold"> المعاملات النقدية</span>}
        </button>
      )}
      {onSettle && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSettle();
          }}
          className="ms-auto rounded-full border border-statusGreen/50 px-2.5 font-bold text-statusGreen hover:bg-statusGreen/15"
        >
          ⬆️ توريد للخزنة الرئيسية
        </button>
      )}
    </div>
  );
}

// ===== ⬆️ توريد للخزنة الرئيسية (ziyad / hamada بس) - a deposit into the main treasury (ziyad / hamada only) =====
export function SettleSheet({ repId, repName, balance, onClose, onDone }: { repId: string; repName: string; balance: number | null; onClose: () => void; onDone: () => void }) {
  const ledger = useSettleLedger(repId);
  const [details, setDetails] = useState(false);
  const [amount, setAmount] = useState(balance !== null && balance > 0 ? String(balance) : "");
  const [note, setNote] = useState("");
  const [key] = useState(newKey); // نفس المفتاح لحد ما الشيت يتقفل: الضغطتين = تحويل واحد - same key until closed: two clicks = one transfer
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Settlement | null>(null);
  const value = Number(amount);
  const differs = balance !== null && value > 0 && Math.abs(value - balance) > 0.009;
  const go = async () => {
    if (lock.current || !(value > 0)) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      setDone(await settle({ action: "direct", rep: repId, amount: value, note, key }));
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="توريد للخزنة الرئيسية">
      <div className="w-full max-w-[560px] rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">⬆️ توريد للخزنة الرئيسية — {toEnglishDigits(repName)}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        {done ? (
          <div className="flex flex-col gap-3">
            <p className="text-[20px] font-extrabold text-statusGreen">✅ اتسجل: {money(done.amount ?? done.requested)} ج.م</p>
            <p className="text-[16px] text-gray-300" dir="ltr">
              {done.pe}
            </p>
            <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder py-2 text-[17px] font-bold text-gray-200">
              تمام
            </button>
          </div>
        ) : (
          <>
            <p className="text-[17px] text-gray-300">
              رصيد خزنته دلوقتي: <b className="font-numbers text-[22px] text-statusGreen">{balance === null ? "—" : money(balance)}</b> ج.م
            </p>
            {/* الرصيد متكوّن من إيه قبل ما تأكد - what the balance is made of, before confirming */}
            <SettleSummary l={ledger} onDetails={() => setDetails(true)} />
            {details && <RepLedgerSheet repId={repId} repName={repName} range="settle" onClose={() => setDetails(false)} />}
            <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
              <span className="text-[16px] text-gray-400">المبلغ</span>
              <input
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 10))}
                inputMode="decimal"
                dir="ltr"
                aria-label="المبلغ"
                className="min-w-0 flex-1 bg-transparent py-2 font-numbers text-[26px] font-extrabold text-white outline-none"
              />
              <span className="text-gray-400">ج.م</span>
            </label>
            {differs && <p className="rounded-lg bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⚠ المبلغ مختلف عن الرصيد ({money(balance!)}) — هيفضل في خزنته {money(balance! - value)} ج.م</p>}
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="ملاحظة (اختياري)" className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[16px] text-white outline-none focus:border-brandOrange" />
            <p className="text-[13px] text-gray-500">بيتعمل Payment Entry واحد (Internal Transfer) من خزنة المندوب للخزينة الرئيسية</p>
            {error && <p className="text-[15px] font-bold text-statusRed">{error}</p>}
            <button type="button" disabled={busy || !(value > 0)} onClick={go} className="rounded-xl bg-statusGreen py-3 text-[19px] font-extrabold text-white disabled:opacity-50">
              {busy ? "بيتسجل…" : `⬆️ ورّد ${value > 0 ? money(value) : ""} ج.م للخزنة الرئيسية`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ===== الخزينة الرئيسية: «خزن المناديب» - the main treasury: the reps' boxes =====
export function RepTreasuriesSection({ data, error }: { data: TreasuriesData | undefined; error?: unknown }) {
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  return (
    <div className="rounded-2xl border border-cardBorder bg-card px-3 py-2 flex items-center gap-x-3 min-w-0">
      <div className="shrink-0 flex items-baseline gap-2 whitespace-nowrap">
        <h3 className="text-[18px] font-extrabold text-white">💼 خزن المناديب</h3>
        <span className="text-[15px] text-gray-400">
          <b className="font-numbers text-[19px] text-statusGreen">{data ? money(data.totalWithReps) : "—"}</b> ج.م
        </span>
      </div>
      {!data ? (
        <p className="text-gray-400">{error ? "مش متاح دلوقتي" : "جاري التحميل…"}</p>
      ) : (
        // سطر واحد رفيع: 4 شيبس (اسم + رصيد + ‹ — الشيب كلها بتفتح الكشف)، عشان جدول الحركات ياخد أغلب الشاشة
        // One slim row of 4 chips (name + balance + ‹ — the whole chip opens the statement), so the movements table gets most of the screen
        <div className="flex-1 min-w-0 flex flex-nowrap items-center gap-2 overflow-x-auto">
          {data.reps.map((r) => (
            <button
              key={r.repId}
              type="button"
              onClick={() => setOpen({ id: r.repId, name: r.repName })}
              title={`📒 كشف الخزنة — ${r.account ?? r.problem ?? ""}`}
              className="group shrink-0 flex items-center gap-1.5 rounded-full border border-cardBorder bg-background/60 px-2.5 py-0.5 whitespace-nowrap leading-[1.7] cursor-pointer transition-colors hover:border-statusGreen/60 hover:bg-statusGreen/10 active:bg-statusGreen/15"
            >
              <span className="text-[15px] font-bold text-gray-200">{toEnglishDigits(r.repName)}</span>
              <span className="font-numbers text-[18px] font-extrabold text-statusGreen">{r.balance === null ? "—" : money(r.balance)}</span>
              <span aria-hidden className="text-[15px] font-extrabold text-gray-500 group-hover:text-white">‹</span>
            </button>
          ))}
        </div>
      )}
      {open && <RepLedgerSheet repId={open.id} repName={open.name} onClose={() => setOpen(null)} />}
    </div>
  );
}

// القسم بالداتا بتاعته (للوحة الخزينة الرئيسية) - the section with its own data (for the main treasury panel)
export function RepTreasuriesLive() {
  const { data, error } = useSWR<TreasuriesData>("/api/sales/treasuries", async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }, { refreshInterval: 60_000 });
  return <RepTreasuriesSection data={data} error={error} />;
}
