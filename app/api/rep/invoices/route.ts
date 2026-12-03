import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repInvoices } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";

// 🔎 فواتيري القديمة: ?from=&to=&q= (اسم العميل أو رقم الفاتورة) - my older invoices (customer name or invoice number)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const p = request.nextUrl.searchParams;
  try {
    return repJson({ invoices: await repInvoices(rep, p.get("from"), p.get("to"), p.get("q")) });
  } catch (e) {
    return repErrorResponse(e, "invoices");
  }
}
