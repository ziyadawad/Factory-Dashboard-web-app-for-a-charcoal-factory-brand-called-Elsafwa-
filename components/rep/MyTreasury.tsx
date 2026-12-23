"use client";

// 💼 خزنتي (تطبيق المناديب): رصيد خزنته لايف من ERPNext، حركات النهارده (بيع نقدي / تحصيل نقدي / تصفير)، آخر تصفير،
// و«📤 طلب تصفير الخزنة» (طلب مفتوح واحد بس، والمبلغ اللي سلّمه فعلا). مفيش كتابة في ERPNext من هنا: الإدارة بتأكد
// My box (the reps' app): his box's live balance from ERPNext, today's movements (cash sales / cash collections /
// settlements), the last settlement, and «📤 طلب تصفير الخزنة» (one open request, the amount he actually handed over).
// No ERPNext write from here: the office confirms
import { useCallback, useEffect, useRef, useState } from "react";
import type { RepTreasury } from "@/lib/rep-treasury";
import { formatTime12 } from "@/lib/format";
import { money, repFetch, RepFetchError } from "./api";
import { LedgerSheet } from "../TreasuryLedger";
import type { RepLedger } from "@/lib/rep-ledger";

const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";
const KIND: Record<string, string> = { sale: "🧾 بيع نقدي", collection: "💵 تحصيل نقدي", settlement: "📤 تصفير", change: "✏️ تغيير طريقة دفع", edit: "✏️ تعديل فاتورة (آجل)", in: "⬅️ تحويل داخل", out: "➡️ خارج" };
const STATUS: Record<string, [string, string]> = {
  pending: ["⏳ مستني تأكيد", "text-statusAmber border-statusAmber/50 bg-statusAmber/10"],
  approving: ["⏳ مستني تأكيد", "text-statusAmber border-statusAmber/50 bg-statusAmber/10"],
  approved: ["✅ اتأكد", "text-statusGreen border-statusGreen/50 bg-statusGreen/10"],
  rejected: ["❌ اترفض", "text-statusRed border-statusRed/50 bg-statusRed/10"],
  failed: ["❌ اترفض", "text-statusRed border-statusRed/50 bg-statusRed/10"],
};
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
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
  const [form, setForm] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // ضغطتين ورا بعض = طلب واحد - two quick taps = one request
  const [msg, setMsg] = useState<string | null>(null);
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
  const open = data.request && (data.request.status === "pending" || data.request.status === "approving") ? data.request : null;
  const typed = Number(amount || balance);
  const send = async () => {
    if (lock.current) return;
    if (!(typed > 0)) return setMsg("اكتب مبلغ أكبر من صفر");
    lock.current = true;
    setBusy(true);
    setMsg(null);
    try {
      await repFetch("/api/rep/treasury", { json: { key, amount: typed, note }, timeoutMs: 20_000 });
      setForm(false);
      setAmount("");
      setNote("");
      setKey(newKey());
      onReload();
    } catch (e) {
      setMsg(e instanceof RepFetchError && e.status > 0 ? e.message : "مفيش نت — جرب تاني (مش هيتبعت مرتين)");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const status = data.request ? STATUS[data.request.status] : null;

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
        <LedgerSheet title="كشف خزنتي" onClose={() => setLedgerOpen(false)} load={(r) => repFetch<RepLedger>(`/api/rep/treasury/ledger?range=${r}`, { timeoutMs: 25_000 })} />
      )}
      {data.request && status && (
        <div className={`rounded-xl border px-3 py-2 text-[14px] ${status[1]}`}>
          <p className="font-extrabold">
            طلب التصفير: {status[0]} · <span className="font-numbers">{money(data.request.amount ?? data.request.requested)}</span> ج.م
          </p>
          {data.request.rejectReason && <p className="text-gray-300">السبب: {data.request.rejectReason}</p>}
        </div>
      )}
      {open ? null : !form ? (
        <button type="button" onClick={() => (setForm(true), setMsg(null))} disabled={balance <= 0} className="h-12 rounded-xl bg-brandOrange text-[17px] font-extrabold text-white disabled:opacity-40">
          📤 طلب تصفير الخزنة
        </button>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl border border-brandOrange/50 bg-brandOrange/5 p-3">
          <p className="text-[14px] font-bold text-gray-300">المبلغ اللي سلّمته فعلا (الافتراضي = كل الرصيد)</p>
          <label className="flex h-12 items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 9))}
              inputMode="decimal"
              placeholder={String(balance)}
              dir="ltr"
              aria-label="المبلغ"
              className="min-w-0 flex-1 bg-transparent font-numbers text-[22px] font-extrabold text-white outline-none"
            />
            <span className="text-gray-400">ج.م</span>
          </label>
          {amount && Math.abs(typed - balance) > 0.009 && <p className="text-[13px] font-bold text-statusAmber">⚠ المبلغ مختلف عن الرصيد ({money(balance)})</p>}
          <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="ملاحظة (اختياري)" className="h-11 rounded-xl border border-cardBorder bg-background/60 px-3 text-[15px] text-white outline-none focus:border-brandOrange" />
          {msg && <p className="text-[14px] font-bold text-statusRed">{msg}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={send} disabled={busy} className="h-12 rounded-xl bg-brandOrange text-[16px] font-extrabold text-white disabled:opacity-50">
              {busy ? "بيتبعت…" : `📤 ابعت ${money(typed)}`}
            </button>
            <button type="button" onClick={() => setForm(false)} disabled={busy} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
