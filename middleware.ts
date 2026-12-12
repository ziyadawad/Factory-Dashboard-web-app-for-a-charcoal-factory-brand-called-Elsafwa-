import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { scopeOfToken, SHARE_PATH, SHARE_SCOPES, SHARE_TOKEN_COOKIE, shareApiAllowed, sharePageAllowed, type ShareScopeId } from "./lib/share-scopes";

// أول قيمة من هيدر ممكن يبقى فيه كذا قيمة ورا بعض (proxy ورا proxy) - the first value of a possibly comma-separated header
function firstHeader(request: NextRequest, name: string): string {
  return (request.headers.get(name) ?? "").split(",")[0].trim();
}

// الرابط اللي المتصفح فاتحه فعلا (مثلا https://192.168.1.200:3443) من x-forwarded-host / x-forwarded-proto، وإلا
// هيدر Host. ممنوع request.url (ورا الـ proxy بيبقى localhost:3000) وممنوع أي رابط ثابت. لو مفيش host سليم = رابط نسبي
// The origin the browser really opened (e.g. https://192.168.1.200:3443), from x-forwarded-host / x-forwarded-proto,
// else the Host header. Never request.url (localhost:3000 behind the proxy) and never a hardcoded base URL.
// (Next middleware needs an absolute Location; a relative one throws "Invalid URL".)
// host[:port] بس (مفيش / ولا @ ولا مسافات) - host[:port] only (no /, @ or spaces)
const VALID_HOST = /^[A-Za-z0-9.\-]+(:\d{1,5})?$|^\[[0-9A-Fa-f:.]+\](:\d{1,5})?$/;
function publicUrl(request: NextRequest, path: string): string {
  const host = [firstHeader(request, "x-forwarded-host"), firstHeader(request, "host")].find((h) => VALID_HOST.test(h));
  // مفيش ولا host سليم (مستحيل تقريبا في HTTP/1.1) - no valid host at all (practically impossible over HTTP/1.1)
  if (!host) return new URL(path, request.url).toString();
  const forwardedProto = firstHeader(request, "x-forwarded-proto").toLowerCase();
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : request.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}${path}`;
}

function redirectTo(request: NextRequest, path: string): NextResponse {
  return new NextResponse(null, { status: 307, headers: { Location: publicUrl(request, path) } });
}

// ===== 🔗 لينكات المشاركة (/v/<token>) - share links =====
// صفحات / APIs بالشكل القديم للـ matcher (اللي كانت برّه الـ middleware بتفضل زي ما هي لأي حد مش زائر لينك)
// The old matcher's shape: paths it skipped stay untouched for anyone who isn't a link visitor
const PROTECTED_PAGE = /^\/(?!api|login|operator|rep|prices|products|brand|_next\/static|_next\/image|favicon.ico)/;
// APIs الداشبورد اللي مكانش عليها فحص دخول: دلوقتي لازم دخول الداشبورد (أو لينك في نطاقه). هنا مش في الـ route بس عشان
// الرد ممكن يبقى متكيّش في الـ CDN والـ middleware بيشتغل قبل الكاش
// Dashboard APIs that had no login check: now they need the dashboard login (or a link in scope). Enforced here too, not
// only in the route, because the response may be CDN-cached and the middleware runs before the cache
const VIEWER_APIS = [
  "/api/dashboard",
  "/api/production",
  "/api/activity",
  "/api/account/details",
  "/api/attendance/details",
  "/api/charity/details",
  "/api/duplicates",
  "/api/reps/attendance",
  "/api/sales/rep",
  "/api/sales/reps",
  "/api/stock/details",
];
const isViewerApi = (path: string) => VIEWER_APIS.some((api) => path === api || path.startsWith(`${api}/`));
const SHARE_COOKIE_DAYS = 400;

function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" } });
}

// زائر لينك: صفحات نطاقه بس (وأي حاجة تانية ← صفحة البداية بتاعته)، وAPIs نطاقه بس (GET، وغير كده 403)
// A link visitor: its scope's pages only (anything else → its launcher), its scope's APIs only (GET; anything else 403)
function scopedResponse(request: NextRequest, scope: ShareScopeId): NextResponse {
  const { pathname, searchParams } = request.nextUrl;
  const def = SHARE_SCOPES[scope];
  if (pathname.startsWith("/api/")) {
    if (pathname === "/api/auth/login") return NextResponse.next(); // الدخول بالباسورد متاح دايما - the password login stays available
    if (!shareApiAllowed(scope, pathname, request.method, searchParams)) return jsonError(403, "اللينك ده مش مسموحله بالبيانات دي");
    // /api/dashboard متصفّي بالنطاق: مسار كاش لوحده عشان الـ CDN ميخلطش بينه وبين الكامل
    // /api/dashboard is filtered by scope: its own cache key so the CDN never mixes it with the full response
    if (pathname === "/api/dashboard" && searchParams.get("share") !== scope) {
      const url = request.nextUrl.clone();
      url.searchParams.set("share", scope);
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }
  // ملفات ثابتة (صور، خطوط، أيقونات) وصفحة الدخول - static files (images, fonts, icons) and the login page
  if (/\.[a-z0-9]+$/i.test(pathname) || pathname === "/login" || pathname === "/share-invalid") return NextResponse.next();
  const home = () => redirectTo(request, "/?page=home");
  if (pathname === "/home") return home();
  if (def.routes.includes(pathname)) return NextResponse.next();
  if (pathname !== "/") return home();
  const page = searchParams.get("page");
  const view = searchParams.get("view");
  const open = searchParams.get("open");
  if (page && !sharePageAllowed(scope, page)) return home();
  if (view && !def.views.includes(view)) return home();
  if (open && !(open === "treasury" && def.treasury)) return home();
  return NextResponse.next();
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const password = process.env.DASHBOARD_PASSWORD;
  const owner = !!password && request.cookies.get("dashboard-session")?.value === password;

  // /v/<token>: لينك سليم = كوكي httpOnly بالنطاق ← صفحة البداية بتاعته؛ غلط أو اتشال = "اللينك ده مش شغال"
  // /v/<token>: a valid link = an httpOnly cookie for its scope → its launcher; invalid or removed = "اللينك ده مش شغال"
  if (pathname.startsWith(SHARE_PATH)) {
    const token = decodeURIComponent(pathname.slice(SHARE_PATH.length).split("/")[0] ?? "");
    if (!scopeOfToken(token)) {
      const response = NextResponse.rewrite(new URL("/share-invalid", request.url), { status: 404 });
      response.cookies.delete(SHARE_TOKEN_COOKIE);
      return response;
    }
    const response = redirectTo(request, "/?page=home");
    response.cookies.set(SHARE_TOKEN_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: SHARE_COOKIE_DAYS * 86_400,
      path: "/",
    });
    return response;
  }

  // دخول الداشبورد العادي بيكسب دايما - the normal dashboard login always wins
  const scope = owner ? null : scopeOfToken(request.cookies.get(SHARE_TOKEN_COOKIE)?.value);
  if (scope) return scopedResponse(request, scope);

  if (pathname.startsWith("/api/")) {
    if (password && !owner && isViewerApi(pathname)) return jsonError(401, "login required");
    return NextResponse.next();
  }
  if (pathname === "/share-invalid") return NextResponse.next();
  // اللي كان برّه الـ matcher القديم بيفضل زي ما هو - whatever the old matcher skipped stays as it was
  if (!PROTECTED_PAGE.test(pathname)) return NextResponse.next();

  const sessionCookie = request.cookies.get("dashboard-session");

  // If no password is set, allow access (development mode)
  if (!password) {
    return NextResponse.next();
  }

  // Check if user is authenticated
  if (sessionCookie?.value === password) {
    return NextResponse.next();
  }

  // Redirect to login page if not authenticated (on the host the browser used, not the internal one)
  return redirectTo(request, "/login");
}

export const config = {
  // operator = شاشة الأوبريتر ليها رقم سري لوحدها (OPERATOR_PIN) - the operator screen has its own PIN
  // rep = تطبيق فواتير المناديب، رقم سري لكل مندوب (REP_PINS)، و rep-sw.js والصور بتاعته - the rep app (REP_PINS) and its files
  // كل حاجة ما عدا ملفات Next الثابتة: الـ middleware نفسه بيسيب اللي كان القديم سايبه (PROTECTED_PAGE)، وبيفحص /api
  // و/v/ عشان لينكات المشاركة - everything but Next's static files: the middleware itself skips what the old matcher
  // skipped (PROTECTED_PAGE) and checks /api and /v/ for the share links
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
