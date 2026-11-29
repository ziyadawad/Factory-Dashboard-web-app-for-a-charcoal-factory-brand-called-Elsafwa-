import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { sheetCoverage } from "@/lib/sheet-coverage";
import { customerStore } from "@/lib/customer-store";
import { logAction } from "@/lib/review-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📊 مطابقة الشيت: GET /api/customers/sheet-coverage - كل عملاء شيتات المناديب لكل خط (مربوطين / لأ / الناقص في ERPNext)
// «📄 خد الشيت» بيكتب عن طريق POST /api/customers/basket { action: "draft" } (نفس التعديل العادي، على ERPNext على طول)
// Sheet coverage per route (linked / not / what ERPNext is missing); "take the sheet" writes through the normal draft action
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await sheetCoverage(), { headers: NO_STORE });
  } catch (error) {
    console.error("[customers] sheet coverage failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "failed" }, { status: 502, headers: NO_STORE });
  }
}

// «✓ سيب السيستم»: { customerId, field, sheet, erp, route, by } - ERPNext بيفضل زي ما هو والخانة بتتعد قرارك
// Keep the system value: ERPNext stays as it is and the field counts as your decision
export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 503, headers: NO_STORE });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const id = str(body.customerId, 200);
  const field = str(body.field, 20);
  if (!id || !["mobile", "area", "address", "governorate"].includes(field)) return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const by = str(body.by, 60);
  await store.keepSystemValue(id, field, str(body.sheet, 200), str(body.erp, 200), str(body.route, 60), by);
  const FIELD: Record<string, string> = { mobile: "الموبايل", area: "المنطقة", address: "العنوان", governorate: "المحافظة" };
  await logAction(store, [id], "🖥️ سيب السيستم (مطابقة الشيت)", `${FIELD[field]}: ${str(body.erp, 200) || "—"} (الشيت: ${str(body.sheet, 200)})`, by);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
