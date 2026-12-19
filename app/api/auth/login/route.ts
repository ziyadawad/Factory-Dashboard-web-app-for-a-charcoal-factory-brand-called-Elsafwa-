import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp, LOCKED_MESSAGE, startAttempt } from "@/lib/login-limit";
import { dashboardToken, SECRET_MISSING } from "@/lib/session";
import { DASHBOARD_COOKIE } from "@/lib/session-token";

export const dynamic = "force-dynamic";

const sha = (text: string) => createHash("sha256").update(text).digest();

// Dashboard login: the cookie holds a signed token (lib/session.ts), never the password
export async function POST(request: NextRequest) {
  let password = "";
  try {
    password = String(((await request.json()) as { password?: unknown }).password ?? "");
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const correctPassword = process.env.DASHBOARD_PASSWORD;
  // If no password is set in env, allow any password (development mode)
  let token: string | null = "dev";
  if (correctPassword) {
    token = dashboardToken(correctPassword);
    if (!token) return NextResponse.json({ error: SECRET_MISSING }, { status: 503, headers: NO_STORE });
    const attempt = await startAttempt("dashboard", clientIp(request));
    if (attempt.locked) return NextResponse.json({ error: LOCKED_MESSAGE }, { status: 429, headers: NO_STORE });
    if (!timingSafeEqual(sha(password), sha(correctPassword))) return NextResponse.json({ error: "كلمة المرور غير صحيحة" }, { status: 401, headers: NO_STORE });
    await attempt.succeeded();
  }
  const response = NextResponse.json({ success: true }, { headers: NO_STORE });
  response.cookies.set(DASHBOARD_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 30 * 24 * 60 * 60, // 30 days
    path: "/",
  });
  return response;
}
