import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { logOperation } from "@/lib/ops-log";
import { ErpWriteBlocked } from "@/lib/erp";
import { clientIp } from "@/lib/login-limit";
import { MoveError, movePreview, moveOperation, resolveTarget } from "@/lib/date-move";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📅 تغيير تاريخ عملية: للأدمن بس (إلغاء + amend في ERPNext؛ الـ middleware كمان بيرفض)، مش في تطبيق المناديب
// A date move: admin only (cancel + amend in ERPNext; the middleware refuses too), never in the reps' app
// POST { action: "preview", kind+id | kind:"invoice"+name | doctype+name, date }
//      { action: "apply", …same, date, reason, confirm: "تأكيد", crossMonth?: true }
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer?.admin) return NextResponse.json({ error: "للأدمن بس" }, { status: viewer ? 403 : 401, headers: NO_STORE });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
  }
  const action = String(body.action ?? "");
  const date = String(body.date ?? "");
  const base = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/audit/move", ip: clientIp(request) };
  try {
    const target = await resolveTarget(body);
    if (action === "preview") return NextResponse.json({ preview: await movePreview(target, date) }, { headers: NO_STORE });
    if (action !== "apply") return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    if (body.confirm !== "تأكيد") throw new MoveError('اكتب "تأكيد" الأول');
    const reason = typeof body.reason === "string" ? body.reason.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    if (!reason) throw new MoveError("اكتب سبب النقل");
    let result;
    try {
      result = await moveOperation(target, date, reason, body.crossMonth === true);
    } catch (error) {
      await logOperation({ ...base, action: "date_move", status: "failed", http: error instanceof MoveError ? error.status : 500, summary: `📅 تغيير تاريخ اترفض: ${error instanceof Error ? error.message.slice(0, 300) : ""}`, request: { target, date, reason } });
      throw error;
    }
    const p = result.preview;
    await logOperation({
      ...base,
      action: "date_move",
      status: result.ok ? "ok" : "failed",
      http: result.ok ? 200 : 502,
      summary: `📅 ${p.title}: من ${p.oldDate} لـ ${p.newDate} — ${reason}${result.error ? ` · ⚠️ ${result.error.slice(0, 300)}` : ""}`,
      amount: p.docs.reduce((s, d) => Math.max(s, d.amount), 0) || null,
      invoice: p.kind === "invoice" ? (result.moved.find((m) => m.doctype === "Sales Invoice")?.new ?? null) : null,
      docs: [...p.docs.map((d) => ({ doctype: d.doctype, name: d.name })), ...[...result.moved, ...result.recovered].map((m) => ({ doctype: m.doctype, name: m.new }))],
      before: { date: p.oldDate, docs: p.docs.map((d) => d.name), customerBalance: result.customer?.before ?? null },
      after: { date: result.moved.length ? p.newDate : p.oldDate, docs: [...result.moved, ...result.recovered].map((m) => m.new), customerBalance: result.customer?.after ?? null },
      request: { target, date, reason, crossMonth: body.crossMonth === true, moved: result.moved, recovered: result.recovered },
    });
    return NextResponse.json({ result }, { status: result.ok ? 200 : 502, headers: NO_STORE });
  } catch (error) {
    if (error instanceof MoveError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: error.message }, { status: 403, headers: NO_STORE });
    console.error("[date-move] failed:", error);
    return NextResponse.json({ error: `ERPNext: ${error instanceof Error ? error.message.slice(0, 300) : "خطأ"}` }, { status: 502, headers: NO_STORE });
  }
}
