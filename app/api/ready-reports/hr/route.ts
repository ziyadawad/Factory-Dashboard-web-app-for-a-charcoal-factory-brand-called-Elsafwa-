import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { can, canHrEmployees, canHrInput, canReadyDept } from "@/lib/access";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { controlSettings } from "@/lib/control-store";
import { withErpTimeout } from "@/lib/erp";
import { hrDay, HrInputError, hrWrite } from "@/lib/hr-daily";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { actorName, viewerOf } from "@/lib/viewer";
import { clientIp } from "@/lib/wa-send";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE });
// 🔒 القراية: صلاحية تقارير الـ HR أو كتابة بيانات اليوم. الكتابة: صلاحية «بيانات الـ HR» بس (الافتراضي readyReports.hrEditors)
// Reading: the HR reports' permission or typing the day's data. Writing: the "HR data" permission only (readyReports.hrEditors by default)
async function gate(request: NextRequest): Promise<{ error: NextResponse } | { edit: boolean; move: boolean; status: boolean }> {
  if (shareScopeOf(request)) return { error: bad("🔒 مش مسموح", 403) };
  const auth = dashboardAuthError(request);
  if (auth) return { error: auth };
  if (!(await controlSettings()).readyReports) return { error: bad("📑 التقارير الجاهزة مقفولة من الإعدادات", 403) };
  const viewer = viewerOf(request);
  if (!viewer) return { error: bad("🔒 مش مسموح", 403) };
  const edit = canHrInput(viewer);
  return edit || canReadyDept(viewer, "hr") ? { edit, move: canHrEmployees(viewer), status: !viewer.legacy && can(viewer, "attendance_edit") } : { error: bad("🔒 مش مسموح", 403) };
}
const dayOf = (v: unknown) => (isDay(v) && v <= cairoToday() && v >= "2026-01-01" ? v : null);
const failed = (e: unknown) => {
  if (e instanceof HrInputError) return bad(e.message, e.status);
  console.error("[hr-daily] failed:", e instanceof Error ? e.message : e);
  return bad("ERPNext أو قاعدة البيانات مش بيردوا دلوقتي — جرب تاني بعد شوية", 502);
};

// ?day= الورق الأربعة + بيانات اليوم (لايف دايما) - the four papers + the day's data (always live)
export async function GET(request: NextRequest) {
  await syncWrites();
  const g = await gate(request);
  if ("error" in g) return g.error;
  const day = dayOf(request.nextUrl.searchParams.get("day"));
  if (!day) return bad("اليوم غلط");
  try {
    return NextResponse.json(await withErpTimeout(40_000, () => hrDay(day, g.edit)), { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}

// POST { action, day, … } → بيانات اليوم بعد الحفظ - the day's data after saving
export async function POST(request: NextRequest) {
  const g = await gate(request);
  if ("error" in g) return g.error;
  if (!g.edit) return bad("🔒 كتابة بيانات الـ HR مش مسموحة", 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const day = dayOf(body.day);
  if (!day) return bad("اليوم غلط");
  const by = actorName(request);
  try {
    const summary = await withErpTimeout(40_000, () => hrWrite(body, day, by, g.move, g.status));
    await logOperation({ actor: by, actorKind: "user", source: "dashboard", method: "POST", path: "/api/ready-reports/hr", ip: clientIp(request), status: "ok", http: 200, action: "hr_daily", summary, request: body });
    return NextResponse.json(await withErpTimeout(40_000, () => hrDay(day, true)), { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}
