import { NextRequest, NextResponse } from "next/server";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";
import { viewerAuthError } from "@/lib/share";
import { stockBoard } from "@/lib/stock-board";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const NO_STORE = { "Cache-Control": "no-store" };

// 📦 أرصدة المخازن (قراية بس): نفس الرد لصفحة «أرصدة المخازن» و«عرض المخازن» - the stock board (read only): the same answer for both pages
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await withErpTimeout(25_000, stockBoard), { headers: NO_STORE });
  } catch (error) {
    console.error("[erp] stock board failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext ما ردش" }, { status: 502, headers: NO_STORE });
  }
}
