"use client";

// 💲 الأسعار: كل صنف بسعره دلوقتي وآخر تغيير وتاريخه. الأدمن: سعر جديد + «يبدأ من» ← مراجعة (القديم ← الجديد) ← تأكيد
// Prices: every item with its current price, last change and history. The admin: a new price + a start date → a review
// (old → new) → confirm
import { useMemo, useState } from "react";
import type { PricePreview, PricesPayload, PriceTarget } from "@/lib/control-types";
import { withOldCasuarina } from "@/lib/casuarina";
import { usePolling } from "@/lib/usePolling";
import { tierRange } from "@/lib/price-tiers";
import { btnGreen, btnMain, btnPlain, card, errorText, field, getJson, Modal, postJson } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dayText = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
const GROUPS: { title: string; hint: string; is: (t: PriceTarget) => boolean }[] = [
  { title: "🏪 سعر الكيس (قطاعي)", hint: "البيع بالكيس من مخزن القطاعي في أبلكيشن المصنع. اللي من غير سعر بيتباع بالباكت بس، والباكت بنفس شرايح الكمية تحت", is: (t) => t.id.startsWith("retail:bag:") },
  { title: "🎯 شرايح الكمية", hint: "المناديب والمصنع وصفحة الأسعار: السعر حسب عدد الباكتات", is: (t) => t.id.startsWith("group:") },
  { title: "🏷️ أسعار ثابتة", hint: "سعر واحد لأي كمية", is: (t) => t.id.startsWith("item:") },
  { title: "🧺 الشكاير على صفحة العملاء", hint: "اللي بيظهر في صفحة الأسعار بس، ومش بيغيّر أبلكيشن المصنع", is: (t) => t.id.startsWith("sack:") },
  { title: "📦 باقي أصناف قايمة ERPNext", hint: "مش بتتباع من تطبيق المناديب", is: (t) => t.id.startsWith("erp:") },
];

export default function PricesTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error, mutate } = usePolling<PricesPayload>("/api/control/prices", getJson, 5 * 60_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<PriceTarget | null>(null);
  const [history, setHistory] = useState<PriceTarget | null>(null);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return [...(data?.targets ?? []), ...(data?.retail ?? [])].filter((t) => words.every((w) => withOldCasuarina(`${t.title} ${t.items.map((i) => `${i.name} ${i.code}`).join(" ")}`).toLowerCase().includes(w)));
  }, [data, q]);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث" className={`${field} w-full sm:w-72`} />
        <p className="min-w-0 flex-1 text-[14px] text-gray-400">كل الأسعار على قايمة واحدة: {data.list} (المناديب والمخزن الرئيسي والقطاعي). أسعار الجملة = شرايح الكمية تحت.</p>
      </div>
      {data.retailNote && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">🏪 {data.retailNote}</p>}
      <UnitPrices list={list.filter((t) => t.item)} admin={admin} onEdit={setEdit} onHistory={setHistory} />
      {GROUPS.map((g) => {
        const items = list.filter(g.is);
        if (!items.length) return null;
        return (
          <section key={g.title} className="flex flex-col gap-2">
            <h2 className="text-[18px] font-extrabold text-white">
              {g.title} <span className="text-[14px] font-normal text-gray-400">{g.hint}</span>
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,330px),1fr))] gap-3">
              {items.map((t) => (
                <article key={t.id} className={`${card} flex flex-col gap-2 p-3`}>
                  <h3 className="break-words text-[17px] font-extrabold text-white">{t.title}</h3>
                  {t.items.length > 1 && <p className="text-[13px] text-gray-400">{t.items.map((i) => i.name).join(" · ")}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {t.tiers.map((x, i) => (
                      <span key={x.from} className="rounded-xl border border-cardBorder bg-background/60 px-2.5 py-1 text-center">
                        {t.kind === "tiers" && <span className="block text-[12px] text-gray-400"><span className="font-numbers">{tierRange(t.tiers, i)}</span> باكت</span>}
                        {x.price > 0 ? <><b className="font-numbers text-[20px] text-brandOrange">{fmt(x.price)}</b> <span className="text-[12px] text-gray-400">ج</span></> : <b className="text-[15px] text-statusAmber">السعر لسه متحطش</b>}
                      </span>
                    ))}
                  </div>
                  <div className="text-[13px] leading-relaxed text-gray-400">
                    <p>آخر تغيير: {t.since ? <span className="font-numbers text-gray-200">{dayText(t.since)}</span> : "مش متسجل"}</p>
                    {!/^(erp|retail):/.test(t.id) && t.items.length > 0 && (
                      <p>في ERPNext: {Array.from(new Set(t.items.map((i) => (i.erp === null ? "مفيش سعر" : fmt(i.erp))))).join(" / ")}</p>
                    )}
                    {t.next.map((n) => (
                      <p key={n.from} className="font-bold text-sky-300">⏳ من {dayText(n.from)}: {n.tiers.map((x) => fmt(x.price)).join(" / ")}</p>
                    ))}
                  </div>
                  {t.blocked && <p className="text-[14px] font-bold text-statusAmber">⏳ {t.blocked}</p>}
                  <div className="mt-auto flex gap-2">
                    {admin && !t.blocked && <button type="button" onClick={() => setEdit(t)} className={`${btnPlain} flex-1`}>✏️ غيّر السعر</button>}
                    <button type="button" onClick={() => setHistory(t)} className={`${btnPlain} flex-1`}>📜 التاريخ</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {!list.length && <p className="py-8 text-center text-gray-400">مفيش صنف بالاسم ده</p>}
      {edit && <EditDialog t={edit} data={data} onClose={() => setEdit(null)} onSaved={() => mutate()} />}
      {history && (
        <Modal title={`📜 ${history.title}`} onClose={() => setHistory(null)}>
          <ul className="flex flex-col gap-1.5">
            {history.history.map((h, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-cardBorder/60 bg-background/40 px-3 py-2 text-[15px]">
                <span className="font-numbers text-gray-400">{dayText(h.from)}</span>
                <span className="min-w-0 flex-1 break-words font-bold text-white">{h.prices}</span>
                <span className="text-[12px] text-gray-400">{h.source}</span>
              </li>
            ))}
            {!history.history.length && <li className="text-gray-400">مفيش تاريخ متسجل</li>}
          </ul>
        </Modal>
      )}
    </div>
  );
}

// 🛍️🪵 كارت لكل صنف بسعر الكيلو والشيكارة والطن - one card per item with its kilo, sack and ton prices
function UnitPrices({ list, admin, onEdit, onHistory }: { list: PriceTarget[]; admin: boolean; onEdit: (t: PriceTarget) => void; onHistory: (t: PriceTarget) => void }) {
  const names = Array.from(new Set(list.map((t) => t.item!))).sort((a, b) => rank(a) - rank(b));
  if (!names.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-[18px] font-extrabold text-white">🛍️🪵 الشكاير والخشب <span className="text-[14px] font-normal text-gray-400">سعر الشيكارة للقطاعي والمخزن الرئيسي، والكيلو والطن (والخشب كله) للقطاعي بس. وحدة من غير سعر = مش بتتباع</span></h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,330px),1fr))] gap-3">
        {names.map((name) => (
          <article key={name} data-unit-prices={name} className={`${card} flex flex-col gap-2 p-3`}>
            <h3 className="break-words text-[17px] font-extrabold text-white">{name}</h3>
            {list.filter((t) => t.item === name).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-cardBorder/60 bg-background/40 px-2.5 py-1.5">
                <b className="w-[58px] shrink-0 text-[15px] text-gray-200">{t.unit}</b>
                <span className="min-w-0 flex-1 text-[14px]">
                  {t.tiers[0].price > 0 ? <><b className="font-numbers text-[19px] text-brandOrange">{fmt(t.tiers[0].price)}</b> <span className="text-[12px] text-gray-400">ج{t.since && <> · من {dayText(t.since)}</>}</span></> : <b className="text-statusAmber">{t.blocked ?? "السعر لسه متحطش"}</b>}
                  {t.tiers[0].price > 0 && t.blocked && <span className="block text-[13px] font-bold text-statusAmber">⏳ {t.blocked}</span>}
                  {t.next.map((n) => <span key={n.from} className="block text-[13px] font-bold text-sky-300">⏳ من {dayText(n.from)}: {fmt(n.tiers[0].price)}</span>)}
                </span>
                {admin && !t.blocked && <button type="button" aria-label={`غيّر سعر ${t.title}`} onClick={() => onEdit(t)} className={`${btnPlain} min-h-[40px] max-[1023px]:min-h-[44px]`}>✏️ {t.tiers[0].price > 0 ? "غيّر" : "حط سعر"}</button>}
                {t.history.length > 0 && <button type="button" aria-label={`تاريخ ${t.title}`} onClick={() => onHistory(t)} className={`${btnPlain} min-h-[40px] max-[1023px]:min-h-[44px]`}>📜</button>}
              </div>
            ))}
          </article>
        ))}
      </div>
    </section>
  );
}
const rank = (name: string) => (/^ضرس/.test(name) ? 0 : /^خشب/.test(name) ? 1 : 2);

function EditDialog({ t, data, onClose, onSaved }: { t: PriceTarget; data: PricesPayload; onClose: () => void; onSaved: () => void }) {
  const [prices, setPrices] = useState(() => t.tiers.map((x) => (x.price > 0 ? String(x.price) : "")));
  // 🏪 الكيس والشكاير على أبلكيشن المصنع بس: بيبدأ النهارده - bags and sacks are the factory app only: they start today
  const [from, setFrom] = useState(t.id.startsWith("retail:") ? data.today : data.tomorrow);
  const [preview, setPreview] = useState<PricePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const call = async (action: "preview" | "save") => {
    setBusy(true);
    setError(null);
    try {
      const out = await postJson<{ preview: PricePreview }>("/api/control/prices", { action, target: t.id, from, prices: prices.map(Number), ...(action === "save" ? { confirm: true } : {}) });
      setPreview(out.preview);
      if (action === "save") {
        setDone(true);
        onSaved();
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`✏️ ${t.title}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {!preview ? (
          <>
            {t.tiers.map((x, i) => (
              <label key={x.from} className="flex items-center gap-3 text-[16px] font-bold text-gray-200">
                <span className="w-32 shrink-0">{t.kind === "tiers" ? <><span className="font-numbers">{tierRange(t.tiers, i)}</span> باكت</> : "السعر الجديد"}</span>
                <input value={prices[i]} onChange={(e) => setPrices((p) => p.map((v, k) => (k === i ? e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "") : v)))} inputMode="decimal" className={`${field} flex-1 font-numbers !text-[20px] font-bold`} />
                <span className="shrink-0 text-[14px] text-gray-400">{x.price > 0 ? <>كان <span className="font-numbers">{fmt(x.price)}</span></> : "أول سعر"}</span>
              </label>
            ))}
            <label className="flex items-center gap-3 text-[16px] font-bold text-gray-200">
              <span className="w-32 shrink-0">يبدأ من</span>
              <input type="date" value={from} min={data.today} onChange={(e) => setFrom(e.target.value)} className={`${field} flex-1 font-numbers`} />
            </label>
            <button type="button" onClick={() => call("preview")} disabled={busy || prices.some((p) => !(Number(p) > 0)) || !from} className={`${btnMain} min-h-[48px]`}>
              {busy ? "بيراجع…" : "راجع قبل الحفظ"}
            </button>
          </>
        ) : (
          <>
            <p className="text-[16px] text-gray-200">يبدأ من <b className="font-numbers text-white">{dayText(preview.from)}</b></p>
            <ul className="flex flex-col gap-1.5">
              {preview.rows.map((r) => (
                <li key={r.label} className="flex items-center gap-3 rounded-xl border border-cardBorder bg-background/50 px-3 py-2 text-[17px]">
                  <span className="flex-1 text-gray-300">{r.label}</span>
                  <span className="font-numbers text-gray-400">{r.before > 0 ? fmt(r.before) : "من غير سعر"}</span>
                  <span aria-label="بقى">←</span>
                  <b className={`font-numbers ${r.before === r.after ? "text-gray-300" : "text-brandOrange"}`}>{fmt(r.after)}</b>
                </li>
              ))}
            </ul>
            {preview.erp.some((r) => r.state === "insert") && <p className="text-[14px] text-gray-400">{done ? "اتسجل" : "هيتسجل"} في ERPNext (Item Price): {preview.erp.filter((r) => r.state === "insert").map((r) => `${r.code} = ${fmt(r.after)}`).join("، ")}</p>}
            {!done && preview.warnings.map((w) => <p key={w} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">⚠️ {w}</p>)}
            {preview.problem && !done && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{preview.problem}</p>}
            {done ? (
              <>
                <p className="text-center text-[18px] font-extrabold text-statusGreen">✅ السعر اتحفظ</p>
                <button type="button" onClick={onClose} className={btnPlain}>تمام</button>
              </>
            ) : (
              <div className="flex gap-2">
                <button type="button" onClick={() => call("save")} disabled={busy || !!preview.problem} className={`${btnGreen} min-h-[48px] flex-1`}>{busy ? "بيتحفظ…" : "✅ أكّد السعر الجديد"}</button>
                <button type="button" onClick={() => setPreview(null)} disabled={busy} className={`${btnPlain} min-h-[48px]`}>رجوع</button>
              </div>
            )}
          </>
        )}
        {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
      </div>
    </Modal>
  );
}
