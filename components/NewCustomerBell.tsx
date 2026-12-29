"use client";

// 🔔 أرقام العملاء (الجدد المستنيين التأكيد: لـ newCustomers.users بس، والتغييرات للأدمن) وزرار الجرس نفسه (SalesBell بيستخدمه)
// The customers' counts (new ones waiting: newCustomers.users only; changes: admins) and the bell button itself (used by SalesBell)
import { Bell } from "lucide-react";
import { useViewer, useCan } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";

export const CHANGES_API = "/api/customers/changes";
export const CHANGES_URL = "/?page=audit&ctl=changes"; // إدارة المصنع ← سجل العمليات ← فلتر «تغييرات العملاء» - the operations log, filtered to customer changes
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

// الزرار نفسه: رقم أحمر لو فيه حد مستني، وside = رقم تاني أصفر تحت - the button itself: a red number when something waits, side = a second, amber one below
export function BellButton({ n, side = 0, text, onClick, className = "" }: { n: number; side?: number; text: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      data-page-bell
      onClick={onClick}
      title={text}
      aria-label={text}
      className={`relative shrink-0 rounded-xl border p-2 transition-colors ${n || side ? "border-brandOrange bg-brandOrange/15 text-brandOrange hover:bg-brandOrange/25" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"} max-[1023px]:grid max-[1023px]:h-11 max-[1023px]:w-11 max-[1023px]:place-items-center ${className}`}
    >
      <Bell className="h-5 w-5" />
      {n > 0 && <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] font-extrabold leading-none text-white">{n > 99 ? "99+" : n}</span>}
      {side > 0 && <span data-side-badge className="absolute -bottom-1.5 -start-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-statusAmber px-1 font-numbers text-[12px] font-extrabold leading-none text-black">{side > 99 ? "99+" : side}</span>}
    </button>
  );
}
