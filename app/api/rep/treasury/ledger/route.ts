import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { withErpTimeout } from "@/lib/erp";
import { repLedger } from "@/lib/rep-ledger";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 📒 كشف خزنتي (قراية بس): GET ?range=today|yesterday|week|month|settle - my cash ledger (read only)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson(await withErpTimeout(20_000, () => repLedger(rep, request.nextUrl.searchParams.get("range"))));
  } catch (e) {
    return repErrorResponse(e, "treasury ledger");
  }
}
