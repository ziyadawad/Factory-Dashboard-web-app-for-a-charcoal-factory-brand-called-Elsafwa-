import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { applyDelete, deletePreview } from "@/lib/invoice-delete";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🗑️ حذف فاتورة (الدخول الرئيسي): { action: "preview" | "apply", invoice, reason? } — بيسأل ERPNext على طول
// Delete an invoice (main login): asks ERPNext live; gone there = removed at once, else cancelled in order then removed
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "الحذف من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; invoice?: unknown; reason?: unknown; onlyGone?: unknown };
    const invoice = String(body.invoice ?? "");
    const opts = { onlyGone: body.onlyGone === true }; // 🧷 زرار التصليح في التقرير - the report's fix button
    if (body.action === "preview") return NextResponse.json({ preview: await withErpTimeout(25_000, () => deletePreview(invoice, opts)) }, { headers: NO_STORE });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    const out = await withErpTimeout(25_000, () => applyDelete(invoice, actorName(request), String(body.reason ?? "").slice(0, 200), opts));
    return NextResponse.json(out, { status: out.ok ? 200 : 502, headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[invoice-delete] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: `ERPNext: ${e instanceof Error ? e.message.slice(0, 200) : e}` }, { status: 502, headers: NO_STORE });
  }
}
export const POST = logged(postHandler);
