import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { dashboardCollections } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";

// 💵 التحصيلات للداشبورد (قراية بس): ?rep=<id> (من غيره = كل المناديب) و ?range=today|yesterday|month
// The collections for the dashboard (read only): ?rep=<id> (none = every rep) and ?range=today|yesterday|month
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const q = request.nextUrl.searchParams;
    return NextResponse.json(await dashboardCollections(q.get("rep") || null, q.get("range")), { headers: NO_STORE });
  } catch (e) {
    console.error("[collections] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}
