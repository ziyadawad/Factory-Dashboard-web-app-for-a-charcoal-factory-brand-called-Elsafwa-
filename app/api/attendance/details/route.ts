import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { attendanceDetails, isAttendanceSection } from "@/lib/attendance-details";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// تفاصيل قسم حضور: بتتسأل بس لما اللوحة تتفتح، وكاش 60 ثانية على السيرفر (قراية بس من ERPNext)
// An attendance section's details: requested only when the panel opens; 60 s server cache (read-only)
// GET /api/attendance/details?section=management|production|workshop|operators|packing|daily|drivers|reps|guards[&month=YYYY-MM]
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const section = request.nextUrl.searchParams.get("section") ?? "";
  if (!isAttendanceSection(section)) {
    return NextResponse.json({ error: "unknown section" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  try {
    return NextResponse.json(await attendanceDetails(section, request.nextUrl.searchParams.get("month")), {
      headers: cdnCache(),
    });
  } catch (error) {
    console.error("[erp] attendance details failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
