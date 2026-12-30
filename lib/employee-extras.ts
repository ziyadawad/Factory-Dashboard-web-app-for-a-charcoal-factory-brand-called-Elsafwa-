// 🗂️ اللي ERPNext ملوش مكان ليه عن الموظفين (Neon): الملفات المطلوبة من كل موظف / قسم، واللي اتمسحوا من الداشبورد وفضلوا Left في ERPNext
// What ERPNext has no place for about employees (Neon): the papers required per person / section, and those removed from the dashboard who
// stay as Left in ERPNext
import { basketDatabaseUrl } from "./customer-store";
import { neon } from "./neon-db";

const PREFIX = /^[a-z_]{2,30}$/.test(process.env.HR_DAILY_PREFIX ?? "") ? process.env.HR_DAILY_PREFIX! : "hr";
const DOCS = `${PREFIX}_emp_docs`;
const HIDDEN = `${PREFIX}_emp_hidden`;
let ready: Promise<unknown> | null = null;
async function db(text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("no database");
  const sql = neon(url);
  ready ??= (async () => {
    await sql.query(`CREATE TABLE IF NOT EXISTS ${DOCS} (key text PRIMARY KEY, docs jsonb NOT NULL, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
    await sql.query(`CREATE TABLE IF NOT EXISTS ${HIDDEN} (emp text PRIMARY KEY, made_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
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

export const hiddenEmployees = async () => new Set((await db(`SELECT emp FROM ${HIDDEN}`)).map((r) => String(r.emp)));
export const hideEmployees = (ids: string[], by: string) => db(`INSERT INTO ${HIDDEN} (emp, made_by) SELECT x, $2 FROM jsonb_array_elements_text($1::jsonb) AS x ON CONFLICT (emp) DO NOTHING`, [JSON.stringify(ids), by]);
export const showEmployee = (id: string) => db(`DELETE FROM ${HIDDEN} WHERE emp = $1 RETURNING emp`, [id]);
