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
import { useCanDeposit } from "@/lib/share-context";
import type { RepExpenseRow } from "@/lib/rep-expenses";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import type { LedgerRange, RepLedger } from "@/lib/rep-ledger";
import { LedgerSheet, ledgerQs, SettleBreakdown, SettleSummary, type LedgerQuery } from "./TreasuryLedger";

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
// ⬆️ التوريد للخزنة الرئيسية + 💸 تنزيل الصرف: مستخدمين "ALL" (والسيرفر بيفحص تاني) - deposits + posting expenses: "ALL" users (the server checks again)
export const useCanSettle = () => useCanDeposit();

async function settle(body: Record<string, unknown>): Promise<Settlement> {
  const res = await fetch("/api/sales/treasuries/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.settlement as Settlement;
}

// ===== سطر الخزنة على كارت المندوب - the box line on a rep card =====
// cashLabel: فيه مكان = "💰 المعاملات النقدية"، ضيق = 💰 بس (والاسم في التلميح) - room = the full label, narrow = the icon (name in the tooltip)
// pending: ⏳ صرف لسه ما اتنزلش — الخزنة زي ما هي، وجنبها النقدي اللي المفروض يسلّمه - not-posted expenses: the box stays, the hand-over beside it
export function TreasuryBox({ balance, pending, fontSize, numberSize, onSettle, onDetails, onCash, cashLabel = false }: { balance: number | null; pending?: number; fontSize: number; numberSize: number; onSettle?: () => void; onDetails?: () => void; onCash?: () => void; cashLabel?: boolean }) {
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
            {balance !== null && (pending ?? 0) > 0 && (
              <span className="text-statusAmber font-semibold" title={`💸 صرف ${money(pending!)} لسه ما اتنزلش — النقدي اللي المفروض يسلّمه ${money(balance - pending!)}`}>
                · صرف <span className="font-numbers font-extrabold">{money(pending!)}</span> · يسلّم <span className="font-numbers font-extrabold">{money(balance - pending!)}</span>
              </span>
            )}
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

// ===== 💸 تنزيل صرف المندوب (جوه شاشة التوريد) - posting the rep's expenses (inside the deposit sheet) =====
type PendingList = { expenses: RepExpenseRow[]; total: number };
async function loadPending(rep: string): Promise<PendingList> {
  const res = await fetch(`/api/sales/expenses/down?rep=${encodeURIComponent(rep)}`, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as PendingList;
}
const dmOf = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
function ExpensesDown({ repId, list, reload, onDone }: { repId: string; list: PendingList | null | undefined; reload: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const lock = useRef(false);
  const down = async (ids: number[], which: number | "all") => {
    if (lock.current || !ids.length) return;
    lock.current = true;
    setBusy(which);
    setMsg(null);
    try {
      const res = await fetch("/api/sales/expenses/down", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rep: repId, ids }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string; posted?: RepExpenseRow[]; failed?: { receiptNo: string; error: string }[] };
      if (!res.ok && !json.posted?.length) throw new Error(json.error ?? json.failed?.map((f) => `${f.receiptNo}: ${f.error}`).join("، ") ?? `HTTP ${res.status}`);
      const posted = json.posted ?? [];
      const failed = json.failed ?? [];
      setMsg({ ok: failed.length === 0, text: `${posted.length ? `✅ اتنزل ${posted.length}: ${money(posted.reduce((s, e) => s + e.amount, 0))} ج.م` : ""}${failed.length ? ` ⚠️ ${failed.map((f) => `${f.receiptNo}: ${f.error}`).join("، ")}` : ""}`.trim() });
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "حصلت مشكلة" });
    } finally {
      lock.current = false;
      setBusy(null);
      reload();
    }
  };
  if (list === undefined) return <p className="text-[15px] text-gray-400">بيجيب الصرف…</p>;
  if (list === null) return <p className="text-[15px] text-statusRed">الصرف مش متاح دلوقتي</p>;
  return (
    <div className="flex flex-col gap-2">
      {list.expenses.length === 0 ? (
        <p className="text-[15px] text-gray-400">مفيش صرف مستني التنزيل</p>
      ) : (
        <>
          <div className="flex max-h-[220px] flex-col gap-1.5 overflow-auto">
            {list.expenses.map((e) => (
              <div key={e.id} className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/60 px-3 py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-white">
                    {e.typeLabel} <span className="text-gray-400">— {e.reason}</span>
                  </span>
                  <span className="font-numbers text-[12px] text-gray-500" dir="ltr">
                    {e.receiptNo} · {dmOf(e.date)}
                  </span>
                </span>
                <b className="shrink-0 font-numbers text-[17px] text-statusAmber">{money(e.amount)}</b>
                <button type="button" disabled={busy !== null || e.status !== "pending"} onClick={() => down([e.id], e.id)} className="shrink-0 rounded-lg border border-statusAmber/60 px-2 py-0.5 text-[13px] font-extrabold text-statusAmber hover:bg-statusAmber/15 disabled:opacity-40">
                  {busy === e.id ? "…" : e.status === "pending" ? "💸 نزّل" : "بيتنزل…"}
                </button>
              </div>
            ))}
          </div>
          <button type="button" disabled={busy !== null} onClick={() => down(list.expenses.filter((e) => e.status === "pending").map((e) => e.id), "all")} className="rounded-xl border border-statusAmber/60 bg-statusAmber/10 py-2 text-[16px] font-extrabold text-statusAmber disabled:opacity-50">
            {busy === "all" ? "بيتنزل…" : `💸 نزّل الكل (${money(list.total)} ج.م)`}
          </button>
        </>
      )}
      {msg && <p className={`text-[14px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
      <p className="text-[12px] text-gray-500">لكل صرف قيد يومية: مدين حساب المصروف (حسب النوع) / دائن الخزينة الرئيسية، بتاريخ الصرف</p>
    </div>
  );
}

// ===== ⬆️ توريد للخزنة الرئيسية (مستخدمين "ALL") - a deposit into the main treasury ("ALL" users) =====
// a. ⬇️ وارد: تحويل داخلي من خزنة المندوب للخزينة الرئيسية بالمبلغ كله. b. 💸 تنزيل صرف: الصرف المستني كل واحد بقيد
// a. Incoming: an Internal Transfer of the full amount, box → main treasury. b. Posting expenses: each pending one by a JE
export function SettleSheet({ repId, repName, balance, onClose, onDone }: { repId: string; repName: string; balance: number | null; onClose: () => void; onDone: () => void }) {
  const ledger = useSettleLedger(repId);
  const [details, setDetails] = useState(false);
  // 📋 الكشف بالتفصيل جوه الشاشة: من بداية النظام لحد النهارده - the detailed statement inline: from the start to today
  const [breakdown, setBreakdown] = useState(false);
  const [full, setFull] = useState<RepLedger | null>(null);
  useEffect(() => {
    if (!breakdown || full || !ledger) return;
    let live = true;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
    loadLedger(repId, { from: ledger.start, to: today }).then((d) => live && setFull(d)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [breakdown, full, ledger, repId]);
  const [pending, setPending] = useState<PendingList | null | undefined>(undefined);
  const [pendingTick, setPendingTick] = useState(0);
  useEffect(() => {
    let live = true;
    loadPending(repId)
      .then((d) => live && setPending(d))
      .catch(() => live && setPending(null));
    return () => {
      live = false;
    };
  }, [repId, pendingTick]);
  const pendingTotal = pending?.total ?? 0;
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
      <div className="w-full max-w-[560px] max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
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
            {pendingTotal > 0 && (
              <>
                <h3 className="border-t border-cardBorder pt-3 text-[18px] font-extrabold text-white">💸 تنزيل صرف</h3>
                <ExpensesDown repId={repId} list={pending} reload={() => setPendingTick((t) => t + 1)} onDone={onDone} />
              </>
            )}
            <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder py-2 text-[17px] font-bold text-gray-200">
              تمام
            </button>
          </div>
        ) : (
          <>
            <p className="text-[17px] text-gray-300">
              رصيد خزنته دلوقتي: <b className="font-numbers text-[22px] text-statusGreen">{balance === null ? "—" : money(balance)}</b> ج.م
              {balance !== null && pendingTotal > 0 && (
                <span className="block text-[15px] text-statusAmber">
                  💸 صرف لسه ما اتنزلش {money(pendingTotal)} ← النقدي اللي المفروض يسلّمه <b className="font-numbers">{money(balance - pendingTotal)}</b> ج.م
                </span>
              )}
            </p>
            <h3 className="text-[18px] font-extrabold text-white">⬇️ وارد</h3>
            {/* الرصيد متكوّن من إيه قبل ما تأكد - what the balance is made of, before confirming */}
            <SettleSummary l={ledger} onDetails={() => setBreakdown((b) => !b)} />
            {breakdown && <SettleBreakdown l={full} onFull={() => setDetails(true)} />}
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
              {busy ? "بيتسجل…" : `⬇️ وارد ${value > 0 ? money(value) : ""} ج.م للخزنة الرئيسية`}
            </button>
            <h3 className="mt-1 border-t border-cardBorder pt-3 text-[18px] font-extrabold text-white">💸 تنزيل صرف</h3>
            <ExpensesDown repId={repId} list={pending} reload={() => setPendingTick((t) => t + 1)} onDone={onDone} />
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
