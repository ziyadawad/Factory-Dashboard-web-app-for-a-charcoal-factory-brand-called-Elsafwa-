import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { stockDetails, UnknownStockItemError } from "@/lib/stock-details";
import { onBoard } from "@/lib/stock-board";
import { StockGroup } from "@/lib/types";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const GROUPS: StockGroup[] = ["packaged", "sacks", "wood", "packaging", "retail", "item"];
const NO_STORE = { "Cache-Control": "no-store" };

// تفاصيل كارت في أرصدة المخازن: بتتسأل بس لما اللوحة تتفتح، كاش 60 ثانية على السيرفر (قراية بس من ERPNext)
// A stock card's details: requested only when the panel opens; 60 s server cache (read-only)
// GET /api/stock/details?group=packaged&name=ربع كيلو[&variant=عادي][&month=2026-11] | ?group=item&name=<كود>&at=<مخزن> | ?group=retail&name=…&at=<مخزن>
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const group = params.get("group") as StockGroup | null;
  const name = params.get("name") ?? "";
  const variant = params.get("variant") || null;
  const month = params.get("month");
  const at = params.get("at") || null;
  if (!group || !GROUPS.includes(group) || !name || (month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
    return NextResponse.json({ error: "bad group, name or month" }, { status: 400, headers: NO_STORE });
  }
  try {
    // المخزن والصنف لازم من اللي في الصفحة - the warehouse and item must be on the board
    if (group === "item" ? !at || !(await onBoard(at, name)) : at && (group !== "retail" || !(await onBoard(at, null)))) return NextResponse.json({ error: "unknown item or warehouse" }, { status: 404, headers: NO_STORE });
    return NextResponse.json(await stockDetails(group, name, variant, month, at), {
      headers: cdnCache(),
    });
  } catch (error) {
    if (error instanceof UnknownStockItemError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE });
    }
    console.error("[erp] stock details failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
