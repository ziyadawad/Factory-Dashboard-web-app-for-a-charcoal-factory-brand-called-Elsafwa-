import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { debtors } from "@/lib/debtors";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 💳 المدينون المتنوعون (كارت + شاشة من صفحة البداية) - قراية بس، كاش دقيقة، ورا كوكي الدخول
// Sundry debtors (a launcher tile + view) - read-only, cached 1 min, behind the login cookie
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await debtors(), { headers: NO_STORE });
  } catch (error) {
    console.error("[debtors] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
