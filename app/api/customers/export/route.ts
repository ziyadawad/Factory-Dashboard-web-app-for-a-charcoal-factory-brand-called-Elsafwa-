import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE, xlsxResponse } from "@/lib/api-auth";
import { customersWorkbook } from "@/lib/customer-export";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// كشف العملاء Excel بالفلتر والترتيب اللي على الشاشة - the customers sheet with the on-screen filter and order
// POST /api/customers/export  { ids?: string[] }  (من غير ids = كل العملاء - no ids = every customer)
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  let ids: string[] | null = null;
  try {
    const body = (await request.json()) as { ids?: unknown };
    if (Array.isArray(body.ids)) ids = body.ids.filter((x): x is string => typeof x === "string");
  } catch {}
  try {
    const { buffer, fileName } = await customersWorkbook(ids);
    return xlsxResponse(buffer, fileName);
  } catch (error) {
    console.error("[erp] customers export failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "export failed" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
