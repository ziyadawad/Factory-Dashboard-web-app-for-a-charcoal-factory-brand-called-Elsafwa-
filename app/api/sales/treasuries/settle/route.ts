import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { confirmSettlement, directSettlement, rejectSettlement } from "@/lib/rep-treasury";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💼 التصفير (الدخول الرئيسي بس، مش لينكات المشاركة): { action: "confirm", id } / { action: "reject", id, reason } /
// { action: "direct", rep, amount, key, note? }. التأكيد = Payment Entry واحد Internal Transfer من خزنة المندوب للخزينة الرئيسية
// Settling (the main login only, never share links). Confirming = ONE Internal Transfer from the rep's box to the main treasury
export async function POST(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "التصفير من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const by = "الداشبورد";
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; id?: unknown; reason?: unknown; rep?: unknown; amount?: unknown; key?: unknown; note?: unknown };
    const settlement = await withErpTimeout(20_000, () =>
      body.action === "confirm" ? confirmSettlement(body.id, by) : body.action === "reject" ? rejectSettlement(body.id, body.reason, by) : body.action === "direct" ? directSettlement(body, by) : Promise.reject(new RepError("طلب غلط"))
    );
    return NextResponse.json({ settlement }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[treasury] settle failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
