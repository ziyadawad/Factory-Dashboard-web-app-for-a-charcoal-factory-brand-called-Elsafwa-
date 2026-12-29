import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { operatorAuthError } from "@/lib/operator-auth";
import { dayExits, todayExits } from "@/lib/operator";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";

// طرحات النهارده (الأحدث الأول)، أو يوم تاني بـ ?date=YYYY-MM-DD (لتعديل الطرحات القديمة)
// Today's exits, newest first, or another day with ?date=YYYY-MM-DD (to edit older batches)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = operatorAuthError(request);
  if (denied) return denied;
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "bad date" }, { status: 400, headers: NO_STORE });
  try {
    return NextResponse.json({ exits: date ? await dayExits(date) : await todayExits() }, { headers: NO_STORE });
  } catch (error) {
    console.error("[operator] today failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext مش بيرد" }, { status: 502, headers: NO_STORE });
  }
}
