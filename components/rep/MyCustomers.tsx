"use client";

// 👥 عملائي: عملاء خط المندوب بس — بحث، ➕ عميل جديد، ✏️ تعديل (الاسم / الموبايل / المنطقة / العنوان) بيتكتب في ERPNext بعد «حفظ»،
// و🗑️ شيله من قايمتي (التطبيق بس — بيظهر في مراجعة الداشبورد، ERPNext مش بيتغير). كله بيتعرض على طول (optimistic)
// My customers: only the rep's route — search, ➕ new, ✏️ edit (written to ERPNext after «حفظ»), 🗑️ remove from my list (the
// app only — shown in the dashboard review; ERPNext untouched). Everything shows at once (optimistic)
// + التفاصيل (قراية بس): المديونية وآخر شرا وباكت الشهر، وشرايح صفحة العملاء بنفس قواعدها، والضغط = لوحة العميل
// + details (read only): debt, last purchase, month packets, the customers page's categories with its rules; a tap = the sheet
import { useCallback, useEffect, useMemo, useState } from "react";
import { MessageCircle, Pencil, Phone, Search, Trash2, UserPlus, X } from "lucide-react";
import type { RepCustomer, RepCustomerInfo, RepCustomerList, RepCustomerSheet, RepOptions } from "@/lib/rep-types";
import { money, rememberEdit, repFetch } from "./api";
import NewCustomer from "./NewCustomer";
import GpsPin, { pinBody, type Pin } from "./GpsPin";
import { STATUS_TEXT, type NearCustomer } from "@/lib/new-customers-types";
import { waNumber } from "../customers/common";

// شرايح صفحة العملاء (نفس الأسماء والقواعد: kpiDefs في CustomersPage) - the customers page's categories (same names and rules)
type Cat = "all" | "month" | "new" | "notActive" | "inactive" | "debt";
const CATS: { id: Cat; label: string; cls: string; test: (c: RepCustomerInfo) => boolean }[] = [
  { id: "all", label: "👥 الكل", cls: "text-white", test: () => true },
  { id: "month", label: "🟢 اشتروا الشهر", cls: "text-statusGreen", test: (c) => c.activeMonth },
  { id: "debt", label: "💰 عليهم مديونية", cls: "text-brandOrange", test: (c) => c.debt > 0.5 },
  { id: "notActive", label: "🟡 مش نشطين", cls: "text-statusAmber", test: (c) => c.activity === "notActive" },
  { id: "inactive", label: "🔴 المتوقفين", cls: "text-statusRed", test: (c) => c.activity === "stopped" },
  { id: "new", label: "✨ جداد الشهر", cls: "text-sky-300", test: (c) => c.isNew },
];
// ترتيب كل شريحة (زي LIST_SORT في صفحة العملاء) - each category's order (like LIST_SORT on the customers page)
const SORTS: Record<Cat, (a: RepCustomerInfo, b: RepCustomerInfo) => number> = {
  all: (a, b) => a.name.localeCompare(b.name, "ar"),
  month: (a, b) => b.monthPackets - a.monthPackets,
  new: (a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? ""),
  notActive: (a, b) => (a.lastDate ?? "").localeCompare(b.lastDate ?? ""),
  inactive: (a, b) => (a.lastDate ?? "").localeCompare(b.lastDate ?? ""),
  debt: (a, b) => b.debt - a.debt,
};
const ACTIVITY: Record<RepCustomerInfo["activity"], { dot: string; text: string }> = {
  active: { dot: "bg-statusGreen", text: "نشط" },
  notActive: { dot: "bg-statusAmber", text: "مش نشط" },
  stopped: { dot: "bg-statusRed", text: "متوقف" },
};
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const dmy = (d: string) => `${dm(d)}/${d.slice(2, 4)}`;
const sinceText = (days: number | null) => (days === null ? "" : days <= 0 ? "النهارده" : days === 1 ? "امبارح" : `من ${days} يوم`);
const DETAILS_KEY = "elsafwa:rep:customers:";
const PAGE = 120; // المصنع عنده عملاء كتير: بيتعرضوا على دفعات - the factory has many customers: shown in batches

// 📞 اتصال + واتساب - call + WhatsApp
function ContactButtons({ phone, big = false }: { phone: string | null | undefined; big?: boolean }) {
  if (!phone) return <span className="text-[13px] text-statusAmber">مفيش موبايل</span>;
  const wa = waNumber(phone);
  const h = big ? "h-12 text-[16px]" : "h-10 text-[14px]";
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

const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const digits = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");

type EditState = { id: string; name: string; phone: string; area: string; address: string };

export default function MyCustomers({ options, setCustomers, onToast, initialQuery = "", onInvoice, onCollect }: {
  initialQuery?: string;
  options: RepOptions;
  onInvoice?: (c: RepCustomer) => void; // 🧾 فاتورة جديدة للعميل ده - a new invoice for this customer
  onCollect?: (c: RepCustomer) => void; // 💵 تحصيل من العميل ده - a collection from this customer
  setCustomers: (update: (list: RepCustomer[]) => RepCustomer[]) => void;
  onToast: (text: string, tone?: "ok" | "err", action?: { label: string; run: () => void }) => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [creating, setCreating] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<RepCustomer | null>(null);
  const [reason, setReason] = useState("");
  const [cat, setCat] = useState<Cat>("all");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<RepCustomer | null>(null);

  // 📋 التفاصيل: آخر نسخة على الموبايل على طول، وبعدين من السيرفر - the details: the phone's last copy at once, then the server
  const key = `${DETAILS_KEY}${options.rep.id}`;
  const [details, setDetails] = useState<RepCustomerList | null>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as RepCustomerList) : null;
    } catch {
      return null;
    }
  });
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const loadDetails = useCallback(async () => {
    try {
      const fresh = await repFetch<RepCustomerList>("/api/rep/customers", { timeoutMs: 25_000 });
      setDetails(fresh);
      setDetailsError(null);
      try {
        window.localStorage.setItem(key, JSON.stringify(fresh));
      } catch {}
    } catch (e) {
      setDetailsError(e instanceof Error ? e.message : "حصلت مشكلة");
    }
  }, [key]);
  useEffect(() => {
    loadDetails();
  }, [loadDetails]);
  const infoOf = useMemo(() => new Map((details?.customers ?? []).map((c) => [c.id, c])), [details]);
  // القايمة = عملاء الموبايل (فيها التعديلات اللي لسه اتعملت) + تفاصيلهم - the list = the phone's customers (fresh edits) + details
  const merged = useMemo(
    () =>
      options.customers.map((c): RepCustomerInfo => {
        const i = infoOf.get(c.id);
        return i
          ? { ...i, ...c }
          : { ...c, area: c.area ?? null, address: c.address ?? null, governorate: null, debt: 0, lastDate: null, daysSince: null, monthPackets: 0, monthAmount: 0, activeMonth: false, isNew: false, activity: "stopped" };
      }),
    [options.customers, infoOf]
  );
  const counts = useMemo(() => Object.fromEntries(CATS.map((x) => [x.id, merged.filter(x.test).length])) as Record<Cat, number>, [merged]);

  const list = useMemo(() => {
    const n = norm(q);
    const d = digits(q);
    const rule = CATS.find((x) => x.id === cat)!.test;
    const inCat = details ? merged.filter(rule) : merged;
    const hits = !n ? inCat : inCat.filter((c) => norm(c.name).includes(n) || norm(c.area ?? "").includes(n) || norm(c.address ?? "").includes(n) || (d.length >= 3 && digits(c.phone ?? "").includes(d)));
    return details && cat !== "all" ? [...hits].sort(SORTS[cat]) : hits;
  }, [merged, q, cat, details]);
  useEffect(() => setShown(PAGE), [q, cat]);

  if (creating)
    return (
      <NewCustomer
        options={options}
        initialName={q.trim()}
        onCreated={(c, warning) => {
          setCustomers((l) => [c, ...l.filter((x) => x.id !== c.id)]);
          setCreating(false);
          setQ("");
          onToast(warning ? `✓ اتسجل «${c.name}» — ${warning}` : `✓ «${c.name}» اتسجل على خطك — ⏳ مستني تأكيد الإدارة`, warning ? "err" : "ok");
        }}
        onBack={() => setCreating(false)}
        onClose={() => setCreating(false)}
      />
    );

  // ✏️ حفظ: بيتعرض على طول، ولو ERPNext رفض بيرجع زي ما كان ومعاه السبب - shown at once; reverted with the reason if refused
  const save = async () => {
    if (!edit) return;
    const was = options.customers.find((c) => c.id === edit.id);
    if (!was) return;
    const body: Record<string, string> = { id: edit.id };
    if (edit.name.trim() !== was.name) body.name = edit.name.trim();
    if (digits(edit.phone) !== digits(was.phone ?? "")) body.phone = digits(edit.phone);
    if (edit.area.trim() && edit.area.trim() !== (was.area ?? "")) body.area = edit.area.trim();
    if (edit.address.trim() && edit.address.trim() !== (was.address ?? "").split(" — ")[0]) body.address = edit.address.trim();
    if (Object.keys(body).length === 1) return setEdit(null);
    if (body.name !== undefined && body.name.length < 2) return onToast("اكتب اسم العميل", "err");
    if (body.phone && !/^01[0125]\d{8}$/.test(body.phone)) return onToast("رقم الموبايل لازم 11 رقم ويبدأ بـ 010 / 011 / 012 / 015", "err");
    const optimistic: RepCustomer = {
      ...was,
      name: body.name ?? was.name,
      phone: body.phone !== undefined ? body.phone || null : was.phone,
      area: body.area ?? was.area,
      address: body.address ? `${body.address}${(body.area ?? was.area) ? ` — ${body.area ?? was.area}` : ""}` : was.address,
    };
    setCustomers((l) => l.map((c) => (c.id === was.id ? optimistic : c)));
    setEdit(null);
    setBusy(was.id);
    try {
      const r = await repFetch<{ customer: RepCustomer; error: string | null }>("/api/rep/customer", { method: "PATCH", json: body });
      setCustomers((l) => l.map((c) => (c.id === was.id ? r.customer : c)));
      if (!r.error) rememberEdit(was.id, { ...r.customer });
      onToast(r.error ? `⚠ اتحفظ عندنا بس ERPNext رفض: ${r.error}` : `✓ اتسجل «${r.customer.name}» في السيستم`, r.error ? "err" : "ok");
    } catch (e) {
      setCustomers((l) => l.map((c) => (c.id === was.id ? was : c)));
      onToast(e instanceof Error ? e.message : "حصلت مشكلة — جرب تاني", "err");
    } finally {
      setBusy(null);
    }
  };

  // 🗑️ شيله من قايمتي: بيختفي على طول، ولو فشل بيرجع - gone at once; back if it fails
  const remove = async () => {
    if (!removing) return;
    const c = removing;
    const why = reason.trim();
    setRemoving(null);
    setReason("");
    setCustomers((l) => l.filter((x) => x.id !== c.id));
    try {
      await repFetch("/api/rep/customer", { method: "DELETE", json: { id: c.id, reason: why } });
      onToast(`🗑️ «${c.name}» اتشال من قايمتك (الإدارة هتراجعه)`, "ok", { label: "↶ تراجع", run: () => void undo(c) });
    } catch (e) {
      setCustomers((l) => (l.some((x) => x.id === c.id) ? l : [c, ...l]));
      onToast(e instanceof Error ? e.message : "حصلت مشكلة — جرب تاني", "err");
    }
  };

  // ↶ تراجع: بيرجع على طول، ولو السيرفر رفض بيتشال تاني - back at once; removed again if the server refuses
  const undo = async (c: RepCustomer) => {
    setCustomers((l) => (l.some((x) => x.id === c.id) ? l : [c, ...l]));
    try {
      const r = await repFetch<{ customer: RepCustomer | null }>("/api/rep/customer", { method: "PATCH", json: { id: c.id, restore: true } });
      if (r.customer) setCustomers((l) => l.map((x) => (x.id === c.id ? r.customer! : x)));
      onToast(`↶ «${c.name}» رجع لقايمتك`);
    } catch (e) {
      setCustomers((l) => l.filter((x) => x.id !== c.id));
      onToast(e instanceof Error ? e.message : "حصلت مشكلة — جرب تاني", "err");
    }
  };

  const input = "h-12 w-full rounded-xl border border-cardBorder bg-background/60 px-4 text-[17px] text-white outline-none focus:border-brandOrange";
  return (
    <div className="flex flex-col gap-3 pb-24">
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-cardBorder bg-card/80 px-3">
          <Search size={18} className="text-gray-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر بالاسم أو الموبايل أو المنطقة" className="h-12 min-w-0 flex-1 bg-transparent text-[17px] text-white outline-none" />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="امسح" className="-me-3.5 flex h-11 w-11 shrink-0 items-center justify-center text-gray-500">
              <X size={16} />
            </button>
          )}
        </label>
        <button type="button" onClick={() => setCreating(true)} className="flex h-12 items-center gap-1.5 rounded-xl bg-brandOrange px-4 text-[16px] font-extrabold text-white">
          <UserPlus size={18} /> جديد
        </button>
      </div>
      {/* الشرايح (نفس صفحة العملاء) - the categories (as on the customers page) */}
      {details && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {CATS.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={cat === x.id}
              onClick={() => setCat(x.id)}
              className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[14px] font-bold ${cat === x.id ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-card/70 text-gray-300"}`}
            >
              {x.label} <span className={`font-numbers font-extrabold ${x.cls}`}>{counts[x.id]}</span>
            </button>
          ))}
        </div>
      )}
      <p className="text-[14px] text-gray-400">
        {list.length === options.customers.length ? `${options.customers.length} عميل على خطك` : `${list.length} من ${options.customers.length}`}
        {cat === "inactive" && details && ` · مشتروش من ${details.stoppedDays}+ يوم أو عمرهم ما اشتروا`}
        {cat === "notActive" && details && ` · آخر شرا من ${details.activeDays + 1}–${details.stoppedDays} يوم`}
        {!details && (detailsError ? " · التفاصيل مش متاحة دلوقتي" : " · بيجيب التفاصيل…")}
      </p>

      {list.slice(0, shown).map((c) =>
        edit?.id === c.id ? (
          // ✏️ تعديل - editing
          <div key={c.id} className="flex flex-col gap-2 rounded-2xl border border-brandOrange/60 bg-card p-3">
            <input className={input} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="اسم المحل / العميل" />
            <input className={`${input} font-numbers`} dir="ltr" inputMode="numeric" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} placeholder="01xxxxxxxxx" />
            <input className={input} value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value })} placeholder="المنطقة" />
            {options.areas.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {options.areas.slice(0, 8).map((a) => (
                  <button key={a} type="button" onClick={() => setEdit({ ...edit, area: a })} className={`rounded-full border px-3 py-1 text-[14px] font-bold ${edit.area === a ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder text-gray-300"}`}>
                    {a}
                  </button>
                ))}
              </div>
            )}
            <input className={input} value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} placeholder="العنوان (الشارع / علامة مميزة)" />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={save} className="h-12 rounded-xl bg-statusGreen text-[17px] font-extrabold text-white">
                💾 حفظ
              </button>
              <button type="button" onClick={() => setEdit(null)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
                إلغاء
              </button>
            </div>
          </div>
        ) : (
          <div key={c.id} className={`flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2.5 ${busy === c.id ? "opacity-70" : ""}`}>
            <div className="flex items-start gap-2">
            <button type="button" onClick={() => setOpen(c)} className="min-w-0 flex-1 text-start" aria-label={`تفاصيل ${c.name}`}>
              <p className="flex items-center gap-1.5 text-[18px] font-bold text-white">
                {details && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${ACTIVITY[c.activity].dot}`} title={ACTIVITY[c.activity].text} />}
                <span className="truncate">{c.name}</span>
              </p>
              {(c.address || c.area) && <p className="line-clamp-2 text-[14px] text-gray-400">📍 {c.address ?? c.area}</p>}
            </button>
            <button
              type="button"
              aria-label="تعديل"
              onClick={() => setEdit({ id: c.id, name: c.name, phone: c.phone ?? "", area: c.area ?? "", address: (c.address ?? "").split(" — ")[0] })}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-cardBorder text-gray-200"
            >
              <Pencil size={18} />
            </button>
            <button type="button" aria-label="شيله من قايمتي" onClick={() => setRemoving(c)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-statusRed/50 text-statusRed">
              <Trash2 size={18} />
            </button>
            </div>
            {/* المديونية وآخر شرا وباكت الشهر - debt, last purchase, month packets */}
            {details && (
              <button type="button" onClick={() => setOpen(c)} className="grid grid-cols-3 gap-1.5 text-center">
                <span className="rounded-lg bg-background/60 px-1 py-1">
                  <span className="block text-[12px] text-gray-400">مديونية</span>
                  <span className={`block font-numbers text-[16px] font-extrabold ${c.debt > 0.5 ? "text-brandOrange" : "text-statusGreen"}`}>{c.debt > 0.5 ? money(c.debt) : "0"}</span>
                </span>
                <span className="rounded-lg bg-background/60 px-1 py-1">
                  <span className="block text-[12px] text-gray-400">آخر شرا</span>
                  <span className="block font-numbers text-[15px] font-bold text-white">{c.lastDate ? dmy(c.lastDate) : "—"}</span>
                  {c.lastDate && <span className="block text-[11px] text-gray-400">{sinceText(c.daysSince)}</span>}
                </span>
                <span className="rounded-lg bg-background/60 px-1 py-1">
                  <span className="block text-[12px] text-gray-400">باكت الشهر</span>
                  <span className="block font-numbers text-[16px] font-extrabold text-brandYellow">{c.monthPackets}</span>
                </span>
              </button>
            )}
            <ContactButtons phone={c.phone} />
          </div>
        )
      )}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-200">
          اعرض أكتر ({list.length - shown})
        </button>
      )}
      {list.length === 0 && <p className="py-8 text-center text-gray-400">{q ? "مفيش عميل بالبحث ده — «جديد» عشان تضيفه" : "مفيش عملاء في الشريحة دي"}</p>}

      {open && (
        <CustomerSheet
          customer={merged.find((c) => c.id === open.id) ?? { ...open, area: open.area ?? null, address: open.address ?? null, governorate: null, debt: 0, lastDate: null, daysSince: null, monthPackets: 0, monthAmount: 0, activeMonth: false, isNew: false, activity: "stopped" }}
          hasDetails={!!details}
          onClose={() => setOpen(null)}
          onInvoice={onInvoice ? () => (setOpen(null), onInvoice(open)) : undefined}
          onCollect={onCollect ? () => (setOpen(null), onCollect(open)) : undefined}
          canLocate={!options.rep.factory}
          onToast={onToast}
        />
      )}

      {/* 🗑️ تأكيد الشيل - confirm the removal */}
      {removing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3" onClick={() => setRemoving(null)}>
          <div className="w-full max-w-md rounded-2xl border border-cardBorder bg-card p-4" onClick={(e) => e.stopPropagation()}>
            <p className="text-[19px] font-extrabold text-white">تشيل «{removing.name}» من قايمتك؟</p>
            <p className="mt-1 text-[14px] text-gray-400">بيختفي من التطبيق بس — الإدارة هتشوفه وتقرر (مش بيتمسح من السيستم)</p>
            <input className={`${input} mt-3`} value={reason} onChange={(e) => setReason(e.target.value.slice(0, 120))} placeholder="السبب (اختياري): قفل / مش بيتعامل / مكرر…" />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={remove} className="h-12 rounded-xl bg-statusRed text-[17px] font-extrabold text-white">
                🗑️ شيله
              </button>
              <button type="button" onClick={() => setRemoving(null)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
                رجوع
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 👤 لوحة العميل (قراية بس): الموبايل والعنوان، الرصيد، باكت الشهر وآخر 3 شهور، آخر الفواتير، آخر تحصيل، و«فاتورة جديدة» / «تحصيل»
// The customer sheet (read only): phone and address, balance, packets this month and the last 3, last invoices, last collection
function CustomerSheet({ customer: c, hasDetails, onClose, onInvoice, onCollect, canLocate, onToast }: {
  customer: RepCustomerInfo;
  hasDetails: boolean;
  onClose: () => void;
  onInvoice?: () => void;
  onCollect?: () => void;
  canLocate: boolean;
  onToast: (text: string, tone: "ok" | "err") => void;
}) {
  // 📍 تحديث لوكيشن عميل موجود (اختياري، نفس قواعد العميل الجديد) - updating an existing customer's location (optional, same rules)
  const [locating, setLocating] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const [saving, setSaving] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const saveLocation = async () => {
    if (!pin || saving) return;
    setSaving(true);
    setLocError(null);
    try {
      const r = await repFetch<{ gps: { lat: number; lng: number }; near: NearCustomer[] }>("/api/rep/location", { json: { id: c.id, gps: pinBody(pin) }, timeoutMs: 30_000 });
      setSheet((s) => (s ? { ...s, gps: r.gps } : s));
      setLocating(false);
      setPin(null);
      onToast(`✓ لوكيشن «${c.name}» اتحدّث`, "ok");
    } catch (e) {
      setLocError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setSaving(false);
    }
  };
  const [sheet, setSheet] = useState<RepCustomerSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    repFetch<{ sheet: RepCustomerSheet }>(`/api/rep/customers?id=${encodeURIComponent(c.id)}`, { timeoutMs: 25_000 })
      .then((r) => !stop && setSheet(r.sheet))
      .catch((e) => !stop && setError(e instanceof Error ? e.message : "حصلت مشكلة"));
    return () => {
      stop = true;
    };
  }, [c.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const balance = sheet?.balance ?? c.debt;
  const box = "rounded-xl bg-background/60 px-3 py-2";
  const monthLabel = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center md:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={c.name}>
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-cardBorder bg-card md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2 border-b border-white/5 p-4 pb-3">
          <div className="min-w-0 flex-1">
            <p className="text-[21px] font-extrabold leading-tight text-white">{c.name}</p>
            {hasDetails && (
              <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-gray-400">
                <span className={`h-2 w-2 rounded-full ${ACTIVITY[c.activity].dot}`} /> {ACTIVITY[c.activity].text}
                {c.isNew && <span className="text-sky-300"> · ✨ جديد الشهر</span>}
                {c.distributor && <span className="text-cyan-300"> · موزع</span>}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="اقفل" className="flex h-11 w-11 items-center justify-center rounded-xl border border-cardBorder text-gray-300">
            <X size={18} />
          </button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto p-4">
          <ContactButtons phone={c.phone} big />
          {(c.address || c.area || c.governorate) && (
            <div className={box}>
              <p className="text-[15px] text-gray-200">📍 {c.address ?? c.area}</p>
              <p className="text-[13px] text-gray-400">{[c.area && `المنطقة: ${c.area}`, c.governorate && `المحافظة: ${c.governorate}`].filter(Boolean).join(" · ")}</p>
            </div>
          )}
          {sheet?.newStatus && (
            <p className={`${box} text-[15px] font-extrabold ${sheet.newStatus.status === "approved" ? "text-statusGreen" : sheet.newStatus.status === "rejected" ? "text-statusRed" : "text-statusAmber"}`}>
              {STATUS_TEXT[sheet.newStatus.status]}
              {sheet.newStatus.status === "rejected" && sheet.newStatus.reason && <span className="block text-[13px] font-semibold text-gray-300">السبب: {sheet.newStatus.reason}</span>}
            </p>
          )}
          {sheet && canLocate && (
            <div className="flex flex-col gap-2">
              {!locating ? (
                <button type="button" onClick={() => setLocating(true)} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-brandBlue/50 bg-brandBlue/10 px-3 text-[16px] font-extrabold text-sky-300">
                  📍 حدّث اللوكيشن
                  <span className="text-[13px] font-semibold text-gray-400">{sheet.gps ? "(متسجل ✓)" : "(مش متسجل)"}</span>
                </button>
              ) : (
                <>
                  <GpsPin value={pin} onChange={setPin} customerId={c.id} label="📍 خد اللوكيشن دلوقتي" />
                  {locError && <p className="text-[14px] font-bold text-statusRed">⚠️ {locError}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={!pin || saving} onClick={saveLocation} className="h-12 rounded-xl bg-statusGreen text-[16px] font-extrabold text-black disabled:opacity-45">
                      {saving ? "بيحفظ…" : "✓ احفظ اللوكيشن"}
                    </button>
                    <button type="button" disabled={saving} onClick={() => (setLocating(false), setPin(null), setLocError(null))} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">
                      رجوع
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className={`${box} ${balance > 0.5 ? "bg-brandOrange/10" : ""}`}>
              <p className="text-[13px] text-gray-400">الرصيد (مديونية)</p>
              <p className={`font-numbers text-[22px] font-extrabold ${balance > 0.5 ? "text-brandOrange" : "text-statusGreen"}`}>
                {money(Math.max(0, balance))} <span className="text-[0.6em] opacity-70">ج.م</span>
              </p>
              {balance < -0.5 && <p className="text-[12px] text-statusGreen">ليه عندنا {money(-balance)}</p>}
            </div>
            <div className={box}>
              <p className="text-[13px] text-gray-400">آخر شرا</p>
              <p className="font-numbers text-[18px] font-extrabold text-white">{c.lastDate ? dmy(c.lastDate) : "عمره ما اشترى"}</p>
              {c.lastDate && <p className="text-[12px] text-gray-400">{sinceText(c.daysSince)}</p>}
            </div>
          </div>

          {/* باكت الشهر ده وآخر 3 شهور - packets this month and the last 3 */}
          <div className="grid grid-cols-4 gap-1.5 text-center">
            {(sheet?.months ?? []).map((m, i) => (
              <div key={m.month} className={`rounded-xl px-1 py-1.5 ${i === 0 ? "bg-brandYellow/10" : "bg-background/60"}`}>
                <p className="text-[12px] text-gray-400">{i === 0 ? "الشهر ده" : monthLabel(m.month)}</p>
                <p className={`font-numbers text-[17px] font-extrabold ${i === 0 ? "text-brandYellow" : "text-white"}`}>{m.packets}</p>
                <p className="text-[11px] text-gray-500">باكت</p>
              </div>
            ))}
            {!sheet && !error && <p className="col-span-4 py-2 text-[14px] text-gray-400">جاري التحميل…</p>}
          </div>
          {error && <p className="text-center text-[14px] font-bold text-statusRed">{error}</p>}

          {/* آخر تحصيل - the last collection */}
          {sheet && sheet.lastCollection !== undefined && (
            <div className={`${box} flex items-baseline gap-2`}>
              <span className="text-[14px] font-bold text-gray-300">💵 آخر تحصيل</span>
              <span className="flex-1" />
              {sheet.lastCollection ? (
                <span className="text-[14px] text-gray-300">
                  <b className="font-numbers text-[17px] text-statusGreen">{money(sheet.lastCollection.amount)}</b> ج.م · <span className="font-numbers">{dmy(sheet.lastCollection.date)}</span>
                  {sheet.lastCollection.mode && <span className="text-gray-400"> · {sheet.lastCollection.mode}</span>}
                </span>
              ) : (
                <span className="text-[14px] text-gray-400">مفيش</span>
              )}
            </div>
          )}

          {/* آخر الفواتير - the last invoices */}
          {sheet && (
            <div className="flex flex-col gap-1.5">
              <p className="text-[15px] font-extrabold text-white">🧾 آخر الفواتير</p>
              {sheet.invoices.length === 0 && <p className="text-[14px] text-gray-400">مفيش فواتير</p>}
              {sheet.invoices.map((i) => (
                <div key={i.name} className={`grid grid-cols-[auto_1fr_auto] items-center gap-x-2 rounded-xl bg-background/60 px-3 py-1.5 ${i.isReturn ? "opacity-80" : ""}`}>
                  <span className="font-numbers text-[14px] font-bold text-gray-300">{dmy(i.date)}</span>
                  <span className="text-[13px] text-gray-400">
                    {i.isReturn ? <span className="font-bold text-statusRed">مرتجع · </span> : null}
                    <b className="font-numbers text-brandOrange">{Math.abs(i.packets)}</b> باكت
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
          )}
        </div>
        {(onInvoice || onCollect) && (
          <div className="grid grid-cols-2 gap-2 border-t border-white/5 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {onInvoice && (
              <button type="button" onClick={onInvoice} className="h-14 rounded-2xl bg-brandOrange text-[17px] font-extrabold text-white">
                🧾 فاتورة جديدة
              </button>
            )}
            {onCollect && (
              <button type="button" onClick={onCollect} className="h-14 rounded-2xl bg-statusGreen text-[17px] font-extrabold text-black">
                💵 تحصيل
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
