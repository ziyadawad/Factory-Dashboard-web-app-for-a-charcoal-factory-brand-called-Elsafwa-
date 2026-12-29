import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { cdnCache } from "@/lib/cdn-cache";
import { productionData } from "@/lib/production";
import { dashboardConfig } from "@/config/dashboard.config";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
// ERPNext ممكن ياخد لحد 3 محاولات × 8 ثواني - ERPNext may take up to 3 attempts × 8s
export const maxDuration = 30;

const CACHE_SECONDS = dashboardConfig.production.cacheSeconds;

// الإنتاج والأفران: طرحات الشهر + حالة الأفران (قراية بس، كاش production.cacheSeconds على السيرفر والـ CDN)
// Production and kilns: this month's exits + kiln status (read-only; cached production.cacheSeconds on the server and CDN)
export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد أو لينك مشاركة في نطاقه - the dashboard owner or a share link in scope
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await productionData(), {
      headers: cdnCache(CACHE_SECONDS),
    });
  } catch {
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
