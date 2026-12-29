import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf, viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { repById } from "@/lib/rep-auth";
import { RepError } from "@/lib/rep-sales";
import { tasweyaAction, tasweyaBalances, tasweyaStatement } from "@/lib/rep-tasweya";
import { actorName, viewerOf } from "@/lib/viewer";
import { can } from "@/lib/access";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🧾 التسوية (قراية): GET ?rep=karim = كشف التسوية بتاع المندوب، من غير rep = الأرصدة بس (للكروت)
// The تسوية (read): ?rep=karim = the rep's تسوية statement; without rep = the balances only (for the cards)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const id = request.nextUrl.searchParams.get("rep");
  try {
    if (!id) return NextResponse.json({ balances: Object.fromEntries(await withErpTimeout(15_000, () => tasweyaBalances())) }, { headers: NO_STORE });
    const rep = repById(id);
    if (!rep) return NextResponse.json({ error: "المندوب مش موجود" }, { status: 404, headers: NO_STORE });
    return NextResponse.json(await withErpTimeout(20_000, () => tasweyaStatement(rep)), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[tasweya] read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}

// 🧾 «⬆️ توريد للخزنة الرئيسية» (تحويل داخلي التسوية ← 1110) / «↩️ رجّعه لخزنة المندوب» (قيد التسوية ← الخزنة):
// users.treasurers بس (ziyad / hamada). { rep, action: "deposit" | "return", amount, note?, key }
// Deposit to the main treasury (Internal Transfer تسوية → 1110) / return to the rep's box (JE تسوية → box): treasurers only
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !can(viewer, "tasweya")) return NextResponse.json({ error: "🔒 التسوية لـ ziyad و hamada بس" }, { status: 403, headers: NO_STORE });
  const by = actorName(request);
  try {
    const body = (await request.json().catch(() => ({}))) as { rep?: unknown; action?: unknown; amount?: unknown; key?: unknown; note?: unknown };
    const done = await withErpTimeout(20_000, () => tasweyaAction(body, by));
    const what = body.action === "deposit" ? "⬆️ توريد من التسوية للخزنة الرئيسية" : "↩️ رجوع من التسوية لخزنة المندوب";
    return NextResponse.json(
      { ok: true, doc: done.doc, doctype: done.doctype, edit: { status: "approved", amount: done.amount, summary: `🧾 ${done.rep.name}: ${what} ${done.amount.toLocaleString("en-US")} ج.م → ${done.doc}${typeof body.note === "string" && body.note.trim() ? ` — ${body.note.trim().slice(0, 120)}` : ""}` } },
      { headers: NO_STORE }
    );
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[tasweya] action failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: `حصلت مشكلة: ${e instanceof Error ? e.message.slice(0, 200) : "جرب تاني"}` }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
