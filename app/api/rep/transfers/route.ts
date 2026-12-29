import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repSubmitTransfer, repTransfers } from "@/lib/rep-sales";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// ⏳ تحويلات المندوب المستنية (GET)، والمندوب بيكتب اللي وصل (POST { id, amount, method, target, ref, time, photo? }).
// مفيش أي كتابة في ERPNext هنا — الإدارة بتأكد من الداشبورد
// The rep's pending transfers (GET), and the rep reports what arrived (POST). Nothing is written to ERPNext here —
// the dashboard confirms
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson({ transfers: await repTransfers(rep) });
  } catch (e) {
    return repErrorResponse(e, "transfers");
  }
}

async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    return repJson({ ok: true, ...(await repSubmitTransfer(rep, body)) });
  } catch (e) {
    return repErrorResponse(e, "transfer submit");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
