"use client";

// 🛒 الطلب من صفحة الأسعار: عداد على كل منتج، شريط تحت بالإجمالي، وفورم "اطلب". الأسعار هنا للعرض بس: السيرفر بيحسبها تاني.
// مفيش أي import من config هنا عشان ملف الإعدادات ميتبعتش للمتصفح (كل حاجة جاية props)
// Ordering from the prices page: a counter per product, a bottom bar with the total, and the order form. Prices here are
// for display only: the server works them out again. Nothing is imported from config, so the settings file is not sent to
// the browser (everything comes as props)
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cleanPhone, digitsOnly, ORDER_LIMITS, PHONE_RE } from "@/lib/order-rules";

type Product = { id: string; name: string; price: number };
type AreaGroup = { line: string; areas: string[] };
type Cart = { qty: Record<string, number>; set: (id: string, n: number) => void };

const CartContext = createContext<Cart | null>(null);
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const clamp = (n: number) => Math.min(ORDER_LIMITS.qty, Math.max(0, Math.trunc(n) || 0));
const SAVED_KEY = "elsafwa:order-contact";
const OTHER = "__other__";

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

export default function OrderCart({ products, areas, children }: { products: Product[]; areas: AreaGroup[]; children: ReactNode }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [newPrices, setNewPrices] = useState<Record<string, number>>({}); // أسعار اتغيرت بعد فتح الصفحة - prices that changed since the page opened
  const [open, setOpen] = useState(false);
  const set = useCallback((id: string, n: number) => {
    setQty((q) => {
      const next = { ...q };
      if (clamp(n)) next[id] = clamp(n);
      else delete next[id];
      return next;
    });
  }, []);
  const cart = useMemo(() => ({ qty, set }), [qty, set]);
  const lines = products
    .filter((p) => qty[p.id])
    .map((p) => {
      const price = newPrices[p.id] ?? p.price;
      return { id: p.id, name: p.name, qty: qty[p.id], price, total: Math.round(price * qty[p.id] * 100) / 100 };
    });
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = Math.round(lines.reduce((s, l) => s + l.total, 0) * 100) / 100;

  return (
    <CartContext.Provider value={cart}>
      {children}
      {count > 0 && (
        <>
          <div className="pr-bar-space" aria-hidden />
          <div className="pr-bar" role="region" aria-label="السلة">
            <p className="pr-bar-text" aria-live="polite">
              <span>
                🛒 <b className="font-numbers">{money(count)}</b> باكت
              </span>
              <span>
                الإجمالي <b className="font-numbers">{money(total)}</b> ج.م
              </span>
            </p>
            <button type="button" className="pr-order-btn" onClick={() => setOpen(true)}>
              اطلب
            </button>
          </div>
        </>
      )}
      {open && <OrderSheet lines={lines} total={total} areas={areas} onClose={() => setOpen(false)} onPrices={setNewPrices} onSent={() => setQty({})} />}
    </CartContext.Provider>
  );
}

type Line = { id: string; name: string; qty: number; price: number; total: number };
type Fields = "name" | "phone" | "address" | "area" | "other";

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
}

function OrderSheet({ lines, total, areas, onClose, onPrices, onSent }: { lines: Line[]; total: number; areas: AreaGroup[]; onClose: () => void; onPrices: (p: Record<string, number>) => void; onSent: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [other, setOther] = useState("");
  const [notes, setNotes] = useState("");
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  // نفس المفتاح طول ما الطلب نفسه متغيرش: الإعادة بعد ما النت يقطع مش بتعمل طلب تاني - same key while the order is
  // unchanged, so a retry after a dropped connection never creates a second order
  const attempt = useRef({ content: "", key: "" });
  const card = useRef<HTMLDivElement>(null);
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

  // Escape بيقفل، والتركيز جوه الفورم ويرجع مكانه - Escape closes; focus stays inside and returns afterwards
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) return close.current();
      if (e.key !== "Tab" || !card.current) return;
      const all = Array.from(card.current.querySelectorAll<HTMLElement>("button, input:not([tabindex='-1']), select, textarea")).filter((el) => !el.hasAttribute("disabled"));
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
  useEffect(() => {
    if (sent !== null) card.current?.focus();
  }, [sent]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current || !lines.length) return;
    const tel = cleanPhone(phone);
    const place = (area === OTHER ? other : area).trim();
    const bad: Partial<Record<Fields, string>> = {};
    if (name.trim().length < 2) bad.name = "اكتب اسمك";
    if (!PHONE_RE.test(tel)) bad.phone = "رقم الموبايل لازم 11 رقم ويبدأ بـ 01";
    if (address.trim().length < 3) bad.address = "اكتب العنوان";
    if (!area) bad.area = "اختار المنطقة";
    else if (area === OTHER && place.length < 2) bad.other = "اكتب اسم المنطقة";
    setErrors(bad);
    setMessage("");
    const firstBad = Object.keys(bad)[0];
    if (firstBad) return document.getElementById(`order-${firstBad}`)?.focus();

    const order = { name: name.trim(), phone: tel, address: address.trim(), area: place, notes: notes.trim(), items: lines.map(({ id, qty }) => ({ id, qty })), shownTotal: total };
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
        if (out.prices) onPrices(out.prices);
        setMessage(String(out.error ?? "الطلب ما اتبعتش — جرب تاني"));
        return;
      }
      try {
        localStorage.setItem(SAVED_KEY, JSON.stringify({ name: order.name, phone: order.phone, address: order.address }));
      } catch {}
      setSent(Number(out.id));
      onSent();
    } catch {
      setMessage("مفيش نت — جرب تاني (الطلب مش هيتكرر)");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const invalid = (k: Fields) => ({ id: `order-${k}`, "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `order-${k}-err` : undefined });
  const error = (k: Fields) =>
    errors[k] && (
      <span id={`order-${k}-err`} className="pr-err">
        {errors[k]}
      </span>
    );

  return (
    <div className="pr-sheet-back" onClick={() => !busy && onClose()}>
      <div ref={card} tabIndex={-1} className="pr-sheet" role="dialog" aria-modal="true" aria-labelledby="order-title" onClick={(e) => e.stopPropagation()}>
        {sent !== null ? (
          <div className="pr-sent" role="status">
            <h2 id="order-title">✅ طلبك وصل — هنكلمك قريب</h2>
            <p>
              رقم الطلب <b className="font-numbers" dir="ltr">#{sent}</b>
            </p>
            <button type="button" className="pr-order-btn" onClick={onClose}>
              تمام
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <div className="pr-sheet-head">
              <h2 id="order-title">🛒 طلبك</h2>
              <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="pr-sheet-x">
                ✕
              </button>
            </div>
            <ul className="pr-sum">
              {lines.map((l) => (
                <li key={l.id}>
                  <span>
                    {l.name}{" "}
                    <small className="font-numbers" dir="ltr">
                      {money(l.qty)} × {money(l.price)}
                    </small>
                  </span>
                  <b className="font-numbers">{money(l.total)}</b>
                </li>
              ))}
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
              المنطقة *
              <select {...invalid("area")} value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">اختار المنطقة</option>
                {areas.map((g) => (
                  <optgroup key={g.line} label={g.line}>
                    {g.areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={OTHER}>منطقة أخرى</option>
              </select>
              {error("area")}
            </label>
            {area === OTHER && (
              <label className="pr-field">
                اسم المنطقة *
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
        )}
      </div>
    </div>
  );
}
