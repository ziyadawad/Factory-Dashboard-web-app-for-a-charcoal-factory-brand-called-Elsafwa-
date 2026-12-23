import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { requestCancel } from "@/lib/rep-sales";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// طلب إلغاء فاتورة: بيتحفظ في قاعدة بياناتنا بس (مفيش كتابة في ERPNext)، والحسابات بتلغي بنفسها: { name, reason? }
// A cancel request: stored in our database only (nothing written to ERPNext); accounts cancel themselves
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as { name?: unknown; reason?: unknown };
    if (typeof body.name !== "string" || !body.name) return repJson({ error: "name is required" }, 400);
    const status = await requestCancel(rep, body.name, body.reason);
    return repJson({ ok: true, status });
  } catch (e) {
    return repErrorResponse(e, "cancel request");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
