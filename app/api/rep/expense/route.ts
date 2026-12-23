import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { createExpense, expensesEnabled, repExpenseReceipt, repExpenses } from "@/lib/rep-expenses";
import { accountBalances, treasuryAccounts } from "@/lib/rep-treasury";
import { withErpTimeout } from "@/lib/erp";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💸 مصروفات المندوب: ?balance=1 = خزنته دلوقتي، ?id= = إيصال واحد، ?month=YYYY-MM = شهر (من غيره النهارده)
// The rep's expenses: ?balance=1 = his box now, ?id= = one receipt, ?month= = a month (else today)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const q = request.nextUrl.searchParams;
    if (q.has("balance")) {
      const box = await withErpTimeout(15_000, async () => {
        const mine = (await treasuryAccounts()).reps.find((r) => r.repId === rep.id);
        if (!mine?.account) return { account: null, balance: null, problem: mine?.problem ?? "ملكش خزنة", enabled: expensesEnabled() };
        return { account: mine.account, balance: (await accountBalances([mine.account])).get(mine.account) ?? 0, problem: null, enabled: expensesEnabled() };
      });
      return repJson(box);
    }
    if (q.has("id")) {
      const id = Number(q.get("id"));
      if (!Number.isInteger(id)) return repJson({ error: "id is required" }, 400);
      return repJson({ receipt: await withErpTimeout(15_000, () => repExpenseReceipt(rep, id)) });
    }
    return repJson(await withErpTimeout(15_000, () => repExpenses(rep, q.get("month"))));
  } catch (e) {
    return repErrorResponse(e, "expenses");
  }
}

// 💸 صرف جديد: { uuid, type, amount, reason, photo? } — نقدي بس من خزنة المندوب؛ نفس الـ uuid = نفس الصرف
// A new expense: cash only from the rep's own box; the same uuid = the same expense
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    return repJson(await withErpTimeout(15_000, () => createExpense(rep, body)));
  } catch (e) {
    return repErrorResponse(e, "expense");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
