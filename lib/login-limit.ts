// Wrong-login limit for every PIN / password (reps, manager PIN, operator, kilns, dashboard), in Neon so all server
// instances share it (table login_attempts; in memory per instance when the database doesn't answer).
// An attempt is counted BEFORE the PIN is checked, in one atomic statement, so parallel requests can't slip past the
// limit; a correct login gives the count back. PINs are never stored or logged
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { NextRequest } from "next/server";
import { basketDatabaseUrl } from "./customer-store";

export type LoginScope = "rep" | "manager" | "operator" | "kiln" | "dashboard";
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const LOCKED_MESSAGE = `محاولات غلط كتير — استنى ${LOCK_MINUTES} دقيقة`;
// All devices together within the window, so a 4-digit PIN can't be walked from many IPs. Not for the dashboard: its
// password is long, and outsiders must not be able to lock the owner out
const GLOBAL_MAX: Partial<Record<LoginScope, number>> = { rep: 40, operator: 30, kiln: 20 };
const DB_TIMEOUT_MS = 4000;

const SCHEMA = `CREATE TABLE IF NOT EXISTS login_attempts (
  key text PRIMARY KEY, fails int NOT NULL, expires_at timestamptz NOT NULL)`;
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<unknown> | null = null;

async function query(text: string, params: unknown[]): Promise<Record<string, unknown>[] | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  const work = (async () => {
    const sql = (client ??= neon(url));
    ready ??= sql.query(SCHEMA).catch((error) => {
      ready = null;
      throw error;
    });
    await ready;
    return (await sql.query(text, params)) as Record<string, unknown>[];
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS)))]);
  } catch (error) {
    work.catch(() => {});
    console.error("[login-limit] database failed, using memory:", error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const memory = new Map<string, { fails: number; until: number }>();

// Adds one attempt and returns the count. Reaching the limit restarts the clock, so the lock lasts LOCK_MINUTES from
// the last counted try; attempts during the lock don't extend it
async function add(key: string, limit: number, minutes = LOCK_MINUTES): Promise<number> {
  const rows = await query(
    `INSERT INTO login_attempts AS a (key, fails, expires_at) VALUES ($1, 1, now() + $3 * interval '1 minute')
     ON CONFLICT (key) DO UPDATE SET
       fails = CASE WHEN a.expires_at <= now() THEN 1 ELSE a.fails + 1 END,
       expires_at = CASE WHEN a.expires_at <= now() OR a.fails + 1 = $2::int THEN now() + $3 * interval '1 minute' ELSE a.expires_at END
     RETURNING fails`,
    [key, limit, minutes]
  );
  if (rows?.[0]) return Number(rows[0].fails);
  const now = Date.now();
  const hit = memory.get(key);
  const fails = hit && hit.until > now ? hit.fails + 1 : 1;
  memory.set(key, { fails, until: fails === 1 || fails === limit ? now + minutes * 60_000 : hit!.until });
  return fails;
}

// The same counter for other limits (the /prices order requests): counts one and returns the total in the window
export const hitLimit = (key: string, limit: number, minutes: number): Promise<number> => add(key, limit, minutes);

// العدد الحالي من غير ما يزود - the current count without adding one
export async function peekLimit(key: string): Promise<number> {
  const rows = await query(`SELECT fails FROM login_attempts WHERE key = $1 AND expires_at > now()`, [key]);
  if (rows) return rows[0] ? Number(rows[0].fails) : 0;
  const hit = memory.get(key);
  return hit && hit.until > Date.now() ? hit.fails : 0;
}

export function clientIp(request: NextRequest): string {
  return ((request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

export type LoginAttempt = { locked: boolean; succeeded: () => Promise<void> };
// Call once per try, before checking the PIN. locked = refuse without checking; succeeded() = the PIN was right
export async function startAttempt(scope: LoginScope, ip: string, who = ""): Promise<LoginAttempt> {
  const mine = `${scope}:${ip}:${who}`;
  const all = `${scope}:all`;
  const globalMax = GLOBAL_MAX[scope];
  const locked: LoginAttempt = { locked: true, succeeded: async () => {} };
  // Own limit first: one blocked device must not use up the shared limit
  if ((await add(mine, MAX_TRIES)) > MAX_TRIES) return locked;
  if (globalMax && (await add(all, globalMax)) > globalMax) return locked;
  return {
    locked: false,
    succeeded: async () => {
      memory.delete(mine);
      const shared = memory.get(all);
      if (shared) shared.fails = Math.max(0, shared.fails - 1);
      // Also drops rows that ended more than a day ago, so the table stays small
      await query(
        `WITH gone AS (DELETE FROM login_attempts WHERE key = $1 OR (key <> $2 AND expires_at < now() - interval '1 day'))
         UPDATE login_attempts SET fails = greatest(0, fails - 1) WHERE key = $2`,
        [mine, all]
      );
    },
  };
}
