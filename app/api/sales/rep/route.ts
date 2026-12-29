import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { repDetails, repYear, repYearDays } from "@/lib/sales";
import { debtHidden } from "@/lib/viewer";
import { withoutDebt } from "@/lib/perms";
import { NO_STORE } from "@/lib/api-auth";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// تفاصيل مندوب يوم بيوم: بتتسأل بس لما لوحة التفاصيل تتفتح (أو يتختار شهر)، وكاش 60 ثانية على السيرفر (قراية بس من ERPNext)
// A rep's daily details: requested only when the panel opens (or a month is picked); 60 s server cache (read-only from ERPNext)
// GET /api/sales/rep?rep=<warehouse | name | van>[&month=YYYY-MM]   (من غير month = الشهر الحالي - no month = the current month)
// GET /api/sales/rep?rep=<...>&year=YYYY                           (ملخص السنة شهر بشهر - the year summary, month by month)
// GET /api/sales/rep?rep=<...>&year=YYYY&days=1                    (كل أيام السنة، للبحث عن عميل - every day of the year, for the customer search)
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const rep = params.get("rep") ?? "";
  const year = params.get("year");
  try {
    const details = year
      ? params.get("days")
        ? await repYearDays(rep, Number(year))
        : await repYear(rep, Number(year))
      : await repDetails(rep, params.get("month"));
    if (!details) return NextResponse.json({ error: "unknown rep or year" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    if (debtHidden(request)) return NextResponse.json(withoutDebt(details), { headers: NO_STORE });
    return NextResponse.json(details, {
      headers: cdnCache(),
    });
  } catch (error) {
    console.error("[erp] rep details failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
