import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { applyCollectionEdit, planCollectionEdit, publicPlan } from "@/lib/collection-edits";
import { restoreCollection } from "@/lib/collection-restore";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// 💵✏️ تعديل تحصيل (مستخدمين ALL بس — الـ middleware بيمنع الباقي): { action: "preview" | "apply", kind, collection, key, ... }
// kind: col_method (تغيير طريقة الدفع) / col_amount (تعديل المبلغ) / col_discount (خصم تسوية). مفيش إلغاء من هنا (سجل العمليات بس)
// Editing a collection (ALL users only — the middleware refuses the rest). No cancel here (the admin log only)
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "تعديل التحصيلات من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = { by: actorName(request) };
    if (body.action === "preview") return NextResponse.json({ preview: publicPlan(await withErpTimeout(25_000, () => planCollectionEdit(body, actor))) }, { headers: NO_STORE });
    // ↩️ رجوع تحصيل دفعته اتلغت من غير بديل - restoring a collection whose payment was cancelled with no replacement
    if (body.action === "restore") return NextResponse.json({ restored: await withErpTimeout(40_000, () => restoreCollection(Number(body.collection), actor.by)) }, { headers: NO_STORE });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    return NextResponse.json(await withErpTimeout(40_000, () => applyCollectionEdit(body, actor)), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[collection-edits] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
