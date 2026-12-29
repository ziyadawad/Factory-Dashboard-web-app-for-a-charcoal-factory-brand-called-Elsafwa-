import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { repAttendance } from "@/lib/rep-attendance";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// حضور المناديب النهارده (حاضر + أول بصمة) لعربية الخط - today's rep attendance (present + first punch) for the route van
// GET /api/reps/attendance → { [repId]: { present, since } }   كاش 60 ثانية - 60 s cache
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await repAttendance(), { headers: cdnCache(60) });
  } catch (error) {
    console.error("[erp] rep attendance failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
