import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { erpDocUrl } from "@/lib/erp";
import { approveTransfer, checkedTransfers, declineTransfer, RepError } from "@/lib/rep-sales";
import { deleteTransfer } from "@/lib/rep-transfers";
import { shareScopeOf } from "@/lib/share";
import { clientIp } from "@/lib/login-limit";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// ⏳ "تحويل آجل" للداشبورد: المفتوحة + آخر 7 أيام. ✅ وصل = Payment Entry جديدة على الفاتورة (مرة واحدة بس للتحويل)،
// ❌ موصلش = يرجع للمندوب بالسبب
// Later transfers for the dashboard: open + the last 7 days. ✅ = a NEW Payment Entry against the invoice (once per
// transfer), ❌ = back to the rep with the reason
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    // قبل العرض: الفواتير اللي اتلغت في ERPNext بتتقفل "🚫 الفاتورة اتلغت" (قراية بس) - closes those whose invoice was cancelled
    const list = await checkedTransfers(null);
    if (list === null) return NextResponse.json({ available: false, transfers: [] }, { headers: NO_STORE });
    let erpUrl: (doctype: string, name: string) => string | null = () => null;
    try {
      erpDocUrl("Sales Invoice", "x");
      erpUrl = (doctype, name) => erpDocUrl(doctype, name);
    } catch {}
    return NextResponse.json(
      {
        available: true,
        transfers: list.map((t) => ({
          ...t,
          submission: t.submission ? { ...t.submission, photo: t.submission.photo ? `/api/sales/transfers/photo?id=${t.id}` : null } : null,
          erpUrl: erpUrl("Sales Invoice", t.invoice),
          payments: t.payments.map((p) => ({ ...p, url: erpUrl("Payment Entry", p.name) })),
        })),
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    console.error("[transfers] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { id, action: "approve", amount? } | { id, action: "reject", reason }
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json()) as { id?: unknown; action?: unknown; amount?: unknown; reason?: unknown };
    const id = Number(body.id);
    if (!Number.isInteger(id) || (body.action !== "approve" && body.action !== "reject")) {
      return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    }
    const transfer = body.action === "approve" ? await approveTransfer(id, body.amount) : await declineTransfer(id, body.reason);
    return NextResponse.json({ ok: true, transfer }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[transfers] decide failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

// 🗑️ DELETE { id }: يمسح طلب التحويل من Neon بس (ERPNext مبيتلمسش). الدخول الرئيسي بس: لينكات المشاركة 403. المتأكد / اللي
// عليه دفعة مبيتمسحش. بيتسجل في rep_transfers_log (مين، إمتى، الطلب كله)
// Deletes the transfer request from Neon only (ERPNext untouched). The main login only: share links get 403. Approved /
// partly paid ones are never deleted. Logged in rep_transfers_log (who, when, the whole request)
async function deleteHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "الحذف من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as { id?: unknown };
    const id = Number(body.id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    const done = await deleteTransfer(id, `${actorName(request)} — ${clientIp(request)}`);
    if (done === "not-found") return NextResponse.json({ error: "الطلب ده مش موجود (يمكن اتمسح)" }, { status: 404, headers: NO_STORE });
    if (done === "locked") return NextResponse.json({ error: "مينفعش يتمسح: اتأكد / عليه دفعة أو بيتسجل دلوقتي" }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ok: true, deleted: { id: done.id, invoice: done.invoice } }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    console.error("[transfers] delete failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const DELETE = logged(deleteHandler);
