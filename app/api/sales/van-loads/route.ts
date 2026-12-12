import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { RepError } from "@/lib/rep-sales";
import { approveLoad, directLoad, loadHistory, loadSheet, pendingSummary, rejectLoad } from "@/lib/van-loads";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🚚 تحميل العربيات للداشبورد (الدخول بالباسورد بس؛ لينكات المشاركة 403 من الـ middleware والـ route)
// GET → ملخص الطلبات المستنية (الشارات والصوت) | ?rep=<id>&source=<مخزن> → لوحة المندوب | ?history=<id> → سجل الطلب
// Van loading for the dashboard (the password login only; share links get 403)
// GET → pending summary (badges + chime) | ?rep=<id>&source=<wh> → the rep's sheet | ?history=<id> → a request's log
function fail(e: unknown, what: string) {
  if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error(`[van-loads] ${what} failed:`, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  try {
    if (q.get("history")) return NextResponse.json({ log: await loadHistory(Number(q.get("history"))) }, { headers: NO_STORE });
    if (q.get("rep")) return NextResponse.json(await loadSheet(q.get("rep")!, q.get("source")), { headers: NO_STORE });
    return NextResponse.json(await pendingSummary(), { headers: NO_STORE });
  } catch (e) {
    return fail(e, "read");
  }
}

// POST { action: "direct", rep, kind, source, items, note, key } | { action: "approve", id, items?, source? } | { action: "reject", id, reason? }
export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const load =
      body.action === "direct"
        ? await directLoad(body)
        : body.action === "approve"
          ? await approveLoad(body.id, body.items, body.source)
          : body.action === "reject"
            ? await rejectLoad(body.id, body.reason)
            : null;
    if (!load) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return NextResponse.json({ ok: true, load }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return fail(e, "write");
  }
}
