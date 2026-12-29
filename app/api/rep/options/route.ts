import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { loadPriceVersions } from "@/lib/control-store";
import { repOptions } from "@/lib/rep-sales";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// الأصناف (بالسعر ورصيد العربية) والعملاء - items (with rate and van stock) and customers
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    // نسخ الأسعار طازة مع كل طلب (مش من كاش الأصناف) - the price versions are fresh on every request (not from the items' cache)
    const [options, priceVersions] = await Promise.all([repOptions(rep), loadPriceVersions()]);
    return repJson({ ...options, priceVersions });
  } catch (e) {
    return repErrorResponse(e, "options");
  }
}
