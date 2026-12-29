// 🔄 «تحديث البيانات» من الداشبورد / التطبيق: الطلب جاي بـ x-dash-refresh: 1 = كل كاش السيرفر بيتعدّى (ERPNext + Neon) والنتيجة
// الجديدة بتتحفظ للي بعده. برّه طلب (سكريبت / build) = false
// The dashboard's / app's "refresh data": a request carrying x-dash-refresh: 1 skips every server cache (ERPNext + Neon) and
// the fresh result is stored for the next ones. Outside a request (a script / the build) = false
import { headers } from "next/headers";
import { lastWrite } from "./last-write";

export const REFRESH_HEADER = "x-dash-refresh";
// at = النسخة اللي في الذاكرة خلصت تحميل إمتى: أقدم من آخر كتابة (+10 ثواني لتحميل كان بدأ قبلها) = بتتقري من جديد
// at = when the memory copy finished loading: older than the last write (+10 s for a load that had started before it) = reloaded
export const WRITE_GRACE_MS = 10_000;
export function noCache(at?: number): boolean {
  if (at !== undefined && at < lastWrite() + WRITE_GRACE_MS) return true;
  try {
    return headers().get(REFRESH_HEADER) === "1";
  } catch {
    return false;
  }
}
