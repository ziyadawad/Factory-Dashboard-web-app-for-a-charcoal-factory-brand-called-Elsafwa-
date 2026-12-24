import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { amendPreview, applyAmend, type AmendRequest } from "@/lib/invoice-amend";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ✏️ تعديل فاتورة المندوب (فواتيره هو جوه مهلة التعديل، من غير تغيير تاريخ): { action: "preview" | "apply", ... }
// A rep's invoice edit (own invoices within the edit window, no date change)
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json().catch(() => ({}))) as AmendRequest & { action?: unknown };
    const actor = { rep, by: rep.name };
    const req = { ...body, date: null };
    if (body.action === "preview") return repJson({ preview: await withErpTimeout(25_000, () => amendPreview(req, actor)) });
    if (body.action !== "apply") throw new RepError("طلب غلط");
    const out = await withErpTimeout(25_000, () => applyAmend(req, actor));
    return repJson(out); // النتيجة فيها الخطأ لو حصل (ok / error) - the result carries the error if any
  } catch (e) {
    return repErrorResponse(e, "invoice amend");
  }
}
export const POST = logged(postHandler);
