// 👤 مين داخل الداشبورد (على السيرفر): من الكوكي الموقّع، والاسم اللي بيتسجل في كل عملية
// Who is signed in to the dashboard (server side): from the signed cookie, and the name recorded on every action
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { actionDefault, apiAllowed, can, isManager, LEGACY_VIEWER, manages, normalizeUser, sectionOn, seesControl, sellAccounts, viewerFor, viewerScope, withControl, type Viewer } from "./access";
import { ACTIONS, MANAGE_IDS, type ActionId, type UserControl } from "./perms";
import { controlSettings, controlSnapshot, controlSnapshotOrNull } from "./control-store";
import type { ViewerInfo } from "./share-context";
import { draftOf, roleOf } from "./roles";
import type { RoleTag } from "@/components/control/RolePill";
import { dashboardConfig } from "@/config/dashboard.config";
import { CONTROL_HEADER } from "./session-token";
import { shareScopeOf } from "./share";
import { SHARE_PATH } from "./share-scopes";
import { VIEW_AS_BLOCKED, viewAsUser } from "./view-as";
import { realViewer, viewAsOf } from "./view-as-server";

const NO_STORE = { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" };

// 👁️ في المعاينة: المستخدم اللي بنشوف بعينه (مندوب = مش داخل الداشبورد) - in a preview: the user being previewed (a rep = not signed in here)
function tokenViewer(jar: Parameters<typeof realViewer>[0]): Viewer | null {
  const va = viewAsOf(jar);
  return va ? viewAsUser(va) : realViewer(jar);
}
// ⚙️ الفرق اللي الـ middleware حطه (وبيمسح أي نسخة جاية من برّه) - the differences set by the middleware (which drops any outside copy)
function headerControl(request: NextRequest): UserControl | null {
  const raw = request.headers.get(CONTROL_HEADER);
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as UserControl;
  } catch {
    return null;
  }
}
export const viewerOf = (request: NextRequest): Viewer | null => withControl(tokenViewer(request.cookies), headerControl(request));
// الصفحات (server components): الفرق من المخزن نفسه - pages: the differences straight from the store
export async function pageViewer(): Promise<Viewer | null> {
  const viewer = tokenViewer(cookies());
  return viewer ? withControl(viewer, (await controlSnapshot()).users[viewer.name]) : null;
}

export function debtHidden(request: NextRequest): boolean {
  const viewer = viewerOf(request);
  return request.nextUrl.searchParams.has("nodebt") || (!!viewer && !sectionOn(viewer, "sales.debt"));
}

// 🔒 فحص تاني لكل كتابة (من logged): أحدث صلاحيات من المخزن + نوع العملية من الـ body. null = مسموح
// A second check on every write (from logged): the newest permissions from the store + the body's action. null = allowed
export async function writeRefused(request: NextRequest, path: string, action: string | undefined): Promise<NextResponse | null> {
  const viewer = tokenViewer(request.cookies);
  if (!viewer || viewer.admin || viewer.legacy) return null;
  const stored = (await controlSnapshotOrNull())?.users[viewer.name];
  if (!stored) return null;
  const now = withControl(viewer, stored);
  if (now && apiAllowed(now, path, request.method, request.nextUrl.searchParams, action ?? "")) return null;
  return NextResponse.json({ error: now ? "🔒 العملية دي مش من صلاحياتك" : "الحساب ده متوقف — كلم الأدمن" }, { status: now ? 403 : 401, headers: NO_STORE });
}

// 👁️ فحص تاني لكل كتابة من logged: المعاينة مبتنفذش حاجة - a second check on every write from logged: a preview executes nothing
export const viewAsRefused = (request: NextRequest): NextResponse | null => (viewAsOf(request.cookies) ? NextResponse.json({ error: VIEW_AS_BLOCKED, viewAs: true }, { status: 403, headers: NO_STORE }) : null);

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
export async function pageViewerInfo(): Promise<ViewerInfo | null> {
  const viewer = await pageViewer();
  if (!viewer) return null;
  const [snap, settings] = [await controlSnapshot(), await controlSettings()];
  const profile = viewer.admin && (viewer.legacy || viewer.name === normalizeUser(dashboardConfig.users.admin)) ? dashboardConfig.users.adminProfile : null;
  const mine = snap.users[viewer.name];
  const version = mine?.photo;
  const photo = version ? photoUrl(viewer.name, version) : (profile?.photo ?? null);
  return {
    name: viewer.name, display: mine?.name ?? profile?.name ?? viewer.name, all: viewer.all, admin: viewer.admin, legacy: viewer.legacy, scope: viewerScope(viewer),
    profile: profile ? { ...profile, photo: photo ?? profile.photo, name: mine?.name ?? profile.name } : null,
    repPhotos: Object.fromEntries(Object.entries(snap.users).flatMap(([id, c]) => (id.startsWith("rep:") && c.photo ? [[id.slice(4), photoUrl(id, c.photo)]] : []))),
    repNames: Object.fromEntries(Object.entries(snap.users).flatMap(([id, c]) => (id.startsWith("rep:") && c.name ? [[id.slice(4), c.name]] : []))),
    role: roleTag(viewer, snap.users[viewer.name]),
    photo, control: seesControl(viewer), sells: sellAccounts(viewer), hide: viewer.admin ? [] : [...(viewer.control?.hide ?? []), "control.users"], manage: MANAGE_IDS.filter((id) => manages(viewer, id)), settings,
    can: Object.fromEntries(ACTIONS.map((a) => [a.id, can(viewer, a.id)])) as Record<ActionId, boolean>,
  };
}
// 🎭 نفس حساب «المستخدمين والصلاحيات» (الافتراضي من config + الفرق المتخزن) - the same calculation as the users page (config's defaults + the stored difference)
function roleTag(viewer: Viewer, stored: UserControl | undefined): RoleTag | null {
  if (viewer.legacy) return null;
  const base = viewerFor(viewer.name);
  if (!base) return null;
  if (base.admin) return { id: "primary", all: true };
  const user = { screens: base.screens, manager: isManager(base.name), sells: sellAccounts(base), actions: Object.fromEntries(ACTIONS.map((a) => [a.id, actionDefault(base, a.id)])) as Record<ActionId, boolean> };
  return { id: roleOf(user, draftOf(user, stored ?? {})), all: base.all };
}
// v = نسخة الصورة، r=2 = المتصفحات كانت محتفظة بصور قديمة تحت أرقام جديدة (كاش Next) - v = the photo's version; r=2: browsers had kept old photos under new versions
export const photoUrl = (who: string, version: string) => `/api/control/photo?u=${encodeURIComponent(who)}&r=2&v=${version}`;
