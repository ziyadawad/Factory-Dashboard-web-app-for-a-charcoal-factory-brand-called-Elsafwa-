import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { createCollection, repCollectionReceipt, repCollections } from "@/lib/rep-sales";
import { withErpTimeout } from "@/lib/erp";
import type { RepCollectionRequest } from "@/lib/rep-types";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 💵 تحصيلات المندوب النهارده (GET)، أو إيصال واحد للطباعة تاني (?id=) - today's collections, or one receipt to reprint
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const id = Number(request.nextUrl.searchParams.get("id"));
    if (request.nextUrl.searchParams.has("id")) {
      if (!Number.isInteger(id)) return repJson({ error: "id is required" }, 400);
      return repJson({ receipt: await repCollectionReceipt(rep, id) });
    }
    // 📜 تحصيلاتي: شهر كامل (?month=YYYY-MM)، من غيره النهارده - my collections: a whole month, else today
    return repJson(await repCollections(rep, request.nextUrl.searchParams.get("month")));
  } catch (e) {
    return repErrorResponse(e, "collections");
  }
}

// 💵 تحصيل جديد: { uuid, customer, amount, payments, note? } — السيرفر بيشيك المديونية والحساب، ونفس الـ uuid = نفس التحصيل
// A new collection: the server checks the debt and the account; the same uuid = the same collection
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Partial<RepCollectionRequest>;
    return repJson(await withErpTimeout(15_000, () => createCollection(rep, body)));
  } catch (e) {
    return repErrorResponse(e, "collection");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
