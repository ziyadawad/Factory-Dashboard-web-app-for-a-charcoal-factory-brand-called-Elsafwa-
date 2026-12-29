import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { RepError } from "@/lib/rep-sales";
import { approveLoad, directLoad, loadHistory, loadSheet, pendingSummary, rejectLoad, vanRepOf } from "@/lib/van-loads";
import { vanMoves } from "@/lib/van-moves";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🚚 تحميل العربيات للداشبورد (الدخول بالباسورد، أو لينك المبيعات وكتاباته بتتسجل share:sales)
// GET → ملخص الطلبات المستنية (الشارات والصوت) | ?rep=<id>&source=<مخزن> → لوحة المندوب | ?history=<id> → سجل الطلب
// ?rep=<id>&moves=1&from=&to= → سجل كل حركات مخزن العربية (قراية بس) - every movement of the van warehouse (read-only)
// Van loading for the dashboard (the password login, or the sales share link, whose writes are logged as share:sales)
// GET → pending summary (badges + chime) | ?rep=<id>&source=<wh> → the rep's sheet | ?history=<id> → a request's log
function fail(e: unknown, what: string) {
  if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error(`[van-loads] ${what} failed:`, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  try {
    if (q.get("history")) return NextResponse.json({ log: await loadHistory(Number(q.get("history"))) }, { headers: NO_STORE });
    if (q.get("rep") && q.get("moves")) return NextResponse.json(await vanMoves(vanRepOf(q.get("rep")!), q.get("from"), q.get("to")), { headers: NO_STORE });
    if (q.get("rep")) return NextResponse.json(await loadSheet(q.get("rep")!, q.get("source")), { headers: NO_STORE });
    return NextResponse.json(await pendingSummary(), { headers: NO_STORE });
  } catch (e) {
    return fail(e, "read");
  }
}

// POST { action: "direct", rep, kind, source, items, note, key } | { action: "approve", id, items?, source? } | { action: "reject", id, reason? }
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    // مين عمل كده في السجل: "share:<النطاق>" من لينك مشاركة، وإلا الإدارة - who did it in the log: the share scope or the office
    const actor = actorName(request);
    const load =
      body.action === "direct"
        ? await directLoad(body, actor)
        : body.action === "approve"
          ? await approveLoad(body.id, body.items, body.source, actor)
          : body.action === "reject"
            ? await rejectLoad(body.id, body.reason, actor)
            : null;
    if (!load) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return NextResponse.json({ ok: true, load }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof SyntaxError) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    return fail(e, "write");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
