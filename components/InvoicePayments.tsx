"use client";

// 💳 طريقة الدفع في تفاصيل فاتورة البيع: كل سطر دفع (الطريقة + المحفظة ورقمها، المبلغ، الوقت، الـ Payment Entry، الحساب)،
// التحويل الآجل، الآجل، الخصم، وسجل التغييرات. ✏️ تغيير طريقة الدفع للدخول الرئيسي بس (مش لينكات المشاركة ولا تطبيق المناديب):
// معاينة باللي هيتسجل بالظبط وبعدين Payment Entry واحد Internal Transfer
// The payment box in a sales invoice's details: each line (method + wallet and number, amount, time, the Payment Entry, the
// account), the later transfer, the credit part, the discount, and the change history. Changing the method is main-login
// only (not share links, not the rep app): a preview of exactly what will be posted, then ONE Internal Transfer
import { useRef, useState } from "react";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";
import type { InvoicePayments as Data, PayLine, PayTargetOption } from "@/lib/invoice-payments";
import { useShareScope } from "@/lib/share-context";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";

const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const day = (d: string) => (d ? `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}` : "");
const cairoDate = (iso: string) => new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
const ICON: Record<PayLine["kind"], string> = { cash: "💵", vodafone: "📱", instapay: "🏦", other: "💳" };

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
};

// ===== العرض (الداشبورد وتطبيق المناديب) - the view (dashboard and the rep app) =====
export function PaymentLines({ data, compact = false, onChange, onCollect }: { data: Data; compact?: boolean; onChange?: (line: PayLine) => void; onCollect?: () => void }) {
  const text = compact ? "text-[14px]" : "text-[0.95em]";
  return (
    <div className={`flex flex-col gap-2 ${text}`}>
      {data.lines.length === 0 && !data.transfer && data.credit <= 0 && <p className="text-gray-500">مفيش دفع على الفاتورة</p>}
      {data.lines.map((l) => (
        <div key={l.id} className={`rounded-xl border px-3 py-2 ${l.changed ? "border-sky-400/50 bg-sky-400/[0.06]" : "border-cardBorder bg-background/60"}`}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-extrabold text-white">
              {ICON[l.kind]} {l.method}
              {l.target && <span className="text-gray-200"> — {toEnglishDigits(l.target)}</span>}
            </span>
            {l.numbers.length > 0 && (
              <span dir="ltr" className="font-numbers text-[0.9em] text-gray-300">
                {l.numbers.join(" · ")}
              </span>
            )}
            {l.viaTransfer && <span className="rounded-full bg-statusGreen/15 px-2 text-[0.85em] font-bold text-statusGreen">✅ تحويل آجل اتأكد</span>}
            <span className="ms-auto font-numbers text-[1.15em] font-extrabold text-statusGreen">{money(l.amount)}</span>
            <span className="text-gray-400">ج.م</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.85em] text-gray-400">
            <span dir="ltr" className="font-numbers">
              {day(l.date)} {l.time ? formatTime12(l.time) : ""}
            </span>
            <span>
              الحساب: <span className="text-gray-200">{toEnglishDigits(l.accountLabel)}</span>
            </span>
            {l.pe &&
              (l.peUrl && !compact ? (
                <a href={l.peUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-brandOrange hover:underline">
                  <span dir="ltr" className="font-numbers">{l.pe}</span> <ExternalLink size={14} /> افتح في ERPNext
                </a>
              ) : (
                <span dir="ltr" className="font-numbers">{l.pe}</span>
              ))}
            {onChange && l.changeable && (
              <button type="button" onClick={() => onChange(l)} className="ms-auto rounded-full border border-brandOrange/50 px-3 font-bold text-brandOrange hover:bg-brandOrange/10">
                ✏️ تغيير طريقة الدفع
              </button>
            )}
          </div>
          {l.changed && (
            <p className="mt-1 text-[0.85em] font-semibold text-sky-300">
              ✏️ اتغيرت بواسطة الإدارة {cairoDate(l.changed.at)} — كانت: {toEnglishDigits(l.changed.from)}
            </p>
          )}
        </div>
      ))}
      {data.transfer && data.transfer.left > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-statusAmber/50 bg-statusAmber/[0.06] px-3 py-2">
          <span className="font-extrabold text-statusAmber">⏳ تحويل آجل {data.transfer.status === "submitted_by_rep" ? "— المندوب قال وصل، مستني التأكيد" : "— مستني"}</span>
          {data.transfer.method && <span className="text-gray-300">{toEnglishDigits(data.transfer.method)}</span>}
          <span className="ms-auto font-numbers text-[1.15em] font-extrabold text-statusAmber">{money(data.transfer.left)}</span>
          <span className="text-gray-400">ج.م</span>
        </div>
      )}
      {data.credit > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 rounded-xl border border-statusRed/40 bg-statusRed/[0.05] px-3 py-2">
          <span className="font-extrabold text-statusRed">📒 آجل:</span>
          <span className="font-numbers text-[1.15em] font-extrabold text-statusRed">{money(data.credit)}</span>
          <span className="text-gray-400">ج.م</span>
          {onCollect && (
            <button type="button" onClick={onCollect} className="ms-auto rounded-full border border-statusGreen/50 px-3 font-bold text-statusGreen hover:bg-statusGreen/10">
              💵 اعمل تحصيل
            </button>
          )}
        </div>
      )}
      {data.discount > 0 && (
        <div className="flex items-baseline gap-x-3 rounded-xl border border-sky-400/40 bg-sky-400/[0.05] px-3 py-2">
          <span className="font-extrabold text-sky-300">🏷️ خصم:</span>
          <span className="font-numbers text-[1.15em] font-extrabold text-sky-300">{money(data.discount)}</span>
          <span className="text-gray-400">ج.م{data.discountPercent > 0 ? ` (${data.discountPercent}%)` : ""}</span>
        </div>
      )}
      {data.changes.length > 0 && (
        <details className="rounded-xl border border-cardBorder bg-background/40 px-3 py-2">
          <summary className="cursor-pointer font-bold text-gray-300">✏️ سجل تغيير طريقة الدفع ({data.changes.length})</summary>
          <ul className="mt-2 flex flex-col gap-1.5 text-[0.9em]">
            {data.changes.map((c) => (
              <li key={c.id} className="flex flex-wrap gap-x-3 text-gray-300">
                <span className="text-gray-500">{cairoDate(c.at)}</span>
                <span>
                  {toEnglishDigits(c.fromLabel)} ← <b className="text-white">{toEnglishDigits(c.toLabel)}</b>
                </span>
                <span className="font-numbers font-bold">{money(c.amount)}</span>
                <span className={c.status === "done" ? "text-statusGreen" : c.status === "posting" ? "text-statusAmber" : "text-statusRed"}>
                  {c.status === "done" ? "✅" : c.status === "posting" ? "⏳ بيتسجل" : `⚠ ما اتعملش${c.error ? `: ${c.error}` : ""}`}
                </span>
                {c.pe && (c.peUrl && !compact ? <a href={c.peUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-numbers text-brandOrange hover:underline">{c.pe} ↗</a> : <span dir="ltr" className="font-numbers">{c.pe}</span>)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type Preview = { invoice: string; amount: number; fromAccount: string; fromLabel: string; toAccount: string; toLabel: string; oldLabel: string; remarks: string };
async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/sales/invoice-payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

// ===== ✏️ تغيير طريقة الدفع - the change form =====
function ChangeForm({ data, line, onClose, onDone }: { data: Data; line: PayLine; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(line.amount));
  const [pick, setPick] = useState<string>(""); // `${kind}|${id}` أو "credit"
  const [source, setSource] = useState<"main" | "line">("main");
  const [key] = useState(newKey);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const options = data.targets.filter((t) => t.account !== line.account);
  const value = Number(amount);
  const chosen: PayTargetOption | undefined = options.find((t) => `${t.kind}|${t.id}` === pick);
  const body = () => ({ invoice: data.invoice, line: line.id, amount: value, to: chosen?.kind, target: chosen?.id, ...(line.settled ? { source } : {}), key });
  const act = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const groups: [string, PayTargetOption[]][] = [
    ["💵 نقدي", options.filter((t) => t.kind === "cash")],
    ["📱 فودافون كاش", options.filter((t) => t.kind === "vodafone")],
    ["🏦 انستاباي", options.filter((t) => t.kind === "instapay")],
  ];
  return (
    <div className="fixed inset-0 below-hdr z-[70] flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="تغيير طريقة الدفع">
      <div className="w-full max-w-[720px] max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-3 text-[16px]" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[21px] font-extrabold text-white">✏️ تغيير طريقة الدفع — <span dir="ltr" className="font-numbers">{data.invoice}</span></h3>
        <p className="text-gray-300">
          السطر: <b className="text-white">{ICON[line.kind]} {line.method}{line.target ? ` — ${toEnglishDigits(line.target)}` : ""}</b> · <span className="font-numbers font-bold">{money(line.amount)}</span> ج.م
        </p>
        {preview ? (
          <>
            <div className="rounded-xl border border-brandOrange/50 bg-brandOrange/[0.06] p-4 flex flex-col gap-2">
              <p className="font-extrabold text-brandOrange">هيتسجل في ERPNext بالظبط:</p>
              <p>Payment Entry واحد — <b>Internal Transfer</b> (معتمد)</p>
              <p>
                المبلغ: <b className="font-numbers text-[22px] text-white">{money(preview.amount)}</b> ج.م
              </p>
              <p>
                من حساب: <b className="text-statusRed">{toEnglishDigits(preview.fromAccount)}</b>
              </p>
              <p>
                إلى حساب: <b className="text-statusGreen">{toEnglishDigits(preview.toAccount)}</b>
              </p>
              <p className="text-gray-300">
                البيان: <span className="text-white">{toEnglishDigits(preview.remarks)}</span>
              </p>
              <p className="text-[14px] text-gray-400">من بعدها الفاتورة والتقرير اليومي وخزنة المندوب وصفحة المحافظ هيعرضوا الطريقة الجديدة. مفيش إلغاء ولا تعديل لأي حاجة قديمة.</p>
            </div>
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await post({ action: "change", ...body() });
                    onDone();
                  })
                }
                className="flex-1 rounded-xl bg-statusGreen py-3 text-[18px] font-extrabold text-white disabled:opacity-50"
              >
                {busy ? "بيتسجل…" : "✅ أكّد وسجّل"}
              </button>
              <button type="button" disabled={busy} onClick={() => setPreview(null)} className="rounded-xl border border-cardBorder px-5 font-bold text-gray-300">
                رجوع
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
              <span className="text-gray-400">المبلغ</span>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 10))}
                inputMode="decimal"
                dir="ltr"
                aria-label="المبلغ"
                className="min-w-0 flex-1 bg-transparent py-2 font-numbers text-[22px] font-extrabold text-white outline-none"
              />
              <span className="text-gray-400">ج.م من {money(line.amount)}</span>
            </label>
            {value > 0 && value < line.amount && <p className="text-[14px] text-sky-300">جزء من السطر: هيفضل {money(line.amount - value)} ج.م على الطريقة القديمة</p>}
            <p className="font-bold text-gray-300">الطريقة الجديدة:</p>
            <div className="flex flex-col gap-2">
              {groups.map(([title, list]) =>
                list.length ? (
                  <div key={title} className="flex flex-wrap items-center gap-2">
                    <span className="w-[120px] shrink-0 text-gray-400">{title}</span>
                    {list.map((t) => (
                      <button
                        key={`${t.kind}|${t.id}`}
                        type="button"
                        onClick={() => setPick(`${t.kind}|${t.id}`)}
                        className={`rounded-xl border px-3 py-1.5 text-start ${pick === `${t.kind}|${t.id}` ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-200 hover:border-gray-500"}`}
                      >
                        <span className="font-bold">{toEnglishDigits(t.label.replace(/^[^—]+—\s*/, ""))}</span>
                        {t.numbers.length > 0 && (
                          <span dir="ltr" className="block font-numbers text-[13px] text-gray-400">
                            {t.numbers.join(" · ")}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ) : null
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-[120px] shrink-0 text-gray-400">📒 آجل</span>
                <button type="button" onClick={() => setPick("credit")} className={`rounded-xl border px-3 py-1.5 ${pick === "credit" ? "border-statusRed bg-statusRed/10 text-statusRed" : "border-cardBorder bg-background/60 text-gray-500"}`}>
                  آجل
                </button>
              </div>
            </div>
            {pick === "credit" && <p className="rounded-lg bg-statusRed/10 px-3 py-2 font-bold text-statusRed">مدفوع ← آجل: ده محتاج يتعمل من ERPNext</p>}
            {line.settled && (
              <div className="rounded-xl border border-statusAmber/50 bg-statusAmber/[0.06] p-3 flex flex-col gap-2">
                <p className="font-bold text-statusAmber">نقدية المندوب اتصفّت للخزينة الرئيسية بعد الدفعة دي. الفلوس تتسحب منين؟</p>
                {(
                  [
                    ["main", `الخزينة الرئيسية (افتراضي) — ${toEnglishDigits(data.main.account ?? "")}`],
                    ["line", `${toEnglishDigits(line.target ?? "")} — ${toEnglishDigits(line.account ?? "")}`],
                  ] as const
                ).map(([v, label]) => (
                  <label key={v} className="flex items-center gap-2 text-gray-200">
                    <input type="radio" name="source" checked={source === v} onChange={() => setSource(v)} />
                    {label}
                  </label>
                ))}
              </div>
            )}
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !chosen || !(value > 0) || value > line.amount + 0.004}
                onClick={() => act(async () => setPreview((await post({ action: "preview", ...body() })).preview))}
                className="flex-1 rounded-xl bg-brandOrange py-3 text-[18px] font-extrabold text-white disabled:opacity-50"
              >
                {busy ? "…" : "راجع اللي هيتسجل"}
              </button>
              <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder px-5 font-bold text-gray-300">
                إلغاء
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ===== الصندوق في تفاصيل الفاتورة (الداشبورد) - the box in the invoice details (dashboard) =====
export default function InvoicePaymentsBox({ invoice }: { invoice: string }) {
  const share = useShareScope();
  const { data, error, mutate } = useSWR<Data>(`/api/sales/invoice-payments?name=${encodeURIComponent(invoice)}`, fetcher, { revalidateOnFocus: false });
  const [editing, setEditing] = useState<PayLine | null>(null);
  const [collectHint, setCollectHint] = useState(false);
  const canChange = !share && !!data && !data.isReturn && !data.cancelled && data.targets.length > 0;
  return (
    <div className="rounded-xl border border-cardBorder p-3 flex flex-col gap-2">
      <h3 className="font-bold text-white">💳 طريقة الدفع</h3>
      {!data ? (
        <p className="text-gray-500">{error ? `مش قادر أجيب طريقة الدفع — ${error.message}` : "جاري التحميل..."}</p>
      ) : (
        <PaymentLines data={data} onChange={canChange ? setEditing : undefined} onCollect={!share && data.rep ? () => setCollectHint((v) => !v) : undefined} />
      )}
      {collectHint && data?.rep && (
        <p className="rounded-lg bg-statusGreen/10 px-3 py-2 text-statusGreen">
          💵 التحصيل بيتعمل من {data.rep.factory ? "تطبيق المصنع" : `تطبيق المندوب ${toEnglishDigits(data.rep.name)}`}: تبويب «💵 تحصيل» ← العميل «{toEnglishDigits(data.customer)}». بيتعمل Payment Entry على أقدم فواتيره. آجل ← مدفوع مش بيتعمل من هنا.
        </p>
      )}
      {editing && data && (
        <ChangeForm
          data={data}
          line={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            mutate();
          }}
        />
      )}
    </div>
  );
}
