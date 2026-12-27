// 👁️ المعاينة على السيرفر: من الكوكيز نفسها (مش من هيدر) - the preview on the server: from the cookies themselves, never a header
import { cookies } from "next/headers";
import { viewerFromTokenSync, type Viewer } from "./access";
import { signSession } from "./session";
import { DASHBOARD_COOKIE } from "./session-token";
import { mayViewAs, parseViewAs, VIEW_AS_COOKIE, viewAsState, viewAsText, type ViewAs } from "./view-as";

type Jar = { get(name: string): { value: string } | undefined };
// الداخل فعلا (من غير المعاينة) - who is really signed in (ignoring the preview)
export const realViewer = (jar: Jar): Viewer | null => viewerFromTokenSync(jar.get(DASHBOARD_COOKIE)?.value, signSession);
export function viewAsOf(jar: Jar): ViewAs | null {
  const value = jar.get(VIEW_AS_COOKIE)?.value;
  if (!value) return null;
  const real = realViewer(jar);
  if (!mayViewAs(real)) return null; // الكوكي ملوش معنى من غير دخول الأدمن - meaningless without the admin's login
  const token = parseViewAs(value);
  return viewAsState(real, token, token && signSession(viewAsText(real.name, token.target, token.start)));
}
// للصفحات: بداية المعاينة أو null - for pages: the preview's start, or null
export const pageViewAs = (): number | null => viewAsOf(cookies())?.start ?? null;
// الطلب الحالي معاينة؟ (برّه طلب = لأ) - is the current request a preview? (outside a request = no)
export function viewAsNow(): boolean {
  let jar: Jar;
  try {
    jar = cookies();
  } catch {
    return false;
  }
  return !!viewAsOf(jar);
}
