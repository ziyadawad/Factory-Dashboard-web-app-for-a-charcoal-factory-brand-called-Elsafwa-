"use client";

// 💲 الأسعار: كارت لكل منتج بطريقة بيعه (بالوزن أو بالوحدة) وسعره والناقص منه. الأدمن: سعر جديد، منتج جديد، صورة، وشيل منتج
// Prices: a card per product with how it is sold (by weight or unit), its price and what is missing. Admins: a new price, a new product, its photo, retiring one
import { useMemo, useRef, useState } from "react";
import { Camera, MoreVertical } from "lucide-react";
import { mutate as mutateAll } from "swr";
import type { PriceCard, PricesPayload, PriceTarget } from "@/lib/control-types";
import type { PriceMode } from "@/lib/item-modes";
import { withOldCasuarina } from "@/lib/casuarina";
import { photosUrl } from "@/lib/item-photos";
import { MODE_LABEL } from "@/lib/retail";
import { usePolling } from "@/lib/usePolling";
import { tierRange } from "@/lib/price-tiers";
import ItemArt from "../ItemArt";
import { productPhoto } from "./productPhoto";
import { btnGreen, btnMain, btnPlain, btnRed, card, errorText, field, getJson, Modal, postJson } from "./ui";

const URL_ = "/api/control/prices";
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dayText = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[^\d.]/g, "");
const ALL = "all";
const plain = (t: string) => withOldCasuarina(t).toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const modeText = (m: PriceMode, unit: string) => (m === "unit" ? unit : MODE_LABEL[m]);
type Dialog = { kind: "price" | "history" | "remove"; card: PriceCard } | { kind: "add" };

// 🗂️ الأسعار بالأقسام: بحث، وتاب لكل قسم بعدده والناقص، والكروت الناقصة الأول - prices by category: a search, a tab per category with its count and
// what is missing, and the incomplete cards first
export default function PricesTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error, mutate } = usePolling<PricesPayload>(URL_, getJson, 5 * 60_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (data?.cards ?? [])
      .filter((c) => words.every((w) => plain(`${c.title} ${c.note ?? ""} ${c.key}`).includes(w)))
      .sort((a, b) => Number(b.missing.length > 0) - Number(a.missing.length > 0));
  }, [data, q]);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;
  const current = q.trim() ? ALL : tab ?? data.categories[0].id; // البحث في كل الأقسام - a search covers every category
  const shown = data.categories.filter((c) => current === ALL || c.id === current).map((c) => ({ ...c, cards: list.filter((x) => x.category === c.id) }));
  const tabs = [...data.categories, { id: ALL, icon: "🗂️", label: "الكل" }].map((c) => ({ ...c, cards: list.filter((x) => c.id === ALL || x.category === c.id) }));
  const close = () => setDialog(null);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث" className={`${field} w-full sm:w-80`} />
        {admin && <button type="button" onClick={() => setDialog({ kind: "add" })} className={`${btnMain} ms-auto min-h-[44px] max-[639px]:w-full`}>➕ منتج جديد</button>}
      </div>
      <div role="group" aria-label="أقسام الأسعار" className="tab-bar grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tabs.map((c) => {
          const missing = c.cards.filter((x) => x.missing.length).length;
          return (
            <button key={c.id} type="button" data-price-tab={c.id} aria-pressed={current === c.id} onClick={() => (setQ(""), setTab(c.id))} className={`flex min-h-[56px] items-center gap-2 rounded-2xl border px-3 py-1.5 text-start transition-colors ${current === c.id ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-card hover:bg-cardBorder/60"}`}>
              <span className="text-[24px] leading-none" aria-hidden>{c.icon}</span>
              <span className="min-w-0 flex-1 text-[15px] font-extrabold leading-tight text-white">
                {c.label}
                {missing > 0 && <span className="block whitespace-nowrap text-[12px] font-bold text-statusRed">{missing} ناقص</span>}
              </span>
              <b className="font-numbers text-[17px] text-gray-300">{c.cards.length}</b>
            </button>
          );
        })}
      </div>
      {data.retailNote && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">🏪 {data.retailNote}</p>}
      {shown.filter((c) => c.cards.length > 0).map((c) => (
        <section key={c.id} data-price-category={c.id} className="flex flex-col gap-2">
          {current === ALL && <h2 className="text-[18px] font-extrabold text-white">{c.icon} {c.label}</h2>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] items-stretch gap-3">
            {c.cards.map((x) => <Card key={x.key} c={x} data={data} admin={admin} onOpen={(kind) => setDialog({ kind, card: x })} onChanged={() => mutate()} />)}
          </div>
        </section>
      ))}
      {!shown.some((c) => c.cards.length) && <p className="py-8 text-center text-gray-400">{q.trim() ? "مفيش صنف بالاسم ده" : "مفيش أصناف في القسم ده"}</p>}
      {dialog?.kind === "price" && <PriceSheet c={dialog.card} data={data} onClose={close} onSaved={() => mutate()} />}
      {dialog?.kind === "remove" && <RemoveSheet c={dialog.card} onClose={close} onDone={() => mutate()} />}
      {dialog?.kind === "add" && <AddSheet data={data} first={current === ALL ? data.categories[0].id : current} onClose={close} onDone={(category) => (setQ(""), setTab(category), void mutate(), void mutateAll(photosUrl()))} />}
      {dialog?.kind === "history" && <History c={dialog.card} onClose={close} />}
    </div>
  );
}

function Card({ c, data, admin, onOpen, onChanged }: { c: PriceCard; data: PricesPayload; admin: boolean; onOpen: (kind: "price" | "history" | "remove") => void; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const act = async (what: string, body: Record<string, unknown>) => {
    setBusy(what);
    setError(null);
    setMenu(false);
    try {
      await postJson(URL_, body);
      onChanged();
      if (body.action === "photo") void mutateAll(photosUrl());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      await act("الصورة بتتحفظ…", { action: "photo", code: c.code, image: await productPhoto(f) });
    } catch (e) {
      setError(errorText(e));
    }
  };
  const missing = c.missing.length > 0;
  const rows = c.prices.filter((p) => p.on);
  const locked = rows.length > 0 && rows.every((p) => p.target.blocked);
  const item = "flex min-h-[44px] w-full items-center gap-2 px-3 text-start text-[15px] font-bold hover:bg-cardBorder";
  return (
    <article data-price-card={c.key} data-missing={missing || undefined} className={`${card} relative flex flex-col gap-3 p-3 ${missing ? "!border-statusRed/45 !bg-statusRed/10" : ""}`}>
      <div className="flex items-start gap-3">
        <button type="button" disabled={!admin || !c.code || !!busy} onClick={() => file.current?.click()} aria-label={`غيّر صورة ${c.title}`} className="group relative flex h-[72px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/[0.06] p-1">
          <ItemArt code={c.key.startsWith("group:") ? c.prices[0].target.items[0].code : c.key} name={c.title} />
          {admin && c.code && <span className="absolute bottom-0.5 end-0.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-gray-200 group-hover:bg-brandOrange group-hover:text-white"><Camera size={13} /></span>}
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ""))} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[17px] font-extrabold leading-snug text-white">{c.title}</h3>
          <p className={`mt-0.5 text-[14px] font-extrabold ${missing ? "text-statusRed" : "text-statusGreen"}`} data-status>{missing ? `⚠️ ناقص: ${c.missing.join(" و")}` : <>✅ {c.mode ? (c.mode === "unit" ? `بال${rows[0]?.unit}` : "بالوزن") : ""}</>}</p>
          {c.note && <p className="text-[13px] text-gray-400">{c.note}</p>}
        </div>
        <button type="button" onClick={() => setMenu((x) => !x)} aria-expanded={menu} aria-label={`خيارات ${c.title}`} className="-me-1 -mt-1 grid h-11 w-9 shrink-0 place-items-center text-gray-400 hover:text-white"><MoreVertical size={20} /></button>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((p) => <PriceLine key={p.target.id} p={p} />)}
      </div>
      {admin && !locked && <button type="button" aria-label={`غيّر سعر ${c.title}`} onClick={() => onOpen("price")} className={`${missing ? btnGreen : btnPlain} mt-auto min-h-[42px] w-full`}>{missing ? "➕ حط السعر" : "✏️ غيّر السعر"}</button>}
      {locked && <p className="mt-auto text-[13px] font-bold text-statusAmber">⏳ {rows[0].target.blocked}</p>}
      {busy && <p className="text-[14px] text-gray-400">{busy}</p>}
      {error && <p className="text-[14px] font-bold text-statusRed">{error}</p>}
      {menu && (
        <>
          <button type="button" aria-hidden tabIndex={-1} onClick={() => setMenu(false)} className="fixed inset-0 z-10 cursor-default" />
          <div className="absolute end-2 top-12 z-20 w-[220px] overflow-hidden rounded-xl border border-cardBorder bg-background py-1 shadow-2xl" data-card-menu>
            <button type="button" onClick={() => (setMenu(false), onOpen("history"))} className={`${item} text-gray-100`}>📜 تاريخ السعر</button>
            {admin && c.code && <button type="button" onClick={() => void act("بترجع…", { action: "photo", code: c.code, image: null })} className={`${item} text-gray-100`}>🖼️ رجّع الصورة الأصلية</button>}
            {admin && (
              <label className="block px-3 py-1.5 text-[13px] text-gray-400">
                انقله لقسم
                <select value="" onChange={(e) => e.target.value && void act("بينقل…", { action: "category", key: c.key, category: e.target.value === HOME ? null : e.target.value })} aria-label={`انقل ${c.title} لقسم تاني`} className={`${field} mt-1 w-full !py-1.5 !text-[15px]`}>
                  <option value="">اختار…</option>
                  {c.moved && <option value={HOME}>↩️ قسمه الأصلي</option>}
                  {data.categories.filter((x) => x.id !== c.category).map((x) => <option key={x.id} value={x.id}>{x.icon} {x.label}</option>)}
                </select>
              </label>
            )}
            {admin && c.code && <button type="button" onClick={() => (setMenu(false), onOpen("remove"))} className={`${item} text-statusRed`}>🗑️ شيل المنتج</button>}
          </div>
        </>
      )}
    </article>
  );
}
const HOME = "home";

function PriceLine({ p }: { p: PriceCard["prices"][number] }) {
  const t = p.target;
  const price = t.tiers[0].price;
  if (t.kind === "tiers")
    return (
      <div className="flex flex-wrap gap-1.5">
        {t.tiers.map((x, i) => (
          <span key={x.from} className="flex-1 rounded-lg border border-cardBorder bg-background/50 px-2 py-1 text-center">
            <span className="block whitespace-nowrap text-[12px] text-gray-400"><span className="font-numbers">{tierRange(t.tiers, i)}</span> باكت</span>
            <b className="font-numbers text-[18px] text-brandOrange">{fmt(x.price)}</b>
          </span>
        ))}
      </div>
    );
  return (
    <div data-price-unit={p.unit} className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-background/50 px-3 py-1.5">
      <b className="flex-1 text-[15px] text-gray-200">{p.unit}</b>
      {p.calc ? <span className="text-[14px] text-gray-400">محسوب <span className="font-numbers text-[17px] font-bold">{fmt(p.calc)}</span></span> : price > 0 ? <span><b className="font-numbers text-[20px] text-brandOrange">{fmt(price)}</b> <span className="text-[12px] text-gray-400">ج</span></span> : <span className="text-[14px] text-gray-500">—</span>}
      {t.next.map((n) => <span key={n.from} className="basis-full text-[13px] font-bold text-sky-300">⏳ من {dayText(n.from)}: <span className="font-numbers">{n.tiers.map((x) => fmt(x.price)).join(" / ")}</span></span>)}
    </div>
  );
}

function History({ c, onClose }: { c: PriceCard; onClose: () => void }) {
  const rows = c.prices.flatMap((p) => p.target.history.map((h) => ({ ...h, unit: p.unit }))).sort((a, b) => b.from.localeCompare(a.from));
  return (
    <Modal title={`📜 ${c.title}`} onClose={onClose}>
      <ul className="flex flex-col gap-1.5">
        {rows.map((h, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-3 rounded-xl border border-cardBorder/60 bg-background/40 px-3 py-2 text-[15px]">
            <span className="font-numbers text-gray-400">{dayText(h.from)}</span>
            <span className="min-w-0 flex-1 break-words font-bold text-white">{c.prices.length > 1 && `${h.unit}: `}{h.prices}</span>
            <span className="text-[12px] text-gray-400">{h.source}</span>
          </li>
        ))}
        {!rows.length && <li className="text-gray-400">مفيش تاريخ متسجل</li>}
      </ul>
    </Modal>
  );
}

const Modes = ({ modes, value, unit, onPick }: { modes: PriceMode[]; value: PriceMode; unit: string; onPick: (m: PriceMode) => void }) => (
  <div role="group" aria-label="بيتباع بإيه" className="grid grid-cols-4 gap-1.5 max-[479px]:grid-cols-2">
    {modes.map((m) => (
      <button key={m} type="button" data-mode={m} aria-pressed={value === m} onClick={() => onPick(m)} className={`min-h-[46px] rounded-xl border px-2 text-[16px] font-extrabold ${value === m ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/50 text-gray-300 hover:bg-cardBorder"}`}>{modeText(m, unit)}</button>
    ))}
  </div>
);
const PriceInput = ({ label, value, hint, auto, onChange }: { label: string; value: string; hint?: string; auto?: boolean; onChange: (v: string) => void }) => (
  <label className="flex items-center gap-3 text-[16px] font-bold text-gray-200">
    <span className="w-24 shrink-0">{label}</span>
    <input value={value} autoFocus={auto} onChange={(e) => onChange(digits(e.target.value))} inputMode="decimal" dir="ltr" placeholder={hint ?? "0"} aria-label={`سعر ${label}`} className={`${field} w-0 flex-1 text-center font-numbers !text-[22px] font-extrabold`} />
    <span className="shrink-0 text-[14px] text-gray-400">ج</span>
  </label>
);

// ✏️ شباك واحد: بيتباع بإيه ← السعر ← التاريخ. خانة واحدة كفاية - one small sheet: how it is sold → the price → the date. One field is enough
function PriceSheet({ c, data, onClose, onSaved }: { c: PriceCard; data: PricesPayload; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<PriceMode | null>(c.mode);
  const unit = c.prices.find((p) => p.mode === "unit")?.unit ?? "";
  const rows = c.prices.filter((p) => !mode || (mode === "both" ? p.mode !== "unit" : p.mode === mode));
  const [typed, setTyped] = useState<Record<string, string[]>>({});
  const [from, setFrom] = useState(data.today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valueOf = (t: PriceTarget) => typed[t.id] ?? t.tiers.map((x) => (x.price > 0 ? String(x.price) : ""));
  const changed = rows.filter((p) => valueOf(p.target).some((v, i) => Number(v) > 0 && Number(v) !== p.target.tiers[i].price));
  const broken = rows.some((p) => p.target.kind === "tiers" && valueOf(p.target).some((v) => !(Number(v) > 0)));
  const priced = rows.some((p) => Number(valueOf(p.target)[0]) > 0);
  const ready = !!from && priced && !broken && (changed.length > 0 || (mode !== null && mode !== c.mode));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await postJson(URL_, { action: "set", key: c.key, ...(mode ? { mode } : {}), from, prices: Object.fromEntries(changed.map((p) => [p.target.id, valueOf(p.target).map(Number)])) });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  // كيلو ← طن: بيبان المحسوب لو سابها فاضية - an empty unit shows what it works out to
  const hintOf = (m: string) => {
    const other = rows.find((p) => p.mode !== m && p.mode !== "unit");
    const v = mode === "both" && other ? Number(valueOf(other.target)[0]) : 0;
    return v > 0 ? `محسوب ${fmt(m === "ton" ? v * 1000 : v / 1000)}` : undefined;
  };
  const packets = c.key.startsWith("group:") || c.prices.some((p) => p.target.id.startsWith("item:"));
  return (
    <Modal title={`✏️ ${c.title}`} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), ready && !busy && void save())} className="flex flex-col gap-4" data-price-sheet>
        {mode && c.modes.length > 1 && <Modes modes={c.modes} value={mode} unit={unit} onPick={setMode} />}
        {rows.map((p, k) =>
          p.target.tiers.map((x, i) => (
            <PriceInput
              key={`${p.target.id}${i}`} auto={k === 0 && i === 0} label={p.target.kind === "tiers" ? `${tierRange(p.target.tiers, i)} باكت` : p.unit} hint={hintOf(p.mode)} value={valueOf(p.target)[i]}
              onChange={(v) => setTyped((s) => ({ ...s, [p.target.id]: valueOf(p.target).map((old, n) => (n === i ? v : old)) }))}
            />
          ))
        )}
        <label className="flex items-center gap-3 text-[16px] font-bold text-gray-200">
          <span className="w-24 shrink-0">يبدأ من</span>
          <input type="date" value={from} min={data.today} onChange={(e) => setFrom(e.target.value)} className={`${field} w-0 flex-1 font-numbers`} />
          <span className="w-3" />
        </label>
        {packets && from === data.today && changed.length > 0 && <p className="text-[14px] text-statusAmber">⚠️ هيشتغل فورًا عند المناديب: فاتورة اتعملت من غير نت بالسعر القديم هتترفض لحد ما تتراجع</p>}
        {error && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{error}</p>}
        <button type="submit" disabled={busy || !ready} className={`${btnMain} min-h-[50px] !text-[18px]`}>{busy ? "بيتحفظ…" : "💾 احفظ"}</button>
      </form>
    </Modal>
  );
}

// 🗑️ عليه حركات = بيتعطل، مالوش = ممكن يتمسح - with transactions it is disabled; without any it may be deleted
function RemoveSheet({ c, onClose, onDone }: { c: PriceCard; onClose: () => void; onDone: () => void }) {
  const [use, setUse] = useState<{ moves: number; stock: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);
  if (!asked.current) {
    asked.current = true;
    postJson<{ moves: number; stock: number }>(URL_, { action: "use", code: c.code }).then(setUse, (e) => setError(errorText(e)));
  }
  const go = async (forever: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await postJson(URL_, { action: "remove", code: c.code, forever });
      onDone();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={`🗑️ شيل: ${c.title}`} onClose={onClose}>
      <div className="flex flex-col gap-3 text-[16px] text-gray-200">
        {!use && !error && <p className="text-gray-400">بيشوف عليه حركات ولا لأ…</p>}
        {use && use.stock > 0 && <p className="font-bold text-statusAmber">⚠️ لسه عليه رصيد <span className="font-numbers">{fmt(use.stock)}</span>. صفّي رصيده الأول من «المخزن والإنتاج».</p>}
        {use && use.stock === 0 && (
          <>
            <p>{use.moves ? <>عليه <b className="font-numbers">{use.moves}</b> حركة في ERPNext، فهيتعطل بس: بيختفي من كل مكان والحركات القديمة زي ما هي.</> : "مالوش ولا حركة: ممكن يتعطل، أو يتمسح خالص."}</p>
            <button type="button" disabled={busy} onClick={() => go(false)} className={`${btnRed} min-h-[48px]`}>عطّل المنتج</button>
            {!use.moves && <button type="button" disabled={busy} onClick={() => go(true)} className={`${btnRed} min-h-[48px] !bg-statusRed !text-white`}>امسحه نهائي من ERPNext</button>}
          </>
        )}
        {error && <p role="alert" className="font-bold text-statusRed">{error}</p>}
      </div>
    </Modal>
  );
}

// ➕ منتج جديد في ERPNext - a new ERPNext item
function AddSheet({ data, first, onClose, onDone }: { data: PricesPayload; first: string; onClose: () => void; onDone: (category: string) => void }) {
  const [category, setCategory] = useState(first);
  const [name, setName] = useState("");
  const [uom, setUom] = useState("");
  const [mode, setMode] = useState<PriceMode>("both");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const key = useRef(`${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
  const file = useRef<HTMLInputElement>(null);
  const units = data.units[category] ?? [];
  const unit = units.includes(uom) ? uom : units.length === 1 ? units[0] : "";
  const weighed = ["sacks", "wood", "dars"].includes(category);
  const modes: PriceMode[] = !weighed ? ["unit"] : category === "wood" ? ["kg", "ton", "both"] : ["kg", "ton", "both", "unit"];
  const used = modes.includes(mode) ? mode : modes[0];
  const inputs: ("kg" | "ton" | "unit")[] = used === "both" ? ["kg", "ton"] : [used];
  const short = weighed ? "شيكارة" : unit.split(" ")[0] || "الوحدة";
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await postJson<{ note: string | null }>(URL_, { action: "add", product: { key: key.current, name, category, uom: unit, mode: used, photo, prices: Object.fromEntries(inputs.map((m) => [m, Number(prices[m]) || 0])) } });
      onDone(category);
      if (out.note) setNote(out.note);
      else onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (note) return <Modal title="➕ منتج جديد" onClose={onClose}><p className="text-[16px] font-bold text-statusAmber">{note}</p></Modal>;
  const line = "flex items-center gap-3 text-[16px] font-bold text-gray-200 [&>span:first-child]:w-24 [&>span:first-child]:shrink-0";
  return (
    <Modal title="➕ منتج جديد" onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), void save())} className="flex flex-col gap-3.5" data-add-product>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => file.current?.click()} aria-label="صورة المنتج" className="grid h-[84px] w-[84px] shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed border-gray-500 bg-background/50 text-gray-400">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo ? <img src={photo} alt="" className="h-full w-full object-contain" /> : <span className="text-center text-[12px]"><Camera className="mx-auto h-6 w-6" />صورة</span>}
          </button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) productPhoto(f).then(setPhoto, (x) => setError(errorText(x))); }} />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم المنتج" aria-label="اسم المنتج" maxLength={100} className={`${field} w-0 flex-1 !text-[18px]`} />
        </div>
        <label className={line}><span>القسم</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${field} w-0 flex-1`} aria-label="القسم">{data.categories.map((x) => <option key={x.id} value={x.id}>{x.icon} {x.label}</option>)}</select>
        </label>
        <label className={line}><span>وحدة المخزن</span>
          <select value={unit} onChange={(e) => setUom(e.target.value)} className={`${field} w-0 flex-1`} aria-label="وحدة المخزن"><option value="">اختار…</option>{units.map((u) => <option key={u} value={u}>{u}</option>)}</select>
        </label>
        {modes.length > 1 && <Modes modes={modes} value={used} unit={short} onPick={setMode} />}
        {inputs.map((m) => <PriceInput key={m} label={m === "unit" ? short : MODE_LABEL[m]} hint="ممكن بعدين" value={prices[m] ?? ""} onChange={(v) => setPrices((s) => ({ ...s, [m]: v }))} />)}
        {!weighed && <p className="text-[13px] text-gray-400">هيظهر في الأسعار والمخازن. أصناف فواتير المناديب بتتضاف من الكود.</p>}
        {error && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{error}</p>}
        <button type="submit" disabled={busy || name.trim().length < 2 || !unit} className={`${btnMain} min-h-[50px] !text-[18px]`}>{busy ? "بيتعمل في ERPNext…" : "➕ ضيف المنتج"}</button>
      </form>
    </Modal>
  );
}
