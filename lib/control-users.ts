// 👥 المستخدمين في صفحة «إدارة المصنع»: مستخدمين config + المناديب، وتنضيف الفروق قبل الحفظ، والفرق للسجل
// The control page's users: config's users + the reps, cleaning the differences before saving, and the diff for the log
import { dashboardConfig } from "@/config/dashboard.config";
import { actionDefault, withControl, dashboardUsers, isDefaultAdmin, isManager, normalizeUser, SCREEN_IDS, SCREENS, SELL_ACCOUNTS, sellAccounts, viewerFor, type ScreenId } from "./access";
import type { ControlUser } from "./control-types";
import { controlSnapshot, lastSeen } from "./control-store";
import { opsDb, OPS_TABLE } from "./ops-log";
import { ACTION_IDS, ACTIONS, MANAGE, MANAGE_IDS, SECTION_IDS, SECTIONS, type ActionId, type UserControl } from "./perms";
import { isReadyAction } from "./ready-departments";
import { draftOf, roleOf, roleTitle, type RoleBase } from "./roles";
import { currentName } from "./user-names";
import { appUsers, isFactory, repPins } from "./rep-auth";
import { photoUrl } from "./viewer";

const ONLINE_MS = 3 * 60_000;
// الأدمن الأساسي (واحد بس، من config) - the primary admin (one, from config)
export const isAdminUser = (id: string) => normalizeUser(dashboardConfig.users.admin) === id;
export function knownUser(id: string): "user" | "rep" | null {
  if (id.startsWith("rep:")) return appUsers().some((r) => `rep:${r.id}` === id) ? "rep" : null;
  return viewerFor(id) ? "user" : null;
}
export const userNames = (): Record<string, string> => ({
  ...Object.fromEntries(Object.keys(dashboardConfig.users.access).map((u) => [normalizeUser(u), normalizeUser(u)])),
  ...Object.fromEntries(appUsers().map((r) => [`rep:${r.id}`, r.name])),
});

// ↕️ بترتيب ziyad (من صفحة المستخدمين)؛ اللي لسه مترتبش بيفضل في الآخر بترتيب config - in ziyad's order (set on the users tab); anyone
// not placed yet stays last, in config's order. مستخدمين الداشبورد الأول وبعدهم التطبيق - dashboard users first, then the app's
export function inOrder(ids: string[], order: string[] = []): string[] {
  const at = new Map(order.map((id, i) => [id, i]));
  const rank = (id: string) => (id.startsWith("rep:") ? 1e6 : 0) + (at.get(id) ?? 1e5);
  return ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}
export async function orderedNames(): Promise<Record<string, string>> {
  const [names, snap] = [userNames(), await controlSnapshot()];
  return Object.fromEntries(inOrder(Object.keys(names), snap.order).map((id) => [id, snap.users[id]?.name ?? names[id]]));
}

// 👥 اسم وصورة كل واحد زي ما هو مختارهم (الرسايل والسجل). fallback = الصورة الأصلية - everyone's chosen name and photo (messages and the log)
export type Person = { name: string; photo: string | null };
export async function people(): Promise<Record<string, Person>> {
  const [names, snap] = [await orderedNames(), await controlSnapshot()];
  const factory = appUsers().find(isFactory)?.id;
  const original = (id: string) => (isAdminUser(id) ? dashboardConfig.users.adminProfile.photo : id.startsWith("rep:") && id !== `rep:${factory}` ? `/reps/${id.slice(4)}.jpg` : null);
  return Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { name, photo: snap.users[id]?.photo ? photoUrl(id, snap.users[id].photo!) : original(id) }]));
}
// السجل بيكتب اليوزر، أو اسم المندوب - the log writes the username, or the rep's name
export async function peopleInLog(): Promise<Record<string, Person>> {
  const all = await people();
  return Object.fromEntries(Object.entries(all).map(([id, p]) => [id.startsWith("rep:") ? (userNames()[id] ?? id) : id, p]));
}

async function lastLogins(): Promise<Map<string, string>> {
  const sql = await opsDb();
  if (!sql) return new Map();
  const rows = (await sql.query(`SELECT actor_kind, actor, max(at) AS at FROM ${OPS_TABLE} WHERE action = 'login' AND status = 'ok' GROUP BY 1, 2`)) as { actor_kind: string; actor: string; at: Date | string }[];
  const out = new Map<string, string>();
  for (const r of rows) {
    const [key, at] = [`${r.actor_kind}|${r.actor_kind === "user" ? currentName(r.actor) : r.actor}`, new Date(r.at).toISOString()];
    if (at > (out.get(key) ?? "")) out.set(key, at);
  }
  return out;
}

// 🟢 كام واحد أونلاين (نفس قاعدة قايمة المستخدمين) - how many are online (the users list's own rule)
export async function onlineCount(): Promise<number> {
  const seen = await lastSeen(Object.keys(userNames()));
  return Object.values(seen).filter((at) => !!at && Date.now() - at < ONLINE_MS).length;
}

export async function controlUsers(): Promise<ControlUser[]> {
  const ids = Object.keys(userNames());
  const [snap, seen, logins] = await Promise.all([controlSnapshot(), lastSeen(ids), lastLogins().catch(() => new Map<string, string>())]);
  const passwords = dashboardUsers();
  const pins = repPins();
  const common = (id: string) => {
    const at = seen[id];
    const control = snap.users[id] ?? {};
    return { id, control, seen: at ? new Date(at).toISOString() : null, online: !!at && Date.now() - at < ONLINE_MS, uploaded: control.photo ? photoUrl(id, control.photo) : null };
  };
  const users = Object.keys(dashboardConfig.users.access).map(normalizeUser).flatMap((u): ControlUser[] => {
    const v = viewerFor(u);
    if (!v) return [];
    const { uploaded, ...base } = common(u);
    return [{
      ...base, kind: v.admin ? "admin" : "user", primary: v.admin, name: base.control.name ?? u, role: v.admin ? "الأدمن الأساسي — تحكم كامل" : base.control.role === "admin" ? "أدمن تاني — تحكم كامل" : v.all ? "صلاحيات كاملة" : v.screens.map((s) => SCREENS[s].title).join("، "),
      photo: uploaded ?? (v.admin ? dashboardConfig.users.adminProfile.photo : null), color: null, login: passwords.has(u), manager: isManager(u),
      lastLogin: logins.get(`user|${u}`) ?? null, screens: v.screens, sells: sellAccounts(v), actions: Object.fromEntries(ACTION_IDS.map((a) => [a, actionDefault(v, a)])) as Record<ActionId, boolean>,
    }];
  });
  const reps = appUsers().map((r): ControlUser => {
    const { uploaded, ...base } = common(`rep:${r.id}`);
    return {
      ...base, kind: "rep", name: base.control.name ?? r.name, role: isFactory(r) ? "تطبيق الفواتير — المصنع" : `تطبيق المناديب — ${r.van}`, photo: uploaded ?? (isFactory(r) ? null : `/reps/${r.id}.jpg`),
      color: (dashboardConfig.customers.repColors as Record<string, string>)[r.id] ?? "#FF7A00", login: !!pins[r.id], manager: false, primary: false, lastLogin: logins.get(`rep|${r.name}`) ?? null, screens: [], sells: [],
      actions: {} as Record<ActionId, boolean>,
    };
  });
  const all = new Map([...users, ...reps].map((u) => [u.id, u]));
  return inOrder(Array.from(all.keys()), snap.order).map((id) => all.get(id)!);
}

// بيفضل الفرق عن config بس، والقيم الغريبة بتترفض - only the difference from config is kept; unknown values are dropped
export function cleanControl(id: string, raw: unknown, old: UserControl): UserControl {
  const r = (raw && typeof raw === "object" ? raw : {}) as { off?: unknown; role?: unknown; screens?: Record<string, unknown>; hide?: unknown; actions?: Record<string, unknown>; manage?: unknown; sells?: unknown };
  const out: UserControl = {};
  if (r.off === true) out.off = true;
  const v = knownUser(id) === "user" ? viewerFor(id) : null;
  if (v) {
    const role = r.role === "admin" || r.role === "user" ? r.role : old.role;
    if (role && role !== (isDefaultAdmin(id) ? "admin" : "user")) out.role = role;
    const screens: NonNullable<UserControl["screens"]> = {};
    for (const s of SCREEN_IDS) if (typeof r.screens?.[s] === "boolean" && r.screens[s] !== v.screens.includes(s)) screens[s] = r.screens[s] as boolean;
    if (typeof r.screens?.control === "boolean" && r.screens.control !== isManager(id)) screens.control = r.screens.control;
    if (Object.keys(screens).length) out.screens = screens;
    const hide = Array.isArray(r.hide) ? SECTION_IDS.filter((s) => s !== "control.users" && (r.hide as unknown[]).includes(s)) : [];
    if (hide.length) out.hide = hide;
    const actions: NonNullable<UserControl["actions"]> = {};
    // صفحة اتفتحتله ممكن تفتح عملياتها معاها: لو المكتوب «ممنوع» بيتخزن صريح، فاللي ظاهر هنا = اللي السيرفر بيعمله
    // A page opened for the user may bring its actions along: a "ممنوع" is then stored explicitly, so what is shown is what is enforced
    const now = withControl(v, { screens }) ?? v;
    // 📑 التقارير جوه إدارة المصنع: لأصحاب الصفحة بس - reports live on the control page: its viewers only
    for (const a of ACTION_IDS) if (((screens.control ?? isManager(id)) || !isReadyAction(a)) && typeof r.actions?.[a] === "boolean" && (r.actions[a] !== actionDefault(v, a) || r.actions[a] !== actionDefault(now, a))) actions[a] = r.actions[a] as boolean;
    if (Object.keys(actions).length) out.actions = actions;
    // 🎛️ تحكم = القسم ظاهر الأول - control needs the section to be visible first
    const manage = (screens.control ?? isManager(id)) && Array.isArray(r.manage) ? MANAGE_IDS.filter((m) => (r.manage as unknown[]).includes(m) && !hide.some((h) => h === m)) : [];
    if (manage.length) out.manage = manage;
    if (Array.isArray(r.sells)) {
      const sells = SELL_ACCOUNTS.map((a) => a.id).filter((a) => (r.sells as unknown[]).includes(a));
      if (sells.join() !== sellAccounts(v).join()) out.sells = sells;
    }
  }
  for (const k of ["photo", "name", "phone", "job"] as const) if (old[k]) out[k] = old[k]; // 👤 بتوع «بروفايلي» - "my profile"'s own
  if (typeof old.games === "boolean") out.games = old.games;
  return out;
}

// قبل / بعد للسجل: اللي اتغير بس، بالعربي - before / after for the log: only what changed, in Arabic
export function controlDiff(id: string, a: UserControl, b: UserControl): { before: Record<string, string>; after: Record<string, string> } {
  const v = viewerFor(id);
  const base: RoleBase | null = v && { screens: v.screens, actions: Object.fromEntries(ACTION_IDS.map((a) => [a, actionDefault(v, a)])) as Record<ActionId, boolean>, manager: isManager(id), sells: sellAccounts(v) };
  // role الفاضي = اللي في config - no stored role = config's
  const full = (c: UserControl): UserControl => (v ? { ...c, role: c.role ?? (isDefaultAdmin(id) ? "admin" : "user") } : c);
  const flat = (c: UserControl): Record<string, string> => ({
    ...(base ? { "الدور": roleTitle(roleOf(base, draftOf(base, c))) } : {}),
    "الحساب": c.off ? "متوقف" : "شغال",
    ...(v
      ? {
          ...Object.fromEntries(SCREEN_IDS.map((s: ScreenId) => [`صفحة ${SCREENS[s].title}`, c.screens?.[s] ?? v.screens.includes(s) ? "ظاهرة" : "مستخبية"])),
          "صفحة إدارة المصنع": c.screens?.control ?? isManager(id) ? "ظاهرة" : "مستخبية",
          ...Object.fromEntries(SECTIONS.map((s) => [`${s.title} (${s.screen === "control" ? "إدارة المصنع" : SCREENS[s.screen].title})`, c.hide?.includes(s.id) ? "مستخبي" : "ظاهر"])),
          ...Object.fromEntries(ACTIONS.map((x) => [x.title, c.actions?.[x.id] ?? actionDefault(v, x.id) ? "مسموح" : "ممنوع"])),
          ...Object.fromEntries(MANAGE.map((m) => [`التحكم في ${m.title}`, c.manage?.includes(m.id) ? "تحكم" : "لأ"])),
          "حسابات أبلكيشن البيع": SELL_ACCOUNTS.filter((a) => (c.sells ?? sellAccounts(v)).includes(a.id)).map((a) => a.name).join("، ") || "ولا حساب",
        }
      : {}),
  });
  const [x, y] = [flat(full(a)), flat(full(b))];
  const keys = Object.keys(x).filter((k) => x[k] !== y[k]);
  return { before: Object.fromEntries(keys.map((k) => [k, x[k]])), after: Object.fromEntries(keys.map((k) => [k, y[k]])) };
}
