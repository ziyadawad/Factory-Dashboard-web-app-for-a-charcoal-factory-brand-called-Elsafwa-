// ✍️ «آخر كتابة»: وقت آخر عملية غيّرت أرقام (فاتورة، تحصيل، نقل يوم، إلغاء، مخزن…) من أي حد ومن أي سيرفر. متخزن في Vercel Runtime
// Cache، فأي كاش في ذاكرة أي سيرفر أقدم منه = بيتقري من جديد (lib/no-cache.ts)، ونسخ الـ CDN بتتمسح مع كل عملية
// The "last write": when anything last changed the numbers (an invoice, a collection, a day move, a cancel, stock…), by anyone on
// any instance. Kept in the Vercel Runtime Cache, so a memory cache older than it is reloaded on every instance
// (lib/no-cache.ts), and the CDN's copies are deleted with every such action
import { getCache, waitUntil } from "@vercel/functions";
import { purgeCdn } from "./cdn-cache";

const KEY = "dash:last-write:v1";
const READ_MS = 1_000;
const TTL_S = 3600; // أطول من أي كاش أرقام في الذاكرة - longer than any figures cache in memory
// واحد للسيرفر كله (كل route ملف لوحده) - one per instance (each route is its own bundle)
const state = ((globalThis as { __dashLastWrite?: { at: number; read: number; loading: Promise<void> | null } }).__dashLastWrite ??= { at: 0, read: 0, loading: null });

export const lastWrite = (): number => state.at;

// أول كل قراية: السيرفر ده يعرف آخر كتابة حصلت في أي مكان - at the start of every read: this instance learns of the newest write anywhere
export async function syncWrites(): Promise<number> {
  if (Date.now() - state.read < READ_MS) return state.at;
  state.loading ??= (async () => {
    // الكاش ما ردش في ثانية ونص = نكمل من غيره (كان بيوقف كل القرايات) - no answer from the cache in 1.5 s = go on without it (it used to hold every read)
    const at = await Promise.race([getCache().get(KEY).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 1_500))]);
    if (typeof at === "number") state.at = Math.max(state.at, at);
    state.read = Date.now();
  })().finally(() => (state.loading = null));
  await state.loading;
  return state.at;
}

// بعد كل عملية نجحت وقبل الرد. المسح التاني بعد 5 ثواني لطلب كان ماشي وقت العملية ورجّع القديم - after every successful action, before
// the reply. The second purge 5 s later is for a request that was already running and stored the old answer
export async function markWrite(): Promise<void> {
  state.at = Date.now();
  await getCache().set(KEY, state.at, { ttl: TTL_S, name: "" }).catch(() => undefined);
  await purgeCdn();
  try {
    waitUntil(new Promise<void>((done) => setTimeout(done, 5_000)).then(purgeCdn));
  } catch {} // برّه Vercel - outside Vercel
}
