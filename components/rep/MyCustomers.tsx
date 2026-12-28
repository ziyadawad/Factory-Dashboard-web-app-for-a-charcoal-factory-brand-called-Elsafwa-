"use client";

// 👥 عملائي: عملاء خط المندوب بس — بحث، ➕ عميل جديد، المديونية وآخر شرا وباكت الشهر، وشرايح صفحة العملاء بنفس قواعدها.
// الضغط / ✏️ / 🚫 بيفتحوا كارت العميل (CustomerCard.tsx) - My customers: only the rep's route — search, ➕ new, debt, last purchase and month
// packets, with the customers page's categories and rules. A tap / ✏️ / 🚫 opens the customer card (CustomerCard.tsx)
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Search, Trash2, UserPlus, X } from "lucide-react";
import type { RepCustomer, RepCustomerInfo, RepCustomerList, RepOptions } from "@/lib/rep-types";
import { money, repFetch } from "./api";
import { ACTIVITY, ContactButtons, digitsOf, dmy, sinceText, useCard } from "./CustomerCard";
import NewCustomer from "./NewCustomer";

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
const DETAILS_KEY = "elsafwa:rep:customers:";
const PAGE = 120; // المصنع عنده عملاء كتير: بيتعرضوا على دفعات - the factory has many customers: shown in batches

const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const digits = digitsOf;

export default function MyCustomers({ options, setCustomers, onToast, initialQuery = "", version = 0 }: {
  initialQuery?: string;
  options: RepOptions;
  version?: number; // اتعدّل أو اتشال عميل من الكارت - a customer was edited or removed from the card
  setCustomers: (update: (list: RepCustomer[]) => RepCustomer[]) => void;
  onToast: (text: string, tone?: "ok" | "err", action?: { label: string; run: () => void }) => void;
}) {
  const card = useCard();
  const factory = !!options.rep.factory;
  const [q, setQ] = useState(initialQuery);
  const [creating, setCreating] = useState(false);
  const [cat, setCat] = useState<Cat>("all");
  const [shown, setShown] = useState(PAGE);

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
  }, [loadDetails, version]);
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
          onToast(warning ? `✓ اتسجل «${c.name}» — ${warning}` : factory ? `✓ «${c.name}» اتسجل في عملاء المصنع` : `✓ «${c.name}» اتسجل على خطك — ⏳ مستني تأكيد الإدارة`, warning ? "err" : "ok");
        }}
        onBack={() => setCreating(false)}
        onClose={() => setCreating(false)}
      />
    );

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
        {list.length === options.customers.length ? factory ? `${options.customers.length} عميل مصنع` : `${options.customers.length} عميل على خطك` : `${list.length} من ${options.customers.length}`}
        {cat === "inactive" && details && ` · مشتروش من ${details.stoppedDays}+ يوم أو عمرهم ما اشتروا`}
        {cat === "notActive" && details && ` · آخر شرا من ${details.activeDays + 1}–${details.stoppedDays} يوم`}
        {!details && (detailsError ? " · التفاصيل مش متاحة دلوقتي" : " · بيجيب التفاصيل…")}
      </p>

      {list.slice(0, shown).map((c) => (
          <div key={c.id} className="flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2.5">
            <div className="flex items-start gap-2">
            <button type="button" onClick={() => card?.(c)} className="min-w-0 flex-1 text-start" aria-label={`تفاصيل ${c.name}`}>
              <p className="flex items-center gap-1.5 text-[18px] font-bold text-white">
                {details && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${ACTIVITY[c.activity].dot}`} title={ACTIVITY[c.activity].text} />}
                <span className="truncate">{c.name}</span>
              </p>
              {(c.address || c.area) && <p className="line-clamp-2 text-[14px] text-gray-400">📍 {c.address ?? c.area}</p>}
            </button>
            <button type="button" aria-label="تعديل البيانات" onClick={() => card?.(c, "edit")} className="flex h-11 w-11 items-center justify-center rounded-xl border border-cardBorder text-gray-200">
              <Pencil size={18} />
            </button>
            {!factory && (
                <button type="button" aria-label="شيله من خطي" onClick={() => card?.(c, "remove")} className="flex h-11 w-11 items-center justify-center rounded-xl border border-statusRed/50 text-statusRed">
                  <Trash2 size={18} />
                </button>
            )}
            </div>
            {/* المديونية وآخر شرا وباكت الشهر - debt, last purchase, month packets */}
            {details && (
              <button type="button" onClick={() => card?.(c)} className="grid grid-cols-3 gap-1.5 text-center">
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
      ))}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-200">
          اعرض أكتر ({list.length - shown})
        </button>
      )}
      {list.length === 0 && <p className="py-8 text-center text-gray-400">{q ? "مفيش عميل بالبحث ده — «جديد» عشان تضيفه" : "مفيش عملاء في الشريحة دي"}</p>}
    </div>
  );
}
