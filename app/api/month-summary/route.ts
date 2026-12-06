import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { monthSummary } from "@/lib/month-summary";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ملخص الشهر (لوحة من صفحة البداية) - قراية بس، كاش 5 دقايق لكل شهر، ورا كوكي الدخول
// The month summary (a launcher view) - read-only, cached 5 min per month, behind the login cookie
// GET /api/month-summary?month=YYYY-MM
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await monthSummary(request.nextUrl.searchParams.get("month")), { headers: NO_STORE });
  } catch (error) {
    console.error("[month-summary] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
