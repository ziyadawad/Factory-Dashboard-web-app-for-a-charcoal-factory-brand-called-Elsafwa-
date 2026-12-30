import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { decideCancelRequest, getCancelRequest, listCancelRequests } from "@/lib/cancel-requests";
import { erpDocUrl } from "@/lib/erp";
import { dateIsRight, invoiceOrigins, oddDocs, type InvoiceOrigin } from "@/lib/odd-dates";
import { viewerOf } from "@/lib/viewer";
import { shareScopeOf } from "@/lib/share";
import { logged } from "@/lib/ops-log";
import { viewAsNow } from "@/lib/view-as-server";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 🗑️ طلبات إلغاء فواتير المناديب للداشبورد. الداشبورد عمره ما بيلغي فاتورة: "افتح في ERPNext" والحسابات بتلغي
// بنفسها، و"✅ اتلغت" بيتأكد الأول إن docstatus = 2 في ERPNext (قراية بس). "❌ رفض" = في قاعدة بياناتنا بس
// Rep cancel requests for the dashboard. The dashboard never cancels an invoice: "افتح في ERPNext" and accounts cancel
// it themselves; "✅ اتلغت" first checks docstatus = 2 in ERPNext (a read only). "❌ رفض" = our database only
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    // 🔄 اللي اتلغت / اتمسحت في ERPNext بتتقفل الأول (كل 5 دقايق بالكتير) - those gone in ERPNext are closed first (every 5 min at most)
    const { syncGoneInvoices } = await import("@/lib/invoice-delete");
    const closed = viewAsNow() ? 0 : await Promise.race([syncGoneInvoices(), new Promise<number>((r) => setTimeout(() => r(0), 8_000))]).catch(() => 0);
    void closed;
    const list = await listCancelRequests();
    if (list === null) return NextResponse.json({ available: false, requests: [] }, { headers: NO_STORE });
    let erpUrl: (name: string) => string | null = () => null;
    try {
      erpDocUrl("Sales Invoice", "x");
      erpUrl = (name) => erpDocUrl("Sales Invoice", name);
    } catch {}
    // 📅 تاريخ الفاتورة ومين سجّلها + المستندات اللي تاريخها غريب. ERPNext واقع = الطلبات بتظهر من غيرهم
    // The invoice's date and who entered it + documents with odd dates. ERPNext down = the requests still show without them
    const failed = (what: string) => (e: unknown) => (console.error(`[cancel-requests] ${what} failed:`, e instanceof Error ? e.message : e), null);
    const [origins, odd] = await Promise.all([
      invoiceOrigins(list.map((r) => r.invoice)).catch(failed("origins")),
      shareScopeOf(request) ? null : oddDocs().catch(failed("odd dates")),
    ]);
    const originOf = (name: string): InvoiceOrigin | null => origins?.get(name) ?? null;
    return NextResponse.json({ available: true, requests: list.map((r) => ({ ...r, erpUrl: erpUrl(r.invoice), origin: originOf(r.invoice) })), odd: odd ?? [] }, { headers: NO_STORE });
  } catch (e) {
    console.error("[cancel-requests] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { id, action: "approve" | "reject" } | { action: "date_ok", name } («التاريخ صح»: التنبيه بيختفي - the warning goes away)
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json()) as { id?: unknown; action?: unknown; name?: unknown };
    if (body.action === "date_ok") {
      const viewer = viewerOf(request);
      if (!viewer || shareScopeOf(request) || typeof body.name !== "string" || !/^[\w-]{5,60}$/.test(body.name)) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
      await dateIsRight(body.name, viewer.name);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    const id = Number(body.id);
    if (!Number.isInteger(id) || (body.action !== "approve" && body.action !== "reject")) {
      return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    }
    const req = await getCancelRequest(id);
    if (!req) return NextResponse.json({ error: "الطلب ده مش موجود" }, { status: 404, headers: NO_STORE });
    if (req.status !== "pending") return NextResponse.json({ error: "الطلب ده اتقرر فيه خلاص", request: req }, { status: 409, headers: NO_STORE });
    if (body.action === "approve") {
      // لازم تكون اتلغت فعلا في ERPNext — أو اتمسحت (مش موجودة = اتشالت) - it must be cancelled in ERPNext — or deleted (not found = gone)
      const { docStates, isGone } = await import("@/lib/erp-alive");
      const state = (await docStates("Sales Invoice", [req.invoice], { fresh: true })).get(req.invoice);
      if (state === "unknown") return NextResponse.json({ error: "ERPNext مش بيرد — جرّب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
      if (!isGone(state)) {
        return NextResponse.json(
          { error: "الفاتورة لسه موجودة في ERPNext — اضغط «🗑️ الغيها من الداشبورد» (بيلغي الدفعات الأول وبعدين الفاتورة)", notCancelled: true },
          { status: 409, headers: NO_STORE }
        );
      }
      // 🧷 ERPNext بيفك الدفعة من الفاتورة الملغية بس مبيلغيهاش: الطلب ميتقفلش وفلوسها لسه متسجلة
      // ERPNext only unlinks a cancelled invoice's payment: the request can't close while its money is still posted
      const { hasLeftovers, leftoversOf, leftoverText } = await import("@/lib/leftover-money");
      const left = await leftoversOf(req.invoice);
      if (hasLeftovers(left))
        return NextResponse.json(
          { error: `الفاتورة اتلغت بس ${leftoverText(left)} لسه متسجلين — اضغط «🗑️ الغيها من الداشبورد» عشان يتلغوا معاها`, leftovers: true },
          { status: 409, headers: NO_STORE }
        );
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
