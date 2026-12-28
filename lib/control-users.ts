// 👥 المستخدمين في صفحة «إدارة المصنع»: مستخدمين config + المناديب، وتنضيف الفروق قبل الحفظ، والفرق للسجل
// The control page's users: config's users + the reps, cleaning the differences before saving, and the diff for the log
import { dashboardConfig } from "@/config/dashboard.config";
import { actionDefault, dashboardUsers, isManager, normalizeUser, SCREEN_IDS, SCREENS, viewerFor, type ScreenId } from "./access";
import type { ControlUser } from "./control-types";
import { controlSnapshot, lastSeen } from "./control-store";
import { opsDb, OPS_TABLE } from "./ops-log";
import { ACTION_IDS, ACTIONS, SECTION_IDS, SECTIONS, type ActionId, type UserControl } from "./perms";
import { isReadyAction } from "./ready-departments";
import { appUsers, isFactory, repPins } from "./rep-auth";
import { photoUrl } from "./viewer";

const ONLINE_MS = 3 * 60_000;
export const isAdminUser = (id: string) => normalizeUser(dashboardConfig.users.admin) === id;
export function knownUser(id: string): "user" | "rep" | null {
  if (id.startsWith("rep:")) return appUsers().some((r) => `rep:${r.id}` === id) ? "rep" : null;
  return viewerFor(id) ? "user" : null;
}
export const userNames = (): Record<string, string> => ({
  ...Object.fromEntries(Object.keys(dashboardConfig.users.access).map((u) => [normalizeUser(u), normalizeUser(u)])),
  ...Object.fromEntries(appUsers().map((r) => [`rep:${r.id}`, r.name])),
});

async function lastLogins(): Promise<Map<string, string>> {
  const sql = await opsDb();
  if (!sql) return new Map();
  const rows = (await sql.query(`SELECT actor_kind, actor, max(at) AS at FROM ${OPS_TABLE} WHERE action = 'login' AND status = 'ok' GROUP BY 1, 2`)) as { actor_kind: string; actor: string; at: Date | string }[];
  return new Map(rows.map((r) => [`${r.actor_kind}|${r.actor}`, new Date(r.at).toISOString()]));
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
      ...base, kind: v.admin ? "admin" : "user", name: u, role: v.admin ? "الأدمن — تحكم كامل" : v.all ? "صلاحيات كاملة" : v.screens.map((s) => SCREENS[s].title).join("، "),
      photo: uploaded ?? (v.admin ? dashboardConfig.users.adminProfile.photo : null), color: null, login: passwords.has(u), manager: isManager(u),
      lastLogin: logins.get(`user|${u}`) ?? null, screens: v.screens, actions: Object.fromEntries(ACTION_IDS.map((a) => [a, actionDefault(v, a)])) as Record<ActionId, boolean>,
    }];
  });
  const reps = appUsers().map((r): ControlUser => {
    const { uploaded, ...base } = common(`rep:${r.id}`);
    return {
      ...base, kind: "rep", name: r.name, role: isFactory(r) ? "تطبيق الفواتير — المصنع" : `تطبيق المناديب — ${r.van}`, photo: uploaded ?? (isFactory(r) ? null : `/reps/${r.id}.jpg`),
      color: (dashboardConfig.customers.repColors as Record<string, string>)[r.id] ?? "#FF7A00", login: !!pins[r.id], manager: false, lastLogin: logins.get(`rep|${r.name}`) ?? null, screens: [],
      actions: {} as Record<ActionId, boolean>,
    };
  });
  return [...users, ...reps];
}

// بيفضل الفرق عن config بس، والقيم الغريبة بتترفض - only the difference from config is kept; unknown values are dropped
export function cleanControl(id: string, raw: unknown, photo: string | undefined): UserControl {
  const r = (raw && typeof raw === "object" ? raw : {}) as { off?: unknown; screens?: Record<string, unknown>; hide?: unknown; actions?: Record<string, unknown> };
  const out: UserControl = {};
  if (r.off === true) out.off = true;
  const v = knownUser(id) === "user" ? viewerFor(id) : null;
  if (v) {
    const screens: NonNullable<UserControl["screens"]> = {};
    for (const s of SCREEN_IDS) if (typeof r.screens?.[s] === "boolean" && r.screens[s] !== v.screens.includes(s)) screens[s] = r.screens[s] as boolean;
    if (isManager(id) && r.screens?.control === false) screens.control = false;
    if (Object.keys(screens).length) out.screens = screens;
    const hide = Array.isArray(r.hide) ? SECTION_IDS.filter((s) => (r.hide as unknown[]).includes(s)) : [];
    if (hide.length) out.hide = hide;
    const actions: NonNullable<UserControl["actions"]> = {};
    // 📑 التقارير جوه إدارة المصنع: لأصحاب الصفحة بس - reports live on the control page: its viewers only
    for (const a of ACTION_IDS) if ((isManager(id) || !isReadyAction(a)) && typeof r.actions?.[a] === "boolean" && r.actions[a] !== actionDefault(v, a)) actions[a] = r.actions[a] as boolean;
    if (Object.keys(actions).length) out.actions = actions;
  }
  if (photo) out.photo = photo;
  return out;
}

// قبل / بعد للسجل: اللي اتغير بس، بالعربي - before / after for the log: only what changed, in Arabic
export function controlDiff(id: string, a: UserControl, b: UserControl): { before: Record<string, string>; after: Record<string, string> } {
  const v = viewerFor(id);
  const flat = (c: UserControl): Record<string, string> => ({
    "الحساب": c.off ? "متوقف" : "شغال",
    ...(v
      ? {
          ...Object.fromEntries(SCREEN_IDS.map((s: ScreenId) => [`صفحة ${SCREENS[s].title}`, c.screens?.[s] ?? v.screens.includes(s) ? "ظاهرة" : "مستخبية"])),
          "صفحة إدارة المصنع": c.screens?.control === false ? "مستخبية" : "ظاهرة",
          ...Object.fromEntries(SECTIONS.map((s) => [`${s.title} (${s.screen === "control" ? "إدارة المصنع" : SCREENS[s.screen].title})`, c.hide?.includes(s.id) ? "مستخبي" : "ظاهر"])),
          ...Object.fromEntries(ACTIONS.map((x) => [x.title, c.actions?.[x.id] ?? actionDefault(v, x.id) ? "مسموح" : "ممنوع"])),
        }
      : {}),
  });
  const [x, y] = [flat(a), flat(b)];
  const keys = Object.keys(x).filter((k) => x[k] !== y[k]);
  return { before: Object.fromEntries(keys.map((k) => [k, x[k]])), after: Object.fromEntries(keys.map((k) => [k, y[k]])) };
}
