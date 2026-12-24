// 🔄 «تحديث البيانات» من الداشبورد / التطبيق: الطلب جاي بـ x-dash-refresh: 1 = كل كاش السيرفر بيتعدّى (ERPNext + Neon) والنتيجة
// الجديدة بتتحفظ للي بعده. برّه طلب (سكريبت / build) = false
// The dashboard's / app's "refresh data": a request carrying x-dash-refresh: 1 skips every server cache (ERPNext + Neon) and
// the fresh result is stored for the next ones. Outside a request (a script / the build) = false
import { headers } from "next/headers";

export const REFRESH_HEADER = "x-dash-refresh";
export function noCache(): boolean {
  try {
    return headers().get(REFRESH_HEADER) === "1";
  } catch {
    return false;
  }
}
