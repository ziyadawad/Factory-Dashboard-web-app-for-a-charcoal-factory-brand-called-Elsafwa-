import { actorName, viewerOf } from "@/lib/viewer";
import { isTreasurer } from "@/lib/wallet-holding";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { directSettlement } from "@/lib/rep-treasury";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// ⬆️ توريد للخزنة الرئيسية (users.treasurers بس: ziyad / hamada — مش أي حد تاني، ولا لينك، ولا تطبيق المناديب، ولا شغل
// أوتوماتيك): { action: "direct", rep, amount, key, note? } = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة الرئيسية
// A deposit into the main treasury (users.treasurers only: ziyad / hamada — nobody else, no link, no rep app, no automatic
// job) = ONE Internal Transfer from the rep's box to the main treasury
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "التصفير من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !isTreasurer(viewer.name)) return NextResponse.json({ error: "🔒 التوريد للخزنة الرئيسية لـ ziyad و hamada بس" }, { status: 403, headers: NO_STORE });
  const by = actorName(request);
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; rep?: unknown; amount?: unknown; key?: unknown; note?: unknown };
    const settlement = await withErpTimeout(20_000, () => (body.action === "direct" ? directSettlement(body, by) : Promise.reject(new RepError("طلب غلط"))));
    return NextResponse.json({ settlement }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[treasury] settle failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
