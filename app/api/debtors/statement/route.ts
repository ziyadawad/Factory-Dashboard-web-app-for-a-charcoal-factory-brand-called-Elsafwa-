import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE, xlsxResponse } from "@/lib/api-auth";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { debtorStatement } from "@/lib/debtor-ledger";
import { withErpTimeout } from "@/lib/erp";
import { shareScopeOf } from "@/lib/share";
import { statementWorkbook } from "@/lib/statement-excel";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 📄 كشف حساب مدين (قراية بس) - a debtor's statement (read only). GET ?party=…&from=&to=[&format=xlsx]
export async function GET(request: NextRequest) {
  await syncWrites();
  if (shareScopeOf(request)) return NextResponse.json({ error: "من الدخول الرئيسي بس" }, { status: 403, headers: NO_STORE });
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  const party = q.get("party")?.trim() ?? "";
  const from = q.get("from") || null;
  const to = q.get("to") || null;
  if (!party || party.length > 140 || (from && !isDay(from)) || (to && !isDay(to)) || (from && from > (to ?? cairoToday()))) return NextResponse.json({ error: "الفترة أو الاسم غلط" }, { status: 400, headers: NO_STORE });
  try {
    const statement = await withErpTimeout(20_000, () => debtorStatement(party, from, to));
    if (!statement) return NextResponse.json({ error: "المدين ده ملوش حركات" }, { status: 404, headers: NO_STORE });
    if (q.get("format") === "xlsx") {
      const { buffer, fileName } = await statementWorkbook(statement, false);
      return xlsxResponse(buffer, fileName);
    }
    return NextResponse.json(statement, { headers: NO_STORE });
  } catch (error) {
    console.error("[debtors] statement failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
