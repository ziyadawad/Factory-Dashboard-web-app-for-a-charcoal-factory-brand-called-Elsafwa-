import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { withErpTimeout } from "@/lib/erp";
import { repLedger } from "@/lib/rep-ledger";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 📒 كشف خزنتي (قراية بس): GET ?range=today|yesterday|week|month|settle أو ?from=&to= - my cash ledger (read only)
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    // ?from=&to= = فترة (المندوب بيشوف خزنته هو بس، من غير لينكات ERPNext) - a range (his own box only, no ERPNext links)
    const q = request.nextUrl.searchParams;
    const ok = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const from = ok(q.get("from"));
    const to = ok(q.get("to"));
    const custom = from && to ? (from <= to ? { from, to } : { from: to, to: from }) : null;
    return repJson(await withErpTimeout(20_000, () => repLedger(rep, q.get("range"), custom, true)));
  } catch (e) {
    return repErrorResponse(e, "treasury ledger");
  }
}
