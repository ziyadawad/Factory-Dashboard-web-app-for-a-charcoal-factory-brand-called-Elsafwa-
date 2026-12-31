import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, salaryAuthError } from "@/lib/api-auth";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";
import { payroll } from "@/lib/payroll";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 💰 كشف المرتبات. تحت /api/salaries عن قصد: نفس صلاحية زرار «💰 المرتبات» بالظبط. ممنوع تسجيل أي مبلغ
// The payroll sheet. Under /api/salaries on purpose: exactly the "💰 المرتبات" permission. Amounts are never logged
// GET /api/salaries/payroll?month=YYYY-MM
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = salaryAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await withErpTimeout(50_000, () => payroll(request.nextUrl.searchParams.get("month"))), { headers: NO_STORE });
  } catch (error) {
    console.error("[erp] payroll failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
