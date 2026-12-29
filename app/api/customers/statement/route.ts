import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE, xlsxResponse } from "@/lib/api-auth";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { customerOfInvoice, customerStatement } from "@/lib/customer-statement";
import { statementWorkbook } from "@/lib/statement-excel";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📄 كشف حساب عميل (قراية بس، لايف من ERPNext). from فاضي = من أول حركة - a customer's statement (read only, live); no from = since the first entry
// GET /api/customers/statement?id=<customer> | ?invoice=<one of his invoices>  &from=YYYY-MM-DD&to=YYYY-MM-DD[&format=xlsx&items=1]
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const q = request.nextUrl.searchParams;
  const from = q.get("from") || null;
  const to = q.get("to") || null;
  const invoice = q.get("invoice") ?? "";
  if ((from && !isDay(from)) || (to && !isDay(to)) || (from && from > (to ?? cairoToday())) || (invoice && !/^[A-Za-z0-9-]{3,80}$/.test(invoice)))
    return NextResponse.json({ error: "الفترة أو العميل غلط" }, { status: 400, headers: NO_STORE });
  try {
    const id = q.get("id") || (invoice ? await customerOfInvoice(invoice) : null);
    const statement = id ? await customerStatement(id, from, to) : null;
    if (!statement) return NextResponse.json({ error: "العميل مش موجود في ERPNext" }, { status: 404, headers: NO_STORE });
    if (q.get("format") === "xlsx") {
      const { buffer, fileName } = await statementWorkbook(statement, q.get("items") === "1");
      return xlsxResponse(buffer, fileName);
    }
    return NextResponse.json(statement, { headers: NO_STORE });
  } catch (error) {
    console.error("[erp] customer statement failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد دلوقتي — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
