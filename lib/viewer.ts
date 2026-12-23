// 👤 مين داخل الداشبورد (على السيرفر): من الكوكي الموقّع، والاسم اللي بيتسجل في كل عملية
// Who is signed in to the dashboard (server side): from the signed cookie, and the name recorded on every action
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { apiAllowed, LEGACY_VIEWER, viewerFromTokenSync, viewerScope, type Viewer } from "./access";
import type { ViewerInfo } from "./share-context";
import { dashboardConfig } from "@/config/dashboard.config";
import { signSession } from "./session";
import { DASHBOARD_COOKIE } from "./session-token";
import { shareScopeOf } from "./share";
import { SHARE_PATH } from "./share-scopes";

const NO_STORE = { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" };

export const viewerOf = (request: NextRequest): Viewer | null => viewerFromTokenSync(request.cookies.get(DASHBOARD_COOKIE)?.value, signSession);
// الصفحات (server components) - pages
export const pageViewer = (): Viewer | null => viewerFromTokenSync(cookies().get(DASHBOARD_COOKIE)?.value, signSession);

// الاسم اللي بيتسجل: اسم المستخدم، أو "share:<النطاق>" للينك، أو "legacy" - the recorded name
export function actorName(request: NextRequest): string {
  const scope = shareScopeOf(request);
  if (scope) return `share:${scope}`;
  return (viewerOf(request) ?? LEGACY_VIEWER).name;
}

// المسار الحقيقي (من غير /link/<اللينك>) - the real path (without /link/<link>)
export function realPath(request: NextRequest): string {
  let path = request.nextUrl.pathname;
  if (path.startsWith(SHARE_PATH)) path = path.slice(SHARE_PATH.length).replace(/^[^/]*/, "");
  return path;
}

// null = مسموح، غير كده = الرد (401 مش داخل، 403 مش من صلاحياته) - null = allowed, else the response
export function viewerAccessError(request: NextRequest): NextResponse | null {
  const viewer = viewerOf(request);
  if (!viewer) return NextResponse.json({ error: "login required" }, { status: 401, headers: NO_STORE });
  if (!apiAllowed(viewer, realPath(request), request.method, request.nextUrl.searchParams)) {
    return NextResponse.json({ error: "مالكش صلاحية على الصفحة دي" }, { status: 403, headers: NO_STORE });
  }
  return null;
}

// للصفحات: اللي الواجهة محتاجاه (من غير أي سر) - for pages: what the UI needs (no secrets)
export function pageViewerInfo(): ViewerInfo | null {
  const viewer = pageViewer();
  if (!viewer) return null;
  const profile = viewer.admin ? dashboardConfig.users.adminProfile : null;
  return { name: viewer.name, all: viewer.all, admin: viewer.admin, legacy: viewer.legacy, scope: viewerScope(viewer), profile };
}
