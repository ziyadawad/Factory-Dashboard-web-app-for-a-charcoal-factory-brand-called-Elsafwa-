import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 📜 سجل المراجعة: GET /api/customers/log?route=karim (من غير route = كل الخطوط) - الأحدث الأول، آخر 1000
// The review log: GET /api/customers/log?route=karim (no route = every route) - newest first, the last 1000
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ entries: [] }, { headers: NO_STORE });
  try {
    const route = (request.nextUrl.searchParams.get("route") ?? "").slice(0, 60);
    return NextResponse.json({ entries: await store.logList(route, 1000) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[customers] log read failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
  }
}
