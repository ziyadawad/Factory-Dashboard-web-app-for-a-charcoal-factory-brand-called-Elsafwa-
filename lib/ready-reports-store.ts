// 📑 أرشيف التقارير الجاهزة في Neon: لقطة أرقام صغيرة لكل يوم (~5 KB، مفيش PDF) + تعديلات الأدمن + اللي مستخبي
// The ready reports' archive in Neon: a small numbers snapshot per day (~5 KB, no PDFs) + the admin's overrides + what's hidden
import { dashboardConfig } from "@/config/dashboard.config";
import { neon, type NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { cairoToday, cairoTimeOf } from "./cairo-day";
import { buildReadySnapshot, previousDay } from "./ready-reports";
import type { ReadyListPayload, ReadyOverride, ReadySnapshot } from "./ready-reports-types";

// التجارب بتستخدم جداول لوحدها - tests use their own tables
const PREFIX = /^[a-z_]{3,30}$/.test(process.env.READY_REPORTS_PREFIX ?? "") ? process.env.READY_REPORTS_PREFIX! : "ready_report";
const DAYS = `${PREFIX}_days`;
const EDITS = `${PREFIX}_overrides`;
const SETTINGS = `${PREFIX}_settings`;
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${DAYS} (
     day text PRIMARY KEY,
     data jsonb NOT NULL,
     generated_at timestamptz NOT NULL DEFAULT now(),
     generated_by text NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ${EDITS} (
     day text NOT NULL,
     cell text NOT NULL,
     value jsonb NOT NULL,
     original jsonb,
     reason text NOT NULL,
     made_by text NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (day, cell))`,
  `CREATE TABLE IF NOT EXISTS ${SETTINGS} (
     name text PRIMARY KEY,
     value jsonb NOT NULL,
     made_by text NOT NULL DEFAULT '',
     at timestamptz NOT NULL DEFAULT now())`,
];
type Row = Record<string, unknown>;
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function q(text: string, params: unknown[] = []): Promise<Row[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  client ??= neon(url);
  const sql = client;
  ready ??= (async () => {
    for (const statement of SCHEMA) await sql.query(statement);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  await ready;
  return (await sql.query(text, params)) as Row[];
}
const iso = (v: unknown) => new Date(v as string).toISOString();

export async function savedSnapshot(day: string): Promise<ReadySnapshot | null> {
  const rows = await q(`SELECT data FROM ${DAYS} WHERE day = $1`, [day]);
  return (rows[0]?.data as ReadySnapshot) ?? null;
}
export async function saveSnapshot(s: ReadySnapshot): Promise<void> {
  await q(
    `INSERT INTO ${DAYS} (day, data, generated_at, generated_by) VALUES ($1, $2::jsonb, $3, $4)
     ON CONFLICT (day) DO UPDATE SET data = EXCLUDED.data, generated_at = EXCLUDED.generated_at, generated_by = EXCLUDED.generated_by`,
    [s.day, JSON.stringify(s), s.generatedAt, s.by]
  );
}
export async function overridesOf(day: string): Promise<ReadyOverride[]> {
  const rows = await q(`SELECT cell, value, original, reason, made_by, at FROM ${EDITS} WHERE day = $1 ORDER BY at`, [day]);
  return rows.map((r) => ({ cell: String(r.cell), value: r.value as number | string, original: (r.original ?? null) as number | string | null, reason: String(r.reason), by: String(r.made_by), at: iso(r.at) }));
}
// الأصل بيفضل زي أول مرة حتى لو الخانة اتعدلت تاني - the original stays the first one even when the cell is edited again
export async function setOverride(day: string, o: Omit<ReadyOverride, "at">): Promise<void> {
  await q(
    `INSERT INTO ${EDITS} (day, cell, value, original, reason, made_by) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)
     ON CONFLICT (day, cell) DO UPDATE SET value = EXCLUDED.value, reason = EXCLUDED.reason, made_by = EXCLUDED.made_by, at = now()`,
    [day, o.cell, JSON.stringify(o.value), JSON.stringify(o.original), o.reason, o.by]
  );
}
export async function removeOverride(day: string, cell: string): Promise<void> {
  await q(`DELETE FROM ${EDITS} WHERE day = $1 AND cell = $2`, [day, cell]);
}
export async function hiddenParts(): Promise<string[]> {
  const rows = await q(`SELECT value FROM ${SETTINGS} WHERE name = $1`, ["hidden"]);
  return Array.isArray(rows[0]?.value) ? (rows[0].value as string[]) : [];
}
export async function setHidden(hidden: string[], by: string): Promise<void> {
  await q(`INSERT INTO ${SETTINGS} (name, value, made_by) VALUES ('hidden', $1::jsonb, $2) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, made_by = EXCLUDED.made_by, at = now()`, [JSON.stringify(hidden), by]);
}
export async function listDays(): Promise<Omit<ReadyListPayload, "canEdit">> {
  const [days, edits, hidden] = await Promise.all([
    q(`SELECT day, generated_at, generated_by, jsonb_array_length(data->'checks') AS diffs FROM ${DAYS} ORDER BY day DESC LIMIT 1000`),
    q(`SELECT day, count(*)::int AS n FROM ${EDITS} GROUP BY day`),
    hiddenParts(),
  ]);
  const n = new Map(edits.map((r) => [String(r.day), Number(r.n)]));
  return {
    days: days.map((r) => ({ day: String(r.day), generatedAt: iso(r.generated_at), by: String(r.generated_by), diffs: Number(r.diffs ?? 0), overrides: n.get(String(r.day)) ?? 0 })),
    hidden,
    today: cairoToday(),
    startDay: dashboardConfig.readyReports.startDay,
  };
}
// 🔄 عملية غيّرت يوم فات (نقل / إلغاء / تعديل): أي لقطة لليوم ده أو بعده اتعملت قبلها بتتحسب من جديد أول ما تتفتح. مفيش حاجة بتتمسح، وتعديلات
// الأدمن زي ما هي. { أول يوم اتأثر: وقت العملية }
// An action changed a past day (a move / cancel / edit): any snapshot of that day or later made before it is recomputed when next
// opened. Nothing is deleted and the admin's overrides stay. { first affected day: when }
export async function markChanged(from: string): Promise<void> {
  await q(`INSERT INTO ${SETTINGS} (name, value) VALUES ('changed', jsonb_build_object($1::text, $2::text)) ON CONFLICT (name) DO UPDATE SET value = ${SETTINGS}.value || EXCLUDED.value, at = now()`, [from, new Date().toISOString()]);
}
export async function isStale(s: ReadySnapshot): Promise<boolean> {
  const rows = await q(`SELECT value FROM ${SETTINGS} WHERE name = $1`, ["changed"]);
  return Object.entries((rows[0]?.value ?? {}) as Record<string, string>).some(([from, at]) => from <= s.day && at > s.generatedAt);
}
export const archived = (day: string) => day >= dashboardConfig.readyReports.startDay && day <= cairoToday();

// طلبين لنفس اليوم في نفس اللحظة = حساب واحد - two requests for the same day at once = one computation
const building = new Map<string, Promise<ReadySnapshot>>();
export function generate(day: string, by: string): Promise<ReadySnapshot> {
  const have = building.get(day);
  if (have) return have;
  const run = buildReadySnapshot(day, by).finally(() => building.delete(day));
  building.set(day, run);
  return run;
}

// ⏰ الأوتوماتيك: بالليل (بعد 8 القاهرة) النهارده + امبارح تاني، والصبح امبارح بس (عشان اللي بيتسجل متأخر). اتعمل من أقل من
// 20 دقيقة = مبيتعملش تاني. Automatic: in the evening (after 8 pm Cairo) today + yesterday again, in the morning yesterday only
// (for late entries). Made less than 20 minutes ago = skipped
export async function nightlyRun(): Promise<{ made: string[]; skipped: string[]; failed: string[] }> {
  const today = cairoToday();
  const evening = Number(cairoTimeOf(new Date()).slice(0, 2)) >= 20;
  const days = (evening ? [today, previousDay(today)] : [previousDay(today)]).filter(archived);
  const out = { made: [] as string[], skipped: [] as string[], failed: [] as string[] };
  for (const day of days) {
    try {
      const have = await savedSnapshot(day);
      if (have?.by === "auto" && Date.now() - Date.parse(have.generatedAt) < 20 * 60_000) {
        out.skipped.push(day);
        continue;
      }
      await saveSnapshot(await generate(day, "auto"));
      out.made.push(day);
    } catch (error) {
      console.error("[ready-reports] nightly failed:", day, error instanceof Error ? error.message : error);
      out.failed.push(day);
    }
  }
  return out;
}
