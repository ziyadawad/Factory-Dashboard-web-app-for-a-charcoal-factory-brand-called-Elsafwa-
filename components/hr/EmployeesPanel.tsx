"use client";

// 👥 الموظفين والأقسام: عمود لكل قسم. السحب (كمبيوتر) أو «نقل لقسم» من ملف الموظف (موبايل) - one column per section; drag, or move from the profile
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { EMPLOYEES_API, docTitle, type RosterPayload, type RosterPerson } from "@/lib/employees-types";
import { HR_SECTIONS, clock } from "@/lib/hr-daily-types";
import { sectionLabel } from "@/lib/hr-sections";
import { normalizeSearch } from "./search";
import { Avatar, btnGreen, btnPlain, errorText, field, postJson } from "../control/ui";
import { moveWarning, photoSrc } from "./EmployeeProfile";

const NONE = "none";
export default function EmployeesPanel({ data, error, onRefresh, onOpen, onNew, onClose }: { data: RosterPayload | undefined; error: unknown; onRefresh: () => Promise<unknown>; onOpen: (id: string) => void; onNew: () => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [view, setView] = useState<"active" | "missing" | "left">("active");
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const people = useMemo(() => {
    const want = normalizeSearch(text);
    return (data?.people ?? []).filter((p) => (view === "left" ? !p.active : p.active && (view === "active" || !!p.missing?.length)) && (!want || normalizeSearch(`${p.name} ${p.title} ${p.code ?? ""}`).includes(want)));
  }, [data, text, view]);
  const move = async (person: RosterPerson, section: string) => {
    if (busy || (person.section === section && person.pinned) || !window.confirm(moveWarning(person.name, section))) return;
    setBusy("move");
    setMsg(null);
    try {
      const done = await postJson<{ summary: string }>(EMPLOYEES_API, { action: "move", id: person.id, section });
      setMsg({ ok: true, text: `✅ ${done.summary}` });
      await onRefresh();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };
  const loose = (data?.people ?? []).filter((p) => p.active && p.section && !p.pinned);
  const pinAll = async () => {
    if (busy || !window.confirm(`تثبّت القسم الحالي لـ ${loose.length} موظف على ملفاتهم في ERPNext؟\n\nبعدها القسم في صفحة الحضور والورق هيبقى واحد للكل. اللي قسمه في الورق غير كارته في صفحة الحضور هيتنقل لقسم الورق.`)) return;
    setMsg(null);
    try {
      for (let i = 0; i < loose.length; i += 8) {
        setBusy(`${i} / ${loose.length}`);
        await postJson(EMPLOYEES_API, { action: "pin", items: loose.slice(i, i + 8).map((p) => ({ id: p.id, section: p.section })) });
      }
      setMsg({ ok: true, text: "✅ الأقسام اتثبتت في ERPNext" });
    } catch (e) {
      setMsg({ ok: false, text: `${errorText(e)} — اللي اتثبت اتثبت، ودوس تاني تكمل الباقي` });
    } finally {
      setBusy(null);
      await onRefresh();
    }
  };
  const chip = (p: RosterPerson) => (
    <button
      key={p.id}
      type="button"
      data-emp={p.id}
      draggable={!!data?.canEdit && p.active && !busy}
      onDragStart={(e) => (e.dataTransfer.setData("text/plain", p.id), (e.dataTransfer.effectAllowed = "move"))}
      onClick={() => onOpen(p.id)}
      className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-cardBorder bg-background/60 px-2 py-1.5 text-start hover:border-brandOrange max-[1023px]:min-h-[52px]"
    >
      <Avatar src={photoSrc(p.id, p.photo)} name={p.name} size={34} />
      <span className="min-w-0 flex-1">
        <span className="block truncate min-[1024px]:max-[1599px]:whitespace-normal text-[15px] font-bold text-white" title={p.name}>{p.name}</span>
        <span className="block truncate min-[1024px]:max-[1599px]:whitespace-normal text-[12px] text-gray-400">
          {p.title || "—"}{p.code ? ` · كود ${p.code}` : " · من غير كود"}{p.today ? ` · ${clock(p.today)}` : ""}
        </span>
        {view === "missing" && <span className="block text-[12px] font-bold text-statusRed">ناقص: {p.missing!.map(docTitle).join("، ")}</span>}
      </span>
      {view === "active" && !!p.missing?.length && <span className="shrink-0 rounded-full bg-statusRed/15 px-1.5 text-[12px] font-bold text-statusRed" title={`ملفات ناقصة: ${p.missing.map(docTitle).join("، ")}`}>📁 {p.missing.length}</span>}
    </button>
  );
  const columns = [...HR_SECTIONS.map((s) => ({ id: s.id, title: sectionLabel(s.id), color: s.color })), { id: NONE, title: "من غير قسم", color: "#EF4444" }];
  const views = [["active", "الشغالين"], ...(data?.canFiles ? [["missing", "ملفات ناقصة"]] : []), ["left", "سابوا الشغل"]] as [typeof view, string][];
  return createPortal(
    <div data-employees className="m-keep fixed inset-0 below-hdr z-[90] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="الموظفين والأقسام">
      <div className="flex shrink-0 flex-col gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">👥 الموظفين والأقسام</h3>
          {data?.canEdit && <button type="button" onClick={onNew} className={btnGreen}>➕ موظف جديد</button>}
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="🔍 اسم / وظيفة / كود" className={`${field} w-[240px] max-[639px]:w-full`} />
          {views.map(([v, title]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`${btnPlain} ${view === v ? "!border-brandOrange !text-brandOrange" : ""}`}>{title}</button>)}
          {data?.canEdit && loose.length > 0 && <button type="button" disabled={!!busy} onClick={pinAll} className={btnPlain}>{busy && busy !== "move" ? `⏳ ${busy}` : `📌 ثبّت أقسام الكل في ERPNext (${loose.length})`}</button>}
          {data?.canEdit && <span className="text-[13px] text-gray-400 max-[1023px]:hidden">اسحب الموظف على القسم، أو دوس عليه وانقله من ملفه</span>}
        </div>
        {msg && <p role="status" className={`text-[15px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.ok ? "" : "⚠️ "}{msg.text}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!data ? (
          <p className={`py-16 text-center text-[17px] font-bold ${error ? "text-statusRed" : "text-gray-300"}`}>{error ? `⚠️ ${errorText(error)}` : "⏳ بيقرا الموظفين من ERPNext…"}</p>
        ) : view === "left" ? (
          <div className="grid gap-1.5 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-4">{people.map(chip)}</div>
        ) : (
          <div className="gap-3 min-[640px]:columns-2 min-[1024px]:columns-4 min-[1600px]:columns-5">
            {columns.map((c) => {
              const mine = people.filter((p) => (p.section ?? NONE) === c.id);
              if (!mine.length && (c.id === NONE || text || view === "missing")) return null;
              const drop = data.canEdit && c.id !== NONE;
              return (
                <section
                  key={c.id}
                  data-section={c.id}
                  onDragOver={drop ? (e) => (e.preventDefault(), setOver(c.id)) : undefined}
                  onDragLeave={drop ? () => setOver((x) => (x === c.id ? null : x)) : undefined}
                  onDrop={drop ? (e) => {
                    e.preventDefault();
                    setOver(null);
                    const person = data.people.find((p) => p.id === e.dataTransfer.getData("text/plain"));
                    if (person) void move(person, c.id);
                  } : undefined}
                  className={`mb-3 flex min-w-0 break-inside-avoid flex-col gap-1.5 rounded-2xl border bg-card p-2.5 ${over === c.id ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder"}`}
                >
                  <h4 className="flex items-center gap-2 text-[16px] font-extrabold text-white"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} />{c.title}<span className="ms-auto font-numbers text-brandOrange">{mine.length}</span></h4>
                  {mine.map(chip)}
                  {!mine.length && <p className="py-2 text-center text-[13px] text-gray-500">فاضي</p>}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
