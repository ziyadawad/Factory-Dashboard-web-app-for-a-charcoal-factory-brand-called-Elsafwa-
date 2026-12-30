"use client";

// ➕ مندوب جديد + 🗺️ مناطق المناديب (الأدمن بس، فوق كروت المناديب) - a new rep + the reps' areas (admin only, above the reps' cards)
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import type { AreaRow, AreasPayload, NewRepOptions, SavedRep } from "@/lib/rep-admin-types";
import { Avatar, btnGreen, btnMain, btnPlain, btnRed, errorText, field, getJson, Modal, postJson } from "./ui";
import PhotoPicker from "../profile/PhotoPicker";

const API = "/api/control/reps";
const n0 = (n: number) => n.toLocaleString("en-US");

export default function RepTools({ onChanged }: { onChanged: () => Promise<unknown> }) {
  const [open, setOpen] = useState<"new" | "areas" | null>(null);
  const { data, error, mutate } = useSWR<NewRepOptions>(API, getJson, { revalidateOnFocus: false });
  const [note, setNote] = useState<string | null>(null);
  const drop = async (r: SavedRep) => {
    if (!window.confirm(`تلغي ${r.name}؟ لسه ما اشتغلش، ومفيش عليه أي حاجة`)) return;
    await postJson(API, { action: "drop", id: r.id }).then(() => mutate(), (e) => setNote(errorText(e)));
  };
  return (
    <div data-rep-tools className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" data-new-rep onClick={() => setOpen("new")} className={btnGreen}>➕ مندوب جديد</button>
        <button type="button" data-rep-areas onClick={() => setOpen("areas")} className={btnPlain}>🗺️ مناطق المناديب</button>
      </div>
      {note && <p role="status" className="text-[15px] font-bold text-statusRed">{note}</p>}
      {data?.pending.map((r) => (
        <div key={r.id} data-pending-rep={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-statusAmber/50 bg-statusAmber/10 px-4 py-3">
          <p className="min-w-[220px] flex-1 text-[16px] text-gray-100">⏳ <b className="text-white">{r.name}</b> — خط <span className="font-numbers">{r.line}</span> · {r.van}<Steps id={r.id} /></p>
          <button type="button" onClick={() => void drop(r)} className={btnRed}>🗑️ إلغاء</button>
        </div>
      ))}
      {open === "new" && <NewRep data={data} error={error} onClose={() => setOpen(null)} onSaved={async () => void (await Promise.all([mutate(), onChanged()]))} />}
      {open === "areas" && <Areas onClose={() => setOpen(null)} />}
    </div>
  );
}
// 🔑 اسم المفتاح بس، عمره ما بيبان رقم - the key's name only, never a PIN
const Steps = ({ id }: { id: string }) => (
  <span className="block text-[14px] leading-relaxed text-gray-300">في Vercel ← Settings ← Environment Variables ← <b dir="ltr">REP_PINS</b>: ضيف المفتاح <b dir="ltr" className="rounded bg-background px-1.5 text-brandOrange">{id}</b> برقمه السري، وبعدين Redeploy — وهيظهر في كل حتة.</span>
);

const Row = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="flex min-w-0 flex-col gap-1 text-[15px] font-bold text-gray-200">
    {label}
    {children}
    {hint && <span className="text-[13px] font-normal text-gray-400">{hint}</span>}
  </label>
);
function NewRep({ data, error, onClose, onSaved }: { data?: NewRepOptions; error: unknown; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ name: "", id: "", phone: "", job: "", warehouse: "", newVan: "", box: "", employee: "", line: "" });
  const [photo, setPhoto] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState<{ rep: SavedRep; notes: string[] } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const line = f.line || String(data?.nextLine ?? "");
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      setDone(await postJson<{ rep: SavedRep; notes: string[] }>(API, { action: "add", ...f, id: f.id.trim().toLowerCase(), line: Number(line), photo, ...(f.warehouse === "+" ? { warehouse: "" } : { newVan: "" }) }));
      await onSaved();
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const ready = f.name.trim().length >= 3 && f.id.trim().length >= 3 && (f.warehouse === "+" ? f.newVan.trim() : f.warehouse) && line;
  if (done)
    return (
      <Modal title={`✅ ${done.rep.name} اتضاف`} onClose={onClose}>
        <div data-rep-added className="flex flex-col gap-3 text-[16px] text-gray-100">
          <p>فاضل خطوة بإيدك عشان يشتغل:</p>
          <p className="rounded-xl border border-brandOrange/50 bg-brandOrange/10 px-3 py-2"><Steps id={done.rep.id} /></p>
          {done.notes.map((x) => <p key={x} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px]">⚠️ {x}</p>)}
          <p className="text-[15px] text-gray-400">بعد ما يظهر: «🗺️ مناطق المناديب» عشان تديله مناطقه.</p>
          <button type="button" onClick={onClose} className={btnMain}>تمام</button>
        </div>
      </Modal>
    );
  return (
    <Modal title="➕ مندوب جديد" onClose={onClose}>
      {!data ? (
        <p role="status" className={`py-8 text-center font-bold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "بيجيب العربيات والخزن…"}</p>
      ) : (
        <form data-new-rep-form onSubmit={(e) => (e.preventDefault(), void save())} className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Avatar src={photo} name={f.name || "؟"} color="#FF7A00" size={72} />
            <button type="button" onClick={() => setPicking(true)} className={btnPlain}>🖼️ {photo ? "غيّر الصورة" : "صورة"}</button>
          </div>
          <div className="grid gap-3 min-[560px]:grid-cols-2">
            <Row label="الاسم"><input value={f.name} onChange={set("name")} maxLength={60} className={field} /></Row>
            <Row label="الموبايل"><input value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "").slice(0, 11) }))} inputMode="tel" dir="ltr" placeholder="01…" className={`${field} font-numbers`} /></Row>
            <Row label="الوظيفة"><input value={f.job} onChange={set("job")} maxLength={40} placeholder="مندوب مبيعات" className={field} /></Row>
            <Row label="رقم الخط"><input value={line} onChange={(e) => setF((x) => ({ ...x, line: e.target.value.replace(/\D/g, "").slice(0, 2) }))} inputMode="numeric" className={`${field} font-numbers`} /></Row>
            <Row label="مخزن العربية">
              <select value={f.warehouse} onChange={set("warehouse")} className={field}>
                <option value="">اختار…</option>
                <option value="+">➕ عربية جديدة</option>
                {data.warehouses.map((w) => <option key={w} value={w}>{w.replace(/ - AC$/, "")}</option>)}
              </select>
              {f.warehouse === "+" && <input value={f.newVan} onChange={set("newVan")} maxLength={60} placeholder="سوزوكي 5" aria-label="اسم العربية الجديدة" className={field} />}
            </Row>
            <Row label="الخزنة" hint={f.box ? undefined : "ممكن بعدين — من غيرها مش هيسجل نقدي"}>
              <select value={f.box} onChange={set("box")} className={field}>
                <option value="">لسه متعملتش</option>
                {data.boxes.map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </Row>
            <Row label="اسمه في الموظفين" hint="للحضور — اختياري">
              <select value={f.employee} onChange={set("employee")} className={field}>
                <option value="">—</option>
                {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </Row>
            <Row label="مفتاح الدخول (إنجليزي)" hint="اسم المفتاح في REP_PINS — مش الرقم السري"><input value={f.id} onChange={set("id")} maxLength={20} dir="ltr" autoCapitalize="off" autoComplete="off" placeholder="ahmed" className={field} /></Row>
          </div>
          {note && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{note}</p>}
          <button type="submit" disabled={!ready || busy} className={`${btnMain} min-h-[48px]`}>{busy ? "بيتحفظ…" : "💾 ضيف المندوب"}</button>
        </form>
      )}
      {picking && <Modal title="🖼️ صورة المندوب" onClose={() => setPicking(false)}><PhotoPicker onPick={(x) => (setPhoto(x), setPicking(false))} /></Modal>}
    </Modal>
  );
}

// 🗺️ من مندوب ← مناطقه ← لمندوب ← مراجعة ← نقل بعدّاد. وقف في النص = اللي اتنقل اتنقل، والباقي يتكمل من نفس المكان
// From a rep → their areas → to a rep → review → moved with a counter. Stopped midway = what moved is moved; the rest continues from here
function Areas({ onClose }: { onClose: () => void }) {
  const { data, error, mutate } = useSWR<AreasPayload>(`${API}?areas=1`, getJson, { revalidateOnFocus: false });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [review, setReview] = useState(false);
  const [at, setAt] = useState<{ done: number; all: number } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string; errors: string[] } | null>(null);
  const mine = (data?.areas ?? []).filter((a) => a.repId === from);
  const shown = mine.filter((a) => !q.trim() || a.area.includes(q.trim()));
  const chosen = mine.filter((a) => picked.has(a.key));
  const sum = (list: AreaRow[]) => ({ customers: list.reduce((s, a) => s + a.ids.length, 0), debt: list.reduce((s, a) => s + a.debt, 0), debtors: list.reduce((s, a) => s + a.debtors, 0) });
  const total = sum(chosen);
  const rep = (id: string) => data?.reps.find((r) => r.id === id);
  const go = async () => {
    const ids = chosen.flatMap((a) => a.ids);
    const errors: string[] = [];
    let moved = 0;
    setResult(null);
    setAt({ done: 0, all: ids.length });
    try {
      await postJson(API, { action: "assign", from, to, keys: chosen.map((a) => a.key) });
      for (let i = 0; i < ids.length; i += 5) {
        const out = await postJson<{ moved: number; errors: string[] }>(API, { action: "move", from, to, ids: ids.slice(i, i + 5) });
        moved += out.moved;
        errors.push(...out.errors);
        setAt({ done: Math.min(i + 5, ids.length), all: ids.length });
      }
      setResult({ ok: errors.length === 0, text: `✅ اتنقل ${n0(moved)} عميل لـ ${rep(to)?.name}${errors.length ? ` — و${errors.length} محتاجين مراجعة` : ""}`, errors });
    } catch (e) {
      setResult({ ok: false, text: `${moved ? `اتنقل ${n0(moved)}، وبعدين وقف: ` : ""}${errorText(e)}`, errors });
    } finally {
      setAt(null);
      setReview(false);
      setPicked(new Set());
      await mutate();
    }
  };
  const toggle = (key: string) => setPicked((p) => {
    const next = new Set(p);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const repButton = (id: string, on: boolean, pick: () => void, off = false) => {
    const r = rep(id)!;
    return (
      <button key={id} type="button" aria-pressed={on} disabled={off || !!at} onClick={pick} className={`min-h-[44px] rounded-xl border px-3 py-1.5 text-start text-[15px] font-bold disabled:opacity-30 ${on ? "bg-white/10 text-white" : "border-cardBorder text-gray-300 hover:bg-white/5"}`} style={on ? { borderColor: r.color } : undefined}>
        <span className="me-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />{r.name} <span className="text-[13px] font-normal text-gray-400">{r.line}</span>
      </button>
    );
  };
  return (
    <Modal title="🗺️ مناطق المناديب" onClose={() => !at && onClose()} wide>
      {!data ? (
        <p role="status" className={`py-8 text-center font-bold ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "بيحسب المناطق…"}</p>
      ) : (
        <div data-areas className="flex flex-col gap-4">
          {result && (
            <div role="status" className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${result.ok ? "border-statusGreen/50 text-statusGreen" : "border-statusAmber/60 text-statusAmber"}`}>
              {result.text}
              {result.errors.slice(0, 6).map((x) => <p key={x} className="text-[14px] font-normal text-gray-300">{x}</p>)}
            </div>
          )}
          <div className="flex flex-col gap-2"><b className="text-[16px] text-white">من</b><div className="flex flex-wrap gap-2">{data.reps.map((r) => repButton(r.id, from === r.id, () => (setFrom(r.id), setPicked(new Set()), setReview(false), setResult(null), to === r.id && setTo(""))))}</div></div>
          {from && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-[16px] text-white">المناطق</b>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 منطقة…" aria-label="بحث عن منطقة" className={`${field} w-[180px]`} />
                <button type="button" disabled={!!at} onClick={() => setPicked(picked.size === mine.length ? new Set() : new Set(mine.map((a) => a.key)))} className={btnPlain}>{picked.size === mine.length && mine.length ? "شيل الكل" : "اختار الكل"}</button>
              </div>
              <div className="grid max-h-[34vh] grid-cols-1 gap-2 overflow-y-auto min-[560px]:grid-cols-2 lg:grid-cols-3">
                {shown.map((a) => (
                  <button key={a.key} type="button" data-area={a.area} aria-pressed={picked.has(a.key)} disabled={!!at} onClick={() => (toggle(a.key), setReview(false))} className={`flex min-h-[52px] items-center gap-2 rounded-xl border px-3 py-1.5 text-start ${picked.has(a.key) ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-background/40 hover:bg-white/5"}`}>
                    <span aria-hidden>{picked.has(a.key) ? "☑️" : "⬜"}</span>
                    <span className="min-w-0 flex-1"><b className="block truncate text-[16px] text-white">{a.area}</b><span className="block text-[13px] text-gray-400"><span className="font-numbers">{a.ids.length}</span> عميل{a.debt > 0 && <> · عليهم <span className="font-numbers text-statusAmber">{n0(a.debt)}</span></>}</span></span>
                  </button>
                ))}
                {!shown.length && <p className="py-4 text-gray-400">{mine.length ? "مفيش منطقة بالاسم ده" : "مفيش عملاء على الخط ده"}</p>}
              </div>
              <div className="flex flex-col gap-2"><b className="text-[16px] text-white">لـ</b><div className="flex flex-wrap gap-2">{data.reps.map((r) => repButton(r.id, to === r.id, () => (setTo(r.id), setReview(false)), r.id === from))}</div></div>
              {review && chosen.length > 0 && to && (
                <div data-area-review className="rounded-xl border border-brandOrange/60 bg-brandOrange/10 px-4 py-3 text-[16px] leading-relaxed text-gray-100">
                  <b className="text-white">{rep(from)?.name} ← {rep(to)?.name}</b>
                  <p>{chosen.map((a) => a.area).join("، ")}</p>
                  <p><b className="font-numbers text-white">{n0(total.customers)}</b> عميل · مديونية <b className="font-numbers text-statusAmber">{n0(total.debt)} ج.م</b> على <span className="font-numbers">{n0(total.debtors)}</span> عميل</p>
                  <p className="text-[14px] text-gray-400">بيتغيروا في ERPNext على المندوب الجديد. الفواتير القديمة بتفضل على اللي عملها، والعملاء الجدد في المناطق دي بيروحوا للجديد.</p>
                </div>
              )}
              {at ? (
                <div role="status" className="flex flex-col gap-1.5">
                  <p className="text-[15px] font-bold text-white">بينقل… <span className="font-numbers">{at.done} / {at.all}</span> — سيب الشباك مفتوح</p>
                  <span className="h-2.5 overflow-hidden rounded-full bg-background"><span className="block h-full rounded-full bg-brandOrange transition-all" style={{ width: `${Math.round((at.done / Math.max(1, at.all)) * 100)}%` }} /></span>
                </div>
              ) : review ? (
                <div className="flex gap-2"><button type="button" onClick={() => void go()} className={`${btnMain} min-h-[48px] flex-1`}>✅ انقل {n0(total.customers)} عميل</button><button type="button" onClick={() => setReview(false)} className={btnPlain}>رجوع</button></div>
              ) : (
                <button type="button" disabled={!chosen.length || !to} onClick={() => setReview(true)} className={`${btnMain} min-h-[48px]`}>{chosen.length ? `راجع النقل — ${n0(total.customers)} عميل` : "اختار المناطق"}</button>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
