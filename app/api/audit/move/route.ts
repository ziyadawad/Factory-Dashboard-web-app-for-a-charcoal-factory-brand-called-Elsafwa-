import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { logOperation } from "@/lib/ops-log";
import { ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { clientIp } from "@/lib/login-limit";
import { healMoves, MoveError, movePreview, moveOperation, resolveTarget } from "@/lib/date-move";
import { canMoveDates } from "@/lib/access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📅 تغيير تاريخ عملية: أي حد عنده صفحة مبيعات المناديب (إلغاء + amend في ERPNext؛ الـ middleware كمان بيفحص)، مش لينك
// مشاركة ولا تطبيق المناديب. بيتسجل في سجل العمليات (مين، من يوم لـ يوم)
// A date move: anyone with the reps' sales page (cancel + amend in ERPNext; the middleware checks too), never a share
// link or the reps' app. Logged (who, old day → new day)
// POST { action: "preview", kind+id | kind:"invoice"+name | doctype+name, date }
//      { action: "apply", …same, date, crossMonth?: true }
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer || !(viewer.admin || canMoveDates(viewer))) return NextResponse.json({ error: "📅 تغيير التاريخ لمستخدمين مبيعات المناديب بس" }, { status: viewer ? 403 : 401, headers: NO_STORE });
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
    // ↩️ حاجة وقفت في النص قبل كده بترجع الأول - anything left half-way is put back first
    const healed = await withErpTimeout(15_000, healMoves);
    if (healed.length) await logOperation({ ...base, actor: "system", action: "date_move", status: "ok", http: 200, summary: `↩️ رجع لوحده بعد تغيير وقف في النص: ${healed.join("، ")}` });
    const target = await withErpTimeout(15_000, () => resolveTarget(body));
    if (action === "preview") return NextResponse.json({ preview: await withErpTimeout(15_000, () => movePreview(target, date)) }, { headers: NO_STORE });
    if (action !== "apply") return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    // السبب اختياري (الزرار بيقول مين ومن يوم لـ يوم) - the reason is optional (the log says who and from → to)
    const reason = (typeof body.reason === "string" ? body.reason.replace(/\s+/g, " ").trim().slice(0, 200) : "") || `بواسطة ${viewer.name}`;
    let result;
    try {
      result = await withErpTimeout(15_000, () => moveOperation(target, date, reason, body.crossMonth === true));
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
    if (error instanceof MoveError) return NextResponse.json({ error: error.message, crossMonth: error.crossMonth || undefined }, { status: error.status, headers: NO_STORE });
    if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: error.message }, { status: 403, headers: NO_STORE });
    console.error("[date-move] failed:", error);
    return NextResponse.json({ error: arabicErpError(error) }, { status: 502, headers: NO_STORE });
  }
}
