"use client";

// 💳 طريقة الدفع + ✏️ تعديل الفاتورة في تفاصيل فاتورة البيع (الداشبورد وتطبيق المناديب).
// العرض: كل سطر دفع (الطريقة + المحفظة ورقمها، المبلغ، الوقت، المستند، الحساب)، التحويل الآجل، الآجل، الخصم، المرتجع،
// وسجل التعديلات. التعديل (الدخول الرئيسي: أي فاتورة؛ المندوب: فواتيره لحد editDays؛ لينك المشاركة: لأ): الخصم ↑↓، مرتجع،
// تغيير طريقة الدفع، مدفوع ← آجل، آجل ← مدفوع. كله: الفورم ← معاينة (قبل ← بعد واللي هيتسجل بالظبط) ← تأكيد = مستند تصحيح واحد
// The payment box + invoice editing in a sales invoice's details (dashboard and rep app). Editing (main login: any
// invoice; a rep: his own up to editDays; share links: no): discount up/down, return, method change, paid → credit,
// credit → paid. Always: the form → a preview (before → after and exactly what will be posted) → confirm = ONE correcting document
import { useRef, useState, type ReactNode } from "react";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";
import type { InvoicePayments as Data, PayLine, PayTargetOption } from "@/lib/invoice-payments";
import type { EditPlan } from "@/lib/invoice-edits";
import type { EditTotals } from "@/lib/invoice-edit-store";
import { useCanMoney, useCanMoveDates } from "@/lib/share-context";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";
import { AmendDialog, dashboardAmend, DeleteDialog } from "./InvoiceAmend";
import { DateMoveButton } from "./DateMoveDialog";
import { ReceiptPrintButton } from "./ReceiptPrint";
import { cairoToday } from "@/lib/cairo-day";

const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const day = (d: string) => (d ? `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}` : "");
const cairoDate = (iso: string) => new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);
const ICON: Record<PayLine["kind"], string> = { cash: "💵", vodafone: "📱", instapay: "🏦", other: "💳" };
const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 10);

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
};
// بيبعت للـ API الصح (الداشبورد / تطبيق المناديب) - posts to the right API (dashboard / rep app)
export type EditSender = (body: Record<string, unknown>) => Promise<{ preview?: EditPlan }>;
export const dashboardSender: EditSender = async (body) => {
  const res = await fetch("/api/sales/invoice-edits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
};

export type EditHandlers = {
  onChange?: (line: PayLine) => void;
  onDiscount?: () => void;
  onToPaid?: () => void;
};

// ===== العرض (الداشبورد وتطبيق المناديب) - the view (dashboard and the rep app) =====
export function PaymentLines({ data, compact = false, onChange, onDiscount, onToPaid, lockSettled }: { data: Data; compact?: boolean; lockSettled?: boolean } & EditHandlers) {
  const text = compact ? "text-[14px]" : "text-[0.95em]";
  const link = (name: string, url: string | null) =>
    url && !compact ? (
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-brandOrange hover:underline">
        <span dir="ltr" className="font-numbers">{name}</span> <ExternalLink size={14} />
      </a>
    ) : (
      <span dir="ltr" className="font-numbers">{name}</span>
    );
  return (
    <div className={`flex flex-col gap-2 ${text}`}>
      {data.edited && (
        <p className="rounded-lg border border-sky-400/40 bg-sky-400/[0.06] px-3 py-1.5 font-bold text-sky-300">
          ✏️ معدّلة — الإجمالي دلوقتي <span className="font-numbers">{money(data.total)}</span> ج.م
          {Math.abs(data.total - data.original.total) > 0.004 && (
            <span className="font-normal text-gray-400">
              {" "}
              (كانت <span className="font-numbers">{money(data.original.total)}</span>)
            </span>
          )}
        </p>
      )}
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
            {l.pe && link(l.pe, l.peUrl)}
            {onChange && l.changeable && !(lockSettled && l.settled) && (
              <button type="button" onClick={() => onChange(l)} className="ms-auto rounded-full border border-brandOrange/50 px-3 py-0.5 font-bold text-brandOrange hover:bg-brandOrange/10">
                ✏️ تغيير طريقة الدفع
              </button>
            )}
          </div>
          {l.changed && (
            <p className="mt-1 text-[0.85em] font-semibold text-sky-300">
              ✏️ اتغيرت {cairoDate(l.changed.at)} — كانت: {toEnglishDigits(l.changed.from)}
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
          {onToPaid && (
            <button type="button" onClick={onToPaid} className="ms-auto rounded-full border border-statusGreen/50 px-3 py-0.5 font-bold text-statusGreen hover:bg-statusGreen/10">
              💵 سجّل دفعة على الفاتورة
            </button>
          )}
        </div>
      )}
      {data.customerCredit > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-statusGreen/40 bg-statusGreen/[0.05] px-3 py-2">
          <span className="font-extrabold text-statusGreen">💚 رصيد للعميل:</span>
          <span className="font-numbers text-[1.15em] font-extrabold text-statusGreen">{money(data.customerCredit)}</span>
          <span className="text-gray-400">ج.م (اتدفع زيادة بعد التعديل — مفيش فلوس رجعت كاش)</span>
        </div>
      )}
      {(data.discount > 0 || onDiscount) && (
        <div className="flex flex-wrap items-center gap-x-3 rounded-xl border border-sky-400/40 bg-sky-400/[0.05] px-3 py-2">
          <span className="font-extrabold text-sky-300">🏷️ خصم:</span>
          <span className="font-numbers text-[1.15em] font-extrabold text-sky-300">{money(data.discount)}</span>
          <span className="text-gray-400">ج.م{data.discountPercent > 0 && Math.abs(data.discount - data.original.discount) < 0.01 ? ` (${data.discountPercent}%)` : ""}</span>
          {onDiscount && (
            <button type="button" onClick={onDiscount} className="ms-auto rounded-full border border-sky-400/60 px-3 py-0.5 font-bold text-sky-300 hover:bg-sky-400/10">
              ✏️ تعديل الخصم
            </button>
          )}
        </div>
      )}
      {data.returns.length > 0 && (
        <p className="flex flex-wrap gap-x-2 text-gray-300">
          ↩️ مرتجع: {data.returns.map((r) => <span key={r.name}>{link(r.name, r.url)}</span>)}
        </p>
      )}
      {(data.edits.length > 0 || data.changes.length > 0) && <EditHistory data={data} compact={compact} />}
    </div>
  );
}

// ===== سجل التعديلات - the edit history =====
export function EditHistory({ data, compact }: { data: Data; compact: boolean }) {
  const edits = data.edits;
  // تغييرات طريقة الدفع القديمة (قبل سجل التعديلات) - older method changes (before the edit log)
  const logged = new Set(edits.flatMap((e) => e.docs.map((d) => d.name)));
  const older = data.changes.filter((c) => !c.pe || !logged.has(c.pe));
  return (
    <details className="rounded-xl border border-cardBorder bg-background/40 px-3 py-2" open={!compact}>
      <summary className="cursor-pointer font-bold text-gray-300">✏️ تعديلات ({edits.length + older.length})</summary>
      <ul className="mt-2 flex flex-col gap-2 text-[0.9em]">
        {edits.map((e) => (
          <li key={`e${e.id}`} className="flex flex-col gap-0.5 border-b border-white/5 pb-1.5 text-gray-300 last:border-0">
            <span className="flex flex-wrap gap-x-3">
              <span className="text-gray-500">{cairoDate(e.at)}</span>
              <b className="text-white">{toEnglishDigits(e.summary)}</b>
              <span className="text-gray-400">({e.byRole === "rep" ? `المندوب ${toEnglishDigits(e.by)}` : "الإدارة"})</span>
              <span className={e.status === "done" ? "text-statusGreen" : e.status === "posting" ? "text-statusAmber" : "text-statusRed"}>
                {e.status === "done" ? "✅" : e.status === "posting" ? "⏳ بيتسجل" : `⚠ ما اتعملش${e.error ? `: ${e.error}` : ""}`}
              </span>
            </span>
            {e.docs.length > 0 && (
              <span className="flex flex-wrap gap-x-3">
                {e.docs.map((d) =>
                  d.url && !compact ? (
                    <a key={d.name} href={d.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-numbers text-brandOrange hover:underline">
                      {d.doctype}: {d.name} ↗
                    </a>
                  ) : (
                    <span key={d.name} dir="ltr" className="font-numbers text-gray-400">
                      {d.doctype}: {d.name}
                    </span>
                  )
                )}
              </span>
            )}
            {e.before && e.after && (
              <span className="text-[0.92em] text-gray-400">
                الإجمالي {money(e.before.total)} ← {money(e.after.total)} · المدفوع {money(e.before.paid)} ← {money(e.after.paid)} · الباقي {money(e.before.remaining)} ← {money(e.after.remaining)}
              </span>
            )}
          </li>
        ))}
        {older.map((c) => (
          <li key={`c${c.id}`} className="flex flex-wrap gap-x-3 text-gray-300">
            <span className="text-gray-500">{cairoDate(c.at)}</span>
            <span>
              {toEnglishDigits(c.fromLabel)} ← <b className="text-white">{toEnglishDigits(c.toLabel)}</b>
            </span>
            <span className="font-numbers font-bold">{money(c.amount)}</span>
            <span className={c.status === "done" ? "text-statusGreen" : c.status === "posting" ? "text-statusAmber" : "text-statusRed"}>{c.status === "done" ? "✅" : c.status === "posting" ? "⏳" : "⚠"}</span>
            {c.pe && <span dir="ltr" className="font-numbers">{c.pe}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

// ===== المعاينة: قبل ← بعد واللي هيتسجل بالظبط - the preview: before → after and exactly what will be posted =====
function PreviewCard({ p }: { p: EditPlan }) {
  const rows: [string, keyof EditTotals][] = [
    ["الإجمالي", "total"],
    ["الخصم", "discount"],
    ["المدفوع", "paid"],
    ["الباقي", "remaining"],
  ];
  return (
    <div className="flex flex-col gap-3">
      <p className="font-extrabold text-white">{toEnglishDigits(p.summary)}</p>
      <table className="w-full text-center">
        <thead>
          <tr className="text-gray-400">
            <th className="text-start font-normal" />
            <th className="font-normal">قبل</th>
            <th className="font-normal">بعد</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, k]) => {
            const changed = Math.abs(p.before[k] - p.after[k]) > 0.004;
            return (
              <tr key={k} className="border-t border-white/5">
                <td className="py-1 text-start text-gray-300">{label}</td>
                <td className="font-numbers text-gray-400">{money(p.before[k])}</td>
                <td className={`font-numbers font-extrabold ${changed ? "text-brandOrange" : "text-gray-300"}`}>
                  {p.after[k] < 0 && k === "remaining" ? `رصيد للعميل ${money(-p.after[k])}` : money(p.after[k])}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="rounded-xl border border-brandOrange/50 bg-brandOrange/[0.06] p-3 flex flex-col gap-1">
        <p className="font-extrabold text-brandOrange">هيتسجل في ERPNext بالظبط:</p>
        {p.docs.map((d, i) => (
          <p key={i} className="text-gray-200">
            • {toEnglishDigits(d)}
          </p>
        ))}
        <p className="text-[13px] text-gray-400">الفاتورة نفسها مش هتتلغي ولا هتتعدل — ده مستند تصحيح جنبها، وبيظهر في «✏️ التعديلات».</p>
      </div>
      {p.warnings.map((w, i) => (
        <p key={i} className="rounded-lg bg-statusAmber/10 px-3 py-2 font-bold text-statusAmber">
          ⚠ {toEnglishDigits(w)}
        </p>
      ))}
    </div>
  );
}

// ===== فورم التعديل العام: الفورم ← المعاينة ← التأكيد - the generic edit dialog: form → preview → confirm =====
function EditDialog({ title, send, body, onClose, onDone, children }: { title: string; send: EditSender; body: () => Record<string, unknown> | null; onClose: () => void; onDone: () => void; children: ReactNode }) {
  const [key] = useState(newKey);
  const [preview, setPreview] = useState<EditPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // ضغطتين ورا بعض = طلب واحد - two quick taps = one request
  const [error, setError] = useState<string | null>(null);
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
  const b = body();
  return (
    <div className="fixed inset-0 below-hdr z-[90] flex items-end justify-center bg-black/75 p-2 md:items-center md:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-[720px] max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-3 text-[16px]" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[20px] font-extrabold text-white">{title}</h3>
        {preview ? (
          <>
            <PreviewCard p={preview} />
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await send({ action: "apply", ...b, key });
                    onDone();
                  })
                }
                className="h-12 flex-1 rounded-xl bg-statusGreen text-[18px] font-extrabold text-white disabled:opacity-50"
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
            {children}
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !b}
                onClick={() => act(async () => setPreview((await send({ action: "preview", ...b, key })).preview ?? null))}
                className="h-12 flex-1 rounded-xl bg-brandOrange text-[18px] font-extrabold text-white disabled:opacity-50"
              >
                {busy ? "…" : "راجع قبل ← بعد"}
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

function AmountField({ value, onChange, max, label = "المبلغ" }: { value: string; onChange: (v: string) => void; max?: number; label?: string }) {
  return (
    <label className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
      <span className="shrink-0 text-gray-400">{label}</span>
      <input value={value} onChange={(e) => onChange(digits(e.target.value))} inputMode="decimal" dir="ltr" aria-label={label} className="min-w-0 flex-1 bg-transparent py-2 font-numbers text-[22px] font-extrabold text-white outline-none" />
      <span className="shrink-0 text-gray-400">ج.م{max !== undefined ? ` من ${money(max)}` : ""}</span>
    </label>
  );
}

function TargetPicker({ options, pick, setPick, credit }: { options: PayTargetOption[]; pick: string; setPick: (v: string) => void; credit?: boolean }) {
  const groups: [string, PayTargetOption[]][] = [
    ["💵 نقدي", options.filter((t) => t.kind === "cash")],
    ["📱 فودافون كاش", options.filter((t) => t.kind === "vodafone")],
    ["🏦 انستاباي", options.filter((t) => t.kind === "instapay")],
  ];
  return (
    <div className="flex flex-col gap-2">
      {groups.map(([title, list]) =>
        list.length ? (
          <div key={title} className="flex flex-wrap items-center gap-2">
            <span className="w-[110px] shrink-0 text-gray-400">{title}</span>
            {list.map((t) => (
              <button
                key={`${t.kind}|${t.id}`}
                type="button"
                disabled={!!t.locked}
                onClick={() => setPick(`${t.kind}|${t.id}`)}
                className={`rounded-xl border px-3 py-1.5 text-start disabled:opacity-50 disabled:grayscale ${pick === `${t.kind}|${t.id}` ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-200"}`}
              >
                <span className="font-bold">{toEnglishDigits(t.label.replace(/^[^—]+—\s*/, ""))}</span>
                {t.locked && <span className="block text-[13px] font-bold text-gray-300">{t.locked}</span>}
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
      {credit && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-[110px] shrink-0 text-gray-400">📒 آجل</span>
          <button type="button" onClick={() => setPick("credit")} className={`rounded-xl border px-3 py-1.5 font-bold ${pick === "credit" ? "border-statusRed bg-statusRed/10 text-statusRed" : "border-cardBorder bg-background/60 text-gray-300"}`}>
            الفلوس ما وصلتش (آجل)
          </button>
        </div>
      )}
    </div>
  );
}

// ✏️ تغيير طريقة الدفع / مدفوع ← آجل - change the method / paid → credit
function ChangeForm({ data, line, send, rep, onClose, onDone }: { data: Data; line: PayLine; send: EditSender; rep: boolean; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(line.amount));
  const [pick, setPick] = useState("");
  const [source, setSource] = useState<"main" | "line">("main");
  const options = data.targets.filter((t) => t.account !== line.account);
  const value = Number(amount);
  const chosen = options.find((t) => `${t.kind}|${t.id}` === pick);
  const ok = (pick === "credit" || !!chosen) && value > 0 && value <= line.amount + 0.004;
  return (
    <EditDialog
      title={`✏️ ${pick === "credit" ? "مدفوع ← آجل" : "تغيير طريقة الدفع"} — ${data.invoice}`}
      send={send}
      onClose={onClose}
      onDone={onDone}
      body={() =>
        ok
          ? {
              kind: pick === "credit" ? "to_credit" : "method",
              invoice: data.invoice,
              line: line.id,
              amount: value,
              ...(chosen ? { to: chosen.kind, target: chosen.id } : {}),
              ...(line.settled && !rep ? { source } : {}),
            }
          : null
      }
    >
      <p className="text-gray-300">
        السطر: <b className="text-white">{ICON[line.kind]} {line.method}{line.target ? ` — ${toEnglishDigits(line.target)}` : ""}</b> · <span className="font-numbers font-bold">{money(line.amount)}</span> ج.م
      </p>
      <AmountField value={amount} onChange={setAmount} max={line.amount} />
      {value > 0 && value < line.amount && <p className="text-[14px] text-sky-300">جزء من السطر: هيفضل {money(line.amount - value)} ج.م على الطريقة القديمة</p>}
      <p className="font-bold text-gray-300">الطريقة الجديدة:</p>
      <TargetPicker options={options} pick={pick} setPick={setPick} credit />
      {line.settled && rep && <p className="rounded-lg bg-statusAmber/10 px-3 py-2 font-bold text-statusAmber">النقدي ده اتصفّى للخزينة الرئيسية — التغيير من الإدارة</p>}
      {line.settled && !rep && (
        <div className="rounded-xl border border-statusAmber/50 bg-statusAmber/[0.06] p-3 flex flex-col gap-2">
          <p className="font-bold text-statusAmber">نقدية المندوب اتصفّت للخزينة الرئيسية بعد الدفعة دي. الفلوس تتشال منين؟</p>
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
    </EditDialog>
  );
}

// 🏷️ الخصم الجديد - the new discount
function DiscountForm({ data, send, onClose, onDone }: { data: Data; send: EditSender; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState(String(data.discount));
  const v = Number(value);
  const ok = value !== "" && v >= 0 && v <= data.subtotal + 0.004 && Math.abs(v - data.discount) >= 0.01;
  return (
    <EditDialog title={`🏷️ تعديل الخصم — ${data.invoice}`} send={send} onClose={onClose} onDone={onDone} body={() => (ok ? { kind: "discount", invoice: data.invoice, discount: v } : null)}>
      <p className="text-gray-300">
        الخصم دلوقتي: <b className="font-numbers text-white">{money(data.discount)}</b> ج.م · إجمالي الأصناف: <b className="font-numbers text-white">{money(data.subtotal)}</b>
      </p>
      <AmountField value={value} onChange={setValue} label="الخصم الجديد" />
      {value !== "" && v > data.subtotal + 0.004 && <p className="font-bold text-statusRed">الخصم مينفعش يزيد عن إجمالي الفاتورة</p>}
      {ok && (
        <p className={`font-bold ${v > data.discount ? "text-sky-300" : "text-statusAmber"}`}>
          {v > data.discount ? `خصم زيادة ${money(v - data.discount)} ج.م` : `خصم أقل بـ ${money(data.discount - v)} ج.م (هيبقوا على العميل)`}
        </p>
      )}
    </EditDialog>
  );
}

// ↩️ مرتجع - a return
function ReturnForm({ data, send, onClose, onDone }: { data: Data; send: EditSender; onClose: () => void; onDone: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const byCode = new Map<string, { name: string; left: number; rate: number }>();
  for (const i of data.items) {
    if (i.qty - i.returned <= 0) continue;
    const b = byCode.get(i.code);
    byCode.set(i.code, { name: i.name, left: (b?.left ?? 0) + i.qty - i.returned, rate: i.rate });
  }
  const chosen = Array.from(byCode.keys()).filter((code) => (qty[code] ?? 0) > 0);
  const set = (code: string, n: number, left: number) => setQty((q) => ({ ...q, [code]: Math.max(0, Math.min(left, n)) }));
  return (
    <EditDialog
      title={`↩️ مرتجع — ${data.invoice}`}
      send={send}
      onClose={onClose}
      onDone={onDone}
      body={() => (chosen.length ? { kind: "return", invoice: data.invoice, items: chosen.map((code) => ({ code, qty: qty[code] })) } : null)}
    >
      <p className="text-[14px] text-gray-400">البضاعة بترجع لنفس العربية بنفس سعر الفاتورة. لو الفاتورة مدفوعة نقدي: النقدي بيقل بنفس المبلغ (بيرجع للعميل كاش). المحفظة بتفضل رصيد للعميل.</p>
      {byCode.size === 0 && <p className="text-gray-400">مفيش أصناف تترجع</p>}
      <ul className="flex flex-col gap-2">
        {Array.from(byCode.entries()).map(([code, it]) => {
          const n = qty[code] ?? 0;
          return (
            <li key={code} className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/60 px-3 py-2">
              <span className="min-w-0 flex-1">
                <b className="block truncate text-white">{toEnglishDigits(it.name)}</b>
                <span className="text-[13px] text-gray-400">
                  ممكن يترجع <span className="font-numbers">{it.left}</span> · <span className="font-numbers">{money(it.rate)}</span> ج.م
                </span>
              </span>
              {/* ⚖️ الوزن بيتكتب - a weight is typed */}
              {/#(kg|ton)$/.test(code) && <input type="number" min={0} max={it.left} step="any" value={n || ""} placeholder="0" aria-label={`كمية مرتجع ${it.name}`} onChange={(e) => set(code, Number(e.target.value) || 0, it.left)} className="h-10 w-24 rounded-xl border border-cardBorder bg-background text-center font-numbers text-[18px] font-extrabold text-white outline-none focus:border-brandOrange" />}
              <button type="button" aria-label="أقل" onClick={() => set(code, n - 1, it.left)} className="h-10 w-10 rounded-xl border border-cardBorder text-[20px] font-bold text-white">
                −
              </button>
              <span className={`w-10 text-center font-numbers text-[20px] font-extrabold text-white ${/#(kg|ton)$/.test(code) ? "hidden" : ""}`}>{n}</span>
              <button type="button" aria-label="أكتر" onClick={() => set(code, n + 1, it.left)} className="h-10 w-10 rounded-xl border border-cardBorder text-[20px] font-bold text-white">
                +
              </button>
            </li>
          );
        })}
      </ul>
    </EditDialog>
  );
}

// 💵 آجل ← مدفوع: دفعة على الفاتورة دي بس - credit → paid: a payment against this invoice only
function ToPaidForm({ data, send, onClose, onDone }: { data: Data; send: EditSender; onClose: () => void; onDone: () => void }) {
  const due = Math.max(0, data.remaining);
  const [amount, setAmount] = useState(String(due));
  const [pick, setPick] = useState("");
  const value = Number(amount);
  const chosen = data.targets.find((t) => `${t.kind}|${t.id}` === pick);
  const ok = !!chosen && value > 0 && value <= due + 0.004;
  return (
    <EditDialog
      title={`💵 آجل ← مدفوع — ${data.invoice}`}
      send={send}
      onClose={onClose}
      onDone={onDone}
      body={() => (ok ? { kind: "to_paid", invoice: data.invoice, amount: value, to: chosen!.kind, target: chosen!.id } : null)}
    >
      <p className="text-[14px] text-gray-400">دفعة على الفاتورة دي بس (مش على أقدم فواتير العميل).</p>
      <AmountField value={amount} onChange={setAmount} max={due} />
      <p className="font-bold text-gray-300">الفلوس دخلت فين:</p>
      <TargetPicker options={data.targets} pick={pick} setPick={setPick} />
    </EditDialog>
  );
}

// ===== لوحة التعديل (نفس الحاجة في الداشبورد والتطبيق) - the edit panel (same in dashboard and app) =====
// onAmend = ✏️ تعديل الفاتورة (فاتورة واحدة) هو الطريق العادي؛ مرتجع / إضافة بيفضلوا لمرتجع حقيقي في يوم بعد يوم الفاتورة
// onAmend = the invoice edit (one invoice) is the normal path; return / add-on stay for a real return on a later day
export function InvoiceEditPanel({ data, send, rep, compact, onChanged, onAddItems, onAmend }: { data: Data; send?: EditSender; rep?: boolean; compact?: boolean; onChanged: () => void; onAddItems?: () => void; onAmend?: () => void }) {
  const laterDay = !onAmend || cairoToday() > data.date;
  const [open, setOpen] = useState<null | { kind: "change"; line: PayLine } | { kind: "discount" | "return" | "paid" }>(null);
  const can = !!send && data.editable.ok;
  const done = () => {
    setOpen(null);
    onChanged();
  };
  return (
    <div className="flex flex-col gap-2">
      <PaymentLines
        data={data}
        compact={compact}
        lockSettled={rep} // المندوب: النقدي اللي اتصفّى بيتغير من الإدارة بس - a rep: settled cash changes from the office only
        onChange={can && data.targets.length ? (line) => setOpen({ kind: "change", line }) : undefined}
        onDiscount={can ? () => setOpen({ kind: "discount" }) : undefined}
        onToPaid={can && data.targets.length ? () => setOpen({ kind: "paid" }) : undefined}
      />
      {can && onAmend && (
        <button type="button" onClick={onAmend} className="h-12 rounded-xl border border-brandOrange bg-brandOrange/15 px-3 font-extrabold text-brandOrange">
          {data.returns.length ? "🔗 دمج في فاتورة واحدة" : "✏️ تعديل الفاتورة (أصناف · كميات · خصم · دفع)"}
        </button>
      )}
      {can && laterDay && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setOpen({ kind: "return" })} className="h-11 flex-1 rounded-xl border border-statusRed/50 px-3 font-bold text-statusRed">
            ↩️ مرتجع (أصناف رجعت)
          </button>
          {onAddItems && !data.isAddon && (
            <button type="button" onClick={onAddItems} className="h-11 flex-1 rounded-xl border border-brandBlue/60 bg-brandBlue/10 px-3 font-bold text-sky-300">
              ➕ إضافة أصناف
            </button>
          )}
        </div>
      )}
      {send && data.editable.ok && data.editable.until && <p className="text-[13px] text-gray-500">✏️ تقدر تعدّل الفاتورة دي لحد {data.editable.until.split("-").reverse().join("/")}</p>}
      {send && !data.editable.ok && data.editable.reason && <p className="text-[13px] text-gray-500">✏️ {data.editable.reason}</p>}
      {open?.kind === "change" && send && <ChangeForm data={data} line={open.line} send={send} rep={!!rep} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === "discount" && send && <DiscountForm data={data} send={send} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === "return" && send && <ReturnForm data={data} send={send} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === "paid" && send && <ToPaidForm data={data} send={send} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

// ===== 🛠️ تحكم الداشبورد في أي فاتورة: تعديل · تاريخ · دمج · طباعة · حذف - dashboard control on any invoice =====
function DashboardInvoiceTools({ invoice, data, onChanged }: { invoice: string; data: Data; onChanged: () => void }) {
  const [open, setOpen] = useState<"amend" | "merge" | "delete" | null>(null);
  const btn = "h-11 rounded-xl border px-3 font-bold text-[15px] flex items-center justify-center gap-1";
  const mergeable = data.returns.length > 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
        {mergeable ? (
          <button type="button" onClick={() => setOpen("merge")} className={`${btn} border-brandOrange bg-brandOrange/15 text-brandOrange`}>
            🔗 دمج في فاتورة واحدة
          </button>
        ) : (
          <button type="button" onClick={() => setOpen("amend")} className={`${btn} border-brandOrange bg-brandOrange/15 text-brandOrange`}>
            ✏️ تعديل
          </button>
        )}
        <DateMoveButton target={{ kind: "invoice", name: invoice }} className={`${btn} border-cardBorder bg-background/60 text-gray-100`} />
        <ReceiptPrintButton url={`/api/sales/receipt?name=${encodeURIComponent(invoice)}`} className={`${btn} border-cardBorder bg-background/60 text-gray-100 disabled:opacity-50`} />
        <button type="button" onClick={() => setOpen("delete")} className={`${btn} border-statusRed/60 text-statusRed hover:bg-statusRed/10`}>
          🗑️ حذف
        </button>
      </div>
      {(open === "amend" || open === "merge") && (
        <AmendDialog invoice={invoice} send={dashboardAmend} merge={open === "merge"} canDate canRate onClose={() => setOpen(null)} onDone={onChanged} />
      )}
      {open === "delete" && <DeleteDialog invoice={invoice} onClose={() => setOpen(null)} onDone={onChanged} />}
    </div>
  );
}

// ===== الصندوق في تفاصيل الفاتورة (الداشبورد) - the box in the invoice details (dashboard) =====
export default function InvoicePaymentsBox({ invoice }: { invoice: string }) {
  const canMoney = useCanMoney();
  const canMove = useCanMoveDates(); // 📅 لوحده لمستخدمين مبيعات المناديب (من غير باقي الأزرار) - alone for the sales page's users
  const { data, error, mutate } = useSWR<Data>(`/api/sales/invoice-payments?name=${encodeURIComponent(invoice)}`, fetcher, { revalidateOnFocus: false });
  return (
    <div className="rounded-xl border border-cardBorder p-3 flex flex-col gap-2">
      <h3 className="font-bold text-white">💳 طريقة الدفع والتعديل</h3>
      {!data ? (
        <p className="text-gray-500">{error ? `مش قادر أجيب طريقة الدفع — ${error.message}` : "جاري التحميل..."}</p>
      ) : (
        // لينك المشاركة: عرض بس - share links: view only
        <>
          {data.invoice !== invoice && (
            <p className="rounded-lg border border-sky-400/40 bg-sky-400/10 px-3 py-1.5 text-[14px] text-sky-200">
              🔗 الفاتورة دي بقت <b dir="ltr" className="font-numbers">{data.invoice}</b> — يوم <span className="font-numbers">{day(data.date)}</span>
            </p>
          )}
          {canMoney ? (
            <DashboardInvoiceTools invoice={data.invoice} data={data} onChanged={() => mutate()} />
          ) : (
            canMove && !data.isReturn && !data.cancelled && <DateMoveButton target={{ kind: "invoice", name: data.invoice }} className="h-11 self-start rounded-xl px-4 text-[15px]" />
          )}
          <InvoiceEditPanel data={data} send={canMoney ? dashboardSender : undefined} onChanged={() => mutate()} />
        </>
      )}
    </div>
  );
}
