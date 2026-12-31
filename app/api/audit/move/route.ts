import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { logOperation, type OpInput } from "@/lib/ops-log";
import { ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { clientIp } from "@/lib/login-limit";
import { dmy, healMoves, MoveError, movePreview, moveOperation, resolveTarget, type MoveResult, type MoveTarget } from "@/lib/date-move";
import { batchCheck, checkLoad, dropLoadMove, finishLoadMove, loadJob, loadPlan, moveLoadItem, openLoadJobs, startLoadMove } from "@/lib/load-move";
import type { LoadJob } from "@/lib/load-move-types";
import { isFactory, repById } from "@/lib/rep-auth";
import { canMoveDates, type Viewer } from "@/lib/access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📅 تغيير تاريخ عملية: أي حد عنده صفحة مبيعات المناديب (إلغاء + amend في ERPNext؛ الـ middleware كمان بيفحص)، مش لينك
// مشاركة ولا تطبيق المناديب. بيتسجل في سجل العمليات (مين، من يوم لـ يوم)
// A date move: anyone with the reps' sales page (cancel + amend in ERPNext; the middleware checks too), never a share
// link or the reps' app. Logged (who, old day → new day)
type Base = Pick<OpInput, "actor" | "actorKind" | "source" | "method" | "path" | "ip">;
const logMove = (base: Base, target: MoveTarget, date: string, reason: string, crossMonth: boolean, result: MoveResult) => {
  const p = result.preview;
  return logOperation({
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
    request: { target, date, reason, crossMonth, moved: result.moved, recovered: result.recovered },
  });
};

// 🚚 نقل تحميل عربية ليوم تاني، ومعاه مبيعات وتحصيلات اليوم. 🔒 الأدمن بس - moving a van's load to another day with that day's sales and
// collections. Admins only
async function loadAction(action: string, body: Record<string, unknown>, viewer: Viewer, base: Base, names: (v: unknown) => string[]): Promise<NextResponse> {
  const json = (x: unknown, status = 200) => NextResponse.json(x, { status, headers: NO_STORE });
  if (!viewer.admin) return json({ error: "🔒 تغيير تاريخ التحميل للأدمن بس" }, 403);
  const rep = repById(String(body.rep ?? ""));
  if (!rep || isFactory(rep)) return json({ error: "مندوب مش موجود" }, 404);
  const run = <T,>(work: () => Promise<T>) => withErpTimeout(20_000, work);
  if (action === "load_open") return json({ jobs: await openLoadJobs(rep.id) });
  if (action === "load_plan") return json({ plan: await run(() => loadPlan(rep, body.doc, body.date)) });
  if (action === "load_check") return json({ check: await run(() => checkLoad(rep, body.doc, body.date, names(body.invoices), names(body.payments))) });
  const job = action === "load_start" ? null : await loadJob(body.job);
  if (job && job.repId !== rep.id) return json({ error: "النقل ده مش لنفس المندوب" }, 400);
  if (action === "load_item" && job) {
    const reason = `مع تحميل ${job.doc} — بواسطة ${viewer.name}`;
    const out = await run(() => moveLoadItem(job, body.at, reason));
    if (out.result) await logMove(base, out.result.preview.target, job.date, reason, job.crossOk, out.result);
    return json(out, !out.result || out.result.ok ? 200 : 502);
  }
  const what: Record<string, string> = { load_start: "بدأ نقل", load_finish: "اتنقل", load_drop: "اترجع في نقل" };
  if (!what[action]) return json({ error: "طلب غلط" }, 400);
  const line = (j: LoadJob | null) => (j ? `تحميل ${rep.name} ${j.doc} من ${dmy(j.day)} لـ ${dmy(j.date)}` : `تحميل ${rep.name} ${String(body.doc ?? "")}`);
  try {
    const done = await run(() => (action === "load_start" ? startLoadMove(rep, body, viewer.name) : action === "load_finish" ? finishLoadMove(rep, body.job, viewer.name) : dropLoadMove(rep, body.job)));
    const left = done.items.filter((i) => i.state !== "done").length;
    await logOperation({
      ...base, action: "load_move", status: "ok", http: 200,
      summary: `📅 ${what[action]} ${line(done)}${done.items.length ? ` ومعاه ${done.items.length} عملية${action === "load_finish" && left ? ` (${left} ماتنقلوش)` : ""}` : ""}`,
      docs: [done.doc, done.newDoc, done.bridge].filter((x): x is string => !!x).map((name) => ({ doctype: "Stock Entry", name })),
      before: { date: done.day, doc: done.doc }, after: { date: action === "load_finish" ? done.date : done.day, doc: done.newDoc },
      request: { job: done.id, manualOk: done.manualOk, items: done.items.map((i) => ({ from: i.name ?? i.id, to: i.now ?? null, state: i.state })) },
    });
    return json({ job: done });
  } catch (error) {
    await logOperation({ ...base, action: "load_move", status: "failed", http: error instanceof MoveError ? error.status : 502, summary: `📅 ${line(job)}: اترفض — ${error instanceof MoveError ? error.message.slice(0, 300) : arabicErpError(error)}`, request: { job: job?.id ?? null, date: body.date } });
    throw error;
  }
}

// POST { action: "preview", kind+id | kind:"invoice"+name | doctype+name, date }
//      { action: "apply", …same, date, crossMonth?: true }
//      { action: "batch", invoices, payments, day, date } | { action: "load_plan" | "load_check" | "load_start" | "load_item" | "load_finish" | "load_drop" | "load_open", rep, … }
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
    const names = (v: unknown) => (Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9-]{3,60}$/.test(x)))) : []);
    // ☑️ كذا فاتورة مع بعض: المخزن والخزن يكفوهم كلهم؟ - several invoices together: do the stock and the boxes cover them all?
    if (action === "batch") return NextResponse.json({ check: await withErpTimeout(20_000, () => batchCheck(names(body.invoices), names(body.payments), String(body.day ?? ""), date)) }, { headers: NO_STORE });
    if (action.startsWith("load_")) return await loadAction(action, body, viewer, base, names);
    const target = await withErpTimeout(15_000, () => resolveTarget(body));
    const together = new Set(Array.isArray(body.with) ? body.with.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
    if (action === "preview") return NextResponse.json({ preview: await withErpTimeout(15_000, () => movePreview(target, date, together)) }, { headers: NO_STORE });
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
    await logMove(base, target, date, reason, body.crossMonth === true, result);
    return NextResponse.json({ result }, { status: result.ok ? 200 : 502, headers: NO_STORE });
  } catch (error) {
    if (error instanceof MoveError) return NextResponse.json({ error: error.message, crossMonth: error.crossMonth || undefined }, { status: error.status, headers: NO_STORE });
    if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: error.message }, { status: 403, headers: NO_STORE });
    console.error("[date-move] failed:", error);
    return NextResponse.json({ error: arabicErpError(error) }, { status: 502, headers: NO_STORE });
  }
}
