import { can, isSellUser } from "@/lib/access";
import { FACTORY } from "@/lib/rep-auth";
import { actorName, viewerOf } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { daysSettlement, directSettlement } from "@/lib/rep-treasury";
import { forgetCashDays } from "@/lib/cash-days";
import { logged } from "@/lib/ops-log";
import { failResponse } from "@/lib/api-error";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ⬆️ توريد للخزنة الرئيسية (مستخدمين "ALL": ziyad / hamada / moaaz / youssef / ashraf — مش لينك، ولا تطبيق المناديب، ولا شغل
// أوتوماتيك): { action: "direct", rep, amount, key, note? } = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة الرئيسية
// A deposit into the main treasury ("ALL" users — no link, no rep app, no automatic job) = ONE Internal Transfer from the
// rep's box to the main treasury. Logged
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "التصفير من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !can(viewer, "deposit")) return NextResponse.json({ error: "🔒 التوريد للخزنة الرئيسية لمستخدمين الخزنة بس" }, { status: 403, headers: NO_STORE });
  const by = actorName(request);
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; rep?: unknown; amount?: unknown; key?: unknown; note?: unknown; days?: unknown };
    // 🏭 خزنة المصنع: sales.factory.sellUsers بس - the factory's box: sellUsers only
    if (body.rep === FACTORY.id && !isSellUser(viewer)) return NextResponse.json({ error: "🔒 التوريد من خزنة المصنع لزياد ومعاذ وحمادة ويوسف بس" }, { status: 403, headers: NO_STORE });
    if (typeof body.rep === "string") forgetCashDays(body.rep);
    // 📅 { action: "days", rep, days: [{date, amount}], key, note? } = تحويل لكل يوم - one transfer per cash day
    if (body.action === "days") {
      const result = await withErpTimeout(55_000, () => daysSettlement(body, by));
      if (typeof body.rep === "string") forgetCashDays(body.rep);
      const amount = result.settlements.reduce((s, x) => s + (x.amount ?? 0), 0);
      return NextResponse.json({ ...result, settlement: result.settlements[result.settlements.length - 1] ?? null, amount }, { headers: NO_STORE });
    }
    const settlement = await withErpTimeout(20_000, () => (body.action === "direct" ? directSettlement(body, by) : Promise.reject(new RepError("طلب غلط"))));
    return NextResponse.json({ settlement }, { headers: NO_STORE });
  } catch (e) {
    return failResponse(e, "treasury-settle");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
