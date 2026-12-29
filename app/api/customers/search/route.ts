import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerRows } from "@/lib/customers";
import { normalizeArabic } from "@/lib/arabic";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// البحث عن عملاء في ERPNext — GET /api/customers/search?q=اسم&route=repId
// Search for customers in ERPNext
// Returns: { customers: { id, name, mobile, area, address, repId, repName }[] }
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;

  try {
    const query = request.nextUrl.searchParams.get("q") || "";
    const routeId = request.nextUrl.searchParams.get("route") || "";
    const limit = Math.min(Number(request.nextUrl.searchParams.get("limit")) || 50, 200);

    if (!query.trim()) {
      return NextResponse.json({ customers: [] }, { headers: NO_STORE });
    }

    const { rows, data } = await customerRows();
    const normalizedQuery = normalizeArabic(query.toLowerCase());

    // فلترة العملاء - filter customers
    let filtered = rows.filter((r) => {
      const nameMatch = normalizeArabic(r.name.toLowerCase()).includes(normalizedQuery);
      const mobileMatch = r.mobile && r.mobile.includes(query);
      const areaMatch = r.area && normalizeArabic(r.area.toLowerCase()).includes(normalizedQuery);
      return nameMatch || mobileMatch || areaMatch;
    });

    // لو routeId معين، فلترة حسب المندوب - if routeId is specified, filter by rep
    if (routeId) {
      filtered = filtered.filter((r) => r.repId === routeId);
    }

    // الترتيب: الأولوية للاسم، ثم الموبايل، ثم المنطقة - sort: name first, then mobile, then area
    filtered.sort((a, b) => {
      const aName = normalizeArabic(a.name.toLowerCase());
      const bName = normalizeArabic(b.name.toLowerCase());
      const aMatch = aName.includes(normalizedQuery) ? 0 : 1;
      const bMatch = bName.includes(normalizedQuery) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return aName.localeCompare(bName, "ar");
    });

    // الحد الأقصى - limit
    filtered = filtered.slice(0, limit);

    const customers = filtered.map((r) => ({
      id: r.id,
      name: r.name,
      mobile: r.mobile,
      area: r.area,
      address: r.address,
      repId: r.repId,
      repName: r.repId ? data.routes.find((rt) => rt.repId === r.repId)?.name : null,
    }));

    return NextResponse.json({ customers }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[customers] search failed:", message);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}
