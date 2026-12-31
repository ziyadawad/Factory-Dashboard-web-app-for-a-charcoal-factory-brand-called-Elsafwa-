import { NextRequest, NextResponse } from "next/server";
import { can } from "@/lib/access";
import { runAsActor } from "@/lib/actor-context";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { MarkError, setMark, undoMark } from "@/lib/attendance-edit";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { attendanceOn } from "@/lib/data-source";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { viewAsRefused, viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

// GET ?day= كروت الحضور ليوم فات - the attendance cards of a past day
export async function GET(request: NextRequest) {
  if (shareScopeOf(request)) return json({ error: "🔒 مش مسموح" }, 403);
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const day = request.nextUrl.searchParams.get("day");
  if (!isDay(day) || day > cairoToday()) return json({ error: "اليوم غلط" }, 400);
  await syncWrites();
  try {
    return json({ day, attendance: await withErpTimeout(20_000, () => attendanceOn(day)) });
  } catch (e) {
    console.error("[attendance] day failed:", e instanceof Error ? e.message : e);
    return json({ error: "ERPNext مش بيرد — جرب تاني" }, 502);
  }
}
// POST { id, day, status: present | absent | leave | half | quarter, reason? } | { undo: true, id, day }
// 🔒 صلاحية attendance_edit: الأدمن وattendance.editors، واللي الأدمن يديهاله - the attendance_edit permission
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  if (shareScopeOf(request)) return json({ error: "🔒 مش مسموح" }, 403);
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !can(viewer, "attendance_edit")) return json({ error: "🔒 تعديل الحضور مش من صلاحياتك" }, 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "الطلب غلط" }, 400);
  const by = viewer.name;
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/attendance/status", ip: clientIp(request), action: "attendance_edit", request: { id: body.id, day: body.day, status: body.status, undo: body.undo } };
  try {
    const done = await runAsActor({ user: by, kind: "user" }, () => withErpTimeout(15_000, () => (body.undo === true ? undoMark(body, by) : setMark(body, by))));
    await logOperation({ ...base, status: "ok", http: 200, summary: done.summary, before: { status: done.from }, after: { status: done.to }, docs: [...(done.doc ? [{ doctype: "Attendance", name: done.doc }] : []), ...(done.cuts ?? []).map((name) => ({ doctype: "Salary Adjustment", name }))] });
    return json({ ok: true, mark: done.mark, doc: done.doc });
  } catch (e) {
    const status = e instanceof MarkError ? e.status : 502;
    const error = e instanceof MarkError ? e.message : "ERPNext أو قاعدة البيانات مش بيردوا — افتح الصفحة من جديد واتأكد";
    if (!(e instanceof MarkError)) console.error("[attendance] mark failed:", e instanceof Error ? e.message : e);
    await logOperation({ ...base, status: "failed", http: status, summary: `فشل تعديل حضور ${String(body.id ?? "")} (${String(body.day ?? "")}): ${error}` });
    return json({ error }, status);
  }
}
