import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  LEGACY_SHARE_COOKIE,
  LEGACY_SHARE_PATH,
  scopeOfToken,
  SHARE_HEADER,
  SHARE_PATH,
  SHARE_SCOPES,
  shareApiAllowed,
  sharePageAllowed,
} from "./lib/share-scopes";
import { DASHBOARD_COOKIE, dashboardTokenText, sameText, signSessionEdge } from "./lib/session-token";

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

// ===== 🔗 لينكات المشاركة (/link/<النطاق>-<عشوائي>) - share links =====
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
  "/api/account/search",
  "/api/attendance/details",
  "/api/charity/details",
  "/api/duplicates",
  "/api/reps/attendance",
  "/api/sales/rep",
  "/api/sales/reps",
  "/api/stock/details",
];
const isViewerApi = (path: string) => VIEWER_APIS.some((api) => path === api || path.startsWith(`${api}/`));
function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" } });
}

// الطلب من غير أي هيدر لينك جاي من برّه (اللينك بيتحط هنا بس بعد الفحص) - the request without any outside share header
// (the link is set here only, after the check)
function cleanHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete(SHARE_HEADER);
  return headers;
}
function pass(request: NextRequest): NextResponse {
  const response = NextResponse.next({ request: { headers: cleanHeaders(request) } });
  // كوكي اللينكات القديمة ملوش لازمة: بيتمسح - the old links' cookie is useless: deleted
  if (request.cookies.has(LEGACY_SHARE_COOKIE)) response.cookies.delete(LEGACY_SHARE_COOKIE);
  return response;
}
function invalidLink(request: NextRequest): NextResponse {
  const response = NextResponse.rewrite(new URL("/share-invalid", request.url), { status: 404, request: { headers: cleanHeaders(request) } });
  if (request.cookies.has(LEGACY_SHARE_COOKIE)) response.cookies.delete(LEGACY_SHARE_COOKIE);
  return response;
}

// /link/<اللينك>/<الباقي>: اللينك بيتفحص مع كل طلب (صفحة أو API)، ودخول الداشبورد العادي متجاهَل خالص. صفحات نطاقه بس
// (وأي حاجة تانية ← صفحة البداية بتاعته)، وAPIs نطاقه بس (وغير كده 403). الطلب بيتحول للمسار الحقيقي ومعاه اللينك في
// SHARE_HEADER (والسيرفر بيفحصه تاني)
// /link/<link>/<rest>: the link is checked on every request (page or API) and the normal dashboard login is ignored
// entirely. Its scope's pages only (anything else → its launcher), its scope's APIs only (anything else 403). The
// request is rewritten to the real path with the link in SHARE_HEADER (and the server checks it again)
function shareRequest(request: NextRequest): NextResponse {
  const rest0 = request.nextUrl.pathname.slice(SHARE_PATH.length);
  const slash = rest0.indexOf("/");
  const token = decodeURIComponent(slash < 0 ? rest0 : rest0.slice(0, slash));
  const rest = slash < 0 ? "" : rest0.slice(slash);
  const scope = scopeOfToken(token);
  if (!scope) return invalidLink(request);
  const base = `${SHARE_PATH}${token}`;
  const def = SHARE_SCOPES[scope];
  const { searchParams } = request.nextUrl;
  const headers = cleanHeaders(request);
  headers.set(SHARE_HEADER, token);
  const rewrite = (path: string, query: URLSearchParams) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = query.toString();
    const response = NextResponse.rewrite(url, { request: { headers } });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer"); // اللينك ميتسربش لمواقع تانية - the link never leaks to other sites
    if (request.cookies.has(LEGACY_SHARE_COOKIE)) response.cookies.delete(LEGACY_SHARE_COOKIE);
    return response;
  };
  const home = () => redirectTo(request, `${base}?page=home`);

  if (rest.startsWith("/api/")) {
    if (!shareApiAllowed(scope, rest, request.method, searchParams)) return jsonError(403, "اللينك ده مش مسموحله بالبيانات دي");
    const query = new URLSearchParams(searchParams);
    // /api/dashboard متصفّي بالنطاق: مسار كاش لوحده - /api/dashboard is filtered by scope: its own cache key
    if (rest === "/api/dashboard") query.set("share", scope);
    return rewrite(rest, query);
  }
  if (rest === "" || rest === "/") {
    const page = searchParams.get("page");
    const view = searchParams.get("view");
    const open = searchParams.get("open");
    if (!page && !view && !open) return home();
    if (page && !sharePageAllowed(scope, page)) return home();
    if (view && !def.views.includes(view)) return home();
    if (open && !(open === "treasury" && def.treasury)) return home();
    return rewrite("/", searchParams);
  }
  if (def.routes.includes(rest)) return rewrite(rest, searchParams);
  return home();
}

// The signed login cookie (never the password itself), checked with Web Crypto because the middleware runs on the Edge
async function isOwner(request: NextRequest, password: string | undefined): Promise<boolean> {
  const value = request.cookies.get(DASHBOARD_COOKIE)?.value;
  if (!password || !value) return false;
  const expected = await signSessionEdge(dashboardTokenText(password));
  return !!expected && sameText(value, expected);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const password = process.env.DASHBOARD_PASSWORD;
  if (pathname.startsWith(SHARE_PATH)) return shareRequest(request);
  // اللينكات القديمة (/v/…) خلاص: "اللينك ده مش شغال" - the old links (/v/…) are gone: "اللينك ده مش شغال"
  if (pathname === LEGACY_SHARE_PATH.slice(0, -1) || pathname.startsWith(LEGACY_SHARE_PATH)) return invalidLink(request);

  if (pathname.startsWith("/api/")) {
    if (password && isViewerApi(pathname) && !(await isOwner(request, password))) return jsonError(401, "login required");
    return pass(request);
  }
  // ملفات public الثابتة (اللوجو، الأيقونات، الأصوات): صفحات لينكات المشاركة وصفحة الدخول محتاجينها من غير دخول
  // Static public files (logo, icons, sounds): share-link pages and the login page need them without a login
  if (pathname === "/share-invalid" || /\.[a-z0-9]+$/i.test(pathname)) return pass(request);
  // اللي كان برّه الـ matcher القديم بيفضل زي ما هو - whatever the old matcher skipped stays as it was
  if (!PROTECTED_PAGE.test(pathname)) return pass(request);

  // If no password is set, allow access (development mode)
  if (!password) {
    return pass(request);
  }

  // Check if user is authenticated
  if (await isOwner(request, password)) {
    return pass(request);
  }

  // Redirect to login page if not authenticated (on the host the browser used, not the internal one)
  return redirectTo(request, "/login");
}

export const config = {
  // operator = شاشة الأوبريتر ليها رقم سري لوحدها (OPERATOR_PIN) - the operator screen has its own PIN
  // rep = تطبيق "فواتير مصنع الصفوة"، رقم سري لكل مندوب وللمصنع (REP_PINS)، و rep-sw.js والصور بتاعته - the rep app (REP_PINS) and its files
  // كل حاجة ما عدا ملفات Next الثابتة: الـ middleware نفسه بيسيب اللي كان القديم سايبه (PROTECTED_PAGE)، وبيفحص /api
  // و/link/ عشان لينكات المشاركة - everything but Next's static files: the middleware itself skips what the old matcher
  // skipped (PROTECTED_PAGE) and checks /api and /link/ for the share links
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
