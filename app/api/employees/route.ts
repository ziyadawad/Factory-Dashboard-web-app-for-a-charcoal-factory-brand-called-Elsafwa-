import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { downloadBackups, holdLeft, leftReport, wipeLeft } from "@/lib/employee-delete";
import { profile, roster, writeEmployee } from "@/lib/employees";
import { employeeFailed, employeeGate, refuse, runWrite } from "@/lib/employees-gate";
import { withErpTimeout } from "@/lib/erp";
import { actorName } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 👤 القايمة، أو ?id=[&month=] ملف موظف - the roster, or ?id= one employee's profile
export async function GET(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  const q = request.nextUrl.searchParams;
  const id = q.get("id");
  const backup = q.getAll("backup").slice(0, 50);
  try {
    // 🗑️ الأدمن: ?left=1 اللي هيتمسح واللي مرتبط بحسابات، ?backup=<ids> النسخة - admins: ?left=1 the delete report, ?backup=<ids> the copy
    if (q.has("left") || backup.length) {
      if (!g.rights.wipe) return refuse("🔒 المسح النهائي للأدمن بس", 403);
      if (backup.length) return NextResponse.json(await downloadBackups(backup), { headers: NO_STORE });
      return NextResponse.json(await withErpTimeout(50_000, () => leftReport()), { headers: NO_STORE });
    }
    return NextResponse.json(await withErpTimeout<unknown>(40_000, () => (id ? profile(id, g.rights, q.get("month")) : roster(g.rights))), { headers: NO_STORE });
  } catch (e) {
    return employeeFailed(e);
  }
}

// POST { action: create | edit | move | leave | back | docs | salary | wipe | hold, … }
export async function POST(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  if (!g.rights.edit) return refuse("🔒 تعديل الموظفين مش مسموح", 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === "hold") {
    if (!g.rights.wipe) return refuse("🔒 المسح النهائي للأدمن بس", 403);
    return runWrite(request, "/api/employees", "employee", { action: "hold", id: body.id, on: body.on }, () => withErpTimeout(20_000, () => holdLeft(body.id, body.on, actorName(request))));
  }
  if (body.action === "wipe") {
    if (!g.rights.wipe) return refuse("🔒 المسح النهائي للأدمن بس", 403);
    return runWrite(request, "/api/employees", "employee", { action: "wipe", ids: body.ids }, () => withErpTimeout(55_000, () => wipeLeft(body.ids, actorName(request))));
  }
  const form = body.form as { name?: string; section?: string } | undefined;
  const logged = { action: body.action, id: body.id, section: body.section ?? form?.section, name: form?.name, day: body.day, docs: body.docs, ids: body.ids };
  return runWrite(request, "/api/employees", "employee", logged, () => withErpTimeout(40_000, () => writeEmployee(body, g.rights, actorName(request))));
}
