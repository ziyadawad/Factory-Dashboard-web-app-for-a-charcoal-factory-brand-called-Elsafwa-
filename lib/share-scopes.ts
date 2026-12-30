// لينكات المشاركة (/link/<اللينك>): كل لينك بيفتح صفحات نطاق واحد بس، من غير باسورد، وصفحاته زي الداشبورد الأصلي
// بالظبط (كل الأزرار). القيد الوحيد: صفحات النطاق وAPIs بتاعته بس
// التوكنات في متغير البيئة SHARE_LINKS بس (JSON: token → scope) — عمرها ما بتتكتب في الكود (الريبو public)
// الملف ده من غير أي import من Node عشان الـ middleware (Edge) والسيرفر والمتصفح يستخدموه
// Share links (/link/<link>): each link opens one scope's pages only, without the password, identical to the main
// dashboard (every button). The only restriction: its scope's pages and APIs. Tokens live only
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
  apis: string[]; // الـ APIs المسموحة (أي method)، المسار بالظبط أو اللي تحته - allowed APIs (any method), exact path or below it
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
    apis: ["/api/dashboard", "/api/attendance/details", "/api/reps/attendance", "/api/salaries", "/api/hr-reports"],
  },
  operations: {
    id: "operations",
    title: "التشغيل",
    tiles: ["suppliers", "production", "stock"],
    pages: ["suppliers", "production", "stock"],
    routes: [],
    views: [],
    treasury: false,
    apis: ["/api/dashboard", "/api/production", "/api/kiln-status", "/api/suppliers", "/api/stock/details", "/api/stock/board", "/api/scale/live", "/api/month-summary", "/api/duplicates"],
  },
  sales: {
    id: "sales",
    title: "المبيعات",
    tiles: ["customers", "sales", "website"],
    pages: ["sales", "customers", "website"],
    routes: ["/customers"],
    views: [],
    treasury: false,
    apis: [
      "/api/dashboard",
      "/api/sales/reps",
      "/api/sales/rep",
      "/api/sales/day-report",
      "/api/sales/treasuries", // 💼 خزن المناديب (الأرصدة بس، التصفير من الدخول الرئيسي بس) - balances only; settling is main-login only
      "/api/sales/treasuries/ledger", // 📒 كشف خزنة مندوب (قراية بس) - a rep's cash ledger (read only)
      "/api/sales/receipt",
      "/api/sales/transfers",
      "/api/sales/collections", // 💵 التحصيلات (قراية بس: GET بس) - collections (read only: GET only)
      "/api/sales/cancel-requests",
      "/api/sales/addons", // ✏️ التعديلات (الإضافات على الفواتير) + «تم الاطلاع» - add-ons to invoices + «seen»
      "/api/sales/van-loads",
      "/api/sales/order-requests",
      "/api/customers",
      "/api/customers/details",
      "/api/customers/statement", // 📄 كشف حساب (قراية بس) - account statement (read only)
      "/api/customers/search",
      "/api/customers/basket",
      "/api/customers/export",
      "/api/customers/link-sheet",
      "/api/customers/notes",
      "/api/activity/details", // فواتير البيع بس (QUERY_RULES) - sales invoices only
      "/api/sales/invoice-payments", // 💳 طريقة الدفع (قراية بس؛ التغيير من الدخول الرئيسي بس) - read only; changing is main-login only
    ],
  },
  money: {
    id: "money",
    title: "الفلوس",
    tiles: ["treasury", "wallets", "debtors", "charity"],
    pages: ["treasury", "wallets", "debtors", "charity"],
    routes: [],
    views: ["debtors"],
    treasury: true,
    apis: ["/api/dashboard", "/api/account/details", "/api/account/search", "/api/charity/details", "/api/debtors", "/api/duplicates", "/api/sales/treasuries", "/api/sales/treasuries/ledger"],
  },
};

// /api/customers بيسمح بـ /api/customers بالظبط بس؛ اللي تحته لازم يتكتب لوحده (عشان export / link-sheet يفضلوا ممنوعين)
// Exact paths, plus sub-paths only where the entry itself is a "folder" listed below (so /api/customers does not open
// /api/customers/export)
const PREFIX_APIS = new Set(["/api/suppliers", "/api/sales/transfers", "/api/kiln-status", "/api/salaries", "/api/month-summary"]);

// لينك المشاركة: /link/<النطاق>-<12 حرف عشوائي على الأقل> (اللينكات في متغير البيئة SHARE_LINKS بس: JSON لينك → نطاق)
// A share link: /link/<scope>-<at least 12 random characters> (links live only in the SHARE_LINKS env var: JSON link → scope)
export const SHARE_PATH = "/link/";
export const LEGACY_SHARE_PATH = "/v/"; // اللينكات القديمة: "اللينك ده مش شغال" - the old links: "اللينك ده مش شغال"
export const LEGACY_SHARE_COOKIE = "share-token"; // كوكي اللينكات القديمة: بيتمسح ومبيتقريش - the old links' cookie: deleted, never read
// الهيدر اللي الـ middleware بيبعت فيه اللينك للصفحة / الـ API بعد ما يفحصه (والسيرفر بيفحصه تاني)
// The header the middleware passes the link in to the page / API after checking it (the server checks it again)
export const SHARE_HEADER = "x-share-link";
export const MIN_RANDOM_LENGTH = 12;
const TOKEN_SHAPE = new RegExp(`^(attendance|operations|sales|money)-[A-Za-z0-9]{${MIN_RANDOM_LENGTH},64}$`);

// اللينكات من متغير البيئة (لينك غلط الشكل أو نطاقه مش زي أوله بيتشال) - the links from the env var (malformed or
// with a scope that doesn't match its prefix are dropped)
export function shareLinks(raw = process.env.SHARE_LINKS): Map<string, ShareScopeId> {
  const out = new Map<string, ShareScopeId>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [token, scope] of Object.entries(parsed)) {
      if (typeof scope === "string" && scope in SHARE_SCOPES && TOKEN_SHAPE.test(token) && token.startsWith(`${scope}-`)) {
        out.set(token, scope as ShareScopeId);
      }
    }
  } catch {
    console.error("[share] SHARE_LINKS is not valid JSON");
  }
  return out;
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function scopeOfToken(token: string | undefined | null): ShareScopeId | null {
  if (!token || !TOKEN_SHAPE.test(token)) return null;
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
  // أي method (زي الداشبورد الأصلي)، بس APIs النطاق بس - any method (like the main dashboard), the scope's APIs only
  if (!/^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method)) return false;
  const path = pathname.replace(/\/+$/, "");
  const listed = SHARE_SCOPES[scope].apis.some((api) => path === api || (PREFIX_APIS.has(api) && path.startsWith(`${api}/`)));
  return listed && (QUERY_RULES[path]?.(query) ?? true);
}

// صفحة الداشبورد مسموحة للنطاق؟ (home دايما) - is this dashboard page allowed for the scope? (home always)
export const sharePageAllowed = (scope: ShareScopeId, page: string) => page === "home" || SHARE_SCOPES[scope].pages.includes(page);

// رابط جوه لينك المشاركة: "/" و"/?page=…" و"/customers…" ← تحت /link/<اللينك> - a path inside a share link
export function shareUrl(base: string, path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  if (path === "/") return base;
  if (path.startsWith("/?")) return `${base}${path.slice(1)}`;
  return `${base}${path}`;
}
