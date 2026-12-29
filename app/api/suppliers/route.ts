import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, salaryAuthError } from "@/lib/api-auth";
import { suppliersData } from "@/lib/suppliers";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
// قراية كل فواتير الموردين ممكن تاخد وقت (3 محاولات × 8 ثواني) - reading every supplier invoice can take a while (3 tries x 8 s)
export const maxDuration = 60;

// صفحة الموردين (للداشبورد بعد الدخول بس) - the suppliers page (dashboard login only)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = salaryAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await suppliersData(), { headers: NO_STORE });
  } catch (error) {
    console.error("[suppliers] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد" }, { status: 502, headers: NO_STORE });
  }
}
