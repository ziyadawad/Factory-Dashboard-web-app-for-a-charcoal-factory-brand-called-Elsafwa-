"use client";

// 💵 تفاصيل تحصيل واحد: بتفتح من قايمة اليوم في مبيعات المناديب، ومن تقرير اليوم، ومن شيت التحصيلات. العميل، المبلغ، الطريقة
// والحساب، المديونية قبل ← بعد، لينك ERPNext، مين سجّلها، والأزرار: 📅 التاريخ (مستخدمين مبيعات المناديب)، 💳 الطريقة و✏️ المبلغ
// (مستخدمين ALL)، 🖨️ طباعة، 🗑️ حذف (الأدمن). كل زرار السيرفر بيفحصه تاني
// One collection's details, opened from the reps' day list, the daily report and the collections sheet: customer, amount,
// method and account, debt before → after, the ERPNext link, who registered it, and the actions: date (the sales page's users),
// method and amount (ALL users), print, delete (admin). The server checks every action again
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, X } from "lucide-react";
import { formatTime12, toEnglishDigits } from "@/lib/format";
import { useRefreshSignal } from "@/lib/refresh-bus";
import { useShareScope, useViewer, useCan } from "@/lib/share-context";
import type { RepCollectionRow } from "@/lib/rep-types";
import { shortDate } from "./DatePick";
import { DateMoveButton } from "./DateMoveDialog";
import { DeleteDialog, EditDialog, RestoreButton } from "./CollectionDialogs";
import { ReceiptPrintButton } from "./ReceiptPrint";

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const orDash = (n: number | null | undefined) => (n === null || n === undefined ? "—" : money(n));

export default function CollectionSheet({ id, row = null, onClose }: { id: number; row?: RepCollectionRow | null; onClose: () => void }) {
  const canMoney = useCan("collection_edit");
  const viewer = useViewer();
  const share = useShareScope();
  const [c, setC] = useState<RepCollectionRow | null>(row);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"col_method" | "col_amount" | "delete" | null>(null);
  const [tick, setTick] = useState(0);
  useRefreshSignal(() => setTick((t) => t + 1));
  useEffect(() => {
    let live = true;
    fetch(`/api/sales/collections?id=${id}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.ok && body.collection) {
          setC(body.collection);
          setError(null);
        } else setError(body.error ?? `HTTP ${res.status}`);
      })
      .catch(() => live && setError("غير متصل — جرب تاني بعد شوية"));
    return () => {
      live = false;
    };
  }, [id, tick]);

  // Esc بيقفل النافذة اللي فوق بس (نافذة التاريخ بتقفل نفسها) - Esc closes only the top layer (the date dialog handles its own)
  const esc = useRef(() => {});
  esc.current = () => (dialog ? setDialog(null) : onClose());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[data-date-move]")) return;
      e.stopPropagation();
      esc.current();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const posted = !!c && c.amount > 0 && c.status === "posted" && !c.gone;
  const btn = "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-xl border px-4 text-[15px] font-extrabold";
  const line = (label: string, value: React.ReactNode) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-white/5 py-1.5">
      <span className="text-[14px] text-gray-400">{label}</span>
      <span className="text-start font-bold text-gray-100">{value}</span>
    </div>
  );
  const body = (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-black/70 p-3" onClick={(e) => (e.stopPropagation(), onClose())} role="dialog" aria-modal="true" aria-label="تفاصيل التحصيل" dir="rtl">
      <div className="flex max-h-full w-full max-w-[620px] flex-col gap-3 overflow-auto rounded-2xl border border-cardBorder bg-card p-4 sm:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 text-[21px] font-extrabold text-white">
            💵 تحصيل {c && <span className="text-gray-200">— {toEnglishDigits(c.customerName)}</span>}
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {!c && !error && <p className="py-6 text-center text-gray-400">بيحمّل…</p>}
        {error && <p className="font-bold text-statusRed">{error}</p>}
        {c && (
          <>
            {!!c.gone && (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-statusRed/60 bg-statusRed/10 px-3 py-2 text-[15px] text-statusRed">
                <b>
                  ⚠️ ملغي من غير بديل: <span className="font-numbers">{money(c.gone)}</span> ج.م دفعته ملغية في ERPNext، ومش محسوبة في أي إجمالي.
                </b>
                <RestoreButton c={c} />
              </div>
            )}
            <p className={`font-numbers text-[32px] font-extrabold leading-tight ${c.gone && !c.amount ? "text-statusRed line-through" : "text-statusGreen"}`}>
              {money(c.amount > 0 ? c.amount : c.gone || c.failed)} <span className="text-[16px] text-gray-400">ج.م</span>
            </p>
            <div className="text-[15px]">
              {c.parts.map((p, i) => (
                <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/5 py-1.5">
                  <span className={`font-bold ${p.state === "posted" && !p.gone ? "text-gray-100" : "text-statusRed"}`}>
                    {p.gone && "⚠️ "}
                    {toEnglishDigits(p.label)} <span className="font-numbers">{money(p.gone ? p.was ?? 0 : p.amount)}</span>
                  </span>
                  {p.account && <span className="text-[13px] text-gray-400">{toEnglishDigits(p.account.replace(/\s*-\s*[^-]+$/, ""))}</span>}
                  <span className="flex-1" />
                  {p.pe &&
                    (p.peUrl ? (
                      <a href={p.peUrl} target="_blank" rel="noreferrer" dir="ltr" className="inline-flex items-center gap-1 rounded-md border border-brandBlue/50 px-2 py-0.5 font-numbers text-[13px] text-sky-300 hover:bg-brandBlue/15">
                        {p.pe} <ExternalLink size={12} />
                      </a>
                    ) : (
                      <span dir="ltr" className="font-numbers text-[13px] text-gray-400">{p.pe}</span>
                    ))}
                </div>
              ))}
              {line("المديونية قبل ← بعد", <span className="font-numbers">{orDash(c.before)} ← <b className="text-white">{orDash(c.after)}</b></span>)}
              {(c.discount ?? 0) > 0 && line("🏷️ خصم تسوية", <span className="font-numbers text-statusAmber">{money(c.discount!)}</span>)}
              {line("اليوم", <span className="font-numbers">{shortDate(c.date)}</span>)}
              {line(
                "سجّلها",
                <>
                  {toEnglishDigits(c.repName)} · <span className="font-numbers">{c.entered && c.entered !== c.date ? `${shortDate(c.entered)} ` : ""}{formatTime12(c.time, true)}</span>
                </>
              )}
              {line("الإيصال", <span dir="ltr" className="font-numbers text-gray-300">{c.receiptNo}</span>)}
              {c.area && line("📍 المنطقة", toEnglishDigits(c.area))}
              {c.note && line("📝 ملاحظة", c.note)}
            </div>
            {(c.edits ?? []).map((e) => (
              <p key={e.id} className="text-[13px] text-gray-400">
                {e.status === "done" ? "✏️" : "⚠"} {toEnglishDigits(e.summary)}
              </p>
            ))}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {posted && <DateMoveButton target={{ kind: "collection", id: c.id }} className={`${btn} col-span-2`} />}
              {canMoney && c.amount > 0 && !c.gone && (
                <>
                  <button type="button" onClick={() => setDialog("col_method")} className={`${btn} border-brandOrange/60 bg-brandOrange/10 text-brandOrange`}>
                    💳 تغيير طريقة الدفع
                  </button>
                  <button type="button" onClick={() => setDialog("col_amount")} className={`${btn} border-brandOrange/60 bg-brandOrange/10 text-brandOrange`}>
                    ✏️ تعديل المبلغ
                  </button>
                </>
              )}
              {!c.gone && <ReceiptPrintButton url={`/api/sales/collections?receipt=${c.id}`} className={`${btn} border-cardBorder text-gray-200 hover:text-white`} />}
              {viewer.admin && !share && (c.amount > 0 || !!c.gone) && (
                <button type="button" onClick={() => setDialog("delete")} className={`${btn} border-statusRed/60 bg-statusRed/10 text-statusRed`}>
                  🗑️ حذف
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        {c && dialog === "delete" && <DeleteDialog c={c} onClose={() => setDialog(null)} onDone={() => setTick((t) => t + 1)} />}
        {c && (dialog === "col_method" || dialog === "col_amount") && <EditDialog c={c} initial={dialog} onClose={() => setDialog(null)} onDone={() => setTick((t) => t + 1)} />}
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
