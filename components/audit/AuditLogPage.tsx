"use client";

// 🛡️ صفحة 9 (للأدمن بس): سجل العمليات = كل حاجة حصلت من أي حد في خط زمني واحد — 🖥️ الداشبورد، 📱 أبلكيشن الفواتير، و🗂️ الشغل
// اليدوي في ERPNext (لايف). كل سطر متراجع على مستنده في ERPNext. فوق: 🔴 المراجعة + ملخص الفترة (الضغط بيفلتر)، وفواصل أيام
// بإجمالياتها، و🖨️ تقرير اليوم. الفلاتر كلها في الصفحة. عمليات النظام مستخبية افتراضيًا، والمتكرر بيتجمع في سطر بيتفتح.
// ✏️ 📅 🗑️ زي ما هم، على سطور السجل بتاعتنا بس
// Page 9 (admin only): the operations log = everything that happened, by anyone, in one timeline — the dashboard, the invoices
// app and the manual work in ERPNext (live). Every row is checked against its ERPNext document. On top: the reconciliation +
// the period's summary (a click filters), day separators with totals, and the daily report. All filters run in the page.
// System events are hidden by default and repeats collapse into one expandable row. The ✏️ 📅 🗑️ buttons are unchanged, on our
// own log's rows only
import { useViewer } from "@/lib/share-context";
import { DateMoveButton, type MoveTargetInput } from "@/components/DateMoveDialog";
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CustomerChangesView from "../customers/CustomerChangesView";
import { useCustomerChanges } from "../NewCustomerBell";
import { ChevronDown, ChevronLeft, ExternalLink, RefreshCw, Search, X } from "lucide-react";
import { DateButton, shortDate } from "../DatePick";
import { usePolling } from "@/lib/usePolling";
import { OP_LABELS } from "@/lib/ops-labels";
import { addDays, cairoToday, dayRange } from "@/lib/cairo-day";
import { isGroupable } from "@/lib/ops-details";
import { CHECK_LABEL, matches, MONEY_CATEGORIES, NO_FILTER, SOURCE_BADGE, STATUS_LABEL, TL_CATEGORIES, totalsOf, type Timeline, type TlCategory, type TlFilter, type TlRow, type TlSource } from "@/lib/ops-timeline-types";
import type { OpRow } from "@/lib/ops-log";
import type { CancelPreview } from "@/lib/audit-admin";
import InvoicePaymentsBox from "../InvoicePayments";
import AuditReport from "./AuditReport";
import { Avatar } from "../control/ui";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as Timeline;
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
const PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", year: "numeric", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const cairoParts = (iso: string) => Object.fromEntries(PARTS.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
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

const FLAGS: Record<string, string> = { big_discount: "خصم كبير", old_invoice: "فاتورة قديمة", many_failed_logins: "دخول غلط كتير" };
const BADGE: Record<TlSource, string> = {
  dashboard: "border-sky-400/50 text-sky-300",
  rep: "border-brandOrange/60 text-brandOrange",
  erp: "border-violet-400/60 text-violet-300",
  operator: "border-cardBorder text-gray-300",
  other: "border-cardBorder text-gray-300",
};
const STATUS_COLOR: Record<TlRow["status"], string> = { ok: "text-statusGreen", done: "text-statusGreen", replaced: "text-statusAmber", cancelled: "text-statusAmber", draft: "text-statusAmber", failed: "text-statusRed" };

// ✏️ أداة التصحيح لكل نوع - the correction tool per type
const INVOICE_ACTIONS = new Set(["invoice", "add_on", "discount_edit", "return", "payment_change", "to_credit", "to_paid", "cancel_request", "edit_request", "cancel_request_decision", "transfer_submit", "transfer_decision"]);
function editHref(row: OpRow): string | null {
  if (["kiln_status", "batch_edit", "operator_exit"].includes(row.action)) return "/?page=production";
  if (["van_load", "van_load_decision", "order_request", "order_status", "order_cancel", "settlement", "collection", "tasweya_deposit", "tasweya_return"].includes(row.action)) return "/?page=sales";
  if (row.action.startsWith("customer") || row.action === "rep_customer") return "/customers";
  return null;
}
const isRed = (r: TlRow) => r.status === "failed" || r.flags.length > 0;

type Item = { kind: "row"; row: TlRow } | { kind: "group"; key: string; rows: TlRow[] };
type Day = { day: string; items: Item[]; rows: TlRow[] };
const DAY_TOTALS: (TlCategory | "failed")[] = ["invoices", "collections", "deposits", "wallets", "edits", "cancels", "failed"];
const LABEL_OF = Object.fromEntries([...TL_CATEGORIES, ["failed", "❌ فشل"]]) as Record<TlCategory | "failed", string>;
const PAGE = 400; // سطور بتترسم في المرة - rows drawn at a time

const ANY_CUSTOMER = { has: () => true };
// 👤 مين: بالاسم والصورة اللي كل واحد مختارهم في «بروفايلي». «ziyad بالنيابة عن كريم» = اتنين - who, with the name and photo each one chose in
// "my profile". "ziyad بالنيابة عن كريم" = two people
function Who({ who, people }: { who: string; people?: Timeline["people"] }) {
  const parts = who.split(" بالنيابة عن ");
  const shown = (w: string) => people?.[w]?.name ?? w;
  return (
    <span className="flex items-center gap-1.5" title={who}>
      {people?.[parts[0]] && <Avatar src={people[parts[0]].photo} name={shown(parts[0])} color="#4B5563" size={24} />}
      <span className="min-w-0 break-words font-bold text-white">{parts.map(shown).join(" بالنيابة عن ")}</span>
    </span>
  );
}

export default function AuditLogPage({ active, changes, onChanges }: { active: boolean; changes: boolean; onChanges: (on: boolean) => void }) {
  const viewer = useViewer();
  const router = useRouter();
  const news = useCustomerChanges();
  const [range, setRange] = useState<Range>("today");
  const [custom, setCustom] = useState(() => ({ from: addDays(cairoToday(), -7), to: cairoToday() }));
  const [f, setF] = useState<TlFilter>(NO_FILTER);
  const set = (part: Partial<TlFilter>) => (setF((x) => ({ ...x, ...part })), setLimit(PAGE));
  const [limit, setLimit] = useState(PAGE);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [openChecks, setOpenChecks] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const { from, to } = rangeOf(range, custom);
  const url = `/api/audit?from=${from}&to=${to}`;
  const { data, error, mutate, isValidating } = usePolling<Timeline>(url, fetcher, 60_000, active, { keepPreviousData: true });
  // بعد أي عملية / 🔄: اقرا ERPNext من جديد - after an action / 🔄: read ERPNext again
  const reload = () => mutate(fetcher(`${url}&fresh=1`), { revalidate: false }).catch(() => undefined);
  const [invoice, setInvoice] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ row: OpRow; doc: { doctype: string; name: string } } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const all = useMemo(() => data?.rows ?? [], [data]);
  const systemCount = useMemo(() => all.filter((r) => r.system).length, [all]);
  // القوايم من اللي موجود في الفترة - the lists come from what the period holds
  const options = useMemo(() => {
    const list = (pick: (r: TlRow) => string | null) => Array.from(new Set(all.map(pick).filter((x): x is string => !!x))).sort((a, b) => a.localeCompare(b, "ar"));
    return { who: list((r) => r.who), rep: list((r) => r.rep), action: list((r) => r.label), customer: list((r) => r.customer) };
  }, [all]);
  // الملخص على كل الفلاتر ما عدا التصنيف نفسه - the summary follows every filter but the category itself
  const base = useMemo(() => all.filter((r) => matches(r, { ...f, category: "" })), [all, f]);
  const summary = useMemo(() => totalsOf(base), [base]);
  const rows = useMemo(() => (f.category ? base.filter((r) => matches(r, f)) : base), [base, f]);
  const reds = data?.checks.filter((c) => c.level === "red").length ?? 0;

  // الأيام + التجميع (نفس الشخص + نفس النوع + نفس الحالة في اليوم، في مكان أحدث واحدة) - days + grouping (same person +
  // type + status on the day, placed at the newest one)
  const days = useMemo(() => {
    const out: Day[] = [];
    let cur: Day | null = null;
    let groups = new Map<string, Item & { kind: "group" }>();
    for (const r of rows) {
      const day = dayOf(r.at);
      if (!cur || cur.day !== day) {
        cur = { day, items: [], rows: [] };
        out.push(cur);
        groups = new Map();
      }
      cur.rows.push(r);
      if (r.op && isGroupable(r.op)) {
        const key = `${day}|${r.who}|${r.action}|${r.status}`;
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
  // اللي بيترسم بس (الشهر فيه آلاف) - only what is drawn (a month holds thousands)
  const drawn = useMemo(() => {
    let left = limit;
    return days.map((d) => {
      const items = d.items.slice(0, Math.max(0, left));
      left -= d.items.length;
      return { ...d, items };
    }).filter((d) => d.items.length);
  }, [days, limit]);
  const more = days.reduce((s, d) => s + d.items.length, 0) - limit;

  const remove = async (row: OpRow) => {
    if (!window.confirm(`🗑️ تمسح السجل ده من الأبلكيشن (Neon)؟\n${OP_LABELS[row.action] ?? row.action} — ${row.actor}\n(المسح نفسه بيتسجل)`)) return;
    try {
      const out = await post({ action: "delete", row: row.id });
      setNotice(`✅ ${out.summary}`);
      reload();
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

  const chip = (on: boolean) => `px-3 py-1.5 rounded-xl border text-[14px] font-bold whitespace-nowrap max-[1023px]:min-h-[44px] ${on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"}`;
  const field = "rounded-xl bg-background border border-cardBorder px-2 py-1.5 text-white text-[14px] max-[1023px]:min-h-[44px]";

  // زراير السطر (تعديل / تاريخ / إلغاء) زي ما هي، لسطور السجل بتاعنا بس - the row's buttons (edit / date / cancel), unchanged, for our own log rows only
  const buttons = (row: OpRow | null) => {
    if (!row || !viewer.admin) return null; // المشاهدين: من غير زراير - the viewers: no buttons
    const useful = row.action !== "login" && row.action !== "logout" && row.action !== "login_fail";
    const href = useful ? editHref(row) : null;
    // الفاتورة من السطر أو من مستنداته (فواتير الأبلكيشن) - the invoice from the row or its docs (app invoices)
    const inv = row.invoice ?? row.docs.find((d) => d.doctype === "Sales Invoice")?.name ?? null;
    const canInvoice = useful && !!inv && INVOICE_ACTIONS.has(row.action) && /^ACC-SINV-/.test(inv);
    const cancelDocs = row.docs.filter((d) => d.doctype !== "Stock Entry" || row.action === "van_load_decision" || row.action === "van_load");
    const canDelete = useful && row.status === "ok" && row.action !== "admin_cancel" && row.action !== "admin_delete" && (!!row.target || cancelDocs.length > 0);
    // 📅 تغيير تاريخ: فاتورة / تحصيل اتسجل - a date move: a recorded invoice / collection
    const peDoc = row.docs.find((d) => d.doctype === "Payment Entry");
    const moveTarget: MoveTargetInput | null =
      row.status !== "ok"
        ? null
        : (row.action === "invoice" || row.action === "add_on") && inv && /^ACC-SINV-/.test(inv)
          ? { kind: "invoice", name: inv }
          : row.action === "collection" && peDoc
            ? { doctype: "Payment Entry", name: peDoc.name }
            : null;
    return (
      <div className="flex flex-wrap gap-1 justify-end">
        {canInvoice ? (
          <button type="button" onClick={() => setInvoice(inv)} className="px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100 whitespace-nowrap max-[1023px]:min-h-[44px]" title="أدوات تصحيح الفاتورة (خصم / مرتجع / طريقة الدفع / آجل)">
            ✏️ تعديل
          </button>
        ) : href ? (
          <a href={href} className="inline-flex items-center px-2 py-1 rounded-lg border border-cardBorder hover:bg-cardBorder text-[13px] font-bold text-gray-100 whitespace-nowrap max-[1023px]:min-h-[44px]" title="افتح الشاشة اللي بتتصحح منها">
            ✏️ تعديل
          </a>
        ) : null}
        {moveTarget && <DateMoveButton target={moveTarget} compact className="!px-2 !py-1 !text-[13px] max-[1023px]:min-h-[44px]" />}
        {canDelete && (
          <button
            type="button"
            onClick={() => (row.target ? remove(row) : setCancelling({ row, doc: cancelDocs[0] }))}
            className="px-2 py-1 rounded-lg border border-statusRed/50 text-statusRed hover:bg-statusRed/10 text-[13px] font-bold whitespace-nowrap max-[1023px]:min-h-[44px]"
            title={row.target ? "مسح السجل من الأبلكيشن (Neon)" : "إلغاء في ERPNext (بعد المعاينة)"}
          >
            🗑️ {row.target ? "مسح" : "إلغاء"}
          </button>
        )}
      </div>
    );
  };
  const badge = (source: TlSource) => (
    <span className={`inline-block rounded-full border px-1.5 text-[11px] font-bold whitespace-nowrap ${BADGE[source]}`}>
      {SOURCE_BADGE[source].icon} {SOURCE_BADGE[source].label}
    </span>
  );

  // سطر عملية واحدة - one operation row
  const renderRow = (row: TlRow, inner = false) => {
    const red = isRed(row);
    const cell = "px-2 py-1.5 align-top";
    return (
      <tr key={row.key} className={`${red ? "bg-statusRed/10" : inner ? "bg-background/50" : "odd:bg-background/30"} border-b border-cardBorder/40`}>
        <td className={`${cell} whitespace-nowrap font-numbers text-gray-300 ${inner ? "ps-6" : ""}`}>{time(row.at)}</td>
        <td className={cell} data-label="مين">
          <Who who={row.who} people={data?.people} />
          {badge(row.source)}
        </td>
        <td className={cell} data-label="العملية">
          <span className={red ? "text-statusRed font-bold" : "text-gray-100"}>{row.label}</span>
          {row.flags.map((x) => (
            <span key={x} className="ms-1 rounded-full border border-statusRed/60 px-1.5 text-[11px] text-statusRed whitespace-nowrap">
              {FLAGS[x] ?? x}
            </span>
          ))}
        </td>
        <td className={`${cell} text-gray-200`} data-label="العميل / المندوب">
          {row.customer && <span className="block break-words font-bold">👤 {row.customer}</span>}
          {row.rep && <span className="block break-words text-[13px] text-gray-400">🚚 {row.rep}</span>}
          {!row.customer && !row.rep && <span className="text-gray-600">—</span>}
        </td>
        <td className={`${cell} text-gray-200`} data-label="التفاصيل">
          {row.details.map((d, i) => (
            <span key={i} className={`block break-words ${i ? "text-[13px] text-gray-400" : ""}`}>
              {d}
            </span>
          ))}
        </td>
        <td className={`${cell} whitespace-nowrap font-numbers text-white`} data-label="المبلغ">
          {row.amount !== null ? <span>{money(row.amount)} ج</span> : row.qty === null && <span className="text-gray-600">—</span>}
          {row.qty !== null && <span className="block text-[12px] text-gray-400">{money(row.qty)} باكت</span>}
        </td>
        <td className={`${cell} text-[13px] text-gray-300 font-numbers`} data-label="قبل ← بعد">
          {row.changes.length ? (
            row.changes.slice(0, 6).map((c) => (
              <span key={c.key} className="block break-words">
                {c.key}: {c.before} ← <b className="text-white">{c.after}</b>
              </span>
            ))
          ) : (
            <span className="text-gray-600">—</span>
          )}
          {row.changes.length > 6 && <span className="block text-gray-500">+{row.changes.length - 6} كمان</span>}
        </td>
        <td className={cell} data-label="ERPNext">
          <div className="flex flex-col gap-0.5">
            {row.docs.map((d) => (
              <a key={d.name} href={d.url ?? undefined} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 hover:underline font-numbers text-[13px] whitespace-nowrap ${d.docstatus === 2 ? "text-gray-500 line-through" : d.docstatus === null ? "text-statusRed" : "text-sky-300"}`} dir="ltr" title={`${d.doctype}${d.docstatus === 2 ? ` — ملغي${d.replacedBy ? `، بدله ${d.replacedBy}` : ""}` : d.docstatus === 0 ? " — مسودة" : d.docstatus === null ? " — مش موجود في ERPNext" : " — معتمد"}`}>
                {d.name} <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
            {!row.docs.length && <span className="text-gray-600">—</span>}
          </div>
        </td>
        <td className={`${cell} text-[13px]`} data-label="الحالة">
          <span className={`block font-bold ${STATUS_COLOR[row.status]}`}>{STATUS_LABEL[row.status]}{row.status === "failed" && row.op?.http ? ` ${row.op.http}` : ""}</span>
          {row.statusNote && <span className="block break-words text-[12px] text-gray-400">{row.statusNote}</span>}
        </td>
        <td className={cell}>{buttons(row.op)}</td>
      </tr>
    );
  };

  // سطر مجموعة متكررة: "⚖️ الميزان ×13 (07:11 - 08:33)" وبيتفتح - a repeated group's row, expandable
  const renderGroup = (g: Item & { kind: "group" }) => {
    const open = openGroups.has(g.key);
    const first = g.rows[0];
    const newest = time(first.at, false);
    const oldest = time(g.rows[g.rows.length - 1].at, false);
    const preview = g.rows.slice(0, 4).map((r) => r.details[0]).filter(Boolean).join(" · ");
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
          <td className="px-2 py-1.5 align-top" data-label="مين">
            <Who who={first.who} people={data?.people} />
            {badge(first.source)}
          </td>
          <td className="px-2 py-1.5 align-top" data-label="العملية">
            <span className={first.status === "failed" ? "text-statusRed font-bold" : "text-gray-100 font-bold"}>
              {first.label} <span className="font-numbers text-brandOrange">×{g.rows.length}</span>
            </span>
          </td>
          <td className="px-2 py-1.5 align-top text-[13px] text-gray-400" colSpan={7} data-label="التفاصيل">
            <span className="line-clamp-1 break-words">{preview ? `${preview}${g.rows.length > 4 ? " …" : ""}` : "اضغط عشان تشوف التفاصيل"}</span>
          </td>
        </tr>
        {open && g.rows.map((r) => renderRow(r, true))}
      </Fragment>
    );
  };

  const CHIPS: (TlCategory | "failed")[] = [...TL_CATEGORIES.map(([c]) => c).filter((c) => DAY_TOTALS.includes(c) || summary[c].n > 0 || f.category === c), "failed"];
  const filtered = f.source || f.who || f.rep || f.action || f.category || f.customer || f.q;
  const select = (label: string, value: string, list: string[], onChange: (v: string) => void, width: string) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${field} ${width} ${value ? "!border-brandOrange" : ""}`} aria-label={label}>
      <option value="">{label}</option>
      {(value && !list.includes(value) ? [value, ...list] : list).map((a) => (
        <option key={a} value={a}>
          {a}
        </option>
      ))}
    </select>
  );
  return (
    <div className="h-full flex flex-col gap-2 min-h-0 max-[639px]:h-auto" dir="rtl">
      {/* الفترة + التقرير - the period + the report */}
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
          <button key={id} type="button" className={chip(range === id)} onClick={() => (setRange(id), setLimit(PAGE))}>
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
        <span className="ms-auto flex items-center gap-2 text-[13px] text-gray-400">
          {data && <span className="font-numbers whitespace-nowrap">{rows.length} عملية</span>}
          <button type="button" onClick={reload} className="p-1.5 rounded-lg border border-cardBorder hover:bg-cardBorder max-[1023px]:min-h-[44px] max-[1023px]:min-w-[44px] max-[1023px]:grid max-[1023px]:place-items-center" title="تحديث من ERPNext (كل دقيقة لوحده)" aria-label="تحديث">
            <RefreshCw className={`w-4 h-4 ${isValidating ? "animate-spin" : ""}`} />
          </button>
          <button type="button" onClick={() => setReport(to)} className="rounded-xl bg-brandOrange px-4 py-1.5 text-[15px] font-extrabold text-white whitespace-nowrap max-[1023px]:min-h-[44px]">
            🖨️ تقرير اليوم
          </button>
        </span>
        {/* الفلاتر - the filters */}
        <div className={changes ? "hidden" : "basis-full flex flex-wrap items-center gap-2 max-[639px]:grid max-[639px]:grid-cols-2 max-[639px]:[&>*]:!w-full max-[639px]:[&>*]:!max-w-none"}>
          <select value={f.source} onChange={(e) => set({ source: e.target.value as TlSource | "" })} className={`${field} ${f.source ? "!border-brandOrange" : ""}`} aria-label="المصدر">
            <option value="">كل المصادر</option>
            {(Object.keys(SOURCE_BADGE) as TlSource[]).map((x) => (
              <option key={x} value={x}>
                {SOURCE_BADGE[x].icon} {SOURCE_BADGE[x].label}
              </option>
            ))}
          </select>
          {select("👤 كل الناس", f.who, options.who, (who) => set({ who }), "max-w-[170px]")}
          {select("🚚 كل المناديب", f.rep, options.rep, (rep) => set({ rep }), "max-w-[160px]")}
          {select("⚙️ كل الأنواع", f.action, options.action, (action) => set({ action }), "max-w-[210px]")}
          <input list="audit-customers" value={f.customer} onChange={(e) => set({ customer: e.target.value })} placeholder="العميل" aria-label="العميل" className={`${field} w-[150px] ${f.customer ? "!border-brandOrange" : ""}`} />
          <datalist id="audit-customers">
            {options.customer.slice(0, 400).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <span className="flex items-center gap-1 rounded-xl bg-background border border-cardBorder px-2 max-[1023px]:min-h-[44px]">
            <Search className="w-4 h-4 text-gray-400" />
            <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="بحث: مستند، مبلغ، كلمة…" aria-label="بحث" className="min-w-0 bg-transparent py-1.5 text-white text-[14px] outline-none w-[180px] max-[639px]:w-full" />
          </span>
          {systemCount > 0 && (
            <label className="flex items-center gap-1.5 text-[14px] text-gray-300 cursor-pointer select-none whitespace-nowrap max-[1023px]:min-h-[44px]">
              <input type="checkbox" checked={f.system} onChange={(e) => set({ system: e.target.checked })} className="accent-brandOrange w-4 h-4" />
              ⚙️ عمليات النظام <span className="font-numbers text-gray-500">({systemCount})</span>
            </label>
          )}
          {filtered && (
            <button type="button" onClick={() => set({ ...NO_FILTER, system: f.system })} className="flex items-center gap-1 text-[14px] text-gray-300 hover:text-white underline max-[1023px]:min-h-[44px]">
              <X className="w-4 h-4" /> شيل الفلاتر
            </button>
          )}
        </div>
      </div>

      {/* 📊 ملخص الفترة: الضغط بيفلتر (وتاني ضغطة بتشيل الفلتر) - the period's summary: a click filters (again = clear) */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 max-[639px]:flex-nowrap max-[639px]:overflow-x-auto max-[639px]:[&>*]:shrink-0">
        {/* 👥 تغييرات العملاء (للأدمن): كل تعديل / لوكيشن / شيل، والطلبات المستنية موافقة - customer changes (admins): edits, locations, removals and the requests waiting for approval */}
        {news.allowed && (
          <button type="button" data-changes-filter aria-pressed={changes} onClick={() => onChanges(!changes)} className={`flex items-center gap-2 ${chip(changes)}`}>
            👥 تغييرات العملاء
            {news.pending + news.unseen > 0 && <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] leading-none text-white">{news.pending + news.unseen}</span>}
          </button>
        )}
        {!changes && CHIPS.map((c) => {
          const s = summary[c];
          const on = f.category === c;
          const red = c === "failed";
          return (
            <button
              key={c}
              type="button"
              onClick={() => set({ category: on ? "" : c })}
              aria-pressed={on}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[14px] font-bold whitespace-nowrap transition-colors max-[1023px]:min-h-[44px] ${
                on ? (red ? "border-statusRed bg-statusRed/20 text-white" : "border-brandOrange bg-brandOrange/15 text-white") : red && s.n ? "border-statusRed/50 bg-card text-statusRed hover:bg-statusRed/10" : "border-cardBorder bg-card text-gray-300 hover:bg-cardBorder"
              }`}
            >
              <span>{LABEL_OF[c]}</span>
              <span className="font-numbers text-[16px] text-white">{s.n}</span>
              {s.sum > 0 && <span className="font-numbers text-[13px] text-gray-400">· {money(s.sum)} ج</span>}
            </button>
          );
        })}
        {/* 🔴 المراجعة: السجل قدام ERPNext - the reconciliation: the log against ERPNext */}
        {!changes && data && (
          <button
            type="button"
            onClick={() => setOpenChecks((x) => !x)}
            aria-expanded={openChecks}
            disabled={!data.checks.length}
            className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[14px] font-extrabold whitespace-nowrap max-[1023px]:min-h-[44px] max-[639px]:-order-1 ${reds ? "border-statusRed bg-statusRed/20 text-white" : "border-statusGreen/50 bg-card text-statusGreen"}`}
          >
            {reds ? `🔴 محتاج مراجعة: ${reds}` : "🟢 كله متطابق مع ERPNext"}
            {data.checks.length > reds && <span className="text-[13px] text-gray-300">(+{data.checks.length - reds} للعلم)</span>}
            {data.checks.length > 0 && <ChevronDown className={`w-4 h-4 ${openChecks ? "rotate-180" : ""}`} />}
          </button>
        )}
      </div>
      {!changes && openChecks && data && data.checks.length > 0 && (
        <div className="shrink-0 max-h-[calc(34*var(--vh,1vh))] overflow-auto rounded-2xl border border-statusRed/50 bg-card p-2 flex flex-col gap-1">
          {data.checks.map((c, i) => (
            <div key={i} className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-xl px-3 py-1.5 text-[14px] ${c.level === "red" ? "bg-statusRed/10" : "bg-background/40"}`}>
              <b className={c.level === "red" ? "text-statusRed" : "text-statusAmber"}>{CHECK_LABEL[c.kind]}</b>
              <span className="font-numbers text-gray-400 whitespace-nowrap">{days.length > 1 || from !== to ? `${dayTitle(dayOf(c.at))} ` : ""}{time(c.at, false)}</span>
              <span className="text-gray-300">{c.who}</span>
              <span className="font-bold text-white">{c.title}</span>
              {c.amount !== null && <span className="font-numbers text-white whitespace-nowrap">{money(c.amount)} ج</span>}
              <span className="text-gray-300 break-words">{c.detail}</span>
              {c.docs.slice(0, 4).map((d) => (
                <a key={d.name} href={d.url ?? undefined} target="_blank" rel="noopener noreferrer" className="font-numbers text-[13px] text-sky-300 hover:underline" dir="ltr">
                  {d.name}
                </a>
              ))}
            </div>
          ))}
        </div>
      )}
      {!changes && data?.notes.map((x) => (
        <p key={x} className="shrink-0 rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-1.5 text-[14px] text-statusAmber">
          {x}
        </p>
      ))}
      {notice && (
        <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-start rounded-xl border border-cardBorder bg-card px-3 py-2 text-white text-[15px]">
          {notice} <span className="text-gray-500">✕</span>
        </button>
      )}

      {changes && news.allowed && (
        <div className="min-h-0 flex-1 max-[1023px]:flex-none">
          <CustomerChangesView onOpen={(id) => router.push(`/customers?customer=${encodeURIComponent(id)}`)} known={ANY_CUSTOMER} onDecided={() => void mutate()} />
        </div>
      )}
      {/* الجدول - the table */}
      <div className={changes ? "hidden" : "flex-1 min-h-0 overflow-auto rounded-2xl border border-cardBorder bg-card max-[639px]:flex-none max-[639px]:overflow-visible"}>
        {!data ? (
          <p className="p-6 text-center text-gray-400">{error ? `مش قادر أقرا السجل — ${error.message}` : "بيقرا السجل وشغل ERPNext…"}</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-gray-400">{filtered ? "مفيش عمليات بالفلاتر دي" : "مفيش عمليات في الفترة دي 👌"}</p>
        ) : (
          <table data-m-cards className="w-full min-w-[1330px] table-fixed text-[14px] border-separate border-spacing-0">
            <colgroup>
              <col className="w-[104px]" />
              <col className="w-[132px]" />
              <col className="w-[140px]" />
              <col className="w-[140px]" />
              <col />
              <col className="w-[92px]" />
              <col className="w-[160px]" />
              <col className="w-[172px]" />
              <col className="w-[136px]" />
              <col className="w-[92px]" />
            </colgroup>
            <thead className="sticky top-0 bg-card z-10">
              <tr className="text-gray-400 text-start">
                {["الوقت", "مين", "العملية", "العميل / المندوب", "التفاصيل", "المبلغ", "قبل ← بعد", "ERPNext", "الحالة", ""].map((h, i) => (
                  <th key={i} className="px-2 py-2 text-start font-bold border-b border-cardBorder whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {drawn.map((d) => {
                const t = totalsOf(d.rows);
                return (
                  <Fragment key={d.day}>
                    {/* فاصل اليوم بإجمالياته - the day separator with its totals */}
                    <tr>
                      <td colSpan={10} className="sticky top-[37px] z-[5] bg-cardBorder/70 backdrop-blur px-3 py-1.5 border-b border-cardBorder">
                        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
                          <b className="text-white">📅 {dayTitle(d.day)}</b>
                          <span className="text-gray-300 font-numbers">{d.rows.length} عملية</span>
                          {DAY_TOTALS.filter((c) => t[c].n > 0).map((c) => (
                            <span key={c} className={c === "failed" ? "text-statusRed" : "text-gray-300"}>
                              {LABEL_OF[c]} <b className="font-numbers text-white">{t[c].n}</b>
                              {MONEY_CATEGORIES.includes(c as TlCategory) && t[c].sum > 0 && <span className="font-numbers"> · {money(t[c].sum)} ج</span>}
                            </span>
                          ))}
                        </span>
                      </td>
                    </tr>
                    {d.items.map((it) => (it.kind === "group" ? renderGroup(it) : renderRow(it.row)))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        {more > 0 && (
          <button type="button" onClick={() => setLimit((x) => x + PAGE)} className="m-3 min-h-[44px] rounded-xl border border-cardBorder px-4 text-[15px] font-bold text-white hover:bg-cardBorder">
            وريني {money(Math.min(more, PAGE))} كمان (فاضل {money(more)})
          </button>
        )}
      </div>

      {report && <AuditReport date={report} onClose={() => setReport(null)} />}
      {invoice && (
        <Modal title={`✏️ تصحيح الفاتورة ${invoice}`} onClose={() => (setInvoice(null), reload())}>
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
              reload();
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

