// لينكات المشاركة (/v/<token>): كل لينك بيفتح صفحات نطاق واحد بس، قراية بس، من غير باسورد
// التوكنات في متغير البيئة SHARE_LINKS بس (JSON: token → scope) — عمرها ما بتتكتب في الكود (الريبو public)
// الملف ده من غير أي import من Node عشان الـ middleware (Edge) والسيرفر والمتصفح يستخدموه
// Share links (/v/<token>): each link opens one scope's pages only, read-only, without the password. Tokens live only
// in the SHARE_LINKS env var (JSON: token → scope), never in the code (the repo is public). No Node imports on purpose:
// the middleware (Edge), the server and the browser all use this file

export type ShareScopeId = "attendance" | "operations" | "sales" | "money";

export interface ShareScope {
  id: ShareScopeId;
  title: string; // اسم النطاق بالعربي - the scope's Arabic name
  tiles: string[]; // كروت صفحة البداية (ids من home.tiles) - launcher tiles (ids from home.tiles)
  pages: string[]; // صفحات الداشبورد (?page=…) - dashboard pages
  routes: string[]; // صفحات برّه الداشبورد (زي /customers) - pages outside the dashboard (like /customers)
  views: string[]; // شاشات ?view=… - ?view=… screens
  treasury: boolean; // لوحة الخزنة الرئيسية - the main treasury panel
  apis: string[]; // الـ APIs المسموحة (GET بس)، المسار بالظبط أو اللي تحته - allowed APIs (GET only), exact path or below it
}

export const SHARE_SCOPES: Record<ShareScopeId, ShareScope> = {
  attendance: {
    id: "attendance",
    title: "الحضور",
    tiles: ["main"],
    pages: ["main"],
    routes: [],
    views: [],
    treasury: false,
    apis: ["/api/dashboard", "/api/attendance/details", "/api/reps/attendance"],
  },
  operations: {
    id: "operations",
    title: "التشغيل",
    tiles: ["suppliers", "production", "stock"],
    pages: ["suppliers", "production", "stock"],
    routes: [],
    views: [],
    treasury: false,
    apis: ["/api/dashboard", "/api/production", "/api/kiln-status", "/api/suppliers", "/api/stock/details"],
  },
  sales: {
    id: "sales",
    title: "المبيعات",
    tiles: ["customers", "sales"],
    pages: ["sales"],
    routes: ["/customers"],
    views: [],
    treasury: false,
    apis: [
      "/api/dashboard",
      "/api/sales/reps",
      "/api/sales/rep",
      "/api/sales/receipt",
      "/api/sales/transfers",
      "/api/sales/cancel-requests",
      "/api/customers",
      "/api/customers/details",
      "/api/customers/search",
      "/api/activity/details", // فواتير البيع بس (QUERY_RULES) - sales invoices only
    ],
  },
  money: {
    id: "money",
    title: "الفلوس",
    tiles: ["treasury", "wallets", "debtors", "charity"],
    pages: ["wallets", "charity"],
    routes: [],
    views: ["debtors"],
    treasury: true,
    apis: ["/api/dashboard", "/api/account/details", "/api/charity/details", "/api/debtors"],
  },
};

// /api/customers بيسمح بـ /api/customers بالظبط بس؛ اللي تحته لازم يتكتب لوحده (عشان export / link-sheet يفضلوا ممنوعين)
// Exact paths, plus sub-paths only where the entry itself is a "folder" listed below (so /api/customers does not open
// /api/customers/export)
const PREFIX_APIS = new Set(["/api/suppliers", "/api/sales/transfers", "/api/kiln-status"]);

export const SHARE_TOKEN_COOKIE = "share-token";
export const SHARE_PATH = "/v/";
export const MIN_TOKEN_LENGTH = 32;

// SHARE_LINKS → token → scope (التوكنات القصيرة أو النطاقات الغلط بتتشال) - short tokens / unknown scopes are dropped
export function shareLinks(raw = process.env.SHARE_LINKS): Map<string, ShareScopeId> {
  const out = new Map<string, ShareScopeId>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [token, scope] of Object.entries(parsed)) {
      if (token.length >= MIN_TOKEN_LENGTH && /^[A-Za-z0-9_-]+$/.test(token) && typeof scope === "string" && scope in SHARE_SCOPES) {
        out.set(token, scope as ShareScopeId);
      }
    }
  } catch {
    console.error("[share] SHARE_LINKS is not valid JSON");
  }
  return out;
}

// مقارنة بوقت ثابت (من غير crypto عشان الـ Edge) - constant-time compare (no crypto, for the Edge)
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function scopeOfToken(token: string | undefined | null): ShareScopeId | null {
  if (!token || token.length < MIN_TOKEN_LENGTH) return null;
  let found: ShareScopeId | null = null;
  shareLinks().forEach((scope, known) => {
    if (sameString(known, token)) found = scope;
  });
  return found;
}

// APIs عامة بتتقيد بالـ query: تفاصيل المستند للينك المبيعات = فاتورة بيع بس
// Generic APIs narrowed by their query: document details for the sales link = a sales invoice only
const QUERY_RULES: Record<string, (query: URLSearchParams) => boolean> = {
  "/api/activity/details": (q) => q.get("doctype") === "Sales Invoice",
};

export function shareApiAllowed(scope: ShareScopeId, pathname: string, method: string, query: URLSearchParams = new URLSearchParams()): boolean {
  if (method !== "GET" && method !== "HEAD") return false; // قراية بس - read-only
  const path = pathname.replace(/\/+$/, "");
  const listed = SHARE_SCOPES[scope].apis.some((api) => path === api || (PREFIX_APIS.has(api) && path.startsWith(`${api}/`)));
  return listed && (QUERY_RULES[path]?.(query) ?? true);
}

// صفحة الداشبورد مسموحة للنطاق؟ (home دايما) - is this dashboard page allowed for the scope? (home always)
export const sharePageAllowed = (scope: ShareScopeId, page: string) => page === "home" || SHARE_SCOPES[scope].pages.includes(page);
