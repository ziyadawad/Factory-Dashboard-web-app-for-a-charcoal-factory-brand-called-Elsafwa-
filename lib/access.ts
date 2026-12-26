// 👤 دخول الداشبورد بالمستخدمين + صلاحيات كل واحد (الشاشات والـ APIs). الملف ده من غير أي import من Node عشان
// الـ middleware (Edge) والسيرفر والمتصفح يستخدموه. الباسوردات في DASHBOARD_USERS بس (JSON {"username":"password"})،
// والكوكي فيه اسم المستخدم + الانتهاء + توقيع HMAC (SESSION_SECRET) فوق الباسورد: تغيير الباسورد = خروج المستخدم ده
// Dashboard user logins + each one's permissions (screens and APIs). No Node imports: the Edge middleware, the server
// and the browser all use it. Passwords live only in DASHBOARD_USERS (JSON {"username":"password"}); the cookie holds the
// username + expiry + an HMAC (SESSION_SECRET) over the password too, so changing a password logs that user out
import { dashboardConfig } from "@/config/dashboard.config";
import { seesNewCustomers } from "./new-customers-types";

// ===== الشاشات - the screens =====
export type ScreenId = "main" | "treasury" | "wallets" | "debtors" | "charity" | "suppliers" | "production" | "stock" | "sales" | "customers" | "month" | "whatsapp";
export const SCREEN_IDS: ScreenId[] = ["main", "treasury", "wallets", "debtors", "charity", "suppliers", "production", "stock", "sales", "customers", "month", "whatsapp"];

export interface ScreenDef {
  title: string;
  tiles: string[]; // كروت الرئيسية - launcher tiles
  pages: string[]; // ?page=… - dashboard pages
  routes: string[]; // صفحات برّه الداشبورد - pages outside the dashboard
  views: string[]; // ?view=…
  treasury: boolean; // لوحة الخزنة الرئيسية - the main treasury panel
  sections: string[]; // أجزاء /api/dashboard اللي بتفضل - the /api/dashboard sections kept
  apis: string[]; // APIs (المسار بالظبط، أو "…/*" = هو واللي تحته) - exact path, or "…/*" = it and below
}

const SALES_INVOICE_DETAILS = "/api/activity/details?doctype=Sales Invoice";
export const SCREENS: Record<ScreenId, ScreenDef> = {
  main: {
    title: "الحضور",
    tiles: ["main"],
    pages: ["main"],
    routes: [],
    views: [],
    treasury: false,
    sections: ["attendance"],
    apis: ["/api/attendance/details", "/api/reps/attendance", "/api/salaries/*", "/api/hr-reports"],
  },
  treasury: {
    title: "الخزنة الرئيسية",
    tiles: ["treasury"],
    pages: [],
    routes: [],
    views: [],
    treasury: true,
    sections: ["treasury"],
    apis: ["/api/account/details", "/api/account/search", "/api/activity", "/api/activity/details", "/api/duplicates", "/api/sales/treasuries", "/api/sales/treasuries/ledger", "/api/sales/treasuries/days"],
  },
  wallets: {
    title: "انستا والمحافظ",
    tiles: ["wallets"],
    pages: ["wallets"],
    routes: [],
    views: [],
    treasury: false,
    sections: ["wallets"],
    apis: ["/api/account/details?wallet", "/api/wallets/receipts"], // حسابات المحافظ بس + 📥 دخول من المناديب - wallet accounts only + rep receipts
  },
  debtors: { title: "المدينون المتنوعون", tiles: ["debtors"], pages: [], routes: [], views: ["debtors"], treasury: false, sections: [], apis: ["/api/debtors"] },
  charity: { title: "الصدقات", tiles: ["charity"], pages: ["charity"], routes: [], views: [], treasury: false, sections: ["charity"], apis: ["/api/charity/details"] },
  suppliers: { title: "الموردين", tiles: ["suppliers"], pages: ["suppliers"], routes: [], views: [], treasury: false, sections: [], apis: ["/api/suppliers/*"] },
  production: {
    title: "الإنتاج والأفران",
    tiles: ["production"],
    pages: ["production"],
    routes: [],
    views: [],
    treasury: false,
    sections: ["kilns", "stock"],
    apis: ["/api/production", "/api/kiln-status/*", "/api/scale/live", "/api/duplicates", "/api/stock/details"],
  },
  stock: { title: "أرصدة المخازن", tiles: ["stock"], pages: ["stock"], routes: [], views: [], treasury: false, sections: ["stock"], apis: ["/api/stock/details"] },
  sales: {
    title: "مبيعات المناديب",
    tiles: ["sales"],
    pages: ["sales"],
    routes: [],
    views: [],
    treasury: false,
    sections: ["sales"],
    apis: [
      "/api/sales/reps",
      "/api/sales/rep",
      "/api/sales/day-report",
      "/api/sales/treasuries",
      "/api/sales/treasuries/ledger",
      "/api/sales/treasuries/days",
      "/api/wallets/receipts",
      "/api/sales/receipt",
      "/api/sales/transfers/*",
      "/api/sales/collections",
      "/api/sales/cancel-requests",
      "/api/sales/addons",
      "/api/sales/van-loads",
      "/api/sales/order-requests",
      "/api/sales/invoice-payments",
      "/api/sales/invoice-edits",
      "/api/rep/pins-status",
      SALES_INVOICE_DETAILS,
    ],
  },
  customers: {
    title: "العملاء",
    tiles: ["customers"],
    pages: [],
    routes: ["/customers"],
    views: [],
    treasury: false,
    sections: [],
    apis: [
      "/api/customers",
      "/api/customers/details",
      "/api/customers/statement", // 📄 كشف حساب (قراية بس) - account statement (read only)
      "/api/customers/search",
      "/api/customers/basket",
      "/api/customers/export",
      "/api/customers/link-sheet",
      "/api/customers/notes",
      "/api/customers/log",
      "/api/sales/receipt",
      SALES_INVOICE_DETAILS,
    ],
  },
  month: { title: "ملخص الشهر", tiles: ["month"], pages: [], routes: [], views: ["month-summary"], treasury: false, sections: [], apis: ["/api/month-summary/*"] },
  whatsapp: { title: "واتساب", tiles: [], pages: ["whatsapp"], routes: [], views: [], treasury: false, sections: [], apis: ["/api/wa/*"] },
};

// كل مستخدم داخل: الداشبورد (متصفّي) + الدخول / الخروج - every signed-in user: the (filtered) dashboard + sign in / out
const COMMON_APIS = ["/api/dashboard", "/api/auth/*"];
// صفحة الأدمن بس - the admin page only
const ADMIN_APIS = ["/api/audit/*", "/api/sales/collection-delete"];

// ===== عمليات الفلوس: لـ "ALL" بس - money actions: "ALL" users only =====
// (path + methods). تأكيد / رفض التحويل الآجل = Payment Entry → فلوس - confirming a later transfer posts money
export const MONEY_ACTIONS: { path: string; methods: string[]; label: string }[] = [
  { path: "/api/sales/treasuries/settle", methods: ["POST"], label: "⬆️ توريد للخزنة الرئيسية من خزنة مندوب" },
  { path: "/api/sales/invoice-payments", methods: ["POST"], label: "تغيير طريقة الدفع" },
  { path: "/api/sales/invoice-edits", methods: ["POST"], label: "تعديل فاتورة (خصم / مرتجع / آجل / دفعة)" },
  { path: "/api/sales/collection-edits", methods: ["POST"], label: "تعديل تحصيل (طريقة الدفع / المبلغ / خصم تسوية)" },
  { path: "/api/sales/debt-review", methods: ["POST"], label: "📋 مديونيات مش في الكشف (تعديل / تصفير / تمام)" },
  { path: "/api/sales/transfers", methods: ["POST", "DELETE"], label: "تأكيد / رفض / مسح طلب تحويل آجل" },
];
// عمليات بتتعرف من الـ body (السيرفر بيفحصها في الـ route): مسح / دمج عميل من ERPNext - body-level (checked in the route)
export const ALL_ONLY_BODY_ACTIONS: Record<string, string[]> = {
  "/api/customers/basket": ["erpDelete", "merge"],
};

// ===== المستخدمين - the users =====
export type Viewer = { name: string; legacy: boolean; all: boolean; admin: boolean; screens: ScreenId[] };

export const normalizeUser = (raw: unknown) => (typeof raw === "string" ? raw.trim().toLowerCase() : "");
const USER_SHAPE = /^[a-z0-9_.-]{1,32}$/;

// DASHBOARD_USERS → اسم المستخدم (صغير) ← الباسورد - username (lowercase) → password
export function dashboardUsers(raw = process.env.DASHBOARD_USERS): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [name, password] of Object.entries(parsed)) {
      const user = normalizeUser(name);
      if (USER_SHAPE.test(user) && typeof password === "string" && password.length >= 4) out.set(user, password);
    }
  } catch {
    console.error("[access] DASHBOARD_USERS is not valid JSON");
  }
  return out;
}
export const legacyPassword = () => (dashboardConfig.users.legacyPassword ? process.env.DASHBOARD_PASSWORD || null : null);
// فيه دخول متظبط أصلا؟ (لو لأ = تجربة محلية: مفتوح) - is any login configured? (if not = local dev: open)
export const loginConfigured = () => dashboardUsers().size > 0 || !!process.env.DASHBOARD_PASSWORD;

export function viewerFor(name: string): Viewer | null {
  const user = normalizeUser(name);
  const access = (dashboardConfig.users.access as Record<string, "ALL" | string[]>)[user];
  if (!access) return null;
  const all = access === "ALL";
  const screens = all ? [...SCREEN_IDS] : access.filter((s): s is ScreenId => (SCREEN_IDS as string[]).includes(s));
  if (!all && screens.length === 0) return null;
  return { name: user, legacy: false, all, admin: all && normalizeUser(dashboardConfig.users.admin) === user, screens };
}
export const LEGACY_VIEWER: Viewer = { name: "legacy", legacy: true, all: true, admin: false, screens: [...SCREEN_IDS] };
// تجربة محلية من غير أي دخول متظبط - local dev with no login configured
export const DEV_VIEWER: Viewer = { name: "dev", legacy: true, all: true, admin: true, screens: [...SCREEN_IDS] };

// ===== الكوكي - the session cookie =====
// u2.<user>.<exp ms>.<hmac(secret, dashuser:v2:<user>:<exp>:<password>)>  (القديم = 64 hex بتاع الباسورد الواحد - the old = 64 hex)
export const userTokenText = (user: string, exp: number, password: string) => `dashuser:v2:${user}:${exp}:${password}`;
export const legacyTokenText = (password: string) => `dashboard:v2:${password}`;
export type Signer = (text: string) => string | null | Promise<string | null>;

export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeUserToken(user: string, password: string, exp: number, sign: Signer): Promise<string | null> {
  const mac = await sign(userTokenText(user, exp, password));
  return mac ? `u2.${user}.${exp}.${mac}` : null;
}

// الكوكي ← اللي محتاج يتوقّع ويتقارن (من غير توقيع) - cookie → what must be signed and compared (no signing here)
type TokenCheck = { text: string; mac: string; viewer: Viewer } | null;
function tokenCheck(value: string | undefined): TokenCheck {
  if (!value) return null;
  const m = /^u2\.([a-z0-9_.-]{1,32})\.(\d{10,16})\.([0-9a-f]{64})$/.exec(value);
  if (m) {
    const [, user, expText, mac] = m;
    const exp = Number(expText);
    if (!(exp > Date.now())) return null;
    const password = dashboardUsers().get(user);
    const viewer = viewerFor(user);
    return password && viewer ? { text: userTokenText(user, exp, password), mac, viewer } : null;
  }
  const legacy = legacyPassword();
  if (legacy && /^[0-9a-f]{64}$/.test(value)) return { text: legacyTokenText(legacy), mac: value, viewer: LEGACY_VIEWER };
  return null;
}
// الكوكي ← المستخدم (null = مش داخل). تجربة محلية من غير دخول متظبط = مفتوح - cookie → the viewer (null = not signed in)
export async function viewerFromToken(value: string | undefined, sign: Signer): Promise<Viewer | null> {
  if (!loginConfigured()) return process.env.NODE_ENV === "production" ? null : DEV_VIEWER;
  const check = tokenCheck(value);
  if (!check) return null;
  const expected = await sign(check.text);
  return expected && sameText(check.mac, expected) ? check.viewer : null;
}
// نفس الحاجة بتوقيع متزامن (السيرفر) - the same with a synchronous signer (the server)
export function viewerFromTokenSync(value: string | undefined, sign: (text: string) => string | null): Viewer | null {
  if (!loginConfigured()) return process.env.NODE_ENV === "production" ? null : DEV_VIEWER;
  const check = tokenCheck(value);
  if (!check) return null;
  const expected = sign(check.text);
  return expected && sameText(check.mac, expected) ? check.viewer : null;
}

// ===== الصلاحيات - permissions =====
export const isAdminApi = (path: string) => ADMIN_APIS.some((api) => matches(api, path));
// 📅 تغيير تاريخ العملية: أي حد عنده صفحة مبيعات المناديب (والـ "ALL") — مش لينك مشاركة. بيتسجل في سجل العمليات
// Changing an operation's date: anyone with the reps' sales page (and "ALL" users) — never a share link. Logged
export const DATE_MOVE_API = "/api/audit/move";
export const canMoveDates = (viewer: Pick<Viewer, "all" | "legacy" | "screens">) => !viewer.legacy && (viewer.all || viewer.screens.includes("sales"));
// 📥 تأكيد فلوس المحافظ من المناديب: أي حد عنده صفحة الخزن والمحافظ — مش لينك مشاركة. بيتسجل (مين / إمتى)
// Confirming reps' wallet receipts: anyone with the wallets page — never a share link. Logged (who / when)
export const WALLET_CONFIRM_API = "/api/wallets/receipts";
export const canConfirmWallets = (viewer: Pick<Viewer, "all" | "legacy" | "screens">) => !viewer.legacy && (viewer.all || viewer.screens.includes("wallets"));
// 📑 تقارير جاهزة: الأسامي اللي في readyReports.users بس (مش كل الـ "ALL" ولا لينكات)، والتعديل / الإخفاء للأدمن بس (بيتفحص في الـ route)
// Ready reports: only the names in readyReports.users (not every "ALL" user, no links); overrides / hiding: admin only (checked in the route)
export const READY_REPORTS_API = "/api/ready-reports";
export const canReadyReports = (viewer: Pick<Viewer, "name" | "legacy">) =>
  viewer === DEV_VIEWER || (!viewer.legacy && dashboardConfig.readyReports.users.map(normalizeUser).includes(viewer.name));
function matches(api: string, path: string): boolean {
  const base = api.split("?")[0];
  if (base.endsWith("/*")) {
    const root = base.slice(0, -2);
    return path === root || path.startsWith(`${root}/`);
  }
  return path === base;
}
function queryOk(api: string, path: string, query: URLSearchParams): boolean {
  const rule = api.split("?")[1];
  if (!rule) return true;
  if (rule === "wallet") return walletAccounts().has(query.get("account") ?? "");
  const [k, v] = rule.split("=");
  return query.get(k) === v;
}
export const walletAccounts = () => new Set(dashboardConfig.wallets.accounts.map((a) => a.accountNumber));

export const isMoneyAction = (path: string, method: string) => MONEY_ACTIONS.some((a) => a.path === path && a.methods.includes(method.toUpperCase()));

// الـ API ده مسموح للمستخدم ده؟ - is this API allowed for this viewer?
export function apiAllowed(viewer: Viewer, pathname: string, method: string, query: URLSearchParams = new URLSearchParams()): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === DATE_MOVE_API) return canMoveDates(viewer) || viewer.admin;
  if (isAdminApi(path)) return viewer.admin;
  if (path === READY_REPORTS_API) return canReadyReports(viewer);
  if (path === "/api/customers/new") return seesNewCustomers(viewer); // 🆕 العملاء الجدد (القرار للأدمن: في الـ route) - new customers (deciding: checked in the route)
  if (path === WALLET_CONFIRM_API && method.toUpperCase() === "POST") return canConfirmWallets(viewer);
  if (viewer.all) return true;
  if (COMMON_APIS.some((api) => matches(api, path))) return true;
  if (isMoneyAction(path, method)) return false;
  const apis = viewer.screens.flatMap((s) => SCREENS[s].apis);
  // نفس المسار ممكن يتكرر بقواعد مختلفة: يكفي واحدة - the same path may repeat with different rules: one is enough
  return apis.some((api) => matches(api, path) && queryOk(api, path, query));
}

// النطاق للواجهة (زي لينكات المشاركة): مجموع شاشات المستخدم - the UI scope (like share links): the union of its screens
export interface ScopeView {
  id: string;
  title: string;
  tiles: string[];
  pages: string[];
  routes: string[];
  views: string[];
  treasury: boolean;
  apis: string[];
  base: string; // "" = مفيش إعادة توجيه للروابط (مش لينك مشاركة) - "" = no link rewriting (not a share link)
}
export function viewerScope(viewer: Viewer): ScopeView | null {
  if (viewer.all) return null;
  const defs = viewer.screens.map((s) => SCREENS[s]);
  // ترتيب الكروت زي الرئيسية - tiles in the launcher's order
  const order = dashboardConfig.home.tiles.map((t) => t.id);
  const tiles = order.filter((id) => defs.some((d) => d.tiles.includes(id)));
  return {
    id: "user",
    title: viewer.name,
    tiles,
    pages: defs.flatMap((d) => d.pages),
    routes: defs.flatMap((d) => d.routes),
    views: defs.flatMap((d) => d.views),
    treasury: defs.some((d) => d.treasury),
    apis: defs.flatMap((d) => d.apis),
    base: "",
  };
}

// صفحة الداشبورد مسموحة؟ (home دايما، audit للأدمن بس) - a dashboard page allowed? (home always; audit admin only)
export function pageAllowed(viewer: Viewer, page: string): boolean {
  if (page === "home") return true;
  const def = dashboardConfig.pages.list.find((p) => p.id === page);
  if (def?.adminOnly) return viewer.admin;
  if (viewer.all) return true;
  return viewer.screens.some((s) => SCREENS[s].pages.includes(page));
}
export const viewAllowed = (viewer: Viewer, view: string) => viewer.all || viewer.screens.some((s) => SCREENS[s].views.includes(view));
export const routeAllowed = (viewer: Viewer, route: string) => route === "/home" || viewer.all || viewer.screens.some((s) => SCREENS[s].routes.includes(route));
export const treasuryAllowed = (viewer: Viewer) => viewer.all || viewer.screens.some((s) => SCREENS[s].treasury);

// أول شاشة مسموحة (للتحويل لما يفتح لينك ممنوع) - the first allowed screen (redirect target for a forbidden URL)
export function firstScreenHref(viewer: Viewer): string {
  if (viewer.all) return "/?page=home";
  const tile = dashboardConfig.home.tiles.find((t) => viewer.screens.some((s) => SCREENS[s].tiles.includes(t.id)));
  if (tile) return tile.href;
  const page = viewer.screens.flatMap((s) => SCREENS[s].pages)[0];
  return page ? `/?page=${page}` : "/?page=home";
}

// أجزاء /api/dashboard اللي بتفضل للمستخدم - the /api/dashboard sections kept for this viewer
export const viewerSections = (viewer: Viewer) => new Set(viewer.screens.flatMap((s) => SCREENS[s].sections));

// ===== APIs ليها دخول لوحدها (تطبيق المناديب، الأوبريتر، الموقع، الأجهزة) - the middleware سايبها للـ route =====
// APIs with their own auth (rep app, operator, website, devices): the middleware leaves them to the route
const OWN_AUTH = [
  "/api/auth/*",
  "/api/operator/*",
  "/api/order-requests/*",
  "/api/rep/version",
  "/api/wa/ingest",
  "/api/wa/outbox",
  "/api/wa/upload",
  "/api/customers/import-drafts",
  "/api/scale/pending",
  "/api/ready-reports/cron", // ⏰ Vercel Cron: مبيرجعش أي أرقام - returns no numbers
];
export function ownAuthApi(path: string, method: string): boolean {
  if (OWN_AUTH.some((api) => matches(api, path))) return true;
  // تطبيق المناديب (ما عدا حالة الأرقام السرية: دي للداشبورد) - the rep app (except the PINs status: that's the dashboard's)
  if (path.startsWith("/api/rep/") && path !== "/api/rep/pins-status") return true;
  // أجهزة المصنع بتبعت بسر (x-it-secret) - factory devices post with a secret
  if (method === "POST" && (path === "/api/it/status" || path === "/api/scale/live")) return true;
  return false;
}
