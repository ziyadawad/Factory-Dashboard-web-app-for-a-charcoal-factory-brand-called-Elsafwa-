"use client";

// ⚙️ الملفات المطلوبة من موظف (أو من القسم كله): علامة على كل ورقة + ورقة باسم مكتوب - the papers a person (or a whole section) needs:
// a tick per paper + a typed one
import { useState } from "react";
import { DOC_TYPES, docKey, docName, EMPLOYEES_API, uniqueDocs } from "@/lib/employees-types";
import { btnMain, btnPlain, errorText, field, Modal, postJson } from "../control/ui";

const USUAL = DOC_TYPES.filter((d) => d.id !== "other").map((d) => d.id as string);
export interface DocsTarget {
  title: string;
  id?: string; // موظف - a person
  section?: string; // أو قسم - or a section
  docs: string[];
  own: boolean; // ليه قايمة لوحده - has their own list
}
export default function RequiredDocs({ target, onClose, onDone }: { target: DocsTarget; onClose: () => void; onDone: (summary: string) => void }) {
  const [on, setOn] = useState(target.docs);
  const [all, setAll] = useState(() => uniqueDocs([...USUAL, ...target.docs]));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const key = docKey(text);
    if (!key) return;
    const list = uniqueDocs([...all, key]);
    const same = list.length === all.length ? all.find((x) => uniqueDocs([x, key]).length === 1)! : key;
    setAll(list);
    setOn((o) => (o.includes(same) ? o : [...o, same]));
    setText("");
  };
  const save = async (docs: string[] | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const done = await postJson<{ summary: string }>(EMPLOYEES_API, { action: "docs", ...(target.section ? { section: target.section } : { id: target.id }), docs });
      onDone(done.summary);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={`⚙️ الملفات المطلوبة — ${target.title}`} onClose={onClose}>
      <div data-docs-list className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          {all.map((key) => (
            <label key={key} data-doc={key} className={`flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-[16px] font-bold ${on.includes(key) ? "border-brandOrange bg-brandOrange/10 text-white" : "border-cardBorder text-gray-400"}`}>
              <input type="checkbox" checked={on.includes(key)} onChange={() => setOn((o) => (o.includes(key) ? o.filter((x) => x !== key) : [...o, key]))} className="h-5 w-5 shrink-0 accent-brandOrange" />
              <span className="min-w-0 break-words">{docName(key)}</span>
            </label>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), add())}>
          <input value={text} maxLength={40} onChange={(e) => setText(e.target.value)} placeholder="ملف تاني…" aria-label="اسم ملف تاني" className={`${field} flex-1`} />
          <button type="submit" disabled={!text.trim()} className={btnPlain}>➕ ضيف</button>
        </form>
        {error && <p role="status" className="text-[15px] font-bold text-statusRed">⚠️ {error}</p>}
        <div className="flex gap-2">
          <button type="button" data-docs-save disabled={busy} onClick={() => void save(all.filter((k) => on.includes(k)))} className={`${btnMain} flex-1`}>{busy ? "⏳" : "💾 احفظ"}</button>
          {target.own && <button type="button" data-docs-reset disabled={busy} onClick={() => void save(null)} className={btnPlain}>↩️ زي القسم</button>}
        </div>
      </div>
    </Modal>
  );
}
