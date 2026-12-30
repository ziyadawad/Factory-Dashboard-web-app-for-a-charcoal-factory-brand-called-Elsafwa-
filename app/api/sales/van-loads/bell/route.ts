import { NextRequest } from "next/server";
import { sectionOn, type Viewer } from "@/lib/access";
import { json } from "@/lib/control-gate";
import { syncWrites } from "@/lib/last-write";
import { RepError } from "@/lib/rep-sales";
import { shareScopeOf } from "@/lib/share";
import { loadBell, markLoadsSeen } from "@/lib/van-loads";
import { viewAsNow } from "@/lib/view-as-server";
import { viewerAccessError, viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// 🔔 جرس تحميلات العربيات (إشعار بس) لأي مستخدم بيشوف التحميلات: GET = القايمة والجديد، POST { upTo } = اتشافت لحد هنا
// The van-load bell (info only) for any user who sees the loads: GET = the list and what's new, POST { upTo } = seen up to there
function me(request: NextRequest) {
  const viewer = viewerOf(request);
  return shareScopeOf(request) || !viewer || (viewer.legacy && !viewer.admin) ? null : viewer;
}
async function handle(request: NextRequest, run: (user: string, viewer: Viewer) => Promise<object>) {
  const viewer = me(request);
  if (!viewer) return json({ error: "login required" }, 401);
  const denied = viewerAccessError(request);
  if (denied) return denied;
  try {
    return json(await run(viewer.name, viewer));
  } catch (e) {
    if (e instanceof RepError) return json({ error: e.message }, e.status);
    console.error("[van-loads] bell failed:", e instanceof Error ? e.message : e);
    return json({ error: "قاعدة البيانات مش بترد — جرب تاني" }, 503);
  }
}
export async function GET(request: NextRequest) {
  await syncWrites();
  return handle(request, (user, viewer) => loadBell(user, sectionOn(viewer, "sales.cancels")));
}
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { upTo?: unknown } | null;
  return handle(request, async (user) => {
    if (!viewAsNow()) await markLoadsSeen(user, body?.upTo); // 👁️ المعاينة متغيرش حاجة - a preview changes nothing
    return { ok: true };
  });
}
