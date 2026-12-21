"use client";

// 🛒 الطلب من صفحة الأسعار: عداد على كل منتج، شريط تحت بالإجمالي، وشاشة كاملة بتابين: "🛒 اطلب" (الفورم) و"📦 طلباتي"
// (التتبع: الطلبات المحفوظة على الموبايل ده، أو موبايل + رقم الطلب من أي موبايل). الأسعار هنا للعرض بس: السيرفر بيحسبها تاني.
// مفيش أي import من config هنا عشان ملف الإعدادات ميتبعتش للمتصفح (كل حاجة جاية props)
// Ordering from the prices page: a counter per product, a bottom bar with the total, and a full-screen sheet with two tabs:
// "order" (the form) and "my orders" (tracking: the ones saved on this phone, or phone + order number from any phone). Prices here are
// for display only: the server works them out again. Nothing is imported from config, so the settings file is not sent to
// the browser (everything comes as props)
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cleanCode, cleanPhone, digitsOnly, ORDER_LIMITS, PHONE_RE } from "@/lib/order-rules";
import type { OrderStatus, PublicOrder } from "@/lib/order-requests";
import { bestPrice, packetsText, priceCart, tierRange, type GroupState, type Priceable, type PricedLine, type TierGroup } from "@/lib/price-tiers";
import AreaPicker, { NOT_LISTED } from "./AreaPicker";

type AreaGroup = { name: string; areas: string[] };
type Cart = { qty: Record<string, number>; set: (id: string, n: number) => void; open: (tab?: Tab) => void; states: GroupState[] };
type Tab = "order" | "track";
export type Contact = { display: string; tel: string; waNumber: string; call: boolean; whatsapp: boolean };

const CartContext = createContext<Cart | null>(null);
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const clamp = (n: number) => Math.min(ORDER_LIMITS.qty, Math.max(0, Math.trunc(n) || 0));
const SAVED_KEY = "elsafwa:order-contact";
const MINE_KEY = "elsafwa:my-orders"; // [{ code, phone }] الأحدث الأول - newest first
const MINE_MAX = 20;
type Mine = { code: string; phone: string };
function readMine(): Mine[] {
  try {
    const list = JSON.parse(localStorage.getItem(MINE_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((m): m is Mine => typeof m?.code === "string" && typeof m?.phone === "string" && !!cleanCode(m.code) && PHONE_RE.test(m.phone)) : [];
  } catch {
    return [];
  }
}
function saveMine(entry: Mine): Mine[] {
  const list = [entry, ...readMine().filter((m) => m.code !== entry.code)].slice(0, MINE_MAX);
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(list));
  } catch {}
  return list;
}

// "🛒 اطلب / تابع طلبك" فوق جنب أرقامنا - the entry chip on top next to our numbers
export function OrderEntry() {
  const cart = useContext(CartContext);
  if (!cart) return null;
  return (
    <button type="button" className="pr-chip pr-chip-order" onClick={() => cart.open()}>
      <span aria-hidden>🛒</span> اطلب / تابع طلبك
    </button>
  );
}

// [ − ] [ العدد ] [ + ]: العدد بيتكتب كمان (عربي أو إنجليزي) - the count can also be typed (Arabic or Latin digits)
export function QtyStepper({ id, name }: { id: string; name: string }) {
  const cart = useContext(CartContext);
  if (!cart) return null;
  const n = cart.qty[id] ?? 0;
  return (
    <div className={`pr-step${n > 0 ? " pr-step-on" : ""}`} role="group" aria-label={`الكمية: ${name}`}>
      <button type="button" onClick={() => cart.set(id, n - 1)} disabled={n === 0} aria-label={`قلل ${name}`}>
        −
      </button>
      <input
        className="font-numbers"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={n}
        onChange={(e) => cart.set(id, Number(digitsOnly(e.target.value).slice(0, 6)))}
        onFocus={(e) => e.target.select()}
        aria-label={`عدد ${name}`}
      />
      <button type="button" onClick={() => cart.set(id, n + 1)} disabled={n >= ORDER_LIMITS.qty} aria-label={`زود ${name}`}>
        +
      </button>
    </div>
  );
}

// 📉 "سلّم الأسعار" تحت عنوان المجموعة: اللي اتوصله مليان، والحالي منوّر. على الموبايل بيتسحب بالجنب ولوحده بيروح للحالي
// The group's price ladder: reached steps are filled, the current one glows. On phones it scrolls sideways, moving to the current step by itself
export function PriceLadder({ id }: { id: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const s = useContext(CartContext)?.states.find((x) => x.group.id === id);
  const at = s && s.count > 0 ? s.at : -1;
  const moved = useRef(false);
  useEffect(() => {
    const el = strip.current;
    const step = el?.querySelectorAll("li")[Math.max(0, at)];
    if (!el || !step || (at < 0 && !moved.current)) return;
    moved.current = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: step.offsetLeft - (el.clientWidth - step.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [at]);
  if (!s) return null;
  const { name, tiers } = s.group;
  return (
    <div className="pr-ladder">
      <p className="pr-ladder-title">
        💰 سلّم الأسعار <span>{name} (شكّل المقاسات)</span>
      </p>
      <div ref={strip} className="pr-ladder-strip" role="group" aria-label={`سلّم أسعار ${name}`} tabIndex={0}>
        <ol>
          {tiers.map((t, i) => {
            const last = i === tiers.length - 1;
            return (
              <li key={t.from} className={`${i <= at ? "pr-rung-on" : ""}${i === at ? " pr-rung-now" : ""}${last ? " pr-rung-best" : ""}`} aria-current={i === at ? "step" : undefined}>
                <span className="pr-rung-range">
                  <span className="font-numbers" dir="ltr">{tierRange(tiers, i)}</span> باكت
                </span>
                <b className="font-numbers">{money(t.price)}</b>
                <small>{last ? "🔥 أحسن سعر" : i === at ? "✓ سعرك دلوقتي" : "ج.م للباكت"}</small>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

// سعر الكارت: سعر الشريحة الحالية وجنبه القديم مشطوب، وتحته "يوصل لـ" - the card's price: the current tier's, the old one struck, "down to" below
export function CardPrice({ price, group }: { price: number; group?: string }) {
  const s = useContext(CartContext)?.states.find((x) => x.group.id === group);
  const base = s ? s.group.tiers[0].price : price;
  const now = s ? s.group.tiers[s.at].price : price;
  const best = s ? bestPrice(s.group) : price;
  return (
    <>
      <div className="pr-price-row">
        <b className="pr-price pr-price-big">
          <span className="font-numbers">{money(now)}</span> <small>ج.م</small>
        </b>
        {now < base && <OldPrice value={base} />}
      </div>
      {s && best < base && <p className={`pr-best${now === best ? " pr-best-on" : ""}`}>{now === best ? "🔥 أحسن سعر" : `يوصل لـ ${money(best)} ج.م 🔥`}</p>}
    </>
  );
}
function OldPrice({ value }: { value: number }) {
  return (
    <del className="pr-old font-numbers">
      <span className="pr-sr">بدل </span>
      {money(value)}
    </del>
  );
}
function SavedRow({ saved }: { saved: number }) {
  return saved > 0 ? (
    <li className="pr-sum-saved">
      <span>🎉 التوفير</span>
      <b>
        <span className="font-numbers">{money(saved)}</span> ج.م
      </b>
    </li>
  ) : null;
}

// التشجيع فوق شريط السلة: سطر لكل مجموعة في السلة بأقرب شريحة جاية - the nudge above the cart bar: one line per group in the cart, with its next tier
function Nudges({ states }: { states: GroupState[] }) {
  return (
    <div className="pr-nudges">
      {states.map(({ group, next }) => (
        <div key={group.id} className={next ? "" : "pr-nudge-top"}>
          <p>
            {states.length > 1 && <b>{group.short}: </b>}
            {next ? `زوّد ${packetsText(next.need)} وكل باكت ينزل لـ ${money(next.price)} ✨` : "🔥 انت واخد أحسن سعر"}
          </p>
          <div className="pr-progress" aria-hidden>
            <span style={{ transform: `scaleX(${next ? next.progress : 1})` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const SETTLE_MS = 450; // استنى العدد يثبت (كتابة 120 بتعدي على 1 و12) - wait for the count to settle (typing 120 passes through 1 and 12)
const CHEER_MS = 1900;

export default function OrderCart({ products, groups: pageGroups, areas, contacts, children }: { products: Priceable[]; groups: TierGroup[]; areas: AreaGroup[]; contacts: Contact[]; children: ReactNode }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [fromServer, setFromServer] = useState<NewPrices>({}); // أسعار اتغيرت بعد فتح الصفحة - prices that changed since the page opened
  const [sheet, setSheet] = useState<Tab | null>(null);
  const [fresh, setFresh] = useState<string | null>(null); // الطلب اللي لسه اتبعت - the order just sent
  const set = useCallback((id: string, n: number) => {
    setQty((q) => {
      const next = { ...q };
      if (clamp(n)) next[id] = clamp(n);
      else delete next[id];
      return next;
    });
  }, []);
  const hasItems = Object.keys(qty).length > 0;
  // من غير أصناف ومعاه طلبات محفوظة = يفتح على "طلباتي" - no items but saved orders = opens on "my orders"
  const open = useCallback((tab?: Tab) => setSheet(tab ?? (hasItems || readMine().length === 0 ? "order" : "track")), [hasItems]);
  const groups = fromServer.groups ?? pageGroups;
  const { lines, states, total, saved } = useMemo(
    () => priceCart(products.filter((p) => qty[p.id]).map((p) => ({ product: { ...p, price: fromServer.base?.[p.id] ?? p.price }, qty: qty[p.id] })), groups),
    [products, qty, fromServer, groups]
  );
  const cart = useMemo(() => ({ qty, set, open, states }), [qty, set, open, states]);
  const inCart = states.filter((s) => s.count > 0);

  // 🎉 شريحة جديدة: فرحة قصيرة، مرة واحدة لكل شريحة (الرجوع والزيادة تاني مش بيعيدها) - a new tier: a short cheer, once per tier (going back and forth doesn't repeat it)
  const reached = useRef<Record<string, number>>({});
  const [cheer, setCheer] = useState<{ saved: number; n: number } | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => {
      let up = false;
      for (const s of states) {
        if (s.count > 0 && s.at > (reached.current[s.group.id] ?? 0)) {
          reached.current[s.group.id] = s.at;
          up = true;
        }
      }
      if (up && saved > 0) setCheer((c) => ({ saved, n: (c?.n ?? 0) + 1 }));
    }, SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [states, saved]);
  useEffect(() => {
    if (!cheer) return;
    const id = window.setTimeout(() => setCheer(null), CHEER_MS);
    return () => window.clearTimeout(id);
  }, [cheer]);
  const count = lines.reduce((s, l) => s + l.qty, 0);

  return (
    <CartContext.Provider value={cart}>
      {children}
      {count > 0 && (
        <>
          <div className="pr-bar-space" style={{ height: 130 + 50 * inCart.length }} aria-hidden />
          <div className="pr-bar" role="region" aria-label="السلة">
            {inCart.length > 0 && <Nudges states={inCart} />}
            <p className="pr-bar-text" aria-live="polite">
              <span>
                🛒 <b className="font-numbers">{money(count)}</b> باكت
              </span>
              <span>
                الإجمالي <b className="font-numbers">{money(total)}</b> ج.م
              </span>
              {saved > 0 && (
                <span className="pr-saved">
                  وفّرت <b className="font-numbers">{money(saved)}</b> ج.م
                </span>
              )}
            </p>
            <button type="button" className="pr-order-btn" onClick={() => open("order")}>
              🛒 اطلب
            </button>
            {cheer && (
              <p key={cheer.n} className="pr-cheer" role="status">
                🎉 وفّرت <span className="font-numbers">{money(cheer.saved)}</span> ج.م
              </p>
            )}
          </div>
        </>
      )}
      {sheet && (
        <FullSheet tab={sheet} onTab={setSheet} onClose={() => (setSheet(null), setFresh(null))}>
          {sheet === "order" ? (
            <OrderForm
              lines={lines}
              total={total}
              saved={saved}
              areas={areas}
              onPrices={setFromServer}
              onSent={(code, phone) => {
                saveMine({ code, phone });
                setQty({});
                reached.current = {};
                setFresh(code);
                setSheet("track");
              }}
            />
          ) : (
            <TrackTab fresh={fresh} contacts={contacts} />
          )}
        </FullSheet>
      )}
    </CartContext.Provider>
  );
}

type NewPrices = { base?: Record<string, number>; groups?: TierGroup[] };
type Fields = "name" | "phone" | "address" | "gov" | "area" | "other";

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
}

// الشاشة الكاملة: تابين، Escape بيقفل، والتركيز جواها ويرجع مكانه - the full-screen sheet: two tabs; Escape closes;
// focus stays inside and returns afterwards
function FullSheet({ tab, onTab, onClose, children }: { tab: Tab; onTab: (t: Tab) => void; onClose: () => void; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".pr-sheet [data-busy='1']")) return close.current();
      if (e.key !== "Tab" || !card.current) return;
      const all = Array.from(card.current.querySelectorAll<HTMLElement>("a[href], button, input:not([tabindex='-1']), select, textarea")).filter((el) => !el.hasAttribute("disabled"));
      const [first, last] = [all[0], all[all.length - 1]];
      if (!first) return;
      const at = document.activeElement;
      const target = e.shiftKey ? (at === first || at === card.current ? last : null) : at === last ? first : null;
      if (!target) return;
      e.preventDefault();
      target.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);
  const tabs: { id: Tab; label: string }[] = [
    { id: "order", label: "🛒 اطلب" },
    { id: "track", label: "📦 طلباتي" },
  ];
  return (
    <div className="pr-sheet-back pr-full-back">
      <div ref={card} tabIndex={-1} className="pr-sheet pr-full" role="dialog" aria-modal="true" aria-label="الطلبات">
        <div className="pr-full-head">
          <div className="pr-tabs" role="tablist" aria-label="الطلبات">
            {tabs.map((x) => (
              <button key={x.id} type="button" role="tab" id={`pr-tab-${x.id}`} aria-selected={tab === x.id} aria-controls="pr-tabpanel" onClick={() => onTab(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="pr-sheet-x">
            ✕
          </button>
        </div>
        <div id="pr-tabpanel" role="tabpanel" aria-labelledby={`pr-tab-${tab}`} className="pr-full-body">
          {children}
        </div>
      </div>
    </div>
  );
}

function OrderForm({ lines, total, saved, areas, onPrices, onSent }: { lines: PricedLine[]; total: number; saved: number; areas: AreaGroup[]; onPrices: (p: NewPrices) => void; onSent: (code: string, phone: string) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [gov, setGov] = useState("");
  const [area, setArea] = useState("");
  const [notListed, setNotListed] = useState(false); // "مش لاقي منطقتي": بيكتبها بإيده - "can't find my area": typed by hand
  const [other, setOther] = useState("");
  const [notes, setNotes] = useState("");
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // نفس المفتاح طول ما الطلب نفسه متغيرش: الإعادة بعد ما النت يقطع مش بتعمل طلب تاني - same key while the order is
  // unchanged, so a retry after a dropped connection never creates a second order
  const attempt = useRef({ content: "", key: "" });
  const busyRef = useRef(false);

  // بيانات آخر مرة - last time's details
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "{}");
      if (typeof saved.name === "string") setName(saved.name);
      if (typeof saved.phone === "string") setPhone(saved.phone);
      if (typeof saved.address === "string") setAddress(saved.address);
    } catch {}
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current || !lines.length) return;
    const tel = cleanPhone(phone);
    const place = (notListed ? other : area).trim();
    const bad: Partial<Record<Fields, string>> = {};
    if (name.trim().length < 2) bad.name = "اكتب اسمك";
    if (!PHONE_RE.test(tel)) bad.phone = "رقم الموبايل لازم 11 رقم ويبدأ بـ 01";
    if (!gov) bad.gov = "اختار المحافظة";
    else if (!area && !notListed) bad.area = `اختار المنطقة من القايمة، أو "${NOT_LISTED}"`;
    else if (notListed && place.length < 2) bad.other = "اكتب منطقتك";
    if (address.trim().length < 3) bad.address = "اكتب العنوان";
    setErrors(bad);
    setMessage("");
    const firstBad = Object.keys(bad)[0];
    if (firstBad) return document.getElementById(`order-${firstBad}`)?.focus();

    const order = { name: name.trim(), phone: tel, address: address.trim(), governorate: gov, area: place, areaOther: notListed, notes: notes.trim(), items: lines.map(({ id, qty }) => ({ id, qty })), shownTotal: total };
    const content = JSON.stringify(order);
    if (attempt.current.content !== content) attempt.current = { content, key: newKey() };
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await fetch("/api/order-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...order, key: attempt.current.key, [ORDER_LIMITS.trap]: trap }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (out.base) onPrices({ base: out.base, groups: out.groups });
        setMessage(String(out.error ?? "الطلب ما اتبعتش — جرب تاني"));
        return;
      }
      try {
        localStorage.setItem(SAVED_KEY, JSON.stringify({ name: order.name, phone: order.phone, address: order.address }));
      } catch {}
      onSent(String(out.code), order.phone);
    } catch {
      setMessage("مفيش نت — جرب تاني (الطلب مش هيتكرر)");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const govAreas = useMemo(() => areas.find((g) => g.name === gov)?.areas ?? null, [areas, gov]);
  const invalid = (k: Fields) => ({ id: `order-${k}`, "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `order-${k}-err` : undefined });
  const error = (k: Fields) =>
    errors[k] && (
      <span id={`order-${k}-err`} className="pr-err">
        {errors[k]}
      </span>
    );

  if (!lines.length)
    return (
      <div className="pr-empty-cart">
        <p>🛒 السلة فاضية</p>
        <p>اختار الكميات من الصفحة بالـ + وبعدين ارجع هنا</p>
      </div>
    );

  return (
    <div data-busy={busy ? "1" : "0"}>
          <form onSubmit={submit} noValidate>
            <h2 id="order-title">🛒 طلبك</h2>
            <ul className="pr-sum">
              {lines.map((l) => (
                <li key={l.id}>
                  <span>
                    {l.name}{" "}
                    <small className="font-numbers" dir="ltr">
                      {money(l.qty)} × {money(l.price)}
                    </small>{" "}
                    {l.saved > 0 && <OldPrice value={l.base} />}
                  </span>
                  <b className="font-numbers">{money(l.total)}</b>
                </li>
              ))}
              <SavedRow saved={saved} />
              <li className="pr-sum-total">
                <span>الإجمالي</span>
                <b>
                  <span className="font-numbers">{money(total)}</span> ج.م
                </b>
              </li>
            </ul>
            <label className="pr-field">
              الاسم *
              <input {...invalid("name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={ORDER_LIMITS.name} autoComplete="name" />
              {error("name")}
            </label>
            <label className="pr-field">
              رقم الموبايل *
              <input {...invalid("phone")} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" dir="ltr" maxLength={20} placeholder="01xxxxxxxxx" autoComplete="tel" />
              {error("phone")}
            </label>
            <label className="pr-field">
              المحافظة *
              <select
                {...invalid("gov")}
                value={gov}
                onChange={(e) => {
                  setGov(e.target.value);
                  setErrors((x) => ({ ...x, gov: undefined, area: undefined, other: undefined })); // اختار خلاص: الأحمر يروح - chosen: the red goes
                  setArea("");
                  setNotListed(false);
                  setOther("");
                }}
              >
                <option value="">اختار المحافظة</option>
                {areas.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
              {error("gov")}
            </label>
            {/* مش <label> حوالين القايمة: الضغط على اختيار كان هيرجّع التركيز للخانة - not a wrapping <label>: a tap on an option would focus the box again */}
            <div className="pr-field pr-field-area">
              <label htmlFor="order-area">المنطقة *</label>
              <AreaPicker
                areas={govAreas}
                value={area}
                other={notListed}
                invalid={invalid("area")}
                onChange={(a, o, typed) => {
                  setArea(a);
                  setNotListed(o);
                  if (a || o) setErrors((x) => ({ ...x, area: undefined, other: undefined }));
                  if (o) setOther(typed);
                }}
              />
              <span className="pr-muted">لو منطقتك مش موجودة اختار أقرب منطقة ليك</span>
              {error("area")}
            </div>
            {notListed && (
              <label className="pr-field">
                اكتب منطقتك *
                <input {...invalid("other")} value={other} onChange={(e) => setOther(e.target.value)} maxLength={ORDER_LIMITS.area} />
                {error("other")}
              </label>
            )}
            <label className="pr-field">
              العنوان *
              <input {...invalid("address")} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={ORDER_LIMITS.address} autoComplete="street-address" />
              {error("address")}
            </label>
            <label className="pr-field">
              ملاحظات (اختياري)
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={ORDER_LIMITS.notes} rows={2} />
            </label>
            {/* فخ للبوتات: مستخبي ومش بيتوصله بالكيبورد - a bot trap: hidden and not reachable by keyboard */}
            <div className="pr-trap" aria-hidden>
              <input type="text" name={ORDER_LIMITS.trap} tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
            </div>
            {message && (
              <p className="pr-err pr-err-box" role="alert">
                {message}
              </p>
            )}
            <button type="submit" className="pr-order-btn pr-send" disabled={busy}>
              {busy ? "جاري الإرسال…" : "إرسال الطلب"}
            </button>
          </form>
    </div>
  );
}

// ===== 📦 طلباتي - my orders =====
const STEPS: { id: Exclude<OrderStatus, "cancelled">; label: string }[] = [
  { id: "new", label: "📝 اتبعت" },
  { id: "confirmed", label: "✅ اتأكد (اتواصلنا معاك)" },
  { id: "shipping", label: "🚚 في الطريق مع المندوب" },
  { id: "delivered", label: "📦 اتسلّم" },
];
const when = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
type Found = { mine: Mine; order: PublicOrder | null; error: string | null };

async function lookup(m: Mine): Promise<{ order: PublicOrder | null; error: string | null }> {
  try {
    const res = await fetch(`/api/order-requests/track?${new URLSearchParams({ phone: m.phone, order: m.code })}`, { cache: "no-store" });
    const out = await res.json().catch(() => ({}));
    return res.ok ? { order: out.order as PublicOrder, error: null } : { order: null, error: String(out.error ?? "مش قادرين نجيب الطلب دلوقتي") };
  } catch {
    return { order: null, error: "مفيش نت — جرب تاني" };
  }
}

function TrackTab({ fresh, contacts }: { fresh: string | null; contacts: Contact[] }) {
  const [found, setFound] = useState<Found[] | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  // الطلبات المحفوظة على الموبايل ده، وبتتحدث كل دقيقة والصفحة ظاهرة - the saved orders, refreshed every minute while visible
  const refresh = useCallback(async () => {
    const mine = readMine();
    const results = await Promise.all(mine.map(async (m) => ({ mine: m, ...(await lookup(m)) })));
    setFound(results);
  }, []);
  useEffect(() => {
    refresh();
    const id = window.setInterval(() => document.visibilityState === "visible" && refresh(), 60_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const m = { phone: cleanPhone(phone), code: cleanCode(code) };
    if (!PHONE_RE.test(m.phone) || !m.code) return setFormError("اكتب رقم الموبايل (11 رقم) ورقم الطلب (زي \u2066SF-7K3Q9\u2069)");
    setBusy(true);
    setFormError("");
    const r = await lookup(m);
    setBusy(false);
    if (!r.order) return setFormError(r.error ?? "");
    saveMine(m);
    setPhone("");
    setCode("");
    setFound((list) => [{ mine: m, ...r }, ...(list ?? []).filter((x) => x.mine.code !== m.code)]);
  };

  const update = (code: string, order: PublicOrder) => setFound((list) => (list ?? []).map((x) => (x.mine.code === code ? { ...x, order, error: null } : x)));

  return (
    <div className="pr-track">
      {fresh && (
        <p className="pr-fresh" role="status">
          ✅ طلبك وصل — هنكلمك قريب. رقم الطلب <b className="font-numbers" dir="ltr">{fresh}</b>
        </p>
      )}
      {found === null && <p className="pr-muted">جاري التحميل…</p>}
      {found?.length === 0 && <p className="pr-muted">مفيش طلبات محفوظة على الموبايل ده</p>}
      {found?.map((f) =>
        f.order ? (
          <OrderCard key={f.mine.code} mine={f.mine} order={f.order} contacts={contacts} highlight={f.mine.code === fresh} onChange={(o) => update(f.mine.code, o)} />
        ) : (
          <div key={f.mine.code} className="pr-ocard">
            <p>
              <b className="font-numbers" dir="ltr">{f.mine.code}</b>
            </p>
            <p className="pr-err">{f.error}</p>
          </div>
        )
      )}

      <form onSubmit={search} noValidate className="pr-track-form">
        <h3>🔎 تابع طلب من موبايل تاني</h3>
        <label className="pr-field">
          رقم الموبايل *
          <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" dir="ltr" maxLength={20} placeholder="01xxxxxxxxx" autoComplete="tel" />
        </label>
        <label className="pr-field">
          رقم الطلب *
          <input value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" maxLength={12} placeholder="SF-7K3Q9" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </label>
        {formError && (
          <p className="pr-err pr-err-box" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="pr-order-btn pr-send" disabled={busy}>
          {busy ? "بندوّر…" : "تابع الطلب"}
        </button>
      </form>
    </div>
  );
}

function OrderCard({ mine, order, contacts, highlight, onChange }: { mine: Mine; order: PublicOrder; contacts: Contact[]; highlight: boolean; onChange: (o: PublicOrder) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const call = contacts.find((c) => c.call);
  const wa = contacts.find((c) => c.whatsapp);
  const cancelled = order.status === "cancelled";
  const reached = cancelled ? STEPS.filter((s) => order.times[s.id]).length : STEPS.findIndex((s) => s.id === order.status) + 1;

  const cancel = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/order-requests/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: mine.phone, order: mine.code }) });
      const out = await res.json().catch(() => ({}));
      if (out.order) onChange(out.order as PublicOrder);
      if (!res.ok) setError(String(out.error ?? "الطلب ما اتلغاش — جرب تاني"));
      else setAsking(false);
    } catch {
      setError("مفيش نت — جرب تاني");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`pr-ocard${highlight ? " pr-ocard-new" : ""}`} aria-label={`طلب ${order.code}`}>
      <div className="pr-ocard-head">
        <b className="font-numbers" dir="ltr">{order.code}</b>
        <span className="pr-muted">{when(order.createdAt)}</span>
      </div>
      <ul className="pr-sum">
        {order.items.map((i, k) => (
          <li key={k}>
            <span>
              {i.name}{" "}
              <small className="font-numbers" dir="ltr">
                {money(i.qty)} × {money(i.price)}
              </small>{" "}
              {!!i.saved && !!i.base && <OldPrice value={i.base} />}
            </span>
            <b className="font-numbers">{money(i.total)}</b>
          </li>
        ))}
        <SavedRow saved={order.items.reduce((s, i) => s + (i.saved ?? 0), 0)} />
        <li className="pr-sum-total">
          <span>الإجمالي</span>
          <b>
            <span className="font-numbers">{money(order.total)}</span> ج.م
          </b>
        </li>
      </ul>
      <ol className="pr-steps" aria-label="حالة الطلب">
        {STEPS.map((s, k) => {
          const done = k < reached;
          const current = !cancelled && k === reached - 1;
          return (
            <li key={s.id} className={done ? (current ? "pr-step-now" : "pr-step-done") : "pr-step-todo"} aria-current={current ? "step" : undefined}>
              <span>
                {s.label}
                {s.id === "shipping" && order.rep && done ? ` ${order.rep}` : ""}
              </span>
              {done && order.times[s.id] && <small>{when(order.times[s.id]!)}</small>}
            </li>
          );
        })}
        {cancelled && (
          <li className="pr-step-cancel" aria-current="step">
            <span>❌ اتلغى{order.cancelledBy === "customer" ? " (انت لغيته)" : ""}</span>
            {order.reason && <small>السبب: {order.reason}</small>}
            {order.times.cancelled && <small>{when(order.times.cancelled)}</small>}
          </li>
        )}
      </ol>
      <div className="pr-ocard-actions">
        {call && (
          <a href={`tel:${call.tel}`} className="pr-chip pr-chip-call">
            📞 كلمنا
          </a>
        )}
        {wa && (
          <a href={`https://wa.me/${wa.waNumber}?text=${encodeURIComponent(`استفسار عن طلب رقم ${order.code}`)}`} target="_blank" rel="noopener noreferrer" className="pr-chip pr-chip-wa">
            واتساب
          </a>
        )}
        {order.status === "new" && !asking && (
          <button type="button" className="pr-chip pr-chip-cancel" onClick={() => setAsking(true)}>
            ❌ إلغاء الطلب
          </button>
        )}
      </div>
      {asking && order.status === "new" && (
        <div className="pr-confirm" role="alertdialog" aria-label="تأكيد الإلغاء" data-busy={busy ? "1" : "0"}>
          <p>متأكد إنك عايز تلغي الطلب <b className="font-numbers" dir="ltr">{order.code}</b>؟</p>
          <div>
            <button type="button" className="pr-chip pr-chip-cancel" onClick={cancel} disabled={busy}>
              {busy ? "…" : "أيوه، الغي"}
            </button>
            <button type="button" className="pr-chip" onClick={() => setAsking(false)} disabled={busy}>
              لا، سيبه
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="pr-err pr-err-box" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
