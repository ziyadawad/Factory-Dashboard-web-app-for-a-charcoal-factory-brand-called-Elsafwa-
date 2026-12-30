"use client";

// 🗑️ المسح النهائي للي سابوا الشغل: ملخص الأول (N موظف · حضور · بصمات · HR)، وتأكيد، وبعدين النتيجة. «مرتبط بحسابات» بيفضلوا ومستنداتهم باينة
// The final delete of those who left: a summary first, a confirm, then the result. Those linked to accounts stay, with their documents listed
import { useEffect, useState } from "react";
import { EMPLOYEES_API, wipedText, type LeftPerson, type LeftReport, type Wiped } from "@/lib/employees-types";
import { btnPlain, btnRed, errorText, getJson, Modal, postJson } from "../control/ui";

const sum = (list: LeftPerson[], key: "attendance" | "checkins" | "other" | "files") => list.reduce((s, p) => s + p[key], 0);
// 💾 النسخة على الجهاز: 10 موظفين في الطلب، وملف واحد في الآخر - the copy on this device: ten people a request, one file at the end
async function download(ids: string[]) {
  const employees: unknown[] = [];
  for (let i = 0; i < ids.length; i += 10) employees.push(...(await getJson<{ employees: unknown[] }>(`${EMPLOYEES_API}?${ids.slice(i, i + 10).map((id) => `backup=${encodeURIComponent(id)}`).join("&")}`)).employees);
  save(new Blob([JSON.stringify({ at: new Date().toISOString(), employees }, null, 1)], { type: "application/json" }), `employees-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
}
function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// القايمة: موظف · مستند · حساب · مبلغ - the list: employee · document · account · amount
function saveCsv(list: LeftPerson[]) {
  const cell = (v: string | number) => `"${String(v).replace(/^([=+@-])/, "'$1").replace(/"/g, '""')}"`;
  const rows = [["الموظف", "النوع", "المستند", "الحالة", "الحساب", "المبلغ"], ...list.flatMap((p) => p.linked.map((d) => [p.name, d.doctype, d.name, d.status, d.account, Math.abs(d.amount)]))];
  save(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }), "employees-with-money.csv");
}

export default function LeftDelete({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [people, setPeople] = useState<LeftPerson[] | null>(null);
  const [result, setResult] = useState<Wiped | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let on = true;
    getJson<LeftReport>(`${EMPLOYEES_API}?left=1`).then(
      (r) => on && setPeople(r.people.filter((p) => ids.includes(p.id))),
      (e) => on && setError(errorText(e))
    );
    return () => void (on = false);
  }, [ids]);
  const linked = (people ?? []).filter((p) => p.linked.length);
  const blocked = (people ?? []).filter((p) => !p.linked.length && p.needs.length);
  const clear = (people ?? []).filter((p) => !p.linked.length && !p.needs.length);
  const keep = (list: string[]) => download(list).catch((e) => setError(`النسخة محفوظة على السيرفر بس ما نزلتش: ${errorText(e)}`));
  const wipe = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const total: Wiped = { deleted: [], ids: [], linked: linked.map((p) => p.name), blocked: blocked.map((p) => p.name), failed: [], rest: [] };
    try {
      let left = clear.map((p) => p.id);
      // السيرفر بيمسح واحد واحد، والباقي في طلب تاني - the server deletes one by one; the rest goes in another request
      for (let i = 0; left.length && i < 400; i++) {
        const r = await postJson<Wiped>(EMPLOYEES_API, { action: "wipe", ids: left });
        total.deleted.push(...r.deleted);
        total.ids.push(...r.ids);
        total.linked.push(...r.linked);
        total.blocked.push(...r.blocked);
        total.failed.push(...r.failed);
        left = r.rest;
        setResult({ ...total, rest: left });
      }
    } catch (e) {
      setError(`المسح وقف: ${errorText(e)}`);
      setResult({ ...total });
    }
    if (total.ids.length) await keep(total.ids);
    await onDone().catch(() => undefined);
    setBusy(false);
  };
  const close = () => !busy && onClose();
  return (
    <Modal title="🗑️ مسح نهائي من ERPNext" onClose={close}>
      <div data-wipe className="flex flex-col gap-3 text-[16px] font-bold text-gray-200">
        {error && <p role="alert" className="text-statusRed">⚠️ {error}</p>}
        {!people && !error && <p className="py-6 text-center text-gray-300">⏳ بيعدّ السجلات من ERPNext…</p>}
        {result && <p role="status" data-wipe-result className={`text-[18px] ${result.failed.length ? "text-statusAmber" : "text-statusGreen"}`}>{busy ? "⏳ " : ""}{wipedText(result)}{busy && result.rest.length ? ` · لسه ${result.rest.length}` : ""}</p>}
        {people && !result && (
          <>
            <p data-wipe-summary className="text-[18px] leading-8 text-white">
              {clear.length === 1 ? `«${clear[0].name}»` : `${clear.length} موظف`} · {sum(clear, "attendance")} حضور · {sum(clear, "checkins")} بصمة · {sum(clear, "other") + sum(clear, "files")} مستند HR وملفات {clear.length ? "هيتمسحوا" : ""}
            </p>
            <p className="text-[14px] text-gray-400">💾 نسخة احتياطية بتتحفظ قبل المسح وبتنزل على جهازك. المسح من ERPNext مالوش رجوع غير منها.</p>
          </>
        )}
        {!result && clear.length > 0 && <button type="button" data-wipe-ok disabled={busy} onClick={() => void wipe()} className={`${btnRed} !min-h-[52px] !text-[18px]`}>{busy ? "⏳ بيمسح… ما تقفلش الصفحة" : `🗑️ امسح ${clear.length} نهائي`}</button>}
        {result && !busy && result.ids.length > 0 && <button type="button" onClick={() => void keep(result.ids)} className={btnPlain}>💾 نزّل النسخة تاني</button>}
        {result?.failed.map((f) => <p key={f.name} className="text-[14px] text-statusRed">{f.name}: {f.reason}</p>)}
        {blocked.length > 0 && (
          <section data-wipe-blocked className="flex flex-col gap-1">
            <h4 className="text-statusAmber">🔑 مستنيين حاجة في ERPNext ({blocked.length}) — مش هيتمسحوا دلوقتي</h4>
            <p className="text-[14px] text-gray-300">الناقص: {Array.from(new Set(blocked.flatMap((p) => p.needs))).join("، ")}</p>
            <p className="text-[14px] text-gray-400">{blocked.map((p) => p.name).join("، ")}</p>
          </section>
        )}
        {linked.length > 0 && (
          <section data-wipe-linked className="flex flex-col gap-2">
            <h4 className="text-statusAmber">⚖️ مستني قرارك ({linked.length}) — عليهم فلوس في الحسابات ومش هيتلمسوا</h4>
            <button type="button" data-wipe-csv onClick={() => saveCsv(linked)} className={`${btnPlain} self-start`}>⬇️ نزّل القايمة (Excel)</button>
            {linked.map((p) => (
              <details key={p.id} open={linked.length === 1} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2">
                <summary className="cursor-pointer min-h-[28px]">{p.name} <span className="text-[13px] text-gray-400">— {Object.entries(p.linked.reduce<Record<string, number>>((s, d) => ({ ...s, [d.doctype]: (s[d.doctype] ?? 0) + 1 }), {})).map(([d, n]) => `${n} ${d}`).join(" · ")}</span></summary>
                <ul className="mt-2 flex flex-col gap-1 text-[13px]" dir="ltr">
                  {p.linked.map((d) => <li key={`${d.doctype}${d.name}${d.account}`} className="break-words">{d.doctype} — {d.url ? <a href={d.url} target="_blank" rel="noreferrer" className="text-brandOrange underline">{d.name}</a> : d.name} <span className="text-gray-400">{d.status}</span>{d.account && <span dir="rtl" className="block text-gray-300">{d.account} · <b className="font-numbers text-white">{Math.abs(d.amount).toLocaleString("en-US")} ج</b></span>}</li>)}
                </ul>
              </details>
            ))}
          </section>
        )}
      </div>
    </Modal>
  );
}
