import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp } from "@/lib/login-limit";
import { cancelByCustomer, OrderError } from "@/lib/order-requests";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
// Neon بيتكلم بـ fetch: من غيرها Next بيكاش الرد ويرجّع حالة قديمة - Neon talks over fetch: without this Next caches it and returns stale state
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 30;

function fail(e: unknown) {
  if (e instanceof OrderError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status, headers: NO_STORE });
  if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
  // اسم الغلط بس، والموبايل عمره ما بيتكتب - the error's name only; the phone is never logged
  console.error("[order-requests] cancel failed:", e instanceof Error ? e.name : "unknown");
  return NextResponse.json({ error: "حصلت مشكلة — جرب تاني أو كلمنا" }, { status: 502, headers: NO_STORE });
}

// ❌ العميل بيلغي طلبه (عام): POST { phone, order } — بس وهو لسه "اتبعت" - the customer cancels (public), only while "sent"
async function postHandler(request: NextRequest) {
  try {
    const text = await request.text();
    if (text.length > 2000) throw new OrderError("طلب غلط", 413);
    const body = (JSON.parse(text) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ ok: true, order: await cancelByCustomer(body.phone, body.order, clientIp(request)) }, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
