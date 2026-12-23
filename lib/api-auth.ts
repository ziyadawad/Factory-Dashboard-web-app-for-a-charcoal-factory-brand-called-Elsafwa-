import { NextRequest, NextResponse } from "next/server";
import { shareDecision, shareDenied } from "./share";
import { viewerAccessError } from "./viewer";

// ممنوع أي كاش (لا CDN ولا المتصفح) عشان كل طلب يعدي على فحص الدخول - no cache anywhere: every request is checked
export const NO_STORE = { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" };

// الـ middleware مش بيحمي /api، فطلبات المرتبات لازم يبقى معاها كوكي الدخول بتاع الشاشة
// The middleware skips /api, so salary requests must carry the dashboard login cookie.
// null = مسموح، غير كده = الرد اللي يترجع - null = allowed, otherwise the response to return
export function salaryAuthError(request: NextRequest): NextResponse | null {
  // لينك مشاركة: نطاقه بس - a share link: its scope only
  const share = shareDecision(request);
  if (share === "allow") return null;
  if (share === "deny") return shareDenied();
  // المستخدم داخل ومن صلاحياته (الشاشة / الفلوس / الأدمن) - signed in and within the viewer's permissions
  return viewerAccessError(request);
}

// رد ملف Excel باسم عربي - an Excel file response with an Arabic file name
export function xlsxResponse(buffer: ArrayBuffer, fileName: string): NextResponse {
  return new NextResponse(buffer, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}

// زي الـ middleware بالظبط: لازم مستخدم داخل والـ API ده من صلاحياته (من غير أي دخول متظبط = تجربة محلية: مسموح)
// Same rule as the middleware: a signed-in user whose permissions include this API (no login configured = local dev)
export function dashboardAuthError(request: NextRequest): NextResponse | null {
  const share = shareDecision(request);
  if (share === "allow") return null;
  if (share === "deny") return shareDenied();
  return viewerAccessError(request);
}
