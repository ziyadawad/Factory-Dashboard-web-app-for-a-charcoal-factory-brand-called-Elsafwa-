import { NextRequest } from "next/server";
import { repAuth, isFactory } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repCancelLoad, repCreateLoad, repLoads, vanLoadNow } from "@/lib/van-loads";
import { vanMoves } from "@/lib/van-moves";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // التسجيل على طول في ERPNext - posting straight to ERPNext

// 🏭 المصنع ملوش عربية ولا تاب تحميل - the factory has no van and no load tab
const NO_TRUCK = () => repJson({ error: "المصنع ملوش عربية تتحمّل" }, 403);

// 🚚 «تحميل العربية»: POST بيعمل Stock Entry لعربية المندوب ويعمله submit على طول، في أي وقت ومن غير موافقة (repCreateLoad)
// GET = تحميلاته (آخر 14 يوم) + حمولة العربية دلوقتي، DELETE = إلغاء واحد وقف قبل ما يتسجل
// A load is posted at once: POST submits a Stock Entry into the rep's van, any time, no approval. GET = his loads (14 days) + the
// current van load; DELETE = cancels one stuck before it was posted
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return NO_TRUCK();
  try {
    // ?moves=1&from=&to= → سجل حركة عربيته (قراية بس) - his van's movement history (read-only)
    const q = request.nextUrl.searchParams;
    if (q.get("moves")) return repJson(await vanMoves(rep, q.get("from"), q.get("to")));
    // الطلبات + حمولة العربية دلوقتي (من ERPNext، قراية بس) - the requests + the current van load (ERPNext, read-only)
    const [loads, van] = await Promise.all([repLoads(rep), vanLoadNow(rep).catch(() => null)]);
    return repJson({ loads, van });
  } catch (e) {
    return repErrorResponse(e, "loads");
  }
}
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return NO_TRUCK();
  try {
    return repJson({ load: await repCreateLoad(rep, await request.json()) });
  } catch (e) {
    return repErrorResponse(e, "load request");
  }
}
async function deleteHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return NO_TRUCK();
  try {
    const body = (await request.json()) as { id?: unknown };
    return repJson({ load: await repCancelLoad(rep, body.id) });
  } catch (e) {
    return repErrorResponse(e, "load cancel");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const DELETE = logged(deleteHandler);
