import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { salesRepsForMonth } from "@/lib/sales";
import { debtHidden } from "@/lib/viewer";
import { withoutDebt } from "@/lib/perms";
import { NO_STORE } from "@/lib/api-auth";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// مبيعات المناديب لشهر مختار (منتقي الشهر في الهيدر) - reps sales for the picked month (the header picker)
// كاش 60 ثانية على السيرفر لكل شهر + كاش الـ CDN على اللينك (الشهر في الـ query) - 60 s server cache per month + CDN cache per URL
// GET /api/sales/reps?month=YYYY-MM   (من غير month أو غلط = الشهر الحالي - no/invalid month = the current month)
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const month = request.nextUrl.searchParams.get("month") ?? "";
  try {
    const data = await salesRepsForMonth(month);
    if (!data) {
      return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    // 📒 المديونية مستخبية عن المستخدم ده: من غير أرقامها ومن غير كاش CDN - the debt is hidden from this user: no figures, no CDN cache
    if (debtHidden(request)) return NextResponse.json(withoutDebt(data), { headers: NO_STORE });
    return NextResponse.json(data, { headers: cdnCache() });
  } catch (error) {
    console.error("[erp] sales reps month failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
