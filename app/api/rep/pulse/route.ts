import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// 💓 وقت آخر عملية غيّرت أرقام (إلغاء، تعديل، موافقة على تحميل…): التطبيق بيسأل كل شوية، ولو اتغير بيحدّث رصيد العربية والإجماليات
// والفواتير على طول. من غير ERPNext ولا Neon
// When anything last changed the figures (a cancel, an edit, a load approval…): the app asks every few seconds and, when it
// changed, refreshes the van stock, totals and invoices at once. Touches neither ERPNext nor Neon
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  return repJson({ at: await syncWrites() });
}
