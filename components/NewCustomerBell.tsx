"use client";

// 🔔 جرس العملاء الجدد المستنيين التأكيد: لـ newCustomers.users بس، والضغط بيفتح صفحة «🆕 العملاء الجدد»
// The bell of new customers waiting for approval: newCustomers.users only; a tap opens the "🆕 العملاء الجدد" page
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { useViewer, useCan } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";

export const CHANGES_API = "/api/customers/changes";
export const CHANGES_URL = "/customers?view=changes";
export const NEW_CUSTOMERS_URL = "/customers?view=newcustomers";
const get = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as { pending: number; unseen?: number };
};
export function usePendingNewCustomers(): { allowed: boolean; pending: number } {
  const allowed = useCan("new_customers");
  const { data } = usePolling(allowed ? "/api/customers/new?count=1" : null, get, 60_000, allowed);
  return { allowed, pending: data?.pending ?? 0 };
}

// 🔔 تغييرات العملاء للأدمن: طلبات الشيل المستنية + اللي لسه ماشافهوش - customer changes for admins: waiting requests + unseen
export function useCustomerChanges(): { allowed: boolean; pending: number; unseen: number } {
  const { admin } = useViewer();
  const { data } = usePolling(admin ? `${CHANGES_API}?count=1` : null, get, 60_000, admin);
  return { allowed: admin, pending: data?.pending ?? 0, unseen: data?.unseen ?? 0 };
}

export default function NewCustomerBell({ className = "", onOpen, onOpenChanges }: { className?: string; onOpen?: () => void; onOpenChanges?: () => void }) {
  const { allowed, pending } = usePendingNewCustomers();
  const changes = useCustomerChanges();
  const router = useRouter();
  const { settings } = useViewer();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const showNew = allowed && settings.newCustomerBell;
  const news = changes.pending + changes.unseen;
  if (!showNew && !(changes.allowed && news)) return null;
  const goNew = () => (onOpen ? onOpen() : router.push(NEW_CUSTOMERS_URL));
  const goChanges = () => (onOpenChanges ? onOpenChanges() : router.push(CHANGES_URL));
  const total = (showNew ? pending : 0) + news;
  const text = [showNew && (pending ? `🆕 ${pending} عميل جديد مستني التأكيد` : "🆕 العملاء الجدد — مفيش حد مستني"), changes.pending > 0 && `⏳ ${changes.pending} طلب شيل عليه مديونية`, changes.unseen > 0 && `🔔 ${changes.unseen} تغيير في العملاء`].filter(Boolean).join(" · ");
  const item = "flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-start text-[15px] font-bold text-gray-100 hover:bg-cardBorder";
  const badge = (n: number) => n > 0 && <span className="ms-auto grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] font-extrabold leading-none text-white">{n > 99 ? "99+" : n}</span>;
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        // الأدمن: قايمة بالاتنين. غيره: العملاء الجدد على طول زي ما كان - an admin gets both; anyone else goes straight to the new customers as before
        onClick={() => (!changes.allowed ? goNew() : showNew ? setOpen((o) => !o) : goChanges())}
        title={text}
        aria-label={text}
        aria-expanded={changes.allowed && showNew ? open : undefined}
        className={`relative shrink-0 rounded-xl border p-2 transition-colors ${total ? "border-brandOrange bg-brandOrange/15 text-brandOrange hover:bg-brandOrange/25" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"} ${className}`}
      >
        <Bell className="h-5 w-5" />
        {total > 0 && (
          <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] font-extrabold leading-none text-white">{total > 99 ? "99+" : total}</span>
        )}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-[90] mt-2 w-[250px] rounded-2xl border border-cardBorder bg-card p-1.5 shadow-2xl">
          <button type="button" className={item} onClick={() => (setOpen(false), goNew())}>🆕 العملاء الجدد {badge(pending)}</button>
          <button type="button" className={item} onClick={() => (setOpen(false), goChanges())}>🔔 تغييرات العملاء {badge(news)}</button>
          {changes.pending > 0 && <p className="px-3 pb-1.5 text-[13px] font-bold text-statusAmber">⏳ {changes.pending} طلب شيل عليه مديونية مستني</p>}
        </div>
      )}
    </div>
  );
}
