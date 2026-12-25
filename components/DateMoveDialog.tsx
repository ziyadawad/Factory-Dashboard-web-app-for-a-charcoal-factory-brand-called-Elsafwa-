"use client";

// 📅 تغيير تاريخ العملية (أي حد عنده صفحة مبيعات المناديب): زرار + نافذة. اختيار اليوم بنفس أزرار الفترة (النهارده · امبارح ·
// أول امبارح · يوم تاني بالتقويم) ← معاينة من السيرفر للعلم (المستندات، الخزنة، رصيد العميل؛ أي سبب يمنع بيوقف) ← زرار واحد
// «📅 انقل» (إلغاء + amend في ERPNext). بيتسجل في سجل العمليات، وبعدها كل الشاشات بتتحدث
// Change an operation's date (anyone with the reps' sales page): a button + a dialog. The day via the period chips → a
// server preview as info (documents, the box, the customer's balance; a failed check blocks) → one «📅 انقل» button
// (cancel + amend in ERPNext). Logged; every screen refreshes after it
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSWRConfig } from "swr";
import { X } from "lucide-react";
import { useCanMoveDates } from "@/lib/share-context";
import PeriodChips, { dayOfPeriod, type Period } from "./PeriodChips";
import { shortDate } from "./DatePick";
import type { MovePreview, MoveResult } from "@/lib/date-move";

export type MoveTargetInput = { kind: "collection" | "expense"; id: number } | { kind: "invoice"; name: string } | { doctype: string; name: string };

const money = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => money(n).toLocaleString("en-US");

async function post(body: Record<string, unknown>): Promise<{ preview?: MovePreview; result?: MoveResult; error?: string }> {
  const res = await fetch("/api/audit/move", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as { preview?: MovePreview; result?: MoveResult; error?: string };
  if (!res.ok && !out.result) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

// الزرار: لمستخدمين مبيعات المناديب (ومش في لينك مشاركة) - the button: the sales page's users (never on a share link)
export function DateMoveButton({ target, compact = false, className = "" }: { target: MoveTargetInput; compact?: boolean; className?: string }) {
  const can = useCanMoveDates();
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title="📅 تغيير تاريخ العملية (إلغاء + amend في ERPNext بالتاريخ الجديد)"
        aria-label="تغيير تاريخ العملية"
        className={`rounded-lg border border-sky-400/40 bg-sky-400/10 font-bold text-sky-200 whitespace-nowrap hover:bg-sky-400/20 ${compact ? "px-1.5 py-0.5 text-[12px]" : "px-2 py-1 text-[13px]"} ${className}`}
      >
        📅{compact ? "" : " تغيير التاريخ"}
      </button>
      {open && <DateMoveDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function DateMoveDialog({ target, onClose }: { target: MoveTargetInput; onClose: () => void }) {
  const { mutate } = useSWRConfig();
  const [period, setPeriod] = useState<Period | null>(null);
  const [crossOk, setCrossOk] = useState(false);
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MoveResult | null>(null);
  const date = period ? dayOfPeriod(period) : null;

  useEffect(() => {
    if (!date) return;
    let live = true;
    setLoading(true);
    setError(null);
    setPreview(null);
    setCrossOk(false);
    post({ action: "preview", ...target, date })
      .then((out) => live && setPreview(out.preview ?? null))
      .catch((e) => live && setError(e instanceof Error ? e.message : "فشل"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const ready = !!preview && preview.problems.length === 0 && (!preview.crossMonth || crossOk) && !busy && !result;
  const apply = async () => {
    if (!ready || !date) return;
    setBusy(true);
    setError(null);
    try {
      const out = await post({ action: "apply", ...target, date, crossMonth: crossOk });
      setResult(out.result ?? null);
      if (out.result && !out.result.ok) setError(out.result.error ?? "النقل مكملش");
      void mutate(() => true); // كل الشاشات تتحدث (من غير ما تفضى) - every screen refreshes (without blanking)
    } catch (e) {
      setError(e instanceof Error ? e.message : "فشل");
    } finally {
      setBusy(false);
    }
  };

  const body = (
    // الكليك مبيطلعش للسطر اللي تحت (كشف الخزنة بيفتح تفاصيل السطر) - clicks never reach the row below (the ledger opens row details)
    <div
      className="fixed inset-0 z-[260] grid place-items-center bg-black/70 p-3"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      dir="rtl"
    >
      <div className="flex max-h-full w-full max-w-2xl flex-col gap-3 overflow-auto rounded-2xl border border-cardBorder bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[20px] font-extrabold text-white">📅 تغيير تاريخ العملية</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-cardBorder" aria-label="اقفل">
            <X className="h-5 w-5 text-gray-300" />
          </button>
        </div>
        <p className="rounded-xl border border-statusAmber/40 bg-statusAmber/10 px-3 py-2 text-[13px] text-statusAmber">
          المستند بيتلغي في ERPNext ويرجع نسخة جديدة (amend) بنفس كل حاجة والتاريخ الجديد، وبيتسجل في سجل العمليات.
        </p>
        <div className="flex flex-col gap-1.5">
          <span className="text-[14px] font-bold text-gray-300">اليوم الجديد</span>
          <PeriodChips value={period} onChange={setPeriod} ids={["today", "yesterday", "before", "day"]} />
        </div>

        {!date && <p className="text-[14px] text-gray-400">اختار اليوم الجديد عشان تبان المعاينة.</p>}
        {loading && <p className="text-[14px] text-gray-400">بيجهز المعاينة من ERPNext…</p>}
        {preview && (
          <div className="flex flex-col gap-2 text-[14px] text-gray-200">
            <p className="text-[16px] font-bold text-white">{preview.title}</p>
            <p>
              من <b className="font-numbers text-white">{preview.oldDate ? shortDate(preview.oldDate) : "—"}</b> ← لـ <b className="font-numbers text-brandOrange">{shortDate(preview.newDate)}</b>
            </p>
            <div className="flex flex-col gap-0.5">
              {preview.docs.map((d) => (
                <span key={d.name} className="font-numbers text-[13px] text-gray-300" dir="ltr">
                  {d.url ? (
                    <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">
                      {d.doctype} {d.name}
                    </a>
                  ) : (
                    `${d.doctype} ${d.name}`
                  )}{" "}
                  · {fmt(d.amount)} · {d.date}
                </span>
              ))}
            </div>
            {preview.customer && (
              <p>
                👤 رصيد {preview.customer.name}: <b className="font-numbers">{fmt(preview.customer.balance)}</b> (لازم يفضل زي ما هو)
              </p>
            )}
            {preview.treasury.map((t) => (
              <p key={t.account} className={t.ok ? "text-gray-300" : "font-bold text-statusRed"}>
                💼 خزنة {t.repName}: الحركة <span className="font-numbers">{fmt(t.delta)}</span> · أقل رصيد بعد النقل{" "}
                <b className="font-numbers">{fmt(t.worstAfter ?? 0)}</b> {t.worstDay && <span className="font-numbers">({shortDate(t.worstDay)})</span>} {t.ok ? "✅" : "❌"}
              </p>
            ))}
            {preview.notes.map((n) => (
              <p key={n} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-statusAmber">
                {n}
              </p>
            ))}
            {preview.crossMonth && preview.problems.length === 0 && (
              <label className="flex items-center gap-2 font-bold text-statusAmber">
                <input type="checkbox" checked={crossOk} onChange={(e) => setCrossOk(e.target.checked)} /> موافق على النقل بين الشهرين
              </label>
            )}
            {preview.problems.length > 0 && (
              <div className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-statusRed">
                <b>⛔ مينفعش يتنقل:</b>
                {preview.problems.map((p) => (
                  <p key={p}>• {p}</p>
                ))}
              </div>
            )}
          </div>
        )}
        {error && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[14px] text-statusRed">⚠️ {error}</p>}
        {result && (
          <div className="rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[14px] text-gray-100">
            <b className="text-statusGreen">{result.ok ? "✅ اتنقل" : "⚠️ النقل مكملش"}</b>
            {[...result.moved, ...result.recovered].map((m) => (
              <p key={m.old} className="font-numbers" dir="ltr">
                {m.doctype} {m.old} → {m.new} ({m.date})
              </p>
            ))}
            {result.customer && (
              <p>
                👤 رصيد العميل: <span className="font-numbers">{fmt(result.customer.before)}</span> ← <span className="font-numbers">{fmt(result.customer.after)}</span>
              </p>
            )}
          </div>
        )}
        {!result && preview && preview.problems.length === 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!ready} onClick={apply} className="max-[639px]:sticky max-[639px]:bottom-2 max-[639px]:z-10 max-[639px]:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] rounded-xl bg-brandOrange px-4 py-2 text-[15px] font-extrabold text-black disabled:opacity-40">
              {busy ? "بينقل…" : "📅 انقل"}
            </button>
          </div>
        )}
        {result && (
          <button type="button" onClick={onClose} className="self-start rounded-xl border border-cardBorder px-4 py-2 text-[15px] font-bold text-gray-200">
            قفل
          </button>
        )}
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
