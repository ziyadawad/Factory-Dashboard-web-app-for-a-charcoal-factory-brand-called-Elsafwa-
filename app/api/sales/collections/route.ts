import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { collectionsSummary, dashboardCollection, dashboardCollectionReceipt, dashboardCollections, RepError } from "@/lib/rep-sales";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 💵 التحصيلات للداشبورد (قراية بس): ?rep=<id> (من غيره = كل المناديب) و ?range=today|yesterday|week|month (&month=YYYY-MM)
// أو day (&day=YYYY-MM-DD)؛ ?summary=1 = الشهر + النهارده لكل مندوب؛ ?receipt=<id> = الإيصال (للطباعة / الصورة)؛ ?id=<id> = تحصيل واحد
// The collections for the dashboard (read only); ?summary=1 = month + today per rep; ?receipt=<id> = the receipt
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const q = request.nextUrl.searchParams;
    if (q.get("summary")) return NextResponse.json(await collectionsSummary(), { headers: NO_STORE });
    if (q.get("id")) return NextResponse.json({ collection: await withErpTimeout(15_000, () => dashboardCollection(Number(q.get("id")))) }, { headers: NO_STORE });
    if (q.get("receipt")) return NextResponse.json({ receipt: await withErpTimeout(15_000, () => dashboardCollectionReceipt(Number(q.get("receipt")))) }, { headers: NO_STORE });
    return NextResponse.json(await dashboardCollections(q.get("rep") || null, q.get("range"), q.get("month"), q.get("day")), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[collections] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}
