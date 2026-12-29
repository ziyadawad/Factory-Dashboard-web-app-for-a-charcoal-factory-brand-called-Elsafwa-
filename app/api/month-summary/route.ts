import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { monthSummary, rebuildMonthSummary } from "@/lib/month-summary";
import { isMonth } from "@/lib/month";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ملخص الشهر (لوحة من صفحة البداية) - قراية بس، كاش 5 دقايق لكل شهر، ورا كوكي الدخول
// The month summary (a launcher view) - read-only, cached 5 min per month, behind the login cookie
// GET /api/month-summary?month=YYYY-MM[&fresh=1]
// fresh = نسخة جديدة دلوقتي (البوب أب لقى رقم أحدث من الدايرة) - a new copy now (the popup found a newer number)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const month = request.nextUrl.searchParams.get("month");
    const fresh = request.nextUrl.searchParams.get("fresh") === "1" && isMonth(month);
    return NextResponse.json(fresh ? await rebuildMonthSummary(month) : await monthSummary(month), { headers: NO_STORE });
  } catch (error) {
    console.error("[month-summary] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
