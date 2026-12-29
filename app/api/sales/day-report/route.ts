import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { DayReportError, repDayReport } from "@/lib/day-report";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🖨️ تقرير يوم المندوب (قراية بس): GET /api/sales/day-report?rep=<name | warehouse | van>&date=YYYY-MM-DD
// A rep's daily report (read only). The dashboard owner or a share link in scope ("sales")
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  try {
    return NextResponse.json(await repDayReport(q.get("rep") ?? "", q.get("date") ?? ""), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DayReportError) return NextResponse.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    console.error("[erp] day report failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد دلوقتي — جرب تاني بعد شوية" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
