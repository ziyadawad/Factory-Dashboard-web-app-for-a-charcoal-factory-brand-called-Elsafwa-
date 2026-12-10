import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { repPinsStatus } from "@/lib/rep-auth";

export const dynamic = "force-dynamic";

// حالة REP_PINS (من غير أي رقم سري): كل مندوب اتلقاله مفتاح ولا لأ، والمفاتيح اللي اتجاهلت - ورا دخول الداشبورد
// REP_PINS status (never any PIN): each rep's matched key or none, and the ignored keys - behind the dashboard login
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  return NextResponse.json(repPinsStatus(), { headers: NO_STORE });
}
