import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, salaryAuthError, xlsxResponse } from "@/lib/api-auth";
import { hrMonth } from "@/lib/hr-month";
import { ReportNotFoundError, buildReport, reportEmployees, reportWorkbook } from "@/lib/hr-reports";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// تقارير الحضور والمرتبات (لوحة "📥 تقارير الحضور والمرتبات") - محمية بكوكي الدخول، وممنوع تسجيل أي مبلغ
// The attendance / salary reports - behind the login cookie; amounts are never logged
// GET /api/hr-reports?kind=day&date=YYYY-MM-DD | overtime&week=YYYY-MM-DD | daily&week=… | salaries&month=YYYY-MM
//     | employee&employee=HR-EMP-…&month=… | employees | month&month=YYYY-MM   [&format=xlsx]
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = salaryAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind") ?? "";
  try {
    if (kind === "employees") return NextResponse.json(await reportEmployees(), { headers: NO_STORE });
    if (kind === "month") return NextResponse.json(await hrMonth(params.get("month")), { headers: NO_STORE }); // 📅 شبكة الشهر - the month grid
    const report = await buildReport(kind, params);
    if (params.get("format") === "xlsx") {
      const { buffer, fileName } = await reportWorkbook(report);
      return xlsxResponse(buffer, fileName);
    }
    return NextResponse.json(report, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ReportNotFoundError) return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE });
    console.error(`[erp] hr report ${kind} failed:`, error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "report failed" }, { status: 502, headers: NO_STORE });
  }
}
