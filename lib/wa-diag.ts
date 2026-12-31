// 🔎 تشخيص برنامج الواتساب من كمبيوتر الـ IT (wa-sender/diagnose.ps1): بيتقري من الأدمن بس، وبيختفي بعد 24 ساعة. السيرفر بس
// The WhatsApp program's diagnosis from the IT PC (wa-sender/diagnose.ps1): read by admins only, gone after 24 hours. Server only
import { itAgentSecret } from "./it-store";
import { waQuery } from "./wa-store";

export const DIAG_MAX = 4_000_000;
const KEEP = 5;
let ready: Promise<unknown> | null = null;
const table = () =>
  (ready ??= waQuery(`CREATE TABLE IF NOT EXISTS wa_diag (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), body text NOT NULL)`).catch((e) => {
    ready = null;
    throw e;
  }));

export async function purgeDiag(): Promise<void> {
  await table();
  await waQuery(`DELETE FROM wa_diag WHERE at < now() - interval '24 hours' OR id NOT IN (SELECT id FROM wa_diag ORDER BY id DESC LIMIT ${KEEP})`);
}
export async function saveDiag(raw: string): Promise<number> {
  await table();
  // الملف بييجي نضيف من الجهاز، ودي مرة تانية للاحتياط - it arrives stripped; this is a second time, to be safe
  let body = raw.replace(/\u0000/g, "");
  for (const s of [itAgentSecret(), (process.env.WA_SEND_PASSWORD ?? "").trim()]) if (s) body = body.split(s).join("***");
  const [row] = await waQuery(`INSERT INTO wa_diag (body) VALUES ($1) RETURNING id`, [body]);
  await purgeDiag();
  return Number(row.id);
}
export async function latestDiag(): Promise<{ id: number; at: string; body: string } | null> {
  await purgeDiag();
  const [r] = await waQuery(`SELECT id, at::text AS at, body, now() AS x FROM wa_diag WHERE at > now() - interval '24 hours' ORDER BY id DESC LIMIT 1`);
  return r ? { id: Number(r.id), at: String(r.at), body: String(r.body) } : null;
}
