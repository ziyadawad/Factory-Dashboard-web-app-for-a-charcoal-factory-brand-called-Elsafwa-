"use client";

// 💼 خزن المناديب في الداشبورد: سطر الرصيد على كارت المندوب، «⬆️ توريد للخزنة الرئيسية» (ziyad / hamada بس — مفيش طلبات من
// المندوب)، وقسم «خزن المناديب» في الخزينة الرئيسية. التصفير = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة
// الرئيسية (السيرفر بيمنع التكرار). لينكات المشاركة: عرض بس
// Reps' cash boxes on the dashboard: the balance line on a rep card, «تصفير / استلام نقدية» (settling happens only here —
// no rep requests), and the «خزن المناديب» section on the main treasury. Settling = ONE Internal Transfer (the server
// prevents repeats). Share links: view only
import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { X } from "lucide-react";
import type { Settlement, TreasuryOverview } from "@/lib/rep-treasury";
import { useCanDeposit } from "@/lib/share-context";
import type { RepExpenseRow } from "@/lib/rep-expenses";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import type { LedgerRange, RepLedger } from "@/lib/rep-ledger";
import type { CashDay, RepCashDays } from "@/lib/cash-days";
import type { BoxDiffStatement } from "@/lib/box-diffs";
import { LedgerSheet, ledgerQs, SettleBreakdown, type LedgerQuery } from "./TreasuryLedger";

const loadLedger = async (rep: string, q: LedgerQuery): Promise<RepLedger> => {
  const res = await fetch(`/api/sales/treasuries/ledger?rep=${encodeURIComponent(rep)}&${ledgerQs(q)}`, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as RepLedger;
};
// 📒 كشف خزنة مندوب (من أي مكان في الداشبورد) - a rep's cash ledger (from anywhere on the dashboard)
export function RepLedgerSheet({ repId, repName, onClose, range = "today" }: { repId: string; repName: string; onClose: () => void; range?: LedgerRange }) {
  return <LedgerSheet title={`كشف خزنة ${toEnglishDigits(repName)}`} initialRange={range} onClose={onClose} load={(r) => loadLedger(repId, r)} header={<OpenDaysPanel repId={repId} />} />;
}
export type TreasuriesData = TreasuryOverview;
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
// ⬆️ التوريد للخزنة الرئيسية + 💸 تنزيل الصرف: مستخدمين "ALL" (والسيرفر بيفحص تاني) - deposits + posting expenses: "ALL" users (the server checks again)
export const useCanSettle = () => useCanDeposit();

// ===== سطر الخزنة على كارت المندوب - the box line on a rep card =====
// cashLabel: فيه مكان = "💰 المعاملات النقدية"، ضيق = 💰 بس (والاسم في التلميح) - room = the full label, narrow = the icon (name in the tooltip)
// pending: ⏳ صرف لسه ما اتنزلش — الخزنة زي ما هي، وجنبها النقدي اللي المفروض يسلّمه - not-posted expenses: the box stays, the hand-over beside it
// openDays: 📅 الأيام المفتوحة — الرصيد = مجموع المتبقي فيها - the open days: the balance = their remaining sum
export function TreasuryBox({ balance: glBalance, openDays, pending, fontSize, numberSize, onSettle, onDetails, onCash, cashLabel = false }: { balance: number | null; openDays?: { count: number; total: number } | null; pending?: number; fontSize: number; numberSize: number; onSettle?: () => void; onDetails?: () => void; onCash?: () => void; cashLabel?: boolean }) {
  const balance = openDays ? openDays.total : glBalance;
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
            {openDays && (
              <span className={`font-semibold ${openDays.count ? "text-statusAmber" : "text-statusGreen"}`} title={`📅 أيام مفتوحة: ${openDays.count} · ${money(openDays.total)} ج.م`}>
                · 📅 <span className="font-numbers font-extrabold">{openDays.count}</span> {openDays.count === 1 ? "يوم مفتوح" : "أيام مفتوحة"}
              </span>
            )}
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
  if (!res.ok) throw new Error(errText(json, res.status));
  return json as PendingList;
}
const dmOf = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
// 📅 يوم القاهرة + n يوم (YYYY-MM-DD) - Cairo's date + n days
const cairoDay = (n: number) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// 🧯 «السبب (الكود)» من رد الـ API - "reason (code)" from an API reply
const errText = (json: { error?: string; code?: string }, status: number) => `${json.error ?? `HTTP ${status}`}${json.code ? ` (${json.code})` : ` (HTTP_${status})`}`;
function ExpensesDown({ repId, list, error, reload, onDone }: { repId: string; list: PendingList | null | undefined; error?: string | null; reload: () => void; onDone: () => void }) {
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
  if (list === null) return <p className="text-[15px] font-bold text-statusRed">⚠️ الصرف مش متاح: {error ?? "سبب مش معروف (UNKNOWN)"}</p>;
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
  const { mutate } = useSWRConfig();
  const days = useSWR<RepCashDays>(daysKey(repId), getDays);
  const [breakdown, setBreakdown] = useState(false);
  const [full, setFull] = useState<RepLedger | null>(null);
  const [details, setDetails] = useState(false);
  // 📒 الكشف بالتفصيل جوه الشاشة: من بداية النظام لحد النهارده - the detailed statement inline: from the start to today
  useEffect(() => {
    if (!breakdown || full || !days.data) return;
    let live = true;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
    loadLedger(repId, { from: days.data.start, to: today }).then((d) => live && setFull(d)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [breakdown, full, days.data, repId]);
  const [pending, setPending] = useState<PendingList | null | undefined>(undefined);
  const [pendingErr, setPendingErr] = useState<string | null>(null);
  const [pendingTick, setPendingTick] = useState(0);
  useEffect(() => {
    let live = true;
    loadPending(repId)
      .then((d) => live && (setPending(d), setPendingErr(null)))
      .catch((e) => live && (setPending(null), setPendingErr(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, [repId, pendingTick]);
  const pendingTotal = pending?.total ?? 0;
  // ☑️ الأيام المفتوحة (الأقدم الأول)، كلها متعلّمة في الأول - the open days (oldest first), all checked at first
  const openDays = days.data?.blocked ? [] : (days.data?.open ?? []).filter((d) => d.remaining > 0.009 && !d.mismatch);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const checked = openDays.filter((d) => !unchecked.has(d.date));
  // ↩️ الراجع من التسوية: بند مفتوح لوحده (مش يوم)، متعلّم في الأول زي الأيام - returns from the تسوية: own items, checked at first
  const openRets = days.data?.blocked ? [] : (days.data?.openReturns ?? []).filter((r) => r.remaining > 0.009);
  const checkedRets = openRets.filter((r) => !unchecked.has(`ret:${r.je}`));
  const checkedSum = Math.round((checked.reduce((s, d) => s + d.remaining, 0) + checkedRets.reduce((s, r) => s + r.remaining, 0)) * 100) / 100;
  const [amount, setAmount] = useState<string | null>(null); // null = مجموع المتعلّم - null = the checked sum
  const value = amount === null ? checkedSum : Number(amount);
  const [note, setNote] = useState("");
  // 📅 تاريخ التوريد (posting_date في ERPNext): النهارده افتراضي، ومش قبل آخر يوم بيتورّد - the deposit date: today by default, never before the latest day deposited
  const [date, setDate] = useState(() => cairoDay(0));
  const [otherDay, setOtherDay] = useState(false);
  const [key] = useState(newKey); // نفس المفتاح لحد ما الشيت يتقفل: الضغطتين = نفس التحويلات - same key until closed: two clicks = the same transfers
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ settlements: Settlement[]; failed: { day: string; error: string }[]; neonNotice?: string } | null>(null);
  // المبلغ أقل من المجموع: الأقدم بيتقفل الأول والأخير بياخد الباقي - less than the sum: the oldest close first, the last takes the rest
  const { plan, retPlan } = (() => {
    let left = Math.round(value * 100) / 100;
    const out: { date: string; amount: number }[] = [];
    const rets: { je: string; date: string; amount: number }[] = [];
    const items = [...checked.map((d) => ({ date: d.date, je: null as string | null, remaining: d.remaining })), ...checkedRets.map((r) => ({ date: r.date, je: r.je as string | null, remaining: r.remaining }))].sort((a, b) => a.date.localeCompare(b.date));
    for (const d of items) {
      if (left <= 0.009) break;
      const take = Math.round(Math.min(left, d.remaining) * 100) / 100;
      if (d.je) rets.push({ je: d.je, date: d.date, amount: take });
      else out.push({ date: d.date, amount: take });
      left = Math.round((left - take) * 100) / 100;
    }
    return { plan: out, retPlan: rets };
  })();
  const planCount = plan.length + retPlan.length;
  const over = value > checkedSum + 0.009;
  const lastDay = [...plan.map((p) => p.date), ...retPlan.map((r) => r.date)].sort().pop() ?? null;
  const dateTooEarly = !!lastDay && date < lastDay;
  const toggle = (date: string) => {
    setUnchecked((u) => {
      const n = new Set(u);
      if (n.has(date)) n.delete(date);
      else n.add(date);
      return n;
    });
    setAmount(null);
  };
  const go = async () => {
    if (lock.current || !(value > 0) || over || !planCount || dateTooEarly) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sales/treasuries/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "days", rep: repId, days: plan, returns: retPlan.map((r) => ({ je: r.je, amount: r.amount })), note, key, date }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errText(json, res.status));
      setDone({ settlements: json.settlements ?? [], failed: json.failed ?? [], neonNotice: json.neonNotice });
      void mutate(daysKey(repId));
      void mutate(DAYS_ALL);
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
      <div className="w-full max-w-[620px] max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">⬆️ توريد للخزنة الرئيسية — {toEnglishDigits(repName)}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        {done ? (
          <div className="flex flex-col gap-3">
            {done.neonNotice && <p className="rounded-lg bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⚠️ {done.neonNotice}</p>}
            {done.settlements.map((x) => (
              <p key={x.key} className="text-[18px] font-extrabold text-statusGreen">
                ✅ {x.forDay?.startsWith("ret:") ? `↩️ راجع من التسوية ${dayLabel(x.forDay.split("@")[1])}` : x.forDay ? dayLabel(x.forDay) : ""}: <span className="font-numbers">{money(x.amount ?? x.requested)}</span> ج.م{" "}
                <span className="text-[14px] font-normal text-gray-400" dir="ltr">
                  {x.pe}
                </span>
              </p>
            ))}
            {done.failed.map((f) => (
              <p key={f.day} className="text-[15px] font-bold text-statusRed">
                ⚠️ {/^\d{4}-/.test(f.day) ? dayLabel(f.day) : `↩️ ${f.day}`}: {f.error}
              </p>
            ))}
            {pendingTotal > 0 && (
              <>
                <h3 className="border-t border-cardBorder pt-3 text-[18px] font-extrabold text-white">💸 تنزيل صرف</h3>
                <ExpensesDown repId={repId} list={pending} error={pendingErr} reload={() => setPendingTick((t) => t + 1)} onDone={onDone} />
              </>
            )}
            <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder py-2 text-[17px] font-bold text-gray-200">
              تمام
            </button>
          </div>
        ) : (
          <>
            <p className="text-[17px] text-gray-300">
              رصيد خزنته (الأيام المفتوحة):{" "}
              <b className="font-numbers text-[22px] text-statusGreen">{days.data ? money(days.data.openTotal) : balance === null ? "—" : money(balance)}</b> ج.م
              {days.data && pendingTotal > 0 && (
                <span className="block text-[15px] text-statusAmber">
                  💸 صرف لسه ما اتنزلش {money(pendingTotal)} (منفصل — مش متخصم من الأيام) ← النقدي اللي المفروض يسلّمه <b className="font-numbers">{money(days.data.openTotal - pendingTotal)}</b> ج.م
                </span>
              )}
            </p>
            <h3 className="text-[18px] font-extrabold text-white">⬇️ وارد — الأيام المفتوحة</h3>
            {days.error ? (
              <p className="text-[15px] font-bold text-statusRed">⚠️ الأيام مش متاحة: {days.error instanceof Error ? days.error.message : String(days.error)}</p>
            ) : !days.data ? (
              <p className="text-[14px] text-gray-500">جاري تحميل الأيام…</p>
            ) : (
              <>
                {days.data.warning && <p className="rounded-lg bg-statusAmber/10 px-3 py-2 text-[14px] font-bold text-statusAmber">⚠️ {days.data.warning.error} ({days.data.warning.code})</p>}
                {days.data.blocked && <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">🛑 التوريد مقفول: {days.data.blocked}</p>}
                {days.data.open.some((d) => d.mismatch) && (
                  <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">
                    🛑 {days.data.open.filter((d) => d.mismatch).map((d) => (d.report === null ? `${dayLabel(d.date)}: تقرير اليوم مش متاح` : `${dayLabel(d.date)}: نقدي اليوم ${money(d.cashIn)} ≠ تقرير اليوم ${money(d.report)}`)).join(" · ")} — اليوم ده مقفول للتوريد لحد ما يتصلّح
                  </p>
                )}
                <DaysTable data={days.data} rows={days.data.open} checked={new Set(checked.map((d) => d.date))} onToggle={toggle} />
                <ReturnsList data={days.data} checked={new Set(checkedRets.map((r) => `ret:${r.je}`))} onToggle={toggle} />
              </>
            )}
            {days.data && (openDays.length > 0 || openRets.length > 0) && (
              <>
                <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
                  <span className="text-[16px] text-gray-400">المبلغ</span>
                  <input
                    value={amount ?? String(checkedSum)}
                    onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 10))}
                    inputMode="decimal"
                    dir="ltr"
                    aria-label="المبلغ"
                    className="min-w-0 flex-1 bg-transparent py-2 font-numbers text-[26px] font-extrabold text-white outline-none"
                  />
                  <span className="text-gray-400">ج.م</span>
                </label>
                {over && <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⚠ أكتر من المتبقي في الأيام المعلّمة ({money(checkedSum)})</p>}
                {!over && value > 0 && value < checkedSum - 0.009 && (
                  <p className="rounded-lg bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
                    ⚠ أقل من المجموع: {[...plan.map((p) => `${dayLabel(p.date)} ${money(p.amount)}`), ...retPlan.map((r) => `↩️ ${dayLabel(r.date)} ${money(r.amount)}`)].join(" · ")} — الباقي يفضل مفتوح
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  <span className="text-[15px] font-bold text-gray-300">📅 تاريخ التوريد</span>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: "النهارده", d: cairoDay(0) },
                      { label: "امبارح", d: cairoDay(-1) },
                      { label: "أول امبارح", d: cairoDay(-2) },
                    ].map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        disabled={!!lastDay && o.d < lastDay}
                        onClick={() => (setDate(o.d), setOtherDay(false))}
                        className={`rounded-xl border px-3 py-2 text-[15px] font-bold disabled:opacity-35 ${!otherDay && date === o.d ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-300"}`}
                      >
                        {o.label} <span className="font-numbers text-[13px] text-gray-400">{o.d.slice(8, 10)}/{o.d.slice(5, 7)}</span>
                      </button>
                    ))}
                    <button type="button" onClick={() => setOtherDay(true)} className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${otherDay ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-300"}`}>
                      يوم تاني
                    </button>
                    {otherDay && (
                      <input type="date" value={date} min={lastDay ?? undefined} max={cairoDay(0)} onChange={(e) => e.target.value && setDate(e.target.value)} dir="ltr" aria-label="تاريخ التوريد" className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 font-numbers text-[15px] text-white outline-none focus:border-brandOrange" />
                    )}
                  </div>
                  {dateTooEarly && <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[14px] font-bold text-statusRed">⚠ تاريخ التوريد مينفعش يبقى قبل {dayLabel(lastDay!)} (آخر يوم بيتورّد)</p>}
                </div>
                <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="ملاحظة (اختياري) — بتتكتب في ملاحظة التحويل" className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[16px] text-white outline-none focus:border-brandOrange" />
                <p className="text-[13px] text-gray-500">بيتعمل Payment Entry (Internal Transfer) واحد لكل يوم: «توريد نقدية يوم …» من خزنة المندوب للخزينة الرئيسية، فكل يوم يتقفل لوحده</p>
                {error && <p className="text-[15px] font-bold text-statusRed">{error}</p>}
                <button type="button" disabled={busy || !(value > 0) || over || !planCount || dateTooEarly} onClick={go} className="max-[639px]:sticky max-[639px]:bottom-2 max-[639px]:z-10 max-[639px]:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] rounded-xl bg-statusGreen py-3 text-[19px] font-extrabold text-white disabled:opacity-50">
                  {busy ? "بيتسجل…" : `⬇️ ورّد ${value > 0 ? money(value) : ""} ج.م (${[plan.length ? `${plan.length} ${plan.length === 1 ? "يوم" : "أيام"}` : "", retPlan.length ? `${retPlan.length} راجع من التسوية` : ""].filter(Boolean).join(" + ")}) بتاريخ ${dayLabel(date)}`}
                </button>
              </>
            )}
            {days.data && (
              <button type="button" onClick={() => setBreakdown((b) => !b)} className="self-start text-[15px] font-bold text-brandOrange hover:underline">
                📒 الكشف بالتفصيل {breakdown ? "▴" : "▾"}
              </button>
            )}
            {breakdown && <SettleBreakdown l={full} onFull={() => setDetails(true)} />}
            {details && <RepLedgerSheet repId={repId} repName={repName} range="month" onClose={() => setDetails(false)} />}
            <h3 className="mt-1 border-t border-cardBorder pt-3 text-[18px] font-extrabold text-white">💸 تنزيل صرف</h3>
            <ExpensesDown repId={repId} list={pending} error={pendingErr} reload={() => setPendingTick((t) => t + 1)} onDone={onDone} />
          </>
        )}
      </div>
    </div>
  );
}

// ===== 📅 أيام النقدية - the cash days =====
export const DAYS_ALL = "/api/sales/treasuries/days";
const daysKey = (repId: string) => `/api/sales/treasuries/days?rep=${encodeURIComponent(repId)}`;
const getDays = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(errText(json, res.status));
  return json;
};
const WEEK = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const dayLabel = (d: string) => `${WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
// جدول الأيام: اليوم · نقدي اليوم · اتورّد · متبقي · الحالة (+ ☑️ في شاشة التوريد) - the days table (+ checkboxes in the deposit sheet)
// ↩️ الراجع من التسوية اللي لسه ماتورّدش: سطر لكل قيد رجوع، بعلامة زي الأيام - open returns: one line per return JE, checkable
function ReturnsList({ data, checked, onToggle }: { data: RepCashDays; checked: Set<string>; onToggle: (id: string) => void }) {
  const rows = data.openReturns ?? [];
  if (!rows.length) return null;
  return (
    <ul className="shrink-0 flex flex-col gap-1 rounded-xl border border-sky-400/30 bg-sky-400/[0.06] px-3 py-2">
      {rows.map((r) => (
        <li key={r.je} className="flex flex-wrap items-center gap-x-2 text-[15px]">
          {!data.blocked ? <input type="checkbox" checked={checked.has(`ret:${r.je}`)} onChange={() => onToggle(`ret:${r.je}`)} aria-label={`ورّد الراجع من التسوية ${r.je}`} className="h-4 w-4 accent-[#22c55e]" /> : <span title="التوريد مقفول">🛑</span>}
          <span className="font-bold text-white">↩️ راجع من التسوية — {dayLabel(r.date)} —</span>
          <b className="font-numbers text-statusAmber">{money(r.remaining)}</b>
          {r.transferred > 0 && <span className="text-[13px] text-gray-400">(من {money(r.amount)}، اتورّد {money(r.transferred)})</span>}
          <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{r.je}</span>
        </li>
      ))}
    </ul>
  );
}
function DaysTable({ data, rows, checked, onToggle }: { data: RepCashDays; rows: CashDay[]; checked?: Set<string>; onToggle?: (date: string) => void }) {
  if (!rows.length) return <p className="shrink-0 rounded-xl border border-statusGreen/40 bg-statusGreen/[0.06] px-3 py-2 text-[16px] font-bold text-statusGreen">✅ مفيش أيام مفتوحة — كل يوم من {dayLabel(data.start)} اتورّد</p>;
  return (
    <div className="shrink-0 overflow-x-auto rounded-xl border border-cardBorder bg-background/60">
      <table className="w-full text-[15px]">
        <thead className="text-[13px] text-gray-400">
          <tr className="border-b border-cardBorder">
            {onToggle && <th className="w-8 px-2 py-1.5" />}
            <th className="px-2 py-1.5 text-start">اليوم</th>
            <th className="px-2 py-1.5 text-start">نقدي اليوم</th>
            <th className="px-2 py-1.5 text-start">اتورّد</th>
            <th className="px-2 py-1.5 text-start">متبقي</th>
            <th className="px-2 py-1.5 text-start">الحالة</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.date} className={`border-b border-cardBorder/50 last:border-0 ${d.mismatch ? "bg-statusRed/10" : ""}`}>
              {onToggle && (
                <td className="px-2 py-1.5">
                  {d.remaining > 0.009 && !d.mismatch && !data.blocked && <input type="checkbox" checked={!!checked?.has(d.date)} onChange={() => onToggle(d.date)} aria-label={`ورّد ${dayLabel(d.date)}`} className="h-4 w-4 accent-[#22c55e]" />}
                  {(d.mismatch || data.blocked) && d.remaining > 0.009 && <span title="التوريد مقفول">🛑</span>}
                </td>
              )}
              <td className="px-2 py-1.5 font-bold text-white whitespace-nowrap">{dayLabel(d.date)}</td>
              <td className="px-2 py-1.5 font-numbers text-gray-200" title={`بيع ${money(d.sales)} · تحصيل ${money(d.collections)}`}>
                {money(d.cashIn)}
              </td>
              <td className="px-2 py-1.5 font-numbers text-sky-300" title={d.transfers.map((t) => `${t.pe}: ${money(t.amount)}`).join("\n")}>
                {d.transferred ? money(d.transferred) : "—"}
              </td>
              <td className={`px-2 py-1.5 font-numbers font-extrabold ${d.remaining > 0 ? "text-statusAmber" : d.remaining < 0 ? "text-statusRed" : "text-statusGreen"}`}>{money(d.remaining)}</td>
              <td className="px-2 py-1.5 whitespace-nowrap">
                {d.mismatch ? (
                  <span className="font-bold text-statusRed" title="نقدي اليوم لازم يساوي «تحصيل نقدي» في تقرير اليوم — التوريد لليوم ده مقفول لحد ما يتصلّح">
                    🛑 {d.report === null ? "التقرير مش متاح" : `التقرير ${money(d.report)}`}
                  </span>
                ) : d.done ? <span className="font-bold text-statusGreen">✅ اتورّد</span> : d.transferred > 0 ? <span className="font-bold text-statusAmber">متبقي {money(d.remaining)}</span> : <span className="text-gray-400">مفتوح</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
// 📅 «أيام مفتوحة: N · X ج.م» + جدول الأيام (كشف الخزنة / المعاملات النقدية) - the open days line + the days table
export function OpenDaysPanel({ repId }: { repId: string }) {
  const { data, error } = useSWR<RepCashDays>(daysKey(repId), getDays);
  const [all, setAll] = useState(false);
  if (error) return <p className="text-[14px] font-bold text-statusRed">📅 الأيام مش متاحة: {error instanceof Error ? error.message : String(error)}</p>;
  if (!data) return <p className="text-[14px] text-gray-500">📅 جاري تحميل الأيام…</p>;
  const rows = all ? data.days.filter((d) => d.cashIn !== 0 || d.transferred !== 0).slice().reverse() : data.open;
  return (
    <section className="shrink-0 rounded-xl border border-cardBorder bg-background/50 p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3">
        <h3 className="text-[18px] font-extrabold text-white">
          📅 أيام مفتوحة: <span className="font-numbers text-statusAmber">{data.open.length}</span> · <span className="font-numbers text-statusGreen">{money(data.openTotal)}</span> ج.م
        </h3>
        {Math.abs(data.glBalance - data.openTotal) > 0.009 && <span className="text-[13px] text-statusRed">⚠️ ERPNext {money(data.glBalance)}</span>}
        <button type="button" onClick={() => setAll((a) => !a)} className="ms-auto text-[14px] font-bold text-brandOrange hover:underline">
          {all ? "المفتوح بس" : "كل الأيام"}
        </button>
      </div>
      {data.blocked && <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[14px] font-bold text-statusRed">🛑 التوريد مقفول: {data.blocked}</p>}
      <DaysTable data={data} rows={rows} />
    </section>
  );
}

// ===== الخزينة الرئيسية: «خزن المناديب» - the main treasury: the reps' boxes =====
export function RepTreasuriesSection({ data, error }: { data: TreasuriesData | undefined; error?: unknown }) {
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  return (
    <div className="rounded-2xl border border-cardBorder bg-card px-3 py-2 flex items-center gap-x-3 min-w-0 max-[1023px]:flex-wrap max-[1023px]:gap-y-2">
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
        <div className="flex-1 min-w-0 flex flex-nowrap items-center gap-2 overflow-x-auto max-[1023px]:basis-full max-[1023px]:flex-wrap">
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
      <BoxDiffChip />
      {open && <RepLedgerSheet repId={open.id} repName={open.name} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ===== ⏳ فروقات تحت المراجعة (قراية بس، مفيش أي زرار بيسجل) - differences under review (read-only, no posting button) =====
function BoxDiffChip() {
  const { data } = useSWR<BoxDiffStatement>("/api/sales/treasuries/box-diffs", getDays, { refreshInterval: 300_000 });
  const [open, setOpen] = useState(false);
  if (!data?.available) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="⏳ فروقات خزن المناديب — تحت المراجعة (اضغط للكشف)"
        className="group shrink-0 flex items-center gap-1 rounded-full border border-statusAmber/50 bg-statusAmber/10 px-2 py-0.5 whitespace-nowrap leading-[1.6] hover:bg-statusAmber/20"
      >
        <span className="text-[13px] font-bold text-statusAmber">⏳ فروقات تحت المراجعة</span>
        <span className="font-numbers text-[15px] font-extrabold text-statusAmber">{money(Math.abs(data.balance))}</span>
        <span aria-hidden className="text-[13px] font-extrabold text-gray-500 group-hover:text-white">‹</span>
      </button>
      {open && <BoxDiffSheet data={data} onClose={() => setOpen(false)} />}
    </>
  );
}
function BoxDiffSheet({ data, onClose }: { data: BoxDiffStatement; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const dmy = (d: string) => d.split("-").reverse().join("/");
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="فروقات تحت المراجعة">
      <div className="w-full max-w-[1000px] max-h-full overflow-hidden rounded-2xl border border-cardBorder bg-card flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-cardBorder p-4">
          <h2 className="flex-1 min-w-0 text-[22px] font-extrabold text-white">⏳ فروقات خزن المناديب — تحت المراجعة</h2>
          <span className="rounded-xl border border-statusAmber/40 bg-statusAmber/10 px-3 py-1 text-[16px] text-gray-300">
            الرصيد: <b className="font-numbers text-[22px] text-statusAmber">{money(data.balance)}</b> ج.م
          </span>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3">
          <p className="text-[14px] text-gray-400">
            فلوس الخزن دي ظاهرة في دفاترها ومش موجودة فعلا (اتوردت من خزنة تانية). قراية بس — مفيش حاجة بتتسجل من هنا.
          </p>
          <div className="flex flex-wrap gap-2">
            {data.byBox.map((b) => (
              <span key={b.label} className="rounded-full border border-cardBorder bg-background/60 px-3 py-1 text-[15px] text-gray-200">
                {toEnglishDigits(b.label)} · <b className="font-numbers text-statusAmber">{money(b.amount)}</b>
              </span>
            ))}
          </div>
          <table data-m-cards className="w-full text-[15px]">
            <thead>
              <tr className="border-b border-cardBorder text-[13px] text-gray-400">
                <th className="py-2 px-2 text-start font-semibold">التاريخ</th>
                <th className="py-2 px-2 text-start font-semibold">المستند الأصلي</th>
                <th className="py-2 px-2 text-start font-semibold">الخزنة اللي يخصها</th>
                <th className="py-2 px-2 text-start font-semibold">السبب</th>
                <th className="py-2 px-2 text-end font-semibold">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr key={i} className="border-b border-cardBorder/60 align-top">
                  <td className="py-2 px-2 whitespace-nowrap font-numbers text-gray-300">
                    {dmy(l.date)}
                    <span className="block text-[12px]" dir="ltr">
                      {l.je.url ? (
                        <a href={l.je.url} target="_blank" rel="noreferrer" className="text-gray-500 hover:underline">
                          {l.je.name}
                        </a>
                      ) : (
                        l.je.name
                      )}
                    </span>
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap" dir="ltr">
                    {l.doc ? (
                      l.doc.url ? (
                        <a href={l.doc.url} target="_blank" rel="noreferrer" className="font-numbers text-sky-300 hover:underline">
                          {l.doc.name} ↗
                        </a>
                      ) : (
                        l.doc.name
                      )
                    ) : (
                      <span className="text-gray-600">—</span>
                    )}
                  </td>
                  <td className={`py-2 px-2 font-bold ${l.box.old ? "text-gray-400" : "text-white"}`}>{toEnglishDigits(l.box.label)}</td>
                  <td className="py-2 px-2 text-gray-300">{l.reason}</td>
                  <td className="py-2 px-2 text-end font-numbers font-extrabold text-statusAmber whitespace-nowrap">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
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
  // ⏳ لو فيه دفعات مستنية بس بتظهر (غير كده القسم زي ما هو) - only when there are pending payments (else the section as it was)
  const pending = useSWR<{ payments: PendingPay[] }>("/api/sales/pending-payments", getDays, { refreshInterval: 60_000 });
  const list = pending.data?.payments ?? [];
  if (!list.length) return <RepTreasuriesSection data={data} error={error} />;
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <RepTreasuriesSection data={data} error={error} />
      <PendingPayments list={list} onDone={() => pending.mutate()} />
    </div>
  );
}

// ⏳ الدفعات المستنية بالأحمر: الفاتورة اتسجلت والدفعة وقعت (ERPNext مشغول) — بتتعاد لوحدها كل دقيقة، وزرار 🔄 يعيدها دلوقتي
// Pending payments in red: the invoice saved and its payment failed (ERPNext busy) — retried every minute; 🔄 retries now
type PendingPay = { invoice: string; marker: string; repId: string; amount: number; method: string; customer: string; date: string; lastError: string | null; lastTry: string | null };
const METHOD_AR: Record<string, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي" };
function PendingPayments({ list, onDone }: { list: PendingPay[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const retry = async (invoice: string) => {
    setBusy(invoice);
    setMsg(null);
    try {
      const res = await fetch("/api/sales/pending-payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoice }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errText(json, res.status));
      setMsg(`✅ ${invoice}: الدفعة اتسجلت`);
      onDone();
    } catch (e) {
      setMsg(`${invoice}: ${e instanceof Error ? e.message : "حصلت مشكلة"}`);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="rounded-2xl border border-statusRed/60 bg-statusRed/10 px-3 py-2">
      <p className="text-[16px] font-extrabold text-statusRed">⏳ دفعات مستنية ({list.length}) — الفاتورة اتسجلت والدفعة لسه، بتتعاد لوحدها كل دقيقة</p>
      <div className="mt-1 flex flex-col gap-1">
        {list.map((p) => (
          <div key={p.marker} className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className="font-bold text-gray-200">{p.repId}</span>
            <span dir="ltr" className="font-numbers text-gray-300">{p.invoice}</span>
            <span className="text-gray-300">{toEnglishDigits(p.customer)}</span>
            <span className="text-gray-400">{p.date}</span>
            <b className="font-numbers text-statusRed">{money(p.amount)}</b>
            <span className="text-gray-300">{METHOD_AR[p.method] ?? p.method}</span>
            {p.lastError && <span className="truncate text-[12px] text-gray-400" title={p.lastError}>{p.lastError.slice(0, 80)}</span>}
            <button type="button" disabled={busy !== null} onClick={() => retry(p.invoice)} className="rounded-full border border-statusRed/60 px-2.5 py-0.5 text-[13px] font-extrabold text-statusRed hover:bg-statusRed/15 disabled:opacity-60">
              {busy === p.invoice ? "⏳…" : "🔄 إعادة تسجيل الدفعة"}
            </button>
          </div>
        ))}
      </div>
      {msg && <p className="mt-1 text-[13px] font-bold text-gray-200">{msg}</p>}
    </div>
  );
}
