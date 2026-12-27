"use client";

// 💳 شباك عملية على مدين: البيانات ← المعاينة (القديم ← الجديد، ومستندات ERPNext اللي هتتعمل / تتلغي) ← تأكيد. السيرفر بيعيد كل الفحوصات
// A debtor action dialog: the inputs → the preview (old → new, and the ERPNext documents to be created / cancelled) → confirm.
// The server repeats every check
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cairoToday } from "@/lib/cairo-day";
import { DEBTOR_DOC, type DebtorAction, type DebtorMove, type DebtorOptions, type DebtorPreview, type DebtorRequest } from "@/lib/debtor-types";
import { btnGreen, btnMain, btnPlain, btnRed, errorText, field, getJson, postJson } from "../control/ui";
import { DateButton } from "../DatePick";

const API = "/api/debtors/action";
const cash = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US");
const TITLE: Record<DebtorAction, string> = { pay: "💵 دفع جزء / سداد", give: "➕ صرف جديد", edit: "✏️ تعديل حركة", cancel: "🗑️ إلغاء حركة", settle: "🔁 تسوية / إقفال" };
const OP = { create: "➕ هيتعمل", cancel: "🗑️ هيتلغي", amend: "✏️ هيتعمل بداله" };
const newKey = () => `debtor-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
const shortName = (a: string) => a.replace(/ - AC$/, "");

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="mb-1 text-[14px] font-bold text-gray-300">{label}</div>{children}</div>;
}

export default function DebtorDialog({ party, balance, action, move, onClose, onDone }: { party: string; balance: number; action: DebtorAction; move?: DebtorMove; onClose: () => void; onDone: () => void }) {
  const fresh = action === "pay" || action === "give" || action === "settle";
  const [key] = useState(newKey);
  const [options, setOptions] = useState<DebtorOptions | null>(null);
  const [amount, setAmount] = useState(move ? String(move.debit || move.credit) : "");
  const [date, setDate] = useState(move?.date ?? cairoToday());
  const [account, setAccount] = useState("");
  const [find, setFind] = useState("");
  const [note, setNote] = useState(move?.note ?? "");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<DebtorPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ balance: number; docs: { name: string; url: string }[] } | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!fresh) return;
    getJson<DebtorOptions>(API).then((o) => {
      setOptions(o);
      setAccount((a) => a || (action === "settle" ? o.writeOff ?? "" : o.treasuries[0] ?? ""));
    }, (e) => setError(errorText(e)));
  }, [fresh, action]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && !document.querySelector(".m-keep[role=dialog]:not([data-debtor])") && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const request = (): DebtorRequest => ({
    action,
    party,
    ...(fresh ? { key, account } : { doctype: move?.doctype, name: move?.name }),
    ...(action === "pay" || action === "give" || action === "edit" ? { amount: Number(amount), note } : {}),
    ...(action !== "cancel" ? { date } : {}),
    ...(action === "pay" || action === "give" ? {} : { reason }),
  });
  const send = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const review = () => send(async () => setPreview(await postJson<DebtorPreview>(API, { ...request(), preview: true })));
  const confirm = () =>
    send(async () => {
      try {
        setDone(await postJson(API, { ...request(), expect: preview!.balance.before }));
      } finally {
        onDone(); // حتى لو فشلت: الحركات تتقرا جديدة - even on a failure: the moves are read again
      }
    });

  const list = (action === "settle" ? options?.accounts : options?.treasuries) ?? [];
  const shown = action === "settle" && find.trim() ? list.filter((a) => a.includes(find.trim()) || a === account) : list;
  const danger = action === "cancel" || !!preview?.manualBy;
  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center bg-black/70 p-4 max-[639px]:p-0" role="dialog" aria-modal="true" aria-label={TITLE[action]} onClick={(e) => { e.stopPropagation(); if (!busy) onClose(); }} dir="rtl">
      <div className="flex max-h-full w-full max-w-[640px] flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl max-[639px]:h-full max-[639px]:rounded-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-cardBorder px-4 py-2">
          <h4 className="min-w-0 flex-1 truncate text-[19px] font-extrabold text-white">{TITLE[action]} — {party}</h4>
          <button type="button" disabled={busy} onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-[16px] text-gray-100">
          {done ? (
            <div className="space-y-3 text-center">
              <p className="text-[20px] font-extrabold text-statusGreen">✅ تم</p>
              <p>الرصيد دلوقتي <b dir="ltr" className="font-numbers text-[22px] text-brandYellow">{cash(done.balance)}</b> ج.م</p>
              <div className="flex flex-wrap justify-center gap-2">{done.docs.map((d) => <a key={d.name} href={d.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-sky-400/50 px-3 py-2 text-[14px] font-bold text-sky-300">↗ {d.name}</a>)}</div>
              <button type="button" onClick={onClose} className={btnMain}>تمام</button>
            </div>
          ) : preview ? (
            <>
              {preview.manualBy && <p role="alert" className="rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-2 font-extrabold text-statusRed">🛑 ده مستند اتعمل يدوي على ERPNext بواسطة {preview.manualBy}</p>}
              <p className="rounded-xl border border-cardBorder bg-background/50 px-3 py-2">الرصيد: <b dir="ltr" className="font-numbers">{cash(preview.balance.before)}</b> ← <b dir="ltr" className="font-numbers text-[20px] text-brandYellow">{cash(preview.balance.after)}</b> ج.م</p>
              {preview.changes.map((c) => <p key={c.label} className="[overflow-wrap:anywhere]"><b className="text-gray-400">{c.label}:</b> {c.before} ← <b className="text-brandOrange">{c.after}</b></p>)}
              <div className="space-y-1.5">
                <div className="text-[14px] font-bold text-gray-400">في ERPNext:</div>
                {preview.docs.map((d, i) => (
                  <div key={i} className={`rounded-xl border px-3 py-2 text-[15px] [overflow-wrap:anywhere] ${d.op === "cancel" ? "border-statusRed/50 bg-statusRed/10" : "border-statusGreen/50 bg-statusGreen/10"}`}>
                    <b>{OP[d.op]}</b> {DEBTOR_DOC[d.doctype] ?? d.doctype} {d.name && (d.url ? <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{d.name}</a> : d.name)}
                    <div className="text-[14px] text-gray-300">{d.text}</div>
                  </div>
                ))}
              </div>
              {preview.accounts.map((a) => <p key={a.account} className="text-[15px]">{shortName(a.account)}: <b dir="ltr" className="font-numbers">{cash(a.before)}</b> ← <b dir="ltr" className="font-numbers">{cash(a.after)}</b></p>)}
              {preview.warnings.map((w) => <p key={w} className="font-bold text-statusAmber">{w}</p>)}
            </>
          ) : (
            <>
              {action === "cancel" && move && <p className="rounded-xl border border-cardBorder bg-background/50 px-3 py-2">{move.name} · {cash(move.debit || move.credit)} ج.م{move.note && ` · ${move.note}`}</p>}
              {action === "settle" && <p>الرصيد كله هيتقفل: <b dir="ltr" className="font-numbers text-brandYellow">{cash(balance)}</b> ج.م</p>}
              {(action === "pay" || action === "give" || action === "edit") && (
                <Row label={action === "pay" ? `المبلغ (الرصيد ${cash(balance)})` : "المبلغ"}>
                  <div className="flex gap-2">
                    <input inputMode="decimal" dir="ltr" value={amount} aria-label="المبلغ" onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, ""))} className={`${field} flex-1 font-numbers text-[20px]`} />
                    {action === "pay" && <button type="button" onClick={() => setAmount(String(balance))} className={btnPlain}>كله</button>}
                  </div>
                </Row>
              )}
              {action !== "cancel" && <Row label="التاريخ"><DateButton value={date} onChange={(d) => d && setDate(d)} title="التاريخ" /></Row>}
              {fresh && (
                <Row label={action === "pay" ? "دخلت فين؟" : action === "give" ? "خرجت منين؟" : "على أنهي حساب؟"}>
                  {action === "settle" && <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="🔎 دوّر على حساب" aria-label="بحث في الحسابات" className={`${field} mb-2 w-full`} />}
                  <select value={account} onChange={(e) => setAccount(e.target.value)} aria-label="الحساب" className={`${field} w-full`}>
                    <option value="">{options ? "اختار…" : "بيحمّل…"}</option>
                    {shown.map((a) => <option key={a} value={a}>{shortName(a)}</option>)}
                  </select>
                </Row>
              )}
              {(action === "pay" || action === "give" || action === "edit") && <Row label="الوصف"><textarea rows={2} value={note} maxLength={300} aria-label="الوصف" onChange={(e) => setNote(e.target.value)} className={`${field} w-full`} /></Row>}
              {(action === "edit" || action === "cancel" || action === "settle") && <Row label="السبب (لازم)"><input value={reason} maxLength={200} aria-label="السبب" onChange={(e) => setReason(e.target.value)} className={`${field} w-full`} /></Row>}
            </>
          )}
          {error && <p role="alert" className="rounded-xl border border-statusRed/60 bg-statusRed/10 px-3 py-2 font-bold text-statusRed">{error}</p>}
        </div>
        {!done && (
          <div className="flex shrink-0 gap-2 border-t border-cardBorder p-3">
            {preview ? (
              <>
                <button type="button" disabled={busy} onClick={confirm} className={`${danger ? btnRed : btnGreen} flex-1`}>{busy ? "⏳ بيتسجل في ERPNext…" : action === "cancel" ? "🗑️ أكّد الإلغاء" : "✅ أكّد"}</button>
                <button type="button" disabled={busy} onClick={() => { setPreview(null); setError(null); }} className={btnPlain}>رجوع</button>
              </>
            ) : (
              <button type="button" disabled={busy || (fresh && !account)} onClick={review} className={`${btnMain} flex-1`}>{busy ? "⏳ بيراجع…" : "مراجعة ←"}</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
