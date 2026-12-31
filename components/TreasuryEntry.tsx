"use client";

// ➕ تدخيل خزنة: وارد / صارف على الخزنة الرئيسية من الداشبورد. حركة أو أكتر ← مراجعة القيد ← ERPNext. بيبان للي عنده الصلاحية بس
// A main-treasury entry from the dashboard: in / out. One or more lines → a review of the entry → ERPNext. Shown only to whoever has the permission
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { useCan } from "@/lib/share-context";
import { shortName, type EntryKind, type EntryOptions, type EntryPreview, type EntryResult } from "@/lib/treasury-entry-types";
import { inPreview } from "@/lib/view-as-client";
import { btnGreen, btnMain, btnPlain, errorText, field, getJson, Modal, postJson } from "./control/ui";
import { DateButton } from "./DatePick";

const URL_ = "/api/treasury/entry";
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[^\d.]/g, "");
const plain = (t: string) => t.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const newKey = () => `tent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export type Pick = { id: string; name: string };
type Line = { key: string; kind: EntryKind; account: string; party: Pick | null; amount: string; note: string; costCenter: string };
const emptyLine = (kind: EntryKind = "out"): Line => ({ key: newKey(), kind, account: "", party: null, amount: "", note: "", costCenter: "" });

export default function TreasuryEntryButton() {
  const allowed = useCan("treasury_entry");
  const [open, setOpen] = useState(false);
  if (!allowed || inPreview()) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${btnMain} min-h-[44px] whitespace-nowrap px-4 !text-[16px]`}>➕ تدخيل خزنة</button>
      {open && createPortal(<Sheet onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Sheet({ onClose }: { onClose: () => void }) {
  const { data, error, mutate } = useSWR<EntryOptions>(URL_, getJson, { revalidateOnFocus: false, dedupingInterval: 60_000 });
  const [date, setDate] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() => [emptyLine()]);
  const [review, setReview] = useState<EntryPreview | null>(null);
  const [done, setDone] = useState<EntryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const day = date ?? data?.today ?? "";
  const change = (key: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const accountOf = (name: string) => data?.accounts.find((a) => a.name === name);
  const total = (kind: EntryKind) => lines.reduce((s, l) => s + (l.kind === kind ? Number(l.amount) || 0 : 0), 0);
  const [sumIn, sumOut] = [total("in"), total("out")];
  const ready = !!data && !!day && lines.every((l) => l.account && Number(l.amount) > 0 && (!accountOf(l.account)?.party || l.party));
  const dirty = !done && lines.some((l) => l.account || l.amount || l.note);
  const close = () => (busy ? undefined : !dirty || window.confirm("فيه حركة ما اتسجلتش — تقفل؟") ? onClose() : undefined);
  const body = (from: Line[]) => ({ date: day, lines: from.map((l) => ({ key: l.key, kind: l.kind, account: l.account, party: l.party?.id ?? null, amount: Number(l.amount), note: l.note, costCenter: l.costCenter || accountOf(l.account)?.costCenter })) });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const preview = () => run(async () => setReview(await postJson<EntryPreview>(URL_, { ...body(lines), preview: true })));
  const save = () =>
    run(async () => {
      const out = await postJson<EntryResult>(URL_, body(lines));
      void mutate();
      if (!out.failed.length) return setDone(out);
      // اللي اتسجل بيطلع من القايمة، والباقي يفضل للمحاولة تاني - what was saved leaves the list; the rest stays for another try
      const saved = new Set(out.saved.map((s) => s.key));
      setLines((all) => all.filter((l) => !saved.has(l.key)));
      setReview(null);
      setNote(`${saved.size ? `✅ اتسجل ${saved.size}، و` : ""}فيه ${out.failed.length} ما اتسجلش: ${out.failed[0].error}`);
    });
  const costCenter = (key: string, value: string) => {
    change(key, { costCenter: value });
    setReview((r) => r && { ...r, lines: r.lines.map((l) => (l.key === key ? { ...l, costCenter: value } : l)) });
  };
  const alert = note && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{note}</p>;
  return (
    <Modal title={done ? "✅ اتسجل في ERPNext" : review ? "🔎 راجع القيد" : "➕ تدخيل خزنة"} onClose={close} wide={!done}>
      {done ? (
        <div className="flex flex-col gap-3" data-entry-done>
          {done.saved.map((s) => (
            <a key={s.key} href={s.url} target="_blank" rel="noopener noreferrer" className="flex min-h-[48px] items-center gap-2 rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 text-[17px] font-bold text-white">
              <span className="flex-1 font-numbers" dir="ltr">{s.name}</span>
              <span className="flex items-center gap-1 text-[14px] text-brandOrange">ERPNext <ExternalLink size={16} /></span>
            </a>
          ))}
          <p className="text-[14px] text-gray-400">ظاهرة في حركة الخزنة وفي سجل العمليات. لو فيه غلطة: إلغاء من السجل مع السبب.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => (setDone(null), setReview(null), setLines([emptyLine()]))} className={`${btnPlain} min-h-[48px] flex-1`}>➕ حركة تانية</button>
            <button type="button" onClick={onClose} className={`${btnMain} min-h-[48px] flex-1`}>تمام</button>
          </div>
        </div>
      ) : !data ? (
        <div className="grid min-h-[180px] place-items-center text-center text-[17px]">
          {error ? <div><p className="mb-3 font-bold text-statusRed">{errorText(error)}</p><button type="button" onClick={() => void mutate()} className={btnPlain}>🔄 جرب تاني</button></div> : <p className="text-gray-400">بيجيب الحسابات…</p>}
        </div>
      ) : review ? (
        <div className="flex flex-col gap-3" data-entry-review>
          <p className="text-[16px] text-gray-300">📅 <b className="font-numbers text-white">{review.date.split("-").reverse().join("/")}</b></p>
          {review.lines.map((l) => (
            <article key={l.key} className="rounded-2xl border border-cardBorder bg-background/40 p-3 text-[15px]">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1">
                <b className="text-sky-300">مدين</b><span className="break-words font-bold text-white">{shortName(l.debit)}</span><b className="font-numbers text-[18px] text-white">{fmt(l.amount)}</b>
                <b className="text-amber-300">دائن</b><span className="break-words font-bold text-white">{shortName(l.credit)}</span><b className="font-numbers text-[18px] text-white">{fmt(l.amount)}</b>
              </div>
              <p className="mt-1.5 break-words text-gray-300">{l.party && <>👤 <b className="text-white">{l.party}</b>{l.note && " · "}</>}{l.note}</p>
              <label className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-gray-400">
                مركز التكلفة
                <select value={l.costCenter} onChange={(e) => costCenter(l.key, e.target.value)} className={`${field} min-w-0 flex-1 !py-1 !text-[14px] sm:max-w-[320px]`}>{data.costCenters.map((c) => <option key={c} value={c}>{shortName(c)}</option>)}</select>
              </label>
              {l.warning && <p className="mt-2 font-bold text-statusAmber">⚠️ {l.warning}</p>}
            </article>
          ))}
          {review.warnings.map((w) => <p key={w} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⚠️ {w}</p>)}
          <p className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-background/50 px-3 py-2 text-[16px] text-gray-300">الخزنة: <b className="font-numbers text-white">{fmt(review.before)}</b> ← <b className="font-numbers text-[20px] text-brandOrange">{fmt(review.after)}</b> ج.م</p>
          {alert}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => (setReview(null), setNote(null))} className={`${btnPlain} min-h-[50px]`}>↩️ رجوع</button>
            <button type="button" disabled={busy} onClick={save} className={`${btnMain} min-h-[50px] flex-1 !text-[18px]`}>{busy ? "بيتسجل في ERPNext…" : `✅ سجّل ${review.lines.length > 1 ? `${review.lines.length} قيود` : "القيد"}`}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), ready && !busy && void preview())} className="flex flex-col gap-3" data-entry-form>
          <div className="flex items-center gap-3 text-[16px] font-bold text-gray-200">
            التاريخ
            <DateButton value={day} onChange={setDate} max={data.today} />
          </div>
          {lines.map((l, i) => {
            const account = accountOf(l.account);
            return (
              <fieldset key={l.key} data-entry-line className="flex flex-col gap-2.5 rounded-2xl border border-cardBorder bg-background/30 p-3">
                <div className="flex items-center gap-2">
                  <div role="group" aria-label="النوع" className="grid flex-1 grid-cols-2 gap-1.5 sm:max-w-[320px]">
                    {(["in", "out"] as const).map((k) => (
                      <button key={k} type="button" aria-pressed={l.kind === k} onClick={() => change(l.key, { kind: k })} className={`min-h-[44px] rounded-xl border text-[16px] font-extrabold ${l.kind === k ? (k === "in" ? "border-statusGreen bg-statusGreen/20 text-white" : "border-statusRed bg-statusRed/20 text-white") : "border-cardBorder bg-background/50 text-gray-400"}`}>{k === "in" ? "🟢 وارد" : "🔴 صارف"}</button>
                    ))}
                  </div>
                  {lines.length > 1 && <button type="button" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))} aria-label={`شيل الحركة ${i + 1}`} className="ms-auto grid h-11 w-11 place-items-center rounded-xl text-gray-400 hover:text-statusRed"><Trash2 size={19} /></button>}
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_170px]">
                  <Search label="الحساب" value={account ? { id: account.name, name: shortName(account.name) } : null} onPick={(p) => change(l.key, { account: p?.id ?? "", party: null, costCenter: "" })} items={data.accounts.map((a) => ({ id: a.name, name: a.name.replace(/ - AC$/, ""), tag: a.used ? `${a.used}×` : undefined }))} />
                  {account?.party ? <PartySearch key={account.name} type={account.party} known={account.parties} value={l.party} onPick={(party) => change(l.key, { party })} /> : <span className="hidden md:block" />}
                  <input value={l.amount} onChange={(e) => change(l.key, { amount: digits(e.target.value) })} inputMode="decimal" dir="ltr" placeholder="المبلغ" aria-label="المبلغ" className={`${field} min-h-[46px] w-full text-center font-numbers !text-[20px] font-extrabold`} />
                </div>
                <input value={l.note} onChange={(e) => change(l.key, { note: e.target.value })} maxLength={300} placeholder="البيان" aria-label="البيان" className={`${field} min-h-[46px] w-full`} />
              </fieldset>
            );
          })}
          {lines.length < 15 && <button type="button" onClick={() => setLines((all) => [...all, emptyLine(all[all.length - 1]?.kind)])} className={`${btnPlain} min-h-[44px] self-start`}><Plus size={18} /> حركة تانية</button>}
          <p data-entry-total className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl bg-background/50 px-3 py-2 text-[15px] text-gray-300">
            {sumIn > 0 && <span>وارد <b className="font-numbers text-[18px] text-statusGreen">{fmt(sumIn)}</b></span>}
            {sumOut > 0 && <span>صارف <b className="font-numbers text-[18px] text-statusRed">{fmt(sumOut)}</b></span>}
            <span>الخزنة بعدها <b className={`font-numbers text-[18px] ${data.balance + sumIn - sumOut < 0 ? "text-statusRed" : "text-white"}`}>{fmt(data.balance + sumIn - sumOut)}</b> ج.م</span>
          </p>
          {alert}
          <button type="submit" disabled={!ready || busy} className={`${btnGreen} min-h-[50px] !text-[18px]`}>{busy ? "بيراجع…" : "🔎 راجع قبل الحفظ"}</button>
        </form>
      )}
    </Modal>
  );
}

// 🔎 خانة بحث بقايمة تحتها - a search field with its list under it
export function Search({ label, value, items, onPick, onQuery, waiting = false }: { label: string; value: Pick | null; items: (Pick & { tag?: string })[]; onPick: (p: Pick | null) => void; onQuery?: (q: string) => void; waiting?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [open]);
  const shown = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return items.filter((i) => words.every((w) => plain(i.name).includes(w))).slice(0, 60);
  }, [items, q]);
  const pick = (p: Pick) => (onPick(p), setOpen(false), setQ(""));
  return (
    <div ref={box} className="relative min-w-0" onKeyDown={(e) => open && e.key === "Escape" && (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation(), setOpen(false))}>
      <input
        value={open ? q : value?.name ?? ""} placeholder={open && value ? value.name : label} aria-label={label} role="combobox" aria-expanded={open} aria-controls={`${label}-list`}
        onFocus={() => (setOpen(true), setQ(""))} onChange={(e) => (setOpen(true), setQ(e.target.value), onQuery?.(e.target.value))}
        onKeyDown={(e) => e.key === "Enter" && open && (e.preventDefault(), shown[0] && pick(shown[0]))}
        className={`${field} min-h-[46px] w-full font-bold`}
      />
      {open && (
        <ul id={`${label}-list`} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-[280px] overflow-y-auto rounded-xl border border-cardBorder bg-background py-1 shadow-2xl">
          {shown.map((i) => (
            <li key={i.id} role="option" aria-selected={value?.id === i.id}>
              <button type="button" onClick={() => pick({ id: i.id, name: i.name })} className="flex min-h-[44px] w-full items-center gap-2 px-3 text-start text-[15px] font-bold text-gray-100 hover:bg-cardBorder">
                <span className="min-w-0 flex-1 break-words">{i.name}</span>
                {i.tag && <span className="font-numbers text-[12px] text-gray-400">{i.tag}</span>}
              </button>
            </li>
          ))}
          {!shown.length && <li className="px-3 py-3 text-[14px] text-gray-400">{waiting ? "بيدوّر…" : "مفيش نتيجة"}</li>}
        </ul>
      )}
    </div>
  );
}
const PARTY = { Customer: "العميل", Supplier: "المورد", Employee: "الموظف" } as const;
export function PartySearch({ type, known, value, onPick }: { type: keyof typeof PARTY; known: Pick[]; value: Pick | null; onPick: (p: Pick | null) => void }) {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setAsked(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading } = useSWR<{ parties: Pick[] }>(asked.length > 1 || !known.length ? `${URL_}?party=${type}&q=${encodeURIComponent(asked)}` : null, getJson, { keepPreviousData: true, revalidateOnFocus: false });
  const items = useMemo(() => Array.from(new Map([...known, ...(data?.parties ?? [])].map((p) => [p.id, p])).values()), [known, data]);
  return <Search label={PARTY[type]} value={value} items={items} onPick={onPick} onQuery={setQ} waiting={isLoading || q.trim() !== asked} />;
}
