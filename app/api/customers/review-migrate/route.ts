import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { migrateOldMarks } from "@/lib/review-log";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// نقل علامات "✓ تمام" القديمة لـ ✓ تمام لكل مجموعة (بيتكرر من غير ضرر)، وأول مرة بيملا 📜 السجل من اللي فات
// Migrates the old "✓ تمام" marks to per-group ✓ تمام (safe to repeat); the first run also fills the log from the past
// POST /api/customers/review-migrate[?dry=1]   (dry = تقرير بس من غير كتابة - a report only, nothing written)
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const dry = request.nextUrl.searchParams.get("dry") === "1";
    return NextResponse.json(await migrateOldMarks(dry), { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[customers] review migrate failed:", message);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
