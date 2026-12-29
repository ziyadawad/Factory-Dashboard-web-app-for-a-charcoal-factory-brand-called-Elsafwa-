import { NextRequest } from "next/server";
import { isFactory, repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { factoryDay } from "@/lib/factory-day";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🏭 الشاشة الرئيسية للمصنع: ?day=YYYY-MM-DD (من غيره النهارده). للمصنع بس - the factory's home: a day's operations. The factory only
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (!isFactory(rep)) return repJson({ error: "الشاشة دي للمصنع بس" }, 403);
  try {
    return repJson(await factoryDay(request.nextUrl.searchParams.get("day")));
  } catch (e) {
    return repErrorResponse(e, "factory day");
  }
}
