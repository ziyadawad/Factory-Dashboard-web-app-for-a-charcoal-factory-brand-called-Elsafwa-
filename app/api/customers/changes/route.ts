import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { changeById, changeCounts, listChanges, markSeen } from "@/lib/customer-changes";
import { decideRemoval } from "@/lib/customer-moves";
import { logged } from "@/lib/ops-log";
import { RepError } from "@/lib/rep-sales";
import { shareScopeOf } from "@/lib/share";
import { viewAsNow } from "@/lib/view-as-server";
import { actorName, viewerOf } from "@/lib/viewer";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🔔 تغييرات العملاء وطلبات الشيل اللي عليها مديونية: للأدمن بس (وفي lib/access.ts كمان) - customer changes and the removal
// requests with a debt: admins only (enforced in lib/access.ts too)
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
function denied(request: NextRequest): NextResponse | null {
  if (shareScopeOf(request)) return json({ error: "🔒 مش مسموح" }, 403);
  return dashboardAuthError(request) ?? (viewerOf(request)?.admin ? null : json({ error: "🔒 للأدمن بس" }, 403));
}

// ?count=1 = رقم الجرس - the bell's number
export async function GET(request: NextRequest) {
  await syncWrites();
  const no = denied(request);
  if (no) return no;
  try {
    const user = actorName(request);
    return json(request.nextUrl.searchParams.get("count") ? await changeCounts(user) : await listChanges(user));
  } catch (e) {
    console.error("[customer-changes] read failed:", e instanceof Error ? e.message : e);
    return json({ error: "قاعدة البيانات مش بترد دلوقتي — جرب تاني" }, 503);
  }
}

// { id, action: "approve" | "reject", note } — قرار طلب شيل عليه مديونية - deciding a removal request with a debt
async function postHandler(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || (body.action !== "approve" && body.action !== "reject")) return json({ error: "الطلب ناقص" }, 400);
  try {
    const change = await changeById(id);
    if (!change || change.status !== "pending") return json({ error: "الطلب اتقرر فيه خلاص — حدّث الصفحة" }, 409);
    const done = await decideRemoval(change, body.action === "approve", actorName(request), body.note);
    return json({ ok: true, change: done.change, warning: done.warning, edit: { summary: done.summary } });
  } catch (e) {
    if (e instanceof RepError) return json({ error: e.message }, e.status);
    console.error("[customer-changes] decide failed:", e instanceof Error ? e.message : e);
    return json({ error: "حصلت مشكلة — جرب تاني" }, 502);
  }
}
export const POST = logged(postHandler);

// { seen: id } — شاف لحد الإشعار ده (مش عملية، فمش بتتسجل) - seen up to this notification (not an operation, so not logged)
export async function PATCH(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  const { seen } = (await request.json().catch(() => ({}))) as { seen?: unknown };
  if (!Number.isInteger(seen)) return json({ error: "bad request" }, 400);
  try {
    if (!viewAsNow()) await markSeen(actorName(request), Number(seen));
    return json({ ok: true });
  } catch {
    return json({ error: "database failed" }, 503);
  }
}
