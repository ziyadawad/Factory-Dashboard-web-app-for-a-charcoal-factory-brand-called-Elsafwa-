// 👤 دخول الداشبورد بالمستخدمين + صلاحيات كل واحد (الشاشات والـ APIs). الملف ده من غير أي import من Node عشان
// الـ middleware (Edge) والسيرفر والمتصفح يستخدموه. الباسوردات في DASHBOARD_USERS بس (JSON {"username":"password"})،
// والكوكي فيه اسم المستخدم + الانتهاء + توقيع HMAC (SESSION_SECRET) فوق الباسورد: تغيير الباسورد = خروج المستخدم ده
// Dashboard user logins + each one's permissions (screens and APIs). No Node imports: the Edge middleware, the server
// and the browser all use it. Passwords live only in DASHBOARD_USERS (JSON {"username":"password"}); the cookie holds the
// username + expiry + an HMAC (SESSION_SECRET) over the password too, so changing a password logs that user out
import { dashboardConfig } from "@/config/dashboard.config";
import { seesNewCustomers } from "./new-customers-types";
import { ADJUST_API } from "./hr-adjust-types";
import { ACTIONS, ADMIN_ONLY, actionsOf, isWrite, sectionsOf, type ActionId, type ManageId, type SectionId, type UserControl } from "./perms";
import { READY_DEPTS, type ReadyDeptId } from "./ready-departments";
import { currentName } from "./user-names";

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
    apis: ["/api/attendance/details", "/api/attendance/status", "/api/reps/attendance", "/api/salaries/*", "/api/hr-reports", "/api/employees", "/api/employees/photo"],
  },
  treasury: {
    title: "الخزنة الرئيسية",
    tiles: ["treasury"],
    pages: ["treasury"],
    routes: [],
    views: [],
    treasury: true,
    sections: ["treasury"],
    apis: ["/api/account/details", "/api/account/search", "/api/activity/details", "/api/duplicates", "/api/sales/treasuries", "/api/sales/treasuries/ledger", "/api/sales/treasuries/days"],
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
  debtors: { title: "المدينون المتنوعون", tiles: ["debtors"], pages: ["debtors"], routes: [], views: ["debtors"], treasury: false, sections: [], apis: ["/api/debtors/*"] },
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
    apis: ["/api/production", "/api/kiln-status/*", "/api/scale/live", "/api/duplicates", "/api/stock/details", "/api/stock/board"],
  },
  stock: { title: "أرصدة المخازن", tiles: ["stock"], pages: ["stock"], routes: [], views: [], treasury: false, sections: ["stock"], apis: ["/api/stock/details", "/api/stock/board"] },
  sales: {
    title: "مبيعات المناديب",
    tiles: ["sales", "website"],
    pages: ["sales", "website"], // 🌐 ويب سايت المصنع: الطلبات اللي كانت زرار جوه صفحة المناديب - the website page holds the orders that were a button on this page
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
      "/api/sales/van-loads/bell",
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
    pages: ["customers"], // عنوانها /customers - lives at /customers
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
  month: { title: "ملخص الشهر", tiles: ["month"], pages: ["month"], routes: [], views: ["month-summary"], treasury: false, sections: [], apis: ["/api/month-summary/*"] },
  whatsapp: { title: "واتساب", tiles: ["whatsapp"], pages: ["whatsapp"], routes: [], views: [], treasury: false, sections: [], apis: ["/api/wa/*"] },
};

// كل مستخدم داخل: الداشبورد (متصفّي) + الدخول / الخروج - every signed-in user: the (filtered) dashboard + sign in / out
const COMMON_APIS = ["/api/dashboard", "/api/auth/*", "/api/profile", "/api/item-photos", "/api/games"];
// صفحة الأدمن بس - the admin page only
const ADMIN_APIS = ["/api/customers/changes", "/api/activity", "/api/audit/*", "/api/control/*", "/api/sales/collection-delete"];

// ===== عمليات الفلوس: لـ "ALL" بس - money actions: "ALL" users only =====
// (path + methods). تأكيد / رفض التحويل الآجل = Payment Entry → فلوس - confirming a later transfer posts money
export const MONEY_ACTIONS: { path: string; methods: string[]; label: string }[] = [
  { path: "/api/sales/treasuries/settle", methods: ["POST"], label: "⬆️ توريد للخزنة الرئيسية من خزنة مندوب" },
  { path: "/api/sales/invoice-payments", methods: ["POST"], label: "تغيير طريقة الدفع" },
  { path: "/api/sales/invoice-edits", methods: ["POST"], label: "تعديل فاتورة (خصم / مرتجع / آجل / دفعة)" },
  { path: "/api/sales/collection-edits", methods: ["POST"], label: "تعديل تحصيل (طريقة الدفع / المبلغ / خصم تسوية)" },
  { path: "/api/sales/debt-review", methods: ["POST"], label: "📋 مديونيات مش في الكشف (تعديل / تصفير / تمام)" },
  { path: "/api/sales/transfers", methods: ["POST", "DELETE"], label: "تأكيد / رفض / مسح طلب تحويل آجل" },
  { path: "/api/debtors/action", methods: ["GET", "POST"], label: "💳 المدينون المتنوعون (دفع / صرف / تعديل / إلغاء / تسوية)" },
];
// عمليات بتتعرف من الـ body (السيرفر بيفحصها في الـ route): مسح / دمج عميل من ERPNext - body-level (checked in the route)
export const ALL_ONLY_BODY_ACTIONS: Record<string, string[]> = {
  "/api/customers/basket": ["erpDelete", "merge"],
};

// ===== المستخدمين - the users =====
// all = صلاحيات كاملة في config (الفلوس)؛ screens = الشاشات اللي بيشوفها فعلا؛ control = الفرق اللي الأدمن حطه من صفحة الإدارة
// all = full rights in config (money); screens = what it really sees; control = the admin's differences from the control page
export type Viewer = { name: string; legacy: boolean; all: boolean; admin: boolean; screens: ScreenId[]; control?: UserControl };
// بيشوف كل الشاشات؟ (ALL ومفيش شاشة مستخبية عنه) - sees every screen? ("ALL" with nothing hidden)
export const seesAll = (viewer: Pick<Viewer, "all" | "screens">) => viewer.all && viewer.screens.length === SCREEN_IDS.length;

// ⚙️ الفرق المتخزن فوق صلاحيات config. الأدمن الأساسي عمره ما بيتأثر، ومتوقف = null (مش داخل). أدمن تاني = role متخزن
// (withDefaultRoles بيحط اللي في config)، ومن غير المخزن مفيش أدمن تاني: عمرها ما بتزود صلاحية لما المخزن يقع
// The stored difference on top of config. The primary admin is never affected; disabled = null (not signed in). A second admin =
// the stored role (withDefaultRoles fills config's), so with no store nobody is one: an outage never adds rights
export function withControl(viewer: Viewer | null, control: UserControl | null | undefined): Viewer | null {
  if (!viewer || viewer.legacy || viewer.admin || !control) return viewer;
  if (control.off) return null;
  if (control.role === "admin") return { ...viewer, all: true, admin: true, screens: [...SCREEN_IDS], control: { role: "admin" } };
  const on = control.screens ?? {};
  return { ...viewer, screens: SCREEN_IDS.filter((s) => on[s] ?? viewer.screens.includes(s)), control };
}
export const isDefaultAdmin = (name: string) => dashboardConfig.users.admins.includes(name);
// اللي متخزن بالاسم القديم ← الجديد (لو الجديد مش متخزن)، والأدمن التاني بتاع config - rows under an old name → the new one (unless stored), and config's second admins
export function withDefaultRoles(stored: Record<string, UserControl>): Record<string, UserControl> {
  const out: Record<string, UserControl> = {};
  for (const [id, c] of Object.entries(stored)) if (currentName(id) === id || !stored[currentName(id)]) out[currentName(id)] = c;
  for (const name of dashboardConfig.users.admins) out[name] = { ...out[name], role: out[name]?.role ?? "admin" };
  return out;
}
// 🔒 «المستخدمين والصلاحيات» للأدمن بس، حتى المشاهدة - users and permissions: the admins only, even to view
export const sectionOn = (viewer: Viewer, id: SectionId) => (id === "control.users" ? viewer.admin : !viewer.control?.hide?.includes(id));
// 🎛️ بيتحكم في القسم ده من إدارة المصنع؟ الأدمن دايما، وغيره لو القسم ظاهرله والأدمن مديهوله - controls this control-page section? The admins
// always; others when it shows for them and an admin granted it
export const manages = (viewer: Viewer, id: ManageId): boolean =>
  viewer.admin || (seesControl(viewer) && !!viewer.control?.manage?.includes(id) && (id === "control.reports" ? READY_DEPTS.some((d) => can(viewer, d.action)) : sectionOn(viewer, id)));
// مسارات كل قسم: الكتابة (و any = القراية كمان) للي بيتحكم فيه - each section's paths: writing (any = reading too) needs its control
const MANAGE_APIS: { path: string; id: ManageId; any?: true }[] = [
  { path: "/api/control", id: "control.settings" }, // المستخدمين جواه للأدمن بس (في الـ route) - its user edits: admins only (in the route)
  { path: "/api/control/prices", id: "control.prices" },
  { path: "/api/control/stock", id: "control.stock" },
  { path: "/api/control/stock/preview", id: "control.stock" },
  { path: "/api/control/daily-reports", id: "control.reports", any: true },
  { path: "/api/control/wa-groups", id: "control.settings", any: true },
  { path: "/api/audit", id: "control.log" },
];
// العملية مسموحة؟ اللي الأدمن اختاره، وإلا الافتراضي بتاع config - is the action allowed? the admin's choice, else config's default
export const actionChoice = (viewer: Viewer, id: ActionId): boolean | undefined => viewer.control?.actions?.[id];
const treasurers = () => ((dashboardConfig.users as { treasurers?: string[] }).treasurers ?? []).map(normalizeUser);
export function actionDefault(viewer: Viewer, id: ActionId): boolean {
  const has = (s: ScreenId) => viewer.screens.includes(s);
  if (viewer.admin) return true;
  if (ADMIN_ONLY.has(id)) return false;
  switch (id) {
    case "wallet_confirm":
      return !viewer.legacy && (viewer.all || has("wallets"));
    case "wallet_review": // 🔍 زيها: الأدمن، واللي يديهاله - the same: the admins and whoever they grant it to
    case "treasury_entry": // ➕ الأدمن بس، واللي الأدمن يديهاله - the admins only, plus whoever they grant it to
      return false;
    case "tasweya":
      return !viewer.legacy && treasurers().includes(viewer.name);
    case "deposit":
      return !viewer.legacy && viewer.all;
    case "ready_reports":
    case "ready_hr":
    case "ready_production":
    case "ready_packing":
      return !viewer.legacy && dashboardConfig.readyReports.users.map(normalizeUser).includes(viewer.name);
    case "hr_input":
      return !viewer.legacy && dashboardConfig.readyReports.hrEditors.map(normalizeUser).includes(viewer.name);
    case "hr_employees":
      return !viewer.legacy && dashboardConfig.readyReports.hrEditors.map(normalizeUser).includes(viewer.name);
    case "new_customers":
      return seesNewCustomers(viewer);
    case "debtors_edit":
      return !viewer.legacy && viewer.all && has("debtors");
    case "van_loads":
    case "orders":
      return viewer.all || has("sales");
    // نفس اللي apiAllowed كان بيسمح بيه: طلبات الإلغاء من صفحة المناديب - as before: cancel requests from the reps' page
    case "invoice_cancel":
      return viewer.all || has("sales");
    case "customer_edit":
    case "customer_export":
      return viewer.all || has("customers");
    case "kiln_status":
      return viewer.all || has("production");
    case "wa_send":
      return viewer.all || has("whatsapp");
    default:
      return viewer.all;
  }
}
// 🔑 أبلكيشن البيع من الداشبورد بضغطة: كوكي الجلسة فيه اسم اللي فتحها، والصلاحية بتتفحص مع كل طلب (اتشالت = الجلسة بتقفل)
// The sales app opened from the dashboard in one tap: the session cookie names who opened it, and the permission is checked on every request
export const openerInCookie = (value: string | undefined): string | null => (value ?? "").split(".").slice(3).join(".") || null;
// 🏭 توريد خزنة المصنع: sales.factory.sellUsers بس - depositing the factory's box: config's sellUsers only
export const isSellUser = (viewer: Pick<Viewer, "name" | "legacy">) => !viewer.legacy && dashboardConfig.sales.factory.sellUsers.map(normalizeUser).includes(viewer.name);
// 🧾 أبلكيشن البيع: الحسابات اللي المستخدم ده بيفتحها. الأدمن = كلها، والباقي = اللي الأدمن اختاره، وإلا sellUsers = كلها وغيرهم ولا حاجة
// The sales app: the accounts this user opens. Admins = all; others = what an admin chose, else sellUsers = all and nobody else any
export const SELL_ACCOUNTS: { id: string; name: string }[] = [dashboardConfig.sales.factory, ...dashboardConfig.sales.reps].map((r) => ({ id: r.id, name: r.name }));
export function sellAccounts(viewer: Pick<Viewer, "name" | "legacy" | "admin" | "control">): string[] {
  const all = SELL_ACCOUNTS.map((a) => a.id);
  if (viewer.legacy) return [];
  if (viewer.admin) return all;
  const picked = viewer.control?.sells;
  return picked ? all.filter((id) => picked.includes(id)) : isSellUser(viewer) ? all : [];
}
// اللي فاتح التطبيق لسه مسموحله بالحساب ده وحسابه شغال؟ - may whoever opened the app still use this account, with a live login?
export function appOpenerOk(user: string, users: Record<string, UserControl>, account: string): boolean {
  const viewer = viewerFor(user);
  if (!viewer || !dashboardUsers().has(viewer.name)) return false;
  const now = withControl(viewer, users[viewer.name]);
  return !!now && sellAccounts(now).includes(account);
}
export const FACTORY_SELL_API = "/api/factory-sell";
// كارت «البيع» وصفحته والدخول بضغطة من غير رقم: اللي ليه حساب واحد على الأقل - the sell tile, its page and one-tap entry with no PIN: whoever has at least one account
export const seesFactorySell = (viewer: Parameters<typeof sellAccounts>[0]) => sellAccounts(viewer).length > 0;
// 🏪 تعبئة القطاعي جزء من التحكم في المخزن - filling the retail warehouse is part of controlling the stock
export const can = (viewer: Viewer, id: ActionId): boolean => viewer.admin || (id === "retail_fill" && manages(viewer, "control.stock")) || (!ADMIN_ONLY.has(id) && (actionChoice(viewer, id) ?? actionDefault(viewer, id)));

// ⚙️ صفحة 9 «إدارة المصنع»: الأدمن (تحكم كامل) + users.managers واللي الأدمن فتحهاله (مشاهدة بس)
// Page 9: the admins (full control) + users.managers and whoever an admin opened it for (view only)
export const isManager = (name: string) => dashboardConfig.users.managers.map(normalizeUser).includes(normalizeUser(name));
export const seesControl = (viewer: Pick<Viewer, "name" | "admin" | "legacy" | "control">) =>
  viewer.admin || (!viewer.legacy && (viewer.control?.screens?.control ?? isManager(viewer.name)));

export const normalizeUser = (raw: unknown) => (typeof raw === "string" ? currentName(raw.trim().toLowerCase()) : "");
const USER_SHAPE = /^[a-z0-9_.-]{1,32}$/;

// DASHBOARD_USERS → اسم المستخدم (صغير) ← الباسورد - username (lowercase) → password
export function dashboardUsers(raw = process.env.DASHBOARD_USERS): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [name, password] of Object.entries(parsed)) {
      const user = normalizeUser(name);
      if (USER_SHAPE.test(user) && typeof password === "string" && password.length >= 4 && (!out.has(user) || name.trim().toLowerCase() === user)) out.set(user, password); // الاسم الجديد بيكسب القديم - the new name wins over the old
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
    const password = dashboardUsers().get(normalizeUser(user)); // كوكي بالاسم القديم لسه شغال - a cookie under the old name still works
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
// 📅 تغيير تاريخ العملية: الأدمن بس. بيتسجل في سجل العمليات
// Changing an operation's date: the admins only. Logged
export const DATE_MOVE_API = "/api/audit/move";
export const canMoveDates = (viewer: Viewer) => can(viewer, "date_move");
// 📥 تأكيد فلوس المحافظ من المناديب: أي حد عنده صفحة الخزن والمحافظ — مش لينك مشاركة. بيتسجل (مين / إمتى)
// Confirming reps' wallet receipts: anyone with the wallets page — never a share link. Logged (who / when)
export const WALLET_CONFIRM_API = "/api/wallets/receipts";
export const canConfirmWallets = (viewer: Viewer) => can(viewer, "wallet_confirm");
// 📑 تقارير جاهزة: الأسامي اللي في readyReports.users بس (مش كل الـ "ALL" ولا لينكات)، والتعديل / الإخفاء للأدمن بس (بيتفحص في الـ route)
// Ready reports: only the names in readyReports.users (not every "ALL" user, no links); overrides / hiding: admin only (checked in the route)
export const READY_REPORTS_API = "/api/ready-reports";
// كل قسم بصلاحيته، ولازم صفحة إدارة المصنع تبقى ظاهرة - each department by its permission, and the control page must be visible
export const canReadyDept = (viewer: Viewer, id: ReadyDeptId) => seesControl(viewer) && READY_DEPTS.some((d) => d.id === id && can(viewer, d.action));
// ✏️ كتابة بيانات الـ HR: من غير ما تحتاج صفحة إدارة المصنع (مدخلها من صفحة الحضور) - typing the HR data: needs no control page (opened from the attendance page)
export const HR_DAILY_API = "/api/ready-reports/hr";
export const canHrInput = (viewer: Viewer) => !viewer.legacy && can(viewer, "hr_input");
// 👤 ملفات الموظفين: المشاهدة لأصحاب صفحة الحضور، والكتابة بصلاحية hr_employees
// 📁 الملفات القانونية: الأدمن + readyReports.hrFiles بس — مفيش زرار صلاحية يفتحها لحد تاني
// Employee profiles: viewing for the attendance page's users, writing by hr_employees. The legal files: the admins +
// readyReports.hrFiles only — no permission toggle opens them to anyone else
export const canHrEmployees = (viewer: Viewer) => !viewer.legacy && can(viewer, "hr_employees");
export const canHrFiles = (viewer: Viewer) => !viewer.legacy && (viewer.admin || (dashboardConfig.readyReports.hrFiles.map(normalizeUser).includes(viewer.name) && canHrEmployees(viewer)));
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

// الـ API ده مسموح للمستخدم ده؟ body = قيمة action في الـ body (السيرفر بس) - is this API allowed for this viewer? body = the body's `action` (server only)
export function apiAllowed(viewer: Viewer, pathname: string, method: string, query: URLSearchParams = new URLSearchParams(), body?: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  // 📑 قسم واحد مسموح يكفي هنا؛ القسم المطلوب بيتفحص في الـ route - one allowed department is enough here; the route checks the asked one
  if (path === READY_REPORTS_API) return READY_DEPTS.some((d) => canReadyDept(viewer, d.id));
  if (path === "/api/wallets/review") return !viewer.legacy && can(viewer, "wallet_review");
  if (path === "/api/wallets/opening") return !viewer.legacy && viewer.admin; // ➕ رصيد افتتاحي + رقم المحفظة: الأدمن بس - the opening balance + a wallet's number: the admins only
  if (path === "/api/treasury/entry") return !viewer.legacy && can(viewer, "treasury_entry");
  if (path === HR_DAILY_API) return canHrInput(viewer) || (!isWrite(method) && canReadyDept(viewer, "hr"));
  if (path === ADJUST_API) return canHrInput(viewer) || (!isWrite(method) && (canReadyDept(viewer, "hr") || (viewer.screens.includes("main") && sectionOn(viewer, "main.salaries")))); // ⏱️
  if (path === FACTORY_SELL_API) return seesFactorySell(viewer);
  // 🏪 القطاعي: التعبئة للأدمن بس، والرصيد والسجل كمان للي بيشوف إدارة المصنع - retail: filling is for the admins only; the stock and history also show to the control page's viewers
  if (path === "/api/control/retail" || path === "/api/control/retail/preview") return can(viewer, "retail_fill") || (!isWrite(method) && seesControl(viewer) && sectionOn(viewer, "control.stock"));
  // 🔒 عمليات الأدمن بس (تاريخ / تعديل / إلغاء فاتورة أو دفعة): الكتابة ممنوعة على غيره - admin-only actions: writes are refused to anyone else
  if (isWrite(method) && actionsOf(path, method, body).some((a) => a.adminOnly && !can(viewer, a.id))) return false;
  const part = MANAGE_APIS.find((a) => a.path === path && (a.any || isWrite(method)));
  if (part) return manages(viewer, part.id);
  if (path === "/api/sales/order-requests" && method.toUpperCase() === "PATCH") method = "GET"; // «اتفتح» بس، مش تغيير حالة - only marks as opened, not a status change
  if (path === "/api/attendance/status") return viewer.screens.includes("main") && (!isWrite(method) || (!viewer.legacy && can(viewer, "attendance_edit")));
  if (path === "/api/employees/files") return canHrFiles(viewer);
  if (path === "/api/employees" || path === "/api/employees/photo") return isWrite(method) ? canHrEmployees(viewer) : viewer.screens.includes("main");
  // ⚙️ اختيارات الأدمن الأول: جزء مستخبي أو عملية مقفولة = 403، وعملية متفتحاله = مسموحة - the admin's choices first
  if (viewer.control) {
    if (sectionsOf(path).some((s) => !sectionOn(viewer, s.id))) return false;
    const acts = actionsOf(path, method, body);
    if (acts.some((a) => actionChoice(viewer, a.id) === false)) return false;
    if (acts.some((a) => actionChoice(viewer, a.id) === true)) return true;
    // العملية متفتحاله: القراية اللي شاشتها محتاجاها - an action was granted: the reads its dialog needs
    if (method.toUpperCase() === "GET" && ACTIONS.some((a) => actionChoice(viewer, a.id) === true && a.apis.some((api) => matches(api, path)))) return true;
  }
  if (path === DATE_MOVE_API) return canMoveDates(viewer);
  // 🧾 السجل: القراية لأصحاب صفحة 9، والكتابة للأدمن بس - the log: reading for page 9's viewers, writing for the admin only
  if (["/api/audit", "/api/audit/neon", "/api/control", "/api/control/prices", "/api/control/stock"].includes(path) && method.toUpperCase() === "GET") return seesControl(viewer);
  // 📦 «عرض المخازن» في إدارة المصنع = نفس صفحة الأرصدة - the control page's warehouse view is the stock page itself
  if ((path === "/api/stock/board" || path === "/api/stock/details" || path === "/api/duplicates") && !isWrite(method) && seesControl(viewer) && sectionOn(viewer, "control.stock")) return true;
  // 💬 رسايله وصورته: أي مستخدم داخل - its own messages and photos: any signed-in user
  if (path === "/api/control/messages" || path === "/api/control/photo") return !viewer.legacy || viewer.admin;
  if (isAdminApi(path)) return viewer.admin;
  if (path === "/api/customers/new") return can(viewer, "new_customers"); // 🆕 العملاء الجدد (القرار للأدمن: في الـ route) - new customers (deciding: checked in the route)
  if (path === WALLET_CONFIRM_API && method.toUpperCase() === "POST") return canConfirmWallets(viewer);
  if (seesAll(viewer)) return true;
  if (COMMON_APIS.some((api) => matches(api, path))) return true;
  if (viewer.all) {
    // 👁️ ALL ومستخبي عنه شاشات: الممنوع = اللي بتاع الشاشات المستخبية بس (ومش مشترك مع شاشة ظاهرة)
    // "ALL" with hidden screens: only what belongs to the hidden screens is refused (not what a visible one shares)
    const owns = (s: ScreenId) => SCREENS[s].apis.some((api) => matches(api, path) && queryOk(api, path, query)) || (SCREEN_ROOTS[s] ?? []).some((root) => path.startsWith(root));
    return viewer.screens.some(owns) || !SCREEN_IDS.some((s) => !viewer.screens.includes(s) && owns(s));
  }
  if (isMoneyAction(path, method)) return false;
  const apis = viewer.screens.flatMap((s) => SCREENS[s].apis);
  // نفس المسار ممكن يتكرر بقواعد مختلفة: يكفي واحدة - the same path may repeat with different rules: one is enough
  return apis.some((api) => matches(api, path) && queryOk(api, path, query));
}
// كل اللي تحت المسار ده بتاع الشاشة (حتى لو مش مكتوب في apis) - everything under this path belongs to the screen (even if not in apis)
const SCREEN_ROOTS: Partial<Record<ScreenId, string[]>> = { sales: ["/api/sales/"], customers: ["/api/customers"], whatsapp: ["/api/wa/"], main: ["/api/salaries", "/api/hr-reports", "/api/employees"] };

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
  if (seesAll(viewer)) return null;
  const defs = viewer.screens.map((s) => SCREENS[s]);
  // ترتيب الكروت زي الرئيسية - tiles in the launcher's order
  const order = dashboardConfig.home.tiles.map((t) => t.id);
  const tiles = order.filter((id) => pageAllowed(viewer, id));
  return {
    id: "user",
    title: viewer.name,
    tiles,
    pages: tiles, // كل كارت = صفحة - every tile is a page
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
  if (def?.adminOnly) return seesControl(viewer);
  if (page === "sell") return seesFactorySell(viewer); // «أبلكيشن البيع»: اللي ليه حسابات فيه - the sales app: whoever has accounts in it
  if (seesAll(viewer)) return true;
  return viewer.screens.some((s) => SCREENS[s].pages.includes(page));
}
export const viewAllowed = (viewer: Viewer, view: string) => seesAll(viewer) || viewer.screens.some((s) => SCREENS[s].views.includes(view));
export const routeAllowed = (viewer: Viewer, route: string) => route === "/home" || seesAll(viewer) || viewer.screens.some((s) => SCREENS[s].routes.includes(route));
export const treasuryAllowed = (viewer: Viewer) => seesAll(viewer) || viewer.screens.some((s) => SCREENS[s].treasury);

// أول شاشة مسموحة (للتحويل لما يفتح لينك ممنوع) - the first allowed screen (redirect target for a forbidden URL)
export function firstScreenHref(viewer: Viewer): string {
  if (seesAll(viewer)) return "/?page=home";
  return dashboardConfig.home.tiles.find((t) => pageAllowed(viewer, t.id))?.href ?? "/?page=home";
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
  "/api/wa/check",
  "/api/wa/diag", // POST بس، x-it-secret - POST only
  "/api/wa/ingest",
  "/api/wa/outbox",
  "/api/wa/outbox/file",
  "/api/daily-reports/run", // 🗓️ x-it-secret
  "/api/factory-wa/run", // 📲 x-it-secret
  "/api/wa/upload",
  "/api/customers/import-drafts",
  "/api/scale/pending",
  "/api/control/snapshot", // ⚙️ من الـ middleware بس (موقّع) - the middleware only (signed)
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
