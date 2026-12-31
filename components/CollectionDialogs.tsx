"use client";

// 💵 نوافذ التحصيل: ✏️ تعديل (طريقة / مبلغ / خصم تسوية، لمستخدمين ALL) و 🗑️ حذف (الأدمن). السيرفر بيمنع أي حد تاني
// A collection's dialogs: edit (method / amount / settlement discount, ALL users) and delete (admin). The server refuses anyone else
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { toEnglishDigits } from "@/lib/format";
import { useCan } from "@/lib/share-context";
import type { RepCollectionRow } from "@/lib/rep-types";
import { walletLock } from "@/lib/wallet-lock";

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const WALLETS = dashboardConfig.wallets.accounts.filter((a) => a.kind === "cash");
const newKey = () => `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

type Preview = { kind: string; summary: string; docs: string[]; before: { total: number; discount: number; remaining: number }; after: { total: number; discount: number; remaining: number }; warnings: string[] };

// ===== ✏️ نافذة التعديل: معاينة ← تأكيد - the edit dialog: preview → confirm =====
export function EditDialog({ c, initial = "col_method", onClose, onDone }: { c: RepCollectionRow; initial?: "col_method" | "col_amount"; onClose: () => void; onDone: () => void }) {
  const posted = c.parts.filter((p) => p.state === "posted" && p.amount > 0);
  const [kind, setKind] = useState<"col_method" | "col_amount" | "col_discount">(initial);
  const [part, setPart] = useState<number>(posted[0]?.index ?? 0);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState<"cash" | "vodafone" | "instapay">("vodafone");
  const [target, setTarget] = useState<string>(WALLETS[0]?.accountNumber ?? "");
  const [invoice, setInvoice] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const keyRef = useRef(newKey());
  const partRow = c.parts.find((p) => p.index === part);
  useEffect(() => {
    // أي تغيير = معاينة جديدة بمفتاح جديد - any change = a new preview with a new key
    setPreview(null);
    setError(null);
    keyRef.current = newKey();
  }, [kind, part, amount, to, target, invoice]);
  useEffect(() => {
    if (kind === "col_method" && partRow) setAmount(String(partRow.amount));
    else if (kind === "col_amount") setAmount(String(c.amount));
    else setAmount("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, part]);
  const lower = kind === "col_amount" && Number(amount) < c.amount;
  const body = () => ({
    kind,
    collection: c.id,
    key: keyRef.current,
    amount: Number(amount),
    ...(kind === "col_method" || lower ? { part } : {}),
    ...(kind === "col_method" || (kind === "col_amount" && !lower) ? { to, target: to === "vodafone" ? target : undefined } : {}),
    ...(kind === "col_discount" && invoice.trim() ? { invoice: invoice.trim() } : {}),
  });
  const call = async (action: "preview" | "apply") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sales/collection-edits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body() }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      if (action === "preview") setPreview(json.preview);
      else {
        setDone(`✅ اتسجل: ${(json.edit?.docs ?? []).map((d: { name: string }) => d.name).join("، ")}`);
        onDone();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const field = "h-11 rounded-xl border border-cardBorder bg-background/70 px-3 text-[16px] text-white outline-none focus:border-brandOrange";
  const methodPicker = (
    <div className="flex flex-wrap items-center gap-2">
      {(
        [
          ["cash", "💵 نقدي (خزنة المندوب)"],
          ["vodafone", "📱 فودافون كاش"],
          ["instapay", "🏦 انستاباي"],
        ] as const
      ).map(([id, label]) => (
        <button key={id} type="button" onClick={() => setTo(id)} className={`rounded-full border px-3 py-1 text-[15px] font-bold ${to === id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300"}`}>
          {label}
        </button>
      ))}
      {to === "vodafone" && (
        <select value={target} onChange={(e) => setTarget(e.target.value)} className={field} aria-label="المحفظة">
          {WALLETS.map((w) => {
            const locked = walletLock(w.accountNumber);
            return (
              <option key={w.accountNumber} value={w.accountNumber} disabled={!!locked}>
                {w.label}{locked ? ` — ${locked}` : ""}
              </option>
            );
          })}
        </select>
      )}
    </div>
  );
  return (
    <div className="fixed inset-0 below-hdr z-[70] flex items-center justify-center bg-black/70 p-3" onClick={onClose} role="dialog" aria-modal="true" aria-label="تعديل التحصيل">
      <div className="flex max-h-full w-full max-w-[640px] flex-col gap-3 overflow-auto rounded-2xl border border-cardBorder bg-card p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[21px] font-extrabold text-white">
            ✏️ تعديل التحصيل <span dir="ltr" className="font-numbers text-gray-400">{c.receiptNo}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder p-2 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="text-[15px] text-gray-300">
          {toEnglishDigits(c.customerName)} · <b className="font-numbers text-statusGreen">{money(c.amount)}</b> ج.م
        </p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["col_method", "✏️ تغيير طريقة الدفع"],
              ["col_amount", "✏️ تعديل المبلغ"],
              ["col_discount", "🏷️ خصم تسوية"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setKind(id)} className={`rounded-xl border px-3 py-2 text-[15px] font-extrabold ${kind === id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder text-gray-300"}`}>
              {label}
            </button>
          ))}
        </div>
        {(kind === "col_method" || lower) && (
          <label className="flex flex-col gap-1 text-[14px] text-gray-400">
            {kind === "col_method" ? "الجزء اللي هيتغير" : "الفلوس هتتشال من"}
            <select value={part} onChange={(e) => setPart(Number(e.target.value))} className={field}>
              {posted.map((p) => (
                <option key={p.index} value={p.index}>
                  {p.label} — {money(p.amount)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-[14px] text-gray-400">
          {kind === "col_method" ? "المبلغ اللي هيتحول (كله أو جزء)" : kind === "col_amount" ? `المبلغ الجديد كله (دلوقتي ${money(c.amount)})` : "خصم التسوية"}
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" dir="ltr" className={`${field} font-numbers text-[20px] font-extrabold`} />
        </label>
        {(kind === "col_method" || (kind === "col_amount" && !lower && Number(amount) > c.amount)) && (
          <div className="flex flex-col gap-1 text-[14px] text-gray-400">
            {kind === "col_method" ? "الطريقة الجديدة" : "الزيادة اتدفعت بـ"}
            {methodPicker}
          </div>
        )}
        {kind === "col_discount" && (
          <label className="flex flex-col gap-1 text-[14px] text-gray-400">
            على فاتورة معينة (اختياري — من غيرها: أقدم فواتير العميل)
            <input value={invoice} onChange={(e) => setInvoice(e.target.value.trim())} placeholder="ACC-SINV-…" dir="ltr" className={`${field} font-numbers`} />
          </label>
        )}
        {preview && (
          <div className="flex flex-col gap-1.5 rounded-xl border border-sky-400/40 bg-sky-400/[0.05] p-3 text-[15px]">
            <p className="font-extrabold text-sky-200">{toEnglishDigits(preview.summary)}</p>
            {preview.docs.map((d, i) => (
              <p key={i} className="text-gray-300">
                • {toEnglishDigits(d)}
              </p>
            ))}
            <p className="font-numbers text-gray-300">
              التحصيل {money(preview.before.total)} ← <b className="text-white">{money(preview.after.total)}</b> · خصم التسوية {money(preview.before.discount)} ←{" "}
              <b className="text-white">{money(preview.after.discount)}</b> · رصيد العميل {money(preview.before.remaining)} ← <b className="text-white">{money(preview.after.remaining)}</b>
            </p>
            {preview.warnings.map((w, i) => (
              <p key={i} className="font-bold text-statusAmber">
                ⚠ {toEnglishDigits(w)}
              </p>
            ))}
          </div>
        )}
        {error && <p className="font-bold text-statusRed">{error}</p>}
        {done && <p className="font-bold text-statusGreen">{done}</p>}
        <div className="flex gap-2">
          {!done && (
            <button
              type="button"
              disabled={busy || !(Number(amount) > 0)}
              onClick={() => call(preview ? "apply" : "preview")}
              className={`h-12 flex-1 rounded-xl text-[17px] font-extrabold disabled:opacity-50 ${preview ? "bg-statusGreen text-black" : "bg-brandBlue text-white"}`}
            >
              {busy ? "…" : preview ? "✅ تأكيد وتسجيل" : "👁️ معاينة"}
            </button>
          )}
          <button type="button" onClick={onClose} className="h-12 rounded-xl border border-cardBorder px-5 text-[16px] font-bold text-gray-300">
            {done ? "قفل" : "إلغاء"}
          </button>
        </div>
        <p className="text-[13px] text-gray-500">مفيش إلغاء من هنا — كل تعديل مستند جديد في ERPNext وبيتسجل في «✏️ التعديلات» وسجل العمليات. إلغاء تحصيل: من سجل العمليات (الأدمن) بس.</p>
      </div>
    </div>
  );
}

// ===== 🗑️ حذف تحصيل (الأدمن بس): معاينة الأثر ← "تأكيد" ← إلغاء في ERPNext - delete (admin only): impact → "تأكيد" → cancel =====
type DelPreview = {
  receiptNo: string;
  customer: string;
  rep: string;
  amount: number;
  docs: { doctype: string; name: string; url: string; role: string; amount: number | null; canCancel: boolean }[];
  invoices: { name: string; amount: number; url: string }[];
  accounts: { account: string; amount: number }[];
  warnings: string[];
  canDelete: boolean;
};
// ↩️ رجوع تحصيل دفعته ملغية من غير بديل (مستخدمين ALL): ضغطتين - restoring a cancelled collection (ALL users): two taps
export function RestoreButton({ c, className = "" }: { c: RepCollectionRow; className?: string }) {
  const can = useCan("collection_edit");
  const [state, setState] = useState<"idle" | "sure" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  if (!can || !c.gone) return null;
  const run = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (state === "idle") return setState("sure");
    setState("busy");
    setError(null);
    try {
      const res = await fetch("/api/sales/collection-edits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "restore", collection: c.id }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("idle");
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button type="button" disabled={state === "busy" || state === "done"} onClick={run} className={`whitespace-nowrap rounded-lg border border-statusRed bg-statusRed/20 px-2.5 py-0.5 text-[14px] font-extrabold text-white hover:bg-statusRed/40 disabled:opacity-60 max-[1023px]:min-h-[44px] ${className}`}>
        {state === "sure" ? "✅ اضغط تاني للتأكيد" : state === "busy" ? "⏳ بيرجع…" : state === "done" ? "✅ رجع" : "↩️ رجّعه"}
      </button>
      {error && <span className="text-[13px] font-bold text-statusRed">⛔ {error}</span>}
    </span>
  );
}

export function DeleteDialog({ c, onClose, onDone }: { c: RepCollectionRow; onClose: () => void; onDone: () => void }) {
  const [preview, setPreview] = useState<DelPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const post = (body: Record<string, unknown>) =>
    fetch("/api/sales/collection-delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collection: c.id, ...body }) }).then(async (res) => {
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    });
  useEffect(() => {
    post({ action: "preview" })
      .then((j) => setPreview(j.preview))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const j = await post({ action: "delete", confirm });
      setDone(j.cancelled?.length ? `✅ اتلغى في ERPNext: ${j.cancelled.join("، ")}` : "✅ اتشال من القوايم");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 below-hdr z-[70] flex items-center justify-center bg-black/70 p-3" onClick={onClose} role="dialog" aria-modal="true" aria-label="حذف التحصيل">
      <div className="flex max-h-full w-full max-w-[640px] flex-col gap-3 overflow-auto rounded-2xl border border-statusRed/50 bg-card p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[21px] font-extrabold text-white">
            🗑️ حذف التحصيل <span dir="ltr" className="font-numbers text-gray-400">{c.receiptNo}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder p-2 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="text-[15px] text-gray-300">
          {toEnglishDigits(c.customerName)} · <b className="font-numbers text-statusGreen">{money(c.amount || c.gone || 0)}</b> ج.م · {toEnglishDigits(c.repName)}
        </p>
        {!preview && !error && <p className="text-gray-400">بيحضّر المعاينة…</p>}
        {preview && (
          <div className="flex flex-col gap-2 text-[15px]">
            <div className="rounded-xl border border-cardBorder bg-background/50 p-3">
              <p className="mb-1 font-extrabold text-white">{preview.docs.length ? "هيتلغي في ERPNext (بالترتيب):" : "مفيش حاجة هتتلغي في ERPNext — هيتشال من القوايم بس"}</p>
              {preview.docs.map((d) => (
                <p key={d.name} className="flex flex-wrap items-center gap-2">
                  <a href={d.url} target="_blank" rel="noreferrer" dir="ltr" className="font-numbers text-sky-300 hover:underline">
                    {d.name} ↗
                  </a>
                  <span className="text-gray-300">{toEnglishDigits(d.role)}</span>
                  {d.amount !== null && <span className="font-numbers text-gray-400">{money(d.amount)}</span>}
                  {!d.canCancel && <span className="font-bold text-statusRed">مش بيتلغي</span>}
                </p>
              ))}
            </div>
            {preview.invoices.length > 0 && (
              <div className="rounded-xl border border-cardBorder bg-background/50 p-3">
                <p className="mb-1 font-extrabold text-white">فواتير هترجع مش مدفوعة:</p>
                {preview.invoices.map((i) => (
                  <p key={i.name}>
                    <a href={i.url} target="_blank" rel="noreferrer" dir="ltr" className="font-numbers text-sky-300 hover:underline">
                      {i.name} ↗
                    </a>{" "}
                    <span className="font-numbers text-statusAmber">+{money(i.amount)}</span>
                  </p>
                ))}
              </div>
            )}
            {preview.accounts.length > 0 && (
              <div className="rounded-xl border border-cardBorder bg-background/50 p-3">
                <p className="mb-1 font-extrabold text-white">الفلوس هتطلع من:</p>
                {preview.accounts.map((a) => (
                  <p key={a.account}>
                    {toEnglishDigits(a.account)} <b className="font-numbers text-statusRed">−{money(a.amount)}</b>
                  </p>
                ))}
              </div>
            )}
            {preview.warnings.map((w, i) => (
              <p key={i} className="font-bold text-statusAmber">
                {toEnglishDigits(w)}
              </p>
            ))}
          </div>
        )}
        {error && <p className="font-bold text-statusRed">{error}</p>}
        {done && <p className="font-bold text-statusGreen">{done}</p>}
        {preview?.canDelete && !done && (
          <div className="flex flex-col gap-2">
            <label className="text-[14px] text-gray-400">
              اكتب <b className="text-white">تأكيد</b> عشان تحذف
            </label>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="تأكيد الحذف" className="h-11 rounded-xl border border-cardBorder bg-background/70 px-3 text-[17px] text-white outline-none focus:border-statusRed" />
          </div>
        )}
        <div className="flex gap-2">
          {preview?.canDelete && !done && (
            <button type="button" disabled={busy || confirm.trim() !== "تأكيد"} onClick={run} className="h-12 flex-1 rounded-xl bg-statusRed text-[17px] font-extrabold text-white disabled:opacity-50">
              {busy ? "…" : preview.docs.length ? "🗑️ حذف (إلغاء في ERPNext)" : "🗑️ شيله من القوايم"}
            </button>
          )}
          <button type="button" onClick={onClose} className="h-12 rounded-xl border border-cardBorder px-5 text-[16px] font-bold text-gray-300">
            {done ? "قفل" : "رجوع"}
          </button>
        </div>
      </div>
    </div>
  );
}
