"use client";

// 💳 تفاصيل مدين (من دايرته): الرصيد والإجماليات، كل حركة من ERPNext بالرصيد بعدها ولينك المستند، فلاتر، كشف حساب، والعمليات
// (دفع / صرف / تسوية / تعديل / إلغاء) لمن له صلاحية. ملء الشاشة على الموبايل
// A debtor's details (from the circle): balance and totals, every ERPNext move with its running balance and document link,
// filters, the statement, and the actions (repay / give / settle / edit / cancel) for whoever may. Full screen on phones
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { X } from "lucide-react";
import { cairoToday } from "@/lib/cairo-day";
import { DEBTOR_DOC, DEBTOR_KIND, type DebtorAction, type DebtorDetails, type DebtorKind, type DebtorMove } from "@/lib/debtor-types";
import { useCan } from "@/lib/share-context";
import CustomerStatement from "../CustomerStatement";
import { btnGreen, btnMain, btnPlain, field, getJson } from "../control/ui";
import { DateButton } from "../DatePick";
import DebtorDialog from "./DebtorDialog";

export const cash = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US");
export const dmy = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
const KIND_STYLE: Record<DebtorKind, string> = { opening: "text-gray-300", given: "text-orange-300", repaid: "text-statusGreen", settlement: "text-amber-300", invoice: "text-sky-300" };
type Period = "all" | "month" | "year" | "range";
const PERIODS: [Period, string][] = [["all", "الكل"], ["month", "الشهر"], ["year", "السنة"], ["range", "من / لـ"]];
// بحث من غير فرق بين أ/إ/ا وى/ي وة/ه - a search ignoring Arabic spelling variants
const plain = (s: string) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/,/g, "");

export default function DebtorSheet({ party, onClose }: { party: string; onClose: () => void }) {
  const canEdit = useCan("debtors_edit") && party !== "من غير طرف";
  const { data, error, mutate } = useSWR<DebtorDetails>(`/api/debtors/details?party=${encodeURIComponent(party)}`, getJson, { revalidateOnFocus: false, keepPreviousData: true });
  const today = cairoToday();
  const [period, setPeriod] = useState<Period>("all");
  const [range, setRange] = useState({ from: `${today.slice(0, 7)}-01`, to: today });
  const [q, setQ] = useState("");
  const [showCancelled, setShowCancelled] = useState(true);
  const [statement, setStatement] = useState(false);
  const [dialog, setDialog] = useState<{ action: DebtorAction; move?: DebtorMove } | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !dialog && !statement && !document.querySelector(".m-keep[role=dialog]") && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, dialog, statement]);

  const cancelledCount = data?.moves.filter((m) => m.cancelled).length ?? 0;
  const rows = useMemo(() => {
    const [from, to] = period === "all" ? ["", "9999"] : period === "month" ? [`${today.slice(0, 7)}-01`, today] : period === "year" ? [`${today.slice(0, 4)}-01-01`, today] : [range.from, range.to];
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (data?.moves ?? [])
      .filter((m) => m.date >= from && m.date <= to && (showCancelled || !m.cancelled))
      .filter((m) => {
        const hay = plain([m.name, m.note, m.against, m.by, DEBTOR_KIND[m.kind], m.cancelled ? "ملغي" : "", dmy(m.date), m.debit, m.credit].join(" "));
        return words.every((w) => hay.includes(w));
      })
      .reverse(); // الأحدث فوق - newest first
  }, [data, period, range, q, showCancelled, today]);
  const live = rows.filter((m) => !m.cancelled);
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[15px] font-extrabold whitespace-nowrap max-[1023px]:min-h-[44px] ${on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`;

  const buttons = (m: DebtorMove) =>
    canEdit && !m.cancelled && m.doctype !== "Sales Invoice" ? (
      <>
        <button type="button" onClick={() => setDialog({ action: "edit", move: m })} className="rounded-lg border border-cardBorder px-2 py-0.5 text-[13px] font-bold text-gray-200 hover:bg-cardBorder max-[1023px]:min-h-[44px]">✏️ تعديل</button>
        <button type="button" onClick={() => setDialog({ action: "cancel", move: m })} className="rounded-lg border border-statusRed/50 px-2 py-0.5 text-[13px] font-bold text-statusRed hover:bg-statusRed/15 max-[1023px]:min-h-[44px]">🗑️ إلغاء</button>
      </>
    ) : null;
  const link = (m: DebtorMove) => (
    <a href={m.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center rounded-lg border border-sky-400/50 px-2 py-0.5 text-[13px] font-bold text-sky-300 whitespace-nowrap hover:bg-sky-400/15 max-[1023px]:min-h-[44px]">↗ ERPNext</a>
  );
  const kind = (m: DebtorMove) => (m.cancelled ? <b className="text-gray-400">🚫 ملغي</b> : <b className={KIND_STYLE[m.kind]}>{DEBTOR_KIND[m.kind]}</b>);
  const about = (m: DebtorMove) => (
    <>
      <span className="[overflow-wrap:anywhere]">{m.note || "—"}</span>
      {m.against && <span className="block text-[12px] text-gray-400">المقابل: {m.against}</span>}
      {m.replacedBy && <span className="block text-[12px] text-gray-400">اتعدل لـ {m.replacedBy}</span>}
    </>
  );
  const who = (m: DebtorMove) => <>{m.by}{m.manual && <span className="ms-1 text-[11px] text-gray-500">(يدوي)</span>}</>;

  return createPortal(
    <div className="m-keep fixed inset-0 below-hdr z-[90] flex items-center justify-center bg-black/75 p-3 max-[767px]:p-0" onClick={onClose} role="dialog" aria-modal="true" aria-label={`تفاصيل ${party}`} data-debtor dir="rtl">
      <div className="flex h-full w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl border border-cardBorder bg-card shadow-2xl max-[767px]:rounded-none max-[767px]:border-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-cardBorder px-4 py-2">
          <h3 className="min-w-0 flex-1 truncate text-[22px] font-extrabold text-white max-[767px]:text-[18px]">💳 {party}</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        {!data ? (
          <div className="grid flex-1 place-items-center text-center text-[18px] text-gray-400">
            {error ? <div><p>⚠️ {error.message}</p><button type="button" onClick={() => void mutate()} className={`${btnPlain} mt-3`}>🔄 جرب تاني</button></div> : "بيجيب الحركات من ERPNext…"}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col max-[1023px]:block max-[1023px]:overflow-y-auto">
            <div className="shrink-0 space-y-2 border-b border-cardBorder px-4 py-2">
              <div className="grid grid-cols-6 gap-2 max-[1023px]:grid-cols-3 max-[639px]:grid-cols-2">
                {([
                  ["الرصيد دلوقتي (ج.م)", cash(data.balance), data.balance < 0 ? "text-statusRed" : "text-brandYellow"],
                  ["إجمالي مدين (اتصرفله)", cash(data.given), "text-orange-300"],
                  ["إجمالي دائن (دفع)", cash(data.repaid), "text-statusGreen"],
                  ["أول حركة", dmy(data.first), "text-white"],
                  ["آخر حركة", dmy(data.last), "text-white"],
                  ["عدد الحركات", String(data.moves.length - cancelledCount), "text-white"],
                ] as const).map(([label, value, color]) => (
                  <div key={label} className="rounded-xl border border-cardBorder bg-background/50 px-3 py-1">
                    <div className="text-[13px] font-bold text-gray-400">{label}</div>
                    <div dir="ltr" className={`text-end font-numbers text-[20px] font-extrabold leading-tight ${color}`}>{value}</div>
                  </div>
                ))}
              </div>
              {Math.abs(data.diff) >= 0.01 && <p role="alert" className="rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-1.5 text-[16px] font-extrabold text-statusRed">⚠️ فرق {cash(data.diff)} ج.م بين آخر رصيد في الحركات ورقم الدايرة</p>}
              {data.future > 0 && <p className="text-[14px] font-bold text-statusAmber">ℹ️ فيه {data.future} حركة بتاريخ بعد النهارده — مش محسوبة لسه، زي الدايرة</p>}
              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <>
                    {data.balance > 0.004 && <button type="button" onClick={() => setDialog({ action: "pay" })} className={btnGreen}>💵 دفع جزء / سداد</button>}
                    <button type="button" onClick={() => setDialog({ action: "give" })} className={btnMain}>➕ صرف جديد</button>
                    {Math.abs(data.balance) > 0.004 && <button type="button" onClick={() => setDialog({ action: "settle" })} className={btnPlain}>🔁 تسوية / إقفال</button>}
                  </>
                )}
                <button type="button" onClick={() => setStatement(true)} className={btnPlain}>📄 كشف حساب PDF / Excel</button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PERIODS.map(([id, label]) => <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)} className={chip(period === id)}>{label}</button>)}
                {period === "range" && (
                  <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold text-gray-300">
                    من <DateButton value={range.from} max={range.to} onChange={(d) => d && setRange((r) => ({ ...r, from: d }))} title="من تاريخ" />
                    لـ <DateButton value={range.to} min={range.from} max={today} onChange={(d) => d && setRange((r) => ({ ...r, to: d }))} title="لـ تاريخ" />
                  </span>
                )}
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 وصف، مستند، مبلغ…" aria-label="بحث في الحركات" className={`${field} w-[260px] !py-1 max-[639px]:w-full`} />
                {cancelledCount > 0 && <button type="button" role="switch" aria-checked={showCancelled} onClick={() => setShowCancelled((v) => !v)} className={chip(showCancelled)}>{showCancelled ? "☑" : "☐"} الملغي ({cancelledCount})</button>}
                <span className="text-[14px] font-bold text-gray-400">{live.length} حركة · مدين {cash(live.reduce((s, m) => s + m.debit, 0))} · دائن {cash(live.reduce((s, m) => s + m.credit, 0))}</span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto max-[1023px]:overflow-visible">
              {!rows.length && <p className="p-8 text-center text-[17px] text-gray-400">مفيش حركات هنا</p>}
              {rows.length > 0 && (
                <table className="w-full text-[14px] text-gray-100 max-[1023px]:hidden">
                  <thead className="sticky top-0 z-[1] bg-card text-[13px] text-gray-400 shadow-[0_1px_0_rgb(255_255_255/0.12)]">
                    <tr>{["التاريخ", "النوع", "المستند", "الوصف", "مدين", "دائن", "الرصيد بعدها", "سجّلها", ""].map((h, i) => <th key={i} className="px-2 py-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((m) => (
                      <tr key={`${m.name}-${m.cancelled}`} data-move={m.name} className={`border-b border-cardBorder/60 align-middle hover:bg-white/[0.03] ${m.cancelled ? "opacity-50" : ""}`}>
                        <td className="px-2 py-1.5 font-numbers whitespace-nowrap">{dmy(m.date)}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">{kind(m)}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap"><span className="block text-[12px] text-gray-400">{DEBTOR_DOC[m.doctype] ?? m.doctype}</span><span dir="ltr" className="text-[13px]">{m.name}</span></td>
                        <td className="min-w-[200px] px-2 py-1.5">{about(m)}</td>
                        <td className={`px-2 py-1.5 font-numbers font-bold text-orange-300 whitespace-nowrap ${m.cancelled ? "line-through" : ""}`}>{m.debit ? cash(m.debit) : ""}</td>
                        <td className={`px-2 py-1.5 font-numbers font-bold text-statusGreen whitespace-nowrap ${m.cancelled ? "line-through" : ""}`}>{m.credit ? cash(m.credit) : ""}</td>
                        <td dir="ltr" className="px-2 py-1.5 text-end font-numbers font-extrabold whitespace-nowrap">{m.balance === null ? "—" : cash(m.balance)}</td>
                        <td className="px-2 py-1.5 text-[13px]">{who(m)}<span dir="ltr" className="block text-end text-[12px] text-gray-400 whitespace-nowrap">{dmy(m.created)} {m.created.slice(11)}</span></td>
                        <td className="px-2 py-1.5"><div className="flex items-center justify-end gap-1.5 whitespace-nowrap">{buttons(m)}{link(m)}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ul className="space-y-2 p-3 min-[1024px]:hidden">
                {rows.map((m) => (
                  <li key={`${m.name}-${m.cancelled}`} data-move-card={m.name} className={`rounded-xl border border-cardBorder bg-background/50 p-3 text-[15px] text-gray-100 ${m.cancelled ? "opacity-55" : ""}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span>{kind(m)} · <span className="font-numbers">{dmy(m.date)}</span></span>
                      <b className={`font-numbers text-[19px] ${m.cancelled ? "line-through" : m.debit >= m.credit ? "text-orange-300" : "text-statusGreen"}`}>{cash(m.debit || m.credit)}</b>
                    </div>
                    <div className="mt-1">{about(m)}</div>
                    <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-[13px] text-gray-400">
                      <span>{DEBTOR_DOC[m.doctype] ?? m.doctype} <span dir="ltr">{m.name}</span></span>
                      {m.balance !== null && <span>الرصيد بعدها: <b dir="ltr" className="font-numbers text-white">{cash(m.balance)}</b></span>}
                      <span>{who(m)} · {dmy(m.created)} {m.created.slice(11)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-end gap-2">{buttons(m)}{link(m)}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
      {statement && <span onClick={(e) => e.stopPropagation()}><CustomerStatement who={{ debtor: party }} name={party} onClose={() => setStatement(false)} /></span>}
      {dialog && data && <DebtorDialog party={party} balance={data.balance} action={dialog.action} move={dialog.move} onClose={() => setDialog(null)} onDone={() => void mutate()} />}
    </div>,
    document.body
  );
}
