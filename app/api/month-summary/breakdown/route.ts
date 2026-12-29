import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { isBreakdownId, monthBreakdown } from "@/lib/month-breakdown";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// تفاصيل دايرة من ملخص الشهر (البوب أب) - قراية بس، كاش 5 دقايق، ورا كوكي الدخول
// A month summary circle's breakdown (the popup) - read-only, cached 5 min, behind the login cookie
// GET /api/month-summary/breakdown?month=YYYY-MM&id=<circle | wood:<type>>[&fresh=1]
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  const id = q.get("id");
  if (!isBreakdownId(id)) return NextResponse.json({ error: "unknown circle" }, { status: 400, headers: NO_STORE });
  try {
    const value = await monthBreakdown(q.get("month"), id, q.get("fresh") === "1");
    if (!value) return NextResponse.json({ error: "no breakdown" }, { status: 404, headers: NO_STORE });
    return NextResponse.json(value, { headers: NO_STORE });
  } catch (error) {
    console.error("[month-breakdown] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
