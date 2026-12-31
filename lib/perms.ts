// ⚙️ كتالوج الصلاحيات اللي بتتظبط من صفحة «إدارة المصنع»: الأجزاء جوه كل صفحة + العمليات. من غير أي import من Node (الـ
// middleware والسيرفر والمتصفح). كل حاجة متخزنة = فرق عن config بس: مفيش فرق = زي ما كان بالظبط
// The permissions catalog edited on the "إدارة المصنع" page: the sections inside each page + the actions. No Node imports
// (middleware, server and browser). Only the difference from config is stored: no difference = exactly as before
import type { ScreenId } from "./access";
import { isReadyAction, READY_DEPTS, type ReadyAction } from "./ready-departments";

// جزء جوه صفحة: إخفاؤه = الـ APIs دي بترد 403، أو الأرقام بتتشال من الرد (strip) - a section inside a page: hiding it
// makes these APIs answer 403, or takes the numbers out of the response (strip)
export type SectionId =
  | "main.salaries" | "main.reports" | "main.reps"
  | "sales.debt" | "sales.boxes" | "sales.collections" | "sales.transfers" | "sales.cancels" | "sales.addons" | "sales.vans" | "sales.orders" | "sales.report"
  | "wallets.inbox"
  | "customers.statement"
  | "control.users" | "control.messages" | "control.prices" | "control.log" | "control.stock" | "control.settings";
export interface SectionDef {
  id: SectionId;
  screen: ScreenId | "control";
  title: string;
  apis: string[]; // المسار أو "…/*" - the path, or "…/*"
}
export const SECTIONS: SectionDef[] = [
  { id: "main.salaries", screen: "main", title: "💰 المرتبات", apis: ["/api/salaries/*"] },
  { id: "main.reports", screen: "main", title: "📑 تقارير الموظفين", apis: ["/api/hr-reports"] },
  { id: "main.reps", screen: "main", title: "🚚 حضور المناديب", apis: ["/api/reps/attendance"] },
  { id: "sales.debt", screen: "sales", title: "📒 عمود المديونية", apis: ["/api/sales/debt-review"] },
  { id: "sales.boxes", screen: "sales", title: "💼 خزن المناديب والتسوية", apis: ["/api/sales/treasuries/*"] },
  { id: "sales.collections", screen: "sales", title: "💵 التحصيلات", apis: ["/api/sales/collections"] },
  { id: "sales.transfers", screen: "sales", title: "💸 التحويلات الآجلة", apis: ["/api/sales/transfers/*"] },
  { id: "sales.cancels", screen: "sales", title: "🗑️ طلبات الإلغاء", apis: ["/api/sales/cancel-requests"] },
  { id: "sales.addons", screen: "sales", title: "✏️ التعديلات", apis: ["/api/sales/addons"] },
  { id: "sales.vans", screen: "sales", title: "🚚 طلبات التحميل", apis: ["/api/sales/van-loads", "/api/sales/van-loads/bell"] },
  { id: "sales.orders", screen: "sales", title: "🛎️ طلبات العملاء", apis: ["/api/sales/order-requests"] },
  { id: "sales.report", screen: "sales", title: "🧾 تقرير يوم المندوب", apis: ["/api/sales/day-report"] },
  { id: "wallets.inbox", screen: "wallets", title: "📥 دخول من المناديب", apis: ["/api/wallets/receipts"] },
  { id: "customers.statement", screen: "customers", title: "📄 كشف الحساب", apis: ["/api/customers/statement"] },
  { id: "control.users", screen: "control", title: "👥 المستخدمين والصلاحيات", apis: [] },
  { id: "control.messages", screen: "control", title: "💬 الرسائل والإشعارات", apis: [] },
  { id: "control.prices", screen: "control", title: "💲 الأسعار", apis: ["/api/control/prices"] },
  { id: "control.log", screen: "control", title: "🧾 سجل العمليات", apis: ["/api/audit", "/api/audit/neon"] },
  { id: "control.stock", screen: "control", title: "📦 المخزن والإنتاج", apis: ["/api/control/stock", "/api/control/retail"] },
  { id: "control.settings", screen: "control", title: "🛠️ الإعدادات", apis: [] },
];
export const SECTION_IDS = SECTIONS.map((s) => s.id);

// 🎛️ «تحكم» في قسم من إدارة المصنع لمستخدم مش أدمن: القسم ده بس، والسيرفر بيفحصه. «المستخدمين والصلاحيات» للأدمن بس، عمره ما بيتدّى
// "Control" of one control-page section for a non-admin: that section only, checked on the server. Users and permissions are
// the admins' alone and are never granted
export type ManageId = Exclude<SectionId, `main.${string}` | `sales.${string}` | `wallets.${string}` | `customers.${string}` | "control.users"> | "control.reports";
export const MANAGE: { id: ManageId; title: string; hint: string }[] = [
  { id: "control.stock", title: "📦 المخزن والإنتاج", hint: "تعبئة وإنتاج وتحويل وصرف، وتعديل وإلغاء الحركات" },
  { id: "control.prices", title: "💲 الأسعار", hint: "تغيير الأسعار، وإضافة وحذف المنتجات" },
  { id: "control.messages", title: "💬 الرسائل والإشعارات", hint: "يبعت لأي حد وللجروبات" },
  { id: "control.log", title: "🧾 سجل العمليات", hint: "يلغي مستندات في ERPNext ويمسح سطور — خطيرة" },
  { id: "control.reports", title: "📑 التقارير الجاهزة", hint: "توليد وتعديل وإخفاء، والإرسال اليومي على الواتساب" },
  { id: "control.settings", title: "🛠️ الإعدادات", hint: "تغيير إعدادات الداشبورد وجروبات الواتساب" },
];
export const MANAGE_IDS = MANAGE.map((m) => m.id);

// عملية: الكتابة على المسارات دي. body = قيم action في الـ body (لو نفس المسار فيه أكتر من عملية)
// An action: writes to these paths. body = the body's `action` values (when one path carries several actions)
export type ActionId =
  | "date_move" | "deposit" | "tasweya" | "wallet_confirm" | "invoice_edit" | "invoice_cancel" | "collection_edit" | "transfers" | "van_loads" | "debts"
  | "debtors_edit" | "treasury_entry" | "retail_fill" | "orders" | ReadyAction | "customer_edit" | "customer_delete" | "customer_export" | "new_customers" | "kiln_status" | "wa_send" | "hr_input" | "hr_employees" | "attendance_edit" | "wallet_review";
export interface ActionDef {
  id: ActionId;
  title: string;
  apis: string[];
  read?: true; // القراية كمان (التقارير الجاهزة / العملاء الجدد) - reads too
  body?: string[];
  notBody?: string[];
  money: boolean;
  adminOnly?: true; // الأدمن بس، من غير زرار في صلاحيات المستخدمين - the admins only, with no toggle in the users' permissions
}
export const ACTIONS: ActionDef[] = [
  // 🔒 اللي بيلغي / يعمل amend لفاتورة أو دفعة = الأدمن بس، ومبتتدّيش لحد - whatever cancels or amends an invoice / payment: the admins only, never granted
  { id: "date_move", title: "📅 تغيير تاريخ عملية", apis: ["/api/audit/move"], money: true, adminOnly: true },
  { id: "deposit", title: "⬆️ توريد للخزنة الرئيسية", apis: ["/api/sales/treasuries/settle"], money: true },
  { id: "tasweya", title: "🧾 التسوية (توريد / رجوع)", apis: ["/api/sales/treasuries/tasweya"], money: true },
  { id: "treasury_entry", title: "➕ تدخيل خزنة (وارد / صارف على الخزنة الرئيسية)", apis: ["/api/treasury/entry"], money: true },
  { id: "wallet_confirm", title: "📥 تأكيد فلوس المحافظ", apis: ["/api/wallets/receipts"], money: true },
  { id: "wallet_review", title: "🔍 مراجعة المحفظة مع الإكسل", apis: ["/api/wallets/review"], read: true, money: false },
  { id: "invoice_edit", title: "✏️ تعديل فاتورة (خصم / مرتجع / دفع)", apis: ["/api/sales/invoice-edits", "/api/sales/invoice-payments", "/api/sales/invoice-amend", "/api/sales/pending-payments"], money: true, adminOnly: true },
  { id: "invoice_cancel", title: "🗑️ إلغاء فاتورة / طلبات الإلغاء", apis: ["/api/sales/invoice-delete", "/api/sales/cancel-requests"], money: true, adminOnly: true },
  { id: "collection_edit", title: "💵 تعديل التحصيلات", apis: ["/api/sales/collection-edits"], money: true, adminOnly: true },
  { id: "transfers", title: "💸 تأكيد / رفض تحويل آجل", apis: ["/api/sales/transfers"], money: true },
  { id: "van_loads", title: "🚚 طلب تحميل / تفريغ (الموافقة للأدمن بس)", apis: ["/api/sales/van-loads"], money: false },
  { id: "debts", title: "📋 مديونيات مش في الكشف", apis: ["/api/sales/debt-review"], money: true },
  { id: "debtors_edit", title: "💳 المدينون المتنوعون (دفع / صرف / تعديل / إلغاء / تسوية)", apis: ["/api/debtors/action"], money: true },
  // 👑 الافتراضي للأدمن الأساسي بس، وهو بس اللي بيديها (حتى الأدمن التاني) - the primary admin only by default, and only that admin grants it (to second admins too)
  // 🏪 تعبئة مخزن القطاعي (تحويل من الرئيسي + رصيد افتتاحي): الأدمن بس، ومبتتدّيش لحد - filling the retail warehouse: the admins only, never granted
  { id: "retail_fill", title: "🔁 تعبئة القطاعي (من إدارة المصنع → المخزن والإنتاج)", apis: ["/api/control/retail", "/api/control/retail/preview"], money: false, adminOnly: true },
  { id: "orders", title: "🛎️ حالة طلبات العملاء", apis: ["/api/sales/order-requests"], money: false },
  // صلاحية لكل قسم، وجوه إدارة المصنع بس (canReadyDept) - one per department, inside the control page only (canReadyDept)
  ...READY_DEPTS.map((d): ActionDef => ({ id: d.action, title: `📑 التقارير الجاهزة: ${d.icon} ${d.title}`, apis: ["/api/ready-reports"], read: true, money: false })),
  { id: "customer_edit", title: "👥 تعديل بيانات العملاء", apis: ["/api/customers/basket", "/api/customers/notes", "/api/customers/link-sheet", "/api/customers/review-migrate"], notBody: ["erpDelete", "merge", "linked"], money: false },
  { id: "customer_delete", title: "🗑️ مسح / دمج عميل", apis: ["/api/customers/basket"], body: ["erpDelete", "merge"], money: true },
  { id: "customer_export", title: "📤 تصدير العملاء Excel", apis: ["/api/customers/export"], money: false },
  { id: "new_customers", title: "🆕 العملاء الجدد (مشاهدة)", apis: ["/api/customers/new"], read: true, money: false },
  { id: "kiln_status", title: "🔥 تغيير حالة فرن", apis: ["/api/kiln-status"], money: false },
  { id: "wa_send", title: "💬 إرسال واتساب", apis: ["/api/wa/send/*"], money: false },
  // 🔒 حالة الحضور والمرتبات: الأدمن بس، ومبتتدّيش لحد - attendance status and salaries: the admins only, never granted
  { id: "attendance_edit", title: "🕘 تعديل حالة الحضور (حاضر / غايب / إجازة / نص يوم / ربع يوم)", apis: ["/api/attendance/status"], money: false, adminOnly: true },
  { id: "hr_input", title: "✏️ كتابة بيانات الـ HR (إضافي / خصم / يومية / الأسامي)", apis: ["/api/ready-reports/hr", "/api/hr/adjustments"], money: false },
  { id: "hr_employees", title: "👤 الموظفين (إضافة / تعديل / نقل لقسم / إيقاف)", apis: ["/api/employees", "/api/employees/photo"], money: false },
];
export const ACTION_IDS = ACTIONS.map((a) => a.id);
// عمليات كل صفحة (لاختيار مخفي / مشاهدة / تحكم مرة واحدة) - each page's actions (for the hidden / view / control choice)
export const SCREEN_ACTIONS: Partial<Record<ScreenId, ActionId[]>> = {
  main: ["hr_input", "hr_employees"],
  treasury: ["treasury_entry", "deposit"],
  wallets: ["wallet_confirm", "wallet_review"],
  debtors: ["debtors_edit"],
  production: ["kiln_status"],
  sales: ["tasweya", "transfers", "van_loads", "debts", "orders"],
  customers: ["customer_edit", "customer_delete", "customer_export", "new_customers"],
  whatsapp: ["wa_send"],
};
export const READY_ACTIONS = ACTION_IDS.filter(isReadyAction);
export const ADMIN_ONLY = new Set<ActionId>(ACTIONS.filter((a) => a.adminOnly).map((a) => a.id));

// اللي متخزن لكل مستخدم: الفرق بس - what is stored per user: the difference only
export interface UserControl {
  role?: "admin" | "user"; // 🛡️ أدمن تاني، أو أدمن تاني في config اتشال منه - a second admin, or one from config taken down
  off?: true; // متوقف: مش بيعرف يدخل - disabled: cannot sign in
  screens?: Partial<Record<ScreenId | "control", boolean>>;
  hide?: SectionId[];
  actions?: Partial<Record<ActionId, boolean>>;
  manage?: ManageId[]; // 🎛️ أقسام إدارة المصنع اللي بيتحكم فيها - the control-page sections this user controls
  sells?: string[]; // 🧾 الحسابات اللي بيفتحها في أبلكيشن البيع (ids)؛ مش متخزن = الافتراضي - the sales app accounts this user opens; absent = the default
  name?: string; // 👤 الاسم اللي بيظهر (من «بروفايلي»)؛ اسم الدخول مبيتغيرش - the display name (from "my profile"); the login name never changes
  phone?: string;
  job?: string; // 💼 الوظيفة: كلام حر بيكتبه الأدمن، مالوش علاقة بالدور ولا الصلاحيات - the job title: free text by an admin, unrelated to the role or permissions
  games?: boolean; // 🎮 الألعاب في بروفايله (الافتراضي: الأدمن الأساسي بس) - games in their profile (default: the primary admin only)
  photo?: string; // نسخة الصورة (الصورة نفسها صف لوحده) - the photo's version (the photo itself is its own row)
}

export function pathIs(api: string, path: string): boolean {
  if (!api.endsWith("/*")) return api === path;
  const root = api.slice(0, -2);
  return path === root || path.startsWith(`${root}/`);
}
export const isWrite = (method: string) => !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
// العمليات اللي الطلب ده بيعملها. action = undefined: الـ body لسه مش معروف (الـ middleware) → اللي بتتعرف من الـ body بتتساب للسيرفر
// The actions a request performs. action undefined = the body isn't known yet (the middleware): body-level ones are left to the server
export function actionsOf(path: string, method: string, action?: string): ActionDef[] {
  return ACTIONS.filter((a) => {
    if (!a.apis.some((api) => pathIs(api, path)) || !(a.read || isWrite(method))) return false;
    if (a.body) return action !== undefined && a.body.includes(action);
    if (a.notBody && path === "/api/customers/basket") return action !== undefined && !a.notBody.includes(action);
    return true;
  });
}
export const sectionsOf = (path: string): SectionDef[] => SECTIONS.filter((s) => s.apis.some((api) => pathIs(api, path)));

// ===== الإعدادات (config = الافتراضي، والمتخزن = الفرق) - settings (config = the default, only differences are stored) =====
export interface ControlSettings {
  readyReports: boolean; // 📑 صفحة التقارير الجاهزة - the ready-reports feature
  readyReportsAuto: boolean; // ⏰ التحضير الأوتوماتيك كل يوم - the nightly automatic run
  newCustomerBell: boolean; // 🔔 جرس العملاء الجدد في مبيعات المناديب - the new customers' bell on the reps' sales page
  orderSound: boolean; // 🛎️ صوت مع كل طلب جديد من الويب سايت - a chime for each new website order
  orderPopup: boolean; // 🛎️ تنبيه في الركن مع كل طلب جديد - a corner popup for each new website order
  refreshSeconds: number; // تحديث أرقام الداشبورد - the dashboard's refresh
  bellSeconds: number; // تحديث جرس الرسايل - the message bell's refresh
  popup: boolean; // الرسالة الجديدة تفتح شباك - a new message opens a popup
  repMessages: boolean; // 📱 الرسايل في تطبيق المناديب - messages in the reps' app
}
export type SettingDef =
  | { key: keyof ControlSettings; group: string; title: string; hint: string; kind: "toggle" }
  | { key: keyof ControlSettings; group: string; title: string; hint: string; kind: "number"; min: number; max: number; unit: string };
// إعداد جديد = سطر هنا + قيمته الافتراضية تحت - a new setting = one row here + its default below
export const SETTINGS: SettingDef[] = [
  { key: "readyReports", group: "📑 التقارير الجاهزة", title: "تشغيل التقارير الجاهزة", hint: "مقفولة = التاب بيختفي من إدارة المصنع عند الكل", kind: "toggle" },
  { key: "readyReportsAuto", group: "📑 التقارير الجاهزة", title: "التحضير الأوتوماتيك كل ليلة", hint: "مقفول = بتتعمل بالضغط بس", kind: "toggle" },
  { key: "newCustomerBell", group: "🔔 الإشعارات", title: "جرس العملاء الجدد في مبيعات المناديب", hint: "الصفحة نفسها بتفضل شغالة من العملاء", kind: "toggle" },
  { key: "orderSound", group: "🔔 الإشعارات", title: "صوت مع كل طلب جديد من الويب سايت", hint: "الرقم الأحمر على الكارت والجرس بيفضل شغال في الحالتين", kind: "toggle" },
  { key: "orderPopup", group: "🔔 الإشعارات", title: "تنبيه يظهر مع كل طلب جديد من الويب سايت", hint: "الضغط عليه بيفتح صفحة ويب سايت المصنع", kind: "toggle" },
  { key: "popup", group: "🔔 الإشعارات", title: "الرسالة الجديدة تفتح شباك", hint: "مقفول = الجرس بالرقم الأحمر بس", kind: "toggle" },
  { key: "repMessages", group: "🔔 الإشعارات", title: "الرسايل في تطبيق المناديب", hint: "مقفول = المناديب مش بيشوفوا الجرس", kind: "toggle" },
  { key: "bellSeconds", group: "🔔 الإشعارات", title: "الجرس يتحدث كل", hint: "كل ما قل الرقم الرسالة تظهر أسرع", kind: "number", min: 15, max: 600, unit: "ثانية" },
  { key: "refreshSeconds", group: "🔄 التحديث", title: "أرقام الداشبورد تتحدث كل", hint: "بيشتغل بعد ما الصفحة تتفتح من جديد", kind: "number", min: 30, max: 1800, unit: "ثانية" },
];
export function settingsWith(stored: Partial<ControlSettings> | null | undefined, refreshSeconds: number): ControlSettings {
  const base: ControlSettings = { readyReports: true, readyReportsAuto: true, newCustomerBell: true, orderSound: true, orderPopup: true, refreshSeconds, bellSeconds: 30, popup: true, repMessages: true };
  return { ...base, ...(stored ?? {}) };
}

// 🚫 شيل أرقام المديونية من الرد (المفاتيح دي في أي عمق): رقم → 0، قايمة → []، غير كده → null
// Take the debt figures out of a response (these keys at any depth): number → 0, list → [], anything else → null
export function stripKeys<T>(value: T, keys: Set<string>): T {
  if (Array.isArray(value)) return value.map((v) => stripKeys(v, keys)) as unknown as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, keys.has(k) ? (typeof v === "number" ? 0 : Array.isArray(v) ? [] : null) : stripKeys(v, keys)])
  ) as T;
}
// مبيعات المناديب من غير أي رقم مديونية (الإجمالي null = بيختفي) - the reps' sales with no debt figure (a null total hides)
const DEBT_KEYS = new Set(["debt"]);
export const withoutDebt = <T extends object>(data: T): T => ({ ...stripKeys(data, DEBT_KEYS), ...("totalDebt" in data ? { totalDebt: null } : {}) });
