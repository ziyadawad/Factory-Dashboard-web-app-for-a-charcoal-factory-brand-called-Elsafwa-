import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { importZip, newCustomersOf, routeImportZip } from "@/lib/customer-drafts";
import { dashboardConfig } from "@/config/dashboard.config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// "⬇️ ملف الرفع لـ ERPNext": zip فيه Territory / Customer / Address CSV + README-ar.txt بترتيب الرفع - محمي بكوكي الدخول
// "⬇️ ملف الرفع لـ ERPNext": a zip with the Territory / Customer / Address CSVs + README-ar.txt in import order
// GET /api/customers/drafts[?route=karim]  (route = تعديلات الخط ده بس - that route's edits only)
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 503, headers: NO_STORE });
  try {
    const [drafts, items] = await Promise.all([store.drafts(), store.sheetItems()]);
    const route = request.nextUrl.searchParams.get("route");
    const routeName = dashboardConfig.customers.routes.find((r) => r.repId === route)?.name;
    // + "عميل جديد" من شيتات المناديب - + the "new customer" ones from the reps' sheets
    const out = route && routeName ? await routeImportZip(drafts, route, routeName, items) : await importZip(drafts, newCustomersOf(items));
    if (out.count === 0) return NextResponse.json({ error: "مفيش تعديلات للرفع" }, { status: 404, headers: NO_STORE });
    const { buffer, fileName } = out;
    return new NextResponse(buffer, {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="erpnext-import.zip"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      },
    });
  } catch (error) {
    console.error("[customers] import zip failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "export failed" }, { status: 502, headers: NO_STORE });
  }
}
