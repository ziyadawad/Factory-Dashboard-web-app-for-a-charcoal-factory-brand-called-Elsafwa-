"use client";

// 💵 تحصيلات مندوب (كارت المندوب ← «تفاصيل»): فلاتر سريعة (النهارده / امبارح / الأسبوع / الشهر) + اختيار شهر + اختيار يوم،
// ملخص فوق (الإجمالي، العدد، كل طريقة: نقدي / كل محفظة فودافون كاش / انستاباي، خصم التسوية)، متجمعة باليوم بإجمالي كل يوم، وكل
// تحصيل: الوقت، العميل، المنطقة، المبلغ، الطرق (كل جزء بمبلغه والمحفظة)، المديونية قبل ← بعد، رقم الإيصال، لينكات الـ Payment
// Entry، سجل التعديلات. ⬇️ صورة / PDF زي التقرير اليومي. ✏️ تغيير طريقة الدفع / تعديل المبلغ / 🏷️ خصم تسوية لمستخدمين ALL بس
// (السيرفر بيمنع الباقي، وكله بيتسجل في التعديلات وسجل العمليات). الإلغاء من سجل العمليات بس (الأدمن)
// A rep's collections: quick filters + a month + a day; a summary (total, count, per method, settlement discounts); grouped
// by day with day totals; each one with all its details and edit log. Image / PDF like the daily report. Edits for ALL users
// only (server-enforced, logged). Cancelling only from the admin log
import { opActorLabel } from "@/lib/actor-label";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { ExternalLink, X } from "lucide-react";
import { DateButton } from "./DatePick";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatTime12, toEnglishDigits } from "@/lib/format";
import { cairoToday, lastMonths } from "@/lib/cairo-day";
import { useCanMoney, useShareScope, useViewer } from "@/lib/share-context";
import type { RepCollectionRow } from "@/lib/rep-types";
import { downloadPdf, downloadPng } from "./DayReport";
import { DateMoveButton } from "./DateMoveDialog";
import { ReceiptPrintButton } from "./ReceiptPrint";

type Range = "today" | "yesterday" | "week" | "month" | "day";
export type CollectionsData = {
  available: boolean;
  range: Range;
  month: string;
  from: string;
  to: string;
  collections: RepCollectionRow[];
  totals: { count: number; amount: number };
  byRep: Record<string, { count: number; amount: number }>;
};
export type CollectionsSummary = {
  available: boolean;
  month: string;
  byRep: Record<string, { month: number; monthCount: number; today: number; todayCount: number; pending?: number; pendingCount?: number }>;
  total: { month: number; count: number; today: number };
};
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const QUICK: [Range, string][] = [
  ["today", "النهارده"],
  ["yesterday", "امبارح"],
  ["week", "الأسبوع"],
  ["month", "الشهر"],
];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const WALLETS = dashboardConfig.wallets.accounts.filter((a) => a.kind === "cash");
const newKey = () => `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
// الطريقة للملخص: نقدي / كل محفظة لوحدها / انستاباي - the method for the summary: cash / each wallet / InstaPay
const methodKey = (p: RepCollectionRow["parts"][number]) => (p.method === "cash" ? "💵 نقدي" : p.label.split(" · ")[0]);

type Preview = { kind: string; summary: string; docs: string[]; before: { total: number; discount: number; remaining: number }; after: { total: number; discount: number; remaining: number }; warnings: string[] };

// ===== ✏️ نافذة التعديل: معاينة ← تأكيد - the edit dialog: preview → confirm =====
function EditDialog({ c, onClose, onDone }: { c: RepCollectionRow; onClose: () => void; onDone: () => void }) {
  const posted = c.parts.filter((p) => p.state === "posted" && p.amount > 0);
  const [kind, setKind] = useState<"col_method" | "col_amount" | "col_discount">("col_method");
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
          {WALLETS.map((w) => (
            <option key={w.accountNumber} value={w.accountNumber}>
              {w.label}
            </option>
          ))}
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
function DeleteDialog({ c, onClose, onDone }: { c: RepCollectionRow; onClose: () => void; onDone: () => void }) {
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
      setDone(`✅ اتلغى في ERPNext: ${(j.cancelled ?? []).join("، ")}`);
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
          {toEnglishDigits(c.customerName)} · <b className="font-numbers text-statusGreen">{money(c.amount)}</b> ج.م · {toEnglishDigits(c.repName)}
        </p>
        {!preview && !error && <p className="text-gray-400">بيحضّر المعاينة…</p>}
        {preview && (
          <div className="flex flex-col gap-2 text-[15px]">
            <div className="rounded-xl border border-cardBorder bg-background/50 p-3">
              <p className="mb-1 font-extrabold text-white">هيتلغي في ERPNext (بالترتيب):</p>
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
              {busy ? "…" : "🗑️ حذف (إلغاء في ERPNext)"}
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

// ===== ⬇️ الصفحة البيضا للصورة / PDF (ستايل inline زي التقرير اليومي) - the white page for the image / PDF =====
function PrintPage({ rows, title, sub, methods, total, count, discount, pageRef }: { rows: RepCollectionRow[]; title: string; sub: string; methods: [string, number][]; total: number; count: number; discount: number; pageRef: React.Ref<HTMLDivElement> }) {
  const td: React.CSSProperties = { fontSize: 12, padding: "3px 5px", borderBottom: "1px solid #e2ddd5", textAlign: "center", verticalAlign: "middle", lineHeight: 1.35 };
  const th: React.CSSProperties = { background: "#c9500a", color: "#fff", fontWeight: 800, fontSize: 11.5, padding: "3px 5px", whiteSpace: "nowrap" };
  const days = groupByDay(rows);
  return (
    <div ref={pageRef} dir="rtl" style={{ width: 794, minHeight: 1123, background: "#fff", color: "#1d2230", padding: 28, boxSizing: "border-box", fontFamily: "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "3px solid #e8700f", paddingBottom: 6 }}>
        <span style={{ fontSize: 22, fontWeight: 900 }}>💵 {title}</span>
        <span style={{ fontSize: 13, color: "#5b6577", fontWeight: 700 }}>{sub}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
        {[["الإجمالي", `${money(total)} ج.م`], ["العدد", String(count)], ...methods.map(([k, v]) => [k, money(v)]), ...(discount > 0 ? [["🏷️ خصم تسوية", money(discount)]] : [])].map(([k, v]) => (
          <div key={k} style={{ border: "1px solid #e2ddd5", borderRadius: 8, padding: "4px 10px", background: "#fbfaf8" }}>
            <div style={{ fontSize: 11, color: "#5b6577", fontWeight: 700 }}>{k}</div>
            <div style={{ fontSize: 16, fontWeight: 900 }}>{v}</div>
          </div>
        ))}
      </div>
      {days.map(([day, list]) => (
        <div key={day}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 900, margin: "10px 0 4px", borderBottom: "2px solid #e8700f" }}>
            <span>{day.split("-").reverse().join("-")}</span>
            <span style={{ color: "#15803d" }}>{money(list.reduce((s, r) => s + r.amount, 0))} ج.م</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["الوقت", "العميل", "المنطقة", "المبلغ", "الطريقة", "المديونية قبل ← بعد", "الإيصال"].map((h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.id} data-row style={{ background: i % 2 ? "#f7f8fa" : "#fff" }}>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{formatTime12(r.time, true)}</td>
                  <td style={{ ...td, textAlign: "start", fontWeight: 700 }}>{toEnglishDigits(r.customerName)}</td>
                  <td style={{ ...td, fontSize: 11 }}>{toEnglishDigits(r.area ?? "")}</td>
                  <td style={{ ...td, fontWeight: 800, color: "#15803d" }}>{money(r.amount)}</td>
                  <td style={{ ...td, textAlign: "start", fontSize: 11 }}>
                    {r.parts
                      .filter((p) => p.amount > 0 && p.state === "posted")
                      .map((p, j) => (
                        <div key={j}>
                          {p.label} <b>{money(p.amount)}</b>
                        </div>
                      ))}
                    {(r.discount ?? 0) > 0 && <div style={{ color: "#b45309" }}>🏷️ خصم تسوية {money(r.discount!)}</div>}
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {r.before === null || r.before === undefined ? "—" : money(r.before)} ← {r.after === null || r.after === undefined ? "—" : money(r.after)}
                  </td>
                  <td style={{ ...td, fontSize: 10.5, color: "#5b6577" }}>{r.receiptNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {rows.length === 0 && <p style={{ textAlign: "center", color: "#5b6577", marginTop: 30 }}>مفيش تحصيلات</p>}
    </div>
  );
}
function groupByDay(rows: RepCollectionRow[]): [string, RepCollectionRow[]][] {
  const m = new Map<string, RepCollectionRow[]>();
  for (const r of rows) m.set(r.date, [...(m.get(r.date) ?? []), r]);
  return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
}

export default function CollectionsPanel({ repId, repName, onClose }: { repId: string; repName?: string; onClose: () => void }) {
  const canMoney = useCanMoney();
  const viewer = useViewer();
  const share = useShareScope();
  const isAdmin = viewer.admin && !share;
  const [deleting, setDeleting] = useState<RepCollectionRow | null>(null);
  const [range, setRange] = useState<Range>("today");
  const [month, setMonth] = useState(() => cairoToday().slice(0, 7));
  const [day, setDay] = useState(() => cairoToday());
  const [data, setData] = useState<(CollectionsData & { q: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useRefreshSignal(() => setTick((t) => t + 1)); // 🔄 تحديث البيانات - refresh data
  const [editing, setEditing] = useState<RepCollectionRow | null>(null);
  const [openEdits, setOpenEdits] = useState<number | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const query = `rep=${encodeURIComponent(repId)}&range=${range}${range === "month" ? `&month=${month}` : ""}${range === "day" ? `&day=${day}` : ""}`;
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError(null);
    fetch(`/api/sales/collections?${query}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        if (!stopped) setData({ ...(body as CollectionsData), q: query });
      })
      .catch((e) => !stopped && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !stopped && setLoading(false));
    return () => {
      stopped = true;
    };
  }, [query, tick]);
  // 🔄 كل 30 ثانية والشيت مفتوح (والتاب ظاهر)، وأول ما التاب يرجع يظهر: اللي اتعمل من ثواني يبان من غير قفل وفتح
  // Every 30 s while the sheet is open (and the tab visible), and as soon as the tab shows again: what was made seconds ago
  // appears without closing and reopening
  useEffect(() => {
    const bump = () => document.visibilityState === "visible" && setTick((t) => t + 1);
    const id = window.setInterval(bump, 60_000);
    document.addEventListener("visibilitychange", bump);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", bump);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !editing && !deleting && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, editing, deleting]);
  const shown = data?.q === query ? data : null;
  const rows = useMemo(() => (shown?.collections ?? []).filter((r) => r.amount > 0 || r.failed > 0), [shown]);
  const methods = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) for (const p of r.parts) if (p.state === "posted" && p.amount > 0) m.set(methodKey(p), (m.get(methodKey(p)) ?? 0) + p.amount);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const discount = rows.reduce((s, r) => s + (r.discount ?? 0), 0);
  const total = shown?.totals.amount ?? 0;
  const count = shown?.totals.count ?? 0;
  const periodText =
    range === "day" ? day.split("-").reverse().join("-") : range === "month" ? monthLabel(month) : range === "week" ? "آخر 7 أيام" : range === "yesterday" ? "امبارح" : "النهارده";
  const title = `تحصيلات ${repName ? toEnglishDigits(repName) : ""}`;
  const fileName = `تحصيلات-${repName ?? repId}-${shown?.from ?? ""}${shown && shown.to !== shown.from ? `_${shown.to}` : ""}`.replace(/[\\/:*?"<>|]+/g, " ");
  const exportAs = async (kind: "png" | "pdf") => {
    if (!pageRef.current) return;
    setExporting(kind);
    try {
      await (kind === "png" ? downloadPng(pageRef.current, fileName) : downloadPdf(pageRef.current, fileName));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(null);
    }
  };
  const days = groupByDay(rows);
  const thisMonth = cairoToday().slice(0, 7);
  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-[15px] font-bold ${active ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300 hover:text-white"}`;

  return (
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التحصيلات">
      <div className="relative flex max-h-full w-full max-w-[1150px] flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2 border-b border-cardBorder px-4 py-3 sm:px-5">
          <h2 className="text-[22px] font-extrabold text-white sm:text-[24px]">💵 التحصيلات{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === "month") setMonth(thisMonth);
                  setRange(id);
                }}
                className={chip(range === id && (id !== "month" || month === thisMonth))}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setRange("month");
            }}
            aria-label="الشهر"
            className="h-9 rounded-xl border border-cardBorder bg-background/70 px-2 text-[15px] font-bold text-white"
          >
            {lastMonths(12).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <DateButton
            value={day}
            max={cairoToday()}
            active={range === "day"}
            title="اختار اليوم"
            onChange={(d) => {
              if (!d) return;
              setDay(d);
              setRange("day");
            }}
          />
          <span className="flex-1" />
          {loading && <span className="text-[14px] text-gray-400">بيحمّل…</span>}
          <button type="button" disabled={!shown || !!exporting} onClick={() => exportAs("png")} className="rounded-xl border border-cardBorder px-3 py-1.5 text-[14px] font-bold text-gray-200 hover:text-white disabled:opacity-50">
            {exporting === "png" ? "…" : "🖼️ صورة"}
          </button>
          <button type="button" disabled={!shown || !!exporting} onClick={() => exportAs("pdf")} className="rounded-xl border border-cardBorder px-3 py-1.5 text-[14px] font-bold text-gray-200 hover:text-white disabled:opacity-50">
            {exporting === "pdf" ? "…" : "📄 PDF"}
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* الملخص - the summary */}
        <div className="flex flex-wrap gap-2 px-4 pt-3 sm:px-5">
          {(
            [
              [`الإجمالي — ${periodText}`, shown ? `${money(total)} ج.م` : "—", "text-statusGreen"],
              ["عدد التحصيلات", shown ? String(count) : "—", "text-white"],
              ...methods.map(([k, v]) => [toEnglishDigits(k), money(v), "text-gray-100"]),
              ...(discount > 0 ? [["🏷️ خصم تسوية", money(discount), "text-statusAmber"]] : []),
            ] as [string, string, string][]
          ).map(([label, value, cls]) => (
            <div key={label} className="min-w-[130px] rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5">
              <p className="text-[13px] font-semibold text-gray-400">{label}</p>
              <p className={`font-numbers text-[21px] font-extrabold ${cls}`}>{value}</p>
            </div>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-5">
          {error && <p className="py-6 text-center text-lg text-statusRed">{error}</p>}
          {shown && !shown.available && <p className="py-6 text-center text-lg text-statusAmber">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {shown?.available && rows.length === 0 && <p className="py-6 text-center text-lg text-gray-400">مفيش تحصيلات — {periodText}</p>}
          {days.map(([d, list]) => (
            <div key={d} className="mb-3">
              <p className="sticky top-0 z-[1] flex items-baseline justify-between border-b-2 border-brandOrange/60 bg-card py-1 text-[16px] font-extrabold text-white">
                <span dir="ltr" className="font-numbers">{d.split("-").reverse().join("-")}</span>
                <span>
                  <span className="font-numbers text-statusGreen">{money(list.reduce((s, r) => s + r.amount, 0))}</span> ج.م · <span className="font-numbers">{list.length}</span>
                </span>
              </p>
              <table data-m-cards className="w-full min-w-[900px] border-separate border-spacing-y-1.5 text-[15px]">
                <thead>
                  <tr className="text-[13px] text-gray-400">
                    <th className="px-2 text-start font-semibold">الوقت / الإيصال</th>
                    <th className="px-2 text-start font-semibold">العميل / المنطقة</th>
                    <th className="px-2 text-start font-semibold">المبلغ</th>
                    <th className="px-2 text-start font-semibold">الطريقة / Payment Entry</th>
                    <th className="px-2 text-start font-semibold">المديونية قبل ← بعد</th>
                    <th className="px-2 text-start font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id} className="bg-background/50 align-top">
                      <td className="rounded-s-xl px-2 py-2 font-numbers text-gray-300">
                        <span className="block whitespace-nowrap">{formatTime12(c.time, true)}</span>
                        <span dir="ltr" className="block text-[12px] text-gray-500">{c.receiptNo}</span>
                        <ReceiptPrintButton url={`/api/sales/collections?receipt=${c.id}`} label="🖨️" className="mt-1 rounded-md border border-cardBorder px-1.5 text-[13px] text-gray-300 hover:text-white" />
                      </td>
                      <td className="px-2 py-2">
                        <span className="font-bold text-white">{toEnglishDigits(c.customerName)}</span>
                        {c.area && <span className="block text-[13px] text-gray-400">📍 {toEnglishDigits(c.area)}</span>}
                        {c.note && <span className="block text-[13px] text-gray-400">📝 {c.note}</span>}
                      </td>
                      <td className="px-2 py-2 font-numbers text-[17px] font-extrabold text-statusGreen">
                        {money(c.amount > 0 ? c.amount : c.failed)}
                        {(c.discount ?? 0) > 0 && <span className="block text-[13px] font-bold text-statusAmber">🏷️ خصم {money(c.discount!)}</span>}
                        {(c.discountFailed ?? 0) > 0 && <span className="block text-[12px] font-bold text-statusRed">⚠ خصم {money(c.discountFailed!)} ما اتسجلش</span>}
                      </td>
                      <td className="px-2 py-2">
                        <span className="flex flex-col gap-1">
                          {c.parts.map((p, i) => (
                            <span key={i} className={`flex flex-wrap items-center gap-1.5 ${p.amount > 0 ? "" : "opacity-50"}`}>
                              <span className={p.state === "posted" ? "text-gray-200" : "text-statusRed"}>{toEnglishDigits(p.label)}</span>
                              <span className="font-numbers text-gray-400">{money(p.amount)}</span>
                              {p.via && <span className="text-[12px] text-sky-300">{p.via}</span>}
                              {p.reduced ? <span className="text-[12px] text-statusAmber">(اتشال {money(p.reduced)})</span> : null}
                              {p.pe &&
                                (p.peUrl ? (
                                  <a href={p.peUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-brandBlue/50 px-1.5 font-numbers text-[13px] text-sky-300 hover:bg-brandBlue/15" dir="ltr">
                                    {p.pe} <ExternalLink size={12} />
                                  </a>
                                ) : (
                                  <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{p.pe}</span>
                                ))}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="px-2 py-2 font-numbers whitespace-nowrap text-gray-300">
                        {c.before === null || c.before === undefined ? "—" : money(c.before)} ← <b className="text-white">{c.after === null || c.after === undefined ? "—" : money(c.after)}</b>
                      </td>
                      <td className="rounded-e-xl px-2 py-2">
                        <span className="flex flex-col items-start gap-1.5">
                          <span
                            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-extrabold ${
                              c.status === "posted" ? "bg-statusGreen/15 text-statusGreen" : c.status === "posting" ? "bg-sky-400/15 text-sky-300" : "bg-statusRed/15 text-statusRed"
                            }`}
                          >
                            {c.status === "posted" ? "✅ اتسجل" : c.status === "posting" ? "بيتسجل…" : c.status === "partial" ? "⚠ جزء ما اتسجلش" : "⚠ ما اتسجلش"}
                          </span>
                          {(c.edits?.length ?? 0) > 0 && (
                            <button type="button" onClick={() => setOpenEdits(openEdits === c.id ? null : c.id)} className="whitespace-nowrap rounded-full border border-sky-400/50 px-2 text-[13px] font-bold text-sky-300">
                              ✏️ التعديلات ({c.edits!.length})
                            </button>
                          )}
                          {isAdmin && c.amount > 0 && (
                            <button type="button" onClick={() => setDeleting(c)} className="whitespace-nowrap rounded-full border border-statusRed/60 bg-statusRed/10 px-2.5 text-[13px] font-extrabold text-statusRed hover:bg-statusRed/20">
                              🗑️ حذف
                            </button>
                          )}
                          {c.amount > 0 && c.status === "posted" && <DateMoveButton target={{ kind: "collection", id: c.id }} className="rounded-full" />}
                          {canMoney && c.amount > 0 && (
                            <button type="button" onClick={() => setEditing(c)} className="whitespace-nowrap rounded-full border border-brandOrange/60 bg-brandOrange/10 px-2.5 text-[13px] font-extrabold text-brandOrange hover:bg-brandOrange/20">
                              ✏️ تعديل
                            </button>
                          )}
                        </span>
                        {openEdits === c.id && (
                          <ul className="mt-2 flex min-w-[260px] flex-col gap-1 text-[13px]">
                            {c.edits!.map((e) => (
                              <li key={e.id} className="rounded-lg border border-cardBorder bg-card px-2 py-1">
                                <span className={e.status === "done" ? "text-statusGreen" : e.status === "posting" ? "text-statusAmber" : "text-statusRed"}>
                                  {e.status === "done" ? "✅" : e.status === "posting" ? "⏳" : "⚠"}
                                </span>{" "}
                                <span className="text-gray-200">{toEnglishDigits(e.summary)}</span>
                                <span className="block text-gray-500">
                                  {opActorLabel(toEnglishDigits(e.by), e.byRole === "rep" ? "rep" : "user")} ·{" "}
                                  {new Date(e.at).toLocaleString("en-GB", { timeZone: "Africa/Cairo", hour12: true, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                                </span>
                                {e.docs.map((d) =>
                                  d.url ? (
                                    <a key={d.name} href={d.url} target="_blank" rel="noreferrer" dir="ltr" className="me-2 font-numbers text-sky-300 hover:underline">
                                      {d.name} ↗
                                    </a>
                                  ) : (
                                    <span key={d.name} dir="ltr" className="me-2 font-numbers text-gray-400">
                                      {d.name}
                                    </span>
                                  )
                                )}
                                {e.error && <span className="block text-statusRed">{e.error}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
      {/* الصفحة البيضا للتصدير (برّه الشاشة) - the white page for export (off screen) */}
      <div aria-hidden style={{ position: "fixed", left: -10000, top: 0 }}>
        <PrintPage rows={rows} title={title} sub={periodText} methods={methods} total={total} count={count} discount={discount} pageRef={pageRef} />
      </div>
      {deleting && <DeleteDialog c={deleting} onClose={() => setDeleting(null)} onDone={() => setTick((t) => t + 1)} />}
      {editing && <EditDialog c={editing} onClose={() => setEditing(null)} onDone={() => setTick((t) => t + 1)} />}
    </div>
  );
}
