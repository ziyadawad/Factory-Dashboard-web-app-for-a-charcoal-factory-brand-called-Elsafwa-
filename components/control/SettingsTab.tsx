"use client";

// 🛠️ الإعدادات: كل سطر من SETTINGS (lib/perms) — إعداد جديد هناك بيظهر هنا لوحده - every row of SETTINGS (lib/perms); a new one shows up here on its own
import { useState } from "react";
import type { ControlPayload } from "@/lib/control-types";
import { SETTINGS, type ControlSettings, type SettingDef } from "@/lib/perms";
import { NEW_CUSTOMERS_URL } from "../NewCustomerBell";
import RetailFill from "./RetailFill";
import SackWeights from "./SackWeights";
import { RETAIL } from "@/lib/retail";
import ViewAsSection from "./ViewAsSection";
import { btnMain, btnPlain, card, errorText, field, postJson, Toggle } from "./ui";

export default function SettingsTab({ data, onChanged }: { data: ControlPayload; onChanged: () => Promise<unknown> }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (patch: Partial<ControlSettings>) => {
    setNote(null);
    try {
      await postJson("/api/control", { action: "settings", patch });
      await onChanged();
      setNote({ ok: true, text: "✅ اتحفظ — بيظهر عند الكل مع أول فتح للصفحة" });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    }
  };
  const groups = Array.from(new Set(SETTINGS.map((s) => s.group)));
  return (
    <div className="flex flex-col gap-3">
      {note && <p role="status" className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${note.ok ? "border-statusGreen/50 text-statusGreen" : "border-statusRed/50 text-statusRed"}`}>{note.text}</p>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {groups.map((g) => (
          <section key={g} className={`${card} flex flex-col gap-2 self-start p-4`}>
            <h2 className="text-[18px] font-extrabold text-white">{g}</h2>
            {SETTINGS.filter((s) => s.group === g).map((s) => (
              <div key={s.key} className="flex flex-col gap-1">
                {s.kind === "toggle" ? (
                  <Toggle on={data.settings[s.key] as boolean} label={s.title} texts={["شغال", "مقفول"]} readOnly={!data.admin} onChange={(on) => save({ [s.key]: on })} />
                ) : (
                  <NumberRow key={String(data.settings[s.key])} def={s} value={data.settings[s.key] as number} readOnly={!data.admin} onSave={(v) => save({ [s.key]: v })} />
                )}
                <p className="px-1 text-[13px] text-gray-400">{s.hint}</p>
              </div>
            ))}
          </section>
        ))}
        <section className={`${card} flex flex-col gap-2 self-start p-4`}>
          <h2 className="text-[18px] font-extrabold text-white">✅ الموافقات</h2>
          <p className="text-[14px] text-gray-400">العملاء الجدد اللي المناديب سجلوهم بيستنوا التأكيد من صفحتهم.</p>
          <a href={NEW_CUSTOMERS_URL} className={btnPlain}>🆕 افتح العملاء الجدد</a>
        </section>
        <RetailFill />
        {RETAIL.wood.items.length > 0 && <SackWeights admin={data.admin} />}
      </div>
      {data.primary && <ViewAsSection users={data.users} me={data.me} />}
    </div>
  );
}

function NumberRow({ def, value, readOnly, onSave }: { def: Extract<SettingDef, { kind: "number" }>; value: number; readOnly: boolean; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= def.min && n <= def.max;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5">
      <span className="min-w-0 flex-1 text-[15px] font-bold text-gray-100">{def.title}</span>
      {readOnly ? <b className="font-numbers text-white">{value}</b> : <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} inputMode="numeric" aria-label={def.title} className={`${field} w-24 text-center font-numbers ${ok ? "" : "!border-statusRed"}`} />}
      <span className="text-[14px] text-gray-400">{def.unit}</span>
      {!readOnly && n !== value && <button type="button" disabled={!ok} onClick={() => onSave(n)} className={btnMain}>احفظ</button>}
      {!ok && <span className="basis-full text-[13px] text-statusRed">من {def.min} لـ {def.max}</span>}
    </div>
  );
}
