"use client";

// 🛡️ صفحة 9 (للأدمن بس): سجل العمليات. كل عملية من أي حد، الأحدث الأول، بتتحدث كل 30 ثانية. فلاتر بالتاريخ / الشخص /
// النوع / البحث، والأحمر = فشلت أو غريبة. ✏️ بيفتح أداة التصحيح المناسبة (مفيش تعديل مباشر لمستند معتمد)، و🗑️ بيمسح
// سجل الأبلكيشن (Neon) أو بيلغي المستند في ERPNext بعد معاينة وكتابة "تأكيد"
// Page 9 (admin only): the operations log. Every action by anyone, newest first, refreshed every 30 s. Filters by date /
// person / type / search; red = failed or unusual. ✏️ opens the matching correction tool (no direct edits of submitted
// docs); 🗑️ deletes an app record (Neon) or cancels the document in ERPNext after a preview and typing "تأكيد"
import { useMemo, useState } from "react";
import { ExternalLink, RefreshCw, Search, X } from "lucide-react";
import { usePolling } from "@/lib/usePolling";
import { OP_LABELS } from "@/lib/ops-labels";
import type { OpRow } from "@/lib/ops-log";
import type { CancelPreview } from "@/lib/audit-admin";
import InvoicePaymentsBox from "../InvoicePayments";

type Data = { from: string; to: string; rows: OpRow[]; actors: string[]; actions: string[] };
const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as Data;
};
const post = async (body: Record<string, unknown>) => {
  const res = await fetch("/api/audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out;
};

// ===== التواريخ بتوقيت القاهرة - Cairo dates =====
const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
type Range = "today" | "yesterday" | "week" | "month" | "custom";
function rangeOf(range: Range, custom: { from: string; to: string }) {
  const today = cairoDay();
  if (range === "yesterday") return { from: shift(today, -1), to: shift(today, -1) };
  if (range === "week") return { from: shift(today, -6), to: today };
  if (range === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  if (range === "custom") return custom;
  return { from: today, to: today };
}
// "03:13:50 م · 23/12" بتوقيت القاهرة - in Cairo time
function time(iso: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value])
  );
  return `${parts.hour}:${parts.minute}:${parts.second} ${String(parts.dayPeriod).toLowerCase().startsWith("p") ? "م" : "ص"} · ${parts.day}/${parts.month}`;
}
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

const SOURCES: Record<string, string> = { dashboard: "🖥️ الداشبورد", rep: "📱 أبلكيشن المناديب", operator: "🔥 الأوبريتر", share: "🔗 لينك مشاركة", website: "🌐 الموقع" };
const FLAGS: Record<string, string> = { big_discount: "خصم كبير", old_invoice: "فاتورة قديمة", many_failed_logins: "دخول غلط كتير" };

// ✏️ أداة التصحيح لكل نوع - the correction tool per type
const INVOICE_ACTIONS = new Set(["invoice", "add_on", "discount_edit", "return", "payment_change", "to_credit", "to_paid", "cancel_request", "edit_request", "cancel_request_decision", "transfer_submit", "transfer_decision"]);
function editHref(row: OpRow): string | null {
  if (["kiln_status", "batch_edit", "operator_exit", "scale"].includes(row.action)) return "/?page=production";
  if (["van_load", "van_load_decision", "order_request", "order_status", "order_cancel", "settlement", "addons_seen", "collection"].includes(row.action)) return "/?page=sales";
  if (row.action.startsWith("customer") || row.action === "rep_customer") return "/customers";
  return null;
}

export default function AuditLogPage({ active }: { active: boolean }) {
  const [range, setRange] = useState<Range>("today");
  const [custom, setCustom] = useState(() => ({ from: shift(cairoDay(), -7), to: cairoDay() }));
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [onlyRed, setOnlyRed] = useState(false);
  const { from, to } = rangeOf(range, custom);
  const params = new URLSearchParams({ from, to, ...(actor ? { actor } : {}), ...(action ? { action } : {}), ...(query ? { q: query } : {}) });
  const { data, error, mutate, isValidating } = usePolling<Data>(`/api/audit?${params}`, fetcher, 30_000, active, { keepPreviousData: true });
  const [invoice, setInvoice] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ row: OpRow; doc: { doctype: string; name: string } } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !onlyRed || r.status === "failed" || r.flags.length > 0), [data, onlyRed]);
  const failed = (data?.rows ?? []).filter((r) => r.status === "failed").length;
  const unusual = (data?.rows ?? []).filter((r) => r.flags.length > 0).length;

  const remove = async (row: OpRow) => {
    const what = row.target ? "السجل ده من الأبلكيشن (Neon)" : "السطر ده من السجل";
    if (!window.confirm(`🗑️ تمسح ${what}؟\n${OP_LABELS[row.action] ?? row.action} — ${row.actor}\n(المسح نفسه بيتسجل)`)) return;
    try {
      const out = await post({ action: "delete", row: row.id });
      setNotice(`✅ ${out.summary}`);
      mutate();
    } catch (e) {
      setNotice(`⚠️ ${e instanceof Error ? e.message : "فشل"}`);
    }
  };

  const chip = (on: boolean) => `px-3 py-1.5 rounded-xl border text-[14px] font-bold whitespace-nowrap ${on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"}`;
  return (
    <div className="h-full flex flex-col gap-3 min-h-0" dir="rtl">
      {/* الفلاتر - the filters */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-2xl border border-cardBorder bg-card px-3 py-2">
        <h2 className="text-[20px] font-extrabold text-white me-2">🛡️ سجل العمليات</h2>
        {(
          [
            ["today", "النهارده"],
            ["yesterday", "امبارح"],
            ["week", "الأسبوع"],
            ["month", "الشهر"],
            ["custom", "من / لـ"],
          ] as [Range, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" className={chip(range === id)} onClick={() => setRange(id)}>
            {label}
          </button>
        ))}
        {range === "custom" && (
          <span className="flex items-center gap-1 text-gray-300 text-[14px]">
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="rounded-lg bg-background border border-cardBorder px-2 py-1 text-white" />
            ←
            <input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="rounded-lg bg-background border border-cardBorder px-2 py-1 text-white" />
          </span>
        )}
        <select value={actor} onChange={(e) => setActor(e.target.value)} className="rounded-xl bg-background border border-cardBorder px-2 py-1.5 text-white text-[14px] max-w-[200px]" aria-label="الشخص">
          <option value="">👤 كل الناس</option>
          {(data?.actors ?? []).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-xl bg-background border border-cardBorder px-2 py-1.5 text-white text-[14px] max-w-[220px]" aria-label="النوع">
          <option value="">⚙️ كل الأنواع</option>
          {(data?.actions ?? []).map((a) => (
            <option key={a} value={a}>
              {OP_LABELS[a] ?? a}
            </option>
          ))}
        </select>
        <form
          className="flex items-center gap-1 rounded-xl bg-background border border-cardBorder px-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q.trim());
          }}
        >
          <Search className="w-4 h-4 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث: فاتورة، عميل، مستند…" className="bg-transparent py-1.5 text-white text-[14px] outline-none w-[200px]" />
          {query && (
            <button type="button" onClick={() => (setQ(""), setQuery(""))} aria-label="امسح البحث">
              <X className="w-4 h-4 text-gray-400" />
            </button>
          )}
        </form>
        <button type="button" className={chip(onlyRed)} onClick={() => setOnlyRed(!onlyRed)}>
          🔴 الأحمر بس ({failed + unusual})
        </button>
        <span className="ms-auto flex items-center gap-2 text-[13px] text-gray-400">
          {data && <span className="font-numbers">{rows.length} عملية</span>}
          <button type="button" onClick={() => mutate()} className="p-1.5 rounded-lg border border-cardBorder hover:bg-cardBorder" title="تحديث (كل 30 ثانية لوحده)" aria-label="تحديث">
            <RefreshCw className={`w-4 h-4 ${isValidating ? "animate-spin" : ""}`} />
          </button>
        </span>
      </div>
      {notice && (
        <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-start rounded-xl border border-cardBorder bg-card px-3 py-2 text-white text-[15px]">
          {notice} <span className="text-gray-500">✕</span>
        </button>
      )}

      {/* الجدول - the table */}
      <div className="flex-1 min-h-0 overflow-auto rounded-2xl border border-cardBorder bg-card">
        {!data ? (
          <p className="p-6 text-center text-gray-400">{error ? `مش قادر أقرا السجل — ${error.message}` : "جاري التحميل..."}</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-gray-400">مفيش عمليات في الفترة دي 👌</p>
        ) : (
          <table className="w-full text-[14px] border-separate border-spacing-0">
            <thead className="sticky top-0 bg-card z-10">
              <tr className="text-gray-400 text-start">
                {["الوقت", "مين", "منين", "العملية", "المبلغ / الكمية", "التفاصيل", "مستندات ERPNext", "قبل ← بعد", ""].map((h) => (
                  <th key={h} className="px-2 py-2 text-start font-bold border-b border-cardBorder whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const red = row.status === "failed" || row.flags.length > 0;
                const href = editHref(row);
                const canInvoice = !!row.invoice && INVOICE_ACTIONS.has(row.action);
                const cancelDocs = row.docs.filter((d) => d.doctype !== "Stock Entry" || row.action === "van_load_decision" || row.action === "van_load");
                return (
                  <tr key={row.id} className={red ? "bg-statusRed/10" : "odd:bg-background/30"}>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap font-numbers text-gray-300">
                      {time(row.at)}
                    </td>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap font-bold text-white">{row.actor}</td>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap text-gray-300">{SOURCES[row.source] ?? row.source}</td>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap">
                      <span className={red ? "text-statusRed font-bold" : "text-gray-100"}>{OP_LABELS[row.action] ?? row.action}</span>
                      {row.status === "failed" && <span className="ms-1 text-[12px] text-statusRed font-numbers">✗ {row.http ?? ""}</span>}
                      {row.flags.map((f) => (
                        <span key={f} className="ms-1 rounded-full border border-statusRed/60 px-1.5 text-[11px] text-statusRed">
                          {FLAGS[f] ?? f}
                        </span>
                      ))}
                    </td>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap font-numbers text-white">
                      {row.amount !== null && <span>{money(row.amount)} ج</span>}
                      {row.qty !== null && <span className="ms-1 text-gray-400">· {money(row.qty)}</span>}
                    </td>
                    <td className="px-2 py-1.5 align-top text-gray-300 max-w-[420px]">
                      <span className="line-clamp-2 break-words" title={row.summary}>
                        {row.summary}
                      </span>
                      {row.invoice && <span className="block text-[12px] text-gray-500 font-numbers" dir="ltr">{row.invoice}</span>}
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      <div className="flex flex-col gap-0.5">
                        {row.docs.map((d) => (
                          <a key={d.name} href={d.url ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:underline font-numbers text-[13px] whitespace-nowrap" dir="ltr" title="افتح في ERPNext">
                            {d.name} <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 align-top text-[13px] text-gray-300 whitespace-nowrap font-numbers">
                      {row.before && row.after
                        ? Object.keys({ ...row.before, ...row.after }).map((k) => (
                            <span key={k} className="block">
                              {k}: {String(row.before?.[k] ?? "—")} ← <b className="text-white">{String(row.after?.[k] ?? "—")}</b>
                            </span>
                          ))
                        : "—"}
                    </td>
                    <td className="px-2 py-1.5 align-top whitespace-nowrap">
                      <div className="flex gap-1 justify-end">
                        {canInvoice ? (
                          <button type="button" onClick={() => setInvoice(row.invoice)} className="px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100" title="أدوات تصحيح الفاتورة (خصم / مرتجع / طريقة الدفع / آجل)">
                            ✏️ تعديل
                          </button>
                        ) : href ? (
                          <a href={href} className="px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100" title="افتح الشاشة اللي بتتصحح منها">
                            ✏️ تعديل
                          </a>
                        ) : null}
                        {row.action !== "admin_cancel" && row.action !== "admin_delete" && (row.target || cancelDocs.length > 0 || row.docs.length === 0) && (
                          <button
                            type="button"
                            onClick={() => (row.target || row.docs.length === 0 ? remove(row) : setCancelling({ row, doc: cancelDocs[0] }))}
                            className="px-2 py-1 rounded-lg border border-statusRed/50 text-statusRed hover:bg-statusRed/10 text-[13px] font-bold"
                            title={row.target ? "مسح السجل من الأبلكيشن (Neon)" : row.docs.length ? "إلغاء في ERPNext (بعد المعاينة)" : "مسح السطر من السجل"}
                          >
                            🗑️ {row.target || row.docs.length === 0 ? "مسح" : "إلغاء"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {invoice && (
        <Modal title={`✏️ تصحيح الفاتورة ${invoice}`} onClose={() => (setInvoice(null), mutate())}>
          <InvoicePaymentsBox invoice={invoice} />
        </Modal>
      )}
      {cancelling && (
        <CancelDialog
          row={cancelling.row}
          initial={cancelling.doc}
          onClose={(done) => {
            setCancelling(null);
            if (done) {
              setNotice(`✅ اتلغى ${done} في ERPNext`);
              mutate();
            }
          }}
        />
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 top-[var(--hdr-h,0px)] z-50 bg-black/70 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-3xl max-h-full overflow-auto rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()} dir="rtl">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[20px] font-extrabold text-white">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-cardBorder" aria-label="اقفل">
            <X className="w-5 h-5 text-gray-300" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// 🛡️ الإلغاء في ERPNext: معاينة اللي هيرجع، وبعدين كتابة "تأكيد" - cancelling in ERPNext: preview what reverses, then type "تأكيد"
function CancelDialog({ row, initial, onClose }: { row: OpRow; initial: { doctype: string; name: string }; onClose: (done: string | null) => void }) {
  const [doc, setDoc] = useState(initial);
  const [preview, setPreview] = useState<CancelPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = `${doc.doctype}/${doc.name}`;
  if (loadedFor !== key) {
    setLoadedFor(key);
    setPreview(null);
    setError(null);
    post({ action: "preview", doctype: doc.doctype, name: doc.name })
      .then((out) => setPreview(out.preview))
      .catch((e) => setError(e instanceof Error ? e.message : "فشل"));
  }
  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await post({ action: "cancel", doctype: doc.doctype, name: doc.name, confirm: typed, row: row.id });
      onClose(doc.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "فشل");
      setBusy(false);
    }
  };
  return (
    <Modal title={`🗑️ إلغاء في ERPNext — ${doc.name}`} onClose={() => onClose(null)}>
      {row.docs.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {row.docs.map((d) => (
            <button key={d.name} type="button" onClick={() => (setDoc(d), setTyped(""))} className={`px-2 py-1 rounded-lg border text-[13px] font-numbers ${d.name === doc.name ? "border-brandOrange text-white" : "border-cardBorder text-gray-300"}`} dir="ltr">
              {d.name}
            </button>
          ))}
        </div>
      )}
      {!preview ? (
        <p className="text-gray-400">{error ? `⚠️ ${error}` : "بيجهز المعاينة من ERPNext…"}</p>
      ) : (
        <div className="flex flex-col gap-3 text-[15px] text-gray-200">
          <p>
            <b className="text-white">{preview.doctype}</b>{" "}
            <a href={preview.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline font-numbers" dir="ltr">
              {preview.name}
            </a>{" "}
            {preview.title && `— ${preview.title}`} {preview.date && <span className="font-numbers text-gray-400">({preview.date})</span>}
            {preview.amount !== null && <b className="ms-2 font-numbers text-white">{money(preview.amount)} ج</b>}
          </p>
          {preview.warnings.map((w) => (
            <p key={w} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-statusAmber">
              {w}
            </p>
          ))}
          {preview.blockers.length > 0 && (
            <div>
              <h4 className="font-bold text-statusRed">🔗 لازم يتلغوا الأول:</h4>
              {preview.blockers.map((b) => (
                <a key={b.name} href={b.url} target="_blank" rel="noopener noreferrer" className="block text-sky-300 hover:underline font-numbers" dir="ltr">
                  {b.doctype} {b.name}
                </a>
              ))}
            </div>
          )}
          {preview.money.length > 0 && (
            <div>
              <h4 className="font-bold text-white">💰 الفلوس اللي هترجع (القيد بالعكس):</h4>
              {preview.money.map((m) => (
                <p key={`${m.account}|${m.party}`} className="font-numbers">
                  {m.account}
                  {m.party ? ` (${m.party})` : ""}: {m.debit > 0 ? `مدين ${money(m.debit)}` : ""} {m.credit > 0 ? `دائن ${money(m.credit)}` : ""}
                </p>
              ))}
            </div>
          )}
          {preview.stock.length > 0 && (
            <div>
              <h4 className="font-bold text-white">📦 المخزون اللي هيرجع:</h4>
              {preview.stock.map((s) => (
                <p key={`${s.warehouse}|${s.item}`} className="font-numbers">
                  {s.item}: {s.qty > 0 ? "+" : ""}
                  {money(s.qty)} ← {s.warehouse}
                </p>
              ))}
            </div>
          )}
          {preview.invoices.length > 0 && (
            <div>
              <h4 className="font-bold text-white">🧾 فواتير هترجع مش مدفوعة / هتتفك:</h4>
              {preview.invoices.map((i) => (
                <a key={i.name} href={i.url} target="_blank" rel="noopener noreferrer" className="block text-sky-300 hover:underline font-numbers" dir="ltr">
                  {i.name} · {money(i.amount)}
                </a>
              ))}
            </div>
          )}
          {preview.canCancel && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-statusRed/50 bg-statusRed/10 p-3">
              <span>اكتب <b className="text-white">تأكيد</b> عشان تلغي (مش بيتمسح، بيتلغي بس):</span>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} className="rounded-lg bg-background border border-cardBorder px-2 py-1 text-white w-32" aria-label="اكتب تأكيد" />
              <button type="button" disabled={busy || typed.trim() !== "تأكيد"} onClick={cancel} className="px-4 py-1.5 rounded-lg bg-statusRed text-white font-extrabold disabled:opacity-40">
                {busy ? "بيلغي…" : "🗑️ إلغاء في ERPNext"}
              </button>
            </div>
          )}
          {error && <p className="text-statusRed">⚠️ {error}</p>}
        </div>
      )}
    </Modal>
  );
}
