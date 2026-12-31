// 🎭 أدوار المستخدمين: كل دور = صلاحيات جاهزة، والمتخزن هو الصلاحيات نفسها (الفرق عن config) — فالدور المكتوب عمره ما يخالف اللي
// بيحصل فعلا. «أدمن تاني» بس دور متخزن (role). من غير أي import من السيرفر (الصفحة والسجل)
// The users' roles: each is a ready set of permissions, and what is stored is the permissions themselves (the difference from
// config), so the shown role never disagrees with what is enforced. Only "second admin" is stored as a role. No server imports
import { SCREEN_IDS, type ScreenId } from "./access";
import { ACTIONS, type ActionId, type ManageId, type SectionId, type UserControl } from "./perms";
import { isReadyAction } from "./ready-departments";

export type RoleId = "admin" | "manager" | "accountant" | "viewer" | "default" | "custom";
export const ROLES: { id: RoleId; title: string; hint: string }[] = [
  { id: "admin", title: "🛡️ أدمن تاني", hint: "نفس تحكم الأدمن الأساسي في كل حاجة — ما عدا صلاحيات الأدمن الأساسي نفسه" },
  { id: "manager", title: "👔 مدير", hint: "كل الصفحات وكل العمليات، وإدارة المصنع مشاهدة" },
  { id: "accountant", title: "🧮 محاسب", hint: "صفحات الفلوس والمبيعات والعملاء وعملياتهم — من غير إلغاء فواتير ولا مسح عملاء" },
  { id: "viewer", title: "👁️ مشاهد", hint: "نفس صفحاته، وكل العمليات ممنوعة" },
  { id: "default", title: "↩️ الافتراضي", hint: "زي ما كان قبل أي تعديل" },
  { id: "custom", title: "⚙️ مخصص", hint: "اختار الصفحات والعمليات بنفسك تحت" },
];
export const roleTitle = (id: RoleId) => ROLES.find((r) => r.id === id)!.title;

export interface RoleBase { screens: ScreenId[]; actions: Record<ActionId, boolean>; manager: boolean; sells: string[] } // الافتراضي من config - config's default
export type Draft = { off: boolean; admin: boolean; screens: Record<ScreenId, boolean>; control: boolean; hide: Set<SectionId>; actions: Record<ActionId, boolean>; manage: Set<ManageId>; sells: Set<string> };
export const draftOf = (u: RoleBase, c: UserControl): Draft => ({
  off: !!c.off,
  admin: c.role === "admin",
  screens: Object.fromEntries(SCREEN_IDS.map((s) => [s, c.screens?.[s] ?? u.screens.includes(s)])) as Record<ScreenId, boolean>,
  control: c.screens?.control ?? u.manager,
  hide: new Set((c.hide ?? []).filter((s) => s !== "control.users")),
  manage: new Set(c.manage ?? []),
  sells: new Set(c.sells ?? u.sells),
  actions: Object.fromEntries(ACTIONS.map((a) => [a.id, c.actions?.[a.id] ?? u.actions[a.id] ?? false])) as Record<ActionId, boolean>,
});
// قايمة كاملة: السيرفر بيحتفظ بالفرق بس - the full list: the server keeps only the difference
export const toControl = (d: Draft) => ({ off: d.off, role: d.admin ? "admin" : "user", screens: { ...d.screens, control: d.control }, hide: Array.from(d.hide).sort(), actions: d.actions, manage: Array.from(d.manage).sort(), sells: Array.from(d.sells).sort() });
export const sameDraft = (a: Draft, b: Draft) => JSON.stringify(toControl(a)) === JSON.stringify(toControl(b));

const ACCOUNTANT_PAGES: ScreenId[] = ["main", "treasury", "wallets", "debtors", "charity", "suppliers", "sales", "customers", "month"];
const ACCOUNTANT_ACTIONS: ActionId[] = ["date_move", "deposit", "tasweya", "wallet_confirm", "invoice_edit", "collection_edit", "transfers", "debts", "ready_reports", "customer_export"];
const actionsWhere = (on: (a: (typeof ACTIONS)[number]) => boolean) => Object.fromEntries(ACTIONS.map((a) => [a.id, on(a)])) as Record<ActionId, boolean>;
const screensWhere = (on: (s: ScreenId) => boolean) => Object.fromEntries(SCREEN_IDS.map((s) => [s, on(s)])) as Record<ScreenId, boolean>;
export function applyRole(id: RoleId, u: RoleBase, d: Draft): Draft {
  switch (id) {
    case "admin":
      return { ...d, admin: true };
    case "manager":
      return { ...d, admin: false, control: true, hide: new Set(), manage: new Set(), screens: screensWhere(() => true), actions: { ...actionsWhere(() => true), hr_employees: d.actions.hr_employees, retail_fill: d.actions.retail_fill, attendance_edit: d.actions.attendance_edit } }; // 👤 الموظفين بتتفتح لوحدها - employees are granted on their own
    case "accountant":
      return {
        ...d, admin: false, manage: new Set(), hide: new Set(Array.from(d.hide).filter((s) => s.startsWith("control."))), screens: screensWhere((s) => ACCOUNTANT_PAGES.includes(s)),
        // 📑 التقارير جوه إدارة المصنع: من غير الصفحة بتفضل زي ما هي - reports live on the control page: without it they stay as they are
        actions: actionsWhere((a) => (!d.control && isReadyAction(a.id) ? d.actions[a.id] : ACCOUNTANT_ACTIONS.includes(a.id))),
      };
    case "viewer":
      return { ...d, admin: false, manage: new Set(), actions: actionsWhere((a) => !!a.read && d.actions[a.id]) };
    case "default":
      return { ...draftOf(u, {}), off: d.off };
    default:
      return { ...d, admin: false };
  }
}
export function roleOf(u: RoleBase, d: Draft): RoleId {
  if (d.admin) return "admin";
  return (["default", "manager", "accountant", "viewer"] as const).find((id) => sameDraft(applyRole(id, u, d), d)) ?? "custom";
}
