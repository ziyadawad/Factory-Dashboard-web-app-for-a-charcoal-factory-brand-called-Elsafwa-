import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { countVisit } from "@/lib/order-requests";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 10;

// 🌐 عداد زيارات صفحة الأسعار (عام): رقم اليوم بيزيد واحد، من غير أي بيانات عن الزائر. first = أول مرة النهارده على الجهاز ده
// The prices page's visit counter (public): the day's number goes up by one, nothing about the visitor. first = first time today on this device
export async function POST(request: NextRequest) {
  try {
    const text = await request.text();
    if (text.length < 100) await countVisit(text.includes('"first":true'));
  } catch (e) {
    console.error("[visit] failed:", e instanceof Error ? e.name : "unknown");
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}
