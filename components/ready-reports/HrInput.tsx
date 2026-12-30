"use client";

// ✏️ بيانات اليوم للـ HR: الإضافي، اليومية، الإجازات وتصحيح البصمة، اللي في البصمة ومش في الشيت، والأسامي. السيرفر بيفحص كل حاجة تاني
// The day's HR data: overtime, daily workers, leaves and fingerprint corrections, device users missing from the roster, and the
// roster itself. The server checks everything again
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { clock, effective, HR_API, HR_PLACES, HR_SECTIONS, HR_STATUS, statusText, round2, type HrDaily, type HrDayPayload, type HrDeviceUser, type HrPerson, type HrPlace, type HrStatus } from "@/lib/hr-daily-types";
import { btnGreen, btnMain, btnPlain, btnRed, card, errorText, field, postJson } from "../control/ui";
import { arabicDate, DayPick } from "../DatePick";

type OverDraft = { person: number | ""; hours: string; rate: string; tasks: string };
type DailyDraft = Omit<HrDaily, "amount" | "person"> & { amount: string; factory: boolean };
export type Tab = "over" | "daily" | "att" | "new" | "names";
type Post = (body: Record<string, unknown>, ok: string) => Promise<boolean>;

const overOf = (d: HrDayPayload): OverDraft[] => d.overtime.map((o) => ({ person: o.person, hours: String(o.hours), rate: String(o.rate), tasks: o.tasks }));
const dailyOf = (d: HrDayPayload): DailyDraft[] => d.daily.map((x) => ({ name: x.name, place: x.place, work: x.work, status: x.status, notes: x.notes, amount: x.amount === null ? "" : String(x.amount), factory: x.amount === null }));
const Label = ({ text, children, className = "" }: { text: string; children: ReactNode; className?: string }) => (
  <label className={`flex min-w-0 flex-col gap-1 text-[13px] font-bold text-gray-300 ${className}`}>{text}{children}</label>
);

export default function HrInput({ day, onDay, data, error, onData, onClose, first = "over" }: { first?: Tab; day: string; onDay: (d: string) => void; data: HrDayPayload | null; error: string | null; onData: (d: HrDayPayload) => void; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(first);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [over, setOver] = useState<OverDraft[]>([]);
  const [daily, setDaily] = useState<DailyDraft[]>([]);
  const [base, setBase] = useState<{ day: string; rev: number; text: string } | null>(null);
  const dirty = !!base && JSON.stringify([over, daily]) !== base.text;
  // التحديث كل دقيقة عمره ما يمسح اللي بيتكتب - the minute refresh never wipes what is being typed
  useEffect(() => {
    if (!data || (base?.day === data.day && (dirty || base.rev === data.rev))) return;
    const [o, d] = [overOf(data), dailyOf(data)];
    setOver(o);
    setDaily(d);
    setBase({ day: data.day, rev: data.rev, text: JSON.stringify([o, d]) });
  }, [data, base, dirty]);
  const leave = (go: () => void) => {
    if (busy || (dirty && !window.confirm("فيه بيانات لسه ما اتحفظتش — تسيبها؟"))) return;
    go();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".m-keep[role=dialog]:not([data-hr])") && leave(onClose);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const post: Post = async (body, ok) => {
    if (busy) return false;
    setBusy(true);
    setNote(null);
    try {
      onData(await postJson<HrDayPayload>(HR_API, { day, ...body }));
      setNote({ ok: true, text: ok });
      return true;
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!base) return;
    const text = JSON.stringify([over, daily]);
    const done = await post(
      { action: "save", rev: base.rev, overtime: over.map((o) => ({ ...o, person: Number(o.person) })), daily: daily.map(({ factory, amount, ...x }) => ({ ...x, amount: factory ? null : amount })) },
      "✅ اتحفظ — التقارير اتحدثت"
    );
    // اللي اتحفظ بقى هو الأساس، والسيرفر بيرجّع نسخته - what was saved becomes the base; the server's copy then replaces it
    if (done) setBase((b) => b && { ...b, text, rev: -1 });
  };
  const missing = data?.people.filter((p) => !p.onDevice) ?? [];
  const tabs: { id: Tab; title: string; count?: number }[] = [
    { id: "over", title: "⏱️ الإضافي", count: over.length },
    { id: "daily", title: "🧾 اليومية", count: daily.length },
    { id: "att", title: "🕘 الحضور والإجازات", count: missing.length ? -missing.length : undefined },
    { id: "new", title: "🆕 في البصمة ومش في الشيت", count: data?.unlisted.length },
    { id: "names", title: "👥 الأسامي" },
  ];
  return createPortal(
    <div data-hr className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="بيانات اليوم">
      <div className="shrink-0 flex flex-col gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white">✏️ بيانات اليوم — <span className="text-sky-300">{arabicDate(day)}</span></h3>
          <button type="button" onClick={() => leave(onClose)} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X size={24} /></button>
        </div>
        <div className={`flex flex-wrap items-center gap-1.5 max-[1023px]:[&_button]:min-h-[44px] max-[639px]:[&>div]:flex-nowrap max-[639px]:overflow-x-auto ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <DayPick value={day} onChange={(d) => leave(() => (setNote(null), onDay(d)))} min="2026-01-01" title="اليوم" showDate={false} />
        </div>
        <div className="tab-bar tab-bar-blue !mb-0 flex flex-wrap items-center gap-1.5 max-[639px]:flex-nowrap max-[639px]:overflow-x-auto" role="tablist" aria-label="بيانات اليوم">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" data-hr-tab={t.id} aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`h-11 shrink-0 whitespace-nowrap rounded-xl border px-3 text-[15px] font-extrabold ${tab === t.id ? "border-sky-400 bg-sky-400/20 text-white" : "border-cardBorder text-gray-300 hover:text-white"}`}>
              {t.title}
              {!!t.count && <span className={`ms-1.5 font-numbers text-[13px] ${t.count < 0 || t.id === "new" ? "text-brandYellow" : "text-sky-300"}`}>{t.count < 0 ? `⚠️ ${-t.count}` : t.count}</span>}
            </button>
          ))}
        </div>
        {note && <p role="status" className={`text-[15px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.ok ? "" : "⚠️ "}{note.text}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3">
          {!data || base?.day !== day ? (
            <p role="status" className="py-16 text-center text-[17px] font-bold text-gray-300">{error ? `⚠️ ${error}` : "⏳ بيقرا البصمة…"}</p>
          ) : tab === "over" ? (
            <Overtime people={data.people} rows={over} onRows={setOver} />
          ) : tab === "daily" ? (
            <Daily data={data} rows={daily} onRows={setDaily} />
          ) : tab === "att" ? (
            <AttendanceTab people={data.people} busy={busy} post={post} />
          ) : tab === "new" ? (
            <Unlisted data={data} busy={busy} post={post} />
          ) : (
            <Names people={data.people} busy={busy} post={post} />
          )}
        </div>
      </div>
      {(tab === "over" || tab === "daily") && data && (
        <div className="flex shrink-0 items-center gap-2 border-t border-cardBorder bg-card px-3 py-2">
          <button type="button" data-hr-save disabled={busy || !dirty} onClick={save} className={`${btnMain} min-h-[48px] flex-1 text-[17px]`}>{busy ? "⏳ بيحفظ…" : dirty ? "💾 احفظ الإضافي واليومية" : "✓ محفوظ"}</button>
        </div>
      )}
    </div>,
    document.body
  );
}

// الناس بأقسامهم في قايمة اختيار - the people by section in a select
function PeopleOptions({ people }: { people: HrPerson[] }) {
  return (
    <>
      {HR_SECTIONS.map((s) => {
        const list = people.filter((p) => p.section === s.id);
        return list.length ? <optgroup key={s.id} label={`${s.report === "h1" ? "الإنتاج" : "التعبئة"} — ${s.title}`}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup> : null;
      })}
    </>
  );
}

function Overtime({ people, rows, onRows }: { people: HrPerson[]; rows: OverDraft[]; onRows: (r: OverDraft[]) => void }) {
  const set = (i: number, x: Partial<OverDraft>) => onRows(rows.map((r, k) => (k === i ? { ...r, ...x } : r)));
  const total = round2(rows.reduce((s, r) => s + (Number(r.hours) || 0) * (Number(r.rate) || 0), 0));
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} data-over-row className={`${card} grid grid-cols-2 items-end gap-2 p-3 min-[900px]:grid-cols-[2fr_90px_110px_110px_2.4fr_auto]`}>
          <Label text={`${i + 1}. العامل`} className="col-span-2 min-[900px]:col-span-1">
            <select value={r.person} onChange={(e) => { const p = people.find((x) => x.id === Number(e.target.value)); set(i, { person: p?.id ?? "", rate: p?.rate != null ? String(p.rate) : r.rate }); }} className={field}>
              <option value="">اختار من الشيت…</option>
              <PeopleOptions people={people} />
            </select>
          </Label>
          <Label text="الساعات"><input dir="ltr" inputMode="decimal" value={r.hours} onChange={(e) => set(i, { hours: e.target.value })} className={field} /></Label>
          <Label text="سعر الساعة"><input dir="ltr" inputMode="decimal" value={r.rate} onChange={(e) => set(i, { rate: e.target.value })} className={field} /></Label>
          <p className="text-[13px] font-bold text-gray-300">الاجمالي<b className="block py-2 font-numbers text-[19px] text-white">{round2((Number(r.hours) || 0) * (Number(r.rate) || 0))}</b></p>
          <Label text="الأعمال المكلف بها" className="max-[899px]:order-1 max-[899px]:col-span-2"><input value={r.tasks} maxLength={120} onChange={(e) => set(i, { tasks: e.target.value })} className={field} /></Label>
          <button type="button" aria-label="شيل السطر" onClick={() => onRows(rows.filter((_, k) => k !== i))} className={`${btnRed} max-[899px]:order-2 max-[899px]:col-span-2`}>🗑️ شيل</button>
          {/* ليه إضافي ومكتوب غياب: يتأكد أو يصحح الحضور - overtime for someone marked absent: check or correct the attendance */}
          {people.some((p) => p.id === r.person && ["absent", "leave"].includes(effective(p).status)) && <p className="order-3 col-span-full text-[13px] font-bold text-brandYellow">⚠️ مكتوب «{HR_STATUS[effective(people.find((p) => p.id === r.person)!).status]}» اليوم ده — لو كان موجود صحح حضوره من «🕘 الحضور والإجازات».</p>}
        </div>
      ))}
      <button type="button" data-over-add onClick={() => onRows([...rows, { person: "", hours: "", rate: "", tasks: "" }])} className={`${btnPlain} min-h-[48px]`}>➕ عامل إضافي</button>
      {rows.length > 0 && <p className="text-[17px] font-extrabold text-white">اجمالي الإضافي: <span className="font-numbers text-brandOrange">{total}</span> ج.م</p>}
      <p className="text-[14px] text-gray-400">سعر الساعة بيتملي لوحده بآخر سعر للعامل. الساعات بتظهر في خانة «اضافي» في تقارير الحضور كمان.</p>
    </>
  );
}

function Daily({ data, rows, onRows }: { data: HrDayPayload; rows: DailyDraft[]; onRows: (r: DailyDraft[]) => void }) {
  const set = (i: number, x: Partial<DailyDraft>) => onRows(rows.map((r, k) => (k === i ? { ...r, ...x } : r)));
  const names = useMemo(() => Array.from(new Set([...data.people.map((p) => p.name), ...data.dailyNames])), [data]);
  const typed = new Set(rows.map((r) => r.name.trim()));
  // عمال يومية بصموا ولسه ما اتكتبوش - daily workers who punched but are not typed yet
  const waiting = data.people.filter((p) => HR_SECTIONS.find((s) => s.id === p.section)?.daily && effective(p).status === "present" && !typed.has(p.name));
  const add = (name = "", place: HrPlace = "production") => onRows([...rows, { name, place, amount: "", factory: false, work: "", status: "يوم", notes: "" }]);
  const total = round2(rows.reduce((s, r) => s + (r.factory ? 0 : Number(r.amount) || 0), 0));
  return (
    <>
      <datalist id="hr-daily-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-brandYellow/50 bg-brandYellow/10 p-3 text-[15px] font-bold text-white">
          بصموا ولسه ما اتكتبتش يوميتهم:
          {waiting.map((p) => <button key={p.id} type="button" onClick={() => add(p.name, p.section === "k_daily" ? "packing" : "production")} className={btnPlain}>➕ {p.name}</button>)}
        </div>
      )}
      {rows.map((r, i) => (
        <div key={i} data-daily-row className={`${card} grid grid-cols-2 items-end gap-2 p-3 min-[900px]:grid-cols-[2fr_130px_150px_1.3fr_110px_1.3fr_auto]`}>
          <Label text={`${i + 1}. الاسم`} className="col-span-2 min-[900px]:col-span-1"><input list="hr-daily-names" value={r.name} maxLength={80} onChange={(e) => set(i, { name: e.target.value })} className={field} /></Label>
          <Label text="المصنع">
            <select value={r.place} onChange={(e) => set(i, { place: e.target.value as HrPlace })} className={field}>{(Object.keys(HR_PLACES) as HrPlace[]).map((k) => <option key={k} value={k}>{HR_PLACES[k].title}</option>)}</select>
          </Label>
          <div className="flex min-w-0 flex-col gap-1 text-[13px] font-bold text-gray-300">
            <span className="flex items-center justify-between gap-1">اليومية <label className="flex items-center gap-1"><input type="checkbox" checked={r.factory} onChange={(e) => set(i, { factory: e.target.checked })} className="h-5 w-5" />على المصنع</label></span>
            <input dir="ltr" inputMode="decimal" aria-label="اليومية" disabled={r.factory} value={r.factory ? "" : r.amount} placeholder={r.factory ? "المصنع" : ""} onChange={(e) => set(i, { amount: e.target.value })} className={`${field} disabled:opacity-50`} />
          </div>
          <Label text="مكان العمل"><input value={r.work} maxLength={60} onChange={(e) => set(i, { work: e.target.value })} className={field} /></Label>
          <Label text="الحالة"><select value={r.status} onChange={(e) => set(i, { status: e.target.value as DailyDraft["status"] })} className={field}><option>يوم</option><option>نص يوم</option></select></Label>
          <Label text="ملاحظات" className="max-[899px]:col-span-2"><input value={r.notes} maxLength={120} onChange={(e) => set(i, { notes: e.target.value })} className={field} /></Label>
          <button type="button" aria-label="شيل السطر" onClick={() => onRows(rows.filter((_, k) => k !== i))} className={`${btnRed} max-[899px]:col-span-2`}>🗑️ شيل</button>
        </div>
      ))}
      <button type="button" data-daily-add onClick={() => add()} className={`${btnPlain} min-h-[48px]`}>➕ عامل يومية</button>
      {rows.length > 0 && <p className="text-[17px] font-extrabold text-white">اجمالي اليوميات: <span className="font-numbers text-brandOrange">{total}</span> ج.م</p>}
    </>
  );
}

const TONE: Record<HrStatus, string> = { present: "text-statusGreen", absent: "text-statusRed", leave: "text-sky-300", off: "text-gray-400", "": "text-brandYellow" };
function AttendanceTab({ people, busy, post }: { people: HrPerson[]; busy: boolean; post: Post }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <p className="text-[14px] text-gray-400">الحضور والانصراف من البصمة لوحدهم. اضغط على الاسم عشان تكتب إجازة أو تصحح وقت. <b className="text-brandYellow">⚠️ مش في البصمة</b> = مالوش بصمة شغالة على الجهاز، فسجّل حضوره بإيدك لحد ما يتضاف.</p>
      {HR_SECTIONS.map((s) => {
        const list = people.filter((p) => p.section === s.id);
        if (!list.length) return null;
        return (
          <section key={s.id} className="flex flex-col gap-1.5">
            <h4 className="text-[16px] font-extrabold text-white">{s.title} <span className="text-[13px] text-gray-400">{s.report === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"}</span></h4>
            <div className="grid items-start gap-1.5 min-[900px]:grid-cols-2">
              {list.map((p) => {
                const a = effective(p);
                return (
                  <div key={p.id} data-att={p.id} className={`${card} ${p.onDevice ? "" : "border-brandYellow/50"}`}>
                    <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)} className="flex min-h-[48px] w-full flex-wrap items-center gap-x-2 px-3 py-1.5 text-start text-[15px] font-bold text-white">
                      <span className="min-w-0 flex-1">{p.name} {!p.onDevice && <span className="whitespace-nowrap text-[12px] text-brandYellow">⚠️ مش في البصمة</span>}</span>
                      {p.mark && <span title={p.mark.reason} className="text-[13px] text-purple-300">✎ {p.mark.by}</span>}
                      <span className={TONE[a.status]}>{statusText(a) || "محتاج تسجيل"}</span>
                      {(a.in || a.out) && <span dir="ltr" className="font-numbers text-gray-200">{clock(a.in) || "—"} → {clock(a.out) || "—"}</span>}
                    </button>
                    {open === p.id && <MarkForm key={p.mark?.at ?? "new"} p={p} busy={busy} post={post} onDone={() => setOpen(null)} />}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}
function MarkForm({ p, busy, post, onDone }: { p: HrPerson; busy: boolean; post: Post; onDone: () => void }) {
  const a = effective(p);
  const [status, setStatus] = useState<"present" | "absent" | "leave">(a.status === "leave" || a.status === "absent" ? a.status : "present");
  const [tIn, setIn] = useState(a.in ?? "");
  const [tOut, setOut] = useState(a.out ?? "");
  const [reason, setReason] = useState(p.mark?.reason ?? "");
  const needs = p.onDevice && status !== "leave";
  const was = p.mark?.was ?? p.auto;
  return (
    <form className="flex flex-col gap-2 border-t border-cardBorder p-3" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "mark", person: p.id, status, in: tIn, out: tOut, reason }, `✅ اتسجل — ${p.name}`)) onDone(); }}>
      <p className="text-[14px] font-bold text-gray-300">الأصل من البصمة: <span className="text-white">{was.in ? <span dir="ltr" className="font-numbers">{clock(was.in)} → {clock(was.out) || "—"}</span> : HR_STATUS[was.status] || "مفيش"}</span></p>
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="الحالة">
        {(["present", "absent", "leave"] as const).map((s) => <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)} className={`min-h-[44px] rounded-xl border text-[15px] font-extrabold ${status === s ? "border-sky-400 bg-sky-400/20 text-white" : "border-cardBorder text-gray-300"}`}>{HR_STATUS[s]}</button>)}
      </div>
      {status === "present" && (
        <div className="grid grid-cols-2 gap-2">
          <Label text="حضور"><input type="time" value={tIn} onChange={(e) => setIn(e.target.value)} className={field} /></Label>
          <Label text="انصراف"><input type="time" value={tOut} onChange={(e) => setOut(e.target.value)} className={field} /></Label>
        </div>
      )}
      <Label text={needs ? "السبب (إجباري)" : "السبب / ملاحظة"}><input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={field} /></Label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || (needs && reason.trim().length < 3)} className={`${btnMain} flex-1`}>حفظ</button>
        {p.mark && <button type="button" disabled={busy} onClick={async () => (await post({ action: "unmark", person: p.id }, `↩️ ${p.name} رجع للبصمة`)) && onDone()} className={btnPlain}>↩️ رجّع البصمة</button>}
      </div>
    </form>
  );
}

const SectionSelect = ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className={field}>
    {(["h1", "h2"] as const).map((r) => <optgroup key={r} label={r === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"}>{HR_SECTIONS.filter((s) => s.report === r).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</optgroup>)}
  </select>
);
// اسم جديد أو تعديل: القسم + المسمى + الترتيب - a new name or an edit: section + job title + order
function PersonForm({ start, people, emp, id, busy, post, onDone }: { start: { name: string; section: string; title: string }; people: HrPerson[]; emp?: string; id?: number; busy: boolean; post: Post; onDone: () => void }) {
  const [x, setX] = useState(start);
  const def = HR_SECTIONS.find((s) => s.id === x.section)!;
  const last = people.filter((p) => p.section === x.section).length + 1;
  const [pos, setPos] = useState("");
  return (
    <form data-person-form className="grid grid-cols-2 items-end gap-2 border-t border-cardBorder p-3 min-[900px]:grid-cols-4" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "person", id, emp, name: x.name, section: x.section, title: x.title || def.job, pos: Number(pos) || last }, `✅ ${x.name}`)) onDone(); }}>
      <Label text="الاسم في الشيت" className="col-span-2"><input value={x.name} maxLength={80} onChange={(e) => setX({ ...x, name: e.target.value })} className={field} /></Label>
      <Label text="القسم"><SectionSelect value={x.section} onChange={(section) => setX({ ...x, section })} /></Label>
      <Label text="المسمى الوظيفي"><input value={x.title} placeholder={def.job} maxLength={40} onChange={(e) => setX({ ...x, title: e.target.value })} className={field} /></Label>
      {!id && <Label text="الترتيب"><input dir="ltr" inputMode="numeric" value={pos} placeholder={String(last)} onChange={(e) => setPos(e.target.value)} className={field} /></Label>}
      <button type="submit" disabled={busy || x.name.trim().length < 2} className={`${btnMain} ${id ? "col-span-2 min-[900px]:col-span-4" : ""}`}>حفظ</button>
    </form>
  );
}

function Unlisted({ data, busy, post }: { data: HrDayPayload; busy: boolean; post: Post }) {
  const [open, setOpen] = useState<{ emp: string; how: "add" | "link" } | null>(null);
  const [to, setTo] = useState("");
  const row = (u: HrDeviceUser, ignored: boolean) => (
    <div key={u.emp} data-unlisted className={card}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <p className="min-w-[180px] flex-1 text-[16px] font-extrabold text-white">🆕 {u.name}
          <span className="block text-[13px] font-bold text-gray-400">{u.code ? `كود ${u.code}` : "من غير كود"} · {u.in ? <span className="text-statusGreen">بصم <span className="font-numbers">{clock(u.in)}</span></span> : "ما بصمش اليوم ده"}</span>
        </p>
        {ignored ? (
          <button type="button" disabled={busy} onClick={() => post({ action: "unignore", emp: u.emp }, `👁️ ${u.name} رجع للقايمة`)} className={btnPlain}>👁️ رجّعه</button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => setOpen(open?.emp === u.emp && open.how === "add" ? null : { emp: u.emp, how: "add" })} className={btnGreen}>➕ ضيفه لقسم</button>
            <button type="button" disabled={busy} onClick={() => (setTo(""), setOpen(open?.emp === u.emp && open.how === "link" ? null : { emp: u.emp, how: "link" }))} className={btnPlain}>🔗 نفس حد في الشيت</button>
            <button type="button" disabled={busy} onClick={() => post({ action: "ignore", emp: u.emp }, `🙈 اتجاهل ${u.name}`)} className={btnPlain}>🙈 تجاهل</button>
          </>
        )}
      </div>
      {!ignored && open?.emp === u.emp && open.how === "add" && <PersonForm start={{ name: u.name, section: "p_workers", title: "" }} people={data.people} emp={u.emp} busy={busy} post={post} onDone={() => setOpen(null)} />}
      {!ignored && open?.emp === u.emp && open.how === "link" && (
        <div className="flex flex-wrap items-end gap-2 border-t border-cardBorder p-3">
          <Label text="مين في الشيت؟ (اللي مش مربوط ببصمة)" className="min-w-[200px] flex-1">
            <select value={to} onChange={(e) => setTo(e.target.value)} className={field}>
              <option value="">اختار الاسم…</option>
              <PeopleOptions people={data.people.filter((p) => !p.onDevice)} />
            </select>
          </Label>
          <button type="button" disabled={busy || !to} onClick={async () => (await post({ action: "link", id: Number(to), emp: u.emp }, "🔗 اتربط بالبصمة")) && setOpen(null)} className={btnMain}>🔗 اربط</button>
        </div>
      )}
    </div>
  );
  return (
    <>
      {data.unlisted.length ? data.unlisted.map((u) => row(u, false)) : <p className="py-8 text-center text-[17px] font-bold text-statusGreen">✅ كل اللي في البصمة موجودين في الشيت</p>}
      {data.ignored.length > 0 && (
        <details>
          <summary className="min-h-[44px] cursor-pointer py-2 text-[15px] font-bold text-gray-300">🙈 المتجاهلين ({data.ignored.length})</summary>
          <div className="flex flex-col gap-2">{data.ignored.map((u) => row(u, true))}</div>
        </details>
      )}
    </>
  );
}

function Names({ people, busy, post }: { people: HrPerson[]; busy: boolean; post: Post }) {
  const [open, setOpen] = useState<number | string | null>(null);
  return (
    <>
      <p className="text-[14px] text-gray-400">الأسامي والترتيب هنا هم اللي بيطلعوا على الورق. اللي بيتضاف أو يتشال بيبقى من اليوم المختار فوق، والأيام اللي قبله مبتتغيرش. اليومية: اسمه بيظهر لما يبصم أو تتكتب يوميته.</p>
      {HR_SECTIONS.map((s) => {
        const list = people.filter((p) => p.section === s.id);
        const move = (i: number, by: number) => {
          const ids = list.map((p) => p.id);
          [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
          void post({ action: "order", section: s.id, ids }, "↕️ اتغير الترتيب");
        };
        return (
          <section key={s.id} data-names={s.id} className={card}>
            <h4 className="flex items-center gap-2 rounded-t-2xl px-3 py-2 text-[16px] font-extrabold" style={{ background: s.color, color: s.text ?? "#000" }}>
              <span className="flex-1">{s.title} <span className="text-[13px] opacity-75">— {s.report === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"} ({list.length})</span></span>
              <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="min-h-[44px] rounded-xl bg-black/75 px-3 text-[14px] text-white">➕ اسم</button>
            </h4>
            {open === s.id && <PersonForm start={{ name: "", section: s.id, title: "" }} people={people} busy={busy} post={post} onDone={() => setOpen(null)} />}
            {list.map((p, i) => (
              <div key={p.id} className="border-t border-cardBorder">
                <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5">
                  <span className="w-6 font-numbers text-[14px] text-gray-400">{i + 1}</span>
                  <p className="min-w-[150px] flex-1 text-[15px] font-bold text-white">{p.name} <span className="text-[13px] text-gray-400">{p.title}</span>{!p.onDevice && <span className="block text-[12px] text-brandYellow">⚠️ مش في البصمة</span>}</p>
                  <button type="button" aria-label={`${p.name} لفوق`} disabled={busy || i === 0} onClick={() => move(i, -1)} className={btnPlain}>▲</button>
                  <button type="button" aria-label={`${p.name} لتحت`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)} className={btnPlain}>▼</button>
                  <button type="button" aria-label={`تعديل ${p.name}`} disabled={busy} onClick={() => setOpen(open === p.id ? null : p.id)} className={btnPlain}>✏️</button>
                  <button type="button" aria-label={`شيل ${p.name}`} disabled={busy} onClick={() => window.confirm(`تشيل «${p.name}» من الشيت من اليوم ده؟`) && void post({ action: "remove", id: p.id }, `➖ ${p.name} اتشال`)} className={btnRed}>🗑️</button>
                </div>
                {open === p.id && (
                  <>
                    <PersonForm id={p.id} start={{ name: p.name, section: p.section, title: p.title }} people={people} busy={busy} post={post} onDone={() => setOpen(null)} />
                    {p.emp && <button type="button" disabled={busy} onClick={() => post({ action: "link", id: p.id, emp: null }, `⛓️ ${p.name} اتفك من البصمة`)} className={`${btnPlain} m-3 mt-0`}>⛓️ افصله من موظف البصمة{p.code ? ` (كود ${p.code})` : ""}</button>}
                  </>
                )}
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}
