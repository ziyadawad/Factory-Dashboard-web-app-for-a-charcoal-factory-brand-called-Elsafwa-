import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repTreasury } from "@/lib/rep-treasury";
import { withErpTimeout } from "@/lib/erp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💼 خزنتي (عرض بس): الرصيد لايف + حركات النهارده + آخر تصفير - my box (view only): live balance, today's moves, last settlement
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson(await withErpTimeout(15_000, () => repTreasury(rep)));
  } catch (e) {
    return repErrorResponse(e, "treasury");
  }
}

// 📤 طلب التصفير اتشال: التصفير من الداشبورد بس (الدخول الرئيسي) - settlement requests are gone: settling is dashboard-only
export async function POST(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  return repJson({ error: "التصفير من الإدارة بس" }, 403);
}
