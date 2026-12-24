// تغيير حالة فرن من الداشبورد (صفحة الإنتاج): بيكتب Workstation.status في ERPNext (نفس الحقل اللي الداشبورد بيقراه
// في loadKilns)، وكل تغيير بيتسجل في Neon (kiln_status_log: مين وامتى ومن ايه لإيه والملاحظة) عشان سجل الفرن وفيد الأحداث.
// الحماية: رقم سري للمدير KILN_PIN بيتشيك على السيرفر بس، وكوكي httpOnly 12 ساعة فيه HMAC للرقم (مش الرقم نفسه)
// Changing a kiln's status from the dashboard (production page): writes Workstation.status in ERPNext (the same field
// loadKilns reads); every change is logged in Neon (kiln_status_log: who, when, from → to, note) for the kiln history and
// the activity feed. Protected by a manager PIN (KILN_PIN, checked on the server only) remembered 12h in an httpOnly
// cookie holding an HMAC of the PIN (never the PIN itself)
import { timingSafeEqual } from "node:crypto";
import { neon, NeonQueryFunction } from "./neon-db";
import { NextRequest, NextResponse } from "next/server";
import { erpGet, erpPost } from "./erp";
import { sessionMatches, signSession } from "./session";
import { basketDatabaseUrl } from "./customer-store";
import { KilnStatus } from "./types";

// القيمة اللي بتتكتب في ERPNext لكل حالة (الداشبورد بيقرا Production = شغالة، Maintenance / Problem = صيانة، أي حاجة تانية = متوقفة)
// The value written to ERPNext per status (the dashboard reads Production = working, Maintenance / Problem = maintenance, anything else = stopped)
export const ERP_KILN_STATUS: Record<KilnStatus, string> = {
  working: "Production",
  maintenance: "Maintenance",
  stopped: "Off",
};
export const KILN_STATUS_LABEL: Record<KilnStatus, string> = {
  working: "شغالة",
  maintenance: "صيانة",
  stopped: "متوقفة",
};
const fromErp = (value: string | null | undefined): KilnStatus =>
  value === "Production" ? "working" : value === "Maintenance" || value === "Problem" ? "maintenance" : "stopped";

// ===== الرقم السري - the PIN =====
export const KILN_COOKIE = "kiln-session";
const SESSION_HOURS = 12;

export const kilnPin = () => (process.env.KILN_PIN ?? "").trim();
// الكوكي متوقع بـ SESSION_SECRET - the cookie is signed with SESSION_SECRET (lib/session.ts); wrong PINs: lib/login-limit.ts
const tokenText = (pin: string) => `kiln:v2:${pin}`;
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const kilnPinMatches = (given: string) => !!kilnPin() && same(given.trim(), kilnPin());
export const kilnSessionValid = (request: NextRequest) => {
  const value = request.cookies.get(KILN_COOKIE)?.value;
  return !!kilnPin() && sessionMatches(value, tokenText(kilnPin()));
};
export function setKilnCookie(response: NextResponse) {
  response.cookies.set(KILN_COOKIE, signSession(tokenText(kilnPin())) ?? "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_HOURS * 3600,
    path: "/",
  });
}

// ===== السجل (Neon) - the log =====
export interface KilnStatusChange {
  id: number;
  kiln: string;
  from: KilnStatus;
  to: KilnStatus;
  note: string;
  by: string;
  at: string; // ISO
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kiln_status_log (
     id bigserial PRIMARY KEY, kiln text NOT NULL, from_status text NOT NULL, to_status text NOT NULL,
     note text NOT NULL DEFAULT '', changed_by text NOT NULL DEFAULT '', ip text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS kiln_status_log_kiln ON kiln_status_log (kiln, at DESC)`,
  `CREATE INDEX IF NOT EXISTS kiln_status_log_at ON kiln_status_log (at DESC)`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      for (const statement of SCHEMA) await sql.query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  await ready;
  return client;
}

const toChange = (row: Record<string, unknown>): KilnStatusChange => ({
  id: Number(row.id),
  kiln: String(row.kiln),
  from: row.from_status as KilnStatus,
  to: row.to_status as KilnStatus,
  note: String(row.note ?? ""),
  by: String(row.changed_by ?? ""),
  at: new Date(String(row.at)).toISOString(),
});

// سجل فرن (الأحدث الأول) - a kiln's history (newest first)
export async function kilnHistory(kiln: string, limit = 50): Promise<KilnStatusChange[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT id, kiln, from_status, to_status, note, changed_by, at FROM kiln_status_log WHERE kiln = $1 ORDER BY at DESC LIMIT $2`,
    [kiln, limit],
  )) as Record<string, unknown>[];
  return rows.map(toChange);
}

// آخر تغيير لكل فرن ("آخر تعديل": مين وامتى) - each kiln's latest change ("آخر تعديل": who and when)
export async function kilnLatestChanges(): Promise<Record<string, KilnStatusChange> | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT DISTINCT ON (kiln) id, kiln, from_status, to_status, note, changed_by, at FROM kiln_status_log ORDER BY kiln, at DESC`,
  )) as Record<string, unknown>[];
  return Object.fromEntries(rows.map((r) => [String(r.kiln), toChange(r)]));
}

// التغييرات من وقت معين (لفيد الأحداث) - changes since an instant (for the activity feed)
export async function kilnChangesSince(since: Date): Promise<KilnStatusChange[]> {
  const sql = await db();
  if (!sql) return [];
  // 🐘 البداية متقربة لـ 15 دقيقة عشان نفس السؤال يتكيّش (Neon gateway)، والفلترة بالظبط هنا - rounded so the query is cacheable; exact filter here
  const from = new Date(Math.floor(since.getTime() / 900_000) * 900_000);
  const rows = (await sql.query(
    `SELECT id, kiln, from_status, to_status, note, changed_by, at FROM kiln_status_log WHERE at >= $1 ORDER BY at DESC LIMIT 200`,
    [from.toISOString()],
  )) as Record<string, unknown>[];
  return rows.map(toChange).filter((c) => new Date(c.at).getTime() >= since.getTime());
}

// ===== التغيير نفسه - the change itself =====
export class KilnStatusError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function changeKilnStatus(input: { kiln: string; to: KilnStatus; note: string; by: string; ip: string }) {
  const { kiln, to } = input;
  if (!kiln.trim().startsWith("فرن")) throw new KilnStatusError("ده مش فرن", 400);
  // الحالة الحالية من ERPNext (مش من الكاش) - the current status from ERPNext (not the cache)
  const { data } = await erpGet<{
    data: { name: string; status: string | null };
  }>(`/api/resource/Workstation/${encodeURIComponent(kiln)}`, {
    fields: JSON.stringify(["name", "status"]),
  });
  const from = fromErp(data.status);
  await erpPost("/api/method/frappe.client.set_value", {
    doctype: "Workstation",
    name: kiln,
    fieldname: { status: ERP_KILN_STATUS[to] },
  });
  const note = input.note.trim().slice(0, 300);
  const by = input.by.trim().slice(0, 60);
  let logged = false;
  try {
    const sql = await db();
    if (sql) {
      await sql.query(`INSERT INTO kiln_status_log (kiln, from_status, to_status, note, changed_by, ip) VALUES ($1, $2, $3, $4, $5, $6)`, [
        kiln,
        from,
        to,
        note,
        by,
        input.ip,
      ]);
      logged = true;
    }
  } catch (error) {
    // الحالة اتغيرت في ERPNext خلاص، السجل بس اللي فشل - ERPNext already changed; only the log failed
    console.error("[kiln] status log failed:", error instanceof Error ? error.message : error);
  }
  console.log(`[kiln] ${kiln}: ${from} → ${to} by ${by || "?"}${note ? ` (${note})` : ""}`);
  return { kiln, from, to, erpValue: ERP_KILN_STATUS[to], logged };
}
