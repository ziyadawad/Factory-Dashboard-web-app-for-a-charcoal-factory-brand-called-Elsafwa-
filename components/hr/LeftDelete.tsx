"use client";

// 🗑️ المسح النهائي للي سابوا الشغل: ملخص الأول (N موظف · حضور · بصمات · HR)، وتأكيد، وبعدين النتيجة. لكل واحد «🗑️ امسح بالفلوس» / «✋ سيبه». اللي عليه خزنة/كاش/مدينين بيفضل والسبب باين
// The final delete of those who left: a summary first, a confirm, then the result. Each has delete / keep. Those with cash / bank / debtors money stay, with the reason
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
  const rows = [["الموظف", "النوع", "المستند", "الحالة", "الحساب", "خزنة/كاش/بنك/مدينين", "المبلغ"], ...list.flatMap((p) => p.linked.map((d) => [p.name, d.doctype, d.name, d.status, d.account, d.cash, Math.abs(d.amount)]))];
  save(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }), "employees-kept.csv");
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
  const linked = (people ?? []).filter((p) => p.keep === "cash");
  const shared = (people ?? []).filter((p) => p.keep && p.keep !== "cash");
  const free = (people ?? []).filter((p) => !p.keep);
  const held = free.filter((p) => p.held);
  const blocked = free.filter((p) => !p.held && p.needs.length);
  const clear = free.filter((p) => !p.held && !p.needs.length);
  const hold = async (p: LeftPerson) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await postJson(EMPLOYEES_API, { action: "hold", id: p.id, on: !p.held });
      setPeople((list) => (list ?? []).map((x) => (x.id === p.id ? { ...x, held: !p.held } : x)));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };
  const keep = (list: string[]) => download(list).catch((e) => setError(`النسخة محفوظة على السيرفر بس ما نزلتش: ${errorText(e)}`));
  const wipe = async (who: LeftPerson[]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const all = who.length === clear.length; // واحد بس = نتيجته هو - one person = only their result
    const names = (list: LeftPerson[]) => (all ? list.map((p) => p.name) : []);
    const total: Wiped = { deleted: [], ids: [], linked: names(linked), shared: names(shared), held: names(held), blocked: names(blocked), failed: [], rest: [] };
    try {
      let left = who.map((p) => p.id);
      // السيرفر بيمسح واحد واحد، والباقي في طلب تاني - the server deletes one by one; the rest goes in another request
      for (let i = 0; left.length && i < 400; i++) {
        const r = await postJson<Wiped>(EMPLOYEES_API, { action: "wipe", ids: left });
        total.deleted.push(...r.deleted);
        total.ids.push(...r.ids);
        total.linked.push(...r.linked);
        total.shared.push(...r.shared);
        total.held.push(...r.held);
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
    setPeople((list) => (list ?? []).filter((p) => !total.ids.includes(p.id)));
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
        {people && (clear.length > 0 || !result) && <button type="button" data-wipe-ok disabled={busy || !clear.length} onClick={() => void wipe(clear)} className={`${btnRed} !min-h-[52px] !text-[18px]`}>{busy ? "⏳ ثواني… ما تقفلش الصفحة" : `🗑️ امسح كل المسموح (${clear.length})`}</button>}
        {result && !busy && result.ids.length > 0 && <button type="button" onClick={() => void keep(result.ids)} className={btnPlain}>💾 نزّل النسخة تاني</button>}
        {result?.failed.map((f) => <p key={f.name} className="text-[14px] text-statusRed">{f.name}: {f.reason}</p>)}
        {free.length > 0 && (
          <ul data-wipe-free className="flex flex-col gap-2">
            {free.map((p) => (
              <li key={p.id} data-wipe-person={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-cardBorder bg-background/60 px-3 py-2">
                <span className="min-w-[150px] flex-1">
                  {p.name} <span className="block text-[13px] text-gray-400">{p.held ? "✋ سايبه بإيدك" : p.needs.length ? "🔑 مستني صلاحية" : `${p.attendance} حضور · ${p.checkins} بصمة · ${p.other + p.files} مستند`}</span>
                </span>
                {!p.held && <OneDelete disabled={busy || p.needs.length > 0} title={p.needs.join("، ")} onDelete={() => void wipe([p])} />}
                <button type="button" data-hold disabled={busy} onClick={() => void hold(p)} className={btnPlain}>{p.held ? "↩️ رجّعه للمسح" : "✋ سيبه"}</button>
              </li>
            ))}
          </ul>
        )}
        {blocked.length > 0 && (
          <section data-wipe-blocked className="flex flex-col gap-1">
            <h4 className="text-statusAmber">🔑 مستنيين حاجة في ERPNext ({blocked.length}) — مش هيتمسحوا دلوقتي</h4>
            <p className="text-[14px] text-gray-300">الناقص: {Array.from(new Set(blocked.flatMap((p) => p.needs))).join("، ")}</p>
          </section>
        )}
        <Kept list={linked} mark="cash" title={`✋ اتساب (${linked.length}) — عليهم خزنة / كاش / بنك / مدينين`} />
        <Kept list={shared} mark="run" title={`🧾 مسيّر مرتبات مشترك (${shared.length})`} note="اسمهم في مسيّر مرتبات مع موظفين تانيين. ERPNext بيرفض مسحهم طول ما المسيّر موجود، وإلغاؤه بيلغي مرتبات الباقيين." />
      </div>
    </Modal>
  );
}

// ضغطتين: الأولى «متأكد؟» - two taps: the first asks
function OneDelete({ disabled, title, onDelete }: { disabled: boolean; title: string; onDelete: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" data-wipe-one disabled={disabled} title={title} onClick={() => (sure ? onDelete() : setSure(true))} onBlur={() => setSure(false)} className={btnRed}>
      {sure ? "متأكد؟ مالوش رجوع" : "🗑️ امسح بالفلوس"}
    </button>
  );
}

const SHOWN = 30; // الباقي في ملف Excel - the rest is in the Excel file
// اللي فضلوا والسبب: مستند · حساب · مبلغ - those who stay and why: document · account · amount
function Kept({ list, mark, title, note }: { list: LeftPerson[]; mark: string; title: string; note?: string }) {
  if (!list.length) return null;
  return (
    <section data-wipe-kept={mark} className="flex flex-col gap-2">
      <h4 className="text-statusAmber">{title}</h4>
      {note && <p className="text-[14px] text-gray-300">{note}</p>}
      <button type="button" data-wipe-csv onClick={() => saveCsv(list)} className={`${btnPlain} self-start`}>⬇️ نزّل القايمة (Excel)</button>
      {list.map((p) => {
        const why = mark === "cash" ? p.linked.filter((d) => d.cash) : p.linked;
        return (
          <details key={p.id} open={list.length === 1} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-2">
            <summary className="cursor-pointer min-h-[28px]">
              {p.name}{" "}
              <span className="text-[13px] text-gray-400">
                — {mark === "cash" ? `${Array.from(new Set(why.map((d) => d.cash))).slice(0, 3).join("، ")} · ${new Set(why.map((d) => d.name)).size} مستند` : p.run ? `مع ${p.run.others} موظف، منهم ${p.run.active} شغالين` : `${why.length} مستند`}
              </span>
            </summary>
            <ul className="mt-2 flex flex-col gap-1 text-[13px]" dir="ltr">
              {why.slice(0, SHOWN).map((d) => (
                <li key={`${d.doctype}${d.name}${d.account}`} className="break-words">
                  {d.doctype} — {d.url ? <a href={d.url} target="_blank" rel="noreferrer" className="text-brandOrange underline">{d.name}</a> : d.name} <span className="text-gray-400">{d.status}</span>
                  <span dir="rtl" className="block text-gray-300">
                    {d.account}{d.cash && !d.account.includes(d.cash) ? ` ↔ ${d.cash}` : ""} · <b className="font-numbers text-white">{Math.abs(d.amount).toLocaleString("en-US")} ج</b>
                  </span>
                </li>
              ))}
              {why.length > SHOWN && <li dir="rtl" className="text-gray-400">و{why.length - SHOWN} كمان في ملف الـ Excel</li>}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
