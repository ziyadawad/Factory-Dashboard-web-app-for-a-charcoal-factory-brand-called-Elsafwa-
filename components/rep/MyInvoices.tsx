"use client";

// 📋 فواتيري: النهارده (الأحدث فوق) بالوقت والعميل والباكتات والإجمالي وتقسيم الدفع والحالة (✅ اتسجلت / ⏳ مستنية /
// ⚠ فيها مشكلة)، والضغط على فاتورة = أزرارها: 📄 التفاصيل (على الشاشة بس) / 🖨️ طباعة (على طول) / تعديل / إلغاء. تحتها 📅 فواتير الشهر (متجمعة باليوم) .
// طلب واحد لكل شاشة، وآخر نسخة محفوظة على الموبايل فبتظهر على طول
// My invoices: today (newest first) with time, customer, packets, total, payment split and status (✅ saved / ⏳ waiting
// / ⚠ a problem); tapping one = its buttons: 📄 details (on screen only) / 🖨️ print (directly) / edit / cancel. Below: 📅 this month (grouped by day).
// One request per screen, and the last copy is kept on the phone so it shows at once
import { cairoToday, lastMonths } from "@/lib/cairo-day";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatTime12 } from "@/lib/format";
import type { RepCollectionRow, RepInvoiceRow, RepListTotals, RepMonthInvoices, RepOptions, RepReceipt, RepToday } from "@/lib/rep-types";
import type { QueuedInvoice } from "@/lib/rep-queue";
import type { RepExpenseRow } from "@/lib/rep-expenses";
import { money, repFetch } from "./api";
import { appKey } from "@/lib/rep-item-key";
import { InvoiceEditPanel, type EditSender } from "../InvoicePayments";
import { AmendDialog } from "../InvoiceAmend";
import type { InvoicePayments } from "@/lib/invoice-payments";
import { connectForPrint, needsBluefy, printErrorText, PrintBusyError, printReceipt } from "@/lib/rep-print";

// 📄 / 🖨️ لكل فاتورة وتحصيل: التفاصيل = الشاشة بس (عمرها ما بتطبع ولا بتفتح البلوتوث)؛ الطباعة = على طول (بتوصّل الطابعة الأول
// لو مش متوصلة — من الضغطة نفسها عشان قايمة البلوتوث تتفتح — والإيصال بيتجاب في نفس الوقت)
// Per invoice and collection: details = on screen only (never prints or opens Bluetooth); print = directly (connects the
// printer first when needed — from the tap itself so the Bluetooth chooser may open — while the receipt loads)
type Opener = {
  details: (r: RepReceipt, invoice: string | null) => void;
  printing: string | null; // المفتاح اللي بيطبع دلوقتي - the key printing now
  print: (key: string, load: () => Promise<RepReceipt>) => void;
};
const OpenerContext = createContext<Opener | null>(null);
const useOpener = () => useContext(OpenerContext)!;
type PrintNote = { key: string; text: string; ok: boolean } | null;
function usePrinter(details: Opener["details"]) {
  const [printing, setPrinting] = useState<string | null>(null);
  const [note, setNote] = useState<PrintNote>(null);
  const busy = useRef(false);
  const print = useCallback(
    (key: string, load: () => Promise<RepReceipt>) => {
      if (busy.current) return; // ضغطة تانية وهي بتطبع = بتتجاهل - a second tap while printing is ignored
      busy.current = true;
      setPrinting(key);
      setNote(null);
      // 🍏 آيفون من غير Bluefy: الإيصال بشرح Bluefy (مفيش طباعة من هنا) - an iPhone without Bluefy: the receipt with the guide
      const bluefy = needsBluefy();
      const link = bluefy ? null : connectForPrint();
      link?.catch(() => {}); // الخطأ بيتعرض تحت - shown below
      (async () => {
        try {
          const r = await load();
          if (bluefy) return details(r, null);
          await link;
          const st = await printReceipt(r);
          setNote({ key, ok: true, text: `✓ اتطبعت · ${st.seconds} ث` });
        } catch (e) {
          if (e instanceof PrintBusyError) return;
          setNote({ key, ok: false, text: await printErrorText(e) });
        } finally {
          busy.current = false;
          setPrinting(null);
        }
      })();
    },
    [details],
  );
  return { printing, note, print };
}
const NoteContext = createContext<{ note: PrintNote; onSettings?: () => void }>({ note: null });
function PrintNoteLine({ k }: { k: string }) {
  const { note, onSettings } = useContext(NoteContext);
  if (note?.key !== k) return null;
  return (
    <p role={note.ok ? "status" : "alert"} className={`text-center text-[14px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>
      {note.text}
      {!note.ok && onSettings && (
        <>
          {" "}
          <button type="button" onClick={onSettings} className="underline underline-offset-4">
            الإعدادات
          </button>
        </>
      )}
    </p>
  );
}

// ✏️ تعديل فاتورتي (من غير موافقة، لحد editDays بعد تاريخها) - editing my invoice (no approval, up to editDays after its date)
const repSender: EditSender = (body) => repFetch("/api/rep/invoice-edits", { json: body, timeoutMs: 45_000 });
const repAmend = (body: Record<string, unknown>) => repFetch<Record<string, unknown>>("/api/rep/invoice-amend", { json: body, timeoutMs: 60_000 });

// 💳 طريقة الدفع + ✏️ التعديل لما الفاتورة تتفتح - how it was paid + editing, when the invoice is opened
function MyPayments({ name, onEdited, onAddItems, onEditable }: { name: string; onEdited: () => void; onAddItems?: () => void; onEditable?: (ok: boolean) => void }) {
  const [data, setData] = useState<InvoicePayments | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [amend, setAmend] = useState(false);
  useEffect(() => {
    let live = true;
    repFetch<InvoicePayments>(`/api/rep/invoice-payments?name=${encodeURIComponent(name)}`)
      .then((d) => {
        if (!live) return;
        setData(d);
        onEditable?.(d.editable.ok);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, tick]);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[14px] font-bold text-gray-300">💳 طريقة الدفع والتعديل</p>
      {data ? (
        <InvoiceEditPanel
          data={data}
          send={repSender}
          rep
          compact
          onAddItems={onAddItems}
          onAmend={() => setAmend(true)}
          onChanged={() => {
            setTick((t) => t + 1);
            onEdited();
          }}
        />
      ) : (
        <p className="text-[13px] text-gray-500">{error ?? "جاري التحميل…"}</p>
      )}
      {amend && data && (
        <AmendDialog
          invoice={name}
          send={repAmend}
          merge={data.returns.length > 0}
          onClose={() => setAmend(false)}
          onDone={() => {
            setTick((t) => t + 1);
            onEdited();
          }}
        />
      )}
    </div>
  );
}

export const LIST_KEY = "elsafwa:rep:list:";
const nowCairo = cairoToday;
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

// ⏳ التحويل الآجل لوحده والآجل العادي لوحده - the later transfer apart from plain credit
// ⏳ الدفعة المستنية (ERPNext كان مشغول) لوحدها بالأحمر — مش آجل - the pending payment apart, in red — not credit
const PayChips = ({ parts, remaining: rem, transfer = 0, pending = 0 }: { parts: { text: string; amount: number }[]; remaining: number; transfer?: number; pending?: number }) => {
  const wait = Math.min(pending, rem);
  const remaining = rem - wait;
  return parts.length === 0 && rem <= 0 ? null : (
    <div className="flex flex-wrap gap-1">
      {wait > 0 && (
        <span className="rounded-md bg-statusRed/15 px-1.5 py-0.5 text-[12px] font-bold text-statusRed">
          ⏳ دفعة مستنية <span className="font-numbers">{money(wait)}</span>
        </span>
      )}
      {parts.map((p, i) => (
        <span key={i} className="rounded-md bg-statusGreen/10 px-1.5 py-0.5 text-[12px] font-bold text-statusGreen">
          {p.text} <span className="font-numbers">{money(p.amount)}</span>
        </span>
      ))}
      {Math.min(transfer, remaining) > 0 && (
        <span className="rounded-md bg-sky-400/10 px-1.5 py-0.5 text-[12px] font-bold text-sky-300">
          ⏳ تحويل آجل <span className="font-numbers">{money(Math.min(transfer, remaining))}</span>
        </span>
      )}
      {remaining - Math.min(transfer, remaining) > 0.009 && (
        <span className="rounded-md bg-statusAmber/10 px-1.5 py-0.5 text-[12px] font-bold text-statusAmber">
          آجل <span className="font-numbers">{money(remaining - Math.min(transfer, remaining))}</span>
        </span>
      )}
    </div>
  );
};

// 🔄 إعادة تسجيل الدفعة المستنية (بالعلامة، فعمرها ما تتسجل مرتين) - retry the pending payment (by its marker, never twice)
function RetryPayment({ invoice, onDone }: { invoice: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await repFetch("/api/rep/pending-payments", { json: { invoice }, timeoutMs: 55_000 });
      setMsg("✅ الدفعة اتسجلت");
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-1 px-3 pb-3">
      <button type="button" onClick={go} disabled={busy} className="h-11 rounded-xl border border-statusRed/60 bg-statusRed/10 text-[15px] font-extrabold text-statusRed disabled:opacity-60">
        {busy ? "⏳ بيسجل…" : "🔄 إعادة تسجيل الدفعة"}
      </button>
      {msg && <p className="text-center text-[13px] font-bold text-gray-300">{msg}</p>}
    </div>
  );
}

// فاتورة متسجلة: الضغط بيفتح الأزرار (📄 التفاصيل / 🖨️ طباعة / تعديل / طلب إلغاء). مفيش إلغاء من التطبيق
// A saved invoice: tapping opens its buttons (details / print / edit / request a cancel). Never cancelled here
// onAddTo = «➕ إضافة على الفاتورة» (الأصلية بس؛ السيرفر بيتأكد من مهلة editDays) - the add-on button (originals only; the server checks the editDays window)
function SavedRow({ inv, showDate, onChanged, onAddTo, nested }: {
  inv: RepInvoiceRow;
  showDate?: boolean;
  onChanged: () => void;
  onAddTo?: () => void;
  nested?: boolean; // ➕ إضافة متعرضة تحت فاتورتها - an add-on shown under its invoice
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<null | "edit" | "cancel">(null);
  const [editable, setEditable] = useState(false); // ✏️ بيتعدّل على طول (من غير طلب) - editable directly (no request)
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
  const opener = useOpener();
  const receiptOf = async () => (await repFetch<{ receipt: RepReceipt }>(`/api/rep/invoice?name=${encodeURIComponent(inv.name)}`)).receipt;
  const details = () => run(async () => opener.details(await receiptOf(), inv.name));
  const printKey = `inv:${inv.name}`;
  const printingThis = opener.printing === printKey;
  const send = () =>
    run(async () => {
      if (mode === "edit") await repFetch("/api/rep/edit-request", { json: { name: inv.name, note } });
      else await repFetch("/api/rep/cancel", { json: { name: inv.name, reason: note } });
      setMode(null);
      setNote("");
      onChanged();
    });
  return (
    <div className={`rounded-2xl border bg-card/80 ${nested ? "border-brandBlue/40" : "border-cardBorder"} ${inv.cancelled ? "opacity-55" : ""}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full flex-col gap-1.5 p-3 text-start">
        <span className="flex items-center gap-2">
          <span dir="ltr" className="font-numbers text-[14px] font-bold text-gray-400">
            {showDate ? `${inv.date.slice(5)} ` : ""}
            {inv.time}
          </span>
          <span className="min-w-0 flex-1 truncate text-[17px] font-extrabold text-white">{nested ? "➕ إضافة" : inv.customerName}</span>
          {inv.edited && <span className="shrink-0 rounded-full border border-sky-400/50 bg-sky-400/10 px-2 text-[12px] font-bold text-sky-300">✏️ معدّلة</span>}
          <Status kind={inv.cancelled ? "cancelled" : "ok"} />
        </span>
        {inv.addOnOf && !nested && (
          <span className="text-[13px] font-bold text-sky-300">
            ➕ إضافة على فاتورة <span dir="ltr" className="font-numbers">{inv.addOnOf}</span>
          </span>
        )}
        <span className="flex items-center gap-3 text-[14px]">
          <span className="text-brandOrange">
            <b className="font-numbers">{inv.packets}</b> باكت
          </span>
          <span className="flex-1" />
          <b className="font-numbers text-[19px] text-white">{money(inv.total)}</b>
        </span>
        <PayChips parts={inv.payments} remaining={inv.remaining} transfer={inv.transfer ?? 0} pending={inv.pendingPay ?? 0} />
        {/* حالة طلب الإلغاء (من الداشبورد) - the cancel request status (decided on the dashboard) */}
        {inv.cancelStatus && (
          <span
            className={`self-start rounded-full border px-2.5 py-0.5 text-[13px] font-extrabold ${
              inv.cancelStatus === "pending"
                ? "border-statusAmber/60 bg-statusAmber/10 text-statusAmber"
                : inv.cancelStatus === "approved"
                  ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen"
                  : "border-statusRed/60 bg-statusRed/10 text-statusRed"
            }`}
          >
            {inv.cancelStatus === "pending" ? "⏳ طلب إلغاء مستني المراجعة" : inv.cancelStatus === "approved" ? "✅ اتلغت" : "❌ اترفض"}
          </span>
        )}
        {inv.editRequested && <span className="text-[12px] font-bold text-statusAmber">طلب التعديل اتبعت</span>}
      </button>
      {!inv.cancelled && (inv.pendingPay ?? 0) > 0 && <RetryPayment invoice={inv.name} onDone={onChanged} />}
      {open && !inv.cancelled && (
        <div className="flex flex-col gap-2 border-t border-white/5 p-3">
          <p dir="ltr" className="text-end font-numbers text-[12px] text-gray-400">
            {inv.name}
          </p>
          <MyPayments name={inv.name} onEdited={onChanged} onAddItems={onAddTo} onEditable={setEditable} />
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
            // 2×2 عشان تكفي على 360px - 2×2 so it fits on 360px
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={details} className="h-11 rounded-xl bg-brandOrange text-[15px] font-extrabold text-black disabled:opacity-50">
                {busy ? "…" : "📄 التفاصيل"}
              </button>
              <button
                type="button"
                disabled={opener.printing !== null}
                onClick={() => opener.print(printKey, receiptOf)}
                className="h-11 rounded-xl bg-brandBlue text-[15px] font-extrabold text-white disabled:opacity-50"
              >
                {printingThis ? "بيطبع…" : "🖨️ طباعة"}
              </button>
              {/* بعد مهلة التعديل: طلب للإدارة زي الأول - after the edit window: a request to the office as before */}
              <button
                type="button"
                disabled={inv.editRequested || editable}
                onClick={() => setMode("edit")}
                className="h-11 rounded-xl border border-brandBlue/60 text-[14px] font-bold text-sky-300 disabled:opacity-40"
              >
                {editable ? "✏️ عدّل من فوق" : "✏️ اطلب تعديل"}
              </button>
              <button
                type="button"
                // طلب واحد بس لكل فاتورة - one request per invoice
                disabled={inv.cancelStatus !== null}
                onClick={() => setMode("cancel")}
                className="h-11 rounded-xl border border-statusRed/50 text-[14px] font-bold text-statusRed disabled:opacity-40"
              >
                طلب إلغاء
              </button>
            </div>
          )}
          <PrintNoteLine k={printKey} />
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
      <PayChips parts={(q.receipt.payments ?? []).filter((p) => !p.failed)} remaining={q.receipt.remaining} transfer={q.receipt.transfer ?? 0} pending={q.receipt.pendingPay ?? 0} />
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

// 💵 التحصيلات النهارده (لوحدها، برّه إجماليات الفواتير): الوقت والعميل والمبلغ وكل طريقة بمبلغها والحالة، و📄 التفاصيل / 🖨️ طباعة
// Today's collections (apart from the invoice totals): time, customer, amount, every method with its amount, state; details / print
type CollectionsToday = { available: boolean; collections: RepCollectionRow[]; totals: { count: number; amount: number; posted: number; pending: number } };
function TodayCollections({ repId, refreshKey }: { repId: string; refreshKey: number }) {
  const opener = useOpener();
  const { data, error, load } = useSaved<CollectionsToday>(`${LIST_KEY}${repId}:collections:${nowCairo()}`, "/api/rep/collection");
  useEffect(() => {
    if (refreshKey > 0) load();
  }, [refreshKey, load]);
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const receiptOf = async (id: number) => (await repFetch<{ receipt: RepReceipt }>(`/api/rep/collection?id=${id}`)).receipt;
  const open = async (id: number) => {
    setBusy(id);
    setRowError(null);
    try {
      opener.details(await receiptOf(id), null);
    } catch (e) {
      setRowError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  if (data && !data.available) return null;
  const list = data?.collections ?? [];
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2 pt-2">
        <p className="flex-1 text-[18px] font-extrabold text-white">💵 التحصيلات</p>
        {data && (
          <span className="text-[14px] text-gray-400">
            <b className="font-numbers text-white">{data.totals.count}</b> · <b className="font-numbers text-[17px] text-statusGreen">{money(data.totals.amount)}</b> ج.م
          </span>
        )}
      </div>
      {error && !data && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
      {data && list.length === 0 && <p className="py-3 text-center text-[15px] text-gray-400">لسه مفيش تحصيلات النهارده</p>}
      {list.map((c) => (
        <CollectionCard key={c.id} c={c} busy={busy} onOpen={open} onPrint={() => opener.print(`col:${c.id}`, () => receiptOf(c.id))} />
      ))}
      {rowError && <p className="text-center text-[14px] font-bold text-statusRed">{rowError}</p>}
    </section>
  );
}

// 💵 كارت تحصيل: الوقت والعميل والمبلغ، كل طريقة بمبلغها، خصم التسوية، المديونية قبل ← بعد، الحالة، و📄 / 🖨️
// A collection card: time, customer, amount, every method with its amount, the settlement discount, debt before → after, state
function CollectionCard({ c, busy, onOpen, onPrint, showDate }: { c: RepCollectionRow; busy: number | null; onOpen: (id: number) => void; onPrint: () => void; showDate?: boolean }) {
  const opener = useOpener();
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-statusGreen/30 bg-card/80 p-3 text-start">
      <span className="flex items-center gap-2">
        <span dir="ltr" className="font-numbers text-[14px] font-bold text-gray-400">
          {showDate ? `${c.date.slice(5)} ` : ""}
          {c.time}
        </span>
        <span className="min-w-0 flex-1 truncate text-[17px] font-extrabold text-white">{c.customerName}</span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-extrabold ${
            c.gone ? "bg-statusRed/15 text-statusRed" : c.status === "posted" ? "bg-statusGreen/15 text-statusGreen" : c.status === "posting" ? "bg-sky-400/15 text-sky-300" : "bg-statusRed/15 text-statusRed"
          }`}
        >
          {c.gone ? "⚠️ ملغي" : c.status === "posted" ? "✅ اتسجل" : c.status === "posting" ? "بيتسجل…" : c.status === "partial" ? "⚠ جزء ما اتسجلش" : "⚠ ما اتسجلش"}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <span dir="ltr" className="font-numbers text-[12px] text-gray-500">{c.receiptNo}</span>
        {(c.edits?.length ?? 0) > 0 && <span className="rounded-full border border-sky-400/50 px-1.5 text-[11px] font-bold text-sky-300">✏️ معدّل</span>}
        <span className="flex-1" />
        <b className={`font-numbers text-[19px] ${c.gone && !c.amount ? "text-statusRed line-through" : "text-statusGreen"}`}>{money(c.amount > 0 ? c.amount : c.gone || c.failed)}</b>
      </span>
      <span className="flex flex-wrap gap-1">
        {c.parts
          .filter((p) => p.amount > 0)
          .map((p, i) => (
            <span key={i} className={`rounded-md px-1.5 py-0.5 text-[12px] font-bold ${p.state === "posted" ? "bg-statusGreen/10 text-statusGreen" : "bg-statusRed/10 text-statusRed"}`}>
              {p.label} <span className="font-numbers">{money(p.amount)}</span>
            </span>
          ))}
        {(c.discount ?? 0) > 0 && (
          <span className="rounded-md bg-statusAmber/10 px-1.5 py-0.5 text-[12px] font-bold text-statusAmber">
            🏷️ خصم تسوية <span className="font-numbers">{money(c.discount!)}</span>
          </span>
        )}
        {(c.discountFailed ?? 0) > 0 && <span className="rounded-md bg-statusRed/10 px-1.5 py-0.5 text-[12px] font-bold text-statusRed">⚠ خصم {money(c.discountFailed!)} ما اتسجلش</span>}
      </span>
      {c.before !== null && c.before !== undefined && (
        <span className="text-[13px] text-gray-400">
          المديونية <span className="font-numbers text-gray-200">{money(c.before)}</span> ← <span className="font-numbers font-bold text-white">{c.after === null || c.after === undefined ? "—" : money(c.after)}</span>
        </span>
      )}
      <span className="mt-1 grid grid-cols-2 gap-2">
        <button type="button" disabled={busy !== null} onClick={() => onOpen(c.id)} className="h-11 rounded-xl bg-brandOrange text-[15px] font-extrabold text-black disabled:opacity-50">
          {busy === c.id ? "…" : "📄 التفاصيل"}
        </button>
        <button type="button" disabled={opener.printing !== null || c.amount <= 0} onClick={onPrint} className="h-11 rounded-xl bg-brandBlue text-[15px] font-extrabold text-white disabled:opacity-50">
          {opener.printing === `col:${c.id}` ? "بيطبع…" : "🖨️ طباعة"}
        </button>
      </span>
      <PrintNoteLine k={`col:${c.id}`} />
    </div>
  );
}

// 📜 تحصيلاتي (تاب التحصيل): شهر بشهر، متجمعة باليوم بإجمالي كل يوم - my collections, month by month, grouped by day
const monthLabel = (m: string) => `${["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"][Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
export function CollectionHistory({ refreshKey, onDetails, onSettings }: { refreshKey: number; onDetails: (r: RepReceipt, invoice: string | null) => void; onSettings?: () => void }) {
  const [month, setMonth] = useState(() => nowCairo().slice(0, 7));
  const [data, setData] = useState<CollectionsToday | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const { printing, note, print } = usePrinter(onDetails);
  const opener = useMemo<Opener>(() => ({ details: onDetails, printing, print }), [onDetails, printing, print]);
  const notes = useMemo(() => ({ note, onSettings }), [note, onSettings]);
  useEffect(() => {
    let live = true;
    setError(null);
    repFetch<CollectionsToday>(`/api/rep/collection?month=${month}`)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
  }, [month, refreshKey]);
  const receiptOf = async (id: number) => (await repFetch<{ receipt: RepReceipt }>(`/api/rep/collection?id=${id}`)).receipt;
  const open = async (id: number) => {
    setBusy(id);
    setRowError(null);
    try {
      onDetails(await receiptOf(id), null);
    } catch (e) {
      setRowError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const shown = data && (data as CollectionsToday & { month?: string }).month === month ? data : null;
  const days = useMemo(() => {
    const m = new Map<string, RepCollectionRow[]>();
    for (const c of shown?.collections ?? []) m.set(c.date, [...(m.get(c.date) ?? []), c]);
    return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [shown]);
  if (data && !data.available) return null;
  return (
    <OpenerContext.Provider value={opener}>
      <NoteContext.Provider value={notes}>
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2 pt-2">
            <p className="flex-1 text-[19px] font-extrabold text-white">📜 تحصيلاتي</p>
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              aria-label="الشهر"
              className="h-10 rounded-xl border border-cardBorder bg-card px-2 text-[15px] font-bold text-white outline-none focus:border-brandOrange"
            >
              {lastMonths(12).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </div>
          {shown && (
            <p className="flex items-baseline justify-between rounded-xl border border-cardBorder bg-card/60 px-3 py-2 text-[14px] text-gray-300">
              <span>إجمالي {monthLabel(month)}</span>
              <span>
                <b className="font-numbers text-white">{shown.totals.count}</b> تحصيل · <b className="font-numbers text-[17px] text-statusGreen">{money(shown.totals.amount)}</b> ج.م
              </span>
            </p>
          )}
          {error && !shown && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
          {!shown && !error && <p className="py-3 text-center text-[15px] text-gray-400">جاري التحميل…</p>}
          {shown && days.length === 0 && <p className="py-3 text-center text-[15px] text-gray-400">مفيش تحصيلات في {monthLabel(month)}</p>}
          {days.map(([day, rows]) => (
            <div key={day} className="flex flex-col gap-2">
              <p className="flex items-baseline justify-between border-b border-white/10 pb-1 pt-1 text-[15px] font-extrabold text-gray-200">
                <span dir="ltr" className="font-numbers">{day}</span>
                <span className="font-numbers text-statusGreen">{money(rows.reduce((s, r) => s + r.amount, 0))} ج.م</span>
              </p>
              {rows.map((c) => (
                <CollectionCard key={c.id} c={c} busy={busy} onOpen={open} onPrint={() => print(`col:${c.id}`, () => receiptOf(c.id))} />
              ))}
            </div>
          ))}
          {rowError && <p className="text-center text-[14px] font-bold text-statusRed">{rowError}</p>}
        </section>
      </NoteContext.Provider>
    </OpenerContext.Provider>
  );
}

// 📜 مصروفاتي (تاب الصرف): شهر بشهر، إجمالي كل نوع، متجمعة باليوم؛ كل صرف: 📄 التفاصيل / 🖨️ طباعة لوحدهم
// My expenses (the صرف tab): month by month, a total per type, grouped by day; each: details / print apart
export type ExpensesList = { available: boolean; enabled: boolean; month: string; expenses: RepExpenseRow[]; total: number; byType: { type: string; label: string; amount: number; count: number }[] };
function ExpenseCard({ e, busy, onOpen, onPrint }: { e: RepExpenseRow; busy: number | null; onOpen: (id: number) => void; onPrint: () => void }) {
  const opener = useOpener();
  const live = e.status === "posted" || e.status === "pending";
  return (
    <div className={`flex flex-col gap-1.5 rounded-2xl border p-3 text-start ${live ? "border-statusAmber/30 bg-card/80" : "border-statusRed/30 bg-card/60 opacity-80"}`}>
      <span className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[17px] font-extrabold text-white">{e.typeLabel}</span>
        <span className="shrink-0 font-numbers text-[13px] text-gray-400">{formatTime12(e.time, true)}</span>
      </span>
      <span className="line-clamp-2 text-[14px] text-gray-300">📝 {e.reason}</span>
      {e.late && <span className="text-[13px] font-bold text-statusAmber">{`📅 متأخر — اتسجل ${Number(e.enteredDate.slice(8, 10))}/${Number(e.enteredDate.slice(5, 7))} ${formatTime12(e.time, true)}`}</span>}
      <span className="flex items-center gap-2">
        <span dir="ltr" className="font-numbers text-[12px] text-gray-500">{e.receiptNo}</span>
        {e.photo && <span className="text-[12px] text-gray-400">📷</span>}
        {e.fixes.some((f) => f.state === "posted" && !f.gone) && <span className="rounded-full border border-sky-400/50 px-1.5 text-[11px] font-bold text-sky-300">✏️ اتصحح</span>}
        {e.status === "cancelled" && <span className="rounded-full bg-statusRed/15 px-1.5 text-[11px] font-bold text-statusRed">🚫 اتلغى</span>}
        {e.status === "failed" && <span className="rounded-full bg-statusRed/15 px-1.5 text-[11px] font-bold text-statusRed">⚠ ما اتسجلش</span>}
        {e.status === "posting" && <span className="rounded-full bg-sky-400/15 px-1.5 text-[11px] font-bold text-sky-300">بيتسجل…</span>}
        <span className="flex-1" />
        <b className={`font-numbers text-[19px] ${live ? "text-statusAmber" : "text-gray-500 line-through"}`}>−{money(e.amount)}</b>
      </span>
      {e.before !== null && e.after !== null && (
        <span className="text-[13px] text-gray-400">
          الخزنة <span className="font-numbers text-gray-200">{money(e.before)}</span> ← <span className="font-numbers font-bold text-white">{money(e.after)}</span>
        </span>
      )}
      <span className="mt-1 grid grid-cols-2 gap-2">
        <button type="button" disabled={busy !== null || !live} onClick={() => onOpen(e.id)} className="h-11 rounded-xl bg-brandOrange text-[15px] font-extrabold text-black disabled:opacity-50">
          {busy === e.id ? "…" : "📄 التفاصيل"}
        </button>
        <button type="button" disabled={opener.printing !== null || !live} onClick={onPrint} className="h-11 rounded-xl bg-brandBlue text-[15px] font-extrabold text-white disabled:opacity-50">
          {opener.printing === `exp:${e.id}` ? "بيطبع…" : "🖨️ طباعة"}
        </button>
      </span>
      <PrintNoteLine k={`exp:${e.id}`} />
    </div>
  );
}
export function ExpenseHistory({ refreshKey, onDetails, onSettings }: { refreshKey: number; onDetails: (r: RepReceipt, invoice: string | null) => void; onSettings?: () => void }) {
  const [month, setMonth] = useState(() => nowCairo().slice(0, 7));
  const [data, setData] = useState<ExpensesList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const { printing, note, print } = usePrinter(onDetails);
  const opener = useMemo<Opener>(() => ({ details: onDetails, printing, print }), [onDetails, printing, print]);
  const notes = useMemo(() => ({ note, onSettings }), [note, onSettings]);
  useEffect(() => {
    let live = true;
    setError(null);
    repFetch<ExpensesList>(`/api/rep/expense?month=${month}`)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
  }, [month, refreshKey]);
  const receiptOf = async (id: number) => (await repFetch<{ receipt: RepReceipt }>(`/api/rep/expense?id=${id}`)).receipt;
  const open = async (id: number) => {
    setBusy(id);
    setRowError(null);
    try {
      onDetails(await receiptOf(id), null);
    } catch (e) {
      setRowError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const shown = data?.month === month ? data : null;
  const days = useMemo(() => {
    const m = new Map<string, RepExpenseRow[]>();
    for (const e of shown?.expenses ?? []) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [shown]);
  if (data && !data.available) return null;
  const count = shown?.byType.reduce((s, t) => s + t.count, 0) ?? 0;
  return (
    <OpenerContext.Provider value={opener}>
      <NoteContext.Provider value={notes}>
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2 pt-2">
            <p className="flex-1 text-[19px] font-extrabold text-white">📜 مصروفاتي</p>
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              aria-label="الشهر"
              className="h-10 rounded-xl border border-cardBorder bg-card px-2 text-[15px] font-bold text-white outline-none focus:border-brandOrange"
            >
              {lastMonths(12).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </div>
          {shown && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-cardBorder bg-card/60 px-3 py-2 text-[14px] text-gray-300">
              <p className="flex items-baseline justify-between">
                <span>إجمالي {monthLabel(month)}</span>
                <span>
                  <b className="font-numbers text-white">{count}</b> صرف · <b className="font-numbers text-[17px] text-statusAmber">{money(shown.total)}</b> ج.م
                </span>
              </p>
              {shown.byType.length > 0 && (
                <span className="flex flex-wrap gap-1.5">
                  {shown.byType.map((t) => (
                    <span key={t.type} className="rounded-md bg-statusAmber/10 px-1.5 py-0.5 text-[13px] font-bold text-statusAmber">
                      {t.label} <span className="font-numbers">{money(t.amount)}</span>
                    </span>
                  ))}
                </span>
              )}
            </div>
          )}
          {error && !shown && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
          {!shown && !error && <p className="py-3 text-center text-[15px] text-gray-400">جاري التحميل…</p>}
          {shown && days.length === 0 && <p className="py-3 text-center text-[15px] text-gray-400">مفيش صرف في {monthLabel(month)}</p>}
          {days.map(([day, rows]) => (
            <div key={day} className="flex flex-col gap-2">
              <p className="flex items-baseline justify-between border-b border-white/10 pb-1 pt-1 text-[15px] font-extrabold text-gray-200">
                <span dir="ltr" className="font-numbers">{day}</span>
                <span className="font-numbers text-statusAmber">{money(rows.filter((r) => r.status === "posted").reduce((s, r) => s + r.amount, 0))} ج.م</span>
              </p>
              {rows.map((e) => (
                <ExpenseCard key={e.id} e={e} busy={busy} onOpen={open} onPrint={() => print(`exp:${e.id}`, () => receiptOf(e.id))} />
              ))}
            </div>
          ))}
          {rowError && <p className="text-center text-[14px] font-bold text-statusRed">{rowError}</p>}
        </section>
      </NoteContext.Provider>
    </OpenerContext.Provider>
  );
}

// 📋 فواتير النهارده: كل إضافة تحت فاتورتها الأصلية وإجماليهم مع بعض - each add-on under its original, with their combined total
function TodayRows({ invoices, onChanged, onAddTo }: {
  invoices: RepInvoiceRow[];
  onChanged: () => void;
  onAddTo?: (inv: RepInvoiceRow) => void;
}) {
  const names = new Set(invoices.map((i) => i.name));
  const addonsOf = new Map<string, RepInvoiceRow[]>();
  for (const i of invoices) if (i.addOnOf && names.has(i.addOnOf)) addonsOf.set(i.addOnOf, [...(addonsOf.get(i.addOnOf) ?? []), i]);
  const top = invoices.filter((i) => !(i.addOnOf && names.has(i.addOnOf)));
  return (
    <>
      {top.map((inv) => {
        const extra = (addonsOf.get(inv.name) ?? []).slice().sort((a, b) => a.time.localeCompare(b.time));
        const canAdd = !!onAddTo && !inv.cancelled && !inv.addOnOf && inv.cancelStatus !== "approved";
        const row = <SavedRow key={inv.name} inv={inv} onChanged={onChanged} onAddTo={canAdd ? () => onAddTo!(inv) : undefined} />;
        if (!extra.length) return row;
        const live = [inv, ...extra].filter((i) => !i.cancelled);
        const sum = (pick: (i: RepInvoiceRow) => number) => Math.round(live.reduce((s, i) => s + pick(i), 0) * 100) / 100;
        return (
          <div key={inv.name} className="flex flex-col gap-1.5 rounded-3xl border border-brandBlue/30 bg-brandBlue/[0.04] p-1.5">
            {row}
            <div className="flex flex-col gap-1.5 ps-4">
              {extra.map((a) => (
                <SavedRow key={a.name} inv={a} nested onChanged={onChanged} />
              ))}
            </div>
            <p className="flex items-baseline gap-2 px-3 pb-1 text-[14px] text-gray-300">
              <span className="font-bold">الإجمالي مع الإضافة</span>
              <span className="text-brandOrange">
                <b className="font-numbers">{sum((i) => i.packets)}</b> باكت
              </span>
              <span className="flex-1" />
              <b className="font-numbers text-[19px] text-white">{money(sum((i) => i.total))}</b>
            </p>
            {sum((i) => i.remaining) > 0.009 && (
              <p className="px-3 pb-1 text-end text-[13px] text-statusAmber">
                باقي <span className="font-numbers">{money(sum((i) => i.remaining))}</span>
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}

// 📅 فواتير الشهر: إجماليات الشهر فوق، وكل يوم بعنوانه وإجماليه - this month: month totals on top, each day with its total
function MonthInvoices({ repId, onBack, onAddTo }: { repId: string; onBack: () => void; onAddTo?: (inv: RepInvoiceRow) => void }) {
  const month = nowCairo().slice(0, 7);
  const { data, error, loading, load } = useSaved<RepMonthInvoices>(`${LIST_KEY}${repId}:month:${month}`, `/api/rep/invoices?month=${month}`);
  const days = useMemo(() => {
    const map = new Map<string, RepInvoiceRow[]>();
    for (const inv of data?.invoices ?? []) map.set(inv.date, [...(map.get(inv.date) ?? []), inv]);
    // 💵 / 💸 يوم فيه تحصيل أو صرف بس = يوم في القايمة كمان - a day with only collections / expenses is listed too
    for (const date of Object.keys(data?.activity ?? {})) if (!map.has(date)) map.set(date, []);
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [data]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="flex items-center gap-2 rounded-full border border-white/10 bg-card/80 py-2 ps-3 pe-4 text-[16px] font-extrabold text-gray-100">
          <ArrowRight size={20} /> 📅 فواتير الشهر
        </button>
        <span className="flex-1" />
        {loading && <span className="text-[13px] text-gray-400">بيحدّث…</span>}
      </div>
      {data && <Totals t={data.totals} title={`إجمالي شهر ${Number(month.slice(5))}`} />}
      {data?.activityTotals && (data.activityTotals.collections.amount > 0 || data.activityTotals.expenses.amount > 0) && (
        <p className="-mt-1 flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-white/10 bg-card/60 px-3 py-2 text-[15px] font-bold">
          {data.activityTotals.collections.amount > 0 && (
            <span className="text-emerald-300">
              💵 إجمالي التحصيلات: <b className="font-numbers">{money(data.activityTotals.collections.amount)}</b> ({data.activityTotals.collections.count})
            </span>
          )}
          {data.activityTotals.expenses.amount > 0 && (
            <span className="text-rose-300">
              💸 إجمالي الصرف: <b className="font-numbers">{money(data.activityTotals.expenses.amount)}</b> ({data.activityTotals.expenses.count})
            </span>
          )}
        </p>
      )}
      {error && !data && <p className="text-center text-[16px] font-bold text-statusRed">{error}</p>}
      {!data && !error && <p className="py-8 text-center text-gray-400">جاري التحميل…</p>}
      {data?.invoices.length === 0 && days.length === 0 && <p className="py-8 text-center text-gray-400">مفيش فواتير الشهر ده</p>}
      {days.map(([date, list]) => {
        const live = list.filter((i) => !i.cancelled);
        const act = data?.activity?.[date];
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
            {act && (
              <p className="-mt-1 flex flex-wrap gap-x-4 px-2 text-[14px] font-bold">
                {act.collections && (
                  <span className="text-emerald-300">
                    💵 تحصيلات: <b className="font-numbers">{money(act.collections.amount)}</b> ({act.collections.count})
                  </span>
                )}
                {act.expenses && (
                  <span className="text-rose-300">
                    💸 صرف: <b className="font-numbers">{money(act.expenses.amount)}</b> ({act.expenses.count})
                  </span>
                )}
              </p>
            )}
            {list.map((inv) => (
              <SavedRow key={inv.name} inv={inv} onChanged={load} onAddTo={onAddTo && !inv.cancelled && !inv.addOnOf ? () => onAddTo(inv) : undefined} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export default function MyInvoices({
  options, queue, onReprint, onDetails, onSettings, onSend, onEdit, onDelete, refreshKey, onAddTo,
}: {
  onDetails: (r: RepReceipt, invoice: string | null) => void; // 📄 على الشاشة بس - on screen only
  onSettings?: () => void;
  onAddTo?: (inv: RepInvoiceRow) => void; // ➕ إضافة على فاتورة من النهارده - an add-on to one of today's invoices
  options: RepOptions | null;
  queue: QueuedInvoice[];
  onReprint: (r: RepReceipt) => void; // 🖨️ المؤقتة (من الموبايل) - the temporary one (from the phone)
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
  const packetsOf = (q: QueuedInvoice) => q.request.items.reduce((s, it) => s + it.qty * (packetsPer.get(appKey(it.code)) ?? 1), 0);
  const { printing, note, print } = usePrinter(onDetails);
  const opener = useMemo<Opener>(() => ({ details: onDetails, printing, print }), [onDetails, printing, print]);
  const notes = useMemo(() => ({ note, onSettings }), [note, onSettings]);
  const wrap = (body: React.ReactNode) => (
    <OpenerContext.Provider value={opener}>
      <NoteContext.Provider value={notes}>{body}</NoteContext.Provider>
    </OpenerContext.Provider>
  );

  if (view === "month") return wrap(<MonthInvoices repId={repId} onBack={() => setView("today")} onAddTo={onAddTo} />);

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

  return wrap(
    <div className="flex flex-col gap-3">
      {totals && <Totals t={totals} />}
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[18px] font-extrabold text-white">📋 فواتيري النهارده</p>
        {loading && <span className="text-[13px] text-gray-400">بيحدّث…</span>}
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
      {!data && !error && <p className="py-8 text-center text-gray-400">جاري التحميل…</p>}
      {/* Checks today's queue only: an unsent invoice from an earlier day must not hide the message */}
      {data?.invoices.length === 0 && todayQueue.length === 0 && <p className="py-8 text-center text-gray-400">لسه مفيش فواتير النهارده</p>}
      {data && <TodayRows invoices={data.invoices} onChanged={load} onAddTo={onAddTo} />}
      <button type="button" onClick={() => setView("month")} className="h-14 rounded-2xl border border-brandOrange/60 bg-brandOrange/10 text-[18px] font-extrabold text-brandOrange">
        📅 فواتير الشهر
      </button>
      <TodayCollections repId={repId} refreshKey={refreshKey} />
    </div>,
  );
}
