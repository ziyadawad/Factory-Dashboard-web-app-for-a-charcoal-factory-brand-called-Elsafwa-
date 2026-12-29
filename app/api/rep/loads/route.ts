import { NextRequest } from "next/server";
import { repAuth, isFactory } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { loadsAutoNow, repCancelLoad, repCreateLoad, repEditLoad, repLoads, vanLoadNow } from "@/lib/van-loads";
import { vanMoves } from "@/lib/van-moves";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // 🌙 التسجيل على طول في ERPNext - posting straight to ERPNext

// 🏭 المصنع ملوش عربية ولا تاب تحميل - the factory has no van and no load tab
const NO_TRUCK = () => repJson({ error: "المصنع ملوش عربية تتحمّل" }, 403);

// 🌙 من 4 العصر لـ 12 بالليل الطلب الجديد بيتسجل في ERPNext على طول (repCreateLoad) - from 4 PM until midnight a new request is posted at once
// 🚚 طلبات التحميل بتاعة المندوب (غير كده): Neon بس (ERPNext مبيتلمسش ورصيد العربية مبيتغيرش لحد ما الإدارة تعتمد)
// GET = طلباته (المستنية + آخر 14 يوم) + حمولة العربية دلوقتي، POST = طلب جديد، PUT = تعديل (وهو مستني بس)، DELETE = إلغاء (وهو مستني بس)
// The rep's load requests: Neon only (ERPNext untouched; the van stock changes only once the dashboard approves)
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
    return repJson({ loads, van, auto: loadsAutoNow() });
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
async function putHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return NO_TRUCK();
  try {
    return repJson({ load: await repEditLoad(rep, await request.json()) });
  } catch (e) {
    return repErrorResponse(e, "load edit");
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
export const PUT = logged(putHandler);
export const DELETE = logged(deleteHandler);
