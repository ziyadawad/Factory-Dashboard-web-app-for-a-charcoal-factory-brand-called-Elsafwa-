import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { decideCancelRequest, getCancelRequest, listCancelRequests } from "@/lib/cancel-requests";
import { erpDocUrl, erpGet } from "@/lib/erp";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// 🗑️ طلبات إلغاء فواتير المناديب للداشبورد. الداشبورد عمره ما بيلغي فاتورة: "افتح في ERPNext" والحسابات بتلغي
// بنفسها، و"✅ اتلغت" بيتأكد الأول إن docstatus = 2 في ERPNext (قراية بس). "❌ رفض" = في قاعدة بياناتنا بس
// Rep cancel requests for the dashboard. The dashboard never cancels an invoice: "افتح في ERPNext" and accounts cancel
// it themselves; "✅ اتلغت" first checks docstatus = 2 in ERPNext (a read only). "❌ رفض" = our database only
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const list = await listCancelRequests();
    if (list === null) return NextResponse.json({ available: false, requests: [] }, { headers: NO_STORE });
    let erpUrl: (name: string) => string | null = () => null;
    try {
      erpDocUrl("Sales Invoice", "x");
      erpUrl = (name) => erpDocUrl("Sales Invoice", name);
    } catch {}
    return NextResponse.json({ available: true, requests: list.map((r) => ({ ...r, erpUrl: erpUrl(r.invoice) })) }, { headers: NO_STORE });
  } catch (e) {
    console.error("[cancel-requests] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { id, action: "approve" | "reject" }
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json()) as { id?: unknown; action?: unknown };
    const id = Number(body.id);
    if (!Number.isInteger(id) || (body.action !== "approve" && body.action !== "reject")) {
      return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    }
    const req = await getCancelRequest(id);
    if (!req) return NextResponse.json({ error: "الطلب ده مش موجود" }, { status: 404, headers: NO_STORE });
    if (req.status !== "pending") return NextResponse.json({ error: "الطلب ده اتقرر فيه خلاص", request: req }, { status: 409, headers: NO_STORE });
    if (body.action === "approve") {
      // لازم تكون اتلغت فعلا في ERPNext - it must really be cancelled in ERPNext
      const res = await erpGet<{ message?: { docstatus?: number } }>("/api/method/frappe.client.get_value", {
        doctype: "Sales Invoice",
        filters: req.invoice,
        fieldname: "docstatus",
      });
      if (Number(res.message?.docstatus) !== 2) {
        return NextResponse.json(
          { error: "الفاتورة لسه متلغتش في ERPNext — الغيها هناك الأول (افتح في ERPNext) وبعدين اضغط اتلغت", notCancelled: true },
          { status: 409, headers: NO_STORE }
        );
      }
    }
    const decided = await decideCancelRequest(id, body.action === "approve" ? "approved" : "rejected");
    if (!decided) return NextResponse.json({ error: "الطلب ده اتقرر فيه خلاص" }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ok: true, request: decided }, { headers: NO_STORE });
  } catch (e) {
    console.error("[cancel-requests] decide failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
