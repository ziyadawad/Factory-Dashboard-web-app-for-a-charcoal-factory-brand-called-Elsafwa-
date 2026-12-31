"use client";

// 📲 جروب الواتساب لكل نوع فاتورة مصنع (الأدمن بس) - the WhatsApp group of each kind of factory invoice (admins only)
import { useState } from "react";
import useSWR from "swr";
import { WA_TARGETS, type WaGroupsSettings, type WaTarget } from "@/lib/factory-wa-types";
import { card, errorText, field, getJson, postJson } from "./ui";

const API = "/api/control/wa-groups";
const AGENT = {
  on: ["✅ برنامج الواتساب متوصل وبيبعت صور", "text-statusGreen"],
  off: ["📴 برنامج إرسال الفواتير على كمبيوتر الـ IT مقفول أو الواتساب مفصول — الفواتير بتستناه 48 ساعة", "text-statusAmber"],
  old: ["⚠️ البرنامج القديم شغال بس مبيعرفش يبعت صور: الفواتير مستنية «برنامج إرسال الفواتير» على كمبيوتر الـ IT", "text-statusAmber"],
} as const;
export default function InvoiceGroups() {
  const { data, error, mutate } = useSWR<WaGroupsSettings>(API, getJson, { revalidateOnFocus: false });
  const [busy, setBusy] = useState<WaTarget | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (target: WaTarget, groupId: string) => {
    setBusy(target);
    setNote(null);
    try {
      await postJson(API, { target, groupId: groupId || null });
      await mutate();
      setNote({ ok: true, text: "✅ اتحفظ — من أول فاتورة جاية" });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-invoice-groups className={`${card} flex flex-col gap-3 self-start p-4`}>
      <h2 className="text-[18px] font-extrabold text-white">📲 فواتير المصنع على الواتساب</h2>
      <p className="text-[14px] text-gray-400">كل فاتورة بتتحفظ من تطبيق المصنع صورتها بتتبعت لجروبها على طول، ولو اتلغت بتتبعت رسالة إلغاء.</p>
      {!data ? (
        <p className={error ? "font-bold text-statusRed" : "text-gray-400"}>{error ? errorText(error) : "⏳ بيقرا الجروبات…"}</p>
      ) : (
        <>
          <p data-wa-agent={data.agent} className={`text-[14px] font-bold ${AGENT[data.agent][1]}`}>{AGENT[data.agent][0]}</p>
          {WA_TARGETS.map((t) => (
            <label key={t.id} className="flex flex-col gap-1.5 text-[15px] font-bold text-gray-200">
              {t.title}
              <select data-group={t.id} value={data.groups[t.id]?.id ?? ""} disabled={busy !== null} onChange={(e) => save(t.id, e.target.value)} className={`${field} w-full disabled:opacity-50`}>
                <option value="">🚫 متبعتش</option>
                {data.groups[t.id] && !data.list.some((g) => g.id === data.groups[t.id]!.id) && <option value={data.groups[t.id]!.id}>{data.groups[t.id]!.name}</option>}
                {data.list.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          ))}
        </>
      )}
      {note && <p role="status" className={`text-[14px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.text}</p>}
    </section>
  );
}
