"use client";

// 👤 كارت العميل (بيتفتح من أي مكان فيه اسم عميل): كل بياناته، آخر الفواتير والدفعات، المديونية، مكانه على الخريطة،
// «✏️ تعديل البيانات» (الاسم / التليفون / المنطقة / المحافظة / العنوان / 📍 اللوكيشن) و«🚫 شيله من خطي»
// The customer card (opens from anywhere his name shows): all details, last invoices and payments, debt, his place on the map,
// editing (name / phone / area / governorate / address / location) and "off my route"
import { createContext, useContext, useEffect, useState } from "react";
import { MapPin, MessageCircle, Phone, X } from "lucide-react";
import { REMOVE_REASONS, OPEN_DEBT, type RemoveReason } from "@/lib/customer-changes-types";
import { EGYPT_GOVERNORATES } from "@/lib/governorates";
import { mapEmbed, mapsLink, STATUS_TEXT } from "@/lib/new-customers-types";
import type { RepCustomer, RepCustomerInfo, RepCustomerSheet, RepOptions, RepSaleKind } from "@/lib/rep-types";
import { waNumber } from "../customers/common";
import { money, rememberEdit, repFetch } from "./api";
import GpsPin, { pinBody, type Pin } from "./GpsPin";

export type CardMode = "view" | "edit" | "remove";
export type OpenCard = (c: { id: string; name: string }, mode?: CardMode) => void;
// اسم العميل في أي صفحة بيفتح الكارت (null = الكارت مش متاح هنا) - a customer's name on any page opens the card (null = not available here)
export const CardContext = createContext<OpenCard | null>(null);
export const useCard = () => useContext(CardContext);

export const ACTIVITY: Record<RepCustomerInfo["activity"], { dot: string; text: string }> = {
  active: { dot: "bg-statusGreen", text: "نشط" },
  notActive: { dot: "bg-statusAmber", text: "مش نشط" },
  stopped: { dot: "bg-statusRed", text: "متوقف" },
};
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const dmy = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(2, 4)}`;
export const sinceText = (days: number | null) => (days === null ? "" : days <= 0 ? "النهارده" : days === 1 ? "امبارح" : `من ${days} يوم`);
export const digitsOf = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
export const inputCls = "h-12 w-full rounded-xl border border-cardBorder bg-background/60 px-4 text-[17px] text-white outline-none focus:border-brandOrange";
const errText = (e: unknown) => (e instanceof Error ? e.message : "حصلت مشكلة — جرب تاني");

// 📞 اتصال + واتساب - call + WhatsApp
export function ContactButtons({ phone, big = false }: { phone: string | null | undefined; big?: boolean }) {
  if (!phone) return <span className="text-[13px] text-statusAmber">مفيش موبايل</span>;
  const wa = waNumber(phone);
  const h = big ? "h-12 text-[16px]" : "h-11 text-[14px]";
  return (
    <span className="flex items-center gap-1.5">
      <a href={`tel:${phone}`} onClick={(e) => e.stopPropagation()} className={`flex ${h} items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 font-bold text-sky-300`} aria-label={`اتصل ${phone}`}>
        <Phone size={big ? 18 : 15} /> <span dir="ltr" className="font-numbers">{phone}</span>
      </a>
      {wa && (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className={`flex ${h} items-center gap-1 rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 font-bold text-statusGreen`} aria-label="واتساب">
          <MessageCircle size={big ? 18 : 15} /> واتساب
        </a>
      )}
    </span>
  );
}

export default function CustomerCard({ target, options, mode: firstMode = "view", onClose, onInvoice, onCollect, onChanged, onRemoved, onRestored, onToast }: {
  target: { id: string; name: string };
  options: RepOptions;
  mode?: CardMode;
  onClose: () => void;
  onInvoice: (c: RepCustomer, kind?: RepSaleKind) => void; // kind = 🏭 المصنع بس - the factory only
  onCollect: (c: RepCustomer) => void;
  onChanged: (c: RepCustomer) => void;
  onRemoved: (id: string) => void;
  onRestored: (c: RepCustomer) => void;
  onToast: (text: string, tone: "ok" | "err", action?: { label: string; run: () => void }) => void;
}) {
  const [mode, setMode] = useState<CardMode>(firstMode);
  const [sheet, setSheet] = useState<RepCustomerSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const phoneCopy = options.customers.find((c) => c.id === target.id); // النسخة اللي على الموبايل (بتظهر على طول) - the phone's copy, shown at once
  useEffect(() => {
    let stop = false;
    setError(null);
    repFetch<{ sheet: RepCustomerSheet }>(`/api/rep/customers?id=${encodeURIComponent(target.id)}`, { timeoutMs: 25_000 })
      .then((r) => !stop && setSheet(r.sheet))
      .catch((e) => !stop && setError(errText(e)));
    return () => {
      stop = true;
    };
  }, [target.id, version]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const factory = !!options.rep.factory;
  const info = sheet?.customer ?? null;
  // تعديل لسه حالا على الموبايل أحدث من كاش السيرفر - a fresh edit on the phone is newer than the server's cache
  const c: RepCustomer = { id: target.id, name: phoneCopy?.name ?? info?.name ?? target.name, phone: phoneCopy ? phoneCopy.phone : info?.phone ?? null, area: phoneCopy?.area ?? info?.area ?? null, address: phoneCopy?.address ?? info?.address ?? null };
  const canEdit = sheet ? sheet.canEdit : !!phoneCopy && (!factory || !!phoneCopy.own);
  const balance = sheet?.balance ?? 0;
  const box = "rounded-xl bg-background/60 px-3 py-2";

  const withdraw = async () => {
    try {
      const r = await repFetch<{ customer: RepCustomer | null }>("/api/rep/customer", { method: "PATCH", json: { id: c.id, restore: true } });
      if (r.customer) onRestored(r.customer);
      onToast("↶ طلب الشيل اتسحب", "ok");
      setVersion((v) => v + 1);
    } catch (e) {
      onToast(errText(e), "err");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center md:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={c.name}>
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-cardBorder bg-card md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2 border-b border-white/5 p-4 pb-3">
          <div className="min-w-0 flex-1">
            <p className="break-words text-[21px] font-extrabold leading-tight text-white">{c.name}</p>
            {info && (
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-gray-400">
                <span className={`h-2 w-2 rounded-full ${ACTIVITY[info.activity].dot}`} />
                {info.activity === "stopped" && info.daysSince !== null ? `متوقف من ${info.daysSince} يوم` : ACTIVITY[info.activity].text}
                {info.isNew && <span className="text-sky-300">· ✨ جديد الشهر</span>}
                {info.distributor && <span className="text-cyan-300">· موزع</span>}
                {info.offRoute && <span className="font-bold text-statusAmber">· مش على خطك</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="اقفل" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder text-gray-300">
            <X size={18} />
          </button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto p-4">
          {mode === "edit" ? (
            sheet ? (
              <EditForm
                c={c}
                governorate={info?.governorate ?? null}
                gps={!!sheet.gps}
                options={options}
                onBack={() => setMode("view")}
                onSaved={(next) => {
                  onChanged(next);
                  setMode("view");
                  setVersion((v) => v + 1);
                }}
                onToast={onToast}
              />
            ) : (
              <p className={`py-8 text-center text-[16px] ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "جاري التحميل…"}</p>
            )
          ) : mode === "remove" ? (
            sheet ? (
              <RemoveForm
                c={c}
                balance={balance}
                onBack={() => setMode("view")}
                onDone={(status) => {
                  if (status === "pending") {
                    onToast(`⏳ طلب شيل «${c.name}» راح للإدارة — هيفضل على خطك لحد ما يوافقوا`, "ok");
                    setMode("view");
                    setVersion((v) => v + 1);
                    return;
                  }
                  onRemoved(c.id);
                  onClose();
                  onToast(`🚫 «${c.name}» اتشال من خطك واتنقل لعملاء المصنع`, "ok", {
                    label: "↶ تراجع",
                    run: () =>
                      void repFetch<{ customer: RepCustomer | null }>("/api/rep/customer", { method: "PATCH", json: { id: c.id, restore: true } })
                        .then((r) => {
                          onRestored(r.customer ?? c);
                          onToast(`↶ «${c.name}» رجع لخطك`, "ok");
                        })
                        .catch((e) => onToast(errText(e), "err")),
                  });
                }}
              />
            ) : (
              <p className={`py-8 text-center text-[16px] ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "بيتأكد من المديونية…"}</p>
            )
          ) : (
            <>
              {sheet?.pendingRemoval && (
                <div className="flex flex-col gap-2 rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2.5">
                  <p className="text-[15px] font-extrabold text-statusAmber">⏳ طلب شيله من خطك مستني موافقة الإدارة</p>
                  <p className="text-[14px] text-gray-200">السبب: {sheet.pendingRemoval.reason} · عليه <b className="font-numbers">{money(sheet.pendingRemoval.debt)}</b> ج.م</p>
                  <button type="button" onClick={withdraw} className="h-11 rounded-xl border border-cardBorder text-[15px] font-bold text-gray-200">↶ اسحب الطلب</button>
                </div>
              )}
              <ContactButtons phone={c.phone} big />
              <div className={box}>
                <p className="text-[15px] text-gray-200">🏠 {c.address ?? <span className="text-statusAmber">مفيش عنوان</span>}</p>
                <p className="mt-0.5 text-[14px] text-gray-400">
                  المنطقة: <b className="text-gray-200">{c.area ?? "—"}</b> · المحافظة: <b className="text-gray-200">{info?.governorate ?? "—"}</b>
                </p>
              </div>
              {sheet && (
                sheet.gps ? (
                  <div className="shrink-0 overflow-hidden rounded-xl border border-cardBorder">
                    <iframe title="مكان العميل على الخريطة" src={mapEmbed(sheet.gps)} loading="lazy" className="pointer-events-none block h-36 w-full" />
                    <a href={mapsLink(sheet.gps)} target="_blank" rel="noreferrer" className="flex min-h-[48px] w-full items-center justify-center gap-2 bg-sky-400/10 text-[16px] font-extrabold text-sky-300">
                      <MapPin size={18} /> افتح على الخرائط
                    </a>
                  </div>
                ) : (
                  <p className={`${box} text-[14px] font-bold text-statusAmber`}>📍 اللوكيشن مش متسجل{canEdit ? " — سجّله من «تعديل البيانات» وانت عنده" : ""}</p>
                )
              )}
              {sheet?.newStatus && (
                <p className={`${box} text-[15px] font-extrabold ${sheet.newStatus.status === "approved" ? "text-statusGreen" : sheet.newStatus.status === "rejected" ? "text-statusRed" : "text-statusAmber"}`}>
                  {STATUS_TEXT[sheet.newStatus.status]}
                  {sheet.newStatus.status === "rejected" && sheet.newStatus.reason && <span className="block text-[13px] font-semibold text-gray-300">السبب: {sheet.newStatus.reason}</span>}
                </p>
              )}
              {canEdit && (
                <div className={`grid gap-2 ${factory ? "" : "grid-cols-2"}`}>
                  <button type="button" onClick={() => setMode("edit")} className="h-12 rounded-xl border border-brandOrange/60 bg-brandOrange/10 text-[16px] font-extrabold text-brandOrange">✏️ تعديل البيانات</button>
                  {!factory && <button type="button" disabled={!!sheet?.pendingRemoval} onClick={() => setMode("remove")} className="h-12 rounded-xl border border-statusRed/50 bg-statusRed/10 text-[16px] font-extrabold text-statusRed disabled:opacity-40">🚫 شيله من خطي</button>}
                </div>
              )}
              {sheet && info && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className={`${box} ${balance > OPEN_DEBT ? "bg-brandOrange/10" : ""}`}>
                      <p className="text-[13px] text-gray-400">الرصيد (مديونية)</p>
                      <p className={`font-numbers text-[22px] font-extrabold ${balance > OPEN_DEBT ? "text-brandOrange" : "text-statusGreen"}`}>
                        {money(Math.max(0, balance))} <span className="text-[0.6em] opacity-70">ج.م</span>
                      </p>
                      {balance < -OPEN_DEBT && <p className="text-[12px] text-statusGreen">ليه عندنا {money(-balance)}</p>}
                    </div>
                    <div className={box}>
                      <p className="text-[13px] text-gray-400">آخر شرا</p>
                      <p className="font-numbers text-[18px] font-extrabold text-white">{info.lastDate ? dmy(info.lastDate) : "عمره ما اشترى"}</p>
                      {info.lastDate && <p className="text-[12px] text-gray-400">{sinceText(info.daysSince)}</p>}
                    </div>
                  </div>
                  {/* باكت الشهر ده وآخر 3 شهور - packets this month and the last 3 */}
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {sheet.months.map((m, i) => (
                      <div key={m.month} className={`rounded-xl px-1 py-1.5 ${i === 0 ? "bg-brandYellow/10" : "bg-background/60"}`}>
                        <p className="text-[12px] text-gray-400">{i === 0 ? "الشهر ده" : MONTHS[Number(m.month.slice(5, 7)) - 1]}</p>
                        <p className={`font-numbers text-[17px] font-extrabold ${i === 0 ? "text-brandYellow" : "text-white"}`}>{m.packets}</p>
                        <p className="text-[11px] text-gray-500">باكت</p>
                      </div>
                    ))}
                  </div>
                  {/* آخر الفواتير - the last invoices */}
                  <div className="flex flex-col gap-1.5">
                    <p className="text-[15px] font-extrabold text-white">🧾 آخر الفواتير</p>
                    {sheet.invoices.length === 0 && <p className="text-[14px] text-gray-400">مفيش فواتير</p>}
                    {sheet.invoices.map((i) => (
                      <div key={i.name} className={`grid grid-cols-[auto_1fr_auto] items-center gap-x-2 rounded-xl bg-background/60 px-3 py-1.5 ${i.isReturn ? "opacity-80" : ""}`}>
                        <span className="font-numbers text-[14px] font-bold text-gray-300">{dmy(i.date)}</span>
                        <span className="text-[13px] text-gray-400">
                          {i.isReturn ? <span className="font-bold text-statusRed">مرتجع · </span> : null}
                          {(!i.sacks || i.packets !== 0) && <><b className="font-numbers text-brandOrange">{Math.abs(i.packets)}</b> باكت</>}
                          {!!i.sacks && <span className="text-emerald-300"> 🛍️ <b className="font-numbers">{Math.abs(i.sacks)}</b> شيكارة</span>}
                        </span>
                        <b className="font-numbers text-[16px] text-white">{money(i.amount)}</b>
                        <span />
                        <span className="col-span-2 text-end text-[12px]">
                          {i.remaining > 0.009 ? (
                            <>
                              <span className="text-statusGreen">مدفوع {money(i.paid)}</span> · <span className="text-statusAmber">باقي {money(i.remaining)}</span>
                            </>
                          ) : (
                            <span className="text-statusGreen">✓ متدفعة</span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* 💵 آخر الدفعات - the last payments */}
                  <div className="flex flex-col gap-1.5">
                    <p className="text-[15px] font-extrabold text-white">💵 آخر الدفعات</p>
                    {sheet.payments === null ? (
                      <p className="text-[14px] text-statusAmber">الدفعات مش متاحة دلوقتي</p>
                    ) : sheet.payments.length === 0 ? (
                      <p className="text-[14px] text-gray-400">مفيش دفعات</p>
                    ) : (
                      sheet.payments.map((p, i) => (
                        <div key={i} className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2">
                          <span className="font-numbers text-[14px] font-bold text-gray-300">{dmy(p.date)}</span>
                          <span className="min-w-0 flex-1 truncate text-[13px] text-gray-400">{p.gone ? <span className="font-bold text-statusRed">⚠️ ملغي في ERPNext — مش محسوب</span> : p.kind === "out" ? "رد للعميل" : p.mode ?? "—"}</span>
                          <b className={`font-numbers text-[16px] ${p.gone ? "text-statusRed line-through" : p.kind === "in" ? "text-statusGreen" : "text-statusRed"}`}>{money(p.amount)}</b>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
              {!sheet && <p className={`py-4 text-center text-[15px] ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "جاري التحميل…"}</p>}
            </>
          )}
        </div>
        {mode === "view" && !info?.offRoute && (phoneCopy || sheet) && (
          <div className={`grid gap-2 border-t border-white/5 p-3 ${factory ? "grid-cols-3" : "grid-cols-2"}`} style={{ paddingBottom: "max(0.75rem,env(safe-area-inset-bottom))" }}>
            {factory && <button type="button" onClick={() => (onClose(), onInvoice(c, "sacks"))} className="h-14 rounded-2xl bg-emerald-500 text-[17px] font-extrabold text-black">🛍️ شكاير</button>}
            <button type="button" onClick={() => (onClose(), factory ? onInvoice(c, "packets") : onInvoice(c))} className="h-14 rounded-2xl bg-brandOrange text-[17px] font-extrabold text-white">{factory ? "📦 باكتات" : "🧾 فاتورة جديدة"}</button>
            <button type="button" onClick={() => (onClose(), onCollect(c))} className="h-14 rounded-2xl bg-statusGreen text-[17px] font-extrabold text-black">💵 تحصيل</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ✏️ التعديل: اللي اتغير بس بيتبعت، واللوكيشن من GPS الموبايل بس - editing: only what changed is sent; the location is the phone's GPS only
function EditForm({ c, governorate, gps, options, onBack, onSaved, onToast }: {
  c: RepCustomer; governorate: string | null; gps: boolean; options: RepOptions; onBack: () => void; onSaved: (c: RepCustomer) => void; onToast: (text: string, tone: "ok" | "err") => void;
}) {
  const first = { name: c.name, phone: c.phone ?? "", area: c.area ?? "", governorate: governorate ?? "", address: (c.address ?? "").split(" — ")[0] };
  const [v, setV] = useState(first);
  const [pin, setPin] = useState<Pin | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const body: Record<string, string> = {};
  if (v.name.trim() !== first.name) body.name = v.name.trim();
  if (digitsOf(v.phone) !== digitsOf(first.phone)) body.phone = digitsOf(v.phone);
  if (v.area.trim() && v.area.trim() !== first.area) body.area = v.area.trim();
  if (v.governorate && v.governorate !== first.governorate) body.governorate = v.governorate;
  if (v.address.trim() && v.address.trim() !== first.address) body.address = v.address.trim();
  const dirty = Object.keys(body).length > 0;
  // بدأ ياخد اللوكيشن ولسه مخلصش: الحفظ يستنى عشان النقطة متضيعش - locating but no fix yet: saving waits so the point isn't lost
  const waiting = locating && !pin;

  const save = async () => {
    if (busy || waiting || (!dirty && !pin)) return;
    if (body.name !== undefined && body.name.length < 2) return setProblem("اكتب اسم العميل");
    if (body.phone !== undefined && !/^01[0125]\d{8}$/.test(body.phone)) return setProblem("رقم الموبايل لازم 11 رقم ويبدأ بـ 010 / 011 / 012 / 015");
    setBusy(true);
    setProblem(null);
    let next: RepCustomer = c;
    try {
      let refused: string | null = null;
      if (dirty) {
        const r = await repFetch<{ customer: RepCustomer; error: string | null }>("/api/rep/customer", { method: "PATCH", json: { id: c.id, ...body }, timeoutMs: 30_000 });
        next = r.customer;
        refused = r.error;
        if (!r.error) rememberEdit(c.id, { ...r.customer });
      }
      if (pin) await repFetch("/api/rep/location", { json: { id: c.id, gps: pinBody(pin) }, timeoutMs: 30_000 });
      onToast(refused ? `⚠ اتحفظ عندنا بس ERPNext رفض: ${refused}` : `✓ بيانات «${next.name}» اتسجلت`, refused ? "err" : "ok");
      onSaved(next);
    } catch (e) {
      setProblem(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const label = "flex flex-col gap-1 text-[14px] font-bold text-gray-400";
  return (
    <div className="flex flex-col gap-3">
      <label className={label}>الاسم
        <input className={inputCls} value={v.name} maxLength={120} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </label>
      <label className={label}>التليفون
        <input className={`${inputCls} font-numbers`} dir="ltr" inputMode="numeric" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} placeholder="01xxxxxxxxx" />
      </label>
      <label className={label}>المنطقة
        <input className={inputCls} value={v.area} maxLength={60} onChange={(e) => setV({ ...v, area: e.target.value })} placeholder="الحي / القرية" />
      </label>
      {options.areas.length > 0 && (
        <div className="-mt-1 flex flex-wrap gap-1.5">
          {options.areas.slice(0, 8).map((a) => (
            <button key={a} type="button" onClick={() => setV({ ...v, area: a })} className={`min-h-[36px] rounded-full border px-3 text-[14px] font-bold ${v.area === a ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300"}`}>{a}</button>
          ))}
        </div>
      )}
      <label className={label}>المحافظة
        <select className={inputCls} value={v.governorate} onChange={(e) => setV({ ...v, governorate: e.target.value })}>
          <option value="">— اختار —</option>
          {v.governorate && !(EGYPT_GOVERNORATES as readonly string[]).includes(v.governorate) && <option value={v.governorate}>{v.governorate}</option>}
          {EGYPT_GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      <label className={label}>العنوان وعلامة مميزة
        <input className={inputCls} value={v.address} maxLength={140} onChange={(e) => setV({ ...v, address: e.target.value })} placeholder="الشارع / جنب إيه" />
      </label>
      {locating ? (
        <>
          <GpsPin value={pin} onChange={setPin} customerId={c.id} label="📍 خد اللوكيشن دلوقتي" />
          <button type="button" onClick={() => (setLocating(false), setPin(null))} className="min-h-[44px] self-center px-4 text-[14px] font-bold text-gray-400 underline">سيب اللوكيشن زي ما هو</button>
        </>
      ) : (
        <button type="button" onClick={() => setLocating(true)} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-brandBlue/50 bg-brandBlue/10 px-3 text-[16px] font-extrabold text-sky-300">
          📍 {gps ? "حدّث اللوكيشن" : "سجّل اللوكيشن"} <span className="text-[13px] font-semibold text-gray-400">(وانت عند المحل)</span>
        </button>
      )}
      {problem && <p role="alert" className="text-[15px] font-bold text-statusRed">⚠️ {problem}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy || waiting || (!dirty && !pin)} onClick={save} className="h-12 rounded-xl bg-statusGreen text-[17px] font-extrabold text-black disabled:opacity-45">{busy ? "بيحفظ…" : waiting ? "حدد اللوكيشن الأول" : "💾 حفظ"}</button>
        <button type="button" disabled={busy} onClick={onBack} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">رجوع</button>
      </div>
    </div>
  );
}

// 🚫 الشيل: السبب إجباري؛ عليه مديونية = طلب للإدارة - removing: a reason is required; a debt = a request to the management
function RemoveForm({ c, balance, onBack, onDone }: { c: RepCustomer; balance: number; onBack: () => void; onDone: (status: "moved" | "pending") => void }) {
  const [reason, setReason] = useState<RemoveReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const owes = balance > OPEN_DEBT;
  const ready = !!reason && (reason !== "other" || note.trim().length >= 2);
  const run = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await repFetch<{ status: "moved" | "pending" }>("/api/rep/customer", { method: "DELETE", json: { id: c.id, reason, note: note.trim() }, timeoutMs: 40_000 });
      onDone(r.status);
    } catch (e) {
      setProblem(errText(e));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[19px] font-extrabold text-white">تشيل «{c.name}» من خطك؟</p>
      {owes ? (
        <p className="rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2.5 text-[15px] font-bold text-statusAmber">
          عليه <b className="font-numbers">{money(balance)}</b> ج.م — الطلب هيروح للإدارة، وهيفضل على خطك لحد ما يوافقوا
        </p>
      ) : (
        <p className="text-[15px] text-gray-300">هيتنقل على طول لعملاء المصنع ومش هيظهر عندك. فواتيره القديمة زي ما هي.</p>
      )}
      <p className="text-[15px] font-bold text-gray-300">السبب:</p>
      <div className="grid grid-cols-2 gap-2">
        {REMOVE_REASONS.map((r) => (
          <button key={r.id} type="button" aria-pressed={reason === r.id} onClick={() => setReason(r.id)} className={`min-h-[48px] rounded-xl border px-2 text-[16px] font-bold ${reason === r.id ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-200"}`}>{r.label}</button>
        ))}
      </div>
      <input className={inputCls} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={reason === "other" ? "اكتب السبب" : "ملاحظة (اختياري)"} aria-label="ملاحظة" />
      {problem && <p role="alert" className="text-[15px] font-bold text-statusRed">⚠️ {problem}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={!ready || busy} onClick={run} className="h-12 rounded-xl bg-statusRed text-[16px] font-extrabold text-white disabled:opacity-45">{busy ? "لحظة…" : owes ? "⏳ ابعت الطلب" : "🚫 شيله من خطي"}</button>
        <button type="button" disabled={busy} onClick={onBack} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">رجوع</button>
      </div>
    </div>
  );
}
