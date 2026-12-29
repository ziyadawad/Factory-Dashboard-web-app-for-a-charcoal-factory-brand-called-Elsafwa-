import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repToday } from "@/lib/rep-sales";
import { viewAsNow } from "@/lib/view-as-server";
import { waitUntil } from "@vercel/functions";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// فواتيري النهارده - my invoices today
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    if (viewAsNow()) return repJson(await repToday(rep)); // 👁️ قراية بس، من غير شغل الخلفية - read only, no background jobs
    // 🔄 الدفعات المستنية بتتعاد في الخلفية مع تحديث التطبيق (مرة في الدقيقة بالكتير، واحدة ورا التانية)
    // pending payments are retried in the background with the app's refresh (at most once a minute, one after another)
    waitUntil(import("@/lib/pending-payments").then((m) => m.retryPendingPayments()).catch((e) => console.error("[pending-pay] background:", e instanceof Error ? e.message : e)));
    // 🗑️ اللي اتلغى / اتمسح في ERPNext بيتقفل في الأبلكيشن (كل 5 دقايق بالكتير) - gone in ERPNext = closed in the app (5 min at most)
    waitUntil(import("@/lib/invoice-delete").then((m) => m.syncGoneInvoices()).catch((e) => console.error("[delete-sync] background:", e instanceof Error ? e.message : e)));
    return repJson(await repToday(rep));
  } catch (e) {
    return repErrorResponse(e, "today");
  }
}
