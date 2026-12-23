import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { DASHBOARD_COOKIE } from "@/lib/session-token";
import { viewerOf } from "@/lib/viewer";
import { logOperation } from "@/lib/ops-log";
import { clientIp } from "@/lib/login-limit";

export const dynamic = "force-dynamic";

// 🚪 خروج: الكوكي بيتمسح - sign out: the cookie is cleared
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (viewer) await logOperation({ actor: viewer.name, actorKind: "user", source: "dashboard", action: "logout", status: "ok", ip: clientIp(request), path: "/api/auth/logout" });
  const response = NextResponse.json({ success: true }, { headers: NO_STORE });
  response.cookies.set(DASHBOARD_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
