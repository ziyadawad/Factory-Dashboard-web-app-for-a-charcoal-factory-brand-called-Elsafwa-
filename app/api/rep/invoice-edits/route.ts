import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { applyEdit, planEdit } from "@/lib/invoice-edits";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// ✏️ المندوب بيعدّل فاتورته (فواتيره هو بس، لحد editDays بعد تاريخها، من غير موافقة): { action: "preview" | "apply", ... }
// A rep edits his own invoice (his only, up to editDays after its date, no approval)
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = { rep, by: rep.name };
    if (body.action === "preview") return repJson({ preview: (await withErpTimeout(25_000, () => planEdit(body, actor))).plan });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    return repJson(await withErpTimeout(40_000, () => applyEdit(body, actor)));
  } catch (e) {
    return repErrorResponse(e, "invoice edit");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
