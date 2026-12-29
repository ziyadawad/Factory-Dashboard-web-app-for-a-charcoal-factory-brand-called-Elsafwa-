import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { shareScopeOf, viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { RepError } from "@/lib/rep-sales";
import { changePayment, invoicePayments, planChange } from "@/lib/invoice-payments";
import { latestDoc } from "@/lib/erp-amend-safe";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const fail = (e: unknown, what: string) => {
  if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
  console.error(`[invoice-payments] ${what} failed:`, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
};

// 💳 طريقة دفع فاتورة (قراية بس): GET ?name=ACC-SINV-… — صاحب الداشبورد أو لينك مشاركة في نطاقه
// How an invoice was paid (read-only) — the dashboard owner or a share link in scope
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    const data = await withErpTimeout(20_000, () => (async () => {
      const name = request.nextUrl.searchParams.get("name") ?? "";
      const got = await invoicePayments(name);
      if (!got.cancelled) return got;
      // 🔗 اتنقلت / اتعدلت من شاشة تانية: بيبان الرقم الجديد بدل "ملغية" - moved / edited elsewhere: the new number, not "cancelled"
      const live = await latestDoc("Sales Invoice", name);
      return live === name ? got : invoicePayments(live);
    })());
    // لينك المشاركة: من غير الطرق اللي ممكن نغيّر ليها - share links: without the change targets
    return NextResponse.json(shareScopeOf(request) ? { ...data, targets: [] } : data, { headers: NO_STORE });
  } catch (e) {
    return fail(e, "read");
  }
}

// ✏️ تغيير طريقة الدفع (الدخول الرئيسي بس): { action: "preview" | "change", invoice, line, amount, to, target, source?, key }
// preview = اللي هيتسجل بالظبط، change = Payment Entry واحد Internal Transfer (نفس الـ key = نفس التغيير)
// Changing the method (main login only). preview = exactly what will be posted; change = ONE Internal Transfer (same key = same change)
async function postHandler(request: NextRequest) {
  if (shareScopeOf(request)) return NextResponse.json({ error: "تغيير طريقة الدفع من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === "preview") {
      const p = await withErpTimeout(20_000, () => planChange(body));
      return NextResponse.json(
        { preview: { invoice: p.data.invoice, amount: p.amount, fromAccount: p.from.account, fromLabel: p.from.label, toAccount: p.to.account, toLabel: p.to.label, oldLabel: p.line.target ? `${p.line.method} — ${p.line.target}` : p.line.method, remarks: p.remarks } },
        { headers: NO_STORE }
      );
    }
    if (body.action !== "change") throw new RepError("طلب غلط");
    return NextResponse.json(await withErpTimeout(25_000, () => changePayment(body, actorName(request))), { headers: NO_STORE });
  } catch (e) {
    return fail(e, "change");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
