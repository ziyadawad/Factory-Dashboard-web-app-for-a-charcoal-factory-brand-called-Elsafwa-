import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { createInvoice, invoiceReceipt } from "@/lib/rep-sales";
import { withErpTimeout } from "@/lib/erp";
import { RepInvoiceRequest } from "@/lib/rep-types";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// فاتورة للطباعة تاني: ?name= - an invoice to reprint
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const name = request.nextUrl.searchParams.get("name");
  if (!name) return repJson({ error: "name is required" }, 400);
  try {
    // إعادة طباعة = "نسخة" - a reprint = "نسخة"
    return repJson({ receipt: { ...(await invoiceReceipt(rep, name)), copy: true } });
  } catch (e) {
    return repErrorResponse(e, "invoice");
  }
}

// حفظ واعتماد فاتورة بيع (+ الدفعة) - create and submit a Sales Invoice (+ the payment)
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as RepInvoiceRequest;
    // كل طلب لـ ERPNext مهلته 15 ثانية - every ERPNext request gets 15 s
    return repJson(await withErpTimeout(15_000, () => createInvoice(rep, body)));
  } catch (e) {
    return repErrorResponse(e, "invoice");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
