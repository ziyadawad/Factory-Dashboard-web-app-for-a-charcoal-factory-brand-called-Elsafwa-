"use client";

// 💲 الأسعار: كل صنف بسعره دلوقتي وآخر تغيير وتاريخه. الأدمن: سعر جديد + «يبدأ من» ← مراجعة (القديم ← الجديد) ← تأكيد
// Prices: every item with its current price, last change and history. The admin: a new price + a start date → a review
// (old → new) → confirm
import { useMemo, useState } from "react";
import type { PriceCard, PricePreview, PricesPayload, PriceTarget } from "@/lib/control-types";
import { withOldCasuarina } from "@/lib/casuarina";
import { usePolling } from "@/lib/usePolling";
import { tierRange } from "@/lib/price-tiers";
import ItemArt from "../ItemArt";
import { btnGreen, btnMain, btnPlain, card, errorText, field, getJson, Modal, postJson } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dayText = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
const ALL = "all";
const plain = (t: string) => withOldCasuarina(t).toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

// 🗂️ الأسعار بالأقسام: بحث فوق، وتاب لكل قسم بعدده، وكارت لكل صنف بكل وحداته. اللي مالوش سعر الأول - prices by category: a search on top, a tab per
// category with its count, and a card per item with all its units; items without a price first
export default function PricesTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error, mutate } = usePolling<PricesPayload>("/api/control/prices", getJson, 5 * 60_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<string | null>(null);
  const [edit, setEdit] = useState<PriceTarget | null>(null);
  const [history, setHistory] = useState<PriceCard | null>(null);
  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (data?.cards ?? [])
      .filter((c) => words.every((w) => plain(`${c.title} ${c.note ?? ""} ${c.key}`).includes(w)))
      .sort((a, b) => Number(b.missing) - Number(a.missing));
  }, [data, q]);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;
  const current = q.trim() ? ALL : tab ?? data.categories[0].id; // البحث في كل الأقسام - a search covers every category
  const shown = data.categories.filter((c) => current === ALL || c.id === current).map((c) => ({ ...c, cards: list.filter((x) => x.category === c.id) }));
  const tabs = [...data.categories, { id: ALL, icon: "🗂️", label: "الكل" }].map((c) => ({ ...c, cards: list.filter((x) => c.id === ALL || x.category === c.id) }));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث" className={`${field} w-full sm:w-72`} />
        <p className="min-w-0 flex-1 text-[14px] text-gray-400">كل الأسعار على قايمة {data.list}. اللي ليه سعر كيلو أو طن بيتباع بالوزن، ووحدة من غير سعر = مش بتتباع.</p>
      </div>
      <div role="group" aria-label="أقسام الأسعار" className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tabs.map((c) => {
          const missing = c.cards.filter((x) => x.missing).length;
          return (
            <button key={c.id} type="button" data-price-tab={c.id} aria-pressed={current === c.id} onClick={() => (setQ(""), setTab(c.id))} className={`flex min-h-[56px] items-center gap-2 rounded-2xl border px-3 py-1.5 text-start ${current === c.id ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-card hover:bg-cardBorder"}`}>
              <span className="text-[24px] leading-none" aria-hidden>{c.icon}</span>
              <span className="min-w-0 flex-1 text-[15px] font-extrabold leading-tight text-white">
                {c.label}
                {missing > 0 && <span className="block whitespace-nowrap text-[12px] font-bold text-statusAmber">⚠️ {missing} بلا سعر</span>}
              </span>
              <b className="font-numbers text-[17px] text-gray-300">{c.cards.length}</b>
            </button>
          );
        })}
      </div>
      {data.retailNote && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">🏪 {data.retailNote}</p>}
      {shown.filter((c) => c.cards.length > 0).map((c) => (
        <section key={c.id} data-price-category={c.id} className="flex flex-col gap-2">
          <h2 className="text-[18px] font-extrabold text-white">{c.icon} {c.label} <span className="font-numbers text-[15px] font-bold text-gray-400">({c.cards.length})</span></h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,350px),1fr))] items-start gap-3">
            {c.cards.map((x) => <Card key={x.key} c={x} data={data} admin={admin} onEdit={setEdit} onHistory={() => setHistory(x)} onMoved={() => mutate()} />)}
          </div>
        </section>
      ))}
      {!shown.some((c) => c.cards.length) && <p className="py-8 text-center text-gray-400">{q.trim() ? "مفيش صنف بالاسم ده" : "مفيش أصناف في القسم ده"}</p>}
      {edit && <EditDialog t={edit} data={data} onClose={() => setEdit(null)} onSaved={() => mutate()} />}
      {history && (
        <Modal title={`📜 ${history.title}`} onClose={() => setHistory(null)}>
          <ul className="flex flex-col gap-1.5">
            {history.prices.flatMap((p) => p.target.history.map((h) => ({ ...h, unit: p.unit }))).sort((a, b) => b.from.localeCompare(a.from)).map((h, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-cardBorder/60 bg-background/40 px-3 py-2 text-[15px]">
                <span className="font-numbers text-gray-400">{dayText(h.from)}</span>
                <span className="min-w-0 flex-1 break-words font-bold text-white">{history.prices.length > 1 && `${h.unit}: `}{h.prices}</span>
                <span className="text-[12px] text-gray-400">{h.source}</span>
              </li>
            ))}
            {!history.prices.some((p) => p.target.history.length) && <li className="text-gray-400">مفيش تاريخ متسجل</li>}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function Card({ c, data, admin, onEdit, onHistory, onMoved }: { c: PriceCard; data: PricesPayload; admin: boolean; onEdit: (t: PriceTarget) => void; onHistory: () => void; onMoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const move = async (category: string) => {
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/control/prices", { action: "category", key: c.key, category: category === HOME ? null : category });
      onMoved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article data-price-card={c.key} className={`${card} flex flex-col gap-2 p-3 ${c.missing ? "!border-statusAmber/60" : ""}`}>
      <div className="flex items-start gap-3">
        <div className="flex h-[58px] w-[58px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/[0.06] p-1"><ItemArt code={c.key.startsWith("group:") ? c.prices[0].target.items[0].code : c.key} name={c.title} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[17px] font-extrabold leading-snug text-white">{c.title}</h3>
          {c.missing && <p className="text-[14px] font-extrabold text-statusAmber">⚠️ مالوش سعر</p>}
          {c.note && <p className="text-[13px] text-gray-400">{c.note}</p>}
        </div>
      </div>
      {c.prices.map(({ unit, target: t }) => {
        const has = t.tiers[0].price > 0;
        return (
          <div key={t.id} data-price-unit={unit} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-cardBorder/60 bg-background/40 px-2.5 py-1.5">
            <b className="w-[58px] shrink-0 text-[15px] text-gray-200">{unit}</b>
            <span className="min-w-0 flex-1 text-[14px]">
              {t.kind === "tiers" ? (
                <span className="flex flex-wrap gap-1.5">
                  {t.tiers.map((x, i) => (
                    <span key={x.from} className="rounded-lg border border-cardBorder bg-background/60 px-2 py-0.5 text-center">
                      <span className="block text-[12px] text-gray-400"><span className="font-numbers">{tierRange(t.tiers, i)}</span> باكت</span>
                      <b className="font-numbers text-[17px] text-brandOrange">{fmt(x.price)}</b>
                    </span>
                  ))}
                </span>
              ) : has ? <><b className="font-numbers text-[19px] text-brandOrange">{fmt(t.tiers[0].price)}</b> <span className="text-[12px] text-gray-400">ج</span></> : <span className="text-gray-500">{t.blocked ?? "مفيش سعر"}</span>}
              {has && <span className="block text-[12px] text-gray-400">من {t.since ? <span className="font-numbers">{dayText(t.since)}</span> : "زمان"}</span>}
              {has && t.blocked && <span className="block text-[13px] font-bold text-statusAmber">⏳ {t.blocked}</span>}
              {t.next.map((n) => <span key={n.from} className="block text-[13px] font-bold text-sky-300">⏳ من {dayText(n.from)}: {n.tiers.map((x) => fmt(x.price)).join(" / ")}</span>)}
            </span>
            {admin && !t.blocked && <button type="button" aria-label={`غيّر سعر ${t.title}`} onClick={() => onEdit(t)} className={`${has ? btnPlain : btnGreen} min-h-[40px] max-[1023px]:min-h-[44px]`}>{has ? "✏️ غيّر" : "➕ حط سعر"}</button>}
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        <button type="button" onClick={onHistory} aria-label={`تاريخ ${c.title}`} className={btnPlain}>📜 التاريخ</button>
        {admin && (
          <select value="" disabled={busy} onChange={(e) => e.target.value && void move(e.target.value)} aria-label={`انقل ${c.title} لقسم تاني`} className={`${field} ms-auto max-w-[170px] !py-1.5 !text-[14px]`}>
            <option value="">{busy ? "بينقل…" : "🗂️ انقله لـ…"}</option>
            {c.moved && <option value={HOME}>↩️ قسمه الأصلي</option>}
            {data.categories.filter((x) => x.id !== c.category).map((x) => <option key={x.id} value={x.id}>{x.icon} {x.label}</option>)}
          </select>
        )}
      </div>
      {error && <p className="text-[14px] font-bold text-statusRed">{error}</p>}
    </article>
  );
}
const HOME = "home";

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
