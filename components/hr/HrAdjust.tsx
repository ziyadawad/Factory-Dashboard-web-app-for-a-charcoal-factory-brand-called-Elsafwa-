"use client";

// ⏱️ الإضافي والخصم: موظف أو كذا موظف + يوم ← مستند معتمد في ERPNext لكل واحد. تحت: اللي اتسجل في اليوم وأسبوع القبض (السبت ← الجمعة)
// Overtime and deductions: one or several employees + a day → a submitted ERPNext document each. Below: that day's entries and the pay
// week (Saturday → Friday)
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { X } from "lucide-react";
import type { RosterPayload, RosterPerson } from "@/lib/employees-types";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { ADJUST_API, CUTS, weekOf, type AdjustEntry, type AdjustPayload, type AdjustResult, type CutType } from "@/lib/hr-adjust-types";
import { btnMain, btnPlain, btnRed, card, errorText, field, getJson, postJson } from "../control/ui";
import { arabicDate, cairoToday, DateButton, DayPick, shiftDay, shortDate } from "../DatePick";
import AdjustLines, { AdjustTotals, type AdjustKind } from "./AdjustLines";
import { normalizeSearch } from "./search";

type Line = { id: string; name: string; hours: string; rate: string };
const num = (s: string) => Number(s) || 0;
const clean = (s: string) => toEnglishDigits(s).replace(/[^\d.]/g, "");
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
export const overText = (e: AdjustEntry) => `${money(e.hours)} س × ${money(e.rate)} = ${money(e.amount)}`;

export default function HrAdjust({ roster, error, onClose }: { roster: RosterPayload | undefined; error: unknown; onClose: () => void }) {
  const [day, setDay] = useState(cairoToday);
  const [kind, setKind] = useState<"over" | "cut">("over");
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [cut, setCut] = useState<CutType>("ربع يوم");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string }[]>([]);
  const week = weekOf(day);
  const { data, error: failed, mutate } = useSWR<AdjustPayload>(`${ADJUST_API}?from=${week.start}&to=${week.end}`, getJson, { revalidateOnFocus: false });
  // 📅 أسابيع تانية: للقايمتين مع بعض. من غيرها = أسبوع اليوم المختار (نفس القراية) - other weeks, for both lists; without it, the chosen
  // day's week (the same read)
  const [other, setOther] = useState<{ from: string; to: string } | null>(null);
  const [seen, setSeen] = useState<{ kind: AdjustKind; emp: string | null } | null>(null);
  const { start: from, end: to } = other ? { start: other.from, end: other.to } : week;
  const span = useSWR<AdjustPayload>(`${ADJUST_API}?from=${from}&to=${to}`, getJson, { revalidateOnFocus: false });
  const spanText = `${shortDate(from)} ← ${shortDate(to)}`;
  const active = useMemo(() => (roster?.people ?? []).filter((p) => p.active), [roster]);
  const want = normalizeSearch(text);
  const found = want ? active.filter((p) => !lines.some((l) => l.id === p.id) && normalizeSearch(`${p.name} ${p.code ?? ""}`).includes(want)).slice(0, 12) : [];
  const over = kind === "over";
  const total = lines.reduce((s, l) => s + num(l.hours) * num(l.rate), 0);
  const ready = lines.length > 0 && note.trim().length > 1 && (over ? lines.every((l) => num(l.hours) > 0 && num(l.rate) > 0) : cut !== "مبلغ ثابت" || num(amount) > 0);
  const set = (id: string, x: Partial<Line>) => setLines((all) => all.map((l) => (l.id === id ? { ...l, ...x } : l)));
  // الساعات زي اللي قبله، والسعر آخر سعر ليه - the hours as the one before, the rate their own last one
  const add = (p: RosterPerson) => (setLines((all) => [...all, { id: p.id, name: p.name, hours: all[all.length - 1]?.hours ?? "", rate: String(data?.rates[p.id] ?? "") }]), setText(""));
  const save = async () => {
    const what = over ? `إضافي ${arabicDate(day)}:\n${lines.map((l) => `• ${l.name}: ${l.hours} س × ${l.rate} = ${money(num(l.hours) * num(l.rate))}`).join("\n")}` : `خصم ${cut === "مبلغ ثابت" ? `${money(num(amount))} ج.م` : cut} يوم ${arabicDate(day)}:\n${lines.map((l) => `• ${l.name}`).join("\n")}`;
    if (busy || !ready || !window.confirm(`${what}\n\nيتسجل في ERPNext؟`)) return;
    setBusy(true);
    setSaid([]);
    try {
      const { results } = await postJson<{ results: AdjustResult[] }>(ADJUST_API, { action: "add", kind, day, note, cut, amount, items: lines.map((l) => (over ? { emp: l.id, hours: l.hours, rate: l.rate } : { emp: l.id })) });
      setSaid(results.map((r) => ({ ok: !r.error, text: `${r.name}: ${r.error ?? "اتسجل"}` })));
      // اللي ما اتسجلش بيفضل قدامه - whoever was not saved stays on the form
      const left = lines.filter((l) => !results.some((r) => r.emp === l.id && r.doc));
      setLines(left);
      if (!left.length) setNote("");
    } catch (e) {
      setSaid([{ ok: false, text: errorText(e) }]);
    } finally {
      setBusy(false);
      void mutate();
      if (other) void span.mutate();
    }
  };
  const cancel = async (e: AdjustEntry) => {
    if (busy || !window.confirm(`إلغاء ${e.kind === "over" ? `إضافي ${overText(e)}` : `خصم ${e.amount ? money(e.amount) : e.cut}`} — ${e.name}؟`)) return;
    setBusy(true);
    try {
      const { summary } = await postJson<{ summary: string }>(ADJUST_API, { action: "cancel", doc: e.doc });
      setSaid([{ ok: true, text: summary }]);
    } catch (err) {
      setSaid([{ ok: false, text: errorText(err) }]);
    } finally {
      setBusy(false);
      void mutate();
      if (other) void span.mutate();
    }
  };
  const today = (data?.entries ?? []).filter((e) => e.date === day);
  const tab = (on: boolean) => `${btnPlain} !min-h-[48px] flex-1 !text-[17px] ${on ? "!border-brandOrange !bg-brandOrange/15 !text-white" : ""}`;
  const label = "flex min-w-0 flex-col gap-1 text-[13px] font-bold text-gray-300";
  return createPortal(
    <div data-hr-adjust-panel className="m-keep fixed inset-0 below-hdr z-[90] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="الإضافي والخصم">
      <div className="flex shrink-0 flex-col gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">⏱️ الإضافي والخصم — <span className="text-sky-300">{arabicDate(day)}</span></h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className={`flex flex-wrap items-center gap-1.5 max-[1023px]:[&_button]:min-h-[44px] max-[639px]:[&>div]:flex-nowrap max-[639px]:overflow-x-auto ${busy ? "pointer-events-none opacity-60" : ""}`}><DayPick value={day} onChange={(d) => (setSaid([]), setDay(d))} min="2026-01-01" title="اليوم" showDate={false} /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mx-auto grid max-w-[1300px] items-start gap-3 min-[1024px]:grid-cols-[1.35fr_1fr]">
          <section className={`${card} flex min-w-0 flex-col gap-3 p-3`}>
            <div className="flex gap-2">
              <button type="button" data-kind="over" aria-pressed={over} onClick={() => setKind("over")} className={tab(over)}>⏱️ إضافي</button>
              <button type="button" data-kind="cut" aria-pressed={!over} onClick={() => setKind("cut")} className={tab(!over)}>✂️ خصم</button>
            </div>
            <div className="flex flex-col gap-1.5">
              <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && found[0] && add(found[0])} placeholder="🔍 ضيف موظف: اسم أو كود" aria-label="ضيف موظف" className={field} />
              {found.length > 0 && <div data-found className="flex flex-wrap gap-1.5">{found.map((p) => <button key={p.id} type="button" data-add={p.id} onClick={() => add(p)} className={`${btnPlain} min-h-[44px]`}>➕ {p.name}</button>)}</div>}
              {want && !found.length && <p className={`text-[14px] font-bold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? `⚠️ ${errorText(error)}` : roster ? "مفيش موظف بالاسم ده" : "⏳ بيقرا الموظفين…"}</p>}
            </div>
            {lines.map((l) => (
              <div key={l.id} data-line className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 rounded-xl bg-background/60 p-2 min-[640px]:grid-cols-[2fr_90px_100px_100px_auto]">
                <p className={`min-w-0 break-words self-center text-[16px] font-bold text-white min-[640px]:col-span-1 ${over ? "col-span-4" : "col-span-3 min-[640px]:!col-span-4"}`}>{l.name}</p>
                {over && (
                  <>
                    <label className={label}>الساعات<input dir="ltr" inputMode="decimal" data-hours value={l.hours} onChange={(e) => set(l.id, { hours: clean(e.target.value) })} className={field} /></label>
                    <label className={label}>سعر الساعة<input dir="ltr" inputMode="decimal" data-rate value={l.rate} onChange={(e) => set(l.id, { rate: clean(e.target.value) })} className={field} /></label>
                    <p className={label}>الإجمالي<b className="py-2 font-numbers text-[18px] text-white">{money(num(l.hours) * num(l.rate))}</b></p>
                  </>
                )}
                <button type="button" aria-label={`شيل ${l.name}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))} className={`${btnRed} h-11 w-11 !px-0`}>✕</button>
              </div>
            ))}
            {!over && (
              <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="الخصم">
                {CUTS.map((c) => <button key={c.id} type="button" role="radio" data-cut={c.id} aria-checked={cut === c.id} onClick={() => setCut(c.id)} className={`${btnPlain} !min-h-[48px] !px-1 ${cut === c.id ? "!border-brandOrange !text-brandOrange" : ""}`}>{c.title}</button>)}
              </div>
            )}
            {!over && cut === "مبلغ ثابت" && <label className={label}>المبلغ (ج.م){lines.length > 1 ? " — لكل واحد" : ""}<input dir="ltr" inputMode="decimal" data-amount value={amount} onChange={(e) => setAmount(clean(e.target.value))} className={field} /></label>}
            <label className={label}>{over ? "الأعمال المكلف بها" : "السبب"}<input data-note value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} className={field} /></label>
            <button type="button" data-adjust-save disabled={busy || !ready} onClick={() => void save()} className={`${btnMain} !min-h-[52px] !text-[18px]`}>{busy ? "⏳ بيتسجل في ERPNext…" : over ? `💾 سجّل الإضافي${total ? ` — ${money(total)} ج.م` : ""}` : "💾 سجّل الخصم"}</button>
            {said.length > 0 && <div role="status" className="flex flex-col gap-0.5 text-[15px] font-bold">{said.map((s, i) => <p key={i} className={s.ok ? "text-statusGreen" : "text-statusRed"}>{s.ok ? "✅ " : "⚠️ "}{s.text}</p>)}</div>}
          </section>
          <div className="flex min-w-0 flex-col gap-3">
            <section data-day-entries className={`${card} flex flex-col gap-1.5 p-3`}>
              <h4 className="text-[17px] font-extrabold text-white">اللي اتسجل {shortDate(day)}</h4>
              {!data ? <p className={`font-bold ${failed ? "text-statusRed" : "text-gray-400"}`}>{failed ? `⚠️ ${errorText(failed)}` : "⏳ بيقرا من ERPNext…"}</p> : !today.length && <p className="text-gray-400">مفيش إضافي ولا خصم</p>}
              {today.map((e) => (
                <div key={e.doc} data-entry={e.doc} className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-1.5">
                  <p className="min-w-0 flex-1 text-[15px] font-bold text-white">{e.kind === "over" ? "⏱️" : "✂️"} {e.name} <span className={`whitespace-nowrap ${e.kind === "over" ? "text-sky-300" : "text-statusRed"}`}>{e.kind === "over" ? overText(e) : e.amount ? `${money(e.amount)} ج.م` : e.cut}</span>
                    {(e.note || e.repeated) && <span className="block text-[13px] font-normal text-gray-400">{e.note}{e.repeated && <b className="text-brandYellow"> ⚠️ متكرر — بيتحسب مرة واحدة</b>}</span>}
                  </p>
                  <button type="button" aria-label={`إلغاء ${e.name}`} disabled={busy} onClick={() => void cancel(e)} className={`${btnRed} min-h-[40px] !px-2.5`}>🗑️</button>
                </div>
              ))}
            </section>
            <div data-span className="flex flex-wrap items-center gap-2 text-[14px] font-bold text-gray-300">
              <button type="button" data-other-weeks aria-pressed={!!other} onClick={() => setOther(other ? null : { from: shiftDay(week.start, -7), to: shiftDay(week.end, -7) })} className={`${btnPlain} min-h-[44px] !text-[14px]`}>{other ? "↩️ أسبوع اليوم المختار" : "📅 أسابيع تانية"}</button>
              {other && (
                <>
                  <span className="flex items-center gap-2 whitespace-nowrap">من<DateButton value={other.from} title="من يوم" onChange={(d) => setOther({ from: d, to: d > other.to ? d : other.to })} /></span>
                  <span className="flex items-center gap-2 whitespace-nowrap">إلى<DateButton value={other.to} min={other.from} max={weekOf(cairoToday()).end} title="إلى يوم" onChange={(d) => setOther({ ...other, to: d })} /></span>
                </>
              )}
            </div>
            {(["over", "cut"] as const).map((k) => (
              <AdjustTotals key={k} kind={k} title={`${k === "over" ? "إضافي" : "خصم"} ${other ? "الفترة" : "الأسبوع"}`} span={spanText} entries={span.data?.entries ?? []} status={span.data ? null : span.error ? `⚠️ ${errorText(span.error)}` : "⏳ بيقرا من ERPNext…"} onOpen={(emp) => (setSaid([]), setSeen({ kind: k, emp }))} />
            ))}
          </div>
        </div>
      </div>
      {seen && span.data && <AdjustLines entries={span.data.entries} kind={seen.kind} emp={seen.emp} span={spanText} busy={busy} said={said} onCancel={(e) => void cancel(e)} onClose={() => setSeen(null)} />}
    </div>,
    document.body
  );
}
