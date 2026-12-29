"use client";

// "فاتورة جديدة": العميل (بحث، عملاء المندوب الأول، عميل جديد)، الأصناف كروت كبيرة (+/− وكميات سريعة، مش أكتر من رصيد
// العربية)، الدفع (كاش / آجل / جزء)، خصم لو مسموح، والملخص. كله بالضغط، والكتابة في البحث بس
// "فاتورة جديدة": customer (search, the rep's recent first, new customer), big item cards (+/− and quick quantities,
// never above the van stock), payment (cash / credit / part), a discount when allowed, and the summary. All taps; typing
// only in the search
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Minus, Plus, Search, UserPlus, X } from "lucide-react";
import Keypad from "../operator/Keypad";
import { RepCustomer, RepOptions, RepPartMethod, RepPayMethod, RepPayTarget, RepProduct, RepReceipt, RepSaleKind, RepSellUnit } from "@/lib/rep-types";
import { priceInvoice, priceRetailCart } from "@/lib/price-book";
import { sackTotals } from "@/lib/sack-text";
import { codeOfKey } from "@/lib/rep-item-key";
import { bagKey, isBagKey, isWeight, kgPer, loadText, MAX_SACKS, NO_PRICE, NO_STOCK, plainKey, qtyOk, RETAIL, round6, stockText, UNIT_LABEL, unitKey, unitOfKey, weightText, wholeBags, type SaleSource } from "@/lib/retail";
import FactoryShare from "./FactoryShare";
import { tierRange, type GroupState } from "@/lib/price-tiers";
import { OldPrice, TierStrip } from "../prices/TierStrip";
import ItemArt from "../ItemArt";
import { money } from "./api";
import NewCustomer from "./NewCustomer";
import PrinterBar from "./PrinterBar";
import { showActions, showMissing } from "./scrollTo";

export type Cart = Record<string, number>; // item code → qty
// الدفع: نقدي / فودافون كاش / انستاباي / ⏳ تحويل آجل (كله) / آجل / تقسيم (كذا جزء من دول، والباقي آجل)
// Payment: cash / Vodafone Cash / InstaPay / a later transfer (all of it) / credit / split (several parts; the rest is credit)
export type PayMode = RepPartMethod | "credit" | "part";
// جزء من الدفع على الموبايل (المبلغ كلام عشان الكيبورد) - one payment part on the phone (the amount is text for the keypad)
export type DraftPart = { method: RepPartMethod; target: string | null; amount: string; ref: string };
export const emptyPart = (method: RepPartMethod = "cash"): DraftPart => ({ method, target: null, amount: "", ref: "" });
export type Draft = {
  customer: RepCustomer | null;
  cart: Cart;
  pay: PayMode;
  partMethod: RepPartMethod; // طريقة الجزء المدفوع - how the part is paid
  target: string | null; // المحفظة / الحساب (فودافون كاش / انستاباي) - the wallet / account
  payRef: string; // رقم العملية (اختياري) - the transaction number (optional)
  partPaid: string;
  parts: DraftPart[]; // ✂️ تقسيم - split
  // الخصم: مبلغ ج.م أو نسبة %، والسبب (زرار + كلام)، ورقم المدير لو أكبر من المسموح
  // The discount: an EGP amount or a %, the reason (chip + text), and the manager PIN when above the limit
  discountMode: "amount" | "percent";
  discount: string;
  discountReason: string;
  discountNote: string;
  managerPin: string;
  // ➕ إضافة على فاتورة متسجلة النهارده (فاتورة جديدة مربوطة بيها): العميل ثابت، ومفيش خصم - an add-on to a saved invoice
  addTo?: { name: string; total: number } | null;
  // 🏭 المصنع: نوع الفاتورة، ومخزن الشكاير، والأسعار اللي اتكتبت - the factory: the invoice kind, the sack warehouse, the typed prices
  source?: SaleSource; // 🏪 قطاعي / 🏭 الرئيسي (من غيره = الرئيسي)؛ مفتاح الكيس في cart = الكود + "#bag" - the source (none = main); a bag's cart key = the code + "#bag"
  kind?: RepSaleKind;
  warehouse?: string | null;
  rates?: Record<string, string>;
  weights?: Record<string, WeightEntry>; // ⚖️ كود الصنف ← اللي اتكتب في سطر الوزن - the item code → what was typed on its weight line
};
// ⚖️ عدد الشكاير، والوزن الكلي أو وزن الشيكارة الواحدة (each) - the sacks, and the total weight or one sack's (each)
export type WeightEntry = { unit: "kg" | "ton"; sacks: string; kg: string; each: boolean };
export const kgOf = (w: WeightEntry) => round6((Number(w.kg) || 0) * (w.each ? Number(w.sacks) || 0 : 1));
export const emptyDraft = (): Draft => ({
  customer: null, cart: {}, pay: "cash", partMethod: "cash", target: null, payRef: "", partPaid: "", parts: [emptyPart()],
  discountMode: "amount", discount: "", discountReason: "", discountNote: "", managerPin: "",
});

// ⚖️ سطر الوزن ← الكمية في السلة بوحدة السعر (كيلو أو طن)، سطر واحد للصنف - the weight line → the cart quantity in the priced unit; one line per item
export function withWeight(d: Draft, code: string, w: WeightEntry | null): Draft {
  const cart = { ...d.cart };
  const weights = { ...d.weights };
  delete cart[unitKey(code, "kg")];
  delete cart[unitKey(code, "ton")];
  delete weights[code];
  if (w) {
    weights[code] = w;
    const qty = round6(kgOf(w) / kgPer(w.unit));
    if (qtyOk(qty, w.unit)) cart[unitKey(code, w.unit)] = qty;
  }
  return { ...d, cart, weights };
}

// 🛍️ فاتورة شكاير: الأصناف = الشكاير برصيد المخزن المختار وسعرها (المكتوب أو القايمة). غير كده الأوبشنز زي ما هي
// A sack invoice: the items are the sacks with the chosen warehouse's stock and their price (typed or list). Otherwise unchanged
export const typedRate = (d: Draft, code: string): number | null => {
  const t = d.rates?.[code];
  const v = t === undefined || t === "" ? 0 : Number(t);
  return v > 0 ? Math.round(v * 100) / 100 : null;
};
// 🛍️⚖️ الشكاير قسم، والخشب والضرس بالوزن قسم - sacks in one section, wood and ضرس by weight in another
const sackSections = (list: RepProduct[] | undefined) => ((list ?? []).some((p) => p.section === 1) ? { sections: ["🛍️ شكاير الفحم", "⚖️ بالوزن — خشب وضرس"], sectionNotes: [] } : { sections: [], sectionNotes: [] });
const unitIn = (p: RepProduct | undefined, key: string) => p?.units?.find((u) => u.unit === unitOfKey(key));
export function formOptions(options: RepOptions, d: Draft): RepOptions {
  // 🏪 القطاعي: أصنافه ورصيده هو، بنفس أسعار المصنع - retail: its own items and stock at the factory's prices
  if (d.source === "retail") return { ...options, products: (d.kind === "sacks" ? options.retail?.sacks : options.retail?.products) ?? [], ...(d.kind === "sacks" ? sackSections(options.retail?.sacks) : {}) };
  if (d.kind !== "sacks" || !options.sacks) return options;
  const wh = d.warehouse ?? options.sacks.warehouses[0]?.id;
  return {
    ...options,
    products: options.sacks.products.map((p) => (p.stocks ? { ...p, stock: Math.max(0, p.stocks[wh] ?? 0) } : p)), // الخشب رصيده من مخزن الخامات - wood's stock is the raw store's
    ...sackSections(options.sacks.products),
    quickQty: options.sacks.quickQty,
  };
}

// سبب الخصم مكتوب سطر واحد - the discount reason on one line
export const reasonOf = (d: Draft) => [d.discountReason, d.discountNote.trim()].filter(Boolean).join(" — ").slice(0, 120);

export const METHOD_LABEL: Record<RepPartMethod, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي", transfer: "تحويل آجل" };
// فلوس دخلت دلوقتي (مش تحويل آجل) - money received now (not a later transfer)
export const isMoney = (m: RepPartMethod): m is RepPayMethod => m !== "transfer";
// المحافظ / الحسابات بتاعة الطريقة دي - the wallets / accounts for a method
export const targetsFor = (options: RepOptions, method: RepPartMethod): RepPayTarget[] =>
  method === "transfer" ? [] : method === "cash" ? [options.payTargets.cash] : options.payTargets[method];
// انستاباي = حساب واحد (من غير اختيار)؛ الباقي اللي اتختار - InstaPay = one account (no picker); the rest as picked
export const targetOf = (options: RepOptions, method: RepPartMethod, picked: string | null): string | null =>
  method === "cash" || method === "transfer" ? null : method === "instapay" ? options.payTargets.instapay[0]?.id ?? null : picked;
// أرقام فودافون كاش للمحفظة اللي اتختارت - the chosen wallet's Vodafone Cash numbers
export const numbersOf = (options: RepOptions, method: RepPartMethod, target: string | null): string[] =>
  method === "vodafone" || method === "instapay" ? options.payTargets[method].find((w) => w.id === target)?.numbers ?? [] : [];

// "فودافون كاش — كاش كريم عوض · رقم 123" للفاتورة - for the receipt
export function methodText(options: RepOptions, method: RepPartMethod | null, target: string | null, ref: string): string | null {
  if (!method) return null;
  if (method === "transfer") return METHOD_LABEL.transfer;
  const t = method === "cash" ? null : targetsFor(options, method).find((x) => x.id === targetOf(options, method, target));
  return [method === "cash" ? METHOD_LABEL.cash : `${METHOD_LABEL[method]}${t ? ` — ${t.label}` : ""}`, ref.trim() && `رقم ${ref.trim()}`].filter(Boolean).join(" · ");
}

// 🏦 انستاباي: حساب واحد بيتعرض (من غير اختيار) - InstaPay: the one account, shown (no picker)
function InstapayAccount({ options }: { options: RepOptions }) {
  const a = options.payTargets.instapay[0];
  if (!a) return null;
  return (
    <p className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${a.problem ? "border-statusRed/50 bg-statusRed/10 text-statusRed" : "border-statusGreen/50 bg-statusGreen/10 text-statusGreen"}`}>
      🏦 على حساب: {a.label}
      {a.problem && <span className="block text-[13px] font-normal">⚠ {a.problem}</span>}
    </p>
  );
}


// الإجماليات من أسعار يوم priceDate بشرايح الكمية (lib/price-book.ts، نفس حساب السيرفر، والسيرفر بيحسبها تاني قبل الحفظ)
// The totals at priceDate's prices with the quantity tiers (lib/price-book.ts, the server's own math; it recomputes before saving)
export function totalsOf(draft: Draft, products: RepProduct[], options: RepOptions | undefined, priceDate: string) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  const cart = Object.entries(draft.cart).filter(([, q]) => q > 0);
  const retail = draft.source === "retail";
  const listRate = (key: string) => unitIn(byCode.get(plainKey(key)), key)?.rate ?? (unitOfKey(key) ? null : byCode.get(key)?.rate) ?? null;
  // ⚖️ سطر بالوزن: الكيلوهات وعدد الشكاير - a by-weight line: its kilos and sacks
  const weightOf = (key: string, qty: number) => {
    const unit = unitOfKey(key);
    return isWeight(unit) ? { kg: round6(qty * kgPer(unit)), sacks: Number(draft.weights?.[plainKey(key)]?.sacks) || 0 } : {};
  };
  const priceOf = (key: string) => draft.kind === "sacks"
    ? typedRate(draft, key) ?? listRate(key) // ⚖️ سعر الوحدة، أو اللي اتكتب للسطر ده - the unit's price, or the one typed for this line
    : (isBagKey(key) ? byCode.get(plainKey(key))?.bag?.rate : byCode.get(key)?.rate) ?? null;
  // 🏪 القطاعي: الباكت بشرايحه، والكيس والشيكارة بسعرهم - retail: packets at their tiers, bags and sacks at their price
  const shop = retail ? priceRetailCart(cart.map(([key, qty]) => ({ key, name: byCode.get(plainKey(key))?.name ?? plainKey(key), qty, rate: priceOf(key) })), draft.kind === "sacks", priceDate) : null;
  // الشكاير: كل سطر × سعره - sacks: each line × its price
  const sacks = !retail && draft.kind === "sacks" ? sackTotals(cart.map(([code, qty]) => ({ code, qty, rate: priceOf(code) }))) : null;
  const priced = priceInvoice(sacks || shop ? [] : cart.map(([code, qty]) => ({ key: code, qty, name: byCode.get(code)?.name ?? code, rate: byCode.get(code)?.rate ?? null })), priceDate);
  const lines: { code: string; name: string; unit?: string; qty: number; rate: number; base: number; amount: number; kg?: number; sacks?: number }[] = shop
    ? shop.lines.map((l) => ({ ...l, unit: unitOfKey(l.code) ? UNIT_LABEL[unitOfKey(l.code)!] : draft.kind === "sacks" ? "شيكارة" : byCode.get(plainKey(l.code))?.single ? "كيس" : "باكت", ...(draft.kind === "sacks" ? { base: listRate(l.code) ?? 0, ...weightOf(l.code, l.qty) } : {}) }))
    : sacks
      ? sacks.lines.map((l) => ({ code: l.code, name: byCode.get(plainKey(l.code))?.name ?? plainKey(l.code), qty: l.qty, rate: l.rate, base: listRate(l.code) ?? l.rate, amount: l.amount, ...(unitOfKey(l.code) ? { unit: UNIT_LABEL[unitOfKey(l.code)!], ...weightOf(l.code, l.qty) } : {}) }))
      : priced.lines.map((l) => ({ code: l.id, name: l.name, qty: l.qty, rate: l.price, base: l.base, amount: l.total }));
  const subtotal = shop?.total ?? sacks?.total ?? priced.total;
  // النسبة بتتحسب من الإجمالي قبل الخصم - a percent is taken from the total before the discount
  const value = Math.max(0, Number(draft.discount) || 0);
  const discount = Math.min(subtotal, Math.round((draft.discountMode === "percent" ? (subtotal * value) / 100 : value) * 100) / 100);
  const total = Math.round((subtotal - discount) * 100) / 100;
  // الأجزاء: كل جزء بمبلغه (تقسيم)، أو جزء واحد بالإجمالي كله (كاش / فودافون / انستاباي) - the parts
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const targetFor = (m: RepPartMethod, picked: string | null) => (options ? targetOf(options, m, picked) : m === "cash" || m === "transfer" ? null : picked);
  const parts: { method: RepPartMethod; target: string | null; amount: number; ref: string }[] =
    draft.pay === "credit"
      ? []
      : draft.pay === "part"
        ? (draft.parts ?? []).map((p) => ({ method: p.method, target: targetFor(p.method, p.target), amount: r2(Math.max(0, Number(p.amount) || 0)), ref: p.method === "transfer" ? "" : p.ref.trim() })).filter((p) => p.amount > 0)
        : total > 0
          ? [{ method: draft.pay as RepPartMethod, target: targetFor(draft.pay as RepPartMethod, draft.target), amount: total, ref: draft.pay === "transfer" ? "" : draft.payRef.trim() }]
          : [];
  const partsSum = r2(parts.reduce((t, p) => t + p.amount, 0));
  const over = partsSum > total + 0.001; // المدفوع أكبر من الإجمالي - paid more than the total
  // ⏳ تحويل آجل مش مدفوع: بيفضل من الباقي (في ERPNext باقي على الفاتورة) - a later transfer isn't paid: it stays in the remaining
  const moneySum = r2(parts.filter((p) => isMoney(p.method)).reduce((t, p) => t + p.amount, 0));
  const paid = Math.min(total, moneySum);
  const transfer = r2(Math.max(0, Math.min(total - paid, partsSum - moneySum)));
  // الطريقة اللي الفلوس دخلت بيها (null = مفيش فلوس دخلت)؛ في التقسيم = أول جزء فلوس - how the money came in (the first money part)
  const method: RepPayMethod | null = paid <= 0 ? null : (parts.find((p) => isMoney(p.method))?.method as RepPayMethod | undefined) ?? null;
  const percent = subtotal > 0 ? (discount / subtotal) * 100 : 0;
  const remaining = r2(total - paid);
  // credit = الآجل العادي (من غير التحويل) - plain credit (without the transfer)
  return { lines, states: shop?.states ?? priced.states, subtotal, discount, discountValue: value, percent, total, paid, method, parts, over, remaining, transfer, credit: r2(remaining - transfer) };
}

function CustomerPicker({
  wide,
  options,
  onPick,
  onClose,
}: {
  wide: boolean;
  options: RepOptions;
  onPick: (c: RepCustomer, warning?: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "").toLowerCase();
  const byId = useMemo(() => new Map(options.customers.map((c) => [c.id, c])), [options.customers]);
  const recent = options.recent.map((id) => byId.get(id)).filter(Boolean) as RepCustomer[];
  // 🏭 المصنع: الموزعين وعملاء المصنع تحت الأخيرين على طول (من غير بحث)، والبحث بيلاقي كل العملاء
  // The factory: the distributors and its own customers under the recent ones (no search needed); the search finds everyone
  const factory = !!options.rep.factory;
  const mine = factory ? options.customers.filter((c) => c.own && !c.distributor && !options.recent.includes(c.id)).slice(0, 80) : [];
  const distributors = factory ? options.customers.filter((c) => c.distributor && !options.recent.includes(c.id)) : [];
  // البحث بالاسم أو الموبايل أو المنطقة / العنوان - search by name, mobile or area / address
  const found = useMemo(() => {
    const key = norm(q);
    if (!key) return [];
    return options.customers
      .filter((c) => norm(c.name).includes(key) || norm(c.id).includes(key) || (c.phone ?? "").includes(q.trim()) || norm(c.address ?? c.area ?? "").includes(key))
      .slice(0, 60);
  }, [q, options.customers]);

  if (creating) {
    return <NewCustomer options={options} initialName={q.trim()} onCreated={(c, warning) => onPick(c, warning)} onBack={() => setCreating(false)} onClose={onClose} />;
  }

  const Row = ({ c }: { c: RepCustomer }) => (
    <button type="button" onClick={() => onPick(c)} className="flex w-full items-center gap-3 rounded-xl border border-cardBorder bg-card/80 px-4 py-3 text-start active:bg-white/10">
      <span className="flex-1 min-w-0">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[18px] font-bold text-white">{c.name}</span>
          {c.distributor && <span className="shrink-0 rounded-md border border-cyan-400/60 bg-cyan-400/15 px-1.5 text-[12px] font-black leading-[20px] text-cyan-300">موزع</span>}
        </span>
        {/* المنطقة / العنوان تحت الاسم - the area / address under the name */}
        {(c.address || c.area) && <span className="line-clamp-2 text-[14px] text-gray-400">📍 {c.address ?? c.area}</span>}
        {c.phone && <span dir="ltr" className="block text-[14px] font-numbers text-gray-400 text-end">{c.phone}</span>}
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true">
      <div className={`mx-auto flex w-full flex-1 min-h-0 flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 ${wide ? "max-w-[1200px]" : "max-w-[560px]"}`}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">اختار العميل</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>
        <label className="flex h-14 items-center gap-2 rounded-2xl border border-cardBorder bg-card px-4 focus-within:border-brandOrange">
          <Search size={20} className="text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر بالاسم أو الموبايل أو المنطقة" className="flex-1 bg-transparent text-[18px] text-white outline-none" autoFocus />
        </label>
        <button type="button" onClick={() => setCreating(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-statusGreen/60 text-[17px] font-bold text-statusGreen">
          <UserPlus size={20} /> عميل جديد
        </button>
        <div className={`flex-1 min-h-0 overflow-y-auto gap-2 pb-4 ${wide ? "grid grid-cols-2 content-start [&>p]:col-span-full min-[1500px]:grid-cols-3" : "flex flex-col"}`}>
          {q.trim() ? (
            found.length ? found.map((c) => <Row key={c.id} c={c} />) : <p className="py-6 text-center text-gray-400">مفيش عميل بالاسم ده</p>
          ) : (
            <>
              {recent.length > 0 && <p className="text-[14px] font-bold text-gray-400">عملائك الأخيرين</p>}
              {recent.map((c) => (
                <Row key={c.id} c={c} />
              ))}
              {distributors.length > 0 && <p className="pt-2 text-[14px] font-bold text-gray-400">الموزعين</p>}
              {distributors.map((c) => (
                <Row key={c.id} c={c} />
              ))}
              {mine.length > 0 && <p className="pt-2 text-[14px] font-bold text-gray-400">عملاء المصنع</p>}
              {mine.map((c) => (
                <Row key={c.id} c={c} />
              ))}
              <p className="pt-2 text-[14px] text-gray-400">اكتب في البحث عشان تلاقي باقي العملاء ({options.customers.length})</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// "زوّد 2 باكت والسعر ينزل لـ 525": بيتكتب دايما (نفس الارتفاع) عشان الكروت متتحركش تحت إيد المندوب
// The upsell line: always there (same height), so the cards don't move under the rep's finger
function TierNudge({ s }: { s: GroupState }) {
  const { tiers } = s.group;
  const best = !s.next;
  return (
    <p className={`mt-1 text-[15px] font-extrabold leading-[1.6] ${best ? "text-yellow-300" : s.count > 0 ? "text-[#ffd7ad]" : "text-gray-400"}`} aria-live="polite">
      {best ? (
        "🔥 ده أحسن سعر"
      ) : s.count > 0 ? (
        <>
          ✨ زوّد <span className="font-numbers">{s.next!.need}</span> باكت والسعر ينزل لـ <span className="font-numbers">{money(s.next!.price)}</span>
        </>
      ) : (
        <>
          شكّل المقاسات: <span className="font-numbers" dir="ltr">{tierRange(tiers, 1)}</span> باكت = <span className="font-numbers">{money(tiers[1]?.price ?? tiers[0].price)}</span>
        </>
      )}
    </p>
  );
}

// price = سعر الشريحة الحالية، base = السعر من غير كمية (مشطوب لما الشريحة أرخص) - price = the current tier's, base = with no quantity (struck when cheaper)
// rate = 🏭 سعر الشيكارة ممكن يتكتب (المصنع بس) - rate = the sack price can be typed (factory only)
function ProductCard({ p, price, base, qty, onQty, quick, where = "في العربية", rate, soldOut = false }: { p: RepProduct; price: number | null; base: number | null; qty: number; onQty: (q: number) => void; quick: number[]; where?: string; soldOut?: boolean; rate?: { value: string; onChange: (v: string) => void } }) {
  const max = Math.floor(p.stock);
  const unregistered = p.registered === false || (price === null && !rate);
  const disabled = unregistered || max <= 0;
  const set = (q: number) => onQty(Math.max(0, Math.min(max, q)));
  // الصورة مش موجودة (لسه متحطتش): .jpg بنفس الاسم، وبعدين الأيقونة (نفس /prices) - a missing photo: same-name .jpg, then the icon
  const pics = p.image ? Array.from(new Set([p.image, p.image.replace(/\.png$/i, ".jpg")])) : [];
  const [pic, setPic] = useState(0);
  return (
    <div className={`rounded-2xl border p-3 flex flex-col gap-2 ${qty > 0 ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-card/80"} ${disabled ? "opacity-45" : ""}`}>
      <div className="flex items-center gap-3">
        <div className="h-[84px] w-[84px] shrink-0 rounded-2xl bg-white/[0.06] p-1 flex items-center justify-center overflow-hidden">
          {rate ? <span data-sack className="block h-full w-full"><ItemArt code={codeOfKey(p.code)} name={p.name} /></span> : pic < pics.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={pics[pic]} src={pics[pic]} alt="" className="h-full w-full object-contain" onError={() => setPic((n) => n + 1)} />
          ) : (
            <span className="text-[36px]">{p.icon ?? "📦"}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-extrabold text-white leading-tight">{p.name}{soldOut && !unregistered && max <= 0 && <SoldOut />}</p>
          <p className="text-[15px] text-gray-300">
            {rate ? (
              <>
                <span className="text-gray-400">{p.uom} · الموجود </span>
                <b className={`font-numbers ${max > 0 ? "text-gray-100" : "text-statusRed"}`}>{max}</b>
              </>
            ) : unregistered || price === null ? (
              <span className="font-bold text-statusAmber">مش متسجل في السيستم</span>
            ) : (
              <>
                <b className="font-numbers text-brandOrange">{money(price)}</b> ج.م{base !== null && base > price && <> <OldPrice value={base} /></>}
                <span className="text-gray-400"> · {where} </span>
                <b className={`font-numbers ${max > 0 ? "text-gray-100" : "text-statusRed"}`}>{max}</b>
              </>
            )}
          </p>
          {/* ✏️ سعر الشيكارة: القايمة، وممكن يتغيّر للسطر ده (بيتسجل) - the sack price: the list's, may be changed for this line (logged) */}
          {rate && max > 0 && (
            <label className={`mt-1 flex h-11 items-center gap-1.5 rounded-xl border bg-background/60 px-2.5 focus-within:border-brandOrange ${price === null && qty > 0 ? "border-statusRed" : "border-cardBorder"}`}>
              <span className="shrink-0 text-[13px] text-gray-400">السعر</span>
              <input
                value={rate.value}
                onChange={(e) => rate.onChange(e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 8))}
                disabled={p.fixedPrice}
                inputMode="decimal"
                dir="ltr"
                placeholder={p.rate ? String(p.rate) : "اكتبه"}
                aria-label={`سعر ${p.name}`}
                className="min-w-0 flex-1 bg-transparent text-center font-numbers text-[19px] font-extrabold text-brandOrange outline-none placeholder:text-gray-500"
              />
              <span className="shrink-0 text-[13px] text-gray-400">ج.م</span>
            </label>
          )}
          {rate && base !== null && price !== null && Math.abs(price - base) > 0.004 && (
            <p className="mt-0.5 text-[13px] font-bold text-statusAmber">
              ✏️ متغيّر — القايمة <span className="font-numbers">{money(base)}</span>{" "}
              <button type="button" onClick={() => rate.onChange("")} className="underline underline-offset-4">رجّعه</button>
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={disabled || qty <= 0} onClick={() => set(qty - 1)} className="h-12 w-12 max-[380px]:w-11 shrink-0 rounded-xl border border-cardBorder bg-background/60 flex items-center justify-center text-white disabled:opacity-40" aria-label="ناقص">
          <Minus size={22} />
        </button>
        <span className="min-w-[56px] max-[380px]:min-w-0 max-[380px]:flex-1 text-center font-numbers text-[26px] font-extrabold text-white">{qty}</span>
        <button type="button" disabled={disabled || qty >= max} onClick={() => set(qty + 1)} className="h-12 w-12 max-[380px]:w-11 shrink-0 rounded-xl bg-brandOrange text-white flex items-center justify-center disabled:opacity-40" aria-label="زيادة">
          <Plus size={22} />
        </button>
        <div className="ms-auto flex shrink-0 gap-1.5">
          {quick.map((n) => (
            <button key={n} type="button" disabled={disabled || qty >= max} onClick={() => set(qty + n)} className="h-12 min-w-[46px] max-[380px]:min-w-[44px] max-[380px]:px-1 rounded-xl border border-cardBorder bg-background/60 px-2 font-numbers text-[16px] font-bold text-gray-100 disabled:opacity-40">
              +{n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const SoldOut = () => <span data-sold-out className="ms-2 inline-block rounded-full bg-statusRed px-2 text-[13px] font-extrabold leading-[1.7] text-white">{NO_STOCK}</span>;

// 🏪 صنف القطاعي: سطر للباكت (بشريحته) وسطر للكيس لو ليه سعر، والاتنين من نفس الرصيد - a retail item: a packet row (at its tier) and a bag row when it has a
// price, both drawing on the same stock
function RetailCard({ p, price, base, cart, onQty }: { p: RepProduct; price: number | null; base: number | null; cart: Cart; onQty: (key: string, q: number) => void }) {
  const per = p.bag?.per ?? 1;
  const total = wholeBags(p.stock, per);
  const packs = cart[p.code] ?? 0;
  const bags = cart[bagKey(p.code)] ?? 0;
  const left = Math.max(0, total - packs * per - bags);
  const empty = total <= 0;
  const [broken, setBroken] = useState(false);
  const rows = [
    { key: p.code, label: p.single ? "كيس" : "باكت", rate: price, base, qty: packs, max: packs + Math.floor(left / per), problem: p.registered === false ? "لسه متعملش في ERPNext" : price ? null : NO_PRICE, quick: RETAIL.quickPackets },
    ...(p.bag && (!p.bag.problem || bags > 0) ? [{ key: bagKey(p.code), label: "كيس", rate: p.bag.rate, base: p.bag.rate, qty: bags, max: bags + left, problem: p.bag.problem, quick: RETAIL.quickBags }] : []),
  ];
  return (
    <div data-retail-item={plainKey(p.code)} className={`flex flex-col gap-2 rounded-2xl border p-3 ${packs + bags > 0 ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-card/80"} ${empty ? "opacity-50" : ""}`}>
      <div className="flex items-center gap-3">
        <div className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/[0.06] p-1">
          {/* نفس صور صفحة الأسعار - the same pictures as the prices page */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.image && !broken ? <img src={p.image} alt="" className="h-full w-full object-contain" onError={() => setBroken(true)} /> : <span className="text-[32px]">{p.icon ?? "📦"}</span>}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-extrabold leading-tight text-white">{p.name}{empty && <SoldOut />}</p>
          <p className="text-[15px] text-gray-400">
            في القطاعي <b className={`font-numbers ${empty ? "text-statusRed" : "text-gray-100"}`}>{p.single ? `${Math.floor(p.stock).toLocaleString("en-US")} كيس` : stockText(p.stock, p.bag?.per ?? null)}</b>
            {p.bag && <span className="text-[13px]"> · الباكت {per} كيس</span>}
          </p>
        </div>
      </div>
      {rows.map((r) => {
        const off = empty || !!r.problem;
        const set = (q: number) => onQty(r.key, Math.max(0, Math.min(r.max, q)));
        return (
          <div key={r.key} data-unit={r.label} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-background/40 px-2 py-1.5">
            <span className="min-w-[88px] flex-1">
              <b className="block text-[16px] leading-tight text-white">{r.label}</b>
              {r.problem ? <span className="text-[13px] font-bold text-statusAmber">{r.problem}</span> : <span className="text-[14px] text-gray-300"><b className="font-numbers text-brandOrange">{money(r.rate!)}</b> ج.م{r.base && r.base > r.rate! ? <> <s className="font-numbers text-[13px] text-gray-500">{money(r.base)}</s></> : null}</span>}
            </span>
            <button type="button" disabled={off || r.qty <= 0} onClick={() => set(r.qty - 1)} aria-label={`ناقص ${r.label}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-background/60 text-white disabled:opacity-40"><Minus size={20} /></button>
            <span data-qty className="w-10 text-center font-numbers text-[22px] font-extrabold text-white">{r.qty}</span>
            <button type="button" disabled={off || r.qty >= r.max} onClick={() => set(r.qty + 1)} aria-label={`زيادة ${r.label}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brandOrange text-white disabled:opacity-40"><Plus size={20} /></button>
            <span className="flex shrink-0 gap-1">
              {r.quick.filter((n) => n > 1).map((n) => (
                <button key={n} type="button" disabled={off || r.qty >= r.max} onClick={() => set(r.qty + n)} className="h-11 min-w-[40px] rounded-xl border border-cardBorder bg-background/60 px-1 font-numbers text-[15px] font-bold text-gray-100 disabled:opacity-40">+{n}</button>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ⚖️ شيكارة / خشب / ضرس: سطر للشيكارة لو ليها سعر، وسطر بالوزن لو فيه سعر كيلو أو طن، والكل من نفس الرصيد. السعر ممكن يتغيّر للسطر (بيتسجل)
// A sack / wood / ضرس item: a row by the sack when it has a price, and one by weight when it has a kilo or ton price, all drawing on one stock; a line's price
// may be changed (logged)
const digitsOf = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 9);
const amount3 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
type UnitCardProps = {
  p: RepProduct;
  where: string;
  cart: Cart;
  rates: Record<string, string>;
  weight: WeightEntry | null;
  onQty: (key: string, q: number) => void;
  onRate: (key: string, v: string) => void;
  onWeight: (w: WeightEntry | null) => void;
};
function UnitCard({ p, where, cart, rates, weight, onQty, onRate, onWeight }: UnitCardProps) {
  const units = p.units ?? [];
  const byWeight = units.filter((u) => isWeight(u.unit));
  const used = units.reduce((s, u) => s + (cart[unitKey(p.code, u.unit)] ?? 0) * u.factor, 0);
  const empty = p.stock <= 0;
  const picked = units.some((u) => (cart[unitKey(p.code, u.unit)] ?? 0) > 0);
  const wood = p.uom === RETAIL.units.ton;
  return (
    <div data-retail-item={p.code} className={`flex flex-col gap-2 rounded-2xl border p-3 ${picked ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-card/80"} ${empty ? "opacity-50" : ""}`}>
      <div className="flex items-center gap-3">
        <div className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/[0.06] p-1"><ItemArt code={codeOfKey(p.code)} name={p.name} /></div>
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-extrabold leading-tight text-white">{p.name}{empty && <SoldOut />}</p>
          <p className="text-[15px] text-gray-400">{where} <b className={`font-numbers ${empty ? "text-statusRed" : "text-gray-100"}`}>{amount3(p.stock)}</b> {wood ? "طن" : "شيكارة"}{!wood && <span className="text-[13px]"> · {p.uom}</span>}</p>
          {p.erpName && <p className="text-[13px] text-gray-500">{p.erpName}</p>}
        </div>
      </div>
      {units.filter((u) => !isWeight(u.unit)).map((u) => {
        const key = unitKey(p.code, u.unit);
        const qty = cart[key] ?? 0;
        const max = Math.max(0, Math.floor((u.factor > 0 ? (p.stock - used) / u.factor + qty : 0) + 1e-6));
        const off = empty || !!u.problem;
        const set = (q: number) => onQty(key, Math.max(0, Math.min(max, Math.round(q))));
        return (
          <div key={key} data-unit={u.label} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-background/40 px-2 py-1.5">
            <span className="min-w-[88px] flex-1">
              <b className="block text-[16px] leading-tight text-white">{u.label}</b>
              {u.problem ? <span className="text-[13px] font-bold text-statusAmber">{u.problem}</span> : <UnitPrice rate={u.rate!} typed={rates[key]} />}
            </span>
            <button type="button" disabled={off || qty <= 0} onClick={() => set(qty - 1)} aria-label={`ناقص ${u.label}`} className={stepBtn}><Minus size={20} /></button>
            <input
              value={qty ? String(qty) : ""}
              onChange={(e) => set(Number(digitsOf(e.target.value).replace(/\..*/, "")) || 0)}
              disabled={off}
              inputMode="numeric"
              dir="ltr"
              placeholder="0"
              aria-label={`كمية ${p.name} ${u.label}`}
              className={`${numberBox} w-[76px]`}
            />
            <button type="button" disabled={off || qty >= max} onClick={() => set(qty + 1)} aria-label={`زيادة ${u.label}`} className={plusBtn}><Plus size={20} /></button>
            {qty > 0 && !u.problem && <RateInput name={p.name} label={u.label} rate={u.rate!} value={rates[key] ?? ""} onChange={(v) => onRate(key, v)} />}
          </div>
        );
      })}
      {byWeight.length > 0 && <WeightRow p={p} units={byWeight} off={empty} left={p.stock - used} cart={cart} rates={rates} weight={weight} onWeight={onWeight} onRate={onRate} />}
    </div>
  );
}
const WEIGHT = "⚖️ بالوزن";
const stepBtn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-background/60 text-white disabled:opacity-40";
const plusBtn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brandOrange text-white disabled:opacity-40";
const numberBox = "h-11 shrink-0 rounded-xl border border-cardBorder bg-background/60 text-center font-numbers text-[20px] font-extrabold text-white outline-none placeholder:text-gray-500 focus:border-brandOrange disabled:opacity-40";
const isChanged = (typed: string | undefined, rate: number) => Number(typed) > 0 && Math.abs(Number(typed) - rate) > 0.004;
const UnitPrice = ({ rate, typed }: { rate: number; typed?: string }) => (
  <span className="text-[14px] text-gray-300"><b className={`font-numbers ${isChanged(typed, rate) ? "text-gray-500 line-through" : "text-brandOrange"}`}>{money(rate)}</b> ج.م</span>
);
function RateInput({ name, label, rate, value, onChange }: { name: string; label: string; rate: number; value: string; onChange: (v: string) => void }) {
  const changed = isChanged(value, rate);
  return (
    <label className={`flex h-11 basis-full items-center gap-2 rounded-xl border bg-background/60 px-2.5 focus-within:border-brandOrange ${changed ? "border-statusAmber" : "border-cardBorder"}`}>
      <span className="shrink-0 text-[13px] text-gray-400">سعر ال{label}</span>
      <input value={value} onChange={(e) => onChange(digitsOf(e.target.value))} inputMode="decimal" dir="ltr" placeholder={String(rate)} aria-label={`سعر ${name} ${label}`} className="min-w-0 flex-1 bg-transparent text-center font-numbers text-[18px] font-extrabold text-brandOrange outline-none placeholder:text-gray-500" />
      {changed ? <button type="button" onClick={() => onChange("")} className="shrink-0 text-[13px] font-bold text-statusAmber underline underline-offset-4">✏️ متغيّر — رجّعه</button> : <span className="shrink-0 text-[13px] text-gray-400">ج.م</span>}
    </label>
  );
}

// ⚖️ سطر بالوزن: عدد الشكاير + الوزن (الكل أو الشيكارة الواحدة)، والحساب بيظهر وهو بيكتب. المخزن بيتخصم بالوزن - a by-weight line: the sacks + the weight (in
// all, or of one sack) with the sum shown while typing. The stock moves by weight
type WeightRowProps = { p: RepProduct; units: RepSellUnit[]; off: boolean; left: number; cart: Cart; rates: Record<string, string>; weight: WeightEntry | null; onWeight: (w: WeightEntry | null) => void; onRate: (key: string, v: string) => void };
function WeightRow({ p, units, off, left, cart, rates, weight, onWeight, onRate }: WeightRowProps) {
  const u = units.find((x) => x.unit === weight?.unit) ?? units[0];
  const unit = u.unit as "kg" | "ton";
  const key = unitKey(p.code, unit);
  const w: WeightEntry = weight ?? { unit, sacks: "", kg: "", each: false };
  const kg = kgOf(w);
  const sacks = Number(w.sacks) || 0;
  const free = Math.max(0, Math.floor(((left + (cart[key] ?? 0) * u.factor) / u.factor) * kgPer(unit) * 1000 + 1e-3) / 1000); // الموجود بالكيلو - what's there, in kilos
  const over = kg > free + 1e-6;
  const rate = Number(rates[key]) > 0 ? Math.round(Number(rates[key]) * 100) / 100 : u.rate ?? 0;
  const set = (patch: Partial<WeightEntry>) => {
    const next = { ...w, unit, ...patch };
    onWeight(next.sacks || next.kg || next.unit !== units[0].unit ? next : null); // اختيار الطن بيفضل حتى قبل الوزن - picking the ton price holds before a weight is typed
  };
  const count = (v: string) => set({ sacks: v ? String(Math.min(MAX_SACKS, Number(v))) : "" });
  const mode = (each: boolean) => {
    // الوزن الكلي بيفضل زي ما هو لما يغيّر الطريقة - the total stays the same when the way changes
    if (each !== w.each) set({ each, kg: !kg || !sacks ? w.kg : String(each ? Math.round((kg / sacks) * 1000) / 1000 : kg) });
  };
  const blocked = off || !!u.problem;
  return (
    <div data-weight className="flex flex-col gap-2 rounded-xl bg-background/40 px-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[16px] text-white">⚖️ بالوزن</b>
        {u.problem ? <span className="text-[13px] font-bold text-statusAmber">{u.problem}</span> : units.length > 1 ? (
          <span className="flex gap-1.5" role="group" aria-label="السعر بإيه">
            {units.map((x) => (
              <button key={x.label} type="button" disabled={blocked} aria-pressed={x.unit === unit} onClick={() => set({ unit: x.unit as "kg" | "ton" })} className={`h-11 rounded-xl border px-2.5 text-[14px] font-bold disabled:opacity-40 ${x.unit === unit ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300"}`}>
                ال{x.label} <span className="font-numbers">{money(x.rate ?? 0)}</span>
              </button>
            ))}
          </span>
        ) : <span className="text-[14px] text-gray-300">ال{u.label} <UnitPrice rate={u.rate!} typed={rates[key]} /></span>}
        {weight && <button type="button" onClick={() => onWeight(null)} aria-label={`امسح وزن ${p.name}`} className="ms-auto flex h-11 w-11 items-center justify-center rounded-xl text-gray-400"><X size={20} /></button>}
      </div>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-[15px] font-bold text-gray-200">عدد الشكاير</span>
        <button type="button" disabled={blocked || sacks <= 1} onClick={() => count(String(sacks - 1))} aria-label="ناقص شيكارة" className={stepBtn}><Minus size={20} /></button>
        <input value={w.sacks} onChange={(e) => count(digitsOf(e.target.value).replace(/\..*/, "").replace(/^0+/, ""))} disabled={blocked} inputMode="numeric" dir="ltr" placeholder="0" aria-label={`عدد شكاير ${p.name}`} className={`${numberBox} w-[76px]`} />
        <button type="button" disabled={blocked} onClick={() => count(String(sacks + 1))} aria-label="زيادة شيكارة" className={plusBtn}><Plus size={20} /></button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex min-w-[165px] flex-1 rounded-xl border border-cardBorder p-0.5" role="group" aria-label="الوزن ده لإيه">
          {([[false, "الوزن كله"], [true, "وزن الشيكارة"]] as const).map(([each, label]) => (
            <button key={label} type="button" disabled={blocked} aria-pressed={w.each === each} onClick={() => mode(each)} className={`h-10 flex-1 rounded-[10px] px-1 text-[14px] font-bold disabled:opacity-40 ${w.each === each ? "bg-brandOrange/25 text-white" : "text-gray-400"}`}>{label}</button>
          ))}
        </span>
        <label className="flex shrink-0 items-center gap-1.5 text-[14px] text-gray-400">
          <input value={w.kg} onChange={(e) => set({ kg: digitsOf(e.target.value).replace(/(\.\d{3})\d+$/, "$1") })} disabled={blocked} inputMode="decimal" dir="ltr" placeholder="0" aria-label={`وزن ${p.name} بالكيلو`} className={`${numberBox} w-[92px] ${over ? "!border-statusRed" : ""}`} />
          كيلو
        </label>
      </div>
      {!blocked && weight && <div className="flex"><RateInput name={p.name} label={u.label} rate={u.rate!} value={rates[key] ?? ""} onChange={(v) => onRate(key, v)} /></div>}
      {over ? (
        <p data-weight-sum className="rounded-xl border border-statusRed/60 bg-statusRed/10 px-2.5 py-2 text-[15px] font-bold text-statusRed">الموجود <span className="font-numbers">{weightText(free)}</span> كيلو بس</p>
      ) : kg > 0 ? (
        <p data-weight-sum className="rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-2.5 py-2 text-[16px] font-extrabold text-white">
          {loadText(kg, sacks)} × <span className="font-numbers">{money(rate)}</span>{unit === "ton" && " للطن"} = <span className="font-numbers text-statusGreen">{money(Math.round((kg / kgPer(unit)) * rate * 100 + 1e-7) / 100)}</span> ج.م
        </p>
      ) : null}
    </div>
  );
}

export default function InvoiceForm({
  wide = false,
  lift = false,
  options: allOptions,
  priceDate,
  draft,
  setDraft,
  balance,
  onSave,
  saving,
  error,
  saved,
  printing,
  printError,
  onPrint,
  onFinish,
  onSettings,
}: {
  wide?: boolean; // 💻 المصنع على لابتوب: العميل والأصناف في عمود، والملخص والدفع والحفظ ثابتين في عمود - the factory on a laptop: customer + items in one column; summary, payment and save fixed in the other
  lift?: boolean; // عمود الملخص بيبدأ من جنب العنوان (56px فوق) - the summary column starts beside the title (56px up)
  options: RepOptions;
  priceDate: string; // أسعار أنهي يوم (القاهرة) - which day's prices (Cairo)
  draft: Draft;
  setDraft: (d: Draft) => void;
  balance: number | null | undefined; // undefined = بيتجاب - loading
  onSave: () => void;
  saving: boolean;
  error: string | null;
  saved: RepReceipt | null; // اتحفظت: الفورم مقفول لحد ما يطبع أو يخلص من غير ورق - saved: the form is locked until print / finish
  printing: boolean;
  printError: string | null;
  onPrint: () => void;
  onFinish: () => void;
  onSettings: () => void;
}) {
  const options = useMemo(() => formOptions(allOptions, { kind: draft.kind, warehouse: draft.warehouse, source: draft.source } as Draft), [allOptions, draft.kind, draft.warehouse, draft.source]);
  const retail = draft.source === "retail";
  const factory = !!options.rep.factory;
  const sacks = draft.kind === "sacks" && !retail ? allOptions.sacks : undefined;
  const [picking, setPicking] = useState(false);
  // تحذير بعد عميل جديد (زي "العنوان ما اتسجلش") - a warning after a new customer (e.g. the address didn't save)
  const [notice, setNotice] = useState<string | null>(null);
  const [pad, setPad] = useState<number | null>(null); // كيبورد مبلغ أنهي جزء - which part's amount keypad
  const [discountOpen, setDiscountOpen] = useState(false);
  // آخر رقم اتنسخ (علامة ✓ لثانيتين) - the last copied number (a ✓ for 2 seconds)
  const [copied, setCopied] = useState<string | null>(null);
  const copyNumber = (n: string) => {
    navigator.clipboard?.writeText(n).catch(() => {});
    setCopied(n);
    setTimeout(() => setCopied((c) => (c === n ? null : c)), 2000);
  };
  const t = totalsOf(draft, options.products, options, priceDate);
  // سعر كل كارت دلوقتي: شريحة مجموعته من اللي في الفاتورة (قبل يوم السريان = سعر ERPNext) - every card's price now: its group's
  // tier from what's in the invoice (before the effective date = the ERPNext price)
  const shelf = priceInvoice((draft.kind === "sacks" ? [] : options.products).map((p) => ({ key: p.code, name: p.name, qty: draft.cart[p.code] ?? 0, rate: p.rate })), priceDate);
  const cards = new Map(shelf.lines.map((l) => [l.id, l]));
  // الأصناف في أقسام بعناوين (نفس /prices): صغير · وسط · كبير · جامبو، وبعدين ربع · نص · كيلو · 2 كيلو · 3 كيلو
  // The items in titled sections (same as /prices)
  const sectionTitles = options.sections ?? [];
  const sections = (sectionTitles.length ? sectionTitles : [""]).map((title, k) => ({
    title,
    note: options.sectionNotes?.[k] ?? null,
    items: options.products.filter((p) => (sectionTitles.length ? (p.section ?? 0) === k : true)),
  }));

  const card = "rounded-2xl border border-cardBorder bg-card/80 p-4";
  // زراير الحفظ / الطباعة في آخر الصفحة (مش مثبتة): بعد الحفظ بنروح لها - the save / print block at the page end (not pinned)
  const barRef = useRef<HTMLDivElement>(null);
  const savedName = saved?.name ?? null;
  useEffect(() => {
    if (savedName) showActions(barRef.current);
  }, [savedName]);
  // inert = ولا لمس ولا كيبورد على فاتورة اتحفظت - inert = no touch or keyboard on a saved invoice
  const rootRef = useRef<HTMLDivElement>(null);
  const lockRef = useRef<HTMLDivElement>(null);
  const payRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const el of [lockRef.current, payRef.current]) el?.toggleAttribute("inert", !!saved);
  }, [saved]);
  // الطريقة لازم تبقى جاهزة: كاش = خزنة المندوب سليمة، غير كده محفظة / حساب متختار ومن غير مشكلة
  // The method must be ready: cash = the rep's cash box is fine; otherwise a chosen wallet / account with no problem
  const partReady = (p: { method: RepPartMethod; target: string | null }) =>
    p.method === "transfer" ? true : p.method === "cash" ? !options.payTargets.cash.problem : !!targetsFor(options, p.method).find((w) => w.id === targetOf(options, p.method, p.target) && !w.problem);
  const setPart = (i: number, patch: Partial<DraftPart>) => setDraft({ ...draft, parts: draft.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  // الخصم من غير حد: أي مبلغ لحد إجمالي الفاتورة بعد أسعار الشرايح (الإجمالي ميبقاش بالسالب)
  // No discount limit: any amount up to the invoice total after the tier prices (the total never goes below 0)
  const rules = options.rep.discount;
  const typedDiscount = Math.max(0, Number(draft.discount) || 0);
  const overLimit = draft.discountMode === "percent" ? typedDiscount > 100 : typedDiscount > t.subtotal + 0.001;
  const discountReady = !overLimit;
  // ليه الحفظ مقفول (null = الفاتورة جاهزة). الطابعة ملهاش دعوة بالحفظ خالص - why saving is off (null = ready); the printer never matters here
  // ⚖️ سطر وزن ناقص أو أكبر من الموجود - a weight line that is incomplete or above the stock
  const weightProblem = (): string | null => {
    if (draft.kind !== "sacks") return null;
    for (const [code, w] of Object.entries(draft.weights ?? {})) {
      const p = options.products.find((x) => x.code === code);
      if (!p || (!w.sacks && !w.kg)) continue;
      if (!(Number(w.sacks) > 0)) return `${WEIGHT}: اكتب عدد الشكاير — ${p.name}`;
      if (!(kgOf(w) > 0)) return `${WEIGHT}: اكتب الوزن — ${p.name}`;
      const need = (p.units ?? []).reduce((s, u) => s + (draft.cart[unitKey(code, u.unit)] ?? 0) * u.factor, 0);
      if (need > p.stock + 1e-6) return `${WEIGHT}: ${p.name} — الوزن أكبر من الموجود`;
    }
    return null;
  };
  const blocked = (): string | null => {
    if (!draft.customer) return "اختار العميل الأول";
    if (!t.lines.length && !Object.values(draft.weights ?? {}).some((w) => w.sacks || w.kg)) return "اختار صنف واحد على الأقل";
    const w = weightProblem();
    if (w) return w;
    const unpriced = sacks && t.lines.find((l) => !(l.rate > 0));
    if (unpriced) return `اكتب سعر الشيكارة: ${unpriced.name}`;
    const noPrice = retail && t.lines.find((l) => !(l.rate > 0));
    if (noPrice) return `${NO_PRICE}: ${noPrice.name} (${noPrice.unit})`;
    if (!discountReady) return draft.discountMode === "percent" ? "الخصم مينفعش يعدي 100%" : "الخصم أكبر من إجمالي الفاتورة — قلله";
    if (t.over) return "المدفوع أكبر من الإجمالي — راجع المبالغ";
    if (draft.pay === "part" && t.paid <= 0) return "اكتب المبلغ المدفوع في التقسيم";
    const bad = t.parts.find((p) => !partReady(p));
    if (!bad) return null;
    if (bad.method === "cash") return `خزنة الكاش: ${options.payTargets.cash.problem}`;
    const target = targetsFor(options, bad.method).find((w) => w.id === targetOf(options, bad.method, bad.target));
    return target?.problem ?? (bad.method === "vodafone" ? "اختار محفظة فودافون كاش" : "حساب انستاباي مش متظبط — كلم الإدارة");
  };
  const saveBlock = blocked();
  const canSave = !saveBlock && !saving && !saved;
  // الحفظ مقفول: الضغط بيروح للخانة الناقصة وينورها - a blocked save: the tap goes to the missing field and lights it up
  const needOf = (why: string) =>
    why === "اختار العميل الأول" ? "customer" : why === "اختار صنف واحد على الأقل" || why.startsWith("اكتب سعر الشيكارة") || why.startsWith(NO_PRICE) || why.startsWith(WEIGHT) ? "items" : why.startsWith("الخصم") ? "discount" : "pay";
  const trySave = () => {
    if (saving || saved) return;
    if (saveBlock) return showMissing(rootRef.current?.querySelector(`[data-need="${needOf(saveBlock)}"]`));
    onSave();
  };

  return (
    <div ref={rootRef} className={wide ? "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(380px,31%)] gap-5" : "flex flex-col gap-4"}>
      {/* بعد الحفظ: الفاتورة للعرض بس - after saving the invoice is read-only */}
      <div
        ref={lockRef}
        data-invoice-items
        className={`flex flex-col gap-4 ${wide ? "min-h-0 overflow-y-auto pe-2" : ""} ${saved ? "pointer-events-none opacity-60" : ""}`}
      >
      {/* ➕ إضافة على فاتورة: العميل ثابت - an add-on: the customer is fixed */}
      {draft.addTo && (
        <div className="flex items-center gap-2 rounded-2xl border border-brandBlue/60 bg-brandBlue/10 px-4 py-2.5">
          <p className="min-w-0 flex-1 text-[15px] font-extrabold text-sky-300">
            ➕ إضافة على فاتورة <span dir="ltr" className="font-numbers">{draft.addTo.name}</span>
            <span className="block text-[13px] font-bold text-gray-300">فاتورة جديدة صغيرة لنفس العميل — أصناف بس، وبتتسعّر بشريحتها هي</span>
          </p>
          {!saved && (
            <button type="button" onClick={() => setDraft({ ...emptyDraft(), ...(draft.kind ? { kind: draft.kind } : {}), ...(draft.source ? { source: draft.source } : {}) })} className="shrink-0 rounded-xl border border-cardBorder px-3 py-2 text-[14px] font-bold text-gray-200">
              إلغاء
            </button>
          )}
        </div>
      )}
      {/* العميل - the customer */}
      <button type="button" data-need="customer" onClick={() => !draft.addTo && setPicking(true)} className={`${card} flex items-center gap-3 text-start active:bg-white/5`}>
        <span className="text-[28px]">👤</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] text-gray-400">العميل</span>
          <span className={`block truncate text-[20px] font-extrabold ${draft.customer ? "text-white" : "text-brandOrange"}`}>{draft.customer?.name ?? "اضغط واختار العميل"}</span>
          {(draft.customer?.address || draft.customer?.area) && <span className="line-clamp-2 text-[14px] text-gray-400">📍 {draft.customer.address ?? draft.customer.area}</span>}
          {draft.customer && (
            <span className="block text-[14px] text-gray-400">
              رصيده:{" "}
              {balance === undefined ? "…" : balance === null ? "مش معروف" : <b className={`font-numbers ${balance > 0 ? "text-statusRed" : "text-statusGreen"}`}>{money(balance)}</b>}
            </span>
          )}
        </span>
      </button>

      {notice && <p className="rounded-2xl border border-statusAmber/50 bg-statusAmber/10 px-4 py-2 text-[14px] font-bold text-statusAmber">⚠ {notice}</p>}
      {/* 🏬 أنهي مخزن شكاير (المصنع بس) - which sack warehouse (factory only) */}
      {sacks && sacks.warehouses.length > 1 && (
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="مخزن الشكاير">
          {sacks.warehouses.map((w, i) => {
            const on = (draft.warehouse ?? sacks.warehouses[0].id) === w.id;
            return (
              // تغيير المخزن بيقلل الكمية لرصيد المخزن الجديد - switching caps the quantities to the new warehouse's stock
              <button key={w.id} type="button" aria-pressed={on} onClick={() => setDraft({ ...draft, warehouse: i ? w.id : null, cart: Object.fromEntries(Object.entries(draft.cart).map(([code, q]) => [code, Math.min(q, Math.max(0, Math.floor(sacks.products.find((p) => p.code === code)?.stocks?.[w.id] ?? 0)))])) })} className={`h-12 rounded-xl border text-[16px] font-extrabold ${on ? "border-emerald-400 bg-emerald-400/15 text-emerald-300" : "border-cardBorder bg-background/60 text-gray-300"}`}>
                🏬 {w.label}
              </button>
            );
          })}
        </div>
      )}
      {/* الأصناف بأقسامها - the items by section */}
      {options.products.length === 0 && <p className="py-6 text-center text-gray-400">مفيش أصناف</p>}
      {sections
        .filter((sec) => sec.items.length > 0)
        .map((sec) => (
          <section key={sec.title || "all"} data-need={sec === sections.find((x) => x.items.length > 0) ? "items" : undefined} className={wide ? "grid grid-cols-[repeat(auto-fill,minmax(335px,1fr))] gap-3 rounded-2xl" : "flex flex-col gap-3 rounded-2xl"}>
            {sec.title && (
              // اللي بعده كلام بيصغر شوية على الموبايل الضيق بس عشان يفضل سطر واحد - shrinks a bit on narrow phones only, to stay one line
              <h3 className={`pt-1 font-extrabold text-brandOrange ${wide ? "col-span-full" : ""} ${sec.note ? "whitespace-nowrap text-[length:min(19px,calc((100vw-32px)*19/330))]" : "text-[19px]"}`}>
                {sec.title}
                {sec.note && <span className="text-[0.72em] font-bold opacity-80"> {sec.note}</span>}
              </h3>
            )}
            {shelf.states
              .filter((s) => shelf.lines.some((l) => l.group === s.group.id && sec.items.some((p) => p.code === l.id)))
              .map((s) => (
                <div key={s.group.id} className={wide ? "col-span-full -mt-1" : "-mt-1"}>
                  <TierStrip state={s} compact />
                  <TierNudge s={s} />
                </div>
              ))}
            {sec.items.map((p) => draft.kind === "sacks" && p.units ? (
              <UnitCard key={p.code} p={p} where={retail ? "في القطاعي" : p.stocks ? "في المصنع" : "في مخزن الخامات"} cart={draft.cart} rates={draft.rates ?? {}} weight={draft.weights?.[p.code] ?? null} onWeight={(w) => setDraft(withWeight(draft, p.code, w))} onQty={(k, q) => setDraft({ ...draft, cart: { ...draft.cart, [k]: q } })} onRate={(k, v) => setDraft({ ...draft, rates: { ...draft.rates, [k]: v } })} />
            ) : retail ? (
              <RetailCard key={p.code} p={p} price={cards.get(p.code)?.price || (cards.has(p.code) ? null : p.rate)} base={cards.get(p.code)?.base ?? null} cart={draft.cart} onQty={(k, q) => setDraft({ ...draft, cart: { ...draft.cart, [k]: q } })} />
            ) : (
              <ProductCard soldOut={factory} key={p.code} p={p} price={sacks ? typedRate(draft, p.code) ?? p.rate : cards.get(p.code)?.price || null} base={sacks ? p.rate : cards.get(p.code)?.base || null} rate={sacks ? { value: draft.rates?.[p.code] ?? "", onChange: (v) => setDraft({ ...draft, rates: { ...draft.rates, [p.code]: v } }) } : undefined} qty={draft.cart[p.code] ?? 0} quick={options.quickQty} where={options.rep.factory ? "في المصنع" : "في العربية"} onQty={(q) => setDraft({ ...draft, cart: { ...draft.cart, [p.code]: q } })} />
            ))}
          </section>
        ))}

      </div>

      <div data-invoice-side className={wide ? `flex min-h-0 flex-col gap-3 ${lift ? "-mt-14" : ""}` : "contents"}>
      <div ref={payRef} className={`flex flex-col ${wide ? "min-h-0 flex-1 gap-3 overflow-y-auto pe-1" : "gap-4"} ${saved ? "pointer-events-none opacity-60" : ""}`}>
      {/* الدفع - payment */}
      <div data-need="pay" className={`${card} flex flex-col gap-3`}>
        <p className="text-[17px] font-extrabold text-white">الدفع</p>
        <div className="grid grid-cols-6 gap-2">
          {(
            [
              ["cash", "💵 نقدي", "col-span-2"],
              ["vodafone", "📱 فودافون كاش", "col-span-2"],
              ["instapay", "🏦 انستاباي", "col-span-2"],
              ["transfer", "⏳ تحويل آجل", "col-span-2"],
              ["credit", "📒 آجل", "col-span-2"],
              ["part", "✂️ تقسيم", "col-span-2"],
            ] as [PayMode, string, string][]
          ).map(([id, label, span]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                // المحفظة بتتصفر لما الطريقة تتغير - the wallet resets when the method changes
                const keep = id !== "credit" && id !== "part" && id !== "transfer" && draft.pay === id;
                setDraft({ ...draft, pay: id, target: keep ? draft.target : null, payRef: keep ? draft.payRef : "", parts: draft.parts?.length ? draft.parts : [emptyPart()] });
                setPad(id === "part" ? 0 : null);
              }}
              className={`${span} h-14 rounded-xl border text-[16px] font-extrabold ${draft.pay === id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* ✂️ تقسيم: كل جزء بطريقته ومبلغه (والمحفظة / الحساب)، والباقي آجل - split: every part with its method and amount, the rest on credit */}
        {draft.pay === "part" && (
          <div className="flex flex-col gap-2">
            {draft.parts.map((p, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl border border-cardBorder bg-background/40 p-3">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-extrabold text-gray-400">جزء {i + 1}</span>
                  <div className="grid flex-1 grid-cols-2 gap-1.5">
                    {(["cash", "vodafone", "instapay", "transfer"] as RepPartMethod[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPart(i, { method: m, target: m === p.method ? p.target : null, ref: m === p.method ? p.ref : "" })}
                        className={`h-10 rounded-lg border text-[14px] font-bold ${p.method === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-300"}`}
                      >
                        {METHOD_LABEL[m]}
                      </button>
                    ))}
                  </div>
                  {draft.parts.length > 1 && (
                    <button
                      type="button"
                      aria-label="شيل الجزء ده"
                      onClick={() => {
                        setDraft({ ...draft, parts: draft.parts.filter((_, j) => j !== i) });
                        setPad(null);
                      }}
                      className="h-10 w-10 rounded-lg border border-cardBorder text-gray-400"
                    >
                      <X size={16} className="mx-auto" />
                    </button>
                  )}
                </div>
                <button type="button" onClick={() => setPad(pad === i ? null : i)} className="flex items-center justify-between rounded-lg border border-cardBorder bg-background/60 px-3 py-2">
                  <span className="text-[15px] text-gray-300">المبلغ</span>
                  <span className="font-numbers text-[22px] font-extrabold text-white">{p.amount || "0"}</span>
                </button>
                {pad === i && <Keypad compact value={p.amount} maxLength={7} onChange={(v) => setPart(i, { amount: v })} />}
                {p.method === "instapay" && <InstapayAccount options={options} />}
                {p.method === "transfer" && <p className="text-[13px] font-bold text-sky-300">⏳ هيتحول بعدين — بيفضل على العميل لحد ما الإدارة تأكد إنه وصل</p>}
                {p.method !== "cash" && p.method !== "transfer" && (
                  <>
                    {p.method === "vodafone" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {targetsFor(options, p.method).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          disabled={!!w.problem}
                          onClick={() => setPart(i, { target: w.id })}
                          title={w.problem ?? w.mode ?? ""}
                          className={`min-h-10 rounded-lg border px-2 py-1.5 text-[14px] font-bold leading-tight disabled:opacity-40 ${p.target === w.id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`}
                        >
                          {w.label}
                          {w.numbers?.length ? <span dir="ltr" className="mt-0.5 block font-numbers text-[12px] font-semibold text-gray-400">{w.numbers.join(" / ")}</span> : null}
                          {w.problem && <span className="block text-[11px] font-normal text-statusRed">{w.problem}</span>}
                        </button>
                      ))}
                    </div>
                    )}
                    <input
                      value={p.ref}
                      onChange={(e) => setPart(i, { ref: e.target.value.slice(0, 40) })}
                      placeholder="📱 رقم المحوّل / العملية (اختياري)"
                      inputMode="numeric"
                      dir="ltr"
                      className="h-10 rounded-lg border border-cardBorder bg-background/60 px-3 text-[16px] font-numbers text-white outline-none focus:border-brandOrange"
                    />
                    {p.method === "vodafone" && !p.target && <p className="text-[13px] font-bold text-statusAmber">اختار المحفظة</p>}
                  </>
                )}
              </div>
            ))}
            {draft.parts.length < 4 && (
              <button
                type="button"
                onClick={() => {
                  // الجزء الجديد بياخد الباقي على طول - the new part takes the rest at once
                  const rest = Math.max(0, Math.round((t.total - t.paid) * 100) / 100);
                  setDraft({ ...draft, parts: [...draft.parts, { ...emptyPart(draft.parts.some((x) => x.method === "cash") ? "vodafone" : "cash"), amount: rest - t.transfer > 0 ? String(Math.round((rest - t.transfer) * 100) / 100) : "" }] });
                  setPad(null);
                }}
                className="h-11 rounded-xl border border-dashed border-brandOrange/60 text-[15px] font-extrabold text-brandOrange"
              >
                ➕ جزء تاني
              </button>
            )}
            {t.transfer > 0 && !t.over && (
              <p className="flex justify-between rounded-lg bg-sky-400/10 px-3 py-2 text-[15px] font-bold text-sky-300">
                <span>⏳ تحويل آجل</span>
                <span className="font-numbers">{money(t.transfer)}</span>
              </p>
            )}
            <p className={`flex justify-between rounded-lg px-3 py-2 text-[15px] font-bold ${t.over ? "bg-statusRed/15 text-statusRed" : "bg-background/40 text-gray-300"}`}>
              <span>{t.over ? "⚠ المدفوع أكبر من الإجمالي" : "الباقي آجل"}</span>
              <span className="font-numbers">{money(t.over ? t.parts.reduce((x, p) => x + p.amount, 0) - t.total : t.credit)}</span>
            </p>
          </div>
        )}
        {/* فودافون كاش / انستاباي: أنهي محفظة أو حساب + رقم العملية - which wallet / account + the transaction number */}
        {draft.pay !== "part" && t.method && t.method !== "cash" && (
          <>
            {t.method === "instapay" ? (
              <InstapayAccount options={options} />
            ) : (
            <>
            <p className="text-[15px] font-bold text-gray-300">أنهي محفظة؟</p>
            <div className="grid grid-cols-2 gap-2">
              {targetsFor(options, t.method).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  disabled={!!w.problem}
                  onClick={() => setDraft({ ...draft, target: w.id })}
                  title={w.problem ?? w.mode ?? ""}
                  className={`min-h-12 rounded-xl border px-2 py-2 text-[15px] font-bold leading-tight disabled:opacity-40 ${draft.target === w.id ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`}
                >
                  {w.label}
                  {/* أرقام فودافون كاش: الضغط بينسخ الرقم (وبيختار المحفظة) - the numbers: a tap copies (and picks the wallet) */}
                  {w.numbers?.map((n) => (
                    <span
                      key={n}
                      dir="ltr"
                      onClick={() => copyNumber(n)}
                      className="block py-1 font-numbers text-[13px] font-semibold text-gray-400 underline decoration-dotted underline-offset-2"
                    >
                      {copied === n ? "✓ اتنسخ" : n}
                    </span>
                  ))}
                  {w.problem && <span className="block text-[11px] font-normal text-statusRed">{w.problem}</span>}
                </button>
              ))}
            </div>
            </>
            )}
            <input
              value={draft.payRef}
              onChange={(e) => setDraft({ ...draft, payRef: e.target.value.slice(0, 40) })}
              placeholder="📱 رقم المحوّل / العملية (اختياري)"
              inputMode="numeric"
              dir="ltr"
              className="h-12 rounded-xl border border-cardBorder bg-background/60 px-4 text-[17px] font-numbers text-white outline-none focus:border-brandOrange"
            />
          </>
        )}
        {t.method === "cash" && options.payTargets.cash.problem && <p className="text-[14px] font-bold text-statusRed">⚠ {options.payTargets.cash.problem}</p>}
        {draft.pay === "transfer" && (
          <p className="rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 py-2 text-[14px] font-bold text-sky-300">
            ⏳ الفاتورة كلها هتتحول بعدين — بتظهر في «تحويلات مستنية»، وأول ما يوصل اكتب اللي وصل والإدارة تأكد
          </p>
        )}
      </div>

      {/* 🏷️ خصم (مقفول لحد ما يتضغط) - the discount card (collapsed until tapped). مفيش خصم على الإضافة - none on an add-on */}
      {rules.enabled && !draft.addTo && (
        <div data-need="discount" className={`${card} flex flex-col gap-3 ${overLimit ? "border-statusRed/60" : t.discount > 0 ? "border-brandOrange/60" : ""}`}>
          <button type="button" onClick={() => setDiscountOpen(!discountOpen)} className="flex items-center gap-2 text-start">
            <span className="flex-1 text-[17px] font-extrabold text-white">🏷️ خصم</span>
            {t.discount > 0 && (
              <span className="font-numbers text-[18px] font-extrabold text-brandOrange">
                − {money(t.discount)}
                {draft.discountMode === "percent" && <span className="text-[14px] text-gray-400"> ({t.discountValue}%)</span>}
              </span>
            )}
            <ChevronDown size={20} className={`text-gray-400 transition-transform ${discountOpen ? "rotate-180" : ""}`} />
          </button>
          {discountOpen && (
            <>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["amount", "مبلغ ج.م"],
                    ["percent", "نسبة %"],
                  ] as ["amount" | "percent", string][]
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraft({ ...draft, discountMode: m, discount: "" })}
                    className={`h-12 rounded-xl border text-[16px] font-extrabold ${draft.discountMode === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-300"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="flex h-14 items-center gap-2 rounded-2xl border border-cardBorder bg-background/70 px-4 focus-within:border-brandOrange">
                <input
                  value={draft.discount}
                  onChange={(e) => setDraft({ ...draft, discount: e.target.value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 7) })}
                  inputMode="decimal"
                  placeholder="0"
                  dir="ltr"
                  className="min-w-0 flex-1 bg-transparent font-numbers text-[24px] font-extrabold text-white outline-none"
                />
                <span className="text-[18px] font-bold text-gray-400">{draft.discountMode === "percent" ? "%" : "ج.م"}</span>
              </label>
              {/* أزرار سريعة - quick buttons */}
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    ["percent", 5, "5%"],
                    ["percent", 10, "10%"],
                    ["amount", 50, "50 ج.م"],
                    ["amount", 100, "100 ج.م"],
                  ] as ["amount" | "percent", number, string][]
                ).map(([m, v, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDraft({ ...draft, discountMode: m, discount: String(v) })}
                    className={`h-11 rounded-xl border font-numbers text-[15px] font-bold ${draft.discountMode === m && Number(draft.discount) === v ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {/* سبب الخصم (اختياري) - the reason (optional) */}
              <p className="text-[14px] font-bold text-gray-400">سبب الخصم (اختياري)</p>
              <div className="flex flex-wrap gap-2">
                {rules.reasons.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDraft({ ...draft, discountReason: draft.discountReason === r ? "" : r })}
                    className={`h-10 rounded-full border px-4 text-[14px] font-bold ${draft.discountReason === r ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-300"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={draft.discountNote}
                onChange={(e) => setDraft({ ...draft, discountNote: e.target.value.slice(0, 80) })}
                placeholder="تفاصيل السبب (اختياري)"
                className="h-12 rounded-xl border border-cardBorder bg-background/60 px-4 text-[16px] text-white outline-none focus:border-brandOrange"
              />
              {/* الحد الوحيد: الخصم ميعديش الإجمالي - the only rule: never above the total */}
              {overLimit && (
                <p className="rounded-xl border border-statusRed/60 bg-statusRed/10 p-3 text-[16px] font-extrabold text-statusRed">
                  ⚠ {draft.discountMode === "percent" ? "الخصم مينفعش يعدي 100%" : <>الخصم أكبر من إجمالي الفاتورة (<span className="font-numbers">{money(t.subtotal)}</span> ج.م)</>}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* الملخص - summary */}
      <div data-invoice-summary className={`${card} ${wide ? "order-first" : ""} flex flex-col gap-1.5 text-[17px]`}>
        <p className="text-[17px] font-extrabold text-white mb-1">الملخص</p>
        {t.lines.map((l) => (
          <p key={l.code} className="flex justify-between gap-2 text-gray-300">
            <span className="truncate">
              {l.kg !== undefined ? <>{l.name} · {loadText(l.kg, l.sacks)}</> : <>{l.name} × <span className="font-numbers">{l.qty}</span>{l.unit && ` ${l.unit}`}</>}
            </span>
            <span className="font-numbers">{money(l.amount)}</span>
          </p>
        ))}
        {t.lines.length === 0 && <p className="text-gray-400">لسه مفيش أصناف</p>}
        <hr className="my-1 border-cardBorder" />
        {t.discount > 0 && (
          <>
            <p className="flex justify-between text-gray-300">
              <span>الإجمالي قبل الخصم</span>
              <span className="font-numbers">{money(t.subtotal)}</span>
            </p>
            <p className="flex justify-between font-bold text-brandOrange">
              <span>
                الخصم{draft.discountMode === "percent" && <span className="font-numbers"> ({t.discountValue}%)</span>}
                {reasonOf(draft) && <span className="text-[14px] font-normal text-gray-400"> · {reasonOf(draft)}</span>}
              </span>
              <span className="font-numbers">− {money(t.discount)}</span>
            </p>
          </>
        )}
        <p className="flex justify-between text-[22px] font-extrabold text-white">
          <span>{t.discount > 0 ? "الإجمالي بعد الخصم" : "الإجمالي"}</span>
          <span className="font-numbers">{money(t.total)}</span>
        </p>
        <p className="flex justify-between text-statusGreen">
          <span>المدفوع{t.parts.length === 1 && <span className="text-[14px] text-gray-400"> · {methodText(options, t.parts[0].method, t.parts[0].target, "")}</span>}</span>
          <span className="font-numbers">{money(t.paid)}</span>
        </p>
        {/* كل جزء لوحده - every part on its own line */}
        {t.parts.length > 1 &&
          t.parts.map((p, i) => (
            <p key={i} className="flex justify-between ps-3 text-[15px] text-gray-300">
              <span>• {methodText(options, p.method, p.target, p.ref)}</span>
              <span className="font-numbers">{money(p.amount)}</span>
            </p>
          ))}
        <p className="flex justify-between text-statusAmber font-bold">
          <span>الباقي</span>
          <span className="font-numbers">{money(t.remaining)}</span>
        </p>
        {typeof balance === "number" && (
          <>
            <p className="flex justify-between text-gray-400">
              <span>رصيد العميل قبل</span>
              <span className="font-numbers">{money(balance)}</span>
            </p>
            <p className="flex justify-between font-bold text-white">
              <span>رصيد العميل بعد</span>
              <span className="font-numbers">{money(Math.round((balance + t.remaining) * 100) / 100)}</span>
            </p>
          </>
        )}
      </div>

      </div>

      {/* الحفظ، وتحته طباعة / من غير ورق بعد ما تتحفظ — في آخر الصفحة (مش مثبت تحت) عشان الأصناف تاخد الشاشة كلها
          Save, then print / no paper once saved — at the page end (not pinned) so the items get the whole screen */}
      <div ref={barRef} className={wide ? "shrink-0 rounded-2xl border border-cardBorder bg-card p-3" : ""} style={{ scrollMarginBottom: "calc(var(--rep-tabbar, 0px) + 1rem)" }}>
        <div className="flex flex-col gap-2">
          {saved && (
            <p role="status" className={`text-center text-[16px] font-extrabold ${saved.temporary ? "text-statusAmber" : "text-statusGreen"}`}>
              {saved.temporary ? "⏳ مفيش نت — الفاتورة اتحفظت على الموبايل وهتتبعت لوحدها" : "✅ الفاتورة اتحفظت"}{" "}
              <span dir={saved.temporary ? "rtl" : "ltr"} className="inline-block font-numbers">{saved.name}</span>
            </p>
          )}
          {saved?.paymentError && <p className="text-center text-[15px] font-bold text-statusRed">⚠ {saved.paymentError}</p>}
          {printError && (
            <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-center text-[15px] font-bold text-statusRed">
              {printError}{" "}
              <button type="button" onClick={onSettings} className="underline underline-offset-4">
                الإعدادات
              </button>
            </p>
          )}
          {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
          {!factory && <PrinterBar busy={printing} onSettings={onSettings} />}
          <button
            type="button"
            // مقفول بس وهو بيسجل / بعد الحفظ؛ لو ناقص حاجة بيفضل باهت والضغط بيودي للخانة الناقصة
            // Disabled only while saving / once saved; when something is missing it stays faded and a tap goes to that field
            disabled={saving || !!saved}
            aria-disabled={!canSave}
            onClick={trySave}
            className={`h-14 w-full rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[21px] font-extrabold flex items-center justify-center gap-2 shadow-[0_8px_30px_rgba(255,122,0,0.35)] disabled:opacity-45 ${canSave ? "" : "opacity-45"}`}
          >
            {saved ? <><Check size={24} /> اتحفظت · {money(saved.total)}</> : saving ? "بيسجل…" : `💾 حفظ الفاتورة · ${money(t.total)}`}
          </button>
          {saveBlock && !saving && !saved && <p className="text-center text-[15px] font-bold text-statusAmber">☝️ {saveBlock}</p>}
          {/* الاتنين نفس الرمادي لحد ما الفاتورة تتحفظ - both the same grey until the invoice is saved */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!saved || printing}
              onClick={onPrint}
              className={`${wide && !saved ? "h-11" : "h-[52px]"} rounded-2xl text-[18px] font-extrabold ${saved ? "rep-ready bg-brandBlue text-white disabled:opacity-50" : "bg-white/10 text-gray-500"}`}
            >
              {printing ? "بيطبع…" : "🖨️ طباعة"}
            </button>
            <button
              type="button"
              disabled={!saved || printing}
              onClick={onFinish}
              className={`flex ${wide && !saved ? "h-11" : "h-[52px]"} flex-col items-center justify-center rounded-2xl text-[16px] font-extrabold leading-[1.45] ${saved ? "rep-ready bg-statusGreen text-black disabled:opacity-50" : "bg-white/10 text-gray-500"}`}
            >
              {factory ? "✓ تمام" : "🌱 حافظ على البيئة"}
              <span className="text-[12px] font-bold leading-[1.3]">من غير ورق</span>
            </button>
          </div>
          {factory && saved && <FactoryShare receipt={saved} />}
        </div>
      </div>

      </div>

      {picking && (
        <CustomerPicker
          wide={wide}
          options={options}
          onClose={() => setPicking(false)}
          onPick={(c, warning) => {
            setDraft({ ...draft, customer: c });
            setNotice(warning ?? null);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
