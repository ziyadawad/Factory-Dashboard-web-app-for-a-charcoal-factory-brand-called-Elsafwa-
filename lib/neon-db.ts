// 🐘 بوابة Neon الوحيدة: كل الـ modules بتعمل neon(url) من هنا بدل @neondatabase/serverless — عشان قاعدة البيانات تنام (الخطة المجانية)
// The one Neon gateway: every module calls neon(url) from here instead of @neondatabase/serverless, so the database can sleep (free plan).
//  - القراية (SELECT) بتتكيّش في Vercel Runtime Cache (مشترك بين كل الـ instances) لحد ما جدول منها يتكتب فيه أو 30 دقيقة.
//    Reads are cached in the Vercel Runtime Cache (shared by every instance) until one of their tables is written, or 30 min.
//  - الكتابة بتمسح كاش الجداول اللي لمستها (بتاج لكل جدول) - a write expires the cache of the tables it touched (one tag per table)
//  - أوامر الـ schema (CREATE … IF NOT EXISTS / ALTER … IF NOT EXISTS) بتتنفذ مرة واحدة بس، مش مع كل cold start
//    Schema statements (CREATE/ALTER … IF NOT EXISTS) run once, not on every cold start
//  - قراية الأقفال والمفاتيح (locked_until, key = $1, uuid = $1 …) دايماً من قاعدة البيانات - lock/key reads always hit the database
// كل ده من غير ما الـ modules تتغير: نفس sql.query(text, params). NEON_CACHE=off يقفله. All without touching the modules; NEON_CACHE=off disables it
import { neon as rawNeon, type NeonQueryFunction } from "@neondatabase/serverless";
import { getCache } from "@vercel/functions";
import { revalidateTag, unstable_cache } from "next/cache";
import { noCache } from "./no-cache";
import { createHash } from "node:crypto";
import { currentActor } from "./actor-context";

export type { NeonQueryFunction } from "@neondatabase/serverless";

const READ_TTL_S = 30 * 60;
const SCHEMA_TTL_S = 7 * 24 * 3600;
const MAX_CACHED_CHARS = 1_500_000;
const WRITE = /\b(insert|update|delete|create|alter|drop|truncate|grant|vacuum|reindex)\b/i;
const SCHEMA = /^\s*(create\s+(unique\s+)?(table|index)\s+if\s+not\s+exists|alter\s+table\s+(if\s+exists\s+)?\S+\s+(add\s+column\s+if\s+not\s+exists|alter\s+column|drop\s+constraint\s+if\s+exists|add\s+constraint)|create\s+extension\s+if\s+not\s+exists|drop\s+index\s+if\s+exists)/i;
// قراية لازم تبقى طازة: أقفال، مفاتيح منع التكرار، وقت السيرفر - reads that must be fresh: locks, idempotency keys, server time
const FRESH = /locked_until|moving_until|claimed_at|\bfor\s+update\b|\bwhere\s+(?:\w+\.)?(?:key|uuid|idem_key)\s*=|pg_|random\(\)|nextval|now\(\)\s+as\b/i;
const TABLE = /\b(?:from|join|into|update|table|exists)\s+(?:only\s+)?"?([a-z_][a-z0-9_]*)"?/gi;

// الكاش المشترك موجود فعلا؟ على Vercel من غير Runtime Cache الـ fallback بيبقى ذاكرة كل instance لوحده = مينفعش يتكيّش
// Is the shared cache really there? On Vercel without the Runtime Cache the fallback is per-instance memory = no caching then
export const sharedCache = () => !process.env.VERCEL || !!process.env.RUNTIME_CACHE_ENDPOINT;
// مفيش Runtime Cache؟ الـ Data Cache بتاع Next (unstable_cache + revalidateTag) — مشترك على Vercel، جوه الطلبات بس
// No Runtime Cache? Next's Data Cache (unstable_cache + revalidateTag) — shared on Vercel, inside requests only
const nextCache = () => !!process.env.VERCEL && !process.env.RUNTIME_CACHE_ENDPOINT;
export const readCacheMode = () => (process.env.NEON_CACHE === "off" ? "off" : sharedCache() ? "runtime" : "next-data-cache");
const off = () => process.env.NEON_CACHE === "off";
const invariant = (e: unknown) => e instanceof Error && /Invariant|incrementalCache missing|static generation store missing/i.test(e.message);
const tablesOf = (text: string) => Array.from(new Set(Array.from(text.matchAll(TABLE), (m) => m[1].toLowerCase()))).filter((t) => !["select", "set", "not", "lateral", "conflict"].includes(t));
const tagOf = (db: string, table: string) => `neon:${db}:${table}`;
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 24);

// التواريخ بترجع Date زي ما Neon بيرجعها - Dates come back as Date objects, like Neon returns them
function encode(v: unknown): string {
  return JSON.stringify(v, function (this: Record<string, unknown>, k, val) {
    const o = this[k];
    return o instanceof Date ? { $d: o.toISOString() } : val;
  });
}
const decode = (s: string): unknown => JSON.parse(s, (_k, v) => (v && typeof v === "object" && typeof (v as { $d?: unknown }).$d === "string" && Object.keys(v).length === 1 ? new Date((v as { $d: string }).$d) : v));

// 📊 عدّاد بسيط لكل instance (بيظهر في صفحة 9) - a tiny per-instance counter (shown on page 9)
export const neonStats = { since: new Date().toISOString(), db: 0, cached: 0, writes: 0, schemaSkipped: 0, failed: 0, lastError: null as string | null, lastErrorAt: null as string | null, lastDbAt: null as string | null };

// كتابة حصلت هنا من شوية؟ نقرا من قاعدة البيانات (لحد ما الكاش المشترك يتمسح) - written here moments ago? read from the database
const recentWrite = new Map<string, number>();
const schemaDone = new Set<string>();

type Raw = NeonQueryFunction<false, false>;

// ===== 🧯 Neon واقف؟ العملية في ERPNext بتكمل، والكتابة بتستنى في طابور وبتتعاد لوحدها =====
// Neon down? The ERPNext operation goes on; the Neon write waits in a queue and is replayed on its own.
// الطابور في Vercel Runtime Cache (مشترك، 30 يوم) + نسخة في الذاكرة. كل اللي بيتحط فيه لازم يبقى idempotent (ON CONFLICT …)
// The queue lives in the Vercel Runtime Cache (shared, 30 days) + a memory copy. Everything queued must be idempotent
export const NEON_DOWN_NOTICE = "Neon مش متاح - العملية اتسجلت في ERPNext";
export function isNeonError(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /NeonDbError|exceeded the quota|HTTP status \d{3}|neon|fetch failed|ECONN|ETIMEDOUT|database|connection/i.test(text) && !/^RepError/.test(text);
}
type QueuedWrite = { id: string; text: string; params: unknown[]; label: string; at: string; tries: number; lastError?: string };
const QUEUE_KEY = (db: string) => `neon:${db}:queue`;
const memQueue = new Map<string, QueuedWrite[]>();
const lastFlushCheck = new Map<string, number>();
const urlOf = new WeakMap<object, { url: string; db: string }>();
// اتحط حاجة في الطابور خلال الطلب ده؟ (الـ route بيقول للمستخدم) - was anything queued during this request? (the route tells the user)
let queuedTick = 0;
export const queuedCount = () => queuedTick;

async function readQueue(db: string): Promise<QueuedWrite[]> {
  const raw = await getCache().get(QUEUE_KEY(db)).catch(() => null);
  const shared = typeof raw === "string" ? (JSON.parse(raw) as QueuedWrite[]) : [];
  const byId = new Map<string, QueuedWrite>();
  for (const w of [...shared, ...(memQueue.get(db) ?? [])]) byId.set(w.id, w);
  return Array.from(byId.values()).sort((a, b) => a.at.localeCompare(b.at));
}
async function writeQueue(db: string, list: QueuedWrite[]): Promise<void> {
  memQueue.set(db, list);
  await getCache().set(QUEUE_KEY(db), JSON.stringify(list), { ttl: 30 * 24 * 3600, name: "" }).catch(() => undefined);
}
async function enqueue(db: string, w: Omit<QueuedWrite, "id" | "at" | "tries">): Promise<void> {
  const item: QueuedWrite = { ...w, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: new Date().toISOString(), tries: 0 };
  queuedTick += 1;
  const actor = currentActor();
  if (actor) actor.neonQueued = true;
  await writeQueue(db, [...(await readQueue(db)), item]);
  console.error(`[neon] queued (${w.label}): Neon unavailable — will retry`);
}
// بعد أي سؤال نجح: لو فيه طابور (بنبص كل دقيقة بالكتير) بنعيده بالترتيب - after any successful query: replay the queue (checked ≤ once a minute)
async function flushQueue(db: string, direct: (text: string, params: unknown[]) => Promise<unknown>): Promise<void> {
  if (Date.now() - (lastFlushCheck.get(db) ?? 0) < 60_000) return;
  lastFlushCheck.set(db, Date.now());
  const list = await readQueue(db);
  if (!list.length) return;
  const left: QueuedWrite[] = [];
  for (const w of list) {
    try {
      await direct(w.text, w.params);
      const tables = tablesOf(w.text);
      if (tables.length) {
        if (nextCache())
          for (const t of tables)
            try {
              revalidateTag(tagOf(db, t));
            } catch {}
        else await getCache().expireTag(tables.map((t) => tagOf(db, t))).catch(() => undefined);
      }
      console.log(`[neon] replayed (${w.label})`);
    } catch (e) {
      const tries = w.tries + 1;
      if (tries < 200) left.push({ ...w, tries, lastError: e instanceof Error ? e.message.slice(0, 200) : String(e) });
      else console.error(`[neon] dropped after ${tries} tries (${w.label}):`, e instanceof Error ? e.message : e);
      if (isNeonError(e)) {
        left.push(...list.slice(list.indexOf(w) + 1));
        break;
      }
    }
  }
  // اللي اتضاف من instance تاني في النص بيفضل - items added meanwhile by another instance are kept
  const now = await readQueue(db);
  const done = new Set(list.map((w) => w.id).filter((id) => !left.some((l) => l.id === id)));
  await writeQueue(db, [...left, ...now.filter((w) => !done.has(w.id) && !left.some((l) => l.id === w.id))]);
}
export async function neonQueueState(url: string): Promise<{ pending: number; oldest: string | null; lastError: string | null }> {
  const list = await readQueue(hash(url.replace(/:[^:@/]*@/, "@")).slice(0, 8));
  return { pending: list.length, oldest: list[0]?.at ?? null, lastError: list.find((w) => w.lastError)?.lastError ?? null };
}

// ✍️ كتابة "ناعمة": لو Neon واقف بتستنى في الطابور ومبتوقفش العملية (رجوع false = اتحطت في الطابور)
// A "soft" write: when Neon is down it waits in the queue and never stops the operation (false = queued)
export async function softWrite(sql: Raw, text: string, params: unknown[], label: string): Promise<boolean> {
  try {
    await sql.query(text, params as never[]);
    return true;
  } catch (e) {
    const meta = urlOf.get(sql as unknown as object);
    if (!meta || !isNeonError(e)) throw e;
    await enqueue(meta.db, { text, params, label });
    return false;
  }
}
// من غير client (Neon مش متاح خالص وقت الطلب) - with no client (Neon unreachable at request time)
export async function queueWrite(url: string, text: string, params: unknown[], label: string): Promise<void> {
  await enqueue(hash(url.replace(/:[^:@/]*@/, "@")).slice(0, 8), { text, params, label });
}
type QueryFn = (text: string, params?: unknown[], opts?: unknown) => Promise<unknown>;

// 🧹 قراية قديمة اتكشفت (حد كتب في القاعدة من برّه الموقع: سكريبت مثلا، ومقدرش يمسح الكاش المشترك): نمسح كاش الجداول دي
// A stale read was detected (someone wrote to the database from outside the site, e.g. a script, which can't expire the shared
// cache): drop these tables' cached reads
export async function forgetReads(url: string, tables: string[]): Promise<void> {
  const db = hash(url.replace(/:[^:@/]*@/, "@")).slice(0, 8);
  const now = Date.now();
  for (const t of tables) recentWrite.set(t, now);
  if (nextCache()) {
    for (const t of tables)
      try {
        revalidateTag(tagOf(db, t));
      } catch {}
  } else await getCache().expireTag(tables.map((t) => tagOf(db, t))).catch(() => undefined);
}

export function neon(url: string): Raw {
  // ⚠️ Next بيغلّف fetch وبيخزّن أي POST لوحده (نفس السؤال = نفس الرد القديم للأبد) لو الـ route ملمسش headers/cookies قبله. الكاش بتاعنا تحت
  // هو الوحيد. Next patches fetch and silently keeps a POST's answer forever (same query = the same old answer) when the route
  // touched no headers/cookies before it. The cache below is the only one
  const raw = rawNeon(url, { fetchOptions: { cache: "no-store" } });
  // الأصلي قبل ما نبدّله (وإلا direct بينادي نفسه) - the original, captured before the override (else direct calls itself)
  const original = raw.query.bind(raw);
  const direct: QueryFn = (text, params, opts) => original(text, (params ?? []) as never[], opts as never) as unknown as Promise<unknown>;
  const db = hash(url.replace(/:[^:@/]*@/, "@")).slice(0, 8);
  const hit = async (text: string, params: unknown[] | undefined, opts: unknown) => {
    neonStats.db += 1;
    neonStats.lastDbAt = new Date().toISOString();
    if (process.env.NEON_DEBUG === "1") console.log(`[neon] db: ${text.replace(/\s+/g, " ").slice(0, 70)}`);
    try {
      const out = await direct(text, params, opts);
      void flushQueue(db, (t, p) => direct(t, p, undefined)).catch(() => undefined);
      return out;
    } catch (e) {
      neonStats.failed += 1;
      neonStats.lastError = e instanceof Error ? e.message.slice(0, 200) : String(e);
      neonStats.lastErrorAt = new Date().toISOString();
      throw e;
    }
  };
  const query: QueryFn = async (text, params, opts) => {
    if (off() || opts) return hit(text, params, opts);
    const cache = getCache();
    if (SCHEMA.test(text)) {
      const key = `neon:${db}:schema:${hash(text)}`;
      if (nextCache() && !schemaDone.has(key)) {
        try {
          let ran = false;
          await unstable_cache(
            async () => {
              ran = true;
              await hit(text, params, opts);
              return "1";
            },
            [key],
            { revalidate: SCHEMA_TTL_S }
          )();
          schemaDone.add(key);
          if (!ran) neonStats.schemaSkipped += 1;
          return [];
        } catch (e) {
          if (!invariant(e)) throw e;
        }
      }
      if (schemaDone.has(key) || (await cache.get(key).catch(() => null))) {
        schemaDone.add(key);
        neonStats.schemaSkipped += 1;
        return [];
      }
      const out = await hit(text, params, opts);
      schemaDone.add(key);
      await cache.set(key, 1, { ttl: SCHEMA_TTL_S, name: "" }).catch(() => undefined);
      return out;
    }
    const tables = tablesOf(text);
    if (WRITE.test(text)) {
      neonStats.writes += 1;
      try {
        return await hit(text, params, opts);
      } finally {
        // حتى لو فشلت (ممكن تكون اتنفذت) - even on failure (it may have run)
        const now = Date.now();
        for (const t of tables) recentWrite.set(t, now);
        if (tables.length) {
          if (nextCache())
            for (const t of tables)
              try {
                revalidateTag(tagOf(db, t));
              } catch {}
          else await cache.expireTag(tables.map((t) => tagOf(db, t))).catch(() => undefined);
        }
      }
    }
    if (FRESH.test(text) || noCache() || !tables.length || tables.some((t) => Date.now() - (recentWrite.get(t) ?? 0) < 10_000)) return hit(text, params, opts);
    const key = `neon:${db}:q:${hash(`${text}\u0000${encode(params ?? [])}`)}`;
    if (nextCache()) {
      let ran = false;
      try {
        const body = await unstable_cache(
          async () => {
            ran = true;
            return encode(await hit(text, params, opts));
          },
          [key],
          { tags: tables.map((t) => tagOf(db, t)), revalidate: READ_TTL_S }
        )();
        if (!ran) neonStats.cached += 1;
        return decode(body);
      } catch (e) {
        if (!invariant(e)) throw e;
        return hit(text, params, opts);
      }
    }
    const cached = await cache.get(key).catch(() => null);
    if (typeof cached === "string") {
      neonStats.cached += 1;
      return decode(cached);
    }
    const rows = await hit(text, params, opts);
    const body = encode(rows);
    if (body.length <= MAX_CACHED_CHARS) await cache.set(key, body, { ttl: READ_TTL_S, tags: tables.map((t) => tagOf(db, t)), name: "" }).catch(() => undefined);
    return rows;
  };
  (raw as unknown as { query: QueryFn }).query = query;
  urlOf.set(raw as unknown as object, { url, db });
  return raw;
}
