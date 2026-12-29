import { actorName, viewAsRefused } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, salaryAuthError } from "@/lib/api-auth";
import { decideOrder, markOpened, moveOrder, OrderError, orderList, orderSummary, siteStats, type OrderAction } from "@/lib/order-requests";
import { auditShareWrite, shareSource } from "@/lib/share-audit";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
// Neon بيتكلم بـ fetch: من غيرها Next بيكاش الرد ويرجّع حالة قديمة - Neon talks over fetch: without this Next caches it and returns stale state
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 30;

// 🛎️ طلبات العملاء للداشبورد (الباسورد، أو لينك المبيعات وكتاباته بتتسجل share:sales). مفيش ERPNext ولا مسح
// GET → ملخص الجديد (الشارة والصوت) | ?status=new|confirmed|shipping|delivered|cancelled|all → الطلبات
// Customer order requests for the dashboard (the password, or the sales share link, logged as share:sales). No ERPNext, no delete
// GET → the new ones' summary (badge + chime) | ?status=new|handled|all → the requests
function fail(e: unknown, what: string) {
  if (e instanceof OrderError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error(`[order-requests] ${what} failed:`, e instanceof Error ? e.name : "unknown");
  return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = salaryAuthError(request); // بيانات عملاء: مقفول لو الباسورد مش متظبط - customer data: closed when no password is set
  if (denied) return denied;
  const status = request.nextUrl.searchParams.get("status");
  try {
    if (request.nextUrl.searchParams.has("stats")) return NextResponse.json(await siteStats(), { headers: NO_STORE }); // 🌐 أرقام الويب سايت - the website's numbers
    return NextResponse.json(status ? await orderList(status) : await orderSummary(actorName(request)), { headers: NO_STORE });
  } catch (e) {
    return fail(e, "read");
  }
}

// PATCH { opened: [ids] } ← المستخدم ده فتح الطلبات دي (الرقم الأحمر بس، مفيش تغيير حالة) - this user opened these orders (the red badge only)
export async function PATCH(request: NextRequest) {
  const denied = salaryAuthError(request) ?? viewAsRefused(request);
  if (denied) return denied;
  try {
    await markOpened(((await request.json()) as { opened?: unknown } | null)?.opened, actorName(request));
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return fail(e, "open");
  }
}

// POST { action: "move", id, line } ← نقل لخط تاني (الداشبورد الرئيسي بس) - move to another line (the main dashboard only)
// POST { action: "confirmed" | "shipping" | "delivered" | "cancelled", id, rep?, reason? }. لينك المشاركة: كل حاجة ما عدا
// الإلغاء - a share link may do everything but cancel
const ACTIONS: OrderAction[] = ["confirmed", "shipping", "delivered", "cancelled"];
async function postHandler(request: NextRequest) {
  const denied = salaryAuthError(request); // بيانات عملاء: مقفول لو الباسورد مش متظبط - customer data: closed when no password is set
  if (denied) return denied;
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  const share = shareSource(request);
  try {
    const { action, id, rep, reason, line } = ((await request.json()) ?? {}) as Record<string, unknown>;
    if (action === "move") {
      if (share) return NextResponse.json({ error: "النقل من الداشبورد الرئيسي بس" }, { status: 403, headers: NO_STORE });
      return NextResponse.json({ ok: true, request: await moveOrder(id, line, actorName(request)) }, { headers: NO_STORE });
    }
    if (!ACTIONS.includes(action as OrderAction)) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    if (share && action === "cancelled") return NextResponse.json({ error: "الإلغاء من الداشبورد الرئيسي بس" }, { status: 403, headers: NO_STORE });
    return NextResponse.json({ ok: true, request: await decideOrder(id, action as OrderAction, actorName(request), { rep, reason }) }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return fail(e, "write");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
