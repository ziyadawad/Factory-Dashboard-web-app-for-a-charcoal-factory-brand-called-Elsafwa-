import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { profile, roster, writeEmployee } from "@/lib/employees";
import { employeeFailed, employeeGate, refuse, runWrite } from "@/lib/employees-gate";
import { withErpTimeout } from "@/lib/erp";
import { actorName } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 👤 القايمة، أو ?id= ملف موظف - the roster, or ?id= one employee's profile
export async function GET(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  const id = request.nextUrl.searchParams.get("id");
  try {
    return NextResponse.json(await withErpTimeout<unknown>(40_000, () => (id ? profile(id, g.rights) : roster(g.rights))), { headers: NO_STORE });
  } catch (e) {
    return employeeFailed(e);
  }
}

// POST { action: create | edit | move | pin | leave | back, … }
export async function POST(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  if (!g.rights.edit) return refuse("🔒 تعديل الموظفين مش مسموح", 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const form = body.form as { name?: string; section?: string } | undefined;
  const logged = { action: body.action, id: body.id, section: body.section ?? form?.section, name: form?.name, day: body.day, count: Array.isArray(body.items) ? body.items.length : undefined };
  return runWrite(request, "/api/employees", "employee", logged, () => withErpTimeout(40_000, () => writeEmployee(body, g.rights, actorName(request))));
}
