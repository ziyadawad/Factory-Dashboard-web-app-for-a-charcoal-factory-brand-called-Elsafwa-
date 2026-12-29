import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { debtorDetails } from "@/lib/debtor-ledger";
import { withErpTimeout } from "@/lib/erp";
import { shareScopeOf } from "@/lib/share";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💳 كل حركات مدين واحد (قراية بس، لايف). GET ?party=<اسم الدايرة> - one debtor's every move (read only, live)
export async function GET(request: NextRequest) {
  await syncWrites();
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const party = request.nextUrl.searchParams.get("party")?.trim() ?? "";
  if (!party || party.length > 140) return NextResponse.json({ error: "اختار المدين" }, { status: 400, headers: NO_STORE });
  try {
    const details = await withErpTimeout(20_000, () => debtorDetails(party));
    if (!details) return NextResponse.json({ error: "المدين ده ملوش حركات" }, { status: 404, headers: NO_STORE });
    return NextResponse.json(details, { headers: NO_STORE });
  } catch (error) {
    console.error("[debtors] details failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
