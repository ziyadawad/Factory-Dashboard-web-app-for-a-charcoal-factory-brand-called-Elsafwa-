// 💬 رسايل الإدارة: الأدمن بيبعت، والمستخدم بيقرا (بالوقت) ويرد. كل واحد بيشوف اللي بعته أو اللي جاله بس
// The management messages: the admin sends, users read (timed) and reply. Everyone sees only what they sent or received
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeUser } from "./access";
import { controlDb, MESSAGES } from "./control-store";
import type { ControlMessage, MessageLink, MessagesPayload } from "./control-types";
import { knownUser, userNames } from "./control-users";

export class MessageError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
type Row = { id: string | number; thread: string | number | null; sender: string; recipients: string[]; body: string; link: MessageLink | null; reads: Record<string, string>; at: Date | string };
const ADMIN = normalizeUser(dashboardConfig.users.admin);

export async function messagesFor(me: string): Promise<MessagesPayload> {
  const sql = await controlDb();
  const rows = (await sql.query(`SELECT id, thread, sender, recipients, body, link, reads, at FROM ${MESSAGES} WHERE sender = $1 OR $1 = ANY(recipients) ORDER BY id DESC LIMIT 300`, [me])) as Row[];
  const names = userNames();
  const messages = rows.reverse().map((r): ControlMessage => ({
    id: Number(r.id), thread: Number(r.thread ?? r.id), sender: r.sender, senderName: names[r.sender] ?? r.sender,
    // المستلمين والقراءات للي بعت بس (غير كده اللي يخصه هو) - recipients and receipts for the sender only (else just one's own)
    recipients: r.sender === me ? r.recipients : [me], body: r.body, link: r.link,
    reads: r.sender === me ? r.reads : r.reads[me] ? { [me]: r.reads[me] } : {}, at: new Date(r.at).toISOString(),
  }));
  const used = new Set(messages.flatMap((m) => [m.sender, ...m.recipients]));
  return { me, names: me === ADMIN ? names : Object.fromEntries(Object.entries(names).filter(([id]) => used.has(id))), messages };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
function linkOf(raw: unknown): MessageLink | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as Record<string, unknown>;
  const id = text(l.id, 140);
  if (!id) return null;
  if (l.type === "invoice" && !/^[A-Za-z0-9-]{4,40}$/.test(id)) throw new MessageError("رقم الفاتورة غلط");
  if (l.type === "page" && !dashboardConfig.home.tiles.some((t) => t.id === id) && !dashboardConfig.pages.list.some((p) => p.id === id)) throw new MessageError("الصفحة دي مش موجودة");
  if (l.type !== "invoice" && l.type !== "customer" && l.type !== "page") throw new MessageError("نوع اللينك غلط");
  return { type: l.type, id, label: text(l.label, 80) || id };
}

export async function sendMessage(from: string, to: unknown, body: unknown, link: unknown): Promise<{ id: number; to: string[] }> {
  const recipients = Array.from(new Set((Array.isArray(to) ? to : []).filter((t): t is string => typeof t === "string" && t !== from && !!knownUser(t))));
  const message = text(body, 2000);
  if (!recipients.length) throw new MessageError("اختار مين هتوصله الرسالة");
  if (!message) throw new MessageError("اكتب الرسالة");
  const sql = await controlDb();
  const rows = (await sql.query(`INSERT INTO ${MESSAGES} (sender, recipients, body, link) VALUES ($1, $2::text[], $3, $4::jsonb) RETURNING id`, [from, recipients, message, JSON.stringify(linkOf(link))])) as { id: string }[];
  return { id: Number(rows[0].id), to: recipients };
}

// الرد: المستخدم ← الأدمن، والأدمن ← واحد من المحادثة - a reply: a user → the admin, the admin → one person of the conversation
export async function replyMessage(from: string, thread: unknown, to: unknown, body: unknown): Promise<{ to: string }> {
  const message = text(body, 2000);
  if (!message) throw new MessageError("اكتب الرد");
  const sql = await controlDb();
  const root = ((await sql.query(`SELECT id, sender, recipients FROM ${MESSAGES} WHERE id = $1 AND thread IS NULL`, [Number(thread) || 0])) as Row[])[0];
  if (!root || !(root.sender === from || root.recipients.includes(from))) throw new MessageError("الرسالة دي مش موجودة", 404);
  const target = root.sender === from ? (typeof to === "string" && root.recipients.includes(to) ? to : root.recipients.length === 1 ? root.recipients[0] : null) : root.sender;
  if (!target) throw new MessageError("اختار هترد على مين");
  await sql.query(`INSERT INTO ${MESSAGES} (thread, sender, recipients, body) VALUES ($1, $2, $3::text[], $4)`, [Number(root.id), from, [target], message]);
  return { to: target };
}

export async function readMessages(me: string, ids: unknown): Promise<void> {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300);
  if (!list.length) return;
  const sql = await controlDb();
  await sql.query(`UPDATE ${MESSAGES} SET reads = reads || jsonb_build_object($1::text, $2::text) WHERE id = ANY($3::bigint[]) AND $1 = ANY(recipients) AND NOT jsonb_exists(reads, $1)`, [me, new Date().toISOString(), list]);
}
