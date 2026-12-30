// 🗂️ اللي ERPNext ملوش مكان ليه عن الموظفين (Neon): الملفات المطلوبة من كل موظف / قسم، والنسخ الاحتياطية لللي اتمسحوا
// What ERPNext has no place for about employees (Neon): the papers required per person / section, and the backups of
// deleted employees
import { basketDatabaseUrl } from "./customer-store";
import { neon } from "./neon-db";

const PREFIX = /^[a-z_]{2,30}$/.test(process.env.HR_DAILY_PREFIX ?? "") ? process.env.HR_DAILY_PREFIX! : "hr";
const DOCS = `${PREFIX}_emp_docs`;
const BACKUP = `${PREFIX}_emp_backup`;
const HOLD = `${PREFIX}_emp_hold`;
let ready: Promise<unknown> | null = null;
async function db(text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  const sql = neon(url);
  ready ??= (async () => {
    await sql.query(`CREATE TABLE IF NOT EXISTS ${DOCS} (key text PRIMARY KEY, docs jsonb NOT NULL, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
    await sql.query(`CREATE TABLE IF NOT EXISTS ${BACKUP} (id bigserial PRIMARY KEY, emp text NOT NULL, name text NOT NULL, data jsonb NOT NULL, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
    await sql.query(`CREATE TABLE IF NOT EXISTS ${HOLD} (emp text PRIMARY KEY, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
  })().catch((e) => ((ready = null), Promise.reject(e)));
  await ready;
  return (await sql.query(text, params)) as Record<string, unknown>[];
}

// المفتاح: «section:<قسم>» أو رقم الموظف - the key: "section:<id>" or the employee's id
export const sectionKey = (section: string) => `section:${section}`;
export const requiredLists = async () => new Map((await db(`SELECT key, docs FROM ${DOCS}`)).map((r): [string, string[]] => [String(r.key), (r.docs as unknown[]).map(String)]));
export const saveRequired = (key: string, docs: string[] | null, by: string) =>
  docs
    ? db(`INSERT INTO ${DOCS} (key, docs, made_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET docs = excluded.docs, made_by = excluded.made_by, at = now()`, [key, JSON.stringify(docs), by])
    : db(`DELETE FROM ${DOCS} WHERE key = $1`, [key]);

// ✋ «سيبه»: الأدمن قال ما يتمسحش - "keep them": an admin said not to delete
export const heldEmployees = async () => new Set((await db(`SELECT emp FROM ${HOLD}`)).map((r) => String(r.emp)));
export const holdEmployee = (emp: string, on: boolean, by: string) =>
  on ? db(`INSERT INTO ${HOLD} (emp, made_by) VALUES ($1, $2) ON CONFLICT (emp) DO UPDATE SET made_by = excluded.made_by, at = now()`, [emp, by]) : db(`DELETE FROM ${HOLD} WHERE emp = $1`, [emp]);

// 💾 نسخة قبل المسح. المسح على كذا طلب = كذا نسخة، ومع بعض فيهم كل حاجة - a copy before the delete. A delete over several requests = several
// copies; together they hold everything
export const saveBackup = (emp: string, name: string, data: unknown, by: string) => db(`INSERT INTO ${BACKUP} (emp, name, data, made_by) VALUES ($1, $2, $3::jsonb, $4)`, [emp, name, JSON.stringify(data), by]);
export const backupsOf = (ids: string[]) => db(`SELECT emp, name, made_by, at, data FROM ${BACKUP} WHERE emp IN (SELECT jsonb_array_elements_text($1::jsonb)) ORDER BY id`, [JSON.stringify(ids)]);
