"use client";

// ➕ موظف جديد / ✏️ تعديل: السيرفر بيفحص كل حاجة تاني - new employee / edit: the server checks everything again
import { useMemo, useState, type ReactNode } from "react";
import { cairoToday } from "@/lib/cairo-day";
import { EMPLOYEE_PHOTO_API, EMPLOYEES_API, readNationalId, type EmployeeForm as Form, type EmployeeProfile, type RosterPayload } from "@/lib/employees-types";
import { toEnglishDigits } from "@/lib/format";
import { HR_SECTIONS } from "@/lib/hr-daily-types";
import { sectionLabel } from "@/lib/hr-sections";
import { useViewer } from "@/lib/share-context";
import { btnMain, btnPlain, errorText, field, Modal, postJson } from "../control/ui";
import { shrink, upload } from "./upload";

const Label = ({ text, children, wide = false }: { text: string; children: ReactNode; wide?: boolean }) => (
  <label className={`flex min-w-0 flex-col gap-1 text-[14px] font-bold text-gray-300 ${wide ? "min-[640px]:col-span-2" : ""}`}>{text}{children}</label>
);
export function SectionOptions() {
  return (["h1", "h2"] as const).map((r) => (
    <optgroup key={r} label={r === "h1" ? "مصنع الإنتاج" : "مصنع التعبئة"}>
      {HR_SECTIONS.filter((s) => s.report === r).map((s) => <option key={s.id} value={s.id}>{sectionLabel(s.id)}</option>)}
    </optgroup>
  ));
}

export default function EmployeeForm({ roster, edit, onClose, onDone }: { roster: RosterPayload; edit: EmployeeProfile | null; onClose: () => void; onDone: (id: string, note: string) => void }) {
  const viewer = useViewer();
  const [f, setF] = useState<Form>(() => ({
    name: edit?.name ?? "", title: edit?.title ?? "", section: edit?.section ?? "", joined: edit?.joined ?? cairoToday(),
    pay: edit?.salary?.kind === "daily" ? "daily" : "monthly", amount: edit?.salary?.amount ? String(edit.salary.amount) : "",
    phone: edit?.private?.phone ?? "", nationalId: edit?.private?.nationalId ?? "", birth: edit?.private?.birth ?? "", gender: (edit?.private?.gender as Form["gender"]) ?? "", code: edit?.code ?? "",
  }));
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const digits = (s: string) => toEnglishDigits(s).replace(/\D/g, "");
  const fromId = useMemo(() => readNationalId(f.nationalId), [f.nationalId]);
  const code = f.code.replace(/^0+(?=\d)/, "");
  const taken = code ? roster.people.find((p) => p.id !== edit?.id && p.code?.replace(/^0+(?=\d)/, "") === code) : undefined;
  const showPrivate = !edit || !!edit.private;
  const showSalary = !edit || !!edit.salary;
  const save = async () => {
    if (busy || taken) return;
    setBusy(true);
    setError(null);
    try {
      const form = fromId ? { ...f, ...fromId } : f;
      const done = await postJson<{ id: string; summary: string }>(EMPLOYEES_API, { action: edit ? "edit" : "create", id: edit?.id, form });
      let note = `✅ ${done.summary}`;
      if (photo) {
        // الموظف اتسجل خلاص: مشكلة في الصورة متخليش حد يسجله تاني - the employee is saved: a photo problem must not cause a second save
        try {
          const data = new FormData();
          data.set("id", done.id);
          data.set("file", await shrink(photo, 900));
          await upload(EMPLOYEE_PHOTO_API, data);
        } catch (e) {
          note += ` — ⚠️ الصورة ما اترفعتش: ${errorText(e)}`;
        }
      }
      onDone(done.id, note);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={edit ? `✏️ تعديل ${edit.name}` : "➕ موظف جديد"} onClose={() => !busy && onClose()} wide>
      <form data-emp-form className="grid gap-3 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-4" onSubmit={(e) => (e.preventDefault(), void save())}>
        <Label text="الاسم كامل" wide><input required value={f.name} onChange={(e) => set({ name: e.target.value })} className={field} maxLength={100} /></Label>
        <Label text="الوظيفة">
          <select required value={f.title} onChange={(e) => set({ title: e.target.value })} className={field}>
            <option value="">اختار…</option>
            {Array.from(new Set([...(f.title ? [f.title] : []), ...roster.titles])).map((t) => <option key={t}>{t}</option>)}
          </select>
        </Label>
        <Label text="المصنع والقسم">
          <select required value={f.section} onChange={(e) => set({ section: e.target.value })} className={field}><option value="">اختار…</option><SectionOptions /></select>
        </Label>
        <Label text="كود البصمة">
          <input inputMode="numeric" value={f.code} onChange={(e) => set({ code: digits(e.target.value) })} className={`${field} ${taken ? "border-statusRed" : ""}`} maxLength={9} />
        </Label>
        <Label text="تاريخ التعيين"><input required type="date" value={f.joined} onChange={(e) => set({ joined: e.target.value })} className={field} /></Label>
        {showSalary && (
          <>
            <Label text="نوع المرتب">
              <select value={f.pay} disabled={edit?.salary?.fromStructure} onChange={(e) => set({ pay: e.target.value as Form["pay"] })} className={field}><option value="monthly">مرتب شهري</option><option value="daily">يومية</option></select>
            </Label>
            <Label text={f.pay === "daily" ? "اليومية (ج.م)" : "المرتب الأساسي (ج.م)"}>
              <input inputMode="decimal" disabled={edit?.salary?.fromStructure} value={f.amount} onChange={(e) => set({ amount: toEnglishDigits(e.target.value).replace(/[^\d.]/g, "") })} className={field} />
            </Label>
          </>
        )}
        {showPrivate && (
          <>
            <Label text="الموبايل"><input dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: toEnglishDigits(e.target.value) })} className={field} maxLength={16} /></Label>
            <Label text="الرقم القومي"><input dir="ltr" inputMode="numeric" value={f.nationalId} onChange={(e) => set({ nationalId: digits(e.target.value) })} className={field} maxLength={14} /></Label>
            <Label text="تاريخ الميلاد"><input required type="date" disabled={!!fromId} value={fromId?.birth ?? f.birth} onChange={(e) => set({ birth: e.target.value })} className={field} /></Label>
            <Label text="النوع">
              <select required disabled={!!fromId} value={fromId?.gender ?? f.gender} onChange={(e) => set({ gender: e.target.value as Form["gender"] })} className={field}><option value="">اختار…</option><option value="Male">ذكر</option><option value="Female">أنثى</option></select>
            </Label>
          </>
        )}
        <Label text="الصورة" wide><input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className={`${field} text-[14px]`} /></Label>
        <div className="col-span-full flex flex-col gap-2 text-[14px] font-bold">
          {taken && <p role="alert" className="text-statusRed">⚠️ كود البصمة ده مستخدم مع {taken.name}{taken.active ? "" : " (ساب الشغل)"}</p>}
          {!f.code && <p className="text-brandYellow">من غير كود بصمة، الموظف هيظهر غايب كل يوم لحد ما تكتب الكود.</p>}
          {f.nationalId && fromId && <p className="text-gray-400">تاريخ الميلاد والنوع من الرقم القومي.</p>}
          {edit?.salary?.fromStructure && <p className="text-gray-400">المرتب ده من «هيكل المرتب» في ERPNext وبيتعدل من هناك.</p>}
          {!edit && !viewer.admin && <p className="text-gray-400">الموظف بيتسجل في ERPNext على طول.</p>}
          {error && <p role="alert" className="text-[16px] text-statusRed">⚠️ {error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !!taken} className={`${btnMain} min-h-[48px] flex-1 text-[17px]`}>{busy ? "⏳ بيحفظ…" : edit ? "💾 احفظ التعديل" : "➕ سجّل الموظف"}</button>
            <button type="button" disabled={busy} onClick={onClose} className={btnPlain}>إلغاء</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
