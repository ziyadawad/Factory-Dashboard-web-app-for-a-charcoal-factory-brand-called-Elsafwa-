import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { requestEdit } from "@/lib/rep-sales";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// ✏️ طلب تعديل فاتورة متسجلة (الحسابات هي اللي بتعدل في ERPNext): { name, note } - an edit request (accounts edit in ERPNext)
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as { name?: unknown; note?: unknown };
    if (typeof body.name !== "string" || !body.name) return repJson({ error: "name is required" }, 400);
    await requestEdit(rep, body.name, body.note);
    return repJson({ ok: true });
  } catch (e) {
    return repErrorResponse(e, "edit request");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
