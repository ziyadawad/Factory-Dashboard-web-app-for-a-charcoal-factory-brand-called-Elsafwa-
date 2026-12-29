import { NextRequest, NextResponse } from "next/server";
import { can } from "@/lib/access";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { AdminError } from "@/lib/audit-admin";
import { DebtorError, debtorDo, debtorOptions, debtorPreview } from "@/lib/debtor-actions";
import type { DebtorRequest } from "@/lib/debtor-types";
import { erpDocUrl, withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { logged } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
// لازم الصفحة ظاهرة له + صلاحية العملية - the page must be visible to the user, plus the action permission
function refused(request: NextRequest): NextResponse | null {
  if (shareScopeOf(request)) return json({ error: "من الدخول الرئيسي بس" }, 403);
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !viewer.screens.includes("debtors") || !can(viewer, "debtors_edit")) return json({ error: "🔒 مشاهدة بس — التعديل مش من صلاحياتك" }, 403);
  return null;
}
function failed(e: unknown): NextResponse {
  if (e instanceof DebtorError || e instanceof AdminError) return json({ error: e.message }, e.status);
  console.error("[debtors] action failed:", e instanceof Error ? e.message : e);
  return json({ error: arabicErpError(e) }, 502);
}

// القوايم: الخزن / البنوك وحسابات التسوية - the lists: treasuries / banks and settlement accounts
export async function GET(request: NextRequest) {
  await syncWrites();
  const no = refused(request);
  if (no) return no;
  try {
    return json(await withErpTimeout(15_000, debtorOptions));
  } catch (e) {
    return failed(e);
  }
}

// { action: pay | give | edit | cancel | settle, party, preview?: true, … } — المعاينة بتقرا بس - a preview only reads
async function postHandler(request: NextRequest) {
  const no = refused(request);
  if (no) return no;
  const body = (await request.json().catch(() => null)) as DebtorRequest | null;
  if (!body) return json({ error: "الطلب غلط" }, 400);
  try {
    if (body.preview === true) return json(await withErpTimeout(20_000, () => debtorPreview(body)));
    const done = await withErpTimeout(20_000, () => debtorDo(body));
    const doctype = body.doctype === "Payment Entry" ? "Payment Entry" : "Journal Entry";
    return json({
      ok: true,
      balance: done.balance,
      docs: done.docs.map((name) => ({ name, url: erpDocUrl(doctype, name) })),
      edit: { status: "approved", amount: done.amount, summary: done.summary, before: { الرصيد: done.before }, after: { الرصيد: done.balance } },
    });
  } catch (e) {
    return failed(e);
  }
}
// 🛡️ كل عملية بتتسجل في سجل العمليات (المعاينة لأ) - every action is recorded in the operations log (previews are not)
export const POST = logged(postHandler);
