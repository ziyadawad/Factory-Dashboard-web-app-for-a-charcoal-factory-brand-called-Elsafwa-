"use client";

// 🔔 جرس صفحة مبيعات المناديب: كل تحميل عربية (إشعار بس، من غير موافقة) والرقم الأحمر = اللي لسه ماشافهوش. الضغط على صف بيفتح
// لوحة تحميل المندوب على التحميل ده في السجل. والعملاء الجدد المستنيين (لأصحابها): الرقم الأصفر وصف فوق
// 🗑️ وفواتير المناديب اللي حذفوها بنفسهم (معلومة بس) - and the invoices reps deleted themselves (info only)
// The reps' sales page bell: every van load (info only, no approval); the red number = the unseen ones. A row opens that rep's
// loading sheet at this load in the history. New customers waiting (for their users): the amber number and a row on top
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toEnglishDigits } from "@/lib/format";
import { useSection, useShareScope, useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";
import { requestVanLoadOpen } from "@/lib/van-load-alerts";
import type { LoadBell, LoadNotice } from "@/lib/van-loads";
import { getJson, Modal, postJson, when } from "./control/ui";
import { BellButton, NEW_CUSTOMERS_URL, usePendingNewCustomers } from "./NewCustomerBell";

const API = "/api/sales/van-loads/bell";
const n0 = (n: number) => n.toLocaleString("en-US");

export default function SalesBell() {
  const viewer = useViewer();
  const share = useShareScope();
  const vans = useSection("sales.vans") && !share && !!viewer.name && (!viewer.legacy || viewer.admin);
  const customers = usePendingNewCustomers();
  const showCustomers = customers.allowed && viewer.settings.newCustomerBell;
  const { data, error, mutate } = usePolling<LoadBell>(vans ? API : null, getJson, viewer.settings.bellSeconds * 1000, vans, { keepPreviousData: true, revalidateOnFocus: true });
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set()); // اللي كان جديد لما الجرس اتفتح - what was new when the bell was opened
  const close = useCallback(() => setOpen(false), []);

  // التحميلات والفواتير المحذوفة مع بعض، الأحدث الأول - loads and deleted invoices together, newest first
  const rows = [...(data?.loads ?? []).map((load) => ({ key: `l${load.id}`, at: load.at, isNew: load.isNew, load, gone: null })), ...(data?.deletes ?? []).map((gone) => ({ key: `d${gone.id}`, at: gone.at, isNew: gone.isNew, load: null, gone }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const newIds = rows.filter((r) => r.isNew).map((r) => r.key).join(",");
  const newest = rows[0]?.at;
  // مفتوح قدامه = اتشاف، والرقم بينزل على طول - open on screen = seen, and the number drops at once
  useEffect(() => {
    if (!open || !newIds || !newest) return;
    setFresh((f) => new Set([...Array.from(f), ...newIds.split(",")]));
    void mutate((d) => d && { unseen: 0, loads: d.loads.map((l) => ({ ...l, isNew: false })), deletes: (d.deletes ?? []).map((x) => ({ ...x, isNew: false })) }, { revalidate: false });
    postJson(API, { upTo: newest }).catch(() => undefined);
  }, [open, newIds, newest, mutate]);

  if (!vans && !showCustomers) return null;
  const unseen = vans ? data?.unseen ?? 0 : 0;
  const pending = showCustomers ? customers.pending : 0;
  const customersText = pending ? `🆕 ${pending} عميل جديد مستني التأكيد` : "🆕 العملاء الجدد — مفيش حد مستني";
  // مالوش في التحميلات: الجرس زي ما كان، للعملاء الجدد - no access to loads: the bell as it was, for new customers
  if (!vans) return <BellButton n={pending} text={customersText} onClick={() => router.push(NEW_CUSTOMERS_URL)} />;
  const show = (l: LoadNotice) => {
    setOpen(false);
    requestVanLoadOpen(l.repId, l.id);
  };
  const text = [unseen ? `🔔 ${unseen} جديد (تحميلات وفواتير محذوفة)` : "🔔 تحميلات العربيات والفواتير المحذوفة", pending ? customersText : ""].filter(Boolean).join(" · ");
  return (
    <>
      <BellButton n={unseen} side={pending} text={text} onClick={() => (setFresh(new Set()), setOpen(true))} />
      {open &&
        createPortal(
          <Modal title="🔔 إشعارات المناديب" onClose={close}>
            <div data-load-bell className="flex flex-col gap-2">
              {showCustomers && (
                <button type="button" onClick={() => (setOpen(false), router.push(NEW_CUSTOMERS_URL))} className={`min-h-[48px] rounded-xl border px-3 text-start text-[16px] font-bold ${pending ? "border-statusAmber/60 bg-statusAmber/10 text-statusAmber" : "border-cardBorder text-gray-300"}`}>
                  {customersText}
                </button>
              )}
              {!data && !error && <p className="py-6 text-center text-gray-400">جاري التحميل…</p>}
              {!data && error && <p className="py-6 text-center font-bold text-statusRed">{error instanceof Error ? error.message : "مش قادر يجيب التحميلات"}</p>}
              {data && rows.length === 0 && <p className="py-6 text-center text-gray-400">مفيش حاجة في آخر 14 يوم</p>}
              {rows.map(({ key, isNew, load: l, gone }) => gone ? (
                <p key={key} data-delete-row={gone.id} data-new={fresh.has(key) || isNew || undefined} className={`rounded-xl border px-3 py-2.5 text-[16px] leading-relaxed text-gray-100 ${fresh.has(key) || isNew ? "border-statusRed/60 bg-statusRed/10" : "border-cardBorder"}`}>
                  🗑️ <b className="text-white">{toEnglishDigits(gone.repName)}</b> حذف فاتورة <b dir="ltr" className="inline-block font-numbers text-[14px] text-brandOrange">{gone.invoice}</b> · {gone.customer} · <b className="whitespace-nowrap font-numbers text-white">{n0(gone.amount)} ج.م</b> · <span className="whitespace-nowrap text-gray-400">{when(gone.at)}</span>
                  {gone.reason && <span className="block text-[14px] text-gray-400">📝 {gone.reason}</span>}
                </p>
              ) : l && (
                <button key={key} type="button" data-load-row={l.id} data-new={fresh.has(key) || isNew || undefined} onClick={() => show(l)} className={`rounded-xl border px-3 py-2.5 text-start hover:bg-white/5 ${fresh.has(key) || isNew ? "border-brandOrange/70 bg-brandOrange/10" : "border-cardBorder bg-background/60"}`}>
                  <span className="block text-[16px] leading-relaxed text-gray-100">
                    🚚 <b className="text-white">{toEnglishDigits(l.repName)}</b> حمّل:{" "}
                    {l.items.map((i, k) => (
                      <span key={i.name}>
                        {k > 0 && " · "}
                        {toEnglishDigits(i.name)} <b className="font-numbers text-white">{n0(i.qty)}</b>
                      </span>
                    ))}{" "}
                    = <b className="font-numbers text-brandOrange">{n0(l.total)}</b> باكت · <span className="whitespace-nowrap text-gray-400">{when(l.at)}</span>
                  </span>
                  {l.note && <span className="block text-[14px] text-gray-400">📝 {l.note}</span>}
                </button>
              ))}
            </div>
          </Modal>,
          document.body
        )}
    </>
  );
}
