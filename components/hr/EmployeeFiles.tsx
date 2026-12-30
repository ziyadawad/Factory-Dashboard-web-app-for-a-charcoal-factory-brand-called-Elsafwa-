"use client";

// 📁 الملفات القانونية: خاصة في ERPNext وبتتفتح من السيرفر بس. مفيش مسح - legal files: private in ERPNext, opened through the server only. No delete
import { useRef, useState } from "react";
import useSWR from "swr";
import { cairoToday } from "@/lib/cairo-day";
import { DOC_TYPES, docName, EMPLOYEE_FILES_API, docTitle, missingDocs, type DocType, type EmployeeFile } from "@/lib/employees-types";
import { btnMain, btnPlain, errorText, field, getJson } from "../control/ui";
import { shrink, upload } from "./upload";

const soon = (day: string) => (Date.parse(day) - Date.parse(cairoToday())) / 86_400_000;

export default function EmployeeFiles({ id, required, onRequired, onChanged }: { id: string; required: string[]; onRequired?: () => void; onChanged: () => void }) {
  const { data, error, mutate } = useSWR<{ files: EmployeeFile[] }>(`${EMPLOYEE_FILES_API}?emp=${encodeURIComponent(id)}`, getJson, { revalidateOnFocus: false });
  const [type, setType] = useState<DocType>("id");
  const [note, setNote] = useState("");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const send = async (file: File | undefined) => {
    if (!file || busy) return;
    if (type === "other" && !note.trim()) return setMsg({ ok: false, text: "اكتب ده ملف إيه في الملاحظة الأول" });
    setBusy(true);
    setMsg(null);
    try {
      const form = new FormData();
      form.set("id", id);
      form.set("type", type);
      form.set("note", note);
      form.set("expires", expires);
      form.set("file", await shrink(file));
      await upload(EMPLOYEE_FILES_API, form);
      setMsg({ ok: true, text: `✅ ${docTitle(type)} اترفع` });
      setNote("");
      setExpires("");
      await mutate();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const files = data?.files ?? [];
  const missing = data ? missingDocs(required, files) : [];
  return (
    <section data-emp-files className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[18px] font-extrabold text-white">📁 الملفات القانونية</h4>
        {onRequired && <button type="button" data-docs-open onClick={onRequired} className={btnPlain}>⚙️ الملفات المطلوبة</button>}
      </div>
      {!data ? (
        <p className={error ? "text-statusRed" : "text-gray-400"}>{error ? `⚠️ ${errorText(error)}` : "جاري التحميل…"}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" aria-label="المطلوب">
            {required.map((key) => {
              const off = missing.includes(key);
              const known = DOC_TYPES.find((d) => d.id === key)?.id;
              return (
                <button key={key} type="button" onClick={() => (setType(known ?? "other"), setNote(known ? "" : key))} className={`rounded-full border px-3 py-1 text-[14px] font-bold max-[1023px]:min-h-[44px] ${off ? "border-statusRed/60 bg-statusRed/10 text-statusRed" : "border-statusGreen/50 bg-statusGreen/10 text-statusGreen"}`}>
                  {off ? "✕" : "✓"} {docName(key)}
                </button>
              );
            })}
          </div>
          {files.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {files.map((f) => {
                const left = f.expires ? soon(f.expires) : null;
                return (
                  <li key={f.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-cardBorder bg-background/50 px-3 py-2 text-[15px]">
                    <span className="font-bold text-white">{f.image ? "🖼️" : "📄"} {docTitle(f.type)}</span>
                    {f.note && <span className="min-w-0 break-words text-gray-300">{f.note}</span>}
                    {f.expires && <span className={`text-[13px] font-bold ${left! < 0 ? "text-statusRed" : left! <= 30 ? "text-brandYellow" : "text-gray-400"}`}>{left! < 0 ? "انتهت" : "تنتهي"} {f.expires}</span>}
                    <span className="ms-auto flex gap-1.5">
                      <a href={`${EMPLOYEE_FILES_API}?id=${encodeURIComponent(f.id)}`} target="_blank" rel="noreferrer" className={btnPlain}>👁️ افتح</a>
                      <a href={`${EMPLOYEE_FILES_API}?id=${encodeURIComponent(f.id)}&download`} className={btnPlain}>⬇️ تحميل</a>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <div className="grid gap-2 rounded-xl border border-cardBorder p-3 min-[640px]:grid-cols-3">
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-300">النوع
          <select value={type} onChange={(e) => setType(e.target.value as DocType)} className={field}>{DOC_TYPES.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-300">ملاحظة<input value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} className={field} /></label>
        <label className="flex flex-col gap-1 text-[13px] font-bold text-gray-300">تاريخ الانتهاء (لو ليه)<input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className={field} /></label>
        <div className="flex gap-2 min-[640px]:col-span-3">
          <button type="button" disabled={busy} onClick={() => pick.current?.click()} className={`${btnMain} flex-1`}>{busy ? "⏳ بيترفع…" : "📎 ارفع PDF أو صورة"}</button>
          <button type="button" disabled={busy} onClick={() => camera.current?.click()} className={`${btnPlain} min-[1024px]:hidden`}>📷 صوّر</button>
        </div>
        <input ref={pick} data-file-pick type="file" accept="application/pdf,image/*" hidden onChange={(e) => (void send(e.target.files?.[0]), (e.target.value = ""))} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (void send(e.target.files?.[0]), (e.target.value = ""))} />
      </div>
      {msg && <p role="status" className={`text-[15px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.ok ? "" : "⚠️ "}{msg.text}</p>}
    </section>
  );
}
