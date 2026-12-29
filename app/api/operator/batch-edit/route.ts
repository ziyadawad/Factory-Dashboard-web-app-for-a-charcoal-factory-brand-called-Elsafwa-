import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp } from "@/lib/login-limit";
import { operatorAuthError } from "@/lib/operator-auth";
import { OperatorError } from "@/lib/operator";
import { batchEditHistory, saveBatchEdit } from "@/lib/batch-edit";
import { OperatorBatchEditRequest } from "@/lib/types";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET ?batchId=…&ids=a,b,c → سجل تعديلات الطرحة - the batch's edit history
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = operatorAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const batchId = (params.get("batchId") ?? "").slice(0, 140);
  const ids = (params.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
  try {
    const history = await batchEditHistory(batchId, ids);
    return NextResponse.json({ history: history ?? [], logAvailable: history !== null }, { headers: NO_STORE });
  } catch (error) {
    console.error("[batch-edit] history failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ history: [], logAvailable: false }, { headers: NO_STORE });
  }
}

// POST تعديل طرحة (على نفس سجلات Kiln Exit في ERPNext) - edit a batch (on the same Kiln Exit records in ERPNext)
async function postHandler(request: NextRequest) {
  const denied = operatorAuthError(request);
  if (denied) return denied;
  let body: OperatorBatchEditRequest;
  try {
    const raw = (await request.json()) as Partial<OperatorBatchEditRequest>;
    const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    body = {
      ids: Array.isArray(raw.ids) ? raw.ids.map((x) => String(x).slice(0, 140)) : [],
      batchId: String(raw.batchId ?? "").slice(0, 140),
      kiln: String(raw.kiln ?? ""),
      room: String(raw.room ?? ""),
      type: String(raw.type ?? ""),
      date: String(raw.date ?? ""),
      time: String(raw.time ?? ""),
      size: Number(raw.size),
      by: String(raw.by ?? ""),
      trolleys: (Array.isArray(raw.trolleys) ? raw.trolleys : []).slice(0, 12).map((t) => ({
        id: t?.id ? String(t.id).slice(0, 140) : null,
        trolley: String(t?.trolley ?? "").trim().slice(0, 10),
        grossKg: n(t?.grossKg),
        tareKg: n(t?.tareKg),
        netKg: n(t?.netKg),
        removed: t?.removed === true,
      })),
    };
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  try {
    return NextResponse.json({ ok: true, ...(await saveBatchEdit(body, clientIp(request))) }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof OperatorError) return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status, headers: NO_STORE });
    console.error("[batch-edit] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "الحفظ فشل — جرب تاني" }, { status: 500, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
