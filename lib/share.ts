// لينكات المشاركة على السيرفر: مين الزائر (صاحب الداشبورد ولا لينك نطاق)، وهل الـ API ده مسموحله، وتصفية /api/dashboard
// Share links on the server: who the visitor is (the dashboard owner or a scoped link), whether this API is allowed, and
// filtering /api/dashboard down to the scope
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { DashboardData } from "./types";
import { scopeOfToken, SHARE_TOKEN_COOKIE, shareApiAllowed, ShareScopeId } from "./share-scopes";

const NO_STORE = { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" };

// دخول الداشبورد العادي (الباسورد) - the normal dashboard login (the password)
export function ownerSession(value: string | undefined): boolean {
  const password = process.env.DASHBOARD_PASSWORD;
  return !!password && value === password;
}

// النطاق: لينك سليم ومن غير دخول الداشبورد (الدخول العادي بيكسب دايما) - the scope: a valid link without the dashboard login
export function shareScopeOf(request: NextRequest): ShareScopeId | null {
  if (ownerSession(request.cookies.get("dashboard-session")?.value)) return null;
  return scopeOfToken(request.cookies.get(SHARE_TOKEN_COOKIE)?.value);
}

// نفس الحاجة للصفحات (server components) - the same for pages (server components)
export async function pageShareScope(): Promise<ShareScopeId | null> {
  const store = await cookies();
  if (ownerSession(store.get("dashboard-session")?.value)) return null;
  return scopeOfToken(store.get(SHARE_TOKEN_COOKIE)?.value);
}

// "none" = مش زائر لينك (القواعد العادية)، "allow" = لينك والـ API ده في نطاقه، "deny" = لينك والـ API برّه نطاقه
// "none" = not a link visitor (normal rules), "allow" = a link and this API is in scope, "deny" = a link, out of scope
export function shareDecision(request: NextRequest): "none" | "allow" | "deny" {
  const scope = shareScopeOf(request);
  if (!scope) return "none";
  return shareApiAllowed(scope, request.nextUrl.pathname, request.method, request.nextUrl.searchParams) ? "allow" : "deny";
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
