"use client";

// 💼 خزن المناديب في الداشبورد: سطر الرصيد على كارت المندوب (+ نقطة حمرا لو فيه طلب تصفير)، شريحة «📤 طلبات التصفير»
// باللستة (✅ تأكيد الاستلام / ❌ رفض بسبب)، «تصفير / استلام نقدية» من غير طلب، وقسم «خزن المناديب» في الخزينة الرئيسية.
// التأكيد = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة الرئيسية (السيرفر بيمنع التكرار). لينكات المشاركة: عرض بس
// Reps' cash boxes on the dashboard: the balance line on a rep card (+ a red dot when a settlement request waits), the
// «📤 طلبات التصفير» chip and list (confirm / reject with a reason), a settlement without a request, and the «خزن المناديب»
// section on the main treasury. Confirming = ONE Internal Transfer (the server prevents repeats). Share links: view only
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import type { Settlement, TreasuryOverview } from "@/lib/rep-treasury";
import { useShareScope } from "@/lib/share-context";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import type { LedgerRange, RepLedger } from "@/lib/rep-ledger";
import { LedgerSheet, SettleSummary } from "./TreasuryLedger";

const loadLedger = async (rep: string, range: LedgerRange): Promise<RepLedger> => {
  const res = await fetch(`/api/sales/treasuries/ledger?rep=${encodeURIComponent(rep)}&range=${range}`, { cache: "no-store" });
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
    loadLedger(repId, "settle").then((d) => live && setL(d)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [repId]);
  return l;
}

export type TreasuriesData = TreasuryOverview;
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const cairoTime = (iso: string) => new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
// التصفير من الدخول الرئيسي بس (لينك المشاركة بيشوف بس) - settling from the main login only (a share link only views)
export const useCanSettle = () => !useShareScope();

async function settle(body: Record<string, unknown>): Promise<Settlement> {
  const res = await fetch("/api/sales/treasuries/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.settlement as Settlement;
}

// ===== سطر الخزنة على كارت المندوب - the box line on a rep card =====
export function TreasuryBox({ balance, pending, fontSize, numberSize, onSettle, onDetails }: { balance: number | null; pending: boolean; fontSize: number; numberSize: number; onSettle?: () => void; onDetails?: () => void }) {
  return (
    <div
      data-fit-line
      onClick={(e) => e.stopPropagation()}
      className="shrink-0 flex items-center gap-2 rounded-xl border border-statusGreen/40 bg-statusGreen/[0.06] px-3 whitespace-nowrap leading-[1.6] cursor-default"
      style={{ fontSize }}
      title={pending ? "💼 خزنة المندوب — فيه طلب تصفير مستني" : "💼 خزنة المندوب (رصيد لايف من ERPNext)"}
    >
      <span className="relative text-gray-400 font-semibold">
        💼 خزنة المندوب:
        {pending && <span aria-label="طلب تصفير مستني" className="absolute -top-0.5 -start-1.5 h-2.5 w-2.5 rounded-full bg-statusRed ring-2 ring-card animate-pulse-dot" />}
      </span>
      <span style={{ lineHeight: 1.3 }}>
        {balance === null ? <span className="text-gray-500">—</span> : <span className="font-numbers font-extrabold text-statusGreen" style={{ fontSize: numberSize }}>{money(balance)}</span>}{" "}
        <span className="text-gray-400">ج.م</span>
      </span>
      {onDetails && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDetails();
          }}
          className={`${onSettle ? "" : "ms-auto "}rounded-full border border-cardBorder px-2.5 font-bold text-gray-300 hover:text-white`}
        >
          📒 تفاصيل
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
          تصفير / استلام نقدية
        </button>
      )}
    </div>
  );
}

// ===== شريحة «📤 طلبات التصفير» - the requests chip =====
export function SettlementsChip({ count, onClick, size = 15, short }: { count: number; onClick: () => void; size?: number; short?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative shrink-0 flex items-center gap-1.5 rounded-full border px-3 font-extrabold leading-[1.75] whitespace-nowrap transition-colors ${
        count > 0 ? "border-statusRed/70 bg-statusRed/10 text-white hover:bg-statusRed/20" : "border-cardBorder bg-background/60 text-gray-300 hover:text-white"
      }`}
      style={{ fontSize: size }}
      title={count > 0 ? `${count} طلب تصفير مستني` : "📤 طلبات التصفير — خزن المناديب"}
      aria-label={count > 0 ? `طلبات التصفير: ${count} مستني` : "طلبات التصفير"}
    >
      📤 <span className={short ? "sr-only" : ""}>طلبات التصفير</span>
      {count > 0 && (
        <span dir="ltr" className="absolute -top-2 -end-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[13px] font-extrabold leading-none text-white ring-2 ring-card">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

const STATUS: Record<Settlement["status"], [string, string]> = {
  pending: ["⏳ مستني", "text-statusAmber"],
  approving: ["⏳ بيتسجل", "text-statusAmber"],
  approved: ["✅ اتأكد", "text-statusGreen"],
  rejected: ["❌ اترفض", "text-statusRed"],
  failed: ["⚠ ما اتعملش", "text-statusRed"],
};
const KIND: Record<Settlement["kind"], string> = { request: "طلب من المندوب", direct: "استلام من الإدارة", fix: "تصحيح" };

function PendingRow({ s, balance, canSettle, onDone }: { s: Settlement; balance: number | null; canSettle: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // ضغطتين ورا بعض = طلب واحد - two quick clicks = one request
  const [reject, setReject] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await settle(body);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const diff = balance !== null && Math.abs(balance - s.requested) > 0.009;
  const [summary, setSummary] = useState(false);
  return (
    <li className="rounded-2xl border border-statusAmber/50 bg-statusAmber/[0.06] p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-[20px] font-extrabold text-white">{toEnglishDigits(s.repName)}</span>
        <span className="text-[15px] text-gray-400">{cairoTime(s.createdAt)}</span>
        <span className="ms-auto text-[15px] font-bold text-statusAmber">{STATUS[s.status][0]}</span>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[17px]">
        <span className="text-gray-300">
          المبلغ المطلوب: <b className="font-numbers text-[22px] text-white">{money(s.requested)}</b> ج.م
        </span>
        <span className="text-gray-300">
          الرصيد دلوقتي: <b className={`font-numbers ${diff ? "text-statusAmber" : "text-statusGreen"}`}>{balance === null ? "—" : money(balance)}</b> ج.م
        </span>
        {s.balanceAtRequest !== null && <span className="text-[14px] text-gray-500">وقت الطلب كان {money(s.balanceAtRequest)}</span>}
      </div>
      {s.note && <p className="text-[15px] text-gray-300">📝 {s.note}</p>}
      <button type="button" onClick={() => setSummary((v) => !v)} className="self-start text-[15px] font-bold text-gray-300 hover:text-white">
        📊 الرصيد متكوّن من إيه (من آخر تصفير) {summary ? "▲" : "▼"}
      </button>
      {summary && <PendingSummary repId={s.repId} repName={s.repName} />}
      {s.error && <p className="text-[14px] text-statusRed">آخر محاولة: {s.error}</p>}
      {canSettle && reject === null && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => run({ action: "confirm", id: s.id })} className="rounded-xl bg-statusGreen px-5 py-2 text-[17px] font-extrabold text-white disabled:opacity-50">
            {busy ? "بيتسجل…" : `✅ تأكيد الاستلام ${money(s.requested)}`}
          </button>
          {s.status === "pending" && (
            <button type="button" disabled={busy} onClick={() => setReject("")} className="rounded-xl border border-statusRed/60 px-5 py-2 text-[17px] font-bold text-statusRed disabled:opacity-50">
              ❌ رفض
            </button>
          )}
        </div>
      )}
      {canSettle && reject !== null && (
        <div className="flex flex-wrap gap-2">
          <input autoFocus value={reject} onChange={(e) => setReject(e.target.value.slice(0, 200))} placeholder="سبب الرفض" className="min-w-[240px] flex-1 rounded-xl border border-cardBorder bg-background/70 px-3 py-2 text-[16px] text-white outline-none focus:border-statusRed" />
          <button type="button" disabled={busy || !reject.trim()} onClick={() => run({ action: "reject", id: s.id, reason: reject })} className="rounded-xl bg-statusRed px-5 py-2 text-[16px] font-extrabold text-white disabled:opacity-50">
            ❌ ارفض
          </button>
          <button type="button" disabled={busy} onClick={() => setReject(null)} className="rounded-xl border border-cardBorder px-4 py-2 text-[16px] text-gray-300">
            رجوع
          </button>
        </div>
      )}
      {error && <p className="text-[15px] font-bold text-statusRed">{error}</p>}
    </li>
  );
}

// ===== لستة طلبات التصفير - the requests list =====
export function SettlementsPanel({ data, onClose, onChanged }: { data: TreasuriesData | undefined; onClose: () => void; onChanged: () => void }) {
  const canSettle = useCanSettle();
  const balanceOf = (repId: string) => data?.reps.find((r) => r.repId === repId)?.balance ?? null;
  const open = (data?.settlements ?? []).filter((s) => s.kind === "request" && (s.status === "pending" || s.status === "approving"));
  const done = (data?.settlements ?? []).filter((s) => !open.includes(s));
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="طلبات التصفير">
      <div className="w-full max-w-[1100px] max-h-full overflow-hidden rounded-2xl border border-cardBorder bg-card flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 flex items-center gap-3 border-b border-cardBorder px-5 py-3">
          <h2 className="text-[24px] font-extrabold text-white">📤 طلبات التصفير</h2>
          <span className="text-[16px] text-gray-400">
            نقدية مع المناديب: <b className="font-numbers text-statusGreen">{money(data?.totalWithReps ?? 0)}</b> ج.م
          </span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={24} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5 flex flex-col gap-4">
          {!canSettle && <p className="rounded-xl bg-sky-400/10 px-4 py-2 text-[15px] text-sky-300">عرض بس — التأكيد والتصفير من الدخول الرئيسي</p>}
          {data?.available === false && <p className="text-[16px] text-statusAmber">قاعدة البيانات مش متظبطة — الطلبات مش متاحة</p>}
          {open.length === 0 ? <p className="text-[18px] text-gray-400">مفيش طلبات مستنية</p> : <ul className="flex flex-col gap-3">{open.map((s) => <PendingRow key={s.id} s={s} balance={balanceOf(s.repId)} canSettle={canSettle} onDone={onChanged} />)}</ul>}
          {done.length > 0 && (
            <>
              <h3 className="mt-2 text-[18px] font-bold text-gray-300">آخر 14 يوم</h3>
              <table className="w-full text-[15px]">
                <thead>
                  <tr className="text-gray-400">
                    {["الوقت", "المندوب", "النوع", "المبلغ", "الحالة", "Payment Entry", "مين"].map((h) => (
                      <th key={h} className="border-b border-cardBorder px-2 py-1.5 text-start font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {done.map((s) => (
                    <tr key={s.id} className="text-gray-200">
                      <td className="border-b border-cardBorder/50 px-2 py-1.5 whitespace-nowrap">{cairoTime(s.decidedAt ?? s.createdAt)}</td>
                      <td className="border-b border-cardBorder/50 px-2 py-1.5">{toEnglishDigits(s.repName)}</td>
                      <td className="border-b border-cardBorder/50 px-2 py-1.5 text-gray-400">{KIND[s.kind]}</td>
                      <td className="border-b border-cardBorder/50 px-2 py-1.5 font-numbers font-bold">{money(s.amount ?? s.requested)}</td>
                      <td className={`border-b border-cardBorder/50 px-2 py-1.5 font-bold ${STATUS[s.status][1]}`}>
                        {STATUS[s.status][0]}
                        {s.rejectReason && <span className="block text-[13px] font-normal text-gray-400">{s.rejectReason}</span>}
                      </td>
                      <td className="border-b border-cardBorder/50 px-2 py-1.5" dir="ltr">
                        {s.pe ? (
                          s.peUrl ? (
                            <a href={s.peUrl} target="_blank" rel="noopener noreferrer" className="font-numbers text-brandOrange hover:underline">
                              {s.pe} ↗
                            </a>
                          ) : (
                            <span className="font-numbers">{s.pe}</span>
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="border-b border-cardBorder/50 px-2 py-1.5 text-gray-400">{s.decidedBy ?? s.createdBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ===== تصفير / استلام نقدية من غير طلب - a settlement without a request =====
function PendingSummary({ repId, repName }: { repId: string; repName: string }) {
  const l = useSettleLedger(repId);
  const [details, setDetails] = useState(false);
  return (
    <>
      <SettleSummary l={l} onDetails={() => setDetails(true)} />
      {details && <RepLedgerSheet repId={repId} repName={repName} range="settle" onClose={() => setDetails(false)} />}
    </>
  );
}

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
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="تصفير / استلام نقدية">
      <div className="w-full max-w-[560px] rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">💼 تصفير / استلام نقدية — {toEnglishDigits(repName)}</h2>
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
              <span className="text-[16px] text-gray-400">المبلغ اللي استلمته</span>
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
              {busy ? "بيتسجل…" : `✅ استلمت ${value > 0 ? money(value) : ""} ج.م`}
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
    <div className="rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="text-[22px] font-extrabold text-white">💼 خزن المناديب</h3>
        <span className="text-[17px] text-gray-400">
          نقدية مع المناديب: <b className="font-numbers text-[24px] text-statusGreen">{data ? money(data.totalWithReps) : "—"}</b> ج.م
        </span>
        {(data?.pending ?? 0) > 0 && <span className="text-[15px] font-bold text-statusRed">📤 {data!.pending} طلب تصفير مستني</span>}
      </div>
      {!data ? (
        <p className="text-gray-400">{error ? "مش متاح دلوقتي" : "جاري التحميل…"}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
          {data.reps.map((r) => (
            <button
              key={r.repId}
              type="button"
              onClick={() => setOpen({ id: r.repId, name: r.repName })}
              title="📒 تفاصيل الخزنة بالأيام"
              className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-start hover:border-statusGreen/60"
            >
              <p className="flex items-center gap-2 text-[16px] font-bold text-gray-200">
                {toEnglishDigits(r.repName)}
                {r.pending && <span className="h-2.5 w-2.5 rounded-full bg-statusRed" aria-label="طلب تصفير مستني" />}
              </p>
              <p className="font-numbers text-[26px] font-extrabold text-statusGreen">{r.balance === null ? "—" : money(r.balance)}</p>
              <p className="truncate text-[12px] text-gray-500" title={r.account ?? r.problem ?? ""}>
                {r.account ?? r.problem}
              </p>
              <p className="text-[13px] font-bold text-statusGreen">📒 تفاصيل</p>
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
