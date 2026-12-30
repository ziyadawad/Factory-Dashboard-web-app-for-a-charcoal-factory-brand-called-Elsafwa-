"use client";

// 📦 شبابيك العمليات: بيانات ← مراجعة (قبل ← بعد) ← تأكيد ← لينك المستند. الحساب كله على السيرفر
// The action dialogs: details → review (before → after) → confirm → the document's link. All the math is on the server
import { useEffect, useRef, useState, type ReactNode } from "react";
import { keepFresh } from "@/lib/refresh-bus";
import type { StockChange, StockDoc, StockInput, StockItem, StockKind, StockMove, StockPayload, StockPreview, StockRecipe, StockResult } from "@/lib/stock-admin-types";
import { btnGreen, btnMain, btnPlain, btnRed, errorText, field, getJson, Modal, postJson } from "./ui";

const TITLES: Record<StockKind, string> = { receipt: "➕ إضافة رصيد", issue: "➖ صرف / شيل من المخزن", transfer: "🔁 تحويل بين مخازن", pack: "🏭 تعبئة إنتاج", split: "✂️ تقسيم الدرس", reco: "⚖️ تظبيط الجرد", item: "🆕 منتج جديد" };
const REASONS: Partial<Record<StockKind, string[]>> = {
  receipt: ["رصيد ناقص تسجيله", "مرتجع للمخزن", "شراء من غير فاتورة"],
  issue: ["تالف", "عينات", "هدايا", "استخدام داخلي"],
  transfer: ["تجهيز طلب", "تنظيم المخزن"],
  pack: ["تعبئة اليوم"],
  reco: ["جرد فعلي"],
};
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".").replace(/[^\d.]/g, "");
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const round = (n: number) => String(Math.round(n * 1000) / 1000);
const Label = ({ text, children }: { text: string; children: ReactNode }) => (
  <label className="flex min-w-0 flex-col gap-1 text-[14px] font-bold text-gray-300">{text}{children}</label>
);
const Problem = ({ text }: { text: string }) => <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{text}</p>;

function Warehouses({ data, value, onChange, label }: { data: StockPayload; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Label text={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={field}>
        <option value="">اختار…</option>
        {data.warehouses.map((w) => <option key={w.name} value={w.name}>{w.title}</option>)}
      </select>
    </Label>
  );
}
// 🔎 اختيار صنف بالكتابة - pick an item by typing
function ItemPicker({ items, onPick, stock, placeholder }: { items: StockItem[]; onPick: (i: StockItem) => void; stock: (code: string) => number | null; placeholder: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = items.filter((i) => words.every((w) => `${i.name} ${i.code} ${i.group}`.toLowerCase().includes(w)));
  return (
    <div className="relative">
      <input value={q} onChange={(e) => (setQ(e.target.value), setOpen(true))} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder={placeholder} aria-label={placeholder} className={`${field} w-full`} />
      {open && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-xl border border-cardBorder bg-background shadow-2xl">
          {list.map((i) => (
            <li key={i.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => (onPick(i), setQ(""), setOpen(false))} className="flex min-h-[44px] w-full items-center gap-2 px-3 py-1.5 text-start text-[15px] text-white hover:bg-cardBorder">
                <span className="min-w-0 flex-1">{i.name} <span className="text-[12px] text-gray-500">{i.group}</span></span>
                {stock(i.code) !== null && <span className="font-numbers text-[13px] text-gray-400">{fmt(stock(i.code)!)}</span>}
              </button>
            </li>
          ))}
          {!list.length && <li className="px-3 py-3 text-[14px] text-gray-400">مفيش صنف بالاسم ده</li>}
        </ul>
      )}
    </div>
  );
}

// 👁️ المراجعة - the review
function Review({ p, data }: { p: StockPreview; data: StockPayload }) {
  const wh = (w: string) => data.warehouses.find((x) => x.name === w)?.title ?? w;
  const rows = (lines: StockPreview["lines"]) => (
    <ul className="flex flex-col gap-1.5">
      {lines.map((l) => {
        const d = Math.round((l.after - l.before) * 1000) / 1000;
        return (
          <li key={`${l.code}|${l.warehouse}`} className="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-xl border border-cardBorder bg-background/50 px-3 py-2 sm:grid-cols-[1fr_auto_90px]">
            <span className="min-w-0 break-words text-[15px] font-bold text-white">{l.code} <span className="block text-[12px] font-normal text-gray-400">{wh(l.warehouse)} · {l.uom}</span></span>
            <span className="whitespace-nowrap font-numbers text-[17px]"><span className="text-gray-400">{fmt(l.before)}</span> <span aria-label="بقى">←</span> <b className={l.after < 0 ? "text-statusRed" : "text-brandOrange"}>{fmt(l.after)}</b></span>
            <b dir="ltr" className={`text-end font-numbers text-[15px] max-sm:col-span-2 max-sm:text-start ${d < 0 ? "text-statusRed" : d > 0 ? "text-statusGreen" : "text-gray-500"}`}>{d > 0 ? "+" : ""}{fmt(d)}</b>
          </li>
        );
      })}
    </ul>
  );
  const used = p.lines.filter((l) => l.role === "in");
  const made = p.lines.filter((l) => l.role === "out");
  return (
    <div className="flex flex-col gap-3">
      {p.manualBy && <p role="alert" className="rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-3 text-[17px] font-extrabold text-statusRed">⚠️ اتعمل يدوي بواسطة {p.manualBy} — كلمه الأول قبل ما تغيّر فيه</p>}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
        {[{ label: "اليوم", value: p.date.split("-").reverse().join("/") }, ...p.facts].map((f) => <div key={f.label} className="flex gap-1.5"><dt className="text-gray-400">{f.label}:</dt><dd className="font-bold text-white">{f.value}</dd></div>)}
      </dl>
      {made.length > 0 ? (
        <>
          <h3 className="font-extrabold text-statusRed">⬇️ هيتصرف (خامات)</h3>
          {rows(used)}
          <h3 className="font-extrabold text-statusGreen">⬆️ هيطلع (منتج)</h3>
          {rows(made)}
        </>
      ) : p.lines.length > 0 && rows(p.lines)}
      {p.warnings.map((w) => <p key={w} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">⚠️ {w}</p>)}
      {p.problem && <Problem text={p.problem} />}
    </div>
  );
}
function Done({ result, onClose, text }: { result: StockResult; onClose: () => void; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-[20px] font-extrabold text-statusGreen">✅ {text}</p>
      <a href={result.url} target="_blank" rel="noreferrer" className={btnPlain}><bdi>{result.name}</bdi> ↗ ERPNext</a>
      {result.note && <p className="text-[15px] text-statusAmber">{result.note}</p>}
      <button type="button" onClick={onClose} className={`${btnMain} min-h-[48px] w-full`}>تمام</button>
    </div>
  );
}

type Line = { code: string; qty: string; rate: string };
// fixed = 🏪 تعبئة القطاعي: المخازن متحددة وطريق لوحده. kinds = زرار لكل مخزن (باكتات / شكاير) - the retail filling: set warehouses and its own
// path. kinds = a button per warehouse (packets / sacks)
// groups = المجموعات اللي بتظهر في «ضيف صنف» (واللي ليه رصيد في المخزن) - the item groups offered (plus whatever the warehouse holds)
export type FixedStock = { title: string; path?: string; from: string[]; to?: string; note?: string; reasons?: string[]; kinds?: string[]; groups?: (group: string) => boolean; lines?: string[] }; // lines = أصناف ثابتة - fixed items
export function StockDialog({ kind, data, onClose, fixed }: { kind: StockKind; data: StockPayload; onClose: () => void; fixed?: FixedStock }) {
  const path = fixed?.path ?? "/api/control/stock";
  const key = useRef(newKey()); // نفس الشباك = نفس العملية - one dialog = one operation
  const [warehouse, setWarehouse] = useState(fixed?.from[0] ?? "");
  const [to, setTo] = useState(fixed?.to ?? "");
  const [date, setDate] = useState(data.today);
  const [reason, setReason] = useState(fixed?.reasons?.[0] ?? "");
  const [lines, setLines] = useState<Line[]>(() => (fixed?.lines ?? []).map((code) => ({ code, qty: "", rate: "" })));
  const [product, setProduct] = useState<{ code: string; qty: string } | null>(null);
  const [recipe, setRecipe] = useState<StockRecipe | null>(null);
  const [item, setItem] = useState({ name: "", group: "", uom: "", warehouse: "", price: "" });
  const [preview, setPreview] = useState<StockPreview | null>(null);
  const [result, setResult] = useState<StockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = (code: string, w = warehouse) => (w ? data.bins.find((b) => b.code === code && b.warehouse === w)?.qty ?? 0 : null);
  const info = (code: string) => data.items.find((i) => i.code === code);
  const anywhere = (code: string) => data.bins.some((b) => b.code === code);

  const input = (): StockInput =>
    kind === "item"
      ? { kind, key: key.current, date: data.today, reason: "", item: { ...item, price: item.price ? Number(item.price) : null } }
      : { kind, key: key.current, date, reason, warehouse, ...(kind === "transfer" || kind === "pack" ? { to } : {}), items: lines.map((l) => ({ code: l.code, qty: Number(l.qty), rate: l.rate ? Number(l.rate) : null })), ...(product ? { product: { code: product.code, qty: Number(product.qty) } } : {}) };
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (save) {
        setResult((await postJson<{ result: StockResult }>(path, { confirm: true, input: input() })).result);
        keepFresh();
      } else setPreview((await postJson<{ preview: StockPreview }>(`${path}/preview`, { input: input() })).preview);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  // 🏭 المنتج: الخامات بتتملي من آخر تعبئة حقيقية - the product: its materials come from the last real packing entry
  const pickProduct = async (i: StockItem) => {
    setProduct({ code: i.code, qty: "" });
    setRecipe(null);
    setLines([]);
    setError(null);
    setBusy(true);
    try {
      const { recipe: r } = await getJson<{ recipe: StockRecipe | null }>(`/api/control/stock?recipe=${encodeURIComponent(i.code)}`);
      if (!r) return setError("مفيش تعبئة قديمة للمنتج ده في ERPNext — ضيف الخامات بإيدك");
      setRecipe(r);
      setWarehouse(r.warehouse);
      setTo(r.to);
      setLines(r.perUnit.map((u) => ({ code: u.code, qty: "", rate: "" })));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const setMade = (v: string) => {
    setProduct((p) => p && { ...p, qty: v });
    if (recipe) setLines((ls) => ls.map((l) => { const u = recipe.perUnit.find((x) => x.code === l.code); return u ? { ...l, qty: Number(v) > 0 ? round(u.qty * Number(v)) : "" } : l; }));
  };
  const units = (uoms: string[]) => uoms.map((u) => <option key={u}>{u}</option>);
  const ready = kind === "item" ? item.name.trim() && item.group && item.uom && item.warehouse : warehouse && (kind !== "transfer" && kind !== "pack" ? true : to) && reason.trim().length >= 3 && date && lines.length > 0 && (kind === "split" ? lines.some((l) => Number(l.qty) > 0) : lines.every((l) => l.qty !== "")) && (kind !== "pack" || Number(product?.qty) > 0);

  return (
    <Modal title={fixed?.title ?? TITLES[kind]} onClose={busy ? () => {} : onClose} wide={kind !== "item"}>
      <div className="flex flex-col gap-4">
        {result ? (
          <Done result={result} onClose={onClose} text={kind === "item" ? "المنتج اتعمل" : "اتسجل في ERPNext"} />
        ) : preview ? (
          <>
            <Review p={preview} data={data} />
            <div className="flex gap-2">
              <button type="button" onClick={() => run(true)} disabled={busy || !!preview.problem} className={`${btnGreen} min-h-[48px] flex-1`}>{busy ? "بيتسجل…" : "✅ أكّد وسجّل في ERPNext"}</button>
              <button type="button" onClick={() => (setPreview(null), setError(null))} disabled={busy} className={`${btnPlain} min-h-[48px]`}>رجوع</button>
            </div>
          </>
        ) : kind === "item" ? (
          <>
            <Label text="اسم المنتج (هو نفسه الكود)"><input value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })} className={field} /></Label>
            <Label text="المجموعة"><select value={item.group} onChange={(e) => setItem({ ...item, group: e.target.value, uom: "" })} className={field}><option value="">اختار…</option>{units(data.groups)}</select></Label>
            <Label text="الوحدة"><select value={item.uom} onChange={(e) => setItem({ ...item, uom: e.target.value })} className={field}><option value="">اختار…</option>{units(Array.from(new Set([...data.items.filter((i) => i.group === item.group).map((i) => i.uom), ...data.units])))}</select></Label>
            <Warehouses data={data} label="المخزن الأساسي" value={item.warehouse} onChange={(v) => setItem({ ...item, warehouse: v })} />
            <Label text={`سعر البيع — ${data.priceList} (اختياري)`}><input value={item.price} onChange={(e) => setItem({ ...item, price: digits(e.target.value) })} inputMode="decimal" className={`${field} font-numbers`} /></Label>
          </>
        ) : (
          <>
            {kind === "pack" && (
              <div className="grid gap-3 rounded-xl border border-statusGreen/40 bg-statusGreen/5 p-3 sm:grid-cols-[1fr_160px]">
                <div className="flex flex-col gap-1 text-[14px] font-bold text-gray-300">
                  المنتج اللي طلع
                  {product ? <button type="button" onClick={() => (setProduct(null), setRecipe(null), setLines([]))} className={`${btnPlain} !justify-start`}>{info(product.code)?.name} <span className="ms-auto text-[13px] text-sky-300">غيّر</span></button> : <ItemPicker items={data.items.filter((i) => i.group === "منتج تام")} onPick={pickProduct} stock={() => null} placeholder="🔎 صغير / وسط / كبير / جامبو…" />}
                </div>
                <Label text={`الكمية${product ? ` (${info(product.code)?.uom})` : ""}`}><input value={product?.qty ?? ""} disabled={!product || busy} onChange={(e) => setMade(digits(e.target.value))} inputMode="decimal" className={`${field} font-numbers !text-[20px]`} /></Label>
                {recipe && <p className="text-[13px] font-normal text-gray-400 sm:col-span-2">الخامات محسوبة بنفس نسب آخر تعبئة حقيقية (<bdi>{recipe.from}</bdi> — {recipe.date.split("-").reverse().join("/")}). عدّلها لو الفعلي مختلف.</p>}
              </div>
            )}
            {fixed?.note && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">⚠️ {fixed.note}</p>}
            {fixed?.kinds && (
              <div className={`grid gap-2 ${fixed.kinds.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                {fixed.kinds.map((k, i) => (
                  <button key={k} type="button" aria-pressed={warehouse === fixed.from[i]} onClick={() => warehouse !== fixed.from[i] && (setWarehouse(fixed.from[i]), setLines([]))} className={`min-h-[50px] rounded-xl border text-[17px] font-extrabold ${warehouse === fixed.from[i] ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/50 text-gray-300"}`}>{k}</button>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {fixed ? (
                <>
                  <Label text={fixed.to ? "من مخزن" : "المخزن"}>
                    {/* تغيير المخزن بيفضّي الأصناف: رصيد كل مخزن غير التاني - another warehouse empties the lines: its stock differs */}
                    <select value={warehouse} onChange={(e) => (setWarehouse(e.target.value), setLines([]))} disabled={fixed.from.length < 2 || !!fixed.kinds} className={field}>
                      {fixed.from.map((w) => <option key={w} value={w}>{data.warehouses.find((x) => x.name === w)?.title ?? w}</option>)}
                    </select>
                  </Label>
                  {fixed.to && <Label text="لمخزن"><input readOnly value={data.warehouses.find((x) => x.name === fixed.to)?.title ?? fixed.to} className={field} /></Label>}
                </>
              ) : <Warehouses data={data} label={kind === "transfer" ? "من مخزن" : kind === "pack" ? "الخامات من" : "المخزن"} value={warehouse} onChange={setWarehouse} />}
              {!fixed && (kind === "transfer" || kind === "pack") && <Warehouses data={data} label={kind === "pack" ? "المنتج يدخل" : "لمخزن"} value={to} onChange={setTo} />}
              <Label text="التاريخ"><input type="date" value={date} max={data.today} onChange={(e) => setDate(e.target.value)} className={`${field} font-numbers`} /></Label>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-[15px] font-extrabold text-white">{kind === "pack" ? "الخامات اللي اتصرفت" : kind === "reco" ? "الأصناف والعدد الفعلي" : "الأصناف"}</h3>
              {lines.map((l, i) => {
                const have = has(l.code);
                const set = (p: Partial<Line>) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, ...p } : x)));
                const over = have !== null && kind !== "receipt" && kind !== "reco" && kind !== "split" && Number(l.qty) > have && date === data.today;
                const diff = kind === "reco" && l.qty !== "" && have !== null ? Math.round((Number(l.qty) - have) * 1000) / 1000 : null;
                return (
                  <div key={l.code} className="flex flex-wrap items-center gap-2 rounded-xl border border-cardBorder bg-background/40 px-3 py-2">
                    <span className="min-w-0 flex-1 basis-40 text-[15px] font-bold text-white">{info(l.code)?.name ?? l.code} <span className="block text-[12px] font-normal text-gray-400">{info(l.code)?.uom}{have !== null && <> · على السيستم <b className={`font-numbers ${over ? "text-statusRed" : "text-gray-200"}`}>{fmt(have)}</b></>}{diff !== null && date === data.today && <> · الفرق <b dir="ltr" className={`font-numbers ${diff < 0 ? "text-statusRed" : "text-statusGreen"}`}>{diff > 0 ? "+" : ""}{fmt(diff)}</b></>}</span></span>
                    {(kind === "receipt" || kind === "reco") && !anywhere(l.code) && <input value={l.rate} onChange={(e) => set({ rate: digits(e.target.value) })} inputMode="decimal" placeholder="تكلفة الوحدة" aria-label={`تكلفة الوحدة ${l.code}`} className={`${field} w-32 font-numbers`} />}
                    <input value={l.qty} onChange={(e) => set({ qty: digits(e.target.value) })} inputMode="decimal" placeholder={kind === "reco" ? "المعدود" : "الكمية"} aria-label={`الكمية ${l.code}`} className={`${field} w-28 font-numbers !text-[18px] font-bold ${over ? "!border-statusRed" : ""}`} />
                    <button type="button" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} aria-label={`شيل ${l.code}`} className={`${btnPlain} min-h-[44px] ${fixed?.lines ? "hidden" : ""}`}>✕</button>
                  </div>
                );
              })}
              {!fixed?.lines && <ItemPicker items={data.items.filter((i) => (!fixed?.groups || fixed.groups(i.group) || (has(i.code) ?? 0) !== 0) && !lines.some((l) => l.code === i.code) && i.code !== product?.code && (kind === "receipt" || kind === "reco" || !warehouse || (has(i.code) ?? 0) > 0))} onPick={(i) => setLines((ls) => [...ls, { code: i.code, qty: "", rate: "" }])} stock={(code) => has(code)} placeholder={kind === "pack" ? "➕ ضيف خامة…" : "➕ ضيف صنف…"} />}
            </div>
            <Label text="السبب (لازم)">
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={field} />
              <span className="flex flex-wrap gap-1.5 pt-1">{(fixed?.reasons ?? REASONS[kind] ?? []).map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="min-h-[36px] rounded-full border border-cardBorder px-3 text-[13px] text-gray-300 hover:bg-cardBorder max-[1023px]:min-h-[44px]">{r}</button>)}</span>
            </Label>
          </>
        )}
        {!preview && !result && <button type="button" onClick={() => run(false)} disabled={busy || !ready} className={`${btnMain} min-h-[48px]`}>{busy ? "لحظة…" : "راجع قبل ← بعد"}</button>}
        {error && !result && <Problem text={error} />}
      </div>
    </Modal>
  );
}

// 🔁 تحويل بين مخازن: من · لـ · الصنف · العدد ← تأكيد ← تم - a transfer: from, to, item, quantity → confirm → done
export function TransferDialog({ data, onClose }: { data: StockPayload; onClose: () => void }) {
  const key = useRef(newKey());
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("");
  const [preview, setPreview] = useState<StockPreview | null>(null);
  const [result, setResult] = useState<StockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = (c: string) => data.bins.find((b) => b.code === c && b.warehouse === from)?.qty ?? 0;
  const item = data.items.find((i) => i.code === code);
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    const input: StockInput = { kind: "transfer", key: key.current, date: data.today, reason: "تحويل بين مخازن", warehouse: from, to, items: [{ code, qty: Number(qty) }] };
    try {
      if (save) {
        setResult((await postJson<{ result: StockResult }>("/api/control/stock", { confirm: true, input })).result);
        keepFresh();
      } else setPreview((await postJson<{ preview: StockPreview }>("/api/control/stock/preview", { input })).preview);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const ready = from && to && from !== to && item && Number(qty) > 0;
  return (
    <Modal title={TITLES.transfer} onClose={busy ? () => {} : onClose}>
      <div data-transfer className="flex flex-col gap-4">
        {result ? (
          <Done result={result} onClose={onClose} text="اتحوّل" />
        ) : preview ? (
          <>
            <Review p={preview} data={data} />
            <div className="flex gap-2">
              <button type="button" onClick={() => run(true)} disabled={busy || !!preview.problem} className={`${btnGreen} min-h-[48px] flex-1`}>{busy ? "بيتسجل…" : "✅ أكّد التحويل"}</button>
              <button type="button" onClick={() => (setPreview(null), setError(null))} disabled={busy} className={`${btnPlain} min-h-[48px]`}>رجوع</button>
            </div>
          </>
        ) : (
          <>
            <Warehouses data={data} label="من مخزن" value={from} onChange={(v) => (setFrom(v), setCode(""))} />
            <Warehouses data={data} label="لمخزن" value={to} onChange={setTo} />
            {from && from === to && <Problem text="المخزنين زي بعض" />}
            <div className="flex flex-col gap-1 text-[14px] font-bold text-gray-300">
              الصنف
              {item ? (
                <button type="button" onClick={() => setCode("")} className={`${btnPlain} !justify-start text-start`}>{item.name}<span className="ms-auto shrink-0 text-[13px] text-gray-400">موجود <b className="font-numbers text-gray-100">{fmt(has(code))}</b> {item.uom}</span></button>
              ) : from ? (
                <ItemPicker items={data.items.filter((i) => has(i.code) > 0)} onPick={(i) => setCode(i.code)} stock={has} placeholder="🔎 اختار الصنف…" />
              ) : (
                <p className={`${field} text-gray-500`}>اختار المخزن الأول</p>
              )}
            </div>
            <Label text="العدد"><input value={qty} onChange={(e) => setQty(digits(e.target.value))} inputMode="decimal" className={`${field} font-numbers !text-[20px] ${item && Number(qty) > has(code) ? "!border-statusRed" : ""}`} /></Label>
            <button type="button" onClick={() => run(false)} disabled={busy || !ready} className={`${btnMain} min-h-[50px] !text-[18px]`}>{busy ? "لحظة…" : "🔁 حوّل"}</button>
          </>
        )}
        {error && !result && <Problem text={error} />}
      </div>
    </Modal>
  );
}

// 🏬 مخزن جديد. لو ERPNext رفض: خطوات عمله بالإيد - a new warehouse; when ERPNext refuses, the steps to make it by hand
export function WarehouseDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<StockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult((await postJson<{ result: StockResult }>("/api/control/stock", { confirm: true, newWarehouse: name })).result);
      onDone();
    } catch (e) {
      setError(errorText(e));
      setSure(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="🏬 مخزن جديد" onClose={busy ? () => {} : onClose}>
      <form data-new-warehouse onSubmit={(e) => (e.preventDefault(), sure ? void save() : setSure(true))} className="flex flex-col gap-4">
        {result ? (
          <Done result={result} onClose={onClose} text="المخزن اتعمل" />
        ) : (
          <>
            <Label text="اسم المخزن"><input value={name} autoFocus disabled={busy} onChange={(e) => (setName(e.target.value), setSure(false))} placeholder="مثلا: مخزن الفرع" maxLength={80} className={`${field} !text-[18px]`} /></Label>
            {sure && <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[16px] font-bold text-statusAmber">هيتعمل مخزن «{name.trim()}» في ERPNext. متأكد؟</p>}
            <button type="submit" disabled={busy || name.trim().length < 3} className={`${sure ? btnGreen : btnMain} min-h-[50px] !text-[18px]`}>{busy ? "بيتعمل…" : sure ? "✅ أكّد واعمله" : "➕ اعمل المخزن"}</button>
          </>
        )}
        {error && <div className="whitespace-pre-line"><Problem text={error} /></div>}
      </form>
    </Modal>
  );
}

export function ChangeDialog({ action, move, data, onClose }: { action: "edit" | "cancel"; move: StockMove; data: StockPayload; onClose: () => void }) {
  const key = useRef(newKey());
  const [doc, setDoc] = useState<StockDoc | null>(null);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [date, setDate] = useState(move.date);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [preview, setPreview] = useState<StockPreview | null>(null);
  const [result, setResult] = useState<StockResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (action !== "edit") return;
    let on = true;
    getJson<{ doc: StockDoc }>(`/api/control/stock?doctype=${encodeURIComponent(move.doctype)}&name=${encodeURIComponent(move.name)}`)
      .then(({ doc: d }) => { if (on) { setDoc(d); setDate(d.date); setQtys(Object.fromEntries(d.lines.map((l) => [String(l.idx), String(l.qty)]))); } })
      .catch((e) => on && setError(errorText(e)));
    return () => { on = false; };
  }, [action, move.doctype, move.name]);
  const change = (): StockChange => {
    const base = { doctype: move.doctype, name: doc?.name ?? move.name, key: key.current, reason };
    return action === "cancel" ? { action, ...base } : { action, ...base, date, qtys: Object.fromEntries(Object.entries(qtys).map(([k, v]) => [k, Number(v)])) };
  };
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (save) {
        setResult((await postJson<{ result: StockResult }>("/api/control/stock", { confirm: typed, change: change() })).result);
        keepFresh();
      } else setPreview((await postJson<{ preview: StockPreview }>("/api/control/stock/preview", { change: change() })).preview);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const wh = (w: string | null) => (w ? data.warehouses.find((x) => x.name === w)?.title ?? w : "");
  return (
    <Modal title={<>{action === "edit" ? "✏️ تعديل" : "🗑️ إلغاء"} <bdi>{doc?.name ?? move.name}</bdi></>} onClose={busy ? () => {} : onClose} wide={action === "edit"}>
      <div className="flex flex-col gap-4">
        {result ? (
          <Done result={result} onClose={onClose} text={action === "edit" ? "اتعدل" : "اتلغى والرصيد رجع"} />
        ) : preview ? (
          <>
            <Review p={preview} data={data} />
            {!preview.problem && <Label text='اكتب "تأكيد" عشان تكمل'><input value={typed} onChange={(e) => setTyped(e.target.value)} className={field} /></Label>}
            <div className="flex gap-2">
              <button type="button" onClick={() => run(true)} disabled={busy || !!preview.problem || typed.trim() !== "تأكيد"} className={`${action === "cancel" ? btnRed : btnGreen} min-h-[48px] flex-1`}>{busy ? "بيتنفذ…" : action === "edit" ? "✅ نفّذ التعديل" : "🗑️ الغي المستند"}</button>
              <button type="button" onClick={() => (setPreview(null), setError(null))} disabled={busy} className={`${btnPlain} min-h-[48px]`}>رجوع</button>
            </div>
          </>
        ) : (
          <>
            {move.source === "manual" && <p role="alert" className="rounded-xl border-2 border-statusRed bg-statusRed/15 px-3 py-3 text-[17px] font-extrabold text-statusRed">⚠️ اتعمل يدوي بواسطة {move.owner}</p>}
            {action === "edit" && !doc && !error && <p className="py-4 text-center text-gray-400">جاري التحميل…</p>}
            {doc && (
              <>
                <p className="text-[14px] text-gray-400">التعديل = إلغاء المستند وعمل نسخة جديدة منه في ERPNext. صفر = شيل السطر.</p>
                {doc.lines.map((l) => (
                  <div key={l.idx} className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/40 px-3 py-2">
                    <span className="min-w-0 flex-1 text-[15px] font-bold text-white">{l.name} <span className="block text-[12px] font-normal text-gray-400">{l.uom} · {l.from && l.to ? `${wh(l.from)} ← ${wh(l.to)}` : wh(l.from ?? l.to)} · كان <span className="font-numbers">{fmt(l.qty)}</span></span></span>
                    <input value={qtys[String(l.idx)] ?? ""} onChange={(e) => setQtys((q) => ({ ...q, [String(l.idx)]: digits(e.target.value) }))} inputMode="decimal" aria-label={`الكمية ${l.name}`} className={`${field} w-28 font-numbers !text-[18px] font-bold`} />
                  </div>
                ))}
                <Label text="التاريخ"><input type="date" value={date} max={data.today} onChange={(e) => setDate(e.target.value)} className={`${field} font-numbers`} /></Label>
              </>
            )}
            <Label text="السبب (لازم)"><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={field} /></Label>
            <button type="button" onClick={() => run(false)} disabled={busy || reason.trim().length < 3 || (action === "edit" && (!doc || Object.values(qtys).some((v) => v === "")))} className={`${btnMain} min-h-[48px]`}>{busy ? "لحظة…" : "راجع قبل ← بعد"}</button>
          </>
        )}
        {error && !result && <Problem text={error} />}
      </div>
    </Modal>
  );
}
