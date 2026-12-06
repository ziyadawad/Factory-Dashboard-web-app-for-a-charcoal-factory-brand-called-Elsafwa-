"use client";

// 📋 فواتيري: النهارده (الأحدث فوق) بالوقت والعميل والباكتات والإجمالي وتقسيم الدفع والحالة (✅ اتسجلت / ⏳ مستنية /
// ⚠ فيها مشكلة)، والضغط على فاتورة = تفاصيلها + إعادة طباعة. تحتها 📅 فواتير الشهر (متجمعة باليوم) و🔎 فواتير قديمة.
// طلب واحد لكل شاشة، وآخر نسخة محفوظة على الموبايل فبتظهر على طول
// My invoices: today (newest first) with time, customer, packets, total, payment split and status (✅ saved / ⏳ waiting
// / ⚠ a problem); tapping one = its details + reprint. Below: 📅 this month (grouped by day) and 🔎 older invoices.
// One request per screen, and the last copy is kept on the phone so it shows at once
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { RepInvoiceHit, RepInvoiceRow, RepListTotals, RepMonthInvoices, RepOptions, RepReceipt, RepToday } from "@/lib/rep-types";
import type { QueuedInvoice } from "@/lib/rep-queue";
import { money, repFetch } from "./api";

export const LIST_KEY = "elsafwa:rep:list:";
const nowCairo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
const DAY_NAMES = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const dayTitle = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};
const cairoDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(iso));
const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

// نسخة الموبايل + تحديث من السيرفر (طلب واحد) - the phone's copy + one refresh from the server
function useSaved<T>(key: string, url: string) {
  const [data, setData] = useState<T | null>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const fresh = await repFetch<T>(url);
      setData(fresh);
      setError(null);
      try {
        window.localStorage.setItem(key, JSON.stringify(fresh));
      } catch {}
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setLoading(false);
    }
  }, [key, url]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, load };
}

const Status = ({ kind }: { kind: "ok" | "wait" | "bad" | "cancelled" }) => {
  const [text, cls] =
    kind === "ok"
      ? ["✅ اتسجلت", "bg-statusGreen/15 text-statusGreen"]
      : kind === "wait"
        ? ["⏳ مستنية", "bg-statusAmber/15 text-statusAmber"]
        : kind === "bad"
          ? ["⚠ فيها مشكلة", "bg-statusRed/15 text-statusRed"]
          : ["ملغية", "bg-statusRed/10 text-statusRed"];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-extrabold ${cls}`}>{text}</span>;
};

function Totals({ t, title }: { t: RepListTotals; title?: string }) {
  const cell = (label: string, value: string, cls: string, big = false) => (
    <div>
      <p className="text-[13px] text-gray-400">{label}</p>
      <p className={`font-numbers font-extrabold ${big ? "text-[24px]" : "text-[19px]"} ${cls}`}>{value}</p>
    </div>
  );
  return (
    <div className="rounded-2xl border border-cardBorder bg-card/80 p-3">
      {title && <p className="mb-1 text-center text-[14px] font-bold text-gray-400">{title}</p>}
      <div className="grid grid-cols-3 gap-2 text-center">
        {cell("فواتير", String(t.count), "text-white", true)}
        {cell("باكت", t.packets.toLocaleString("en-US"), "text-brandOrange", true)}
        {cell("الإجمالي", money(t.total), "text-white", true)}
      </div>
      <div className="mt-1 grid grid-cols-2 gap-2 text-center">
        {cell("اتحصّل", money(t.paid), "text-statusGreen")}
        {cell("آجل", money(t.remaining), "text-statusAmber")}
      </div>
    </div>
  );
}

const PayChips = ({ parts, remaining }: { parts: { text: string; amount: number }[]; remaining: number }) =>
  parts.length === 0 && remaining <= 0 ? null : (
    <div className="flex flex-wrap gap-1">
      {parts.map((p, i) => (
        <span key={i} className="rounded-md bg-statusGreen/10 px-1.5 py-0.5 text-[12px] font-bold text-statusGreen">
          {p.text} <span className="font-numbers">{money(p.amount)}</span>
        </span>
      ))}
      {remaining > 0 && (
        <span className="rounded-md bg-statusAmber/10 px-1.5 py-0.5 text-[12px] font-bold text-statusAmber">
          آجل <span className="font-numbers">{money(remaining)}</span>
        </span>
      )}
    </div>
  );

// فاتورة متسجلة: الضغط بيفتح الأزرار (التفاصيل والطباعة / اطلب تعديل / طلب إلغاء). مفيش تعديل ولا إلغاء من التطبيق
// A saved invoice: tapping opens its buttons (details + print / request an edit / request a cancel). Never edited here
function SavedRow({ inv, showDate, onReprint, onChanged }: { inv: RepInvoiceRow; showDate?: boolean; onReprint: (r: RepReceipt) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<null | "edit" | "cancel">(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(false);
    }
  };
  const details = () => run(async () => onReprint((await repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(inv.name)}`)).receipt));
  const send = () =>
    run(async () => {
      if (mode === "edit") await repFetch("/api/rep/edit-request", { json: { name: inv.name, note } });
      else await repFetch("/api/rep/cancel", { json: { name: inv.name, reason: note } });
      setMode(null);
      setNote("");
      onChanged();
    });
  return (
    <div className={`rounded-2xl border border-cardBorder bg-card/80 ${inv.cancelled ? "opacity-55" : ""}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full flex-col gap-1.5 p-3 text-start">
        <span className="flex items-center gap-2">
          <span dir="ltr" className="font-numbers text-[14px] font-bold text-gray-400">
            {showDate ? `${inv.date.slice(5)} ` : ""}
            {inv.time}
          </span>
          <span className="min-w-0 flex-1 truncate text-[17px] font-extrabold text-white">{inv.customerName}</span>
          <Status kind={inv.cancelled ? "cancelled" : "ok"} />
        </span>
        <span className="flex items-center gap-3 text-[14px]">
          <span className="text-brandOrange">
            <b className="font-numbers">{inv.packets}</b> باكت
          </span>
          <span className="flex-1" />
          <b className="font-numbers text-[19px] text-white">{money(inv.total)}</b>
        </span>
        <PayChips parts={inv.payments} remaining={inv.remaining} />
        {(inv.cancelRequested || inv.editRequested) && (
          <span className="text-[12px] font-bold text-statusAmber">
            {[inv.cancelRequested && "طلب الإلغاء اتبعت", inv.editRequested && "طلب التعديل اتبعت"].filter(Boolean).join(" · ")}
          </span>
        )}
      </button>
      {open && !inv.cancelled && (
        <div className="flex flex-col gap-2 border-t border-white/5 p-3">
          <p dir="ltr" className="text-end font-numbers text-[12px] text-gray-500">
            {inv.name}
          </p>
          {mode ? (
            <>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                autoFocus
                placeholder={mode === "edit" ? "اكتب التعديل المطلوب (مثلا: الكمية 8 مش 10)" : "سبب الإلغاء (اختياري)"}
                className="w-full rounded-xl border border-cardBorder bg-background/60 p-2 text-[16px] text-white outline-none focus:border-brandOrange"
              />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setMode(null)} className="h-11 rounded-xl border border-cardBorder text-[15px] font-bold text-gray-300">
                  رجوع
                </button>
                <button
                  type="button"
                  disabled={busy || (mode === "edit" && !note.trim())}
                  onClick={send}
                  className={`h-11 rounded-xl text-[15px] font-extrabold text-white disabled:opacity-50 ${mode === "edit" ? "bg-brandBlue" : "bg-statusRed"}`}
                >
                  {busy ? "بيبعت…" : "ابعت الطلب للمراجعة"}
                </button>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button type="button" disabled={busy} onClick={details} className="h-11 rounded-xl bg-brandOrange text-[14px] font-extrabold text-black disabled:opacity-50">
                {busy ? "…" : "🧾 التفاصيل والطباعة"}
              </button>
              <button
                type="button"
                disabled={inv.editRequested}
                onClick={() => setMode("edit")}
                className="h-11 rounded-xl border border-brandBlue/60 text-[14px] font-bold text-sky-300 disabled:opacity-40"
              >
                ✏️ اطلب تعديل
              </button>
              <button
                type="button"
                disabled={inv.cancelRequested}
                onClick={() => setMode("cancel")}
                className="h-11 rounded-xl border border-statusRed/50 text-[14px] font-bold text-statusRed disabled:opacity-40"
              >
                طلب إلغاء
              </button>
            </div>
          )}
          {error && <p className="text-center text-[14px] font-bold text-statusRed">{error}</p>}
        </div>
      )}
    </div>
  );
}

// فاتورة لسه متبعتتش (على الموبايل): ✏️ تعديل / ابعت دلوقتي / اطبع المؤقتة / 🗑️ امسح - an unsent invoice (on the phone)
function PendingRow({
  q, packets, onEdit, onSend, onReprint, onDelete,
}: { q: QueuedInvoice; packets: number; onEdit: () => void; onSend: () => void; onReprint: () => void; onDelete: () => void }) {
  const failed = q.status === "failed";
  return (
    <div className={`flex flex-col gap-2 rounded-2xl border bg-card/80 p-3 ${failed ? "border-statusRed/50" : "border-statusAmber/50"}`}>
      <span className="flex items-center gap-2">
        <span dir="ltr" className="font-numbers text-[14px] font-bold text-gray-400">
          {cairoDate(q.createdAt) !== nowCairo() ? `${cairoDate(q.createdAt).slice(5)} ` : ""}
          {timeOf(q.createdAt)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[17px] font-extrabold text-white">{q.receipt.customerName}</span>
        <Status kind={failed ? "bad" : "wait"} />
      </span>
      <span className="flex items-center gap-3 text-[14px]">
        <span className="text-brandOrange">
          <b className="font-numbers">{packets}</b> باكت
        </span>
        <span className="flex-1" />
        <b className="font-numbers text-[19px] text-white">{money(q.receipt.total)}</b>
      </span>
      <PayChips parts={q.receipt.payments ?? []} remaining={q.receipt.remaining} />
      <p className={`rounded-lg px-2 py-1.5 text-[14px] font-bold ${failed ? "bg-statusRed/10 text-statusRed" : "bg-statusAmber/10 text-statusAmber"}`}>
        {failed ? `⚠ ${q.error ?? "ERPNext رفضها"}` : "📶 مستنية النت — هتتبعت لوحدها أول ما النت يرجع"}
      </p>
      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" onClick={onEdit} className="h-11 rounded-xl bg-brandBlue/90 text-[14px] font-extrabold text-white">
          ✏️ تعديل
        </button>
        <button type="button" onClick={onSend} className="h-11 rounded-xl bg-brandOrange text-[14px] font-extrabold text-black">
          📤 ابعت
        </button>
        <button type="button" onClick={onReprint} className="h-11 rounded-xl border border-cardBorder text-[14px] font-bold text-gray-200">
          🖨️ مؤقتة
        </button>
        <button type="button" onClick={onDelete} className="h-11 rounded-xl border border-statusRed/60 text-[14px] font-bold text-statusRed">
          🗑️ امسح
        </button>
      </div>
    </div>
  );
}

// 🔎 فواتيري القديمة: بالتاريخ (من / لحد) واسم العميل أو رقم الفاتورة، وكل واحدة «🖨️ إعادة طباعة» (نسخة)
// My older invoices: by date (from / to) and customer name or invoice number; each with a reprint (marked "نسخة")
function OldInvoices({ onReprint }: { onReprint: (r: RepReceipt) => void }) {
  const today = nowCairo();
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(weekAgo);
  const [to, setTo] = useState(today);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<RepInvoiceHit[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = async () => {
    setBusy("search");
    setError(null);
    try {
      const p = new URLSearchParams({ from, to, q: q.trim() });
      setHits((await repFetch<{ invoices: RepInvoiceHit[] }>(`/api/rep/invoices?${p}`)).invoices);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const reprint = async (name: string) => {
    setBusy(name);
    try {
      onReprint((await repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(name)}`)).receipt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const field = "h-12 w-full rounded-xl border border-cardBorder bg-background/60 px-3 text-[16px] text-white outline-none focus:border-brandOrange";
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-cardBorder bg-card/80 p-4">
      <p className="text-[18px] font-extrabold text-white">🔎 فواتير قديمة</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-400">
          من
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={`${field} font-numbers`} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-400">
          لحد
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={`${field} font-numbers`} />
        </label>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="اسم العميل أو رقم الفاتورة (اختياري)" className={field} />
      <button type="button" disabled={busy === "search"} onClick={search} className="h-12 rounded-xl bg-brandBlue/90 text-[17px] font-extrabold text-white disabled:opacity-50">
        {busy === "search" ? "بيدوّر…" : "🔎 دوّر"}
      </button>
      {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
      {hits?.length === 0 && <p className="py-3 text-center text-gray-500">مفيش فواتير بالبحث ده</p>}
      {hits?.map((inv) => (
        <div key={inv.name} className={`flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2 ${inv.cancelled ? "opacity-50" : ""}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] font-bold text-white">{inv.customerName}</p>
            <p dir="ltr" className="text-end font-numbers text-[12px] text-gray-400">
              {inv.name} · {inv.date} {inv.time}
            </p>
          </div>
          <span className="font-numbers text-[16px] font-extrabold text-white">{money(inv.total)}</span>
          {inv.cancelled ? (
            <span className="text-[13px] font-bold text-statusRed">ملغية</span>
          ) : (
            <button type="button" disabled={busy === inv.name} onClick={() => reprint(inv.name)} className="h-10 shrink-0 rounded-lg border border-cardBorder px-2.5 text-[14px] font-bold text-gray-100 disabled:opacity-50">
              🖨️ إعادة طباعة
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// 📅 فواتير الشهر: إجماليات الشهر فوق، وكل يوم بعنوانه وإجماليه - this month: month totals on top, each day with its total
function MonthInvoices({ repId, onBack, onReprint }: { repId: string; onBack: () => void; onReprint: (r: RepReceipt) => void }) {
  const month = nowCairo().slice(0, 7);
  const { data, error, loading, load } = useSaved<RepMonthInvoices>(`${LIST_KEY}${repId}:month:${month}`, `/api/rep/invoices?month=${month}`);
  const days = useMemo(() => {
    const map = new Map<string, RepInvoiceRow[]>();
    for (const inv of data?.invoices ?? []) map.set(inv.date, [...(map.get(inv.date) ?? []), inv]);
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [data]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="flex items-center gap-2 rounded-full border border-white/10 bg-card/80 py-2 ps-3 pe-4 text-[16px] font-extrabold text-gray-100">
          <ArrowRight size={20} /> 📅 فواتير الشهر
        </button>
        <span className="flex-1" />
        {loading && <span className="text-[13px] text-gray-500">بيحدّث…</span>}
      </div>
      {data && <Totals t={data.totals} title={`إجمالي شهر ${Number(month.slice(5))}`} />}
      {error && !data && <p className="text-center text-[16px] font-bold text-statusRed">{error}</p>}
      {!data && !error && <p className="py-8 text-center text-gray-500">جاري التحميل…</p>}
      {data?.invoices.length === 0 && <p className="py-8 text-center text-gray-500">مفيش فواتير الشهر ده</p>}
      {days.map(([date, list]) => {
        const live = list.filter((i) => !i.cancelled);
        return (
          <section key={date} className="flex flex-col gap-2">
            <div className="sticky top-0 z-10 -mx-1 flex items-baseline gap-2 rounded-xl bg-background/90 px-2 py-1.5 backdrop-blur md:top-[68px]">
              <span className="text-[16px] font-extrabold text-white">{dayTitle(date)}</span>
              <span className="text-[13px] text-gray-400">
                <b className="font-numbers">{live.length}</b> فاتورة · <b className="font-numbers text-brandOrange">{live.reduce((s, i) => s + i.packets, 0)}</b> باكت
              </span>
              <span className="flex-1" />
              <b className="font-numbers text-[17px] text-brandOrange">{money(Math.round(live.reduce((s, i) => s + i.total, 0) * 100) / 100)}</b>
            </div>
            {list.map((inv) => (
              <SavedRow key={inv.name} inv={inv} onReprint={onReprint} onChanged={load} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export default function MyInvoices({
  options, queue, onReprint, onSend, onEdit, onDelete, refreshKey,
}: {
  options: RepOptions | null;
  queue: QueuedInvoice[];
  onReprint: (r: RepReceipt) => void;
  onSend: (uuid?: string) => void;
  onEdit: (q: QueuedInvoice) => void;
  onDelete: (q: QueuedInvoice) => void;
  refreshKey: number; // بيزيد لما فاتورة تتسجل - bumps when an invoice is saved
}) {
  const repId = options?.rep.id ?? "rep";
  const [view, setView] = useState<"today" | "month">("today");
  const { data, error, loading, load } = useSaved<RepToday>(`${LIST_KEY}${repId}:today:${nowCairo()}`, "/api/rep/today");
  useEffect(() => {
    if (refreshKey > 0) load();
  }, [refreshKey, load]);
  const packetsPer = useMemo(() => new Map((options?.products ?? []).map((p) => [p.code, p.packets ?? 1])), [options]);
  const packetsOf = (q: QueuedInvoice) => q.request.items.reduce((s, it) => s + it.qty * (packetsPer.get(it.code) ?? 1), 0);

  if (view === "month") return <MonthInvoices repId={repId} onBack={() => setView("today")} onReprint={onReprint} />;

  // الإجماليات بالمستنية كمان (لسه مش في ERPNext) - totals include the waiting ones too (not in ERPNext yet)
  const todayQueue = queue.filter((q) => cairoDate(q.createdAt) === nowCairo());
  const totals: RepListTotals | null = data
    ? {
        count: data.totals.count + todayQueue.length,
        packets: data.totals.packets + todayQueue.reduce((s, q) => s + packetsOf(q), 0),
        total: Math.round((data.totals.total + todayQueue.reduce((s, q) => s + q.receipt.total, 0)) * 100) / 100,
        paid: Math.round((data.totals.paid + todayQueue.reduce((s, q) => s + q.receipt.paid, 0)) * 100) / 100,
        remaining: Math.round((data.totals.remaining + todayQueue.reduce((s, q) => s + q.receipt.remaining, 0)) * 100) / 100,
      }
    : null;
  const pending = [...queue].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="flex flex-col gap-3">
      {totals && <Totals t={totals} />}
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[18px] font-extrabold text-white">📋 فواتيري النهارده</p>
        {loading && <span className="text-[13px] text-gray-500">بيحدّث…</span>}
        {queue.length > 1 && (
          <button type="button" onClick={() => onSend()} className="rounded-xl border border-statusAmber/60 px-3 py-1.5 text-[14px] font-bold text-statusAmber">
            📤 ابعت الكل ({queue.length})
          </button>
        )}
      </div>
      {pending.map((q) => (
        <PendingRow key={q.uuid} q={q} packets={packetsOf(q)} onEdit={() => onEdit(q)} onSend={() => onSend(q.uuid)} onReprint={() => onReprint(q.receipt)} onDelete={() => onDelete(q)} />
      ))}
      {error && !data && <p className="text-center text-[16px] font-bold text-statusRed">{error}</p>}
      {!data && !error && <p className="py-8 text-center text-gray-500">جاري التحميل…</p>}
      {data?.invoices.length === 0 && pending.length === 0 && <p className="py-8 text-center text-gray-500">لسه مفيش فواتير النهارده</p>}
      {data?.invoices.map((inv) => (
        <SavedRow key={inv.name} inv={inv} onReprint={onReprint} onChanged={load} />
      ))}
      <button type="button" onClick={() => setView("month")} className="h-14 rounded-2xl border border-brandOrange/60 bg-brandOrange/10 text-[18px] font-extrabold text-brandOrange">
        📅 فواتير الشهر
      </button>
      <OldInvoices onReprint={onReprint} />
    </div>
  );
}
