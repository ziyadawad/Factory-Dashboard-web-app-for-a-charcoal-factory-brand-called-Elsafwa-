import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { viewerOf } from "@/lib/viewer";
import { logged } from "@/lib/ops-log";
import { confirmWalletReceipts, pendingByWallet, repWalletReceipts, walletReceiptDate, walletReceiptsDay } from "@/lib/wallet-receipts";
import { isTreasurer } from "@/lib/wallet-holding";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (e: unknown) => {
  if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error("[wallet-receipts]", e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "ERPNext مش متاح دلوقتي — جرب تاني" }, { status: 502, headers: NO_STORE });
};

// 📥 GET ?pending=1 → { pending: { <رقم المحفظة>: {count, amount} } }
//    GET ?wallet=1119&date=YYYY-MM-DD → يوم المحفظة (المناديب + الدفعات) - one wallet's day
//    GET ?rep=karim&from=&to= → دفعات محافظ المندوب - a rep's wallet receipts
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  try {
    if (q.get("pending")) return NextResponse.json({ pending: await withErpTimeout(25_000, pendingByWallet) }, { headers: NO_STORE });
    const rep = q.get("rep");
    if (rep) {
      const from = q.get("from") ?? walletReceiptDate();
      const to = q.get("to") ?? from;
      return NextResponse.json({ receipts: await withErpTimeout(25_000, () => repWalletReceipts(rep, from, to)) }, { headers: NO_STORE });
    }
    const viewer = shareScopeOf(request) ? null : viewerOf(request);
    const day = await withErpTimeout(25_000, () => walletReceiptsDay(q.get("wallet") ?? "", q.get("date") ?? walletReceiptDate(), viewer && !viewer.legacy ? viewer.name : null));
    return NextResponse.json(day, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

// ✅ POST { pes: [...] } — التأكيد (ziyad / hamada بس) = تحويل داخلي من «تحت التأكيد» للمحفظة لكل دفعة
// Confirming (ziyad / hamada only) = one Internal Transfer holding → wallet per receipt
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "التأكيد من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !isTreasurer(viewer.name)) return NextResponse.json({ error: "🔒 التأكيد لـ ziyad و hamada بس" }, { status: 403, headers: NO_STORE });
  try {
    const body = (await request.json().catch(() => ({}))) as { pes?: unknown };
    const result = await withErpTimeout(55_000, () => confirmWalletReceipts(body.pes, viewer.name));
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
