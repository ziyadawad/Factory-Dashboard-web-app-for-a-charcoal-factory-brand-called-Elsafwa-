"use client";

// 🔔 جرس العملاء الجدد المستنيين التأكيد: لـ newCustomers.users بس، والضغط بيفتح صفحة «🆕 العملاء الجدد»
// The bell of new customers waiting for approval: newCustomers.users only; a tap opens the "🆕 العملاء الجدد" page
import { useRouter } from "next/navigation";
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

// الزرار نفسه: رقم أحمر لو فيه حد مستني - the button itself: a red number when something waits
export function BellButton({ n, text, onClick, className = "" }: { n: number; text: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      data-page-bell
      onClick={onClick}
      title={text}
      aria-label={text}
      className={`relative shrink-0 rounded-xl border p-2 transition-colors ${n ? "border-brandOrange bg-brandOrange/15 text-brandOrange hover:bg-brandOrange/25" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"} max-[1023px]:grid max-[1023px]:h-11 max-[1023px]:w-11 max-[1023px]:place-items-center ${className}`}
    >
      <Bell className="h-5 w-5" />
      {n > 0 && <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] font-extrabold leading-none text-white">{n > 99 ? "99+" : n}</span>}
    </button>
  );
}

// في صفحة مبيعات المناديب بس - on the reps' sales page only
export default function NewCustomerBell() {
  const { allowed, pending } = usePendingNewCustomers();
  const { settings } = useViewer();
  const router = useRouter();
  if (!allowed || !settings.newCustomerBell) return null;
  return <BellButton n={pending} text={pending ? `🆕 ${pending} عميل جديد مستني التأكيد` : "🆕 العملاء الجدد — مفيش حد مستني"} onClick={() => router.push(NEW_CUSTOMERS_URL)} />;
}
