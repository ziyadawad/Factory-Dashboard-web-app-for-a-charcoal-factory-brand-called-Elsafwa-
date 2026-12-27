import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { NO_STORE } from "@/lib/api-auth";
import { clientIp, LOCKED_MESSAGE, startAttempt } from "@/lib/login-limit";
import { SECRET_MISSING, signSession } from "@/lib/session";
import { DASHBOARD_COOKIE } from "@/lib/session-token";
import { dashboardUsers, firstScreenHref, LEGACY_VIEWER, viewerScope, type Viewer, legacyPassword, legacyTokenText, makeUserToken, normalizeUser, viewerFor, withControl } from "@/lib/access";
import { logOperation } from "@/lib/ops-log";
import { controlSnapshot } from "@/lib/control-store";

export const dynamic = "force-dynamic";

const sha = (text: string) => createHash("sha256").update(text).digest();
// مقارنة ثابتة الوقت (الطول كمان مستخبي ورا الـ hash) - constant-time compare (the length hidden behind the hash too)
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));
const REMEMBER_DAYS = 30;
const SESSION_HOURS = 12;

// 👤 دخول الداشبورد: { username, password, remember }. الكوكي فيه اسم المستخدم + توقيع (مش الباسورد أبدا). حد الغلطات لكل
// اسم + IP (5 غلط = 15 دقيقة). اسم فاضي + الباسورد القديم = "legacy" (صلاحيات كاملة) لحد ما يتشال
// Dashboard login: { username, password, remember }. The cookie holds the username + a signature (never the password).
// Wrong-try limit per username + IP (5 wrong = 15 min). An empty username + the old password = "legacy" until removed
export async function POST(request: NextRequest) {
  let body: { username?: unknown; password?: unknown; remember?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const username = normalizeUser(body.username).slice(0, 32);
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  const remember = body.remember !== false;
  const users = dashboardUsers();
  const legacy = legacyPassword();
  const ip = clientIp(request);
  if (users.size === 0 && !legacy) {
    if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "DASHBOARD_USERS مش متظبط على السيرفر" }, { status: 503, headers: NO_STORE });
    return withCookie(NextResponse.json({ success: true, user: "dev", home: "/?page=home" }, { headers: NO_STORE }), "dev", remember);
  }
  if (!signSession("probe")) return NextResponse.json({ error: SECRET_MISSING }, { status: 503, headers: NO_STORE });

  const attempt = await startAttempt("dashboard", ip, username || "legacy");
  const fail = async (status: number, error: string) => {
    await logOperation({ actor: username || "legacy", actorKind: "user", source: "dashboard", action: "login_fail", status: "failed", summary: error, ip, path: "/api/auth/login" });
    return NextResponse.json({ error }, { status, headers: NO_STORE });
  };
  if (attempt.locked) return fail(429, LOCKED_MESSAGE);

  // الباسورد القديم (من غير اسم أو باسم legacy) - the old password (no username, or "legacy")
  if ((!username || username === "legacy") && legacy) {
    if (!same(password, legacy)) return fail(401, "اسم المستخدم أو كلمة المرور غلط");
    await attempt.succeeded();
    const token = signSession(legacyTokenText(legacy))!;
    await logOperation({ actor: LEGACY_VIEWER.name, actorKind: "user", source: "dashboard", action: "login", status: "ok", summary: "دخول بالباسورد القديم", ip, path: "/api/auth/login" });
    return withCookie(NextResponse.json({ success: true, user: "legacy", home: "/?page=home" }, { headers: NO_STORE }), token, remember);
  }
  // دايما بنقارن (حتى لو الاسم مش موجود) عشان الوقت ميفضحش الأسامي - always compare (even for an unknown name) so timing never reveals names
  const expected = users.get(username) ?? "\u0000no-such-user\u0000";
  const ok = same(password, expected) && users.has(username);
  const viewer = ok ? viewerFor(username) : null;
  if (!ok) return fail(401, "اسم المستخدم أو كلمة المرور غلط");
  if (!viewer) return fail(403, "الحساب ده مالوش صلاحيات — كلم الأدمن");
  // 🚫 متوقف من صفحة «إدارة المصنع» - disabled on the control page
  const allowed = withControl(viewer, (await controlSnapshot()).users[username]);
  if (!allowed) return fail(403, "الحساب ده متوقف — كلم الأدمن");
  await attempt.succeeded();
  const exp = Date.now() + (remember ? REMEMBER_DAYS * 86_400_000 : SESSION_HOURS * 3_600_000);
  const token = (await makeUserToken(username, expected, exp, signSession))!;
  await logOperation({ actor: username, actorKind: "user", source: "dashboard", action: "login", status: "ok", summary: remember ? "دخول (افتكرني)" : "دخول", ip, path: "/api/auth/login" });
  return withCookie(NextResponse.json({ success: true, user: username, home: loginHome(allowed) }, { headers: NO_STORE }), token, remember);
}

// بعد الدخول: صفحة البداية (بكروته بس)، ولو عنده شاشة واحدة على طول هي - after login: the launcher (its tiles only), or its only screen
function loginHome(viewer: Viewer): string {
  const scope = viewerScope(viewer);
  return !scope || scope.tiles.length > 1 ? "/?page=home" : firstScreenHref(viewer);
}

// "افتكرني" = 30 يوم، غير كده = لحد ما المتصفح يتقفل (والتوقيع نفسه بينتهي بعد 12 ساعة)
// "remember me" = 30 days, otherwise until the browser closes (the signature itself expires after 12 hours)
function withCookie(response: NextResponse, token: string, remember: boolean): NextResponse {
  response.cookies.set(DASHBOARD_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(remember ? { maxAge: REMEMBER_DAYS * 24 * 60 * 60 } : {}),
  });
  return response;
}
