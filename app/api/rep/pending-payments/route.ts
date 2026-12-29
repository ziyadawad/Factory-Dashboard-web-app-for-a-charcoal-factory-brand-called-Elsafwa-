import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { pendingPayments, retryPendingPayments } from "@/lib/pending-payments";
import { RepError } from "@/lib/rep-sales";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ⏳ دفعاتي المستنية - my pending payments
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson({ payments: (await pendingPayments({ repId: rep.id })).filter((p) => p.state === "pending") });
  } catch (e) {
    return repErrorResponse(e, "pending payments");
  }
}

// 🔄 إعادة تسجيل الدفعة دلوقتي (فاتورة بتاعته بس) - retry the payment now (his own invoice only)
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const { invoice } = (await request.json()) as { invoice?: unknown };
    if (typeof invoice !== "string" || !invoice) throw new RepError("رقم الفاتورة ناقص");
    const mine = (await pendingPayments({ invoices: [invoice] })).filter((p) => p.repId === rep.id);
    if (!mine.length) throw new RepError("مفيش دفعة مستنية على الفاتورة دي", 404);
    const after = (await retryPendingPayments({ invoice, force: true })).filter((p) => p.invoice === invoice);
    const left = after.filter((p) => p.state === "pending");
    if (left.length) throw new RepError(`الدفعة لسه ما اتسجلتش — هتتعاد لوحدها كل دقيقة (${left[0].lastError?.slice(0, 120) ?? "ERPNext مشغول"})`, 503);
    return repJson({ ok: true, payments: after, docs: after.filter((p) => p.pe).map((p) => ({ doctype: "Payment Entry", name: p.pe })) });
  } catch (e) {
    return repErrorResponse(e, "pending payment retry");
  }
}
export const POST = logged(postHandler);
