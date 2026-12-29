import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { receiptForDashboard, RepError } from "@/lib/rep-sales";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 🖨️ إعادة طباعة فاتورة مندوب من الداشبورد (نفس فاتورة التطبيق، مكتوب عليها "نسخة"): ?name=
// Reprint a rep invoice from the dashboard (the app's receipt, marked "نسخة")
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const name = request.nextUrl.searchParams.get("name");
  if (!name) return NextResponse.json({ error: "name is required" }, { status: 400, headers: NO_STORE });
  try {
    return NextResponse.json({ receipt: await receiptForDashboard(name) }, { headers: NO_STORE });
  } catch (e) {
    const status = e instanceof RepError ? e.status : 502;
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status, headers: NO_STORE });
  }
}
