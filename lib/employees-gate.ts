// 🔒 دخول APIs الموظفين (لينكات المشاركة ممنوعة خالص) + تسجيل كل كتابة - the employees APIs' gate (share links never) + every write logged
import { NextRequest, NextResponse } from "next/server";
import { canHrEmployees, canHrFiles, sectionOn } from "./access";
import { dashboardAuthError, NO_STORE } from "./api-auth";
import { EmployeeError, type Rights, type Written } from "./employees";
import { ErpError, ErpUnavailableError } from "./erp";
import { logOperation } from "./ops-log";
import { shareScopeOf } from "./share";
import { actorName, viewAsRefused, viewerOf } from "./viewer";
import { clientIp } from "./wa-send";

export const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE });
export function employeeGate(request: NextRequest): { error: NextResponse } | { rights: Rights } {
  if (shareScopeOf(request)) return { error: refuse("🔒 مش مسموح", 403) };
  const auth = dashboardAuthError(request);
  if (auth) return { error: auth };
  const viewer = viewerOf(request);
  if (!viewer) return { error: refuse("🔒 مش مسموح", 403) };
  return { rights: { edit: canHrEmployees(viewer), files: canHrFiles(viewer), salary: sectionOn(viewer, "main.salaries"), pay: viewer.admin && !viewer.legacy, wipe: viewer.admin && !viewer.legacy } };
}
export function employeeFailed(e: unknown): NextResponse {
  if (e instanceof EmployeeError) return refuse(e.message, e.status);
  console.error("[employees] failed:", e instanceof Error ? e.message : e);
  // رفض من ERPNext نفسه: السبب بتاعه - ERPNext refused: its own reason
  const reason = e instanceof ErpError && !(e instanceof ErpUnavailableError) ? /HTTP 4\d\d \((.*)\)/.exec(e.message)?.[1] : null;
  return reason ? refuse(`ERPNext رفض: ${reason}`, 422) : refuse("ERPNext أو قاعدة البيانات مش بيردوا دلوقتي — افتح الصفحة من جديد واتأكد قبل ما تعيد", 502);
}
// الطلب بيتسجل من غير البيانات الشخصية (الرقم القومي، التليفون، المرتب) - logged without personal data (national ID, phone, salary)
export async function runWrite(request: NextRequest, path: string, action: string, request_: unknown, work: () => Promise<Written>): Promise<NextResponse> {
  const preview = viewAsRefused(request);
  if (preview) return preview;
  const base = { actor: actorName(request), actorKind: "user" as const, source: "dashboard" as const, method: "POST", path, ip: clientIp(request), action, request: request_ };
  try {
    const done = await work();
    await logOperation({ ...base, status: "ok", http: 200, summary: done.summary, before: done.before, after: done.after, docs: done.id ? [{ doctype: "Employee", name: done.id }] : [] });
    return NextResponse.json({ ok: true, id: done.id, summary: done.summary, ...done.data }, { headers: NO_STORE });
  } catch (e) {
    const res = employeeFailed(e);
    await logOperation({ ...base, status: "failed", http: res.status, summary: `فشل: ${e instanceof EmployeeError ? e.message : "ERPNext"}` });
    return res;
  }
}
