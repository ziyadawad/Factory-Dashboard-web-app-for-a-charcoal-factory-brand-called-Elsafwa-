import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { routeBalances } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";

// 💳 مديونيات عملاء خطه (للتحصيل: اللي عليهم فلوس الأول) - his route customers' balances (collections: debtors first)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson({ balances: await routeBalances(rep) });
  } catch (e) {
    return repErrorResponse(e, "balances");
  }
}
