"use client";

// 👥 عملائي: عملاء خط المندوب بس — بحث، ➕ عميل جديد، ✏️ تعديل (الاسم / الموبايل / المنطقة / العنوان) بيتكتب في ERPNext بعد «حفظ»،
// و🗑️ شيله من قايمتي (التطبيق بس — بيظهر في مراجعة الداشبورد، ERPNext مش بيتغير). كله بيتعرض على طول (optimistic)
// My customers: only the rep's route — search, ➕ new, ✏️ edit (written to ERPNext after «حفظ»), 🗑️ remove from my list (the
// app only — shown in the dashboard review; ERPNext untouched). Everything shows at once (optimistic)
import { useMemo, useState } from "react";
import { Pencil, Phone, Search, Trash2, UserPlus, X } from "lucide-react";
import type { RepCustomer, RepOptions } from "@/lib/rep-types";
import { rememberEdit, repFetch } from "./api";
import NewCustomer from "./NewCustomer";

const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const digits = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");

type EditState = { id: string; name: string; phone: string; area: string; address: string };

export default function MyCustomers({ options, setCustomers, onToast, initialQuery = "" }: {
  initialQuery?: string;
  options: RepOptions;
  setCustomers: (update: (list: RepCustomer[]) => RepCustomer[]) => void;
  onToast: (text: string, tone?: "ok" | "err", action?: { label: string; run: () => void }) => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [creating, setCreating] = useState(false);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<RepCustomer | null>(null);
  const [reason, setReason] = useState("");

  const list = useMemo(() => {
    const n = norm(q);
    const d = digits(q);
    if (!n) return options.customers;
    return options.customers.filter((c) => norm(c.name).includes(n) || norm(c.area ?? "").includes(n) || (d.length >= 3 && digits(c.phone ?? "").includes(d)));
  }, [options.customers, q]);

  if (creating)
    return (
      <NewCustomer
        options={options}
        initialName={q.trim()}
        onCreated={(c, warning) => {
          setCustomers((l) => [c, ...l.filter((x) => x.id !== c.id)]);
          setCreating(false);
          setQ("");
          onToast(warning ? `✓ اتسجل «${c.name}» — ${warning}` : `✓ اتسجل «${c.name}» على خطك`, warning ? "err" : "ok");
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
      <p className="text-[14px] text-gray-400">
        {list.length === options.customers.length ? `${options.customers.length} عميل على خطك` : `${list.length} من ${options.customers.length}`}
      </p>

      {list.map((c) =>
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
          <div key={c.id} className={`flex items-center gap-2 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2.5 ${busy === c.id ? "opacity-70" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[18px] font-bold text-white">{c.name}</p>
              {(c.address || c.area) && <p className="line-clamp-2 text-[14px] text-gray-400">📍 {c.address ?? c.area}</p>}
              {c.phone ? (
                <a href={`tel:${c.phone}`} dir="ltr" className="-my-1.5 inline-flex items-center gap-1 py-1.5 font-numbers text-[14px] text-sky-300">
                  <Phone size={13} /> {c.phone}
                </a>
              ) : (
                <p className="text-[13px] text-statusAmber">مفيش موبايل</p>
              )}
            </div>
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
        )
      )}
      {list.length === 0 && <p className="py-8 text-center text-gray-400">مفيش عميل بالبحث ده — «جديد» عشان تضيفه</p>}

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
