import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { viewerAuthError, shareScopeOf } from "@/lib/share";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { pendingPayments, retryPendingPayments } from "@/lib/pending-payments";
import { logged } from "@/lib/ops-log";
import { viewAsNow } from "@/lib/view-as-server";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ⏳ الدفعات المستنية (فواتير المناديب اللي دفعتها وقعت): بتظهر بالأحمر، وكل نداء بيعيد المستني في الخلفية (مرة في الدقيقة بالكتير)
// Pending payments (rep invoices whose payment failed): shown in red; every call retries them in the background (at most once a minute)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    const list = await pendingPayments();
    if (!viewAsNow() && list.some((p) => p.state === "pending")) waitUntil(retryPendingPayments().catch((e) => console.error("[pending-pay] background:", e instanceof Error ? e.message : e)));
    return NextResponse.json({ payments: list.filter((p) => p.state === "pending") }, { headers: NO_STORE });
  } catch (e) {
    console.error("[pending-pay] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد دلوقتي" }, { status: 502, headers: NO_STORE });
  }
}

// 🔄 إعادة تسجيل دفعة فاتورة دلوقتي: { invoice } - retry one invoice's payment now
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const { invoice } = (await request.json().catch(() => ({}))) as { invoice?: unknown };
  if (typeof invoice !== "string" || !invoice) return NextResponse.json({ error: "رقم الفاتورة ناقص" }, { status: 400, headers: NO_STORE });
  try {
    const after = (await retryPendingPayments({ invoice, force: true })).filter((p) => p.invoice === invoice);
    const left = after.filter((p) => p.state === "pending");
    if (left.length) return NextResponse.json({ error: `لسه ما اتسجلتش: ${left[0].lastError?.slice(0, 160) ?? "ERPNext مشغول"}` }, { status: 503, headers: NO_STORE });
    return NextResponse.json({ ok: true, payments: after, docs: after.filter((p) => p.pe).map((p) => ({ doctype: "Payment Entry", name: p.pe })) }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502, headers: NO_STORE });
  }
}
export const POST = logged(postHandler);
