import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp } from "@/lib/login-limit";
import { trackOrder, OrderError } from "@/lib/order-requests";

export const dynamic = "force-dynamic";
// Neon بيتكلم بـ fetch: من غيرها Next بيكاش الرد ويرجّع حالة قديمة - Neon talks over fetch: without this Next caches it and returns stale state
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 30;

function fail(e: unknown) {
  if (e instanceof OrderError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status, headers: NO_STORE });
  if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
  // اسم الغلط بس، والموبايل عمره ما بيتكتب - the error's name only; the phone is never logged
  console.error("[order-requests] track failed:", e instanceof Error ? e.name : "unknown");
  return NextResponse.json({ error: "حصلت مشكلة — جرب تاني أو كلمنا" }, { status: 502, headers: NO_STORE });
}

// 📦 تتبع طلب (عام): ?phone=&order= لازم الاتنين يطابقوا. أي غلط = نفس الرد "مش لاقيين"، والمحاولات محدودة لكل IP
// Track an order (public): ?phone=&order= must both match. Any mismatch = the same "not found"; tries are limited per IP
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  try {
    return NextResponse.json({ order: await trackOrder(q.get("phone") ?? "", q.get("order") ?? "", clientIp(request)) }, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}
