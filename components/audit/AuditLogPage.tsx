"use client";

// 🛡️ صفحة 9 (للأدمن بس): سجل العمليات. كل عملية من أي حد، الأحدث الأول، بتتحدث كل 30 ثانية. فوق: ملخص الفترة (فواتير،
// تحصيل، صرف، تعديلات، إلغاء، دخول، فشلت) والضغط بيفلتر. عمليات النظام (الميزان، دخول الأوبريتر) مستخبية افتراضيًا،
// والمتكرر (نفس الشخص + نفس النوع في اليوم) بيتجمع في سطر واحد بيتفتح. فواصل أيام بإجمالياتها. ✏️ بيفتح أداة التصحيح
// المناسبة، و🗑️ بيمسح سجل الأبلكيشن (Neon) أو بيلغي المستند في ERPNext بعد معاينة وكتابة "تأكيد" — بس لو ليهم معنى
// Page 9 (admin only): the operations log. Every action by anyone, newest first, refreshed every 30 s. On top: the
// period's summary (invoices, collections, expenses, edits, cancels, logins, failed), a click filters. System events
// (the scale, the operator's logins) are hidden by default, and repeats (same person + same type on a day) collapse
// into one expandable row. Day separators with their totals. ✏️ opens the matching correction tool, 🗑️ deletes an app
// record (Neon) or cancels the document in ERPNext after a preview and typing "تأكيد" — only where they make sense
import { opActorLabel } from "@/lib/actor-label";
import { DateMoveButton, type MoveTargetInput } from "@/components/DateMoveDialog";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ExternalLink, RefreshCw, Search, X } from "lucide-react";
import { DateButton, shortDate } from "../DatePick";
import { usePolling } from "@/lib/usePolling";
import { OP_LABELS } from "@/lib/ops-labels";
import { addDays, cairoToday, dayRange } from "@/lib/cairo-day";
import { amountOf, CATEGORY_LABELS, categoryOf, changesOf, detailsOf, isGroupable, isSystem, type OpCategory } from "@/lib/ops-details";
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
type Range = "today" | "yesterday" | "week" | "month" | "custom";
function rangeOf(range: Range, custom: { from: string; to: string }) {
  if (range === "custom") return custom;
  const { from, to } = dayRange(range);
  return { from, to };
}
function cairoParts(iso: string) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value])
  );
}
// "03:13:50 م" بتوقيت القاهرة - in Cairo time
function time(iso: string, seconds = true): string {
  const p = cairoParts(iso);
  return `${p.hour}:${p.minute}${seconds ? `:${p.second}` : ""} ${String(p.dayPeriod).toLowerCase().startsWith("p") ? "م" : "ص"}`;
}
const dayOf = (iso: string) => {
  const p = cairoParts(iso);
  return `${p.year}-${p.month}-${p.day}`;
};
const dayTitle = (day: string) => shortDate(day); // "الثلاثاء 22/12"
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

const SOURCE_ICON: Record<string, { icon: string; label: string }> = {
  dashboard: { icon: "🖥️", label: "الداشبورد" },
  rep: { icon: "📱", label: "أبلكيشن المناديب" },
  operator: { icon: "🔥", label: "الأوبريتر" },
  share: { icon: "🔗", label: "لينك مشاركة" },
  website: { icon: "🌐", label: "الموقع" },
};
const FLAGS: Record<string, string> = { big_discount: "خصم كبير", old_invoice: "فاتورة قديمة", many_failed_logins: "دخول غلط كتير" };

// ✏️ أداة التصحيح لكل نوع - the correction tool per type
const INVOICE_ACTIONS = new Set(["invoice", "add_on", "discount_edit", "return", "payment_change", "to_credit", "to_paid", "cancel_request", "edit_request", "cancel_request_decision", "transfer_submit", "transfer_decision"]);
function editHref(row: OpRow): string | null {
  if (["kiln_status", "batch_edit", "operator_exit"].includes(row.action)) return "/?page=production";
  if (["van_load", "van_load_decision", "order_request", "order_status", "order_cancel", "settlement", "collection", "expense", "tasweya_deposit", "tasweya_return"].includes(row.action)) return "/?page=sales";
  if (row.action.startsWith("customer") || row.action === "rep_customer") return "/customers";
  return null;
}
// نفس المستند اتبعت مرتين (فاتورة اتبعتت تاني بعد ما النت رجع) = مبلغ واحد في الإجماليات - the same document sent twice
// (an invoice re-sent once the network returned) = one amount in the totals
const moneyKey = (r: OpRow) => `${r.action}|${r.docs[0]?.name ?? `#${r.id}`}`;
const isRed = (r: OpRow) => r.status === "failed" || r.flags.length > 0;

type Filter = OpCategory | "failed" | null;
type Item = { kind: "row"; row: OpRow } | { kind: "group"; key: string; rows: OpRow[] };
type Day = { day: string; items: Item[]; count: number; invoices: number; collections: number; expenses: number };

export default function AuditLogPage({ active }: { active: boolean }) {
  const [range, setRange] = useState<Range>("today");
  const [custom, setCustom] = useState(() => ({ from: addDays(cairoToday(), -7), to: cairoToday() }));
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(null);
  const [showSystem, setShowSystem] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const { from, to } = rangeOf(range, custom);
  const params = new URLSearchParams({ from, to, ...(actor ? { actor } : {}), ...(action ? { action } : {}), ...(query ? { q: query } : {}) });
  const { data, error, mutate, isValidating } = usePolling<Data>(`/api/audit?${params}`, fetcher, 60_000, active, { keepPreviousData: true });
  const [invoice, setInvoice] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ row: OpRow; doc: { doctype: string; name: string } } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const all = useMemo(() => data?.rows ?? [], [data]);
  // النوع المختار من القايمة بيظهر حتى لو نظام - a type picked from the list shows even if it is a system one
  const visible = useMemo(() => all.filter((r) => showSystem || !!action || !isSystem(r)), [all, showSystem, action]);
  const systemCount = all.length - all.filter((r) => !isSystem(r)).length;

  // ملخص الفترة (اللي ظاهر) - the period's summary (what is visible)
  const summary = useMemo(() => {
    const s: Record<OpCategory | "failed", { n: number; sum: number }> = { invoices: { n: 0, sum: 0 }, collections: { n: 0, sum: 0 }, expenses: { n: 0, sum: 0 }, edits: { n: 0, sum: 0 }, cancels: { n: 0, sum: 0 }, logins: { n: 0, sum: 0 }, failed: { n: 0, sum: 0 } };
    const seen = new Set<string>();
    for (const r of visible) {
      if (isRed(r)) s.failed.n++;
      const c = categoryOf(r);
      if (!c) continue;
      const money = r.status === "ok" && (c === "invoices" || c === "collections" || c === "expenses");
      if (money && seen.has(moneyKey(r))) continue;
      if (money) seen.add(moneyKey(r));
      s[c].n++;
      if (money) s[c].sum += amountOf(r) ?? 0;
    }
    return s;
  }, [visible]);

  const rows = useMemo(() => visible.filter((r) => (filter === null ? true : filter === "failed" ? isRed(r) : categoryOf(r) === filter)), [visible, filter]);

  // الأيام + التجميع (نفس الشخص + نفس النوع + نفس الحالة في اليوم، في مكان أحدث واحدة) - days + grouping (same person +
  // type + status on the day, placed at the newest one)
  const days = useMemo(() => {
    const out: Day[] = [];
    let cur: Day | null = null;
    let groups = new Map<string, Item & { kind: "group" }>();
    const seen = new Set<string>();
    for (const r of rows) {
      const day = dayOf(r.at);
      if (!cur || cur.day !== day) {
        cur = { day, items: [], count: 0, invoices: 0, collections: 0, expenses: 0 };
        out.push(cur);
        groups = new Map();
      }
      cur.count++;
      const c = categoryOf(r);
      if (r.status === "ok" && (c === "invoices" || c === "collections" || c === "expenses") && !seen.has(moneyKey(r))) {
        seen.add(moneyKey(r));
        cur[c] += amountOf(r) ?? 0;
      }
      if (isGroupable(r)) {
        const key = `${day}|${r.actor}|${r.action}|${r.status}`;
        const g = groups.get(key);
        if (g) {
          g.rows.push(r);
          continue;
        }
        const item = { kind: "group" as const, key, rows: [r] };
        groups.set(key, item);
        cur.items.push(item);
        continue;
      }
      cur.items.push({ kind: "row", row: r });
    }
    // مجموعة فيها سطر واحد = سطر عادي - a group of one = a plain row
    for (const d of out) d.items = d.items.map((it) => (it.kind === "group" && it.rows.length === 1 ? { kind: "row", row: it.rows[0] } : it));
    return out;
  }, [rows]);

  const remove = async (row: OpRow) => {
    if (!window.confirm(`🗑️ تمسح السجل ده من الأبلكيشن (Neon)؟\n${OP_LABELS[row.action] ?? row.action} — ${row.actor}\n(المسح نفسه بيتسجل)`)) return;
    try {
      const out = await post({ action: "delete", row: row.id });
      setNotice(`✅ ${out.summary}`);
      mutate();
    } catch (e) {
      setNotice(`⚠️ ${e instanceof Error ? e.message : "فشل"}`);
    }
  };
  const toggleGroup = (key: string) =>
    setOpenGroups((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const chip = (on: boolean) => `px-3 py-1.5 rounded-xl border text-[14px] font-bold whitespace-nowrap ${on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"}`;

  // سطر عملية واحدة - one operation row
  const renderRow = (row: OpRow, inner = false) => {
    const red = isRed(row);
    const details = detailsOf(row);
    const useful = details.length > 0 || row.docs.length > 0 || !!row.target;
    const href = useful ? editHref(row) : null;
    // الفاتورة من السطر أو من مستنداته (فواتير الأبلكيشن) - the invoice from the row or its docs (app invoices)
    const inv = row.invoice ?? row.docs.find((d) => d.doctype === "Sales Invoice")?.name ?? null;
    const canInvoice = useful && !!inv && INVOICE_ACTIONS.has(row.action) && /^ACC-SINV-/.test(inv);
    const cancelDocs = row.docs.filter((d) => d.doctype !== "Stock Entry" || row.action === "van_load_decision" || row.action === "van_load");
    const canDelete = useful && row.status === "ok" && row.action !== "admin_cancel" && row.action !== "admin_delete" && (!!row.target || cancelDocs.length > 0);
    // 📅 تغيير تاريخ: فاتورة / تحصيل / صرف اتسجل - a date move: a recorded invoice / collection / expense
    const peDoc = row.docs.find((d) => d.doctype === "Payment Entry");
    const jeDoc = row.docs.find((d) => d.doctype === "Journal Entry");
    const moveTarget: MoveTargetInput | null =
      row.status !== "ok"
        ? null
        : (row.action === "invoice" || row.action === "add_on") && inv && /^ACC-SINV-/.test(inv)
          ? { kind: "invoice", name: inv }
          : row.action === "collection" && peDoc
            ? { doctype: "Payment Entry", name: peDoc.name }
            : row.action === "expense" && jeDoc
              ? { doctype: "Journal Entry", name: jeDoc.name }
              : null;
    const changes = changesOf(row);
    const amount = amountOf(row);
    const src = SOURCE_ICON[row.source];
    return (
      <tr key={row.id} className={`${red ? "bg-statusRed/10" : inner ? "bg-background/50" : "odd:bg-background/30"} border-b border-cardBorder/40`}>
        <td className={`px-2 py-1.5 align-top whitespace-nowrap font-numbers text-gray-300 ${inner ? "ps-6" : ""}`}>{time(row.at)}</td>
        <td className="px-2 py-1.5 align-top">
          <span className="flex items-center gap-1 font-bold text-white break-words" title={src?.label ?? row.source}>
            <span aria-label={src?.label ?? row.source}>{src?.icon ?? "⚙️"}</span>
            <span className="min-w-0 truncate">{opActorLabel(row.actor, row.actorKind)}</span>
          </span>
        </td>
        <td className="px-2 py-1.5 align-top">
          <span className={red ? "text-statusRed font-bold" : "text-gray-100"}>{OP_LABELS[row.action] ?? row.action}</span>
          {row.status === "failed" && <span className="ms-1 text-[12px] text-statusRed font-numbers">✗ {row.http ?? ""}</span>}
          {row.flags.map((f) => (
            <span key={f} className="ms-1 rounded-full border border-statusRed/60 px-1.5 text-[11px] text-statusRed whitespace-nowrap">
              {FLAGS[f] ?? f}
            </span>
          ))}
        </td>
        <td className="px-2 py-1.5 align-top text-gray-200">
          {details.length ? (
            details.map((d, i) => (
              <span key={i} className={`block break-words ${i ? "text-[13px] text-gray-400" : ""}`}>
                {d}
              </span>
            ))
          ) : (
            <span className="text-gray-600">—</span>
          )}
          {row.invoice && <span className="block text-[12px] text-gray-500 font-numbers" dir="ltr">{row.invoice}</span>}
        </td>
        <td className="px-2 py-1.5 align-top whitespace-nowrap font-numbers text-white">
          {amount !== null && <span>{money(amount)} ج</span>}
          {row.qty !== null && <span className="block text-[12px] text-gray-400">{money(row.qty)} باكت</span>}
        </td>
        <td className="px-2 py-1.5 align-top">
          <div className="flex flex-col gap-0.5">
            {row.docs.map((d) => (
              <a key={d.name} href={d.url ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:underline font-numbers text-[13px] whitespace-nowrap" dir="ltr" title={`${d.doctype} — افتح في ERPNext`}>
                {d.name} <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        </td>
        <td className="px-2 py-1.5 align-top text-[13px] text-gray-300 font-numbers">
          {changes.length
            ? changes.slice(0, 6).map((c) => (
                <span key={c.key} className="block break-words">
                  {c.key}: {c.before === undefined || c.before === null ? "—" : typeof c.before === "number" ? money(c.before) : String(c.before)} ←{" "}
                  <b className="text-white">{c.after === undefined || c.after === null ? "—" : typeof c.after === "number" ? money(c.after) : String(c.after)}</b>
                </span>
              ))
            : <span className="text-gray-600">—</span>}
          {changes.length > 6 && <span className="block text-gray-500">+{changes.length - 6} كمان</span>}
        </td>
        <td className="px-2 py-1.5 align-top">
          <div className="flex gap-1 justify-end">
            {canInvoice ? (
              <button type="button" onClick={() => setInvoice(inv)} className="px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100 whitespace-nowrap" title="أدوات تصحيح الفاتورة (خصم / مرتجع / طريقة الدفع / آجل)">
                ✏️ تعديل
              </button>
            ) : href ? (
              <a href={href} className="px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100 whitespace-nowrap" title="افتح الشاشة اللي بتتصحح منها">
                ✏️ تعديل
              </a>
            ) : null}
            {moveTarget && <DateMoveButton target={moveTarget} compact className="!px-2 !py-1 !text-[13px]" />}
            {canDelete && (
              <button
                type="button"
                onClick={() => (row.target ? remove(row) : setCancelling({ row, doc: cancelDocs[0] }))}
                className="px-2 py-1 rounded-lg border border-statusRed/50 text-statusRed hover:bg-statusRed/10 text-[13px] font-bold whitespace-nowrap"
                title={row.target ? "مسح السجل من الأبلكيشن (Neon)" : "إلغاء في ERPNext (بعد المعاينة)"}
              >
                🗑️ {row.target ? "مسح" : "إلغاء"}
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  };

  // سطر مجموعة متكررة: "⚖️ الميزان ×13 (07:11 - 08:33)" وبيتفتح - a repeated group's row, expandable
  const renderGroup = (g: Item & { kind: "group" }) => {
    const open = openGroups.has(g.key);
    const first = g.rows[0];
    const newest = time(first.at, false);
    const oldest = time(g.rows[g.rows.length - 1].at, false);
    const src = SOURCE_ICON[first.source];
    const amounts = g.rows.map(amountOf).filter((a): a is number => a !== null);
    const preview = g.rows
      .slice(0, 4)
      .map((r) => detailsOf(r)[0])
      .filter(Boolean)
      .join(" · ");
    return (
      <Fragment key={g.key}>
        <tr className={`${first.status === "failed" ? "bg-statusRed/10" : "bg-background/40"} border-b border-cardBorder/40 cursor-pointer hover:bg-cardBorder/40`} onClick={() => toggleGroup(g.key)}>
          <td className="px-2 py-1.5 align-top whitespace-nowrap font-numbers text-gray-300">
            <span className="flex items-start gap-1">
              {open ? <ChevronDown className="w-4 h-4 shrink-0 mt-0.5" /> : <ChevronLeft className="w-4 h-4 shrink-0 mt-0.5" />}
              <span className="flex flex-col leading-tight">
                <span>{oldest}</span>
                {oldest !== newest && <span className="text-gray-500">← {newest}</span>}
              </span>
            </span>
          </td>
          <td className="px-2 py-1.5 align-top">
            <span className="flex items-center gap-1 font-bold text-white" title={src?.label ?? first.source}>
              <span>{src?.icon ?? "⚙️"}</span>
              <span className="min-w-0 truncate">{opActorLabel(first.actor, first.actorKind)}</span>
            </span>
          </td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap">
            <span className={first.status === "failed" ? "text-statusRed font-bold" : "text-gray-100 font-bold"}>
              {OP_LABELS[first.action] ?? first.action} <span className="font-numbers text-brandOrange">×{g.rows.length}</span>
            </span>
          </td>
          <td className="px-2 py-1.5 align-top text-[13px] text-gray-400">
            <span className="line-clamp-1 break-words">{preview ? `${preview}${g.rows.length > 4 ? " …" : ""}` : "اضغط عشان تشوف التفاصيل"}</span>
          </td>
          <td className="px-2 py-1.5 align-top whitespace-nowrap font-numbers text-white">{amounts.length ? `${money(amounts.reduce((s, a) => s + a, 0))} ج` : ""}</td>
          <td />
          <td />
          <td />
        </tr>
        {open && g.rows.map((r) => renderRow(r, true))}
      </Fragment>
    );
  };

  const CHIPS: (OpCategory | "failed")[] = ["invoices", "collections", "expenses", "edits", "cancels", "logins", "failed"];
  return (
    <div className="h-full flex flex-col gap-3 min-h-0" dir="rtl">
      {/* الفلاتر - the filters */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-2xl border border-cardBorder bg-card px-3 py-2">
        <h2 className="text-[20px] font-extrabold text-white me-2">🛡️ سجل العمليات</h2>
        <NeonUsage />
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
            <DateButton value={custom.from} max={custom.to} title="من" onChange={(d) => d && setCustom({ ...custom, from: d })} />
            ←
            <DateButton value={custom.to} min={custom.from} title="لحد" onChange={(d) => d && setCustom({ ...custom, to: d })} />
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
        <label className="flex items-center gap-1.5 text-[14px] text-gray-300 cursor-pointer select-none whitespace-nowrap">
          <input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} className="accent-brandOrange w-4 h-4" />
          ⚙️ إظهار عمليات النظام <span className="font-numbers text-gray-500">({systemCount})</span>
        </label>
        <span className="ms-auto flex items-center gap-2 text-[13px] text-gray-400">
          {data && <span className="font-numbers">{rows.length} عملية</span>}
          <button type="button" onClick={() => mutate()} className="p-1.5 rounded-lg border border-cardBorder hover:bg-cardBorder max-[1023px]:min-w-[44px] max-[1023px]:grid max-[1023px]:place-items-center" title="تحديث (كل 30 ثانية لوحده)" aria-label="تحديث">
            <RefreshCw className={`w-4 h-4 ${isValidating ? "animate-spin" : ""}`} />
          </button>
        </span>
      </div>

      {/* 📊 ملخص الفترة: الضغط بيفلتر (وتاني ضغطة بتشيل الفلتر) - the period's summary: a click filters (again = clear) */}
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        {CHIPS.map((c) => {
          const s = summary[c];
          const on = filter === c;
          const red = c === "failed";
          return (
            <button
              key={c}
              type="button"
              onClick={() => setFilter(on ? null : c)}
              aria-pressed={on}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[14px] font-bold whitespace-nowrap transition-colors ${
                on ? (red ? "border-statusRed bg-statusRed/20 text-white" : "border-brandOrange bg-brandOrange/15 text-white") : red && s.n ? "border-statusRed/50 bg-card text-statusRed hover:bg-statusRed/10" : "border-cardBorder bg-card text-gray-300 hover:bg-cardBorder"
              }`}
            >
              <span>{c === "failed" ? "🔴 فشلت / غريبة" : CATEGORY_LABELS[c]}</span>
              <span className="font-numbers text-[16px] text-white">{s.n}</span>
              {s.sum > 0 && <span className="font-numbers text-[13px] text-gray-400">· {money(s.sum)} ج</span>}
            </button>
          );
        })}
        {filter && (
          <button type="button" onClick={() => setFilter(null)} className="text-[13px] text-gray-400 hover:text-white underline">
            شيل الفلتر
          </button>
        )}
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
          <p className="p-6 text-center text-gray-400">{all.length && !showSystem && systemCount === all.length ? "كله عمليات نظام — علّم «إظهار عمليات النظام» عشان تشوفها" : "مفيش عمليات في الفترة دي 👌"}</p>
        ) : (
          <table data-m-cards className="w-full min-w-[1210px] table-fixed text-[14px] border-separate border-spacing-0">
            <colgroup>
              <col className="w-[112px]" />
              <col className="w-[150px]" />
              <col className="w-[170px]" />
              <col />
              <col className="w-[110px]" />
              <col className="w-[170px]" />
              <col className="w-[190px]" />
              <col className="w-[180px]" />
            </colgroup>
            <thead className="sticky top-0 bg-card z-10">
              <tr className="text-gray-400 text-start">
                {["الوقت", "مين", "العملية", "التفاصيل", "المبلغ", "ERPNext", "قبل ← بعد", ""].map((h, i) => (
                  <th key={i} className="px-2 py-2 text-start font-bold border-b border-cardBorder whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <Fragment key={d.day}>
                  {/* فاصل اليوم بإجمالياته - the day separator with its totals */}
                  <tr>
                    <td colSpan={8} className="sticky top-[37px] z-[5] bg-cardBorder/70 backdrop-blur px-3 py-1.5 border-b border-cardBorder">
                      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                        <b className="text-white">📅 {dayTitle(d.day)}</b>
                        <span className="text-gray-300 font-numbers">{d.count} عملية</span>
                        {d.invoices > 0 && <span className="text-gray-300">🧾 فواتير <b className="font-numbers text-white">{money(d.invoices)}</b> ج</span>}
                        {d.collections > 0 && <span className="text-gray-300">💵 تحصيل <b className="font-numbers text-white">{money(d.collections)}</b> ج</span>}
                        {d.expenses > 0 && <span className="text-gray-300">💸 صرف <b className="font-numbers text-white">{money(d.expenses)}</b> ج</span>}
                      </span>
                    </td>
                  </tr>
                  {d.items.map((it) => (it.kind === "group" ? renderGroup(it) : renderRow(it.row)))}
                </Fragment>
              ))}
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
    <div className="fixed inset-x-0 bottom-0 top-[var(--hdr-h,0px)] z-50 bg-black/70 grid place-items-center p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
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

// 🐘 استهلاك Neon (سطر صغير، بيتجاب مرة كل 10 دقايق) - Neon usage (a small line, fetched every 10 minutes)
type NeonUsageData = { storageMb: number | null; queue: { pending: number } | null; api: { cuHours: number } | null; instance: { db: number; cached: number }; free: { storageMb: number; cuHours: number } };
function NeonUsage() {
  const { data } = usePolling<NeonUsageData>("/api/audit/neon", fetcher as never, 10 * 60_000, true, { keepPreviousData: true });
  if (!data || "error" in (data as object)) return null;
  const hits = data.instance.db + data.instance.cached;
  return (
    <span className="rounded-lg border border-cardBorder bg-background/50 px-2 py-1 text-[12px] text-gray-400" dir="rtl">
      🐘 Neon: <span className="font-numbers text-gray-200">{data.storageMb ?? "—"}</span> MB من {data.free.storageMb}
      {data.api ? (
        <>
          {" "}· الشهر ده <span className="font-numbers text-gray-200">{data.api.cuHours}</span> من {data.free.cuHours} CU-ساعة
        </>
      ) : (
        " · ساعات الـ compute: من لوحة Neon"
      )}
      {data.queue && data.queue.pending > 0 && <span className="text-statusAmber"> · ⏳ {data.queue.pending} مستنيين Neon</span>}
      {hits > 0 && <> · الكاش {Math.round((data.instance.cached / hits) * 100)}%</>}
    </span>
  );
}

