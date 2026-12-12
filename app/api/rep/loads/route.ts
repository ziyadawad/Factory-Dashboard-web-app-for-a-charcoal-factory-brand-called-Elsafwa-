import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repCancelLoad, repCreateLoad, repEditLoad, repLoads, vanLoadNow } from "@/lib/van-loads";

export const dynamic = "force-dynamic";

// 🚚 طلبات التحميل بتاعة المندوب: Neon بس (ERPNext مبيتلمسش ورصيد العربية مبيتغيرش لحد ما الإدارة تعتمد)
// GET = طلباته (المستنية + آخر 14 يوم) + حمولة العربية دلوقتي، POST = طلب جديد، PUT = تعديل (وهو مستني بس)، DELETE = إلغاء (وهو مستني بس)
// The rep's load requests: Neon only (ERPNext untouched; the van stock changes only once the dashboard approves)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    // الطلبات + حمولة العربية دلوقتي (من ERPNext، قراية بس) - the requests + the current van load (ERPNext, read-only)
    const [loads, van] = await Promise.all([repLoads(rep), vanLoadNow(rep).catch(() => null)]);
    return repJson({ loads, van });
  } catch (e) {
    return repErrorResponse(e, "loads");
  }
}
export async function POST(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson({ load: await repCreateLoad(rep, await request.json()) });
  } catch (e) {
    return repErrorResponse(e, "load request");
  }
}
export async function PUT(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson({ load: await repEditLoad(rep, await request.json()) });
  } catch (e) {
    return repErrorResponse(e, "load edit");
  }
}
export async function DELETE(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as { id?: unknown };
    return repJson({ load: await repCancelLoad(rep, body.id) });
  } catch (e) {
    return repErrorResponse(e, "load cancel");
  }
}
