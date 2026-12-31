"use client";

// ✏️ تعديل الفاتورة (فاتورة واحدة متصلّحة) و 🔗 الدمج و 🗑️ الحذف — نفس الشاشات للداشبورد وتطبيق المندوب.
// كل زرار بيعمل معاينة الأول (نفس حساب السيرفر، من غير كتابة)، والتنفيذ بعد التأكيد بس.
// Invoice edit (one corrected invoice), merge and delete — the same screens for the dashboard and the rep app. Every
// button previews first (the server's own computation, no write); the apply happens only after a confirm.
import { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { refreshAll } from "@/lib/refresh-bus";
import type { AmendPreview } from "@/lib/invoice-amend";
import type { DeletePreview } from "@/lib/invoice-delete";

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
type Send = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Row = { code: string; qty: number; rate: number | null; name: string };

export const dashboardAmend: Send = (body) => post("/api/sales/invoice-amend", body);
export const dashboardDelete: Send = (body) => post("/api/sales/invoice-delete", body);
async function post(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok && !out.preview && !out.newInvoice) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out;
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 below-hdr z-[70] flex items-center justify-center bg-black/75 p-3 sm:p-6" onClick={(e) => (e.stopPropagation(), onClose())} role="dialog" aria-modal="true" aria-label={title}>
      <div className="relative w-full max-w-[900px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-4 py-3">
          <h2 className="text-[20px] sm:text-[22px] font-extrabold text-white">{title}</h2>
          <span className="flex-1" />
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3 text-[15px]">{children}</div>
      </div>
    </div>
  );
}
const Problems = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul className="rounded-xl border border-statusRed/60 bg-statusRed/10 p-3 flex flex-col gap-1 text-statusRed font-bold">
      {list.map((p, i) => (
        <li key={i}>⛔ {p}</li>
      ))}
    </ul>
  ) : null;
const Notes = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul className="rounded-xl border border-cardBorder bg-background/50 p-3 flex flex-col gap-1 text-gray-200">
      {list.map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  ) : null;

function Lines({ title, lines, total }: { title: string; lines: { name: string; qty: number; rate: number }[]; total: AmendPreview["before"]["totals"] }) {
  return (
    <div className="rounded-xl border border-cardBorder bg-background/40 p-3 flex flex-col gap-1">
      <b className="text-gray-300">{title}</b>
      {lines.map((l, i) => (
        <span key={i} className="flex justify-between gap-2">
          <span>{l.name}</span>
          <span className="font-numbers text-gray-300">
            {money(l.qty)} × {money(l.rate)} = <b className="text-white">{money(l.qty * l.rate)}</b>
          </span>
        </span>
      ))}
      <span className="mt-1 border-t border-cardBorder pt-1 flex flex-wrap gap-x-4 font-numbers">
        <span>خصم {money(total.discount)}</span>
        <b className="text-brandOrange">الإجمالي {money(total.total)}</b>
        <span className="text-statusGreen">مدفوع {money(total.paid)}</span>
        <span className="text-statusAmber">باقي {money(total.remaining)}</span>
      </span>
    </div>
  );
}

// ===== ✏️ التعديل / 🔗 الدمج - the edit / merge =====
export function AmendDialog({ invoice, send, merge = false, canDate = false, canRate = false, onClose, onDone }: {
  invoice: string;
  send: Send;
  merge?: boolean;
  canDate?: boolean;
  canRate?: boolean; // الداشبورد: سعر بالإيد - the dashboard: a manual rate
  onClose: () => void;
  onDone?: (newInvoice: string | null) => void;
}) {
  const [preview, setPreview] = useState<AmendPreview | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [disc, setDisc] = useState<{ mode: "amount" | "percent"; value: number } | null>(null);
  const [date, setDate] = useState<string>("");
  const [extra, setExtra] = useState<{ method: string; target?: string }>({ method: "credit" });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"load" | "preview" | "apply" | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [adding, setAdding] = useState("");

  const request = useCallback(
    (r: Row[] | null, d: typeof disc, dt: string) => ({
      invoice,
      merge,
      ...(merge || !r ? {} : { items: r.map((x) => ({ code: x.code, qty: x.qty, rate: canRate ? x.rate : null })) }),
      ...(merge || !d ? {} : { discount: d }),
      ...(canDate && dt ? { date: dt } : {}),
      extra: extra.method === "credit" ? null : extra,
      reason,
    }),
    [invoice, merge, canRate, canDate, extra, reason]
  );
  const load = useCallback(
    async (r: Row[] | null, d: typeof disc, dt: string, first = false) => {
      setBusy(first ? "load" : "preview");
      setError(null);
      try {
        const out = await send({ action: "preview", ...request(r, d, dt) });
        const p = out.preview as AmendPreview;
        setPreview(p);
        if (first) {
          setRows(p.after.lines.map((l) => ({ code: l.code, qty: l.qty, rate: l.rate, name: l.name })));
          setDisc(p.discountInput);
          setDate(p.date.old);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    },
    [send, request]
  );
  useEffect(() => {
    void load(null, null, "", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice]);
  // كل تغيير = معاينة جديدة (بعد نص ثانية) - every change = a fresh preview (after half a second)
  const sig = JSON.stringify([rows, disc, date, extra]);
  useEffect(() => {
    if (!rows || busy === "load" || result) return;
    const t = setTimeout(() => void load(rows, disc, date), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const apply = async () => {
    setBusy("apply");
    setError(null);
    try {
      const out = await send({ action: "apply", ...request(rows, disc, date) });
      setResult(out);
      refreshAll();
      onDone?.((out.newInvoice as string) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const blocking = (preview?.problems ?? []).filter((p) => !(p === "مفيش تغيير" && busy === "load"));
  const options = useMemo(() => (preview?.catalog ?? []).filter((c) => !(rows ?? []).some((r) => r.code === c.code)), [preview, rows]);
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => (rs ?? []).map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Shell title={`${merge ? "🔗 دمج في فاتورة واحدة" : "✏️ تعديل الفاتورة"} — ${invoice}`} onClose={onClose}>
      {busy === "load" && <p className="text-center text-gray-400 py-6">بيقرا الفاتورة من ERPNext…</p>}
      {result ? (
        <div className="flex flex-col gap-3">
          <p className={`rounded-xl border p-3 font-bold ${result.newInvoice && !result.error ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>
            {result.newInvoice ? `✅ الفاتورة الجديدة: ${result.newInvoice}` : "⛔ التعديل ما اتعملش"}
            {result.error ? <span className="block mt-1">{String(result.error)}</span> : null}
          </p>
          <button type="button" onClick={onClose} className="h-12 rounded-xl bg-statusGreen/90 text-black font-extrabold">
            تمام
          </button>
        </div>
      ) : (
        preview && (
          <>
            <p className="text-gray-300">
              <b className="text-white">{preview.customer.name}</b> · {preview.rep?.name ?? "—"} · رصيد العميل <span className="font-numbers">{money(preview.customer.balance)}</span> ← <b className="font-numbers">{money(preview.customer.expected)}</b>
            </p>
            {!merge && rows && (
              <div className="rounded-xl border border-brandOrange/40 bg-brandOrange/[0.04] p-3 flex flex-col gap-2">
                <b className="text-brandOrange">الأصناف</b>
                {rows.map((r, i) => (
                  <div key={r.code} className="flex flex-wrap items-center gap-2">
                    {/* 📱 الموبايل: الاسم سطر، والكمية + السعر + 🗑️ سطر تحته - phone: the name on one line; qty + rate + 🗑️ below it */}
                    <span className="max-[639px]:basis-full flex-1 min-w-[120px] font-bold text-white">{r.name}</span>
                    <label className="flex max-[639px]:min-w-0 max-[639px]:flex-1 items-center gap-1 text-gray-400">
                      كمية
                      <input type="number" min={0} step="1" inputMode="decimal" value={r.qty} onChange={(e) => setRow(i, { qty: Number(e.target.value) })} className="w-20 max-[639px]:w-full max-[639px]:min-w-0 max-[1023px]:h-11 max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 font-numbers text-white" />
                    </label>
                    {canRate ? (
                      <label className="flex max-[639px]:min-w-0 max-[639px]:flex-1 items-center gap-1 text-gray-400">
                        سعر
                        <input type="number" min={0} step="0.01" inputMode="decimal" value={r.rate ?? ""} onChange={(e) => setRow(i, { rate: e.target.value === "" ? null : Number(e.target.value) })} className="w-24 max-[639px]:w-full max-[639px]:min-w-0 max-[1023px]:h-11 max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 font-numbers text-white" />
                      </label>
                    ) : (
                      <span className="font-numbers text-gray-300">{money(preview.after.lines.find((l) => l.code === r.code)?.rate ?? 0)}</span>
                    )}
                    <button type="button" onClick={() => setRows((rs) => (rs ?? []).filter((_, j) => j !== i))} className="rounded-lg border border-statusRed/60 px-2 py-1 text-statusRed" aria-label="شيل الصنف">
                      🗑️
                    </button>
                  </div>
                ))}
                {options.length > 0 && (
                  <div className="flex gap-2">
                    <select value={adding} onChange={(e) => setAdding(e.target.value)} className="flex-1 rounded-lg border border-cardBorder bg-background px-2 py-2 text-white">
                      <option value="">➕ صنف جديد…</option>
                      {options.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!adding}
                      onClick={() => {
                        const c = options.find((o) => o.code === adding);
                        if (c) setRows((rs) => [...(rs ?? []), { code: c.code, name: c.name, qty: 1, rate: null }]);
                        setAdding("");
                      }}
                      className="rounded-lg bg-brandOrange px-4 font-bold text-white disabled:opacity-40"
                    >
                      إضافة
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-gray-400">🏷️ خصم</span>
                  <input type="number" min={0} step="0.01" value={disc?.value ?? 0} onChange={(e) => setDisc({ mode: disc?.mode ?? "amount", value: Number(e.target.value) })} className="w-24 max-[1023px]:h-11 max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 font-numbers text-white" />
                  <select value={disc?.mode ?? "amount"} onChange={(e) => setDisc({ mode: e.target.value as "amount" | "percent", value: disc?.value ?? 0 })} className="max-[1023px]:min-h-[44px] max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 text-white">
                    <option value="amount">ج.م</option>
                    <option value="percent">%</option>
                  </select>
                  {canDate && (
                    <label className="flex items-center gap-1 text-gray-400">
                      📅
                      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="max-[1023px]:min-h-[44px] max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 font-numbers text-white" />
                    </label>
                  )}
                </div>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Lines title="قبل" lines={preview.before.lines} total={preview.before.totals} />
              <Lines title="بعد" lines={preview.after.lines} total={preview.after.totals} />
            </div>
            {preview.payments.length > 0 && (
              <div className="rounded-xl border border-cardBorder bg-background/40 p-3 flex flex-col gap-1">
                <b className="text-gray-300">💳 الدفعات (بترجع على الفاتورة الجديدة)</b>
                {preview.payments.map((p) => (
                  <span key={p.pe} className="flex justify-between font-numbers">
                    <span dir="ltr">{p.pe}</span>
                    <span>
                      {money(p.before)} ← <b className="text-white">{money(p.after)}</b>
                    </span>
                  </span>
                ))}
              </div>
            )}
            {!merge && preview.after.totals.total > preview.before.totals.paid + 0.009 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-gray-300">الباقي ({money(preview.after.totals.total - preview.after.totals.paid + (preview.after.extra?.amount ?? 0))}):</span>
                <select value={`${extra.method}|${extra.target ?? ""}`} onChange={(e) => { const [method, target] = e.target.value.split("|"); setExtra({ method, target: target || undefined }); }} className="rounded-lg border border-cardBorder bg-background px-2 py-1 text-white">
                  <option value="credit|">📒 آجل</option>
                  {preview.payTargets.cash && <option value="cash|">💵 نقدي (خزنة المندوب)</option>}
                  {preview.payTargets.instapay && <option value="instapay|">📲 انستاباي</option>}
                  {preview.payTargets.vodafone.map((w) => (
                    <option key={w.id} value={`vodafone|${w.id}`} disabled={!!w.locked}>
                      📱 {w.label}{w.locked ? ` — ${w.locked}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Notes list={preview.notes} />
            <Problems list={blocking} />
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب (اختياري)" className="rounded-lg border border-cardBorder bg-background px-3 py-2 text-white" />
            <p className="text-[13px] text-gray-400">هيتلغى بالترتيب: {preview.cancel.map((c) => c.name).join(" ← ")}، وبعدين فاتورة جديدة ({invoice}-1) والدفعات ترجع عليها. لو أي خطوة وقعت كل حاجة بترجع.</p>
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <button type="button" disabled={busy !== null || blocking.length > 0} onClick={apply} className="max-[639px]:sticky max-[639px]:bottom-2 max-[639px]:z-10 max-[639px]:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] h-12 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[18px] font-extrabold disabled:opacity-40">
              {busy === "apply" ? "بيتنفذ في ERPNext…" : busy === "preview" ? "بيحسب…" : merge ? "🔗 ادمج" : "✅ احفظ التعديل"}
            </button>
          </>
        )
      )}
      {!preview && error && <p className="font-bold text-statusRed">{error}</p>}
    </Shell>
  );
}

// ===== 🗑️ الحذف - the delete =====
// onlyGone: 🧷 تصليح دفعة سابتها فاتورة ملغية (من التقرير) - fixing a payment a gone invoice left (from the report)
export function DeleteDialog({ invoice, onlyGone = false, onClose, onDone }: { invoice: string; onlyGone?: boolean; onClose: () => void; onDone?: () => void }) {
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, unknown> | null>(null);
  const [reason, setReason] = useState("");
  useEffect(() => {
    dashboardDelete({ action: "preview", invoice, onlyGone })
      .then((o) => setPreview(o.preview as DeletePreview))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }, [invoice, onlyGone]);
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await dashboardDelete({ action: "apply", invoice, reason, onlyGone });
      setDone(out);
      refreshAll();
      if (out.ok) onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const gone = preview && (preview.state === "cancelled" || preview.state === "deleted");
  return (
    <Shell title={onlyGone ? `🧷 تصليح فلوس ${invoice}` : `🗑️ حذف ${invoice}`} onClose={onClose}>
      {busy && !preview && <p className="text-center text-gray-400 py-6">بيسأل ERPNext…</p>}
      {done ? (
        <div className="flex flex-col gap-3">
          <p className={`rounded-xl border p-3 font-bold ${done.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>
            {done.ok ? `✅ اتشالت من الأبلكيشن${(done.cancelled as string[])?.length ? ` (اتلغى في ERPNext: ${(done.cancelled as string[]).join("، ")})` : ""}` : `⛔ ${String(done.error)}`}
          </p>
          <button type="button" onClick={onClose} className="h-12 rounded-xl bg-statusGreen/90 text-black font-extrabold">
            تمام
          </button>
        </div>
      ) : (
        preview && (
          <>
            {(!gone || preview.leftovers) && (
              <p className="text-gray-300">
                <b className="text-white">{preview.customer}</b> · {preview.rep ?? "—"} · <span className="font-numbers">{preview.date}</span> · <b className="font-numbers text-brandOrange">{money(preview.total)}</b>
              </p>
            )}
            {preview.cancel.length > 0 && (
              <div className="rounded-xl border border-statusRed/40 bg-statusRed/[0.05] p-3 flex flex-col gap-1">
                <b className="text-statusRed">هيتلغى في ERPNext بالترتيب:</b>
                {preview.cancel.map((c, i) => (
                  <span key={c.name} className="flex justify-between gap-2">
                    <span>
                      {i + 1}. {c.label}
                    </span>
                    <span className="font-numbers" dir="ltr">
                      {c.name} · {money(c.amount)}
                    </span>
                  </span>
                ))}
              </div>
            )}
            <Notes list={preview.notes} />
            <Problems list={preview.problems} />
            {(!gone || preview.leftovers) && <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب" className="rounded-lg border border-cardBorder bg-background px-3 py-2 text-white" />}
            {error && <p className="font-bold text-statusRed">{error}</p>}
            <button type="button" disabled={busy || preview.problems.length > 0 || (onlyGone && !preview.leftovers)} onClick={apply} className="max-[639px]:sticky max-[639px]:bottom-2 max-[639px]:z-10 max-[639px]:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] h-12 rounded-xl bg-statusRed text-white text-[18px] font-extrabold disabled:opacity-40">
              {busy ? "…" : preview.leftovers ? "🗑️ الغي الفلوس المتسابة في ERPNext" : gone ? "🧹 شيلها من الأبلكيشن" : "🗑️ الغيها في ERPNext واشيلها"}
            </button>
          </>
        )
      )}
      {!preview && error && <p className="font-bold text-statusRed">{error}</p>}
    </Shell>
  );
}
