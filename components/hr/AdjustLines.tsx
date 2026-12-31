"use client";

// 📋 تفاصيل الإضافي والخصم سطر سطر: موظف واحد، أو الكل متجمعين بالموظف - the overtime / deduction lines: one employee, or everybody by employee
import { formatDayName, formatNumber } from "@/lib/format";
import { cutLabel, cutTotal, sumOver, type AdjustEntry } from "@/lib/hr-adjust-types";
import { btnRed, card, Modal } from "../control/ui";

const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
export type AdjustKind = AdjustEntry["kind"];
// الأكبر الأول - the biggest first
export function byPerson(entries: AdjustEntry[], kind: AdjustKind): AdjustEntry[][] {
  const all = new Map<string, AdjustEntry[]>();
  for (const e of entries) if (e.kind === kind) all.set(e.emp, [...(all.get(e.emp) ?? []), e]);
  const size = (l: AdjustEntry[]) => (kind === "over" ? sumOver(l) : cutTotal(l).money * 1000 + cutTotal(l).days);
  return Array.from(all.values()).sort((a, b) => size(b) - size(a));
}
// خصم من غير قيمة معروفة بيتقال بالأيام - a deduction with no known value is told in days
export function totalText(list: AdjustEntry[], kind: AdjustKind): string {
  if (kind === "over") return `${money(sumOver(list))} ج.م`;
  const t = cutTotal(list);
  return [t.money || !t.days ? `${money(t.money)} ج.م` : "", t.days ? `${money(t.days)} يوم` : ""].filter(Boolean).join(" + ");
}

// الصفوف اللي بتتضغط، والإجمالي - the tappable rows and the total
export function AdjustTotals({ title, span, entries, kind, status, onOpen }: { title: string; span: string; entries: AdjustEntry[]; kind: AdjustKind; status: string | null; onOpen: (emp: string | null) => void }) {
  const people = byPerson(entries, kind);
  const color = kind === "over" ? "text-sky-300" : "text-statusRed";
  const row = "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2 text-start font-bold text-white hover:bg-white/5";
  return (
    <section data-week={kind} className={`${card} flex min-w-0 flex-col p-3`}>
      <h4 className="pb-1 text-[17px] font-extrabold text-white">{title} <span className="text-[14px] text-gray-400">{span}</span></h4>
      {status ? <p className="font-bold text-gray-400">{status}</p> : !people.length && <p className="text-gray-400">{kind === "over" ? "مفيش إضافي" : "مفيش خصم"}</p>}
      {people.map((list) => (
        <button key={list[0].emp} type="button" data-week-person={list[0].emp} onClick={() => onOpen(list[0].emp)} className={`${row} border-b border-cardBorder/60 text-[15px]`}>
          <span className="min-w-0 truncate">{list[0].name}</span>
          <span className={`shrink-0 font-numbers ${color}`}>{totalText(list, kind)} <span className="text-gray-500" aria-hidden>‹</span></span>
        </button>
      ))}
      {people.length > 0 && (
        <button type="button" data-week-total onClick={() => onOpen(null)} className={`${row} mt-1 border border-cardBorder text-[17px] font-extrabold`}>
          الإجمالي<span className="shrink-0 font-numbers text-brandOrange">{totalText(entries.filter((e) => e.kind === kind), kind)} <span className="text-gray-500" aria-hidden>‹</span></span>
        </button>
      )}
    </section>
  );
}

function Line({ e, busy, onCancel }: { e: AdjustEntry; busy: boolean; onCancel: (e: AdjustEntry) => void }) {
  const over = e.kind === "over";
  return (
    <li data-line-doc={e.doc} className="flex items-start gap-2 rounded-xl bg-background/60 px-3 py-2">
      <div className="min-w-0 flex-1 text-[15px] font-bold text-white">
        <p className={`flex flex-wrap items-baseline justify-between gap-x-4 ${e.repeated ? "opacity-60" : ""}`}>
          <span>{formatDayName(e.date)}</span>
          {over ? (
            <span className="whitespace-nowrap">{money(e.hours)} س × {money(e.rate)} = <b className="font-numbers text-[17px] text-sky-300">{money(e.amount)}</b></span>
          ) : (
            <span className="whitespace-nowrap">{cutLabel(e)} = <b className="font-numbers text-[17px] text-statusRed">{e.amount || e.value ? `${money(e.amount || e.value!)} ج.م` : `${money(e.days)} يوم من المرتب`}</b></span>
          )}
        </p>
        <p className="break-words text-[14px] font-normal text-gray-300">{over ? "الأعمال" : "السبب"}: {e.note || <span className="text-gray-500">مش مكتوب</span>}</p>
        <p className="text-[13px] font-normal text-gray-400">اتسجل بواسطة: {e.by || "—"}</p>
        {e.repeated && <p className="text-[13px] font-bold text-brandYellow">⚠️ متكرر بنفس الأرقام — مش محسوب في الإجمالي ولا في المرتب</p>}
      </div>
      <button type="button" aria-label={`إلغاء ${e.name} ${formatDayName(e.date)}`} disabled={busy} onClick={() => onCancel(e)} className={`${btnRed} min-h-[44px] shrink-0 !px-2.5`}>🗑️</button>
    </li>
  );
}

// emp = null ← الكل متجمعين بالموظف - everybody, grouped by employee
export default function AdjustLines({ entries, kind, emp, span, busy, said, onCancel, onClose }: { entries: AdjustEntry[]; kind: AdjustKind; emp: string | null; span: string; busy: boolean; said: { ok: boolean; text: string }[]; onCancel: (e: AdjustEntry) => void; onClose: () => void }) {
  const people = byPerson(entries, kind).filter((l) => !emp || l[0].emp === emp);
  const what = kind === "over" ? "⏱️ إضافي" : "✂️ خصم";
  const foot = "flex justify-between gap-2 font-extrabold text-white";
  return (
    <Modal title={<>{what} {emp ? people[0]?.[0].name ?? "" : "كل الموظفين"} <span className="block text-[14px] font-bold text-gray-400">{span}</span></>} onClose={onClose}>
      <div data-adjust-lines className="flex flex-col gap-4">
        {said.map((s, i) => <p key={i} role="status" className={`text-[15px] font-bold ${s.ok ? "text-statusGreen" : "text-statusRed"}`}>{s.ok ? "✅ " : "⚠️ "}{s.text}</p>)}
        {!people.length && <p className="py-4 text-center font-bold text-gray-400">مفيش سطور في الفترة دي</p>}
        {people.map((list) => (
          <section key={list[0].emp} data-lines-of={list[0].emp} className="flex flex-col gap-1.5">
            {!emp && <h4 className={`${foot} text-[16px]`}><span className="min-w-0">{list[0].name}</span><span className={`shrink-0 font-numbers ${kind === "over" ? "text-sky-300" : "text-statusRed"}`}>{totalText(list, kind)}</span></h4>}
            <ul className="flex flex-col gap-1.5">{list.map((e) => <Line key={e.doc} e={e} busy={busy} onCancel={onCancel} />)}</ul>
          </section>
        ))}
        {people.length > 0 && <p data-lines-total className={`${foot} border-t border-cardBorder pt-3 text-[19px]`}>الإجمالي<span className="font-numbers text-brandOrange">{totalText(people.flat(), kind)}</span></p>}
      </div>
    </Modal>
  );
}
