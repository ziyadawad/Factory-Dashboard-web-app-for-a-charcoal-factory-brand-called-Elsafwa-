// 🗓️ التقارير اليومية (Neon: daily_reports): كل صف = تقرير + جروب + ساعة + اسم ملف. برنامج الواتساب على كمبيوتر الـ IT بيسأل كل 5 ثواني،
// وهو ده المنبه: لو فيه صف جه معاده السيرفر بيعمل الـ PDF ويحطه في طابور الواتساب
// The scheduled reports (Neon: daily_reports): a row = report + group + time + file name. The IT PC's WhatsApp program polls every 5 s, and that is
// the alarm clock: when a row is due the server makes the PDF and puts it on the WhatsApp outbox
import { getCache } from "@vercel/functions";
import { cairoTimeOf, cairoToday } from "./cairo-day";
import { basketDatabaseUrl } from "./customer-store";
import { cleanFileName, dailyDef, type DailyAgent, type DailyInput, type DailyPayload, type DailyRow, type DailyState } from "./daily-reports-types";
import { neon, type NeonQueryFunction } from "./neon-db";
import { visibleGroup, waQuery } from "./wa-store";

// التجارب بتستخدم جدول لوحدها - tests use their own table
export const DAILY_TABLE = /^[a-z_]{3,40}$/.test(process.env.DAILY_REPORTS_TABLE ?? "") ? process.env.DAILY_REPORTS_TABLE! : "daily_reports";
const SCHEMA = `CREATE TABLE IF NOT EXISTS ${DAILY_TABLE} (
  id bigserial PRIMARY KEY, report text NOT NULL, employee jsonb, group_id text NOT NULL, group_name text NOT NULL DEFAULT '',
  at_time text NOT NULL, file_name text NOT NULL, is_on boolean NOT NULL DEFAULT true,
  last_day text, status text NOT NULL DEFAULT 'never', error text, outbox_id bigint, tries int NOT NULL DEFAULT 0,
  claimed_at timestamptz, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`;
export type Row = Record<string, unknown>;
export class DailyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<unknown> | null = null;
export async function dailyQuery(text: string, params: unknown[] = []): Promise<Row[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new DailyError("DATABASE_URL مش متظبط", 503);
  const sql = (client ??= neon(url));
  ready ??= sql.query(SCHEMA).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return (await sql.query(text, params)) as Row[];
}
const all = () => dailyQuery(`SELECT * FROM ${DAILY_TABLE} ORDER BY at_time, id`);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
export const MAX_TRIES = 3;
const BUSY_MS = 100_000; // أطول من عمر الطلب (60 ثانية): مفيش اتنين بيعملوا نفس التقرير - longer than a request lives, so never two makers at once

// ===== برنامج الواتساب بيعرف يبعت ملفات؟ - can the WhatsApp program send files? =====
const AGENT_KEY = "daily-reports:agent-docs";
const IMAGES_KEY = "factory-wa:agent-images"; // 🖼️ وصور بكلام (فواتير المصنع) - and pictures with a caption (the factory's invoices)
const marked = new Map<string, number>();
async function mark(key: string): Promise<void> {
  if (Date.now() - (marked.get(key) ?? 0) < 60_000) return;
  marked.set(key, Date.now());
  await getCache().set(key, Date.now(), { ttl: 30 * 24 * 3600, name: "" }).catch(() => undefined);
}
export const markDocsAgent = () => mark(AGENT_KEY);
export const markImagesAgent = () => mark(IMAGES_KEY);
// 📡 أي سؤال على الطابور = البرنامج شغال والواتساب متوصل، حتى لو قديم - any outbox poll = the program runs with WhatsApp connected, even an old one
const POLL_KEY = "factory-wa:agent-poll";
export const markPollAgent = () => mark(POLL_KEY);
// old = مبيعرفش يبعت صور (الفواتير بتستنى)، off = مش بيسأل خالص - old = can't send pictures (invoices wait); off = not asking at all
export async function imagesAgentState(): Promise<DailyAgent> {
  const [images, poll] = await Promise.all([agentState(IMAGES_KEY), agentState(POLL_KEY)]);
  return images === "on" ? "on" : poll === "on" ? "old" : "off";
}
export async function agentState(key = AGENT_KEY): Promise<DailyAgent> {
  const at = Number(await getCache().get(key).catch(() => 0)) || 0;
  return !at ? "old" : Date.now() - at < 5 * 60_000 ? "on" : "off";
}

// ===== الصفوف - the rows =====
export async function dailyPayload(): Promise<DailyPayload> {
  const rows = await all();
  const ids = rows.map((r) => Number(r.outbox_id)).filter(Boolean);
  const [out, agent] = await Promise.all([ids.length ? waQuery(`SELECT id, status, error, created_at, done_at FROM wa_outbox WHERE id = ANY($1::bigint[])`, [ids]) : [], agentState()]);
  return {
    agent, today: cairoToday(),
    rows: rows.map((r): DailyRow => {
      const o = r.status === "queued" ? out.find((x) => Number(x.id) === Number(r.outbox_id)) : null;
      const started = r.claimed_at ? new Date(r.claimed_at as string).getTime() : 0;
      const state: DailyState = o ? (o.status === "sent" ? "sent" : o.status === "failed" ? "failed" : "waiting") : r.status === "running" ? (Date.now() - started < BUSY_MS ? "running" : "failed") : r.status === "failed" ? "failed" : "never";
      const raw = o ? (o.error ? String(o.error) : null) : r.error ? String(r.error) : null;
      return {
        id: Number(r.id), report: String(r.report), employee: (r.employee as DailyRow["employee"]) ?? null, groupId: String(r.group_id), groupName: String(r.group_name), at: String(r.at_time), fileName: String(r.file_name), on: !!r.is_on,
        state, stateAt: iso(o?.done_at ?? r.claimed_at), error: state !== "failed" ? null : raw === "expired" ? "الواتساب على كمبيوتر الـ IT ماكانش متوصل" : raw ?? "التقرير أخد وقت طويل",
      };
    }),
  };
}
export async function saveDaily(input: Partial<DailyInput>, by: string): Promise<string> {
  const def = dailyDef(input.report);
  if (!def) throw new DailyError("اختار التقرير");
  const at = String(input.at ?? "");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new DailyError("الساعة غلط");
  const file = cleanFileName(String(input.fileName ?? ""));
  if (!file) throw new DailyError("اكتب اسم الملف");
  const who = input.employee;
  if (def.staff && !(who && typeof who.id === "string" && who.id && typeof who.name === "string")) throw new DailyError("اختار الموظف");
  const employee = def.staff ? JSON.stringify({ id: who!.id.slice(0, 140), name: who!.name.slice(0, 140) }) : null;
  const group = await visibleGroup(String(input.groupId ?? ""));
  if (!group) throw new DailyError("الجروب مش موجود");
  // الساعة عدت النهارده = أول مرة بكرة - the time already passed today = it starts tomorrow
  const passed = at <= cairoTimeOf(new Date()).slice(0, 5) ? cairoToday() : null;
  const values = [def.id, employee, group.id, group.name, at, file];
  if (input.id === undefined) await dailyQuery(`INSERT INTO ${DAILY_TABLE} (report, employee, group_id, group_name, at_time, file_name, last_day, created_by) VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8)`, [...values, passed, by]);
  else {
    // الميعاد اتغير لساعة لسه جاية = يتبعت النهارده في الميعاد الجديد - moved to a later time today = it goes today at the new time
    const rows = await dailyQuery(
      `UPDATE ${DAILY_TABLE} SET last_day = CASE WHEN at_time = $5 THEN last_day ELSE $7 END, tries = CASE WHEN at_time = $5 THEN tries ELSE ${MAX_TRIES} END,
         report = $1, employee = $2::jsonb, group_id = $3, group_name = $4, at_time = $5, file_name = $6 WHERE id = $8 RETURNING id`,
      [...values, passed, Number(input.id)]
    );
    if (!rows[0]) throw new DailyError("التقرير ده اتمسح", 404);
  }
  return `${def.title} ← ${group.name} الساعة ${at}`;
}
const found = (rows: Row[]) => {
  if (!rows[0]) throw new DailyError("التقرير ده اتمسح", 404);
  return `${dailyDef(rows[0].report)?.title ?? rows[0].report} ← ${rows[0].group_name}`;
};
export async function switchDaily(id: number, on: boolean): Promise<string> {
  // تشغيل بعد الميعاد = من بكرة - switched on after its time = from tomorrow
  return found(await dailyQuery(`UPDATE ${DAILY_TABLE} SET is_on = $2, last_day = CASE WHEN $2 AND at_time <= $3 THEN $4 ELSE last_day END, tries = ${MAX_TRIES} WHERE id = $1 RETURNING report, group_name`, [id, on, cairoTimeOf(new Date()).slice(0, 5), cairoToday()]));
}
export const deleteDaily = async (id: number) => found(await dailyQuery(`DELETE FROM ${DAILY_TABLE} WHERE id = $1 RETURNING report, group_name`, [id]));

// ===== ⏰ الميعاد - the clock =====
let kicked = 0;
// واحد واحد: لو فيه تقرير بيتعمل الباقي بيستنى - one at a time: while a report is being made the others wait
export async function dueDaily(): Promise<number | null> {
  if (Date.now() - kicked < 15_000) return null;
  const rows = await all(); // متكيّشة لحد ما الجدول يتغير، فالسؤال كل 5 ثواني مبيصحّيش Neon - cached until the table changes, so the 5 s poll doesn't wake Neon
  const [today, now] = [cairoToday(), cairoTimeOf(new Date()).slice(0, 5)];
  const age = (r: Row) => Date.now() - (r.claimed_at ? new Date(r.claimed_at as string).getTime() : 0);
  if (rows.some((r) => r.status === "running" && age(r) < BUSY_MS)) return null;
  const due = rows.find((r) => r.is_on && String(r.at_time) <= now && (r.last_day !== today || (["failed", "running"].includes(String(r.status)) && Number(r.tries) < MAX_TRIES && age(r) > 120_000)));
  if (!due) return null;
  kicked = Date.now();
  return Number(due.id);
}
