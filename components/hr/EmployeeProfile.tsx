"use client";

// 👤 ملف الموظف: صورته، شغله، بصمات النهارده وملخص الشهر — لايف من ERPNext - the employee's profile, live from ERPNext
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { cairoToday } from "@/lib/cairo-day";
import { EMPLOYEE_PHOTO_API, EMPLOYEES_API, type EmployeeProfile as Profile, type RosterPayload } from "@/lib/employees-types";
import { formatNumber } from "@/lib/format";
import { clock } from "@/lib/hr-daily-types";
import { sectionLabel } from "@/lib/hr-sections";
import { Avatar, btnGreen, btnMain, btnPlain, btnRed, card, errorText, field, getJson, Modal, postJson } from "../control/ui";
import EmployeeFiles from "./EmployeeFiles";
import RequiredDocs from "./RequiredDocs";
import EmployeeForm, { SectionOptions } from "./EmployeeForm";

export const photoSrc = (id: string, version: string | null) => (version ? `${EMPLOYEE_PHOTO_API}?id=${encodeURIComponent(id)}&v=${version}` : null);
export const moveWarning = (name: string, section: string) => `نقل «${name}» لقسم «${sectionLabel(section)}»؟\n\nالنقل بيتسجل على الموظف في ERPNext، وبيغيّر مكانه في صفحة الحضور وورق الـ HR. ولو ملوش مرتب متسجل، النقل من / إلى عمال اليومية بيغيّر طريقة حسابه.`;

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0 rounded-xl bg-background/60 px-3 py-2">
    <p className="text-[13px] font-bold text-gray-400">{label}</p>
    <p className="break-words text-[17px] font-bold text-white">{children || "—"}</p>
  </div>
);

export default function EmployeeProfile({ id, roster, onClose, onChanged }: { id: string; roster: RosterPayload | undefined; onClose: () => void; onChanged: () => void }) {
  const { data: p, error, mutate } = useSWR<Profile>(`${EMPLOYEES_API}?id=${encodeURIComponent(id)}`, getJson, { revalidateOnFocus: false });
  const [edit, setEdit] = useState(false);
  const [docs, setDocs] = useState(false);
  const person = roster?.people.find((x) => x.id === id);
  const [moving, setMoving] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [lastDay, setLastDay] = useState(cairoToday);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const done = await postJson<{ summary: string }>(EMPLOYEES_API, { id, ...body });
      setMsg({ ok: true, text: `✅ ${done.summary}` });
      setLeaving(false);
      setMoving("");
      await mutate();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  if (edit && p && roster)
    return <EmployeeForm roster={roster} edit={p} onClose={() => setEdit(false)} onDone={(_, note) => (setEdit(false), setMsg({ ok: true, text: note }), void mutate(), onChanged())} />;
  return (
    <Modal title="👤 ملف الموظف" onClose={onClose} wide>
      {!p ? (
        <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? `⚠️ ${errorText(error)}` : "جاري التحميل…"}</p>
      ) : (
        <div data-emp-profile={p.id} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar src={photoSrc(p.id, p.photo)} name={p.name} size={96} />
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-[24px] font-extrabold leading-[1.5] text-white">{p.name}</h3>
              <p className="text-[17px] text-gray-300">{[p.title, p.section && sectionLabel(p.section)].filter(Boolean).join(" · ") || "—"}</p>
              {!p.active && <p className="font-bold text-statusRed">⛔ ساب الشغل{p.leftOn ? ` — آخر يوم ${p.leftOn}` : ""}</p>}
            </div>
            {p.canEdit && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || !roster} onClick={() => setEdit(true)} className={btnMain}>✏️ تعديل</button>
                {p.active ? <button type="button" disabled={busy} onClick={() => setLeaving((x) => !x)} className={btnRed}>⛔ ساب الشغل</button> : <button type="button" disabled={busy} onClick={() => window.confirm(`ترجّع «${p.name}» للشغل؟`) && void act({ action: "back" })} className={btnGreen}>✅ رجّعه للشغل</button>}
              </div>
            )}
          </div>
          {msg && <p role="status" className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.ok ? "" : "⚠️ "}{msg.text}</p>}
          {leaving && (
            <div className={`${card} flex flex-wrap items-end gap-2 border-statusRed/50 p-3`}>
              <label className="flex flex-col gap-1 text-[14px] font-bold text-gray-300">آخر يوم شغل<input type="date" max={cairoToday()} value={lastDay} onChange={(e) => setLastDay(e.target.value)} className={field} /></label>
              <button type="button" disabled={busy} onClick={() => window.confirm(`تأكيد: «${p.name}» ساب الشغل، وآخر يوم ${lastDay}؟\nملفه وبصماته بيفضلوا محفوظين.`) && void act({ action: "leave", day: lastDay })} className={btnRed}>{busy ? "⏳" : "تأكيد الإيقاف"}</button>
              <p className="text-[14px] text-gray-400">بيخرج من الحضور والورق، ومفيش حاجة بتتمسح.</p>
            </div>
          )}
          {p.canEdit && p.active && (
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="نقل لقسم" value={moving} onChange={(e) => setMoving(e.target.value)} className={field}><option value="">🔀 نقل لقسم…</option><SectionOptions /></select>
              <button type="button" disabled={busy || !moving || (moving === p.section && p.pinned)} onClick={() => window.confirm(moveWarning(p.name, moving)) && void act({ action: "move", section: moving })} className={btnPlain}>انقل</button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 min-[1024px]:grid-cols-4">
            <Info label="كود البصمة">{p.code}</Info>
            <Info label="تاريخ التعيين">{p.joined}</Info>
            {p.salary && <Info label={p.salary.kind === "daily" ? "اليومية" : "المرتب"}>{p.salary.amount ? `${formatNumber(p.salary.amount)} ج.م` : "مش متسجل"}</Info>}
            <Info label="رقم الموظف"><span dir="ltr">{p.id}</span></Info>
            {p.private && (
              <>
                <Info label="الموبايل">{p.private.phone && <a dir="ltr" href={`tel:${p.private.phone}`} className="underline">{p.private.phone}</a>}</Info>
                <Info label="الرقم القومي">{p.private.nationalId}</Info>
                <Info label="تاريخ الميلاد">{p.private.birth}</Info>
              </>
            )}
          </div>
          {p.active && (
            <div className="grid gap-2 min-[640px]:grid-cols-2">
              <Info label="بصمات النهارده">{p.punches.length ? p.punches.map(clock).join(" · ") : "مفيش بصمة"}</Info>
              <Info label={`حضور الشهر${p.month ? ` (${p.month.month})` : ""}`}>
                {p.month ? <><span className="text-statusGreen">{p.month.present} حضور</span> · <span className="text-statusRed">{p.month.absent} غياب</span> · {p.month.leave} إجازة</> : "مش ظاهر في صفحة الحضور"}
                {p.month && p.month.absentDates.length > 0 && <span className="block text-[13px] font-normal text-gray-400">غياب يوم: {p.month.absentDates.map((d) => Number(d.slice(8))).join("، ")}</span>}
              </Info>
            </div>
          )}
          {p.canFiles && <EmployeeFiles id={p.id} required={p.required ?? []} onRequired={p.active && person ? () => setDocs(true) : undefined} onChanged={onChanged} />}
          {docs && person && <RequiredDocs target={{ title: p.name, id: p.id, docs: p.required ?? [], own: !!person.ownDocs }} onClose={() => setDocs(false)} onDone={(summary) => (setDocs(false), setMsg({ ok: true, text: `✅ ${summary}` }), void mutate(), onChanged())} />}
        </div>
      )}
    </Modal>
  );
}
