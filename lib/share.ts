// لينكات المشاركة على السيرفر: مين الزائر (صاحب الداشبورد ولا لينك نطاق)، وهل الـ API ده مسموحله، وتصفية /api/dashboard
// Share links on the server: who the visitor is (the dashboard owner or a scoped link), whether this API is allowed, and
// filtering /api/dashboard down to the scope
import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { DashboardData } from "./types";
import { dashboardSessionValid } from "./session";
import { scopeOfToken, SHARE_HEADER, SHARE_PATH, shareApiAllowed, ShareScopeId } from "./share-scopes";

const NO_STORE = { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" };

// دخول الداشبورد العادي (الباسورد) - the normal dashboard login (the password)
export function ownerSession(value: string | undefined): boolean {
  const password = process.env.DASHBOARD_PASSWORD;
  return !!password && dashboardSessionValid(value, password);
}

// النطاق: الطلب جه من /link/<اللينك> (الـ middleware حطه في SHARE_HEADER) واللينك لسه سليم (بيتفحص تاني هنا). دخول
// الداشبورد العادي ملوش أي دور هنا: على لينك المشاركة النطاق بس
// The scope: the request came through /link/<link> (the middleware put it in SHARE_HEADER) and the link is still valid
// (checked again here). The normal dashboard login plays no part: on a share link, the scope only
export function shareScopeOf(request: NextRequest): ShareScopeId | null {
  return scopeOfToken(request.headers.get(SHARE_HEADER));
}

// نفس الحاجة للصفحات (server components): النطاق + أول المسار (/link/<اللينك>) - the same for pages: the scope + the base path
export type PageShare = { scope: ShareScopeId; base: string };
export async function pageShare(): Promise<PageShare | null> {
  const token = (await headers()).get(SHARE_HEADER);
  const scope = scopeOfToken(token);
  return scope && token ? { scope, base: `${SHARE_PATH}${token}` } : null;
}

// "none" = مش زائر لينك (القواعد العادية)، "allow" = لينك والـ API ده في نطاقه، "deny" = لينك والـ API برّه نطاقه
// "none" = not a link visitor (normal rules), "allow" = a link and this API is in scope, "deny" = a link, out of scope
export function shareDecision(request: NextRequest): "none" | "allow" | "deny" {
  const scope = shareScopeOf(request);
  if (!scope) return "none";
  // بعد الـ rewrite الـ route ممكن يشوف المسار الأصلي (/link/<اللينك>/api/...): المسار الحقيقي من غير أوله
  // After the rewrite the route may see the original path (/link/<link>/api/...): the real path without that prefix
  let path = request.nextUrl.pathname;
  if (path.startsWith(SHARE_PATH)) path = path.slice(SHARE_PATH.length).replace(/^[^/]*/, "");
  return shareApiAllowed(scope, path, request.method, request.nextUrl.searchParams) ? "allow" : "deny";
}

export const shareDenied = () => NextResponse.json({ error: "اللينك ده مش مسموحله بالصفحة دي" }, { status: 403, headers: NO_STORE });

// APIs الداشبورد اللي كانت من غير فحص دخول: صاحب الداشبورد أو لينك في نطاقه بس
// Dashboard APIs that had no login check: the owner, or a link in scope, only
export function viewerAuthError(request: NextRequest): NextResponse | null {
  const share = shareDecision(request);
  if (share === "allow") return null;
  if (share === "deny") return shareDenied();
  const password = process.env.DASHBOARD_PASSWORD;
  if (password && !ownerSession(request.cookies.get("dashboard-session")?.value)) {
    return NextResponse.json({ error: "login required" }, { status: 401, headers: NO_STORE });
  }
  return null;
}

// ===== تصفية /api/dashboard - filtering /api/dashboard =====
// اللي برّه النطاق بيتصفّر بنفس الشكل (أرقام 0، نصوص فاضية، قوايم فاضية) عشان الواجهة متقعش
// Out-of-scope sections are blanked in the same shape (0, "", []) so the UI never breaks
function blank<T>(value: T): T {
  if (Array.isArray(value)) return [] as unknown as T;
  if (value === null || value === undefined) return value;
  if (typeof value === "number") return 0 as unknown as T;
  if (typeof value === "string") return "" as unknown as T;
  if (typeof value === "boolean") return false as unknown as T;
  if (typeof value === "object") return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, blank(v)])) as T;
  return value;
}

const KEEP: Record<ShareScopeId, (keyof DashboardData)[]> = {
  attendance: ["attendance"],
  operations: ["stock", "kilns"],
  sales: ["sales"],
  money: ["treasury", "wallets", "charity"],
};
const SECTIONS = ["attendance", "wallets", "sales", "distributors", "stock", "kilns", "treasury", "charity"] as const;

export function filterDashboard(data: DashboardData, scope: ShareScopeId): DashboardData {
  const keep = new Set(KEEP[scope]);
  const out = { ...data, erpErrors: [] } as DashboardData;
  const target = out as unknown as Record<string, unknown>;
  for (const key of SECTIONS) {
    if (keep.has(key)) continue;
    const value = data[key];
    target[key] = value === null ? null : key === "sales" || key === "distributors" || key === "charity" ? null : blank(value);
  }
  out.sections = { ...data.sections };
  for (const key of Object.keys(out.sections) as (keyof DashboardData["sections"])[]) {
    if (!keep.has(key)) out.sections[key] = "missing";
  }
  return out;
}

export const SHARE_NO_STORE = NO_STORE;
