import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { loadPriceVersions } from "@/lib/control-store";
import { repOptions } from "@/lib/rep-sales";
import { syncWrites } from "@/lib/last-write";
import { walletPhones } from "@/lib/wallet-lock";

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
    // 📱 وأرقام المحافظ كمان: الأدمن غيّر رقم = بيوصل من أول طلب - and the wallet numbers: a change reaches the very next request
    const vodafone = options.payTargets.vodafone.map((w) => ({ ...w, numbers: walletPhones(w.id) }));
    return repJson({ ...options, payTargets: { ...options.payTargets, vodafone }, priceVersions });
  } catch (e) {
    return repErrorResponse(e, "options");
  }
}
