import { NextRequest } from "next/server";
import { dashboardAuthError } from "@/lib/api-auth";
import { photoResponse } from "@/lib/control-photo";

export const dynamic = "force-dynamic";

// 🖼️ ?u=<username | rep:id>&v=<version>: أي مستخدم داخل - any signed-in user
export async function GET(request: NextRequest) {
  return dashboardAuthError(request) ?? photoResponse(request.nextUrl.searchParams.get("u") ?? "");
}
