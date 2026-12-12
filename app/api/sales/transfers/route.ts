import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { erpDocUrl } from "@/lib/erp";
import { approveTransfer, declineTransfer, RepError } from "@/lib/rep-sales";
import { listTransfers } from "@/lib/rep-transfers";

export const dynamic = "force-dynamic";

// ⏳ "تحويل آجل" للداشبورد: المفتوحة + آخر 7 أيام. ✅ وصل = Payment Entry جديدة على الفاتورة (مرة واحدة بس للتحويل)،
// ❌ موصلش = يرجع للمندوب بالسبب
// Later transfers for the dashboard: open + the last 7 days. ✅ = a NEW Payment Entry against the invoice (once per
// transfer), ❌ = back to the rep with the reason
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const list = await listTransfers(null);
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
export async function POST(request: NextRequest) {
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
