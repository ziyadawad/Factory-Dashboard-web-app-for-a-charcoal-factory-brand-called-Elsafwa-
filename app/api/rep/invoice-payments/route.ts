import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { withErpTimeout } from "@/lib/erp";
import { invoicePayments } from "@/lib/invoice-payments";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💳 طريقة دفع فاتورة من فواتيري (قراية بس، فواتير المندوب هو بس) - how one of my invoices was paid (read-only, own invoices only)
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson(await withErpTimeout(15_000, () => invoicePayments(request.nextUrl.searchParams.get("name") ?? "", { rep })));
  } catch (e) {
    return repErrorResponse(e, "invoice payments");
  }
}
