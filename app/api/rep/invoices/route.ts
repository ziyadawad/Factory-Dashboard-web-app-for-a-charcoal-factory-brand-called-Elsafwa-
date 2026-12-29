import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repInvoices, repMonth } from "@/lib/rep-sales";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// 🔎 فواتيري القديمة: ?from=&to=&q= (اسم العميل أو رقم الفاتورة) - my older invoices (customer name or invoice number)
// 📅 فواتير الشهر: ?month=YYYY-MM (كل فواتير الشهر بالباكتات وتقسيم الدفع + الإجماليات) - this month's invoices + totals
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const p = request.nextUrl.searchParams;
  try {
    if (p.has("month")) return repJson(await repMonth(rep, p.get("month")));
    return repJson({ invoices: await repInvoices(rep, p.get("from"), p.get("to"), p.get("q")) });
  } catch (e) {
    return repErrorResponse(e, "invoices");
  }
}
