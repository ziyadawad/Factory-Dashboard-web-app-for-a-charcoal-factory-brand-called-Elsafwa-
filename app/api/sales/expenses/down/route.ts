import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { actorName, viewerOf } from "@/lib/viewer";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { pendingExpenses, postExpensesDown } from "@/lib/rep-expenses";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 💸 تنزيل صرف المندوب (من شاشة «⬆️ توريد»): GET ?rep= = الصرف اللي لسه ما اتنزلش. POST { rep, ids } = لكل صرف قيد جديد مدين
// المصروف / دائن الخزينة الرئيسية بتاريخ الصرف. نفس صلاحية التوريد (مستخدمين "ALL"، مش لينك ولا تطبيق المناديب)، وبيتسجل
// Posting a rep's expenses (from the deposit sheet): GET ?rep= = the pending ones. POST { rep, ids } = per expense a NEW JE
// debit the expense / credit the main treasury on the expense date. The deposit's permission ("ALL" users, no link, no rep app); logged
function denied(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const auth = dashboardAuthError(request);
  if (auth) return auth;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !viewer.all) return NextResponse.json({ error: "🔒 تنزيل الصرف لمستخدمين الخزنة بس" }, { status: 403, headers: NO_STORE });
  return null;
}

export async function GET(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  try {
    return NextResponse.json(await pendingExpenses(request.nextUrl.searchParams.get("rep") ?? ""), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

async function postHandler(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  const by = actorName(request);
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const out = await withErpTimeout(55_000, () => postExpensesDown(body, by));
    const total = out.posted.reduce((s, e) => s + e.amount, 0);
    const edit = {
      summary: `💸 تنزيل صرف ${out.posted[0]?.repName ?? String(body.rep ?? "")}: ${out.posted.map((e) => `${e.receiptNo} ${e.typeLabel} ${e.amount.toLocaleString("en-US")}`).join("، ") || "—"}${out.failed.length ? ` · ⚠️ ${out.failed.map((f) => `${f.receiptNo}: ${f.error}`).join("، ")}` : ""}`,
      amount: total || null,
      status: out.posted.length ? "ok" : "failed",
    };
    return NextResponse.json({ ...out, edit, ok: out.failed.length === 0 }, { status: out.posted.length || !out.failed.length ? 200 : 409, headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[expenses] down failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
