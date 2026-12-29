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
import { CONTROL_HEADER, CONTROL_KEY_HEADER, controlKeyText, DASHBOARD_COOKIE, signSessionEdge } from "./lib/session-token";
import { isWrite, type UserControl } from "./lib/perms";
import { dashboardConfig } from "./config/dashboard.config";
import { apiAllowed, appOpenerOk, firstScreenHref, openerInCookie, ownAuthApi, pageAllowed, routeAllowed, sectionOn, seesAll, treasuryAllowed, viewAllowed, viewerFromToken, withControl, type Viewer } from "./lib/access";
import { mayHoldPreview, mayViewAs, parseViewAs, VIEW_AS_API, VIEW_AS_BLOCKED, VIEW_AS_COOKIE, VIEW_AS_PAGE, VIEW_AS_REP_URL, viewAsRep, viewAsState, viewAsText, viewAsUser, type ViewAs } from "./lib/view-as";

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
function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" } });
}

// الطلب من غير أي هيدر لينك جاي من برّه (اللينك بيتحط هنا بس بعد الفحص) - the request without any outside share header
// (the link is set here only, after the check)
function cleanHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete(SHARE_HEADER);
  headers.delete(CONTROL_HEADER);
  return headers;
}
// ⚙️ + الفرق بتاع المستخدم للسيرفر (بيتحط هنا بس) - + the user's differences for the server (set here only)
function headersFor(request: NextRequest, viewer?: Viewer | null): Headers {
  const headers = cleanHeaders(request);
  if (viewer?.control) headers.set(CONTROL_HEADER, encodeURIComponent(JSON.stringify(viewer.control)));
  return headers;
}

// ===== ⚙️ صلاحيات صفحة «إدارة المصنع»: من Node (الكاش المشترك)، ونسخة في الذاكرة ثانية واحدة =====
// The control page's permissions: from Node (the shared cache), kept in memory for 1 s (one read per burst of requests), so a
// change applies to the user's next request. No answer at all = the last good copy, else config's permissions
type Users = Record<string, UserControl>;
let control: { at: number; users: Users } | null = null;
let controlLoading: Promise<Users | null> | null = null;
function loadControl(request: NextRequest): Promise<Users | null> {
  controlLoading ??= (async () => {
    const ts = String(Date.now());
    const mac = await signSessionEdge(controlKeyText(ts));
    if (!mac) return null;
    const res = await fetch(new URL("/api/control/snapshot", request.nextUrl.origin), { headers: { [CONTROL_KEY_HEADER]: `${ts}.${mac}` }, cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const users = ((await res.json()) as { users: Users }).users;
    control = { at: Date.now(), users };
    return users;
  })()
    .catch((e) => {
      console.error("[control] middleware snapshot failed:", e instanceof Error ? e.message : e);
      return control?.users ?? null;
    })
    .finally(() => (controlLoading = null));
  return controlLoading;
}
async function controlUsers(request: NextRequest): Promise<Users> {
  if (control && Date.now() - control.at < 1_000) return control.users;
  return (await loadControl(request)) ?? {};
}

function pass(request: NextRequest, viewer?: Viewer | null): NextResponse {
  const response = NextResponse.next({ request: { headers: headersFor(request, viewer) } });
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

// 👤 المستخدم من الكوكي الموقّع (عمره ما فيه الباسورد)، بـ Web Crypto عشان الـ middleware على الـ Edge. باسورد المستخدم
// اتغير في Vercel = التوقيع مبقاش صح = خرج. null = مش داخل
// The user from the signed cookie (never the password itself), with Web Crypto because the middleware runs on the
// Edge. A user's password changed in Vercel = the signature no longer matches = signed out. null = not signed in
async function viewerOf(request: NextRequest, va: ViewAs | null): Promise<Viewer | null> {
  // 👁️ معاينة: صلاحيات المستخدم اللي بنشوف بعينه - a preview: the permissions of the user being previewed
  if (va) {
    const seen = viewAsUser(va);
    return seen && withControl(seen, (await controlUsers(request))[seen.name]);
  }
  const viewer = await viewerFromToken(request.cookies.get(DASHBOARD_COOKIE)?.value, signSessionEdge);
  if (!viewer || viewer.admin || viewer.legacy) return viewer;
  return withControl(viewer, (await controlUsers(request))[viewer.name]);
}

// الـ APIs اللي الأوبريتر (شاشته بكوكي لوحده) بيقراها كمان: الـ route بيفحص الكوكي ده - APIs the operator screen reads too (the route checks its cookie)
const OPERATOR_READ_APIS = new Set(["/api/kiln-status", "/api/scale/live"]);

// ===== 👁️ المعاينة (الأدمن بس) - the preview (the admin only) =====
async function viewAsOf(request: NextRequest): Promise<ViewAs | null> {
  const value = request.cookies.get(VIEW_AS_COOKIE)?.value;
  if (!value) return null;
  const real = await viewerFromToken(request.cookies.get(DASHBOARD_COOKIE)?.value, signSessionEdge);
  if (!mayHoldPreview(real)) return null;
  const token = parseViewAs(value);
  const va = viewAsState(real, token, token && (await signSessionEdge(viewAsText(real.name, token.target, token.start))));
  // مش الأدمن الأساسي (أدمن تاني بكوكي قديم): المعاينة بتخلص - not the primary admin (a second admin with an old cookie): the preview ends
  return mayViewAs(real) ? va : { ...va, ended: true };
}
// قبل أي حاجة تانية: كل كتابة من المتصفح ده مرفوضة (أي مسار)، وكل صفحة بتتفتح جوه إطار المعاينة. null = كمّل عادي
// Before anything else: every write from this browser is refused (any path), and every page opens inside the preview
// frame. null = go on as usual
function viewAsGate(request: NextRequest, va: ViewAs): NextResponse | null {
  const { pathname, search, searchParams } = request.nextUrl;
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === VIEW_AS_API) return pass(request);
  if (isWrite(request.method)) return NextResponse.json({ error: VIEW_AS_BLOCKED, viewAs: true }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  if (path.startsWith("/api/")) return va.ended ? jsonError(403, "المعاينة خلصت — حدّث الصفحة") : null;
  const isPage = !/\.[a-z0-9]+$/i.test(path) && (PROTECTED_PAGE.test(path) || path === "/rep" || path === "/login") && !path.startsWith(SHARE_PATH) && path !== "/share-invalid";
  if (!isPage) return null;
  if (va.ended) return redirectTo(request, `${VIEW_AS_API}?back=${encodeURIComponent(path === VIEW_AS_PAGE ? "/?page=audit&ctl=settings" : path + search)}`);
  if (path === VIEW_AS_PAGE) return pass(request);
  // اتفتحت في تاب لوحدها: ترجع جوه الإطار (ومعاها الشريط) - opened on its own: back into the frame (with its bar)
  if (request.headers.get("sec-fetch-dest") === "document") return redirectTo(request, `${VIEW_AS_PAGE}?to=${encodeURIComponent(path + search)}`);
  if (path === "/login") return redirectTo(request, viewAsRep(va) ? VIEW_AS_REP_URL : "/");
  if (viewAsRep(va) && (path !== "/rep" || !searchParams.has("va"))) return redirectTo(request, VIEW_AS_REP_URL);
  return null;
}

async function apiRequest(request: NextRequest, pathname: string, va: ViewAs | null): Promise<NextResponse> {
  const path = pathname.replace(/\/+$/, "") || "/";
  // ليها دخول لوحدها (تطبيق المناديب، الأوبريتر، الموقع، الأجهزة، الدخول نفسه) - their own auth (rep app, operator, website, devices, the login itself)
  if (ownAuthApi(path, request.method)) {
    // 🚫 مندوب متوقف: كل تطبيقه (ما عدا الدخول نفسه، بيتفحص هناك) - a disabled rep: the whole app (the login itself checks on its own)
    const rep = path.startsWith("/api/rep/") && path !== "/api/rep/login" && path !== "/api/rep/version" ? (va ? viewAsRep(va) : request.cookies.get("rep-session")?.value.split(".")[0]) : null;
    if (rep && (await controlUsers(request))[`rep:${rep}`]?.off) return jsonError(401, "الحساب ده متوقف — كلم الإدارة");
    // 🔑 مفتوح من الداشبورد: صلاحية اللي فتحه اتشالت = بيقفل - opened from the dashboard: ends once the opener loses the permission
    const opener = rep && !va ? openerInCookie(request.cookies.get("rep-session")?.value) : null;
    // 🏭 المصنع: لازم واحد من الأربعة دايما - the factory always needs one of the four
    if (rep && !va && (opener || rep === dashboardConfig.sales.factory.id) && !(opener && appOpenerOk(opener, await controlUsers(request), rep))) return jsonError(401, "صلاحية الدخول اتشالت — ادخل تاني");
    return pass(request);
  }
  const viewer = await viewerOf(request, va);
  if (!viewer) {
    if (OPERATOR_READ_APIS.has(path) && request.cookies.has("operator-session")) return pass(request);
    // من غير أي دخول متظبط (تجربة محلية) viewerFromToken بيرجع مستخدم تجربة؛ هنا = الدخول متظبط ومفيش كوكي سليم
    // With no login configured (local dev) viewerFromToken returns a dev user; here = login configured, no valid cookie
    return jsonError(401, "login required");
  }
  if (!apiAllowed(viewer, path, request.method, request.nextUrl.searchParams)) return jsonError(403, "مالكش صلاحية على الصفحة دي");
  // /api/dashboard لمستخدم مش ALL: مسار كاش لوحده بشاشاته (الـ route بيصفّي بالمستخدم) - its own cache key (the route filters by the user)
  if (path === "/api/dashboard" && !seesAll(viewer)) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("share");
    url.searchParams.set("view", [...viewer.screens].sort().join("."));
    return NextResponse.rewrite(url, { request: { headers: headersFor(request, viewer) } });
  }
  // 📒 المديونية مستخبية عنه: مسار كاش لوحده، والـ route بيشيل أرقامها - the debt is hidden: its own cache key; the route drops the figures
  if (["/api/dashboard", "/api/sales/reps", "/api/sales/rep"].includes(path) && !sectionOn(viewer, "sales.debt")) {
    const url = request.nextUrl.clone();
    url.searchParams.set("nodebt", "1");
    return NextResponse.rewrite(url, { request: { headers: headersFor(request, viewer) } });
  }
  return pass(request, viewer);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const va = await viewAsOf(request);
  const preview = va && viewAsGate(request, va);
  if (preview) return preview;
  if (pathname.startsWith(SHARE_PATH)) return shareRequest(request);
  // اللينكات القديمة (/v/…) خلاص: "اللينك ده مش شغال" - the old links (/v/…) are gone: "اللينك ده مش شغال"
  if (pathname === LEGACY_SHARE_PATH.slice(0, -1) || pathname.startsWith(LEGACY_SHARE_PATH)) return invalidLink(request);

  if (pathname.startsWith("/api/")) return apiRequest(request, pathname, va);
  // ملفات public الثابتة (اللوجو، الأيقونات، الأصوات): صفحات لينكات المشاركة وصفحة الدخول محتاجينها من غير دخول
  // Static public files (logo, icons, sounds): share-link pages and the login page need them without a login
  if (pathname === "/share-invalid" || /\.[a-z0-9]+$/i.test(pathname)) return pass(request);
  // اللي كان برّه الـ matcher القديم بيفضل زي ما هو - whatever the old matcher skipped stays as it was
  if (!PROTECTED_PAGE.test(pathname)) return pass(request);

  const viewer = await viewerOf(request, va);
  // مش داخل: صفحة الدخول (على الـ host اللي المتصفح فتحه، مش الداخلي) - not signed in: the login page (on the host the browser used)
  if (!viewer) return redirectTo(request, "/login");

  // 🔒 الصفحة / الشاشة / اللوحة مش من صلاحياته = أول شاشة مسموحاله - a page / screen / panel outside the permissions = the first allowed screen
  const home = () => redirectTo(request, firstScreenHref(viewer));
  const { searchParams } = request.nextUrl;
  if (pathname === "/") {
    const page = searchParams.get("page");
    const view = searchParams.get("view");
    const open = searchParams.get("open");
    if (page && !pageAllowed(viewer, page)) return home();
    if (view && !viewAllowed(viewer, view)) return home();
    if (open === "treasury" && !treasuryAllowed(viewer)) return home();
    if (open === "month-summary" && !viewAllowed(viewer, "month-summary")) return home();
    return pass(request, viewer);
  }
  if (!routeAllowed(viewer, pathname)) return home();
  return pass(request, viewer);
}

export const config = {
  // operator = شاشة الأوبريتر ليها رقم سري لوحدها (OPERATOR_PIN) - the operator screen has its own PIN
  // rep = تطبيق "فواتير مصنع الصفوة"، رقم سري لكل مندوب وللمصنع (REP_PINS)، و rep-sw.js والصور بتاعته - the rep app (REP_PINS) and its files
  // كل حاجة ما عدا ملفات Next الثابتة: الـ middleware نفسه بيسيب اللي كان القديم سايبه (PROTECTED_PAGE)، وبيفحص /api
  // و/link/ عشان لينكات المشاركة - everything but Next's static files: the middleware itself skips what the old matcher
  // skipped (PROTECTED_PAGE) and checks /api and /link/ for the share links
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
