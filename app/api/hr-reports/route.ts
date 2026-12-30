import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, salaryAuthError } from "@/lib/api-auth";
import { hrMonth } from "@/lib/hr-month";
import { personReport, reportEmployees, ReportNotFoundError } from "@/lib/hr-reports";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// محمية بكوكي الدخول، وممنوع تسجيل أي مبلغ - behind the login cookie; amounts are never logged
// GET /api/hr-reports?kind=employees | month&month=YYYY-MM | person&employee=HR-EMP-…&month=YYYY-MM
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = salaryAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind") ?? "";
  try {
    if (kind === "employees") return NextResponse.json(await reportEmployees(), { headers: NO_STORE });
    if (kind === "month") return NextResponse.json(await hrMonth(params.get("month")), { headers: NO_STORE }); // 📅 شبكة الشهر - the month grid
    if (kind === "person") return NextResponse.json(await personReport(params.get("employee"), params.get("month")), { headers: NO_STORE });
    return NextResponse.json({ error: "unknown report" }, { status: 404, headers: NO_STORE });
  } catch (error) {
    if (error instanceof ReportNotFoundError) return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE });
    console.error(`[erp] hr report ${kind} failed:`, error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
