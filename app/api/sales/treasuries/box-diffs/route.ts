import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { boxDiffStatement } from "@/lib/box-diffs";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// ⏳ فروقات خزن المناديب (قراية بس): الرصيد والكشف - the reps' box differences (read-only): balance + statement
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await withErpTimeout(20_000, () => boxDiffStatement()), { headers: NO_STORE });
  } catch (e) {
    console.error("[box-diffs] read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}
