"use client";

// 🔔 جرس العملاء الجدد المستنيين التأكيد: لـ newCustomers.users بس، والضغط بيفتح صفحة «🆕 العملاء الجدد»
// The bell of new customers waiting for approval: newCustomers.users only; a tap opens the "🆕 العملاء الجدد" page
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { seesNewCustomers } from "@/lib/new-customers-types";
import { useShareScope, useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";

export const NEW_CUSTOMERS_URL = "/customers?view=newcustomers";
const get = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as { pending: number };
};
export function usePendingNewCustomers(): { allowed: boolean; pending: number } {
  const viewer = useViewer();
  const share = useShareScope();
  const allowed = !share && seesNewCustomers(viewer);
  const { data } = usePolling(allowed ? "/api/customers/new?count=1" : null, get, 60_000, allowed);
  return { allowed, pending: data?.pending ?? 0 };
}

export default function NewCustomerBell({ className = "", onOpen }: { className?: string; onOpen?: () => void }) {
  const { allowed, pending } = usePendingNewCustomers();
  const router = useRouter();
  if (!allowed) return null;
  const text = pending ? `🆕 ${pending} عميل جديد مستني التأكيد` : "🆕 العملاء الجدد — مفيش حد مستني";
  return (
    <button
      type="button"
      onClick={() => (onOpen ? onOpen() : router.push(NEW_CUSTOMERS_URL))}
      title={text}
      aria-label={text}
      className={`relative shrink-0 rounded-xl border p-2 transition-colors ${pending ? "border-brandOrange bg-brandOrange/15 text-brandOrange hover:bg-brandOrange/25" : "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder"} ${className}`}
    >
      <Bell className="h-5 w-5" />
      {pending > 0 && (
        <span className="absolute -end-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] font-extrabold leading-none text-white">{pending > 99 ? "99+" : pending}</span>
      )}
    </button>
  );
}
