import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repTreasury, requestSettlement } from "@/lib/rep-treasury";
import { withErpTimeout } from "@/lib/erp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💼 خزنتي: الرصيد لايف + حركات النهارده + آخر تصفير + الطلب المفتوح - my box: live balance, today's moves, last settlement, the open request
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson(await withErpTimeout(15_000, () => repTreasury(rep)));
  } catch (e) {
    return repErrorResponse(e, "treasury");
  }
}

// 📤 طلب تصفير: { key, amount, note? } (طلب مفتوح واحد بس، ونفس الـ key = نفس الطلب) - a settlement request (one open; same key = same request)
export async function POST(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json().catch(() => ({}))) as { key?: unknown; amount?: unknown; note?: unknown };
    return repJson({ request: await withErpTimeout(15_000, () => requestSettlement(rep, body)) });
  } catch (e) {
    return repErrorResponse(e, "treasury request");
  }
}
