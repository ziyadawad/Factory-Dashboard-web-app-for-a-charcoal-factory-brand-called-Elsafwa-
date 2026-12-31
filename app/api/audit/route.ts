import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { manages, sectionOn, seesControl } from "@/lib/access";
import { peopleInLog } from "@/lib/control-users";
import { logOperation, operationById, docsIn } from "@/lib/ops-log";
import { timeline } from "@/lib/ops-timeline";
import { withErpTimeout } from "@/lib/erp";
import { adminCancel, AdminError, cancelPreview, deleteAppRecord, deleteLogRow } from "@/lib/audit-admin";
import { ErpWriteBlocked } from "@/lib/erp";
import { clientIp } from "@/lib/login-limit";
import { cairoToday } from "@/lib/cairo-day";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🛡️ سجل العمليات: القراية لأصحاب صفحة «إدارة المصنع»، والكتابة للأدمن بس (الـ middleware كمان بيرفض) - reading: page 9's viewers; writing: the admin only (the middleware refuses too)
function adminOnly(request: NextRequest): { error: NextResponse } | { admin: string } {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer || !manages(viewer, "control.log")) return { error: NextResponse.json({ error: "🔒 مشاهدة بس" }, { status: viewer ? 403 : 401, headers: NO_STORE }) };
  return { admin: viewer.name };
}
function viewersOnly(request: NextRequest): NextResponse | null {
  const viewer = viewerOf(request);
  if (!shareScopeOf(request) && viewer && seesControl(viewer) && sectionOn(viewer, "control.log")) return null;
  return NextResponse.json({ error: "🔒 مش مسموح" }, { status: viewer ? 403 : 401, headers: NO_STORE });
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&fresh=1] - الخط الزمني كله + المراجعة (الفلترة في الصفحة) - the whole timeline + the
// reconciliation (the page filters)
export async function GET(request: NextRequest) {
  await syncWrites();
  const refused = viewersOnly(request);
  if (refused) return refused;
  const p = request.nextUrl.searchParams;
  const today = cairoToday();
  const from = DAY.test(p.get("from") ?? "") ? p.get("from")! : today;
  const to = DAY.test(p.get("to") ?? "") ? p.get("to")! : today;
  try {
    const [data, people] = await Promise.all([withErpTimeout(20_000, () => timeline(from, to < from ? from : to, p.get("fresh") === "1")), peopleInLog().catch(() => undefined)]);
    return NextResponse.json({ ...data, people }, { headers: NO_STORE });
  } catch (error) {
    console.error("[audit] list failed:", error);
    return NextResponse.json({ error: "مش قادر أقرا السجل دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { action: "preview", doctype, name } | { action: "cancel", doctype, name, confirm: "تأكيد", row? } | { action: "delete", row }
export async function POST(request: NextRequest) {
  const gate = adminOnly(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
  }
  const action = String(body.action ?? "");
  const doctype = String(body.doctype ?? "");
  const name = String(body.name ?? "");
  const base = { actor: gate.admin, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/audit", ip: clientIp(request) };
  try {
    if (action === "preview") return NextResponse.json({ preview: await cancelPreview(doctype, name) }, { headers: NO_STORE });
    if (action === "cancel") {
      const reason = String(body.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      try {
        const preview = await adminCancel(doctype, name, body.confirm);
        await logOperation({ ...base, action: "admin_cancel", status: "ok", http: 200, summary: `إلغاء ${doctype} ${name}${body.row ? ` (من سطر #${body.row})` : ""}${reason ? ` — السبب: ${reason}` : ""}`, amount: preview.amount, docs: [{ doctype, name }, ...docsIn(preview.invoices)], before: { docstatus: 1 }, after: { docstatus: 2 }, request: { doctype, name, row: body.row ?? null } });
        return NextResponse.json({ ok: true, preview }, { headers: NO_STORE });
      } catch (error) {
        await logOperation({ ...base, action: "admin_cancel", status: "failed", http: error instanceof AdminError ? error.status : 500, summary: `إلغاء ${doctype} ${name} فشل: ${error instanceof Error ? error.message.slice(0, 200) : ""}`, docs: name ? [{ doctype, name }] : [], request: { doctype, name } });
        throw error;
      }
    }
    if (action === "delete") {
      const row = await operationById(Number(body.row));
      if (!row) throw new AdminError("السطر ده مش موجود", 404);
      const done = row.target ? await deleteAppRecord(row.target, gate.admin) : await deleteLogRow(row);
      // نسخة من اللي اتمسح بتفضل في السطر ده - a copy of what was deleted stays in this log line
      await logOperation({ ...base, action: "admin_delete", status: "ok", http: 200, summary: done.summary, request: { row: row.id, deleted: done.snapshot } });
      return NextResponse.json({ ok: true, summary: done.summary }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
  } catch (error) {
    if (error instanceof AdminError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: error.message }, { status: 403, headers: NO_STORE });
    console.error("[audit] action failed:", error);
    return NextResponse.json({ error: `ERPNext: ${error instanceof Error ? error.message.slice(0, 200) : "خطأ"}` }, { status: 502, headers: NO_STORE });
  }
}
