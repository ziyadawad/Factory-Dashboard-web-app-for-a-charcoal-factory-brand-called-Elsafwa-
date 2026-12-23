import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { fixExpense } from "@/lib/rep-expenses";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// ✏️ تصحيح صرف (الأدمن بس — الـ middleware كمان بيرفض): { action: "preview" | "apply", id, type?, amount?, confirm: "تأكيد" }
// = قيد تصحيح جديد، عمره ما بيلغي القيد الأصلي. الإلغاء من سجل العمليات بس
// Correcting an expense (admin only — the middleware refuses too) = a NEW correcting JE, never cancels the original
async function postHandler(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer?.admin) return NextResponse.json({ error: "تصحيح الصرف للأدمن بس" }, { status: viewer ? 403 : 401, headers: NO_STORE });
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action !== "preview" && body.action !== "apply") throw new RepError("طلب غلط");
    return NextResponse.json(await withErpTimeout(40_000, () => fixExpense(body, viewer.name)), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[expense-edits] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
