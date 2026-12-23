import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp } from "@/lib/login-limit";
import { createOrderRequest, OrderError } from "@/lib/order-requests";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
// Neon بيتكلم بـ fetch: من غيرها Next بيكاش الرد ويرجّع حالة قديمة - Neon talks over fetch: without this Next caches it and returns stale state
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 30;
const MAX_BODY = 20_000;

// 🛒 طلب من صفحة الأسعار العامة (من غير دخول). كتابة بس: مفيش GET هنا. التتبع في ./track (موبايل + رقم الطلب)، والقراية للداشبورد في /api/sales/order-requests
// An order request from the public prices page (no login). Write only: there is no GET here; reading is the dashboard's
// /api/sales/order-requests
async function postHandler(request: NextRequest) {
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) throw new OrderError("الطلب كبير قوي", 413);
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new OrderError("طلب غلط");
    return NextResponse.json({ ok: true, ...(await createOrderRequest(body as Record<string, unknown>, clientIp(request))) }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof OrderError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status, headers: NO_STORE });
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    // اسم الغلط بس: رسالة قاعدة البيانات ممكن يبقى فيها بيانات العميل - the error's name only: a database message may hold the customer's data
    console.error("[order-requests] save failed:", e instanceof Error ? e.name : "unknown");
    return NextResponse.json({ error: "الطلب ما اتبعتش — جرب تاني أو كلمنا على الأرقام اللي فوق" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
