// ⚙️ تخزين «إدارة المصنع» في Neon: جدولين صغيرين — control_kv (صف لكل مستخدم عليه فرق، صف للإعدادات، صف لنسخ الأسعار، صف لكل
// صورة صغيرة) وcontrol_messages (الرسايل). والملخص (snapshot) اللي كل طلب محتاجه بيتقري من Vercel Runtime Cache، فـ Neon
// بينام عادي، وبيتجدد مع كل حفظ
// The control page's Neon storage: two small tables — control_kv (a row per user with differences, one for settings, one for
// price versions, one per small photo) and control_messages. The snapshot every request needs is read from the Vercel
// Runtime Cache, so Neon still sleeps; every save refreshes it
import { getCache } from "@vercel/functions";
import { withDefaultRoles } from "./access";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { neon, sharedCache, type NeonQueryFunction } from "./neon-db";
import { settingsWith, type ControlSettings, type UserControl } from "./perms";
import { setExtraVersions, type PriceVersion } from "./price-book";
import { setItemModes, type PriceMode } from "./item-modes";
import { setAreaRoutes } from "./area-route";
import { setNotForSale, setRemovedProducts } from "./removed-products";
import { setWalletPhones } from "./wallet-lock";
import { oldNamesOf } from "./user-names";

// التجارب بتستخدم جداول لوحدها - tests use their own tables
const PREFIX = /^[a-z_]{3,30}$/.test(process.env.CONTROL_PREFIX ?? "") ? process.env.CONTROL_PREFIX! : "control";
export const KV = `${PREFIX}_kv`;
export const MESSAGES = `${PREFIX}_messages`;
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${KV} (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ${MESSAGES} (
     id bigserial PRIMARY KEY, thread bigint, sender text NOT NULL, recipients text[] NOT NULL, body text NOT NULL,
     link jsonb, reads jsonb NOT NULL DEFAULT '{}'::jsonb, at timestamptz NOT NULL DEFAULT now())`,
  // 📢 رسالة اتبعتت لجروب: all | users | reps - a message sent to a group
  `ALTER TABLE ${MESSAGES} ADD COLUMN IF NOT EXISTS grp text`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
export async function controlDb(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = (client ??= neon(url));
  ready ??= (async () => {
    for (const s of SCHEMA) await sql.query(s);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return sql;
}

export interface ControlSnapshot {
  users: Record<string, UserControl>; // username أو "rep:<id>" - a username or "rep:<id>"
  settings: Partial<ControlSettings>;
  versions: PriceVersion[];
  itemModes?: Record<string, PriceMode>; // ⚖️ كود الصنف ← بيتباع إزاي - the item code → how it is sold
  itemPhotos?: Record<string, string>; // 🖼️ كود الصنف ← نسخة صورته المرفوعة - the item code → its uploaded photo's version
  removed?: Record<string, true>; // 🗑️ المنتجات المحذوفة - deleted products
  notForSale?: Record<string, string>; // 🚫 مش للبيع: الصنف ← إمتى اتعلّم - not for sale: the item → when it was marked
  walletPhones?: Record<string, string[]>; // 📱 رقم حساب المحفظة ← أرقامها - a wallet's account number → its phone numbers
  areaRoutes?: Record<string, string>; // 🗺️ المنطقة (موحّدة) ← المندوب - the normalized area → the rep
  order?: string[]; // ↕️ ترتيب المستخدمين (الداشبورد وبعدهم المناديب) - the users' order (dashboard users, then the app's)
}
const EMPTY: ControlSnapshot = { users: {}, settings: {}, versions: [] };
const CACHE_KEY = `${PREFIX}:snapshot:v1`;
const MEM_MS = 1_000; // تغيير صلاحية بيوصل من أول طلب جاي - a permission change reaches the very next request
let mem: { at: number; value: ControlSnapshot } | null = null;
let loading: Promise<ControlSnapshot> | null = null;

async function fromNeon(): Promise<ControlSnapshot> {
  const sql = await controlDb();
  const rows = (await sql.query(`SELECT key, value FROM ${KV} WHERE key NOT LIKE 'photo:%'`)) as { key: string; value: unknown }[];
  const out: ControlSnapshot = { users: {}, settings: {}, versions: [] };
  for (const r of rows) {
    if (r.key.startsWith("user:")) out.users[r.key.slice(5)] = r.value as UserControl;
    else if (r.key === "settings") out.settings = r.value as Partial<ControlSettings>;
    else if (r.key === "prices") out.versions = r.value as PriceVersion[];
    else if (r.key === "price_modes") out.itemModes = r.value as Record<string, PriceMode>;
    else if (r.key === "item_photos") out.itemPhotos = r.value as Record<string, string>;
    else if (r.key === "removed_products") out.removed = r.value as Record<string, true>;
    else if (r.key === "not_for_sale") out.notForSale = r.value as Record<string, string>;
    else if (r.key === "wallet_phones") out.walletPhones = r.value as Record<string, string[]>;
    else if (r.key === "area_routes") out.areaRoutes = r.value as Record<string, string>;
    else if (r.key === "order") out.order = r.value as string[];
  }
  return out;
}
const RECHECK_MS = 6 * 3600_000;
const share = async (value: ControlSnapshot): Promise<ControlSnapshot> => {
  await getCache().set(CACHE_KEY, JSON.stringify({ at: Date.now(), value }), { ttl: 30 * 24 * 3600, name: "" }).catch(() => getCache().delete(CACHE_KEY).catch(() => undefined));
  return remember(value);
};
const remember = (raw: ControlSnapshot) => {
  const value = { ...raw, users: withDefaultRoles(raw.users) };
  mem = { at: Date.now(), value };
  setExtraVersions(value.versions);
  setItemModes(value.itemModes);
  setAreaRoutes(value.areaRoutes);
  setRemovedProducts(value.removed);
  setNotForSale(value.notForSale);
  setWalletPhones(value.walletPhones);
  return value;
};
// null = مفيش أي مصدر رد (لا كاش ولا Neon) والسيرفر ده لسه جديد - null = nothing answered (no cache, no Neon) on a new instance
export async function controlSnapshotOrNull(): Promise<ControlSnapshot | null> {
  if (mem && Date.now() - mem.at < MEM_MS) return mem.value;
  if (!basketDatabaseUrl()) return remember(EMPTY);
  loading ??= (async () => {
    const raw = await getCache().get(CACHE_KEY).catch(() => null);
    const kept = typeof raw === "string" ? (JSON.parse(raw) as { at: number; value: ControlSnapshot }) : null;
    // النسخة بتفضل 30 يوم (Neon واقف = الأسعار والصلاحيات شغالة)، وبتتراجع على Neon كل 6 ساعات - kept 30 days (prices and
    // permissions survive a Neon outage), re-checked against Neon every 6 hours
    // من غير كاش مشترك النسخة بتاعة السيرفر ده لوحده: Neon هو المرجع - without a shared cache this copy is this instance's own: Neon decides
    if (kept && sharedCache() && Date.now() - kept.at < RECHECK_MS) return remember(kept.value);
    try {
      return await share(await fromNeon());
    } catch (e) {
      if (kept) return remember(kept.value);
      throw e;
    }
  })().finally(() => (loading = null));
  try {
    return await loading;
  } catch (e) {
    console.error("[control] snapshot failed:", e instanceof Error ? e.message : e);
    return mem?.value ?? null; // آخر نسخة سليمة - the last good copy
  }
}
export const controlSnapshot = async (): Promise<ControlSnapshot> => (await controlSnapshotOrNull()) ?? EMPTY;
export const controlSettings = async (): Promise<ControlSettings> => settingsWith((await controlSnapshot()).settings, dashboardConfig.erp.refreshSeconds);
// 💲 نسخ الأسعار من الصفحة تبقى جاهزة لحساب السيرفر - the page's price versions, ready for the server's pricing math
export const loadPriceVersions = async (): Promise<PriceVersion[]> => (await controlSnapshot()).versions;

// حفظ صف (null = امسحه) وتجديد الملخص - save a row (null = delete it) and refresh the snapshot
export async function saveControl(key: string, value: unknown | null, by: string): Promise<void> {
  const sql = await controlDb();
  if (value === null) await sql.query(`DELETE FROM ${KV} WHERE key = $1`, [key]);
  else
    await sql.query(
      `INSERT INTO ${KV} (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [key, JSON.stringify(value), by]
    );
  // الصف اللي بالاسم القديم اتبدل بالجديد - the row under the old name is replaced by the new one
  const at = key.indexOf(":") + 1;
  const old = at ? oldNamesOf(key.slice(at)).map((name) => key.slice(0, at) + name) : [];
  if (old.length) await sql.query(`DELETE FROM ${KV} WHERE key = ANY($1::text[])`, [old]);
  if (key.startsWith("photo:")) return;
  await share(await fromNeon());
}
// تعديل جزء من الصف بس (null = امسح المفتاح): حفظ الاسم أو الصورة عمره ما بيرجّع صلاحيات قديمة لو الأدمن بيعدّلها في نفس اللحظة
// Change part of a row only (null = drop the key): saving a name or photo never brings back old permissions the admin is editing meanwhile
export async function patchControl(key: string, patch: Record<string, unknown>, by: string): Promise<void> {
  const sql = await controlDb();
  const at = key.indexOf(":") + 1;
  const old = oldNamesOf(key.slice(at)).map((name) => key.slice(0, at) + name);
  const drop = Object.keys(patch).filter((k) => patch[k] === null);
  const set = JSON.stringify(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null)));
  await sql.query(
    `INSERT INTO ${KV} (key, value, updated_by) VALUES ($1, (COALESCE((SELECT value FROM ${KV} WHERE key = ANY($5::text[]) LIMIT 1), '{}'::jsonb) - $4::text[]) || $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = (${KV}.value - $4::text[]) || $2::jsonb, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [key, set, by, drop, old]
  );
  if (old.length) await sql.query(`DELETE FROM ${KV} WHERE key = ANY($1::text[])`, [old]);
  await share(await fromNeon());
}
export async function readControl<T>(key: string): Promise<T | null> {
  const sql = await controlDb();
  const rows = (await sql.query(`SELECT value FROM ${KV} WHERE key = $1`, [key])) as { value: T }[];
  return rows[0]?.value ?? null;
}

// ===== 🟢 أونلاين: آخر مرة الجرس سأل (Runtime Cache بس، مش Neon) - online: the bell's last poll (Runtime Cache only, not Neon) =====
const seenKey = (who: string) => `${PREFIX}:seen:${who}`;
const lastMark = new Map<string, number>();
export async function markSeen(who: string): Promise<void> {
  if (Date.now() - (lastMark.get(who) ?? 0) < 20_000) return;
  lastMark.set(who, Date.now());
  await getCache().set(seenKey(who), Date.now(), { ttl: 30 * 24 * 3600, name: "" }).catch(() => undefined);
}
export async function lastSeen(who: string[]): Promise<Record<string, number | null>> {
  const get = (w: string) => getCache().get(seenKey(w)).catch(() => null);
  const at = await Promise.all(who.map(async (w) => (await get(w)) ?? (oldNamesOf(w)[0] ? get(oldNamesOf(w)[0]) : null)));
  return Object.fromEntries(who.map((w, i) => [w, typeof at[i] === "number" ? (at[i] as number) : null]));
}
