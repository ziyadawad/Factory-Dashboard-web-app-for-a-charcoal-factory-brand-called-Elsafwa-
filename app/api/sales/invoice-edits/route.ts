import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { applyEdit, planEdit } from "@/lib/invoice-edits";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// ✏️ تعديل فاتورة (الدخول الرئيسي بس، أي فاتورة، أي تاريخ): { action: "preview" | "apply", kind, invoice, key, ... }
// preview = قبل ← بعد واللي هيتسجل بالظبط، apply = مستند تصحيح واحد (نفس الـ key = نفس التعديل). لينك المشاركة = 403
// Editing an invoice (main login only, any invoice, any date). preview = before → after and exactly what will be posted;
// apply = ONE correcting document (same key = same edit). Share links = 403
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "تعديل الفواتير من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = { by: actorName(request) };
    if (body.action === "preview") return NextResponse.json({ preview: (await withErpTimeout(25_000, () => planEdit(body, actor))).plan }, { headers: NO_STORE });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    return NextResponse.json(await withErpTimeout(40_000, () => applyEdit(body, actor)), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[invoice-edits] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
