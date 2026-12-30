"use client";

// 🗓️ التقارير اليومية (الأدمن بس): بلاطة بعرض الصفحة بتفتح القايمة. كل صف تقرير بيتبعت PDF كل يوم في ساعته لجروب الواتساب بتاعه
// The daily reports (admins only): a full-width tile opening the list. Each row is a report sent as a PDF every day at its time to its WhatsApp group
import { useRef, useState } from "react";
import useSWR from "swr";
import { Pencil, Trash2 } from "lucide-react";
import { DAILY_API, DAILY_CATALOG, dailyDef, fileNameOf, FILE_TOKENS, type DailyInput, type DailyPayload, type DailyRow } from "@/lib/daily-reports-types";
import type { ReportEmployee } from "@/lib/hr-report-types";
import type { WaGroupsResponse } from "@/lib/types";
import { usePolling } from "@/lib/usePolling";
import { btnGreen, btnMain, btnPlain, btnRed, errorText, field, getJson, Modal, postJson } from "../control/ui";
import { normalizeSearch } from "../hr/search";

const clock = (hhmm: string) => `${Number(hhmm.slice(0, 2)) % 12 || 12}:${hhmm.slice(3)} ${Number(hhmm.slice(0, 2)) < 12 ? "ص" : "م"}`;
const stamp = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

export default function DailyReports({ active }: { active: boolean }) {
  const [open, setOpen] = useState(false);
  const { data, error, mutate } = usePolling<DailyPayload>(DAILY_API, getJson, 20_000, active, { keepPreviousData: true });
  const [form, setForm] = useState<{ row: DailyRow | null } | null>(null);
  const rows = data?.rows ?? [];
  const on = rows.filter((r) => r.on).length;
  return (
    <section data-daily-reports className="rounded-2xl border-2 border-brandOrange/60 bg-brandOrange/10">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-[96px] w-full items-center gap-3 rounded-2xl p-4 text-start hover:bg-brandOrange/10">
        <span className="text-[40px] leading-none" aria-hidden>🗓️</span>
        <span className="min-w-0 flex-1">
          <b className="block text-[21px] font-extrabold text-white">التقارير اليومية</b>
          <span className="block text-[15px] font-bold text-gray-300">{!data ? (error ? errorText(error) : "…") : rows.length ? <><span className="font-numbers">{on}</span> شغال من <span className="font-numbers">{rows.length}</span> — بيتبعتوا واتساب كل يوم لوحدهم</> : "لسه فاضية — ضيف تقرير يتبعت واتساب كل يوم لوحده"}</span>
        </span>
        <span className="text-[20px] text-brandOrange" aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-brandOrange/30 p-3">
          {data && data.agent !== "on" && (
            <p data-daily-agent={data.agent} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
              {data.agent === "old" ? "⚠️ برنامج الواتساب على كمبيوتر الـ IT بيبعت كلام بس ومحتاج تحديث صغير عشان يبعت ملفات. تقدر تظبط التقارير من دلوقتي، والإرسال هيبدأ بعد التحديث." : "⚠️ برنامج الواتساب على كمبيوتر الـ IT مش متوصل دلوقتي — التقارير هتتبعت أول ما يرجع في نفس اليوم."}
            </p>
          )}
          <button type="button" data-daily-add onClick={() => setForm({ row: null })} className={`${btnMain} min-h-[48px] self-start !text-[17px] max-[639px]:w-full`}>➕ ضيف تقرير</button>
          {data && !rows.length && <p className="py-4 text-center text-[16px] font-bold text-gray-400">مفيش تقارير يومية لسه</p>}
          <ul className="flex flex-col gap-2">
            {data && rows.map((r) => <Item key={r.id} r={r} today={data.today} ready={data.agent === "on"} onEdit={() => setForm({ row: r })} onChanged={() => mutate()} />)}
          </ul>
        </div>
      )}
      {form && data && <Form row={form.row} today={data.today} onClose={() => setForm(null)} onSaved={() => (setForm(null), void mutate())} />}
    </section>
  );
}

const STATE: Record<DailyRow["state"], [string, string]> = {
  never: ["لسه متبعتش", "text-gray-400"], running: ["⏳ الـ PDF بيتعمل…", "text-sky-300"], waiting: ["⏳ مستني الواتساب", "text-sky-300"], sent: ["✅ اتبعت", "text-statusGreen"], failed: ["⚠️ ما اتبعتش", "text-statusRed"],
};
function Item({ r, today, ready, onEdit, onChanged }: { r: DailyRow; today: string; ready: boolean; onEdit: () => void; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<"delete" | "send" | null>(null);
  const def = dailyDef(r.report);
  const run = async (what: string, body: Record<string, unknown>) => {
    setBusy(what);
    setError(null);
    setAsk(null);
    try {
      await postJson(DAILY_API, { id: r.id, ...body });
    } catch (e) {
      setError(errorText(e));
    }
    await onChanged();
    setBusy(null);
  };
  const [text, tone] = STATE[r.state];
  return (
    <li data-daily-row={r.id} className={`flex flex-col gap-2 rounded-2xl border border-cardBorder bg-background/60 p-3 ${r.on ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" aria-pressed={r.on} aria-label={r.on ? "شغال — اضغط توقفه" : "واقف — اضغط تشغله"} disabled={!!busy} onClick={() => void run("…", { action: "on", on: !r.on })} className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border text-[22px] ${r.on ? "border-statusGreen/60 bg-statusGreen/10" : "border-cardBorder bg-card"}`}>{r.on ? "✅" : "⏸️"}</button>
        <div className="min-w-0 flex-1 basis-[210px]">
          <b className="block break-words text-[17px] font-extrabold text-white">{def ? `${def.icon} ${def.title}` : r.report}{r.employee && ` — ${r.employee.name}`}</b>
          <span className="block break-words text-[15px] font-bold text-gray-300">💬 {r.groupName} · ⏰ <span className="font-numbers">{clock(r.at)}</span></span>
          <span className="block break-words text-[14px] text-gray-400">📄 {fileNameOf(r.fileName, today)}</span>
          <span data-daily-state={r.state} className={`block text-[14px] font-bold ${tone}`}>{text}{r.stateAt && r.state !== "never" && <> <span dir="ltr" className="font-numbers">{stamp(r.stateAt)}</span></>}{r.error && ` — ${r.error}`}</span>
        </div>
        <div className="flex gap-2 max-[639px]:w-full">
          <button type="button" disabled={!!busy || !ready || r.state === "running"} title={ready ? undefined : "برنامج الواتساب لسه مش جاهز يبعت ملفات"} onClick={() => setAsk("send")} className={`${btnGreen} min-h-[44px] max-[639px]:flex-1`}>📤 ابعت دلوقتي</button>
          <button type="button" disabled={!!busy} onClick={onEdit} aria-label="تعديل" className={`${btnPlain} min-h-[44px] w-12`}><Pencil size={18} /></button>
          <button type="button" disabled={!!busy} onClick={() => setAsk("delete")} aria-label="مسح" className={`${btnRed} min-h-[44px] w-12`}><Trash2 size={18} /></button>
        </div>
      </div>
      {ask && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
          <span className="min-w-0 flex-1 basis-[200px]">{ask === "send" ? `تقرير النهارده هيتبعت دلوقتي لجروب «${r.groupName}». متأكد؟` : "تمسح التقرير ده من القايمة؟"}</span>
          <button type="button" onClick={() => void run(ask === "send" ? "الـ PDF بيتعمل وبيتبعت…" : "بيتمسح…", { action: ask })} className={`${ask === "send" ? btnGreen : btnRed} min-h-[44px]`}>{ask === "send" ? "📤 ابعت" : "🗑️ امسح"}</button>
          <button type="button" onClick={() => setAsk(null)} className={`${btnPlain} min-h-[44px]`}>لأ</button>
        </div>
      )}
      {busy && <p role="status" className="text-[14px] font-bold text-gray-300">⏳ {busy}</p>}
      {error && <p role="alert" className="text-[14px] font-bold text-statusRed">⚠️ {error}</p>}
    </li>
  );
}

const once = { revalidateOnFocus: false } as const;
function Form({ row, today, onClose, onSaved }: { row: DailyRow | null; today: string; onClose: () => void; onSaved: () => void }) {
  const [report, setReport] = useState(row?.report ?? "");
  const [employee, setEmployee] = useState(row?.employee ?? null);
  const [find, setFind] = useState("");
  const [groupId, setGroupId] = useState(row?.groupId ?? "");
  const [at, setAt] = useState(row?.at ?? "21:00");
  const [name, setName] = useState(row?.fileName ?? "");
  const [named, setNamed] = useState(!!row); // كتب اسم بإيده - typed a name by hand
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const groups = useSWR<WaGroupsResponse>("/api/wa/groups", getJson, once);
  const def = dailyDef(report);
  const staff = useSWR<ReportEmployee[]>(def?.staff ? "/api/hr-reports?kind=employees" : null, getJson, once);
  const want = normalizeSearch(find);
  const people = (staff.data ?? []).filter((p) => !want || normalizeSearch(`${p.name} ${p.code ?? ""}`).includes(want)).slice(0, 60);
  const depts = Array.from(new Set(DAILY_CATALOG.map((d) => d.dept)));
  const list = groups.data?.groups ?? [];
  const pick = (id: string) => {
    setReport(id);
    if (!named) setName(id ? `${dailyDef(id)!.title} {التاريخ}` : "");
  };
  const insert = (token: string) => {
    const [from, to] = [input.current?.selectionStart ?? name.length, input.current?.selectionEnd ?? name.length];
    setName(`${name.slice(0, from)}${token}${name.slice(to)}`);
    setNamed(true);
    input.current?.focus();
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    const body: DailyInput = { ...(row ? { id: row.id } : {}), report, employee: def?.staff ? employee : null, groupId, at, fileName: name };
    try {
      await postJson(DAILY_API, { action: "save", row: body });
      onSaved();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const label = "flex flex-col gap-1.5 text-[15px] font-bold text-gray-300";
  const ready = !!def && (!def.staff || !!employee) && !!groupId && !!at && !!name.trim();
  return (
    <Modal title={row ? "✏️ تعديل التقرير" : "➕ ضيف تقرير"} onClose={busy ? () => {} : onClose}>
      <form data-daily-form onSubmit={(e) => (e.preventDefault(), ready && !busy && void save())} className="flex flex-col gap-4">
        <label className={label}>التقرير
          <select value={report} onChange={(e) => pick(e.target.value)} className={`${field} w-full`}>
            <option value="">اختار…</option>
            {depts.map((d) => <optgroup key={d} label={d}>{DAILY_CATALOG.filter((x) => x.dept === d).map((x) => <option key={x.id} value={x.id}>{x.icon} {x.title}</option>)}</optgroup>)}
          </select>
        </label>
        {def?.staff && (
          <div className={label}>الموظف
            {employee ? (
              <button type="button" onClick={() => setEmployee(null)} className={`${btnPlain} min-h-[44px] !justify-start text-start`}>👤 {employee.name}<span className="ms-auto text-[13px] text-gray-400">غيّر</span></button>
            ) : (
              <>
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="🔍 اسم الموظف أو الكود" aria-label="الموظف" className={field} />
                <div className="flex max-h-[26vh] flex-col gap-1.5 overflow-y-auto">
                  {!staff.data ? <p className="py-2 text-center text-gray-400">{staff.error ? errorText(staff.error) : "⏳ بيقرا الموظفين…"}</p> : people.map((p) => <button key={p.id} type="button" onClick={() => setEmployee({ id: p.id, name: p.name })} className={`${btnPlain} !min-h-[44px] shrink-0 !justify-start text-start`}>{p.name}</button>)}
                </div>
              </>
            )}
            <span className="text-[13px] text-statusAmber">⚠️ التقرير ده فيه مرتب الموظف — اتأكد من الجروب.</span>
          </div>
        )}
        <label className={label}>جروب الواتساب
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={`${field} w-full`}>
            <option value="">{groups.data ? "اختار…" : groups.error ? errorText(groups.error) : "بيقرا الجروبات…"}</option>
            {row && !list.some((g) => g.id === row.groupId) && <option value={row.groupId}>{row.groupName}</option>}
            {list.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label className={label}>الساعة كل يوم
          <input type="time" value={at} onChange={(e) => setAt(e.target.value.slice(0, 5))} className={`${field} w-full font-numbers !text-[20px]`} />
        </label>
        <div className={label}>
          <label htmlFor="daily-file">اسم الملف</label>
          <input id="daily-file" ref={input} value={name} maxLength={100} onChange={(e) => (setName(e.target.value), setNamed(true))} className={`${field} w-full`} />
          <div className="flex flex-wrap gap-2">{FILE_TOKENS.map((t) => <button key={t} type="button" onClick={() => insert(t)} className={`${btnPlain} min-h-[44px]`}>{t}</button>)}</div>
          {name.trim() && <p data-daily-preview className="break-words rounded-xl border border-cardBorder bg-background/50 px-3 py-2 text-gray-200">📄 {fileNameOf(name, today)}</p>}
        </div>
        {error && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 font-bold text-statusRed">{error}</p>}
        <button type="submit" disabled={!ready || busy} className={`${btnMain} min-h-[50px] !text-[18px]`}>{busy ? "بيتحفظ…" : "💾 احفظ"}</button>
      </form>
    </Modal>
  );
}
