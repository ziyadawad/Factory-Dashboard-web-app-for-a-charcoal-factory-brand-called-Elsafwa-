import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { importZip } from "@/lib/customer-drafts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// "⬇️ ملف الرفع لـ ERPNext": zip فيه Territory / Customer / Address CSV + README-ar.txt بترتيب الرفع - محمي بكوكي الدخول
// "⬇️ ملف الرفع لـ ERPNext": a zip with the Territory / Customer / Address CSVs + README-ar.txt in import order
// GET /api/customers/drafts
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 503, headers: NO_STORE });
  try {
    const drafts = await store.drafts();
    if (drafts.length === 0) return NextResponse.json({ error: "مفيش تعديلات مستنية الرفع" }, { status: 404, headers: NO_STORE });
    const { buffer, fileName } = await importZip(drafts);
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
