import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { amendPreview, applyAmend, mergeCandidates, type AmendRequest } from "@/lib/invoice-amend";
import { healMoves } from "@/lib/date-move";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🔗 الفواتير اللي عليها مرتجع / إضافة (لزرار الدمج): ?since=YYYY-MM-DD - invoices with a return / add-on (for the merge button)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const since = request.nextUrl.searchParams.get("since") ?? new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  try {
    return NextResponse.json({ candidates: await withErpTimeout(25_000, () => mergeCandidates(since)) }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502, headers: NO_STORE });
  }
}

// ✏️ تعديل الفاتورة / 🔗 الدمج (الدخول الرئيسي، أي فاتورة، أي تاريخ): { action: "preview" | "apply", invoice, merge?, items?,
// discount?, date?, extra?, reason? }. preview = نفس الحساب من غير كتابة؛ apply = إلغاء + amend + نفس الدفعات
// Invoice edit / merge (main login, any invoice, any date). preview = the same computation with no write; apply = cancel +
// amend + the same payments
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "تعديل الفواتير من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => ({}))) as AmendRequest & { action?: unknown };
    const actor = { by: actorName(request) };
    if (body.action === "preview") return NextResponse.json({ preview: await withErpTimeout(25_000, () => amendPreview(body, actor)) }, { headers: NO_STORE });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    await withErpTimeout(15_000, healMoves); // ↩️ حاجة وقفت في النص قبل كده بترجع الأول - anything left half-way is put back first
    const out = await withErpTimeout(25_000, () => applyAmend(body, actor));
    return NextResponse.json(out, { headers: NO_STORE }); // النتيجة فيها الخطأ لو حصل - the result carries the error if any
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[invoice-amend] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: arabicErpError(e) }, { status: 502, headers: NO_STORE });
  }
}
export const POST = logged(postHandler);
