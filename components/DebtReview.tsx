"use client";

// ⚠️ مديونيات مش في الكشف: عملاء المندوب اللي عليهم (أو ليهم) رصيد ومش مكتوبين في كشف المديونية الورق. كل سطر: ✏️ تعديل المديونية
// (المبلغ الصح في آخر يوم مختار ← قيد بتاريخه) / 0️⃣ تصفير / ✅ تمام زي ما هي. لما كلهم يتراجعوا الزرار بيختفي. مستخدمين ALL بس
// Debts not on the sheet: the rep's customers with a balance who are not on the paper debt sheet. Per line: set the right
// debt (as of the end of a picked day → a JE on that day) / zero it / fine as it is. Once all are handled the button is gone.
// "ALL" users only
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import { DateButton } from "./DatePick";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import type { DebtReviewDoc, DebtReviewLine, DebtReviewPreview } from "@/lib/debt-review-types";

export const DEBT_REVIEW = "/api/sales/debt-review";
const SHEET_DATE = dashboardConfig.sales.debtSheetDate;
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const dmy = (d: string) => `${dm(d)}/${d.slice(0, 4)}`;
const newKey = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

async function call<T>(body?: Record<string, unknown>, query = ""): Promise<T> {
  const res = await fetch(DEBT_REVIEW + query, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

// الزرار على كارت المندوب - the button on the rep's card
export function DebtReviewButton({ count, fontSize, short = false, onOpen }: { count: number; fontSize: number; short?: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-fit-line
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="shrink-0 flex items-center gap-1.5 rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 max-[1023px]:min-h-[44px] whitespace-nowrap font-bold leading-[1.6] text-statusAmber transition-colors hover:bg-statusAmber/20"
      style={{ fontSize }}
      title={`⚠️ مديونيات مش في الكشف (${count}): عملاء عليهم أو ليهم رصيد ومش مكتوبين في كشف ${dm(SHEET_DATE)} — اضغط للمراجعة`}
    >
      <span>
        ⚠️ {short ? "مش في الكشف" : "مديونيات مش في الكشف"} (<span className="font-numbers">{count}</span>)
      </span>
      <span aria-hidden className="ms-auto ps-1 font-extrabold">‹</span>
    </button>
  );
}

const amountText = (n: number) => (n < 0 ? `ليه ${money(-n)}` : money(n));
function DocCell({ doc }: { doc: DebtReviewDoc | null }) {
  if (!doc) return <span className="text-gray-500">—</span>;
  return (
    <a href={doc.url} target="_blank" rel="noreferrer" className="whitespace-nowrap font-numbers text-gray-200 underline decoration-dotted underline-offset-4 hover:text-white" title={doc.name}>
      {dmy(doc.date)} · {money(doc.amount)}
    </a>
  );
}

export function DebtReviewSheet({ repId, repName, onClose, onChanged }: { repId: string; repName: string; onClose: () => void; onChanged: () => void }) {
  const { data, error, mutate } = useSWR(`${DEBT_REVIEW}?rep=${encodeURIComponent(repId)}`, () => call<{ lines: DebtReviewLine[] }>(undefined, `?rep=${encodeURIComponent(repId)}`), { revalidateOnFocus: false });
  const [act, setAct] = useState<{ line: DebtReviewLine; mode: "set" | "zero" | "ok" } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    // Esc بيقفل الشباك اللي فوق بس - Esc closes the top layer only
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (actRef.current ? setAct(null) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const lines = data?.lines;
  const btn = "min-h-[36px] max-[1023px]:min-h-[44px] rounded-lg border px-2.5 text-[14px] font-bold whitespace-nowrap max-[1023px]:flex-auto";
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-4 max-[639px]:p-2" onClick={onClose} role="dialog" aria-modal="true" aria-label="مديونيات مش في الكشف">
      <div className="flex max-h-full w-full max-w-[1100px] flex-col gap-3 overflow-hidden rounded-2xl border border-cardBorder bg-card p-4 max-[639px]:p-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3">
          <h2 className="min-w-0 flex-1 text-[22px] font-extrabold text-white max-[639px]:text-[18px]">
            ⚠️ مديونيات مش في الكشف — {toEnglishDigits(repName)} {lines && <span className="font-numbers">({lines.length})</span>}
          </h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="flex h-11 w-11 items-center justify-center rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        <p className="shrink-0 text-[14px] text-gray-400">عملاء كان عليهم (أو ليهم) رصيد آخر يوم {dm(SHEET_DATE)} ومش مكتوبين في الكشف. راجع كل سطر، ولما يخلصوا الزرار بيختفي.</p>
        {done && <p className="shrink-0 font-bold text-statusGreen">{toEnglishDigits(done)}</p>}
        {error && <p className="font-bold text-statusRed">{(error as Error).message}</p>}
        {!lines && !error && <p className="py-8 text-center text-gray-400">بيحمّل…</p>}
        {lines?.length === 0 && <p className="py-8 text-center text-[18px] font-bold text-statusGreen">✅ كله اتراجع</p>}
        {!!lines?.length && (
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            {lines.map((l) => (
              <div key={l.customer} data-debt-line className="grid grid-cols-[minmax(0,1.3fr)_130px_minmax(0,1.6fr)_auto] items-center gap-x-4 gap-y-2 rounded-xl border border-cardBorder bg-background/60 p-3 max-[1023px]:grid-cols-[minmax(0,1fr)_auto]">
                <p className="min-w-0 break-words text-[17px] font-bold text-white">{toEnglishDigits(l.customer)}</p>
                <p className={`whitespace-nowrap font-numbers text-[20px] font-extrabold ${l.debt < 0 ? "text-statusGreen" : "text-brandOrange"}`} title={`آخر يوم ${dm(SHEET_DATE)}: ${amountText(l.debtAtSheet)}`}>
                  {amountText(l.debt)}
                </p>
                <div className="flex min-w-0 flex-col gap-0.5 text-[14px] text-gray-400 max-[1023px]:col-span-2">
                  <span>
                    آخر فاتورة: <DocCell doc={l.lastInvoice} />
                  </span>
                  <span>
                    آخر دفعة: <DocCell doc={l.lastPayment} />
                  </span>
                </div>
                <div className="flex gap-2 max-[1023px]:col-span-2 max-[639px]:flex-wrap">
                  <button type="button" onClick={() => setAct({ line: l, mode: "set" })} className={`${btn} border-sky-400/50 text-sky-200 hover:bg-sky-400/10`}>
                    ✏️ تعديل المديونية
                  </button>
                  <button type="button" onClick={() => setAct({ line: l, mode: "zero" })} className={`${btn} border-statusAmber/50 text-statusAmber hover:bg-statusAmber/10`}>
                    0️⃣ تصفير
                  </button>
                  <button type="button" onClick={() => setAct({ line: l, mode: "ok" })} className={`${btn} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                    ✅ تمام زي ما هي
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {act && (
        <ActDialog
          key={`${act.line.customer}|${act.mode}`}
          repId={repId}
          line={act.line}
          mode={act.mode}
          onClose={() => setAct(null)}
          onDone={(text) => {
            setAct(null);
            setDone(text);
            void mutate();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function ActDialog({ repId, line, mode, onClose, onDone }: { repId: string; line: DebtReviewLine; mode: "set" | "zero" | "ok"; onClose: () => void; onDone: (text: string) => void }) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(SHEET_DATE);
  const [preview, setPreview] = useState<DebtReviewPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey()); // الإعادة بنفس المفتاح = نفس القيد - a retry with the same key = the same JE
  const seq = useRef(0);
  const base = { rep: repId, customer: line.customer, ...(mode === "set" ? { amount: Number(amount), date } : {}) };
  const ready = mode !== "set" || (amount !== "" && Number.isFinite(Number(amount)));
  // المعاينة لوحدها بعد ما الكتابة تقف - the preview loads by itself once typing stops
  useEffect(() => {
    setPreview(null);
    setError(null);
    if (mode === "ok" || !ready) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      call<{ preview: DebtReviewPreview }>({ action: "preview", mode, ...base })
        .then((r) => mine === seq.current && setPreview(r.preview))
        .catch((e) => mine === seq.current && setError(e.message));
    }, mode === "zero" ? 0 : 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, date, mode]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await call<{ edit: { summary: string } }>({ action: mode, key: key.current, ...base });
      onDone(r.edit.summary);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const title = mode === "set" ? "✏️ تعديل المديونية" : mode === "zero" ? "0️⃣ تصفير المديونية" : "✅ تمام زي ما هي";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={(e) => (e.stopPropagation(), !busy && onClose())} role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-full w-full max-w-[520px] flex-col gap-3 overflow-y-auto rounded-2xl border border-cardBorder bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[20px] font-extrabold text-white">{title}</h3>
        <p className="text-[16px] text-gray-300">
          {toEnglishDigits(line.customer)} — دلوقتي <b className="font-numbers text-white">{amountText(line.debt)}</b> ج.م
        </p>
        {mode === "set" && (
          <>
            <label className="flex flex-col gap-1 text-[14px] text-gray-400">
              المديونية الصح
              <input autoFocus value={amount} onChange={(e) => setAmount(toEnglishDigits(e.target.value).replace(/[^\d.]/g, ""))} inputMode="decimal" dir="ltr" className="h-12 rounded-xl border border-cardBorder bg-background px-3 font-numbers text-[20px] font-extrabold text-white outline-none focus:border-sky-400" />
            </label>
            <div className="flex flex-col gap-1 text-[14px] text-gray-400">
              في آخر يوم (القيد بيتسجل بالتاريخ ده)
              <DateButton value={date} onChange={(d) => d && setDate(d)} title="تاريخ المديونية" />
            </div>
          </>
        )}
        {mode === "ok" && <p className="text-[15px] text-gray-300">مفيش أي قيد هيتسجل — السطر بس بيتشال من القايمة.</p>}
        {preview && (
          <div className="flex flex-col gap-1 rounded-xl border border-sky-400/40 bg-sky-400/[0.05] p-3 text-[15px] text-gray-300">
            <p>
              رصيده آخر يوم {dm(preview.date)}: <b className="font-numbers text-white">{amountText(preview.before)}</b> ← <b className="font-numbers text-white">{money(preview.amount)}</b>
            </p>
            <p>
              {preview.diff === 0 ? "مفيش فرق — مش هيتسجل قيد" : preview.diff < 0 ? "هتنقص " : "هتزيد "}
              {preview.diff !== 0 && <b className="font-numbers text-white">{money(Math.abs(preview.diff))}</b>}
            </p>
            <p>
              مديونيته النهارده هتبقى: <b className="font-numbers text-[18px] text-brandOrange">{amountText(preview.after)}</b> ج.م
            </p>
          </div>
        )}
        {error && <p className="font-bold text-statusRed">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={busy || (mode !== "ok" && !preview)} onClick={save} className="h-12 flex-1 rounded-xl bg-statusGreen text-[17px] font-extrabold text-black disabled:opacity-50">
            {busy ? "بيتسجل…" : "✅ تأكيد"}
          </button>
          <button type="button" disabled={busy} onClick={onClose} className="h-12 rounded-xl border border-cardBorder px-5 text-[16px] font-bold text-gray-300">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
