import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repCustomerList, repCustomerSheet } from "@/lib/rep-customers";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 👥 عملائي بالتفاصيل (قراية بس): من غير id = قايمة خطه كلها، ?month= = قوايم مربعات البروفايل لشهر، ?id= = تفاصيل عميل واحد من خطه
// My customers in detail (read only): no id = his whole route list, ?id= = one route customer's details
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const id = request.nextUrl.searchParams.get("id");
    return repJson(id ? { sheet: await repCustomerSheet(rep, id) } : await repCustomerList(rep, request.nextUrl.searchParams.get("month")));
  } catch (e) {
    return repErrorResponse(e, "customers");
  }
}
