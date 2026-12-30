// 🗜️ نسخة مشتركة بين كل السيرفرات (Vercel Runtime Cache، مضغوطة): السيرفر الجديد بيبدأ بيها بدل ما يستنى ERPNext كام ثانية.
// بتتحسب بنفس قاعدة الذاكرة: أقدم من آخر كتابة = متتستخدمش
// A copy shared by every instance (Vercel Runtime Cache, compressed): a new instance starts from it instead of waiting seconds for
// ERPNext. Same rule as the memory cache: older than the last write = never used
import { getCache } from "@vercel/functions";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { sharedCache } from "./neon-db";

const [zip, unzip] = [promisify(gzip), promisify(gunzip)];
const MAX = 1_900_000; // الكاش بياخد لحد 2 ميجا للصف - the cache takes up to 2 MB an entry
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ?? "dev"; // نسخة كود جديدة = شكل بيانات جديد - a new build may change the shape
const keyOf = (name: string) => `copy:${VERSION}:${name}`;

export async function readCopy<T>(name: string): Promise<{ at: number; value: T } | null> {
  if (!sharedCache()) return null;
  try {
    const hit = (await Promise.race([getCache().get(keyOf(name)), new Promise<null>((r) => setTimeout(() => r(null), 1_500))])) as { at: number; z: string } | null;
    if (!hit?.z) return null;
    const text = (await unzip(Buffer.from(hit.z, "base64"))).toString("utf8");
    return { at: hit.at, value: JSON.parse(text, (_, v) => (v && typeof v === "object" && Array.isArray(v.$map) ? new Map(v.$map) : v)) as T };
  } catch {
    return null;
  }
}
export async function saveCopy(name: string, at: number, value: unknown, ttlSeconds: number): Promise<void> {
  if (!sharedCache()) return;
  try {
    const text = JSON.stringify(value, (_, v) => (v instanceof Map ? { $map: Array.from(v) } : v));
    const z = (await zip(text)).toString("base64");
    if (z.length < MAX) await getCache().set(keyOf(name), { at, z }, { ttl: ttlSeconds, name: "" });
  } catch {} // من غير نسخة = زي الأول - without a copy everything works as before
}
