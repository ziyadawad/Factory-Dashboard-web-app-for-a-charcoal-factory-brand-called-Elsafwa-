// 👁️ «شوف السيستم بعين أي يوزر» (الأدمن الأساسي بس): كوكي موقّع فيه المستخدم ووقت البداية، فوق دخول الأدمن العادي. من غير أي import من
// Node (الـ middleware والسيرفر). مفيش دخول باسم المستخدم ولا باسورد: السيرفر بيحسب صلاحياته هو من config + صفحة الإدارة، وكل كتابة مرفوضة
// "View as" (the primary admin only): a signed cookie with the user and the start time, on top of the admin's own login. No Node
// imports (middleware + server). Nobody is signed in as the user and no password is involved: the server computes that
// user's permissions, and refuses every write
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeUser, sameText, viewerFor, type Viewer } from "./access";

export const VIEW_AS_COOKIE = "view-as";
export const VIEW_AS_API = "/api/control/view-as";
export const VIEW_AS_PAGE = "/view-as";
export const VIEW_AS_BLOCKED = "ده وضع المعاينة - مفيش تنفيذ";
export const VIEW_AS_REP_URL = "/rep?va=1"; // اسم لوحده عشان كاش التطبيق ميحفظش المعاينة - its own URL, so the app's offline copy never stores a preview
export const VIEW_AS_MS = 2 * 3600_000; // بتخلص لوحدها - ends on its own

export interface ViewAsToken {
  target: string; // username أو "rep:<id>"
  start: number;
  mac: string;
}
export const viewAsText = (admin: string, target: string, start: number) => `viewas:v1:${admin}:${target}:${start}`;
export const viewAsValue = (target: string, start: number, mac: string) => `v1.${target}.${start}.${mac}`;
export function parseViewAs(value: string | undefined): ViewAsToken | null {
  const m = /^v1\.((?:rep:)?[a-z0-9_.-]{1,32})\.(\d{13})\.([0-9a-f]{64})$/.exec(value ?? "");
  return m ? { target: m[1], start: Number(m[2]), mac: m[3] } : null;
}

// ended = الكوكي موجود بس خلص أو مش سليم: الـ APIs بتقفل لحد ما الصفحة ترجع لحساب الأدمن (عمرها ما تخلط الاتنين)
// ended = the cookie is there but expired or invalid: the APIs stay shut until the page is back on the admin's own account
export interface ViewAs {
  by: string;
  target: string;
  start: number;
  end: number;
  ended: boolean;
  valid: boolean;
}
export function viewAsState(real: Viewer | null, token: ViewAsToken | null, mac: string | null): ViewAs {
  const valid = !!real && !!token && !!mac && sameText(mac, token.mac);
  const start = valid ? token!.start : 0;
  return { by: real?.name ?? "", target: valid ? token!.target : "", start, end: start + VIEW_AS_MS, ended: !valid || Date.now() >= start + VIEW_AS_MS, valid };
}
// الكوكي ليه معنى مع أي دخول حقيقي (موقّع باسمه). إنه الأدمن الأساسي بيتفحص في الـ middleware مع كل طلب وعند البداية: مش هو = ended
// The cookie means something with any real login (it is signed for that name). Being the primary admin is checked by the middleware on
// every request and at the start: anyone else = ended
export const mayHoldPreview = (real: Viewer | null): real is Viewer => !!real && !real.legacy;
// 👑 المعاينة للأدمن الأساسي بس (config users.admin): الأدمن التاني لأ - viewing as is for the primary admin only, never a second admin
export const mayViewAs = (real: Viewer | null): real is Viewer => mayHoldPreview(real) && real.name === normalizeUser(dashboardConfig.users.admin);
export const viewAsRep = (va: ViewAs | null): string | null => (va && !va.ended && va.target.startsWith("rep:") ? va.target.slice(4) : null);
export const viewAsUser = (va: ViewAs): Viewer | null => (va.ended || va.target.startsWith("rep:") ? null : viewerFor(va.target));
