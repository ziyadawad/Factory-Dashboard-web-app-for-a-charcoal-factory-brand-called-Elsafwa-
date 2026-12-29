import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customersData } from "@/lib/customers";
import { shareScopeOf } from "@/lib/share";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// صفحة العملاء: كل العملاء بأرقامهم (كاش customers.cacheMinutes على السيرفر، قراية بس من ERPNext) - محمي بكوكي الدخول
// The customers page: every customer with their numbers (server cache, read-only from ERPNext) - behind the login cookie
// GET /api/customers?month=YYYY-MM
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const month = request.nextUrl.searchParams.get("month") ?? undefined;
  try {
    const data = await customersData(month);
    // لينك المشاركة: قراية بس (من غير ملاحظات بتتكتب) - a share link: read-only (no note editing)
    return NextResponse.json(shareScopeOf(request) ? { ...data, notesEnabled: false } : data, { headers: NO_STORE });
  } catch (error) {
    console.error("[erp] customers failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
