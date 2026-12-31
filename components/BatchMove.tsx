"use client";

// ☑️📅 نقل كذا فاتورة (A) أو تحميل عربية ومعاه يومه (B) ليوم تاني: اليوم ← معاينة سطر سطر (المانع بيبان بسببه) ← تأكيد ← واحدة واحدة
// Moving several invoices (A), or a van's load with its day (B), to another day: pick the day → a line-by-line preview (each
// blocked one shows why) → confirm → one after another. The server checks everything again on every step
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { MovePreview, MoveResult } from "@/lib/date-move";
import { toEnglishDigits } from "@/lib/format";
import type { LoadCheck, LoadJob, LoadPlan } from "@/lib/load-move-types";
import { holdRefresh, refreshAll } from "@/lib/refresh-bus";
import { shortDate } from "./DatePick";
import PeriodChips, { dayOfPeriod, type Period } from "./PeriodChips";

type Target = { kind: "invoice"; name: string } | { kind: "collection"; id: number };
type State = "check" | "ok" | "blocked" | "busy" | "off" | "back" | "done" | "failed";
interface Line { target: Target; label: string; hold?: string; // 🔁 بترجع في نفس يومها ده - returns to this same day
  state: State; why?: string; notes?: string[]; manual?: string[]; pes?: string[]; cross?: boolean }
export type SaleItem = { name: string; label: string };

class Refused extends Error {
  constructor(message: string, public lost = false) {
    super(message);
  }
}
async function post<T>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/audit/move", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Refused("مفيش نت — استنى دقيقة وجرّب تاني", true);
  }
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok && !("result" in (out as object))) throw new Refused(out.error ?? (res.status === 504 ? "ERPNext اتأخر — استنى دقيقة وجرّب تاني" : `HTTP ${res.status}`), res.status === 504);
  return out;
}
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const btn = "min-h-[44px] rounded-xl px-4 text-[16px] font-extrabold disabled:opacity-40";

function Shell({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const esc = useRef(() => {});
  esc.current = () => !busy && onClose();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      esc.current();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);
  return createPortal(
    <div data-date-move className="fixed inset-0 z-[260] grid place-items-center bg-black/70 p-3 max-[639px]:p-0" onClick={(e) => (e.stopPropagation(), !busy && onClose())} onKeyDown={(e) => e.stopPropagation()} dir="rtl">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-auto rounded-2xl border border-cardBorder bg-card p-4 max-[639px]:h-full max-[639px]:rounded-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[20px] font-extrabold text-white">{title}</h3>
          <button type="button" disabled={busy} onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[20px] text-gray-300 hover:bg-cardBorder disabled:opacity-40" aria-label="اقفل">✕</button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}
const Red = ({ children, id }: { children: ReactNode; id?: string }) => <p data-red={id} className="rounded-xl border border-statusRed/60 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{children}</p>;
const Tick = ({ on, onChange, children, id }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode; id: string }) => (
  <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[15px] font-bold text-gray-100">
    <input data-tick={id} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-brandOrange" />
    {children}
  </label>
);
const ICON: Record<State, string> = { check: "⏳", ok: "🟢", blocked: "⛔", busy: "🔄", off: "⏸️", back: "🔄", done: "✅", failed: "❌" };
const Lines = ({ lines }: { lines: Line[] }) => (
  <ul data-lines className="flex flex-col divide-y divide-cardBorder/60 rounded-xl border border-cardBorder bg-background/40">
    {lines.map((l) => (
      <li key={keyOf(l.target)} data-line={l.state} className="px-3 py-1.5 text-[15px] text-gray-100">
        {ICON[l.state]} {toEnglishDigits(l.label)}
        {l.target.kind === "invoice" && <bdi className="mr-1.5 font-numbers text-[12px] text-gray-500">{l.target.name}</bdi>}
        {l.hold && <span data-hold className="block text-[13px] text-gray-400">🔁 بتتلغي لحظات وبترجع في نفس يومها ({shortDate(l.hold)}) لأنها اتباعت من التحميل ده</span>}
        {l.why && <span className="block text-[14px] font-bold text-statusRed">{l.why}</span>}
        {!!l.manual?.length && <span className="block text-[13px] font-bold text-statusRed">✋ يدوي: {l.manual.join("، ")}</span>}
        {l.notes?.map((n, i) => <span key={i} className="block text-[13px] text-gray-400">{n}</span>)}
      </li>
    ))}
  </ul>
);
const keyOf = (t: Target) => (t.kind === "invoice" ? t.name : `c${t.id}`);
const names = (ls: Line[]) => ls.flatMap((l) => (l.target.kind === "invoice" ? [l.target.name] : []));

// 🔎 كل سطر لوحده (3 في المرة). alive = لسه نفس اليوم - each line on its own (3 at a time); alive = still the same day
async function previewAll(lines: Line[], date: string, alive: () => boolean, onLine: (i: number, l: Line) => void, withLoad = false): Promise<Line[]> {
  const out = [...lines];
  let next = 0;
  const work = async () => {
    for (let i = next++; i < lines.length && alive(); i = next++) {
      try {
        const { preview: p } = await post<{ preview: MovePreview }>({ action: "preview", ...lines[i].target, date, with: names(lines), ...(lines[i].hold ? { date: lines[i].hold, hold: true } : {}) });
        // 🚚 مع التحميل: المخزن بيتحسب بعدين والتحميل في يومه الجديد (load_check) - with a load, the stock is judged afterwards with the
        // load on its new day (load_check)
        const problems = withLoad ? p.problems.filter((x) => !x.startsWith("📦")) : p.problems;
        out[i] = { ...lines[i], state: problems.length ? "blocked" : "ok", why: problems.join(" · ") || undefined, notes: p.notes.filter((n) => !n.startsWith("⚠️ النقل بين") && !(withLoad && n.includes("هيفضل في يومه"))), manual: p.manual, cross: p.crossMonth, pes: p.docs.filter((d) => d.doctype === "Payment Entry" && !d.stays).map((d) => d.name) };
      } catch (e) {
        out[i] = { ...lines[i], state: "blocked", why: text(e) };
      }
      if (alive()) onLine(i, out[i]);
    }
  };
  await Promise.all([work(), work(), work()]);
  return out;
}
const block = (lines: Line[], blocked: { name: string; reason: string }[]) => lines.map((l): Line => {
  const b = l.state === "ok" && l.target.kind === "invoice" ? blocked.find((x) => x.name === (l.target as { name: string }).name) : undefined;
  return b ? { ...l, state: "blocked", why: b.reason } : l;
});

function useDay() {
  const [period, setPeriod] = useState<Period | null>(null);
  const run = useRef(0);
  return { period, setPeriod, date: period ? dayOfPeriod(period) : null, run };
}
const Days = ({ period, disabled, onPick }: { period: Period | null; disabled: boolean; onPick: (p: Period) => void }) => (
  <fieldset disabled={disabled} className="disabled:opacity-50 max-[639px]:[&_button]:min-h-[44px]">
    <PeriodChips value={period} onChange={onPick} ids={["today", "yesterday", "before", "day"]} size="lg" />
  </fieldset>
);
const Cross = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <div className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-1 text-statusAmber"><Tick id="cross" on={on} onChange={onChange}>⚠️ اليوم ده في شهر تاني: العمولة وإجماليات الشهرين هيتغيروا — موافق</Tick></div>
);

// ===== A) كذا فاتورة - several invoices =====
export function SalesMoveDialog({ items, day, onClose }: { items: SaleItem[]; day: string; onClose: () => void }) {
  const [lines, setLines] = useState<Line[]>(() => items.map((i) => ({ target: { kind: "invoice", name: i.name }, label: i.label, state: "check" })));
  const { period, setPeriod, date, run } = useDay();
  const [phase, setPhase] = useState<"pick" | "check" | "ready" | "run" | "done">("pick");
  const [problems, setProblems] = useState<string[]>([]);
  const [cross, setCross] = useState(false);
  const pick = async (p: Period) => {
    const to = dayOfPeriod(p);
    if (!to) return;
    setPeriod(p);
    setProblems([]);
    setCross(false);
    if (to === day) return setPhase("pick"), setProblems(["الفواتير أصلا في اليوم ده"]);
    const mine = ++run.current;
    const alive = () => run.current === mine;
    setPhase("check");
    const fresh = items.map((i): Line => ({ target: { kind: "invoice", name: i.name }, label: i.label, state: "check" }));
    setLines(fresh);
    let out = await previewAll(fresh, to, alive, (i, l) => setLines((x) => x.map((o, k) => (k === i ? l : o))));
    if (!alive()) return;
    const ok = out.filter((l) => l.state === "ok");
    if (ok.length) {
      try {
        const { check } = await post<{ check: { blocked: { name: string; reason: string }[]; problems: string[] } }>({ action: "batch", invoices: names(ok), payments: ok.flatMap((l) => l.pes ?? []), day, date: to });
        out = block(out, check.blocked);
        if (alive()) setProblems(check.problems);
      } catch (e) {
        if (alive()) setProblems([text(e)]);
      }
    }
    if (!alive()) return;
    setLines(out);
    setPhase("ready");
  };
  const ready = lines.filter((l) => l.state === "ok");
  const needsCross = ready.some((l) => l.cross);
  const go = async () => {
    if (phase !== "ready" || !date) return;
    setPhase("run");
    const release = holdRefresh();
    try {
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].state !== "ok") continue;
        const set = (patch: Partial<Line>) => setLines((x) => x.map((o, k) => (k === i ? { ...o, ...patch } : o)));
        set({ state: "busy" });
        try {
          const { result } = await post<{ result: MoveResult }>({ action: "apply", ...lines[i].target, date, crossMonth: cross });
          set(result.ok ? { state: "done", why: undefined } : { state: "failed", why: result.error ?? "النقل مكملش" });
        } catch (e) {
          set({ state: "failed", why: text(e) });
          if (e instanceof Refused && e.lost) break;
        }
      }
    } finally {
      setPhase("done");
      release();
      void refreshAll();
    }
  };
  const done = lines.filter((l) => l.state === "done").length;
  return (
    <Shell title={`📅 انقل ${items.length} ${items.length === 1 ? "فاتورة" : "فواتير"} من ${shortDate(day)}`} busy={phase === "run"} onClose={onClose}>
      <Days period={period} disabled={phase === "run" || phase === "done"} onPick={(p) => void pick(p)} />
      {phase === "pick" ? <p className="text-[15px] text-gray-300">اختار اليوم الجديد: هتشوف المعاينة الأول، ومفيش حاجة بتتنقل غير لما تأكد.</p> : <Lines lines={lines} />}
      {phase === "check" && <p className="text-[15px] font-bold text-brandOrange">⏳ بيراجع المخزن والدفعات… ({lines.filter((l) => l.state !== "check").length} من {lines.length})</p>}
      {problems.map((p, i) => <Red key={i}>⛔ {p}</Red>)}
      {phase === "ready" && needsCross && <Cross on={cross} onChange={setCross} />}
      {phase === "ready" && !ready.length && <Red>ولا فاتورة تنفع تتنقل لليوم ده — السبب جنب كل واحدة</Red>}
      {phase === "ready" && date && ready.length > 0 && (
        <button type="button" data-go disabled={problems.length > 0 || (needsCross && !cross)} onClick={() => void go()} className={`${btn} bg-green-700 text-white`}>
          ✅ تأكيد: انقل {ready.length}{ready.length < lines.length ? ` من ${lines.length}` : ""} لـ {shortDate(date)}
        </button>
      )}
      {phase === "run" && <p className="text-[15px] font-bold text-brandOrange">🔄 بينقل… ({done} من {ready.length + done + lines.filter((l) => l.state === "busy").length}) — ماتقفلش الصفحة</p>}
      {phase === "done" && date && (
        <>
          {done > 0 && <p data-result className="rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[16px] font-bold text-statusGreen">✅ اتنقل {done} لـ {shortDate(date)} — متسجلين في سجل العمليات</p>}
          <button type="button" onClick={onClose} className={`${btn} border border-cardBorder text-gray-200`}>تمام</button>
        </>
      )}
    </Shell>
  );
}

// ===== B) تحميل عربية - a van's load =====
export function LoadMoveButton({ rep, doc, onDone }: { rep: string; doc: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-load-date onClick={() => setOpen(true)} className="min-h-[40px] rounded-xl border border-sky-400/70 bg-sky-400/10 px-3 text-[15px] font-extrabold text-sky-300">📅 غيّر تاريخ التحميل</button>
      {open && <LoadMoveDialog rep={rep} doc={doc} onClose={(changed) => (setOpen(false), changed && onDone())} />}
    </>
  );
}
// ⏸️ نقل وقف في النص (النت قطع مثلا): بيتكمل من مكانه - a move that stopped half-way (a lost connection): continue from there
export function OpenLoadMoves({ rep, onDone }: { rep: string; onDone: () => void }) {
  const [jobs, setJobs] = useState<LoadJob[]>([]);
  const [open, setOpen] = useState<LoadJob | null>(null);
  const read = useCallback(() => void post<{ jobs: LoadJob[] }>({ action: "load_open", rep }).then((x) => setJobs(x.jobs)).catch(() => {}), [rep]);
  useEffect(read, [read]);
  return (
    <>
      {jobs.map((j) => (
        <div key={j.id} data-open-job className="flex flex-wrap items-center gap-2 rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
          <span className="min-w-[200px] flex-1">⏸️ نقل التحميل {j.doc} من {shortDate(j.day)} لـ {shortDate(j.date)} {j.phase ? "لسه مكملش" : `ساب تحميل مكرر (${j.bridge}) — محتاج مراجعة قبل ما أي واحد يتلغي`}</span>
          {j.phase && <button type="button" onClick={() => setOpen(j)} className={`${btn} bg-brandOrange text-black`}>▶️ كمّل</button>}
        </div>
      ))}
      {open && <LoadMoveDialog rep={rep} doc={open.doc} resume={open} onClose={() => (setOpen(null), read(), onDone())} />}
    </>
  );
}

const fromJob = (j: LoadJob): Line[] => j.items.map((i) => ({ target: i.kind === "invoice" ? { kind: "invoice", name: i.name! } : { kind: "collection", id: i.id! }, label: i.label, hold: i.hold, state: i.state === "wait" ? "ok" : i.state, why: i.error }));
function LoadMoveDialog({ rep, doc, resume, onClose }: { rep: string; doc: string; resume?: LoadJob; onClose: (changed: boolean) => void }) {
  const { period, setPeriod, date, run } = useDay();
  const [plan, setPlan] = useState<LoadPlan | null>(null);
  const [lines, setLines] = useState<Line[]>(() => (resume ? fromJob(resume) : []));
  const [check, setCheck] = useState<LoadCheck | null>(null);
  const [withDay, setWithDay] = useState(true);
  const [phase, setPhase] = useState<"pick" | "check" | "ready" | "run" | "stopped" | "done">(resume ? "stopped" : "pick");
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [okManual, setOkManual] = useState(false);
  const [cross, setCross] = useState(false);
  const job = useRef<LoadJob | null>(resume ?? null);
  const touched = useRef(!!resume);

  const preview = async (p: Period | null, both: boolean) => {
    const to = p && dayOfPeriod(p);
    const mine = ++run.current;
    const alive = () => run.current === mine;
    setError(null);
    setCheck(null);
    setOkManual(false);
    setCross(false);
    setPlan(null);
    if (!to) return;
    setPhase("check");
    setLines([]);
    try {
      const { plan: got } = await post<{ plan: LoadPlan }>({ action: "load_plan", rep, doc, date: to });
      if (!alive()) return;
      setPlan(got);
      const fresh = both ? got.targets.map((t): Line => ({ target: t.kind === "invoice" ? { kind: "invoice", name: t.name! } : { kind: "collection", id: t.id! }, label: t.label, state: "check" })) : [];
      setLines(fresh);
      const out = await previewAll(fresh, to, alive, (i, l) => setLines((x) => x.map((o, k) => (k === i ? l : o))), true);
      if (!alive()) return;
      const ok = out.filter((l) => l.state === "ok");
      const { check: c } = await post<{ check: LoadCheck }>({ action: "load_check", rep, doc, date: to, invoices: names(ok), payments: ok.flatMap((l) => l.pes ?? []) });
      if (!alive()) return;
      const held = await previewAll(c.held.map((h): Line => ({ target: { kind: "invoice", name: h.name }, label: h.label, hold: h.day, state: "check" })), to, alive, () => {}, true);
      if (!alive()) return;
      setLines([...held, ...block(out, c.blocked).filter((l) => !held.some((h) => keyOf(h.target) === keyOf(l.target)))]);
      setCheck(c);
      setPhase("ready");
    } catch (e) {
      if (!alive()) return;
      setError(text(e));
      setPhase("pick");
    }
  };
  // ⛔ فاتورة وقفت من المخزن: التحميل كله بيستنى قرارك - an invoice blocked by the stock holds the whole move
  const good = lines.filter((l) => l.state === "ok");
  const manual = [...(plan?.manualBy ? [`التحميل ${plan.doc} (${plan.manualBy})`] : []), ...good.flatMap((l) => l.manual ?? [])];
  const heldBad = lines.some((l) => l.hold && l.state === "blocked");
  const canGo = !!check && !check.problems.length && !check.blocked.length && !check.needDay.length && !heldBad && (!manual.length || okManual) && (!check.crossMonth || cross);

  // ▶️ السيرفر بيختار الخطوة الجاية كل مرة، فالإعادة عمرها ما تعمل حاجة مرتين - the server picks each step, so a retry never does anything twice
  const STEP: Record<string, string> = { off: "⏸️ بيلغي مؤقتا الفواتير اللي اتباعت من التحميل…", swap: "🚚 بينقل التحميل لليوم الجديد…", on: "🧾 بيرجّع الفواتير…", pay: "💳 بيرجّع الدفعات…", rest: "🔄 باقي المبيعات والتحصيلات…" };
  const running = useRef(false);
  const go = async (drop = false) => {
    if (running.current) return;
    running.current = true;
    setPhase("run");
    setError(null);
    touched.current = true;
    const release = holdRefresh();
    try {
      if (!job.current) {
        setStep("⏳ لحظة…");
        job.current = (await post<{ job: LoadJob }>({ action: "load_start", rep, doc, date, items: good.filter((l) => !l.hold).map((l) => l.target), held: good.filter((l) => l.hold).map((l) => (l.target as { name: string }).name), manualOk: okManual, crossMonth: cross })).job;
      }
      if (drop) job.current = (await post<{ job: LoadJob }>({ action: "load_drop", rep, job: job.current.id })).job;
      for (let n = 0; job.current.status === "open"; n++) {
        if (n > job.current.items.length * 4 + 20) throw new Refused("النقل واقف — استنى دقيقة ودوس «كمّل»");
        setLines(fromJob(job.current));
        setStep(job.current.back ? "↩️ بيرجّع كل حاجة زي ما كانت…" : STEP[job.current.phase ?? "off"]);
        job.current = (await post<{ job: LoadJob }>({ action: "load_step", rep, job: job.current.id })).job;
      }
      setLines(fromJob(job.current));
      setPhase("done");
    } catch (e) {
      setError(text(e));
      setPhase(job.current ? "stopped" : "ready");
    } finally {
      running.current = false;
      release();
      void refreshAll();
    }
  };
  const doneCount = lines.filter((l) => l.state === "done" && !l.hold).length;
  const heldCount = good.filter((l) => l.hold).length;
  const failed = lines.filter((l) => l.state === "failed").length;
  return (
    <Shell title={`📅 غيّر تاريخ التحميل${plan ? ` — ${shortDate(plan.day)}` : ""}`} busy={phase === "run"} onClose={() => onClose(touched.current)}>
      {!resume && (
        <>
          <Days period={period} disabled={phase === "run" || phase === "done" || phase === "stopped"} onPick={(p) => (setPeriod(p), void preview(p, withDay))} />
          <fieldset disabled={phase === "run" || phase === "done" || phase === "stopped"}>
            <Tick id="with-day" on={withDay} onChange={(on) => (setWithDay(on), void preview(period, on))}>انقل معاه مبيعات وتحصيلات اليوم ده</Tick>
          </fieldset>
        </>
      )}
      {phase === "pick" && !error && <p className="text-[15px] text-gray-300">اختار اليوم الجديد: هتشوف المعاينة الأول، ومفيش حاجة بتتنقل غير لما تأكد.</p>}
      {plan && (
        <p data-load-line className="rounded-xl border border-brandOrange/50 bg-brandOrange/10 px-3 py-2 text-[15px] font-bold text-gray-100">
          🚚 <bdi className="font-numbers">{plan.doc}</bdi>: {shortDate(plan.day)} ← {shortDate(plan.date)} — {plan.items.map((i) => `${toEnglishDigits(i.code)} ${i.qty}`).join("، ")}
        </p>
      )}
      {lines.length > 0 && <Lines lines={lines} />}
      {plan && withDay && !lines.length && phase !== "check" && <p className="text-[15px] text-gray-400">مفيش مبيعات ولا تحصيلات في اليوم ده.</p>}
      {phase === "check" && <p className="text-[15px] font-bold text-brandOrange">⏳ بيراجع المخزن والدفعات والخزن…</p>}
      {check?.problems.map((p, i) => <Red key={i}>⛔ {p}</Red>)}
      {phase === "ready" && !!check?.needDay.length && (
        <Red id="need-day">
          ⛔ فيه مبيعات في نفس اليوم اتباعت من التحميل ده: {check.needDay.map((x) => toEnglishDigits(x)).join("، ")}.{" "}
          {withDay ? "وهي مش هتتنقل للسبب اللي جنبها، فالتحميل مينفعش يتنقل من غيرها." : "التحميل مينفعش يتنقل من غيرها — علّم «انقل معاه مبيعات وتحصيلات اليوم ده» فوق."}
        </Red>
      )}
      {phase === "ready" && heldBad && <Red>⛔ فيه فاتورة اتباعت من التحميل ومش هتعرف تتلغي وترجع (السبب جنبها)، فالتحميل مش هيتنقل</Red>}
      {phase === "ready" && !!check?.blocked.length && <Red>⛔ فيه فواتير المخزن مش هيكفيها في اليوم الجديد، فالتحميل مش هيتنقل</Red>}
      {phase === "ready" && lines.some((l) => l.state === "blocked") && !heldBad && !check?.needDay.length && !check?.blocked.length && !check?.problems.length && <p className="text-[15px] font-bold text-statusAmber">⚠️ اللي عليه ⛔ هيفضل في يومه، والباقي هيتنقل.</p>}
      {phase === "ready" && manual.length > 0 && (
        <div data-manual className="flex flex-col gap-1 rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-2 text-[15px] font-bold text-statusRed">
          <span>⚠️ مستندات اتعملت يدوي في ERPNext (مش من البرنامج): {manual.join("، ")}</span>
          <Tick id="manual" on={okManual} onChange={setOkManual}>أيوه، موافق إنها تتلغي وتتعمل من جديد بالتاريخ الجديد</Tick>
        </div>
      )}
      {phase === "ready" && check?.crossMonth && <Cross on={cross} onChange={setCross} />}
      {error && <Red id="error">⛔ {error}</Red>}
      {phase === "ready" && date && (
        <button type="button" data-go disabled={!canGo} onClick={() => void go()} className={`${btn} bg-green-700 text-white`}>
          ✅ تأكيد: انقل التحميل{good.length > heldCount ? ` ومعاه ${good.length - heldCount} عملية` : " لوحده"} لـ {shortDate(date)}
        </button>
      )}
      {phase === "run" && <p className="text-[15px] font-bold text-brandOrange">{step} ماتقفلش الصفحة</p>}
      {phase === "stopped" && job.current && (
        <div className="flex flex-wrap gap-2">
          <button type="button" data-continue onClick={() => void go()} className={`${btn} bg-brandOrange text-black`}>▶️ كمّل</button>
          {!job.current.back && (job.current.phase === "off" || job.current.phase === "swap") && <button type="button" data-drop onClick={() => void go(true)} className={`${btn} border border-statusRed/60 text-statusRed`}>↩️ الغي النقل ورجّع كل حاجة</button>}
        </div>
      )}
      {phase === "done" && job.current && (
        <>
          {job.current.status === "dropped" ? (
            <Red id="dropped">↩️ التحميل ماتنقلش، وكل حاجة رجعت زي ما كانت{job.current.note ? `: ${job.current.note}` : ""}</Red>
          ) : (
            <p data-result className="rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[16px] font-bold text-statusGreen">✅ التحميل اتنقل لـ {shortDate(job.current.date)} ({job.current.newDoc}){doneCount ? ` ومعاه ${doneCount} عملية` : ""}</p>
          )}
          {failed > 0 && <Red id="failed">⚠️ {failed} فضلوا في يومهم (السبب جنبهم) — تقدر تنقلهم من صفحة المندوب</Red>}
          {job.current.status === "done" && job.current.note && <Red id="note">{job.current.note}</Red>}
          <button type="button" onClick={() => onClose(true)} className={`${btn} border border-cardBorder text-gray-200`}>تمام</button>
        </>
      )}
    </Shell>
  );
}
