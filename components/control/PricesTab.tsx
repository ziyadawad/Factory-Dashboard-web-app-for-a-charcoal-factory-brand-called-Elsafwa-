"use client";

// 💲 الأسعار: كارت لكل منتج بطريقة بيعه (بالوزن أو بالوحدة) وسعره والناقص منه. الأدمن: سعر جديد، منتج جديد، صورة، وشيل منتج
// Prices: a card per product with how it is sold (by weight or unit), its price and what is missing. Admins: a new price, a new product, its photo, retiring one
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, MoreVertical, Store, TreePine, Warehouse, type LucideIcon } from "lucide-react";
import { mutate as mutateAll } from "swr";
import type { PriceCard, PricePlace, PricesPayload, PriceTarget } from "@/lib/control-types";
import { dashboardConfig } from "@/config/dashboard.config";
import type { PriceMode } from "@/lib/item-modes";
import { withOldCasuarina } from "@/lib/casuarina";
import { photosUrl } from "@/lib/item-photos";
import { MODE_LABEL } from "@/lib/retail";
import { usePolling } from "@/lib/usePolling";
import { tierRange } from "@/lib/price-tiers";
import ItemArt from "../ItemArt";
import { productPhoto } from "./productPhoto";
import { btnMain, btnPlain, btnRed, errorText, field, getJson, Modal, postJson } from "./ui";

const URL_ = "/api/control/prices";
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dayText = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[^\d.]/g, "");
const TRASH = "other"; // 🗑️ «المحذوف مؤقتاً» (كان «تاني») - the temporary bin (was «تاني»)
const COLORS = dashboardConfig.page2.colors; // نفس ألوان أقسام أرصدة المخازن - the stock page's section colours
const plain = (t: string) => withOldCasuarina(t).toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const modeText = (m: PriceMode, unit: string) => (m === "unit" ? unit : MODE_LABEL[m]);
type Dialog = { kind: "price" | "history" | "remove" | "clear"; card: PriceCard } | { kind: "add" };

// 📦 لوحة واحدة بنفس أقسام وترتيب أرصدة المخازن: القطاعي ← المخزن الرئيسي ← المواد الخام. «المحذوف مؤقتاً» و«مش للبيع» زرارين صغيرين
// One board in the stock page's sections and order: retail → main → raw materials. The temporary bin and «not for sale» are two small buttons
type At = PricePlace["at"];
const BOARD: { id: string; title: string; icon: LucideIcon; accent: string; parts: { at: At; title?: string; accent: string }[] }[] = [
  { id: "retail", title: "القطاعي", icon: Store, accent: "#38BDF8", parts: [{ at: "retail", accent: "#38BDF8" }] },
  {
    id: "main", title: "المخزن الرئيسي", icon: Warehouse, accent: COLORS.packaged,
    parts: [{ at: "packaged", title: "المنتجات المعبأة", accent: COLORS.packaged }, { at: "sacks", title: "الشكاير", accent: COLORS.sacks }, { at: "other", title: "أصناف تانية", accent: "#94A3B8" }],
  },
  { id: "raw", title: "المواد الخام", icon: TreePine, accent: COLORS.rawMaterials, parts: [{ at: "raw", accent: COLORS.rawMaterials }] },
];
export default function PricesTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error, mutate } = usePolling<PricesPayload>(URL_, getJson, 5 * 60_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [shelf, setShelf] = useState<"trash" | "unsold" | null>(null);
  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return (data?.cards ?? []).filter((c) => c.category !== TRASH && !c.unsold && words.every((w) => plain(`${c.title} ${c.note ?? ""} ${c.key} ${c.places.map((x) => x.title).join(" ")}`).includes(w)));
  }, [data, q]);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;
  const cardsAt = (at: At) => list.flatMap((c) => c.places.filter((x) => x.at === at).map((place) => ({ c, place }))).sort((a, b) => a.place.order - b.place.order || a.place.title.localeCompare(b.place.title, "ar"));
  const board = BOARD.map((s) => ({ ...s, parts: s.parts.map((x) => ({ ...x, cards: cardsAt(x.at) })).filter((x) => x.cards.length > 0) })).filter((s) => s.parts.length > 0);
  const trash = data.cards.filter((c) => c.category === TRASH);
  const unsold = data.cards.filter((c) => c.category !== TRASH && c.unsold);
  const close = () => setDialog(null);
  const small = `${btnPlain} min-h-[44px] !text-[14px] max-[639px]:flex-1 max-[639px]:!px-2`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث" className={`${field} w-full sm:w-80`} />
        <button type="button" data-shelf="unsold" onClick={() => setShelf("unsold")} className={small}><span>🚫 مش للبيع ({unsold.length})</span></button>
        <button type="button" data-shelf="trash" onClick={() => setShelf("trash")} className={small}><span>🗑️ المحذوف مؤقتاً ({trash.length})</span></button>
        {admin && <button type="button" onClick={() => setDialog({ kind: "add" })} className={`${btnMain} ms-auto min-h-[44px] max-[639px]:w-full`}>➕ منتج جديد</button>}
      </div>
      {data.retailNote && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">🏪 {data.retailNote}</p>}
      {board.map((s) => (
        <section key={s.id} data-price-section={s.id} className="relative rounded-2xl border border-cardBorder bg-card px-3 pb-3 pt-2" style={{ backgroundImage: `linear-gradient(to left, ${s.accent}0f, transparent 60%)` }}>
          <span aria-hidden className="absolute bottom-0 right-0 top-0 w-1 rounded-e-none rounded-s-[15px]" style={{ backgroundColor: s.accent }} />
          <h2 className="mb-2 flex items-center gap-2 text-[22px] font-bold leading-[1.6] text-white"><s.icon aria-hidden size={24} className="shrink-0" style={{ color: s.accent }} />{s.title}</h2>
          {s.parts.map((x, i) => (
            <div key={x.at} data-price-part={x.at}>
              {i > 0 && <div className="my-3 h-px bg-cardBorder" />}
              {x.title && <h3 className="mb-2 text-[17px] font-bold leading-[1.6]" style={{ color: x.accent }}>{x.title}</h3>}
              <div data-m-cols className={`grid grid-cols-2 items-stretch gap-x-2 gap-y-3 max-[359px]:grid-cols-1 ${x.at === "retail" ? "sm:grid-cols-[repeat(auto-fill,_minmax(145px,1fr))]" : "sm:grid-cols-[repeat(auto-fill,_minmax(170px,1fr))]"}`}>
                {x.cards.map(({ c, place }) => <Card key={c.key} c={c} title={place.title} accent={x.accent} admin={admin} onOpen={(kind) => setDialog({ kind, card: c })} onChanged={() => mutate()} />)}
              </div>
            </div>
          ))}
        </section>
      ))}
      {!board.length && <p className="py-8 text-center text-gray-400">{q.trim() ? "مفيش صنف بالاسم ده" : "مفيش أصناف"}</p>}
      {shelf && !dialog && <Shelf kind={shelf} cards={shelf === "trash" ? trash : unsold} admin={admin} onClose={() => setShelf(null)} onChanged={() => mutate()} onOpen={(kind, card) => setDialog({ kind, card })} />}
      {dialog?.kind === "price" && <PriceSheet c={dialog.card} data={data} onClose={close} onSaved={() => mutate()} />}
      {(dialog?.kind === "remove" || dialog?.kind === "clear") && <RemoveSheet c={dialog.card} clearOnly={dialog.kind === "clear"} data={data} onClose={close} onDone={() => mutate()} />}
      {dialog?.kind === "add" && <AddSheet data={data} onClose={close} onDone={() => (setQ(""), void mutate(), void mutateAll(photosUrl()))} />}
      {dialog?.kind === "history" && <History c={dialog.card} onClose={close} />}
    </div>
  );
}

// 🗑️ المحذوف مؤقتاً: رجّعه · حوّل/صفّي · احذف نهائي. 🚫 مش للبيع: رجّعه للبيع - the temporary bin and the not-for-sale list
function Shelf({ kind, cards, admin, onClose, onChanged, onOpen }: { kind: "trash" | "unsold"; cards: PriceCard[]; admin: boolean; onClose: () => void; onChanged: () => Promise<unknown>; onOpen: (kind: "clear" | "remove", c: PriceCard) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const back = async (c: PriceCard) => {
    setBusy(c.key);
    setError(null);
    try {
      await postJson(URL_, kind === "trash" ? { action: "trash", key: c.key, on: false } : { action: "sale", key: c.key, on: true });
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const b = `${btnPlain} min-h-[44px] flex-1 whitespace-nowrap !px-2 !text-[14px]`;
  return (
    <Modal title={kind === "trash" ? `🗑️ المحذوف مؤقتاً (${cards.length})` : `🚫 مش للبيع (${cards.length})`} onClose={onClose}>
      <p className="mb-3 text-[14px] text-gray-400">{kind === "trash" ? "متشالين من لوحة الأسعار بس، والرصيد زي ما هو." : "مستخبيين من الأسعار وكل الفواتير، وظاهرين في أرصدة المخازن."}</p>
      <ul className="flex flex-col gap-2" data-shelf-list={kind}>
        {cards.map((c) => (
          <li key={c.key} data-shelf-item={c.key} className="flex flex-col gap-2 rounded-xl border border-cardBorder bg-background/50 p-2.5">
            <div className="flex items-center gap-2.5">
              <span className="block h-[44px] w-[40px] shrink-0 leading-none"><ItemArt code={c.key} name={c.title} /></span>
              <span className="min-w-0 flex-1 break-words text-[16px] font-bold text-white">{c.title}{c.note && <span className="block text-[12px] font-semibold text-gray-400">{c.note}</span>}</span>
            </div>
            {admin && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy !== null} onClick={() => void back(c)} className={b}>{busy === c.key ? "لحظة…" : kind === "trash" ? "↩️ رجّعه" : "↩️ رجّعه للبيع"}</button>
                {kind === "trash" && c.code && <button type="button" disabled={busy !== null} onClick={() => onOpen("clear", c)} className={b}>🔁 حوّل / صفّي</button>}
                {kind === "trash" && <button type="button" disabled={busy !== null} onClick={() => onOpen("remove", c)} className={`${b} !text-statusRed`}>🗑️ احذف نهائي</button>}
              </div>
            )}
          </li>
        ))}
        {!cards.length && <li className="py-6 text-center text-gray-400">فاضي</li>}
      </ul>
      {error && <p role="alert" className="mt-3 font-bold text-statusRed">{error}</p>}
    </Modal>
  );
}

// كارت بشكل أرصدة المخازن، والضغطة عليه بتفتح السعر - a card in the stock page's look; a tap opens the price
function Card({ c, title, accent, admin, onOpen, onChanged }: { c: PriceCard; title: string; accent: string; admin: boolean; onOpen: (kind: "price" | "history" | "remove") => void; onChanged: () => void }) {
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
  const tap = admin && !locked;
  return (
    <article
      data-price-card={c.key} data-missing={missing || undefined} onClick={tap ? () => onOpen("price") : undefined}
      className={`relative flex min-w-0 flex-col gap-1.5 rounded-2xl border-2 bg-background p-2.5 ${missing ? "border-statusRed" : ""} ${tap ? "cursor-pointer transition-colors hover:bg-white/[0.03]" : ""}`}
      style={missing ? undefined : { borderColor: `${accent}4d` }}
    >
      {missing && <span data-status className="absolute -top-2.5 left-2 z-[1] flex max-w-[calc(100%-16px)] items-center gap-1 rounded-full border border-statusRed bg-background px-2 text-[11px] font-bold leading-[18px] text-statusRed"><AlertTriangle className="h-3 w-3 shrink-0" /><span className="truncate">ناقص: {c.missing.join(" و")}</span></span>}
      <div className="flex min-w-0 items-center gap-2">
        <span className="block h-[52px] w-[46px] shrink-0 leading-none"><ItemArt code={c.key} name={c.title} /></span>
        <h3 className="min-w-0 flex-1 break-words text-[16px] font-bold leading-snug text-white">
          {tap ? <button type="button" aria-label={`غيّر سعر ${c.title}`} className="text-start">{title}</button> : title}
          {c.note && !c.note.startsWith("في القطاعي") && <span className="block text-[12px] font-semibold leading-tight text-gray-400">{c.note}</span>}
        </h3>
        <button type="button" onClick={(e) => (e.stopPropagation(), setMenu((x) => !x))} aria-expanded={menu} aria-label={`خيارات ${c.title}`} className="-me-2 grid h-11 w-8 shrink-0 place-items-center self-start text-gray-400 hover:text-white"><MoreVertical size={20} /></button>
      </div>
      <input ref={file} type="file" accept="image/*" hidden onClick={(e) => e.stopPropagation()} onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ""))} />
      <div className="flex flex-1 flex-col justify-center gap-1">
        {rows.map((p) => <PriceLine key={p.target.id} p={p} />)}
      </div>
      <span aria-hidden className="block h-1.5 rounded-full bg-gradient-to-l from-brandYellow to-brandOrange" style={{ opacity: missing ? 0.2 : 1 }} />
      {locked && <p className="text-[13px] font-bold text-statusAmber">⏳ {rows[0].target.blocked}</p>}
      {busy && <p className="text-[14px] text-gray-400">{busy}</p>}
      {error && <p className="text-[14px] font-bold text-statusRed">{error}</p>}
      {menu && (
        <>
          <button type="button" aria-hidden tabIndex={-1} onClick={(e) => (e.stopPropagation(), setMenu(false))} className="fixed inset-0 z-10 cursor-default" />
          <div onClick={(e) => e.stopPropagation()} className="absolute end-1 top-12 z-20 w-[210px] max-[639px]:start-1 max-[639px]:w-auto overflow-hidden rounded-xl border border-cardBorder bg-background py-1 shadow-2xl" data-card-menu>
            <button type="button" onClick={() => (setMenu(false), onOpen("history"))} className={`${item} text-gray-100`}>📜 تاريخ السعر</button>
            {admin && c.code && <button type="button" onClick={() => (setMenu(false), file.current?.click())} className={`${item} text-gray-100`}>📷 غيّر الصورة</button>}
            {admin && c.code && <button type="button" onClick={() => void act("بترجع…", { action: "photo", code: c.code, image: null })} className={`${item} text-gray-100`}>🖼️ رجّع الصورة الأصلية</button>}
            {admin && <button type="button" onClick={() => void act("لحظة…", { action: "sale", key: c.key, on: false })} className={`${item} text-gray-100`}>🚫 مش للبيع</button>}
            {admin && <button type="button" onClick={() => void act("بينقل…", { action: "trash", key: c.key, on: true })} className={`${item} text-gray-100`}>🗑️ للمحذوف مؤقتاً</button>}
            {admin && <button type="button" onClick={() => (setMenu(false), onOpen("remove"))} className={`${item} text-statusRed`}>🗑️ حذف المنتج</button>}
          </div>
        </>
      )}
    </article>
  );
}

function PriceLine({ p }: { p: PriceCard["prices"][number] }) {
  const t = p.target;
  const price = t.tiers[0].price;
  const next = t.next.map((n) => <span key={n.from} className="block text-center text-[12px] font-bold leading-tight text-sky-300">⏳ من {dayText(n.from)}: <span className="font-numbers">{n.tiers.map((x) => fmt(x.price)).join(" / ")}</span></span>);
  if (t.kind === "tiers")
    return (
      <div>
        <div className="flex flex-wrap justify-center gap-x-3">
          {t.tiers.map((x, i) => (
            <span key={x.from} className="text-center">
              <b className="block font-numbers text-[24px] font-bold leading-[1.15] text-white">{fmt(x.price)}</b>
              <span className="block whitespace-nowrap text-[12px] font-semibold text-gray-300"><span className="font-numbers">{tierRange(t.tiers, i)}</span> باكت</span>
            </span>
          ))}
        </div>
        {next}
      </div>
    );
  return (
    <div data-price-unit={p.unit}>
      <p className="flex flex-wrap items-baseline justify-center gap-x-1.5 text-center">
        {p.calc ? <><span className="text-[12px] text-gray-400">محسوب</span><b className="font-numbers text-[22px] font-bold leading-[1.2] text-gray-300">{fmt(p.calc)}</b></> : <b className={`font-numbers text-[30px] font-bold leading-[1.15] ${price > 0 ? "text-white" : "text-gray-500"}`}>{price > 0 ? fmt(price) : "—"}</b>}
        <span className="text-[13px] font-semibold text-gray-300">ج / {p.unit}</span>
      </p>
      {next}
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
  const packets = c.prices.some((p) => /^(item|group):/.test(p.target.id));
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
        {(rows[0]?.target.items.length ?? 0) > 1 && <p className="text-[14px] font-bold text-sky-300">السعر ده واحد لـ: {rows[0].target.items.map((i) => i.name).join(" · ")}</p>}
        {packets && from === data.today && changed.length > 0 && <p className="text-[14px] text-statusAmber">⚠️ هيشتغل فورًا عند المناديب: فاتورة اتعملت من غير نت بالسعر القديم هتترفض لحد ما تتراجع</p>}
        {error && <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{error}</p>}
        <button type="submit" disabled={busy || !ready} className={`${btnMain} min-h-[50px] !text-[18px]`}>{busy ? "بيتحفظ…" : "💾 احفظ"}</button>
      </form>
    </Modal>
  );
}

// 🗑️ حذف المنتج: لو عليه رصيد بيتصفّى أو يتحوّل لمنتج تاني الأول. اللي عليه حركات ERPNext مش بيمسحه، فبيتعطل ويستخبى
// Deleting a product: with stock, it is written off or converted first. ERPNext won't delete one with history, so it is disabled and hidden
type Use = { code: string; moves: number; uom: string; stock: { warehouse: string; title: string; qty: number }[] };
type Cleared = { lines: { code: string; warehouse: string; uom: string; before: number; after: number }[] };
function RemoveSheet({ c, clearOnly = false, data, onClose, onDone }: { c: PriceCard; clearOnly?: boolean; data: PricesPayload; onClose: () => void; onDone: () => void }) {
  // الكارت اللي بأكتر من صنف: أنهي واحد؟ وشيكارة صفحة العملاء مش صنف في ERPNext - a card of several items asks which one; a customer-page sack isn't an ERPNext item
  const inside = c.code ? [{ code: c.code, name: c.title }] : c.prices.flatMap((p) => p.target.items.map((i) => ({ code: i.code, name: i.name })));
  const pageOnly = !inside.length;
  const [code, setCode] = useState<string | null>(inside.length === 1 ? inside[0].code : null);
  const [use, setUse] = useState<Use | null>(null);
  const [how, setHow] = useState<"issue" | "repack" | null>(null);
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Cleared | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const newKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const key = useRef(newKey());
  const asked = useRef<string | null>(null);
  const look = (id: string) => postJson<Use>(URL_, { action: "use", code: id }).then((u) => (setUse(u), u));
  if (code && asked.current !== code) {
    asked.current = code;
    look(code).catch((e) => setError(errorText(e)));
  }
  const name = inside.find((i) => i.code === code)?.name ?? c.title;
  const stock = use?.stock.filter((s) => s.qty > 0) ?? [];
  const minus = use?.stock.filter((s) => s.qty < 0) ?? [];
  const others = data.cards.flatMap((x) => (x.code ? [{ code: x.code, name: x.title }] : x.prices.flatMap((p) => p.target.items.map((i) => ({ code: i.code, name: i.name }))))).filter((x, i, all) => x.code !== code && all.findIndex((y) => y.code === x.code) === i);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const clear = () => ({ code, how, key: key.current, reason, ...(how === "repack" ? { to, qtys: Object.fromEntries(stock.map((s) => [s.warehouse, Number(qtys[s.warehouse] ?? s.qty)])) } : {}) });
  const remove = async (id: string) => {
    const out = await postJson<{ how: "delete" | "disable" | "hide" }>(URL_, { action: "remove", code: id });
    setDone(out.how === "delete" ? "اتمسح من ERPNext ✅" : out.how === "disable" ? "ERPNext مش بيمسح منتج عليه حركات قديمة، فاتعطل واستخبى من كل مكان ✅" : "اتشال من صفحة أسعار العملاء ✅");
    onDone();
  };
  const confirmClear = () =>
    run(async () => {
      await postJson(URL_, { action: "clear", confirm: true, clear: clear() });
      key.current = newKey();
      setPreview(null);
      setHow(null);
      await look(code!); // الرصيد الجديد قبل الحذف - the new stock before the delete
      if (clearOnly) return void (setDone("اتسجل في ERPNext، والرصيد اتصفّى ✅"), onDone());
      await remove(code!);
    });
  const short = (w: string) => w.replace(/ - AC$/, "");
  const choice = "min-h-[56px] rounded-xl border px-3 text-[16px] font-extrabold";
  return (
    <Modal title={`${clearOnly ? "🔁 حوّل / صفّي" : "🗑️ حذف"}: ${name}`} onClose={busy ? () => {} : onClose}>
      <div className="flex flex-col gap-3 text-[16px] text-gray-200" data-remove>
        {done ? (
          <>
            <p className="font-bold text-statusGreen">{done}</p>
            <button type="button" onClick={onClose} className={`${btnPlain} min-h-[46px]`}>تمام</button>
          </>
        ) : pageOnly ? (
          <>
            <p>الشيكارة دي على صفحة أسعار العملاء بس، ومش صنف في ERPNext. هتتشال من الصفحة.</p>
            <button type="button" disabled={busy} onClick={() => void run(() => remove(c.key))} className={`${btnRed} min-h-[48px]`}>{busy ? "بيتحذف…" : "🗑️ أكّد الحذف"}</button>
          </>
        ) : !code ? (
          <>
            <p className="font-bold">الكارت ده فيه أكتر من صنف. تحذف أنهي؟</p>
            {inside.map((i) => <button key={i.code} type="button" onClick={() => setCode(i.code)} className={`${btnPlain} min-h-[46px]`}>{i.name}</button>)}
          </>
        ) : !use ? (
          !error && <p className="text-gray-400">بيشوف رصيده في المخازن…</p>
        ) : preview ? (
          <>
            <p className="font-bold">{how === "repack" ? `🔁 هيتحوّل لـ «${others.find((x) => x.code === to)?.name}»${clearOnly ? "" : " وبعدها يتحذف"}:` : `🗑️ الرصيد هيتصرف${clearOnly ? "" : " وبعدها المنتج يتحذف"}:`}</p>
            <ul className="flex flex-col gap-1.5">
              {preview.lines.map((l, i) => (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-xl border border-cardBorder bg-background/50 px-3 py-2">
                  <span className="min-w-0 break-words font-bold">{how === "repack" && `${l.code} · `}{short(l.warehouse)}</span>
                  <span className="whitespace-nowrap"><span className="font-numbers">{fmt(l.before)}</span> ← <b className="font-numbers text-white">{fmt(l.after)}</b> <span className="text-[13px] text-gray-400">{l.uom}</span></span>
                </li>
              ))}
            </ul>
            <button type="button" disabled={busy} onClick={() => void confirmClear()} className={`${btnRed} min-h-[50px]`}>{busy ? "بيتسجل في ERPNext…" : clearOnly ? "✅ أكّد وسجّل" : "✅ أكّد وسجّل واحذف"}</button>
            <button type="button" disabled={busy} onClick={() => setPreview(null)} className={btnPlain}>رجوع</button>
          </>
        ) : stock.length ? (
          <>
            <p className="font-bold text-statusAmber">⚠️ عليه رصيد:</p>
            <ul className="flex flex-col gap-1.5" data-remove-stock>
              {stock.map((s) => <li key={s.warehouse} className="flex justify-between gap-3 rounded-xl border border-cardBorder bg-background/50 px-3 py-2"><span className="font-bold">{s.title}</span><span className="whitespace-nowrap"><b className="font-numbers text-white">{fmt(s.qty)}</b> <span className="text-[13px] text-gray-400">{use.uom}</span></span></li>)}
            </ul>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={how === "issue"} onClick={() => setHow("issue")} className={`${choice} ${how === "issue" ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/50 text-gray-300"}`}>🗑️ تصفية</button>
              <button type="button" aria-pressed={how === "repack"} onClick={() => setHow("repack")} className={`${choice} ${how === "repack" ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/50 text-gray-300"}`}>🔁 تحويل لمنتج تاني</button>
            </div>
            {how === "repack" && (
              <>
                <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="المنتج التاني" className={`${field} w-full`}><option value="">يتحوّل لإيه؟</option>{others.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select>
                {to && stock.map((s) => (
                  <label key={s.warehouse} className="flex items-center gap-2 text-[15px] font-bold">
                    <span className="min-w-0 flex-1">{s.title}: <span className="font-numbers">{fmt(s.qty)}</span> يبقوا كام؟</span>
                    <input value={qtys[s.warehouse] ?? String(s.qty)} onChange={(e) => setQtys((q) => ({ ...q, [s.warehouse]: digits(e.target.value) }))} inputMode="decimal" dir="ltr" aria-label={`الكمية الجديدة في ${s.title}`} className={`${field} w-28 text-center font-numbers`} />
                  </label>
                ))}
              </>
            )}
            {how && (
              <>
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب…" aria-label="السبب" maxLength={140} className={`${field} w-full`} />
                <button type="button" disabled={busy || reason.trim().length < 3 || (how === "repack" && (!to || stock.some((s) => !(Number(qtys[s.warehouse] ?? s.qty) > 0))))} onClick={() => void run(async () => setPreview((await postJson<{ preview: Cleared }>(URL_, { action: "clear", preview: true, clear: clear() })).preview))} className={`${btnMain} min-h-[50px]`}>{busy ? "لحظة…" : "كمّل ←"}</button>
              </>
            )}
          </>
        ) : clearOnly ? (
          <p className="font-bold">مالوش رصيد في أي مخزن، فمفيش حاجة تتصفّى.</p>
        ) : (
          <>
            <p>{use.moves ? "رصيده صفر. عليه حركات قديمة في ERPNext، فهيتعطل ويستخبى من كل مكان والحركات زي ما هي." : "مالوش رصيد ولا حركات: هيتمسح من ERPNext."}</p>
            <button type="button" disabled={busy} onClick={() => void run(() => remove(code))} className={`${btnRed} min-h-[50px]`}>{busy ? "بيتحذف…" : "🗑️ أكّد الحذف"}</button>
          </>
        )}
        {!done && minus.length > 0 && <p className="text-[14px] font-bold text-statusAmber">⚠️ رصيده بالسالب في: {minus.map((s) => `${s.title} (${fmt(s.qty)})`).join("، ")}. الحذف مش بيصلّح السالب.</p>}
        {error && <p role="alert" className="font-bold text-statusRed">{error}</p>}
      </div>
    </Modal>
  );
}

// ➕ منتج جديد في ERPNext - a new ERPNext item
function AddSheet({ data, onClose, onDone }: { data: PricesPayload; onClose: () => void; onDone: () => void }) {
  const [category, setCategory] = useState(data.categories[0].id);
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
      onDone();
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
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${field} w-0 flex-1`} aria-label="القسم">{data.categories.filter((x) => x.id !== TRASH).map((x) => <option key={x.id} value={x.id}>{x.icon} {x.label}</option>)}</select>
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
