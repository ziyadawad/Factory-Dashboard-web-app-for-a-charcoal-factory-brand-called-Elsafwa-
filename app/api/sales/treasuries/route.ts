import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { NO_STORE } from "@/lib/api-auth";
import { treasuryOverview } from "@/lib/rep-treasury";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💼 خزن المناديب (قراية بس): الأرصدة لايف + آخر عمليات التصفير. لينك "sales" / الخزنة يشوف بس - read only; share links view only
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await treasuryOverview(), { headers: NO_STORE });
  } catch (e) {
    console.error("[treasury] overview failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد دلوقتي" }, { status: 502, headers: NO_STORE });
  }
}
