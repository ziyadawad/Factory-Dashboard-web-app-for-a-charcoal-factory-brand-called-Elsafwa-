"use client";

// ✏️ التعديلات: الإضافات اللي المناديب عملوها على فواتيرهم (كل إضافة = فاتورة بيع جديدة مربوطة بالأصلية، من غير موافقة).
// شارة حمرا بعدد اللي لسه متشافش، واللستة: المندوب، الوقت، الفاتورة الأصلية، اللي اتضاف، المبلغ، ولينك ERPNext.
// «✓ تم الاطلاع» لكل واحدة و«الكل» (Neon بس)
// Add-ons the reps made to their invoices (each = a new Sales Invoice linked to the original, no approval). A red badge
// with the unseen count; the list: rep, time, original invoice, what was added, amount, ERPNext links. «seen» per item and all
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import type { InvoiceAddon } from "@/lib/invoice-addons";
import type { InvoiceEdit } from "@/lib/invoice-edit-store";
import type { RepExpenseRow } from "@/lib/rep-expenses";

export type AddonRow = InvoiceAddon & { addonUrl: string | null; originalUrl: string | null };
export type EditLogRow = InvoiceEdit & { invoiceUrl: string | null };
export type ExpenseLogRow = RepExpenseRow & { seenAt: string | null };
export type AddonsData = { available: boolean; unseen: number; addons: AddonRow[]; edits?: EditLogRow[]; expenses?: ExpenseLogRow[] };

const money = (n: number) => Math.round(n).toLocaleString("en-US");
const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const cairoTime = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// الشريحة "✏️ التعديلات" + شارة حمرا بعدد اللي متشافش - the chip + a red badge with the unseen count
export function AddonsChip({ count, onClick, size = 15, short }: { count: number; onClick: () => void; size?: number; short?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative shrink-0 flex items-center gap-1.5 rounded-full border px-3 font-extrabold leading-[1.75] whitespace-nowrap transition-colors ${
        count > 0 ? "border-statusRed/70 bg-statusRed/10 text-white hover:bg-statusRed/20" : "border-cardBorder bg-background/60 text-gray-300 hover:text-white"
      }`}
      style={{ fontSize: size }}
      title={count > 0 ? `${count} تعديل على فواتير لسه متشافش` : "✏️ التعديلات على فواتير المناديب"}
      aria-label={count > 0 ? `التعديلات: ${count} جديدة` : "التعديلات"}
    >
      ✏️ <span className={short ? "sr-only" : ""}>التعديلات</span>
      {count > 0 && (
        <span dir="ltr" className="absolute -top-2 -end-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[13px] font-extrabold leading-none text-white ring-2 ring-card">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

async function markSeen(body: { ids: number[] } | { editIds: number[] } | { expenseIds: number[] } | { all: true }) {
  const res = await fetch("/api/sales/addons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
}

function Row({ a, onDone }: { a: AddonRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seen = !!a.seenAt;
  const link = (name: string, url: string | null, cls: string) =>
    url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" dir="ltr" className={`font-numbers font-extrabold underline-offset-4 hover:underline ${cls}`}>
        {name} ↗
      </a>
    ) : (
      <span dir="ltr" className={`font-numbers font-extrabold ${cls}`}>
        {name}
      </span>
    );
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-3 ${seen ? "border-cardBorder bg-background/40 opacity-70" : "border-statusRed/40 bg-statusRed/[0.04]"}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[19px] font-extrabold text-white">{toEnglishDigits(a.repName)}</span>
        <span className="text-[14px] text-gray-400 font-semibold">{toEnglishDigits(a.van)}</span>
        <span className="font-numbers text-[15px] text-gray-300">{cairoTime(a.createdAt)}</span>
        <span className="flex-1" />
        <b className="font-numbers text-[20px] text-brandOrange">+{money(a.amount)} ج.م</b>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[16px]">
        <span className="text-gray-200 font-bold">{a.customerName}</span>
        <span className="text-gray-400">
          على فاتورة {link(a.original, a.originalUrl, "text-sky-300")}
        </span>
        <span className="text-gray-400">
          الإضافة {link(a.addon, a.addonUrl, "text-brandOrange")}
        </span>
      </div>
      {/* اللي اتضاف - what was added */}
      <div className="flex flex-wrap gap-2 text-[14px]">
        {a.items.map((it, i) => (
          <span key={i} className="rounded-full border border-cardBorder bg-background/60 px-3 py-0.5 text-gray-200">
            {it.name} × <b className="font-numbers">{qty(it.qty)}</b>
          </span>
        ))}
        {a.packets > 0 && (
          <span className="rounded-full border border-brandOrange/40 bg-brandOrange/10 px-3 py-0.5 font-bold text-brandOrange">
            <b className="font-numbers">{qty(a.packets)}</b> باكت
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        {seen ? (
          <span className="text-[14px] text-gray-400">
            ✓ اتشافت <span className="font-numbers">{cairoTime(a.seenAt!)}</span>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await markSeen({ ids: [a.id] });
                onDone();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="h-11 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-5 text-[16px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
          >
            {busy ? "…" : "✓ تم الاطلاع"}
          </button>
        )}
        {error && <span className="text-[14px] font-bold text-statusRed">{error}</span>}
      </div>
    </li>
  );
}

// ✏️ صف تعديل فاتورة (خصم / مرتجع / طريقة دفع / آجل) - an invoice edit row
function EditRow({ e, onDone }: { e: EditLogRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seen = !!e.seenAt;
  const t = (n: number) => Math.round(n * 100) / 100;
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-2 ${seen ? "border-cardBorder bg-background/40 opacity-70" : "border-sky-400/50 bg-sky-400/[0.04]"}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[19px] font-extrabold text-white">{toEnglishDigits(e.repName)}</span>
        <span className="rounded-full border border-cardBorder px-2 text-[13px] text-gray-300">{e.byRole === "rep" ? "✏️ المندوب" : "✏️ الإدارة"}</span>
        <span className="font-numbers text-[15px] text-gray-300">{cairoTime(e.at)}</span>
        <span className={`text-[14px] font-bold ${e.status === "done" ? "text-statusGreen" : e.status === "posting" ? "text-statusAmber" : "text-statusRed"}`}>
          {e.status === "done" ? "✅ اتسجل" : e.status === "posting" ? "⏳ لسه بيتسجل" : `⚠ ما اتعملش${e.error ? `: ${e.error}` : ""}`}
        </span>
      </div>
      <p className="text-[17px] font-bold text-sky-200">{toEnglishDigits(e.summary)}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
        <span className="text-gray-200 font-bold">{toEnglishDigits(e.customerName)}</span>
        <span className="text-gray-400">
          {/^COL-/.test(e.invoice) ? "إيصال التحصيل" : "الفاتورة"}{" "}
          {e.invoiceUrl ? (
            <a href={e.invoiceUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-numbers font-extrabold text-sky-300 hover:underline">
              {e.invoice} ↗
            </a>
          ) : (
            <span dir="ltr" className="font-numbers">{e.invoice}</span>
          )}
        </span>
        {e.docs.map((d) =>
          d.url ? (
            <a key={d.name} href={d.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-numbers font-bold text-brandOrange hover:underline">
              {d.doctype}: {d.name} ↗
            </a>
          ) : (
            <span key={d.name} dir="ltr" className="font-numbers text-gray-300">
              {d.doctype}: {d.name}
            </span>
          )
        )}
      </div>
      {e.before && /^COL-/.test(e.invoice) && (
        <p className="font-numbers text-[14px] text-gray-300">
          التحصيل {t(e.before.total).toLocaleString("en-US")} ← <b className="text-white">{t((e.after ?? e.before).total).toLocaleString("en-US")}</b> · خصم التسوية {t(e.before.discount).toLocaleString("en-US")} ←{" "}
          <b className="text-white">{t((e.after ?? e.before).discount).toLocaleString("en-US")}</b> · رصيد العميل {t(e.before.remaining).toLocaleString("en-US")} ← <b className="text-white">{t((e.after ?? e.before).remaining).toLocaleString("en-US")}</b>
        </p>
      )}
      {e.before && !/^COL-/.test(e.invoice) && (
        <p className="font-numbers text-[14px] text-gray-300">
          الإجمالي {t(e.before.total).toLocaleString("en-US")} ← <b className="text-white">{t((e.after ?? e.before).total).toLocaleString("en-US")}</b> · الخصم {t(e.before.discount).toLocaleString("en-US")} ←{" "}
          <b className="text-white">{t((e.after ?? e.before).discount).toLocaleString("en-US")}</b> · المدفوع {t(e.before.paid).toLocaleString("en-US")} ← <b className="text-white">{t((e.after ?? e.before).paid).toLocaleString("en-US")}</b> · الباقي{" "}
          {t(e.before.remaining).toLocaleString("en-US")} ← <b className="text-white">{t((e.after ?? e.before).remaining).toLocaleString("en-US")}</b>
        </p>
      )}
      {e.details?.amend && (
        // ✏️ تعديل / 🔗 دمج: الأصناف والدفعات قبل ← بعد - an edit / merge: items and payments before → after
        <div className="grid gap-1 sm:grid-cols-2 font-numbers text-[13px] text-gray-300">
          {(["before", "after"] as const).map((k) => (
            <span key={k} className="rounded-lg border border-cardBorder bg-background/40 px-2 py-1">
              <b className="text-gray-400">{k === "before" ? "قبل" : "بعد"}: </b>
              {e.details.amend![k].map((l) => `${toEnglishDigits(l.name)} ${l.qty}×${l.rate}`).join(" · ")}
            </span>
          ))}
          {e.details.amend.payments.length > 0 && (
            <span className="sm:col-span-2">
              💳 {e.details.amend.payments.map((p) => `${p.pe}: ${p.before.toLocaleString("en-US")} ← ${p.after.toLocaleString("en-US")}`).join(" · ")}
              {e.details.amend.credit > 0 && <b className="text-statusGreen"> · رصيد للعميل {e.details.amend.credit.toLocaleString("en-US")}</b>}
            </span>
          )}
        </div>
      )}
      <div className="flex items-center gap-3">
        {seen ? (
          <span className="text-[14px] text-gray-400">
            ✓ اتشافت <span className="font-numbers">{cairoTime(e.seenAt!)}</span>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await markSeen({ editIds: [e.id] });
                onDone();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
            className="h-11 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-5 text-[16px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
          >
            {busy ? "…" : "✓ تم الاطلاع"}
          </button>
        )}
        {error && <span className="text-[14px] font-bold text-statusRed">{error}</span>}
      </div>
    </li>
  );
}

// 💸 صف صرف مندوب - a rep expense row
function ExpenseRow({ e, onDone }: { e: ExpenseLogRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seen = !!e.seenAt;
  const fixes = e.fixes.filter((f) => f.state === "posted" && !f.gone);
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-2 ${seen ? "border-cardBorder bg-background/40 opacity-70" : "border-statusAmber/50 bg-statusAmber/[0.04]"}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[19px] font-extrabold text-white">{toEnglishDigits(e.repName)}</span>
        <span className="rounded-full border border-statusAmber/50 px-2 text-[13px] font-bold text-statusAmber">💸 صرف</span>
        <span className="font-numbers text-[15px] text-gray-300">
          {e.date.split("-").reverse().join("-")} · {e.time}
        </span>
        {e.status === "cancelled" && <span className="text-[14px] font-bold text-statusRed">🚫 اتلغى</span>}
        <span className="flex-1" />
        <b className={`font-numbers text-[20px] ${e.status === "cancelled" ? "text-gray-500 line-through" : "text-statusAmber"}`}>−{money(e.amount)} ج.م</b>
      </div>
      <p className="text-[17px] font-bold text-gray-100">
        {e.typeLabel} <span className="text-gray-400">— {e.reason}</span>
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
        <span dir="ltr" className="font-numbers text-gray-300">{e.receiptNo}</span>
        {e.je &&
          (e.jeUrl ? (
            <a href={e.jeUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-numbers font-bold text-brandOrange hover:underline">
              Journal Entry: {e.je} ↗
            </a>
          ) : (
            <span dir="ltr" className="font-numbers text-gray-300">Journal Entry: {e.je}</span>
          ))}
        {e.photo && (
          <a href={`/api/sales/expenses/photo?id=${e.id}`} target="_blank" rel="noopener noreferrer" className="font-bold text-sky-300 hover:underline">
            📷 صورة البون
          </a>
        )}
        {e.before !== null && e.after !== null && (
          <span className="font-numbers text-gray-400">
            الخزنة {money(e.before)} ← <b className="text-white">{money(e.after)}</b>
          </span>
        )}
      </div>
      {fixes.map((f) => (
        <p key={f.n} className="text-[14px] text-sky-200">
          ✏️ {toEnglishDigits(f.by)}: {f.fromLabel} {money(f.fromAmount)} ← {f.toLabel} {money(f.toAmount)} {f.je && <span dir="ltr" className="font-numbers text-gray-400">({f.je})</span>}
        </p>
      ))}
      <div className="flex items-center gap-3">
        {seen ? (
          <span className="text-[14px] text-gray-400">
            ✓ اتشافت <span className="font-numbers">{cairoTime(e.seenAt!)}</span>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await markSeen({ expenseIds: [e.id] });
                onDone();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
            className="h-11 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-5 text-[16px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
          >
            {busy ? "…" : "✓ تم الاطلاع"}
          </button>
        )}
        {error && <span className="text-[14px] font-bold text-statusRed">{error}</span>}
      </div>
    </li>
  );
}

export default function AddonsPanel({ data, onClose, onChanged }: { data: AddonsData | undefined; onClose: () => void; onChanged: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // فلتر بالمندوب - a per-rep filter
  const [rep, setRep] = useState<string | null>(null);
  const reps = Array.from(new Set([...(data?.addons ?? []).map((a) => a.repName), ...(data?.edits ?? []).map((e) => e.repName), ...(data?.expenses ?? []).map((e) => e.repName)].filter(Boolean)));
  type Item = { kind: "addon"; at: string; a: AddonRow } | { kind: "edit"; at: string; e: EditLogRow } | { kind: "expense"; at: string; x: ExpenseLogRow };
  const items: Item[] = [
    ...(data?.addons ?? []).filter((a) => !rep || a.repName === rep).map((a): Item => ({ kind: "addon", at: a.createdAt, a })),
    ...(data?.edits ?? []).filter((e) => !rep || e.repName === rep).map((e): Item => ({ kind: "edit", at: e.at, e })),
    ...(data?.expenses ?? []).filter((x) => !rep || x.repName === rep).map((x): Item => ({ kind: "expense", at: `${x.date}T${x.time}`, x })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  const isSeen = (i: Item) => (i.kind === "addon" ? !!i.a.seenAt : i.kind === "edit" ? !!i.e.seenAt : !!i.x.seenAt);
  const unseen = items.filter((i) => !isSeen(i));
  const seen = items.filter(isSeen).slice(0, 40);
  const render = (i: Item) =>
    i.kind === "addon" ? <Row key={`a${i.a.id}`} a={i.a} onDone={onChanged} /> : i.kind === "edit" ? <EditRow key={`e${i.e.id}`} e={i.e} onDone={onChanged} /> : <ExpenseRow key={`x${i.x.id}`} e={i.x} onDone={onChanged} />;
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التعديلات">
      <div className="relative w-full max-w-[1000px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-4">
          <h2 className="text-[24px] font-extrabold text-white">✏️ التعديلات على الفواتير</h2>
          <span className="rounded-full bg-statusRed/15 border border-statusRed/60 px-3 text-[16px] font-extrabold text-statusRed font-numbers">{unseen.length} جديدة</span>
          <span className="flex-1" />
          {unseen.length > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await markSeen({ all: true });
                  onChanged();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              }}
              className="h-10 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-4 text-[15px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
            >
              {busy ? "…" : "✓ تم الاطلاع على الكل"}
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="px-5 pt-3 text-[14px] text-gray-400">
          كل تعديل = مستند تصحيح جنب الفاتورة (➕ فاتورة إضافة، ↩️ مرتجع، 🏷️ قيد خصم، 💳 تحويل داخلي، 📒 قيد آجل، 💵 دفعة، 💸 صرف المناديب) — الفاتورة نفسها مش بتتلغي. اتسجلت في ERPNext خلاص، مش محتاجة موافقة.
        </p>
        {reps.length > 1 && (
          <div className="flex flex-wrap gap-2 px-5 pt-3">
            {[null, ...reps].map((r) => (
              <button
                key={r ?? "all"}
                type="button"
                aria-pressed={rep === r}
                onClick={() => setRep(r)}
                className={`rounded-full border px-3 py-1 text-[15px] font-bold ${rep === r ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/60 text-gray-300"}`}
              >
                {r ? toEnglishDigits(r) : "الكل"}
              </button>
            ))}
          </div>
        )}
        {error && <p className="px-5 pt-2 text-[14px] font-bold text-statusRed">{error}</p>}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
          {data && !data.available && <p className="text-center text-statusAmber text-lg py-6">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {!data && <p className="text-center text-gray-400 text-lg py-6">جاري التحميل…</p>}
          {unseen.length === 0 && data?.available && <p className="text-center text-gray-400 text-lg py-6">مفيش تعديلات جديدة 👌</p>}
          <ul className="flex flex-col gap-3">{unseen.map(render)}</ul>
          {seen.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">اللي اتشافت (آخر 14 يوم)</h3>
              <ul className="flex flex-col gap-3">{seen.map(render)}</ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
