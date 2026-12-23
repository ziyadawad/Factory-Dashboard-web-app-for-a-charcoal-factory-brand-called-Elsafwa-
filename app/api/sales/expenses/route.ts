import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { dashboardExpenseReceipt, dashboardExpenses, expensesSummary } from "@/lib/rep-expenses";
import { RepError } from "@/lib/rep-sales";
import { withErpTimeout } from "@/lib/erp";

export const dynamic = "force-dynamic";

// 💸 مصروفات المناديب للداشبورد (قراية بس): ?rep=&range=today|yesterday|week|month|day (&month= / &day=)؛ ?summary=1 = الشهر +
// النهارده لكل مندوب؛ ?receipt=<id> = الإيصال - the reps' expenses for the dashboard (read only)
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const q = request.nextUrl.searchParams;
    if (q.get("summary")) return NextResponse.json(await withErpTimeout(15_000, () => expensesSummary()), { headers: NO_STORE });
    if (q.get("receipt")) return NextResponse.json({ receipt: await withErpTimeout(15_000, () => dashboardExpenseReceipt(Number(q.get("receipt")))) }, { headers: NO_STORE });
    return NextResponse.json(await withErpTimeout(15_000, () => dashboardExpenses(q.get("rep") || null, q.get("range"), q.get("month"), q.get("day"))), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[expenses] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}
