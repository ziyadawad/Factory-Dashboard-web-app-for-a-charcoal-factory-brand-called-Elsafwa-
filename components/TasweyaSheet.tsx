"use client";

// 🧾 التسوية بتاعة المندوب: سطر «🧾 تسوية: X ج.م» على الكارت (زي باقي السطور، الصف كله بيفتح)، وشاشة زي كشف الخزنة: الرصيد
// اللي اتنقل من قبل البداية، كل حاجة اتنقلت بمستندها في ERPNext، واللي اتورّد / رجع. الإجراءات لـ ziyad / hamada بس (والسيرفر
// بيفحص تاني): «⬆️ توريد للخزنة الرئيسية» (تحويل داخلي التسوية ← 1110) و«↩️ رجّعه لخزنة المندوب» (لو كانت فعلا من بيع)
// The rep's تسوية: the «🧾 تسوية: X ج.م» row on the card (like the other rows, the whole row opens it) and a screen like
// the treasury statement: the opening moved in, every moved item with its ERPNext document, and what was deposited /
// returned. Actions for ziyad / hamada only (the server checks again): deposit to the main treasury (Internal Transfer
// تسوية → 1110) and return to the rep's box (when it really was from a sale)
import { useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import type { TasweyaStatement } from "@/lib/rep-tasweya";
import { useIsTreasurer } from "@/lib/share-context";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { Num } from "./SalesCommon";

const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const dmy = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
const load = async (url: string): Promise<TasweyaStatement> => {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as TasweyaStatement;
};

// ===== سطر الكارت - the card row =====
// compact: أصغر درجة — 🧾 والرقم بس (الاسم في التلميح) - the smallest step: 🧾 and the number only (the name in the tooltip)
export function TasweyaBox({ balance, fontSize, numberSize, onDetails, compact = false }: { balance: number | null; fontSize: number; numberSize: number; onDetails: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      data-fit-line
      onClick={(e) => {
        e.stopPropagation();
        onDetails();
      }}
      className="group shrink-0 flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-400/[0.06] px-3 whitespace-nowrap leading-[1.6] text-start cursor-pointer transition-colors hover:border-sky-400/70 hover:bg-sky-400/[0.12] active:scale-[0.99]"
      style={{ fontSize }}
      title="🧾 التسوية: الفلوس القديمة (قبل 22/12) واللي دخلت الخزنة من غير فاتورة تطبيق ولا تحصيل — اضغط للتفاصيل"
    >
      <span className="text-gray-400 font-semibold">{compact ? "🧾" : "🧾 تسوية:"}</span>
      {balance === null ? <span className="text-gray-500">—</span> : <Num value={Math.round(balance)} className="font-numbers font-extrabold text-sky-300" style={{ fontSize: numberSize }} />}
      {!compact && <span className="text-gray-400">ج.م</span>}
      <span aria-hidden className="ms-auto ps-1 shrink-0 font-extrabold text-gray-500 group-hover:text-white">‹</span>
    </button>
  );
}

// ===== الشاشة - the screen =====
type Action = "deposit" | "return";
export function TasweyaSheet({ repId, repName, onClose, onChanged }: { repId: string; repName: string; onClose: () => void; onChanged?: () => void }) {
  const { data, error, mutate, isLoading } = useSWR(`/api/sales/treasuries/tasweya?rep=${encodeURIComponent(repId)}`, load, { revalidateOnFocus: true });
  const canAct = useIsTreasurer();
  const [action, setAction] = useState<Action | null>(null);
  const name = toEnglishDigits(repName);
  const t = data?.totals;
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={`تسوية ${name}`}>
      <div className="w-full max-w-[1100px] max-h-full overflow-hidden rounded-2xl border border-cardBorder bg-card flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-cardBorder p-4">
          <h2 className="flex-1 min-w-0 text-[22px] font-extrabold text-white">🧾 تسوية خزنة {name}</h2>
          {data && (
            <span className="rounded-xl border border-sky-400/40 bg-sky-400/10 px-3 py-1 text-[16px] text-gray-300">
              الرصيد: <b className="font-numbers text-[24px] text-sky-300">{money(data.balance)}</b> ج.م
            </span>
          )}
          {canAct && data?.available && (
            <>
              <button type="button" disabled={!(data.balance > 0)} onClick={() => setAction("deposit")} className="rounded-xl bg-statusGreen px-3 py-2 text-[16px] font-extrabold text-white disabled:opacity-40">
                ⬆️ توريد للخزنة الرئيسية
              </button>
              <button type="button" disabled={!(data.balance > 0)} onClick={() => setAction("return")} className="rounded-xl border border-brandOrange/60 bg-brandOrange/10 px-3 py-2 text-[16px] font-extrabold text-brandOrange disabled:opacity-40">
                ↩️ رجّعه لخزنة المندوب
              </button>
            </>
          )}
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>

        <div className="overflow-y-auto p-4 flex flex-col gap-3">
          {error && <p className="text-[16px] font-bold text-statusRed">{error instanceof Error ? error.message : "حصلت مشكلة"}</p>}
          {isLoading && !data && <p className="text-[16px] text-gray-400">جاري التحميل…</p>}
          {data && !data.available && <p className="text-[16px] text-statusAmber">مفيش حساب تسوية متظبط للمندوب ده</p>}
          {data?.available && t && (
            <>
              <p className="text-[14px] text-gray-400">
                الخزنة بدأت من صفر يوم {data.start ? dmy(data.start) : "—"}: اللي كان فيها قبلها، وأي فلوس دخلت بعدها من غير فاتورة تطبيق ولا تحصيل، اتنقلت هنا. التوريد من فلوس قديمة اتحسب على التسوية (عشان الخزنة متنزلش تحت الصفر بسبب فلوس قديمة).
              </p>
              <div className="flex flex-wrap gap-2 text-[15px]">
                {[
                  ["📦 رصيد قبل البداية", t.opening],
                  ["🔀 اتنقل بعد البداية", t.moved],
                  ["⬆️ اتورّد من القديم (مع توريد الخزنة)", t.oldOut],
                  ["⬆️ توريد من التسوية", t.deposit],
                  ["↩️ رجع لخزنة المندوب", t.ret],
                ]
                  .filter(([, v]) => Math.abs(v as number) > 0.004)
                  .map(([label, v]) => (
                    <span key={label as string} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-1 text-gray-300">
                      {label}: <b className={`font-numbers ${(v as number) >= 0 ? "text-statusGreen" : "text-statusAmber"}`}>{money(v as number)}</b>
                    </span>
                  ))}
              </div>
              {data.entries.length === 0 ? (
                <p className="text-[16px] text-gray-400">مفيش حركات في التسوية</p>
              ) : (
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="text-gray-400 border-b border-cardBorder text-start">
                      <th className="py-2 px-2 text-start font-semibold">التاريخ</th>
                      <th className="py-2 px-2 text-start font-semibold">الحركة</th>
                      <th className="py-2 px-2 text-start font-semibold">المستند الأصلي</th>
                      <th className="py-2 px-2 text-start font-semibold">قيد / تحويل</th>
                      <th className="py-2 px-2 text-end font-semibold">المبلغ</th>
                      <th className="py-2 px-2 text-end font-semibold">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.entries.map((e) => (
                      <tr key={`${e.je.name}|${e.enteredAt}|${e.title}`} className="border-b border-cardBorder/60 align-top">
                        <td className="py-2 px-2 whitespace-nowrap text-gray-300 font-numbers">{dmy(e.date)}</td>
                        <td className="py-2 px-2">
                          <div className="font-bold text-white">{e.title}</div>
                          {e.note && <div className="text-[13px] text-gray-500">{e.note}</div>}
                          {e.items && e.items.length > 0 && (
                            <ul className="mt-1 flex flex-col gap-0.5 text-[13px] text-gray-300">
                              {e.items.map((it) => (
                                <li key={it.pe} className="flex flex-wrap gap-x-2">
                                  {it.invoice && <span dir="ltr" className="font-numbers text-gray-400">{it.invoice}</span>}
                                  <span>{it.party}</span>
                                  {it.peUrl ? (
                                    <a href={it.peUrl} target="_blank" rel="noreferrer" dir="ltr" className="font-numbers text-sky-300 hover:underline">{it.pe}</a>
                                  ) : (
                                    <span dir="ltr" className="font-numbers">{it.pe}</span>
                                  )}
                                  <b className="font-numbers">{money(Math.abs(it.amount))}</b>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="text-[12px] text-gray-600">
                            {e.by} · {e.enteredAt.slice(5).replace("-", "/")}
                          </div>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap" dir="ltr">
                          {e.doc ? (
                            e.doc.url ? (
                              <a href={e.doc.url} target="_blank" rel="noreferrer" className="text-sky-300 underline-offset-2 hover:underline">
                                {e.doc.name}
                              </a>
                            ) : (
                              e.doc.name
                            )
                          ) : (
                            <span className="text-gray-600">—</span>
                          )}
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap" dir="ltr">
                          {e.je.url ? (
                            <a href={e.je.url} target="_blank" rel="noreferrer" className="text-gray-300 underline-offset-2 hover:underline">
                              {e.je.name}
                            </a>
                          ) : (
                            e.je.name
                          )}
                        </td>
                        <td className={`py-2 px-2 text-end font-numbers font-extrabold whitespace-nowrap ${e.amount >= 0 ? "text-statusGreen" : "text-statusAmber"}`}>
                          {e.amount >= 0 ? "+" : "−"}
                          {money(Math.abs(e.amount))}
                        </td>
                        <td className="py-2 px-2 text-end font-numbers text-gray-200 whitespace-nowrap">{money(e.balanceAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      </div>
      {action && data && (
        <TasweyaActionSheet
          repId={repId}
          repName={name}
          action={action}
          balance={data.balance}
          start={data.start}
          // 🔘 مبلغ كل سطر في التسوية (اختصار) - each تسوية line's amount (a shortcut)
          chips={data.entries.filter((e) => e.amount > 0 && e.kind !== "return").map((e) => ({ label: e.title.replace(/^\S+\s/, ""), amount: e.amount }))}
          onClose={() => setAction(null)}
          onDone={() => {
            mutate();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

const cairoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
function TasweyaActionSheet({ repId, repName, action, balance, start, chips, onClose, onDone }: { repId: string; repName: string; action: Action; balance: number; start: string | null; chips: { label: string; amount: number }[]; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(balance > 0 ? String(balance) : "");
  const [date, setDate] = useState(cairoToday);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");
  const [key] = useState(newKey); // نفس المفتاح لحد ما يتقفل: الضغطتين = مستند واحد - same key until closed: two clicks = one document
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ doc: string; amount: number } | null>(null);
  const value = Number(amount);
  const over = value > balance + 0.005;
  const deposit = action === "deposit";
  const go = async () => {
    if (lock.current || !(value > 0) || over) return;
    // ✋ تأكيد قبل التسجيل - a confirm before posting
    if (!confirm) return setConfirm(true);
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sales/treasuries/tasweya", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rep: repId, action, amount: value, note, key, date }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setDone({ doc: String(json.doc ?? ""), amount: value });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/60 p-6" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-[520px] rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <h3 className="flex-1 text-[21px] font-extrabold text-white">{deposit ? "⬆️ توريد من التسوية للخزنة الرئيسية" : "↩️ رجّعه لخزنة المندوب"} — {repName}</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={20} />
          </button>
        </div>
        {done ? (
          <div className="flex flex-col gap-3">
            <p className="text-[20px] font-extrabold text-statusGreen">✅ اتسجل: {money(done.amount)} ج.م</p>
            <p className="text-[16px] text-gray-300" dir="ltr">
              {done.doc}
            </p>
            <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder py-2 text-[17px] font-bold text-gray-200">
              تمام
            </button>
          </div>
        ) : (
          <>
            <p className="text-[16px] text-gray-300">
              رصيد التسوية: <b className="font-numbers text-[20px] text-sky-300">{money(balance)}</b> ج.م
            </p>
            <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
              <span className="text-[16px] text-gray-400">المبلغ</span>
              <input
                autoFocus
                value={amount}
                onChange={(e) => (setConfirm(false), setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 10)))}
                inputMode="decimal"
                dir="ltr"
                aria-label="المبلغ"
                className="min-w-0 flex-1 bg-transparent py-2 font-numbers text-[26px] font-extrabold text-white outline-none"
              />
              <span className="text-gray-400">ج.م</span>
            </label>
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {[{ label: "الكل", amount: balance }, ...chips].map((c, i) => (
                  <button key={i} type="button" onClick={() => (setAmount(String(c.amount)), setConfirm(false))} className={`rounded-full border px-3 py-1 text-[14px] font-bold ${Number(amount) === c.amount ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}>
                    {c.label} · <span className="font-numbers">{money(c.amount)}</span>
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-[16px] text-gray-300">
              📅 التاريخ
              <input type="date" value={date} min={start ?? undefined} max={cairoToday()} onChange={(e) => (setDate(e.target.value), setConfirm(false))} className="rounded-xl border border-cardBorder bg-background/70 px-3 py-1.5 font-numbers text-white" />
            </label>
            {over && <p className="rounded-lg bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">المبلغ أكبر من رصيد التسوية</p>}
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 160))} placeholder={deposit ? "ملاحظة (اختياري)" : "ليه بيرجع؟ (مثلا: كانت من فاتورة بيع)"} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[16px] text-white outline-none focus:border-brandOrange" />
            <p className="text-[13px] text-gray-500">
              {deposit ? "بيتعمل Payment Entry واحد (Internal Transfer) من حساب التسوية للخزينة الرئيسية 1110" : "بيتعمل قيد يومية واحد: من حساب التسوية لخزنة المندوب (الفلوس دي هتبان في كشف خزنته)"} — وبيتسجل في سجل العمليات
            </p>
            {error && <p className="text-[15px] font-bold text-statusRed">{error}</p>}
            <button type="button" disabled={busy || !(value > 0) || over} onClick={go} className={`max-[639px]:sticky max-[639px]:bottom-2 max-[639px]:z-10 max-[639px]:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] rounded-xl py-3 text-[19px] font-extrabold text-white disabled:opacity-50 ${deposit ? "bg-statusGreen" : "bg-brandOrange"}`}>
              {busy ? "بيتسجل…" : confirm ? `✅ متأكد؟ ${deposit ? "ورّد" : "رجّع"} ${money(value)} ج.م يوم ${date.split("-").reverse().join("/")}` : `${deposit ? "⬆️ ورّد" : "↩️ رجّع"} ${value > 0 ? money(value) : ""} ج.م`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
