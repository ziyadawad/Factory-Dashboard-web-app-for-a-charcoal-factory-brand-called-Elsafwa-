import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { activity } from "@/lib/activity";
import { dashboardConfig } from "@/config/dashboard.config";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

// اللي بيحصل دلوقتي: GET /api/activity[?since=2026-11-14 13:40:00] (قراية بس، كاش activity.cacheSeconds على السيرفر)
// The live activity feed (read-only; cached activity.cacheSeconds on the server)
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const since = request.nextUrl.searchParams.get("since");
  if (since !== null && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(since)) {
    return NextResponse.json({ error: "since must be YYYY-MM-DD HH:MM:SS" }, { status: 400, headers: NO_STORE });
  }
  try {
    return NextResponse.json(await activity(since), {
      headers: cdnCache(dashboardConfig.activity.cacheSeconds),
    });
  } catch (error) {
    console.error("[erp] activity failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
