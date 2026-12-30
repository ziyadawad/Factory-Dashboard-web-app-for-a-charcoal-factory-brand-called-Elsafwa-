"use client";

// 👥 الموظفين والأقسام: عمود لكل قسم. السحب (كمبيوتر) أو «↔ نقل» على الكارت - one column per section; drag, or "move" on the card
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { EMPLOYEES_API, docName, removedText, type Removed, type RosterPayload, type RosterPerson } from "@/lib/employees-types";
import { HR_SECTIONS, clock } from "@/lib/hr-daily-types";
import { sectionLabel } from "@/lib/hr-sections";
import { normalizeSearch } from "./search";
import { Avatar, btnGreen, btnPlain, btnRed, errorText, field, Modal, postJson } from "../control/ui";
import { arabicDate, cairoToday, DateButton } from "../DatePick";
import { moveWarning, photoSrc } from "./EmployeeProfile";
import RequiredDocs, { type DocsTarget } from "./RequiredDocs";

const NONE = "none";
export default function EmployeesPanel({ data, error, onRefresh, onOpen, onNew, onClose }: { data: RosterPayload | undefined; error: unknown; onRefresh: () => Promise<unknown>; onOpen: (id: string) => void; onNew: () => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [view, setView] = useState<"active" | "missing" | "left">("active");
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<RosterPerson | null>(null);
  const [leaving, setLeaving] = useState<RosterPerson | null>(null);
  const [lastDay, setLastDay] = useState(cairoToday);
  const [docs, setDocs] = useState<DocsTarget | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const people = useMemo(() => {
    const want = normalizeSearch(text);
    return (data?.people ?? []).filter((p) => (view === "left" ? !p.active : p.active && (view === "active" || !!p.missing?.length)) && (!want || normalizeSearch(`${p.name} ${p.title} ${p.code ?? ""}`).includes(want)));
  }, [data, text, view]);
  const write = async (body: Record<string, unknown>, what: string) => {
    setBusy(what);
    setMsg(null);
    try {
      const done = await postJson<{ summary: string }>(EMPLOYEES_API, body);
      setMsg({ ok: true, text: `✅ ${done.summary}` });
      await onRefresh();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const move = async (person: RosterPerson, section: string) => {
    if (busy || (person.section === section && person.pinned) || !window.confirm(moveWarning(person.name, section))) return;
    setMoving(null);
    await write({ action: "move", id: person.id, section }, "move");
  };
  const leave = async (person: RosterPerson, day: string) => {
    if (busy || !window.confirm(`تأكيد: «${person.name}» ساب الشغل، وآخر يوم ${arabicDate(day)}؟`)) return;
    if (await write({ action: "leave", id: person.id, day }, "leave")) setLeaving(null);
  };
  // 🗑️ السيرفر بيمسح واحد واحد، واللي ما لحقوش بيكملوا في طلب تاني - the server deletes one by one; whatever didn't fit goes in another request
  const remove = async (list: RosterPerson[]) => {
    const who = list.length === 1 ? `«${list[0].name}»` : `${list.length} موظف سابوا الشغل`;
    if (busy || !list.length || !window.confirm(`🗑️ تمسح ${who}؟\n\nاللي مفيش عليه سجلات بيتمسح نهائي من ERPNext، واللي عليه حضور أو مرتبات أو ملفات بيفضل هناك ويختفي من الداشبورد بس.`)) return;
    setBusy("remove");
    setMsg(null);
    const sum: Omit<Removed, "rest"> = { deleted: 0, hidden: 0, failed: 0, reason: "" };
    try {
      let ids = list.map((p) => p.id);
      while (ids.length) {
        const r = await postJson<Removed>(EMPLOYEES_API, { action: "remove", ids });
        sum.deleted += r.deleted;
        sum.hidden += r.hidden;
        sum.failed += r.failed;
        sum.reason = r.reason || sum.reason;
        ids = r.rest.length < ids.length ? r.rest : [];
      }
      setMsg({ ok: !sum.failed, text: `${sum.failed ? "" : "✅ "}${removedText(sum)}` });
    } catch (e) {
      setMsg({ ok: false, text: `${sum.deleted + sum.hidden ? `${removedText(sum)} — ` : ""}${errorText(e)}` });
    } finally {
      await onRefresh().catch(() => undefined);
      setBusy(null);
    }
  };
  const small = `${btnPlain} !px-2 !py-1 !text-[13px]`;
  const red = `${btnRed} !px-2 !py-1 !text-[13px]`;
  const chip = (p: RosterPerson) => (
    <div
      key={p.id}
      data-emp={p.id}
      draggable={!!data?.canEdit && p.active && !busy}
      onDragStart={(e) => (e.dataTransfer.setData("text/plain", p.id), (e.dataTransfer.effectAllowed = "move"))}
      className={`flex w-full min-w-0 gap-1.5 rounded-xl border border-cardBorder bg-background/60 px-2 py-1.5 hover:border-brandOrange ${view === "left" ? "items-center" : "flex-col"}`}
    >
      <button type="button" onClick={() => onOpen(p.id)} className="flex w-full min-w-0 flex-1 items-center gap-2 text-start max-[1023px]:min-h-[44px]">
        <Avatar src={photoSrc(p.id, p.photo)} name={p.name} size={34} />
        <span className="min-w-0 flex-1">
          <span className="block truncate min-[1024px]:max-[1599px]:whitespace-normal text-[15px] font-bold text-white" title={p.name}>{p.name}</span>
          <span className="block truncate min-[1024px]:max-[1599px]:whitespace-normal text-[12px] text-gray-400">
            {p.title || "—"}{p.code ? ` · كود ${p.code}` : " · من غير كود"}{p.today ? ` · ${clock(p.today)}` : ""}
          </span>
          {view === "missing" && <span className="block text-[12px] font-bold text-statusRed">ناقص: {p.missing!.map(docName).join("، ")}</span>}
        </span>
        {view === "active" && !!p.missing?.length && <span className="shrink-0 rounded-full bg-statusRed/15 px-1.5 text-[12px] font-bold text-statusRed" title={`ملفات ناقصة: ${p.missing.map(docName).join("، ")}`}>📁 {p.missing.length}</span>}
      </button>
      {data?.canEdit && view === "active" && (
        <span className="flex gap-1.5">
          <button type="button" data-move disabled={!!busy} onClick={() => setMoving(p)} className={`${small} flex-1`}>↔ نقل</button>
          <button type="button" data-leave disabled={!!busy} onClick={() => (setLastDay(cairoToday()), setLeaving(p))} className={`${red} flex-1`}>🚪 ساب الشغل</button>
        </span>
      )}
      {data?.canEdit && view === "missing" && <button type="button" data-docs-open disabled={!!busy} onClick={() => setDocs({ title: p.name, id: p.id, docs: p.required ?? [], own: !!p.ownDocs })} className={small}>⚙️ الملفات المطلوبة</button>}
      {data?.canEdit && view === "left" && <button type="button" data-remove disabled={!!busy} onClick={() => void remove([p])} className={`${red} shrink-0`}>🗑️ امسح</button>}
    </div>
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
          {views.map(([v, title]) => <button key={v} type="button" aria-pressed={view === v} onClick={() => (setView(v), setMsg(null))} className={`${btnPlain} ${view === v ? "!border-brandOrange !text-brandOrange" : ""}`}>{title}</button>)}
          {data?.canEdit && view === "left" && people.length > 0 && <button type="button" data-remove-all disabled={!!busy} onClick={() => void remove(people)} className={btnRed}>{busy === "remove" ? "⏳ بيمسح…" : `🗑️ امسح الكل (${people.length})`}</button>}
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
              if (!mine.length && (c.id === NONE || text)) return null;
              const drop = data.canEdit && view === "active" && c.id !== NONE;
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
                  <h4 className="flex items-center gap-2 text-[16px] font-extrabold text-white"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} />{c.title}<span className="ms-auto font-numbers text-brandOrange">{mine.length}</span>
                    {view === "missing" && data.canEdit && data.sectionDocs?.[c.id] && <button type="button" data-section-docs onClick={() => setDocs({ title: `قسم ${c.title}`, section: c.id, docs: data.sectionDocs![c.id], own: false })} aria-label={`الملفات المطلوبة من قسم ${c.title}`} title="الملفات المطلوبة من القسم" className={small}>⚙️</button>}
                  </h4>
                  {mine.map(chip)}
                  {!mine.length && <p className="py-2 text-center text-[13px] text-gray-500">{view === "missing" ? "✅ مفيش ناقص" : "فاضي"}</p>}
                </section>
              );
            })}
          </div>
        )}
      </div>
      {moving && (
        <Modal title={`↔ نقل «${moving.name}»`} onClose={() => setMoving(null)}>
          <div data-move-sheet className="grid gap-2 min-[480px]:grid-cols-2">
            {HR_SECTIONS.map((s) => (
              <button key={s.id} type="button" data-to={s.id} disabled={moving.section === s.id && moving.pinned} onClick={() => void move(moving, s.id)} className={`${btnPlain} !justify-start !min-h-[48px] text-start`}><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} />{sectionLabel(s.id)}{moving.section === s.id && <span className="ms-auto text-brandOrange">●</span>}</button>
            ))}
          </div>
        </Modal>
      )}
      {leaving && (
        <Modal title={`🚪 «${leaving.name}» ساب الشغل`} onClose={() => setLeaving(null)}>
          <div data-leave-sheet className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 text-[16px] font-bold text-gray-300">آخر يوم شغل<DateButton size="lg" value={lastDay} title="آخر يوم شغل" onChange={setLastDay} /></div>
            {msg && !msg.ok && <p role="status" className="text-[15px] font-bold text-statusRed">⚠️ {msg.text}</p>}
            <button type="button" data-leave-ok disabled={!!busy} onClick={() => void leave(leaving, lastDay)} className={`${btnRed} !min-h-[52px] !text-[18px]`}>{busy ? "⏳" : "تأكيد"}</button>
          </div>
        </Modal>
      )}
      {docs && <RequiredDocs target={docs} onClose={() => setDocs(null)} onDone={(summary) => (setDocs(null), setMsg({ ok: true, text: `✅ ${summary}` }), void onRefresh())} />}
    </div>,
    document.body
  );
}
