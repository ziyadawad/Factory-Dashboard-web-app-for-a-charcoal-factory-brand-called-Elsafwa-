import { NextRequest, NextResponse } from "next/server";
import { canHrInput, canReadyDept, sectionOn } from "@/lib/access";
import { runAsActor } from "@/lib/actor-context";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { withErpTimeout } from "@/lib/erp";
import { addAdjustments, AdjustError, adjustments, cancelAdjustment } from "@/lib/hr-adjust";
import { ADJUST_API } from "@/lib/hr-adjust-types";
import { syncWrites } from "@/lib/last-write";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { actorName, viewAsRefused, viewerOf } from "@/lib/viewer";
import { clientIp } from "@/lib/wa-send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const failed = (e: unknown) => {
  if (e instanceof AdjustError) return json({ error: e.message }, e.status);
  console.error("[hr-adjust] failed:", e instanceof Error ? e.message : e);
  return json({ error: "ERPNext أو قاعدة البيانات مش بيردوا دلوقتي — افتح الصفحة من جديد واتأكد قبل ما تعيد" }, 502);
};
// 🔒 القراية: اللي بيكتب بيانات الـ HR أو بيشوف المرتبات / التقارير. الكتابة: hr_input
// Reading: whoever types the HR data or sees the salaries / reports. Writing: hr_input
function gate(request: NextRequest, write: boolean): NextResponse | null {
  if (shareScopeOf(request)) return json({ error: "🔒 مش مسموح" }, 403);
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const v = viewerOf(request);
  return v && (canHrInput(v) || (!write && (canReadyDept(v, "hr") || (v.screens.includes("main") && sectionOn(v, "main.salaries"))))) ? null : json({ error: "🔒 مش مسموح" }, 403);
}

// GET ?from=&to=[&emp=] الإضافي والخصم في الفترة - the overtime and deductions of a period
export async function GET(request: NextRequest) {
  const denied = gate(request, false);
  if (denied) return denied;
  await syncWrites();
  const p = request.nextUrl.searchParams;
  const v = viewerOf(request);
  // قيمة خصم اليوم بتبيّن المرتب، فلأصحاب «💰 المرتبات» بس - a day's worth reveals the salary: only for the "💰 المرتبات" viewers
  const values = !!v && v.screens.includes("main") && sectionOn(v, "main.salaries");
  try {
    return json(await withErpTimeout(25_000, () => adjustments(p.get("from") ?? "", p.get("to") ?? "", p.get("emp"), values)));
  } catch (e) {
    return failed(e);
  }
}
// POST { action: "add", kind: over | cut, day, note, cut?, items: [{ emp, hours, rate, amount }] } | { action: "cancel", doc }
export async function POST(request: NextRequest) {
  const denied = gate(request, true) ?? viewAsRefused(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const by = actorName(request);
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: ADJUST_API, ip: clientIp(request), action: "hr_adjust", request: body };
  try {
    const done = await runAsActor({ user: by, kind: "user" }, () => withErpTimeout(20_000, async () => {
      if (body.action === "cancel") return { ...(await cancelAdjustment(body.doc)), results: [] };
      if (body.action !== "add") throw new AdjustError("الطلب مش معروف");
      return addAdjustments(body, by);
    }));
    await logOperation({ ...base, status: body.action === "cancel" || done.docs.length ? "ok" : "failed", http: 200, summary: done.summary, docs: done.docs.map((name) => ({ doctype: "Salary Adjustment", name })) });
    return json({ ok: true, results: done.results, summary: done.summary });
  } catch (e) {
    const res = failed(e);
    await logOperation({ ...base, status: "failed", http: res.status, summary: `فشل الإضافي / الخصم: ${e instanceof AdjustError ? e.message : "ERPNext"}` });
    return res;
  }
}
