// 🔔 تغييرات العملاء (Neon: customer_changes): كل تعديل / لوكيشن / شيل من الخط بالقديم والجديد ومين وإمتى، وطلبات الشيل
// اللي عليها مديونية (مستنية الأدمن). دي الإشعارات بتاعة الأدمن، وسجل العمليات بيتكتب لوحده من logged()
// Customer changes (Neon: customer_changes): every edit / location / route removal with old, new, who and when, and the
// removal requests with a debt (waiting for the admin). These are the admins' notifications; the operations log is written by logged()
import { neon, NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import type { ChangeKind, ChangeStatus, CustomerChange, CustomerChangesPayload, FieldChange } from "./customer-changes-types";

const T = /^[a-z_]{3,40}$/.test(process.env.CUSTOMER_CHANGES_TABLE ?? "") ? process.env.CUSTOMER_CHANGES_TABLE! : "customer_changes";
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${T} (
     id bigserial PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     customer_id text NOT NULL,
     name text NOT NULL DEFAULT '',
     kind text NOT NULL,
     status text NOT NULL DEFAULT 'done',
     rep_id text,
     by_name text NOT NULL,
     by_kind text NOT NULL,
     changes jsonb NOT NULL DEFAULT '[]'::jsonb,
     reason text NOT NULL DEFAULT '',
     note text NOT NULL DEFAULT '',
     debt numeric NOT NULL DEFAULT 0,
     decided_by text,
     decided_at timestamptz,
     decision_note text NOT NULL DEFAULT '',
     seen_by text[] NOT NULL DEFAULT '{}')`,
  `CREATE INDEX IF NOT EXISTS ${T}_at ON ${T} (at DESC)`,
  // طلب واحد مفتوح لكل عميل - one open request per customer
  `CREATE UNIQUE INDEX IF NOT EXISTS ${T}_open ON ${T} (customer_id) WHERE status = 'pending'`,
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
const toChange = (r: Row): CustomerChange => ({
  id: Number(r.id),
  at: iso(r.at),
  customerId: String(r.customer_id),
  name: String(r.name),
  kind: r.kind as ChangeKind,
  status: r.status as ChangeStatus,
  repId: r.rep_id ? String(r.rep_id) : null,
  by: String(r.by_name),
  byKind: r.by_kind === "rep" ? "rep" : "user",
  changes: Array.isArray(r.changes) ? (r.changes as FieldChange[]) : [],
  reason: String(r.reason ?? ""),
  note: String(r.note ?? ""),
  debt: Number(r.debt ?? 0),
  decidedBy: r.decided_by ? String(r.decided_by) : null,
  decidedAt: r.decided_at ? iso(r.decided_at) : null,
  decisionNote: String(r.decision_note ?? ""),
  ...(r.unseen === undefined ? {} : { unseen: !!r.unseen }),
});

export type NewChange = Pick<CustomerChange, "customerId" | "name" | "kind" | "by" | "byKind"> & Partial<Pick<CustomerChange, "status" | "repId" | "changes" | "reason" | "note" | "debt">>;
// اللي عمل التغيير بنفسه مش بيتبعتله إشعار بيه - whoever made the change isn't notified of it
export async function addChange(c: NewChange): Promise<CustomerChange> {
  const rows = await q(
    `INSERT INTO ${T} (customer_id, name, kind, status, rep_id, by_name, by_kind, changes, reason, note, debt, seen_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12::text[]) RETURNING *`,
    [c.customerId, c.name, c.kind, c.status ?? "done", c.repId ?? null, c.by, c.byKind, JSON.stringify(c.changes ?? []), c.reason ?? "", c.note ?? "", c.debt ?? 0, c.byKind === "user" ? [c.by] : []]
  );
  return toChange(rows[0]);
}
// الإشعار عمره ما يوقّف الحفظ نفسه - a notification never blocks the save itself
export const noteChange = (c: NewChange) => addChange(c).then(() => {}, (e) => console.error("[customer-changes] note failed:", e instanceof Error ? e.message : e));

export async function pendingRemoval(customerId: string): Promise<CustomerChange | null> {
  const rows = await q(`SELECT * FROM ${T} WHERE customer_id = $1 AND status = 'pending'`, [customerId]);
  return rows[0] ? toChange(rows[0]) : null;
}
export async function changeById(id: number): Promise<CustomerChange | null> {
  const rows = await q(`SELECT * FROM ${T} WHERE id = $1`, [id]);
  return rows[0] ? toChange(rows[0]) : null;
}
// آخر شيل للعميل ده - this customer's last removal
export async function lastRemoval(customerId: string): Promise<CustomerChange | null> {
  const rows = await q(`SELECT * FROM ${T} WHERE customer_id = $1 AND kind = 'remove' ORDER BY id DESC LIMIT 1`, [customerId]);
  return rows[0] ? toChange(rows[0]) : null;
}
// from = الحالة اللي كانت قدامه: لو اتغيرت بيرجع null - the status he saw; null when it changed meanwhile
export async function setChangeStatus(id: number, from: ChangeStatus, to: ChangeStatus, by: string, note = ""): Promise<CustomerChange | null> {
  const rows = await q(
    `UPDATE ${T} SET status = $3, decided_by = $4, decided_at = now(), decision_note = $5 WHERE id = $1 AND status = $2 RETURNING *`,
    [id, from, to, by, note]
  );
  return rows[0] ? toChange(rows[0]) : null;
}
// الموافقة اتسجلت بس النقل فشل: الطلب بيرجع مستني - approved but the move failed: the request is pending again
export async function reopenChange(id: number): Promise<void> {
  await q(`UPDATE ${T} SET status = 'pending', decided_by = NULL, decided_at = NULL, decision_note = '' WHERE id = $1`, [id]);
}

// ===== الأدمن - the admins =====
// عدد الجرس: الطلبات المستنية + اللي لسه ماشافهوش - the bell: waiting requests + what he hasn't seen
export async function changeCounts(user: string): Promise<{ pending: number; unseen: number }> {
  const rows = await q(
    `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status <> 'pending' AND NOT ($1 = ANY(seen_by)))::int AS unseen FROM ${T}`,
    [user]
  );
  return { pending: Number(rows[0]?.pending ?? 0), unseen: Number(rows[0]?.unseen ?? 0) };
}
export async function listChanges(user: string, limit = 400): Promise<CustomerChangesPayload> {
  const [rows, counts] = await Promise.all([
    q(`SELECT *, NOT ($1 = ANY(seen_by)) AS unseen FROM ${T} ORDER BY (status = 'pending') DESC, id DESC LIMIT $2`, [user, limit]),
    changeCounts(user),
  ]);
  return { rows: rows.map(toChange), ...counts };
}
export async function markSeen(user: string, upTo: number): Promise<void> {
  await q(`UPDATE ${T} SET seen_by = array_append(seen_by, $1) WHERE id <= $2 AND status <> 'pending' AND NOT ($1 = ANY(seen_by))`, [user, upTo]);
}
