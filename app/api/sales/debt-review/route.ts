import { can } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { actorName, viewerOf } from "@/lib/viewer";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { applyDebtReview, debtReviewCounts, debtReviewList, previewDebtReview } from "@/lib/debt-match";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// 📋 مديونيات مش في الكشف — مستخدمين "ALL" بس (قراية وكتابة). مفيش مسح عملاء من هنا
// Debts not on the sheet — "ALL" users only (read and write). No customer deletion here
function denied(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const auth = dashboardAuthError(request);
  if (auth) return auth;
  const viewer = viewerOf(request);
  return viewer && can(viewer, "debts") ? null : NextResponse.json({ error: "🔒 مش مسموح" }, { status: 403, headers: NO_STORE });
}
function failed(e: unknown) {
  if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error("[debt-review] failed:", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية (مش هيتسجل مرتين)" }, { status: 502, headers: NO_STORE });
}

// GET = { counts } للكروت، ?rep=karim = { lines } - the counts for the cards; ?rep= the rep's lines
export async function GET(request: NextRequest) {
  await syncWrites();
  const no = denied(request);
  if (no) return no;
  const rep = request.nextUrl.searchParams.get("rep");
  try {
    return NextResponse.json(await withErpTimeout(25_000, async () => (rep ? { lines: await debtReviewList(rep) } : { counts: await debtReviewCounts() })), { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}

// POST { action: "preview" | "set" | "zero" | "ok", rep, customer, amount?, date?, key? }
async function postHandler(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === "preview") return NextResponse.json({ preview: await withErpTimeout(20_000, () => previewDebtReview(body)) }, { headers: NO_STORE });
    const done = await withErpTimeout(40_000, () => applyDebtReview(body, actorName(request)));
    return NextResponse.json({ ok: true, doc: done.doc, edit: { status: "approved", amount: done.amount, summary: done.summary } }, { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
