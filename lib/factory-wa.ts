// 📲 فاتورة المصنع أول ما تتحفظ ← صورة الإيصال + كلام صغير لجروب الواتساب بتاعها، عن طريق طابور كمبيوتر الـ IT (lib/wa-send).
// صف لكل فاتورة وجروب (Neon: factory_wa): new ← running ← queued (في الطابور) ← cancelled، أو failed بعد 3 محاولات، أو dropped
// (اتلغت قبل ما تتبعت). نسخة الإيصال متحفظة في الصف، فالصورة هي نفس اللي اتطبع. وكل فاتورة مرة واحدة بس لنفس الجروب
// A factory invoice, the moment it is saved → the receipt's picture + a short caption to its WhatsApp group, through the IT PC's outbox
// (lib/wa-send). One row per invoice and group (Neon: factory_wa): new → running → queued (in the outbox) → cancelled, or failed after 3
// tries, or dropped (cancelled before it was sent). The receipt is kept on the row, so the picture is the very one printed. Once per group
import { waitUntil } from "@vercel/functions";
import { dashboardConfig } from "@/config/dashboard.config";
import { currentActor } from "./actor-context";
import { readControl } from "./control-store";
import { basketDatabaseUrl } from "./customer-store";
import { erpGetRaw, erpToday } from "./erp";
import { docStates } from "./erp-alive";
import { isSackLine } from "./factory-sacks";
import { WA_TARGETS, type InvoiceWa, type WaGroupSetting, type WaTarget } from "./factory-wa-types";
import { itAgentSecret } from "./it-store";
import { neon, type NeonQueryFunction } from "./neon-db";
import { FACTORY } from "./rep-auth";
import type { RepReceipt } from "./rep-types";
import { isWood, sackWord, weightText } from "./retail";
import { normalizeName } from "./wa-sections";
import { queueForInvoice, voidPending } from "./wa-send";
import { saveMedia, visibleGroup, waQuery } from "./wa-store";

const cfg = dashboardConfig.whatsapp.factoryInvoices;
const T = /^[a-z_]{3,40}$/.test(process.env.FACTORY_WA_TABLE ?? "") ? process.env.FACTORY_WA_TABLE! : "factory_wa"; // التجارب بجدول لوحدها - tests use their own table
export const GROUPS_KEY = "wa_invoice_groups";
const MAX_TRIES = 3;
const BUSY_MS = 100_000; // أطول من عمر الطلب (60 ثانية) - longer than a request lives
type Row = Record<string, unknown>;

let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<unknown> | null = null;
async function q(text: string, params: unknown[] = []): Promise<Row[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL مش متظبط");
  const sql = (client ??= neon(url));
  ready ??= sql
    .query(
      `CREATE TABLE IF NOT EXISTS ${T} (
         id bigserial PRIMARY KEY, invoice text NOT NULL, kind text NOT NULL DEFAULT 'invoice', target text NOT NULL,
         group_id text, group_name text NOT NULL DEFAULT '', caption text NOT NULL, receipt jsonb,
         status text NOT NULL DEFAULT 'new', outbox_id bigint, error text, tries int NOT NULL DEFAULT 0,
         claimed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (invoice, kind, target))`
    )
    .catch((e) => {
      ready = null;
      throw e;
    });
  await ready;
  return (await sql.query(text, params)) as Row[];
}
const ms = (v: unknown) => (v ? new Date(v as string).getTime() : 0);

// ===== ⚙️ الجروبات - the groups =====
// null في الإعدادات = مقفول. من غير إعداد = الجروب اللي اسمه في config (لو واحد بس بالاسم ده) - null in the settings = off; not set = the
// group named in config (when exactly one has that name)
export async function invoiceGroups(): Promise<Record<WaTarget, { group: WaGroupSetting | null; off: boolean }>> {
  const [saved, all] = await Promise.all([readControl<Partial<Record<WaTarget, WaGroupSetting | null>>>(GROUPS_KEY), waQuery(`SELECT id, name FROM wa_groups`)]);
  const pick = (t: WaTarget) => {
    const own = saved?.[t];
    if (own === null) return { group: null, off: true };
    if (own) return { group: { id: own.id, name: String(all.find((g) => g.id === own.id)?.name ?? own.name).trim() }, off: false };
    const same = all.filter((g) => normalizeName(String(g.name)) === normalizeName(cfg.groups[t]));
    return { group: same.length === 1 ? { id: String(same[0].id), name: String(same[0].name).trim() } : null, off: false };
  };
  return { retail: pick("retail"), packets: pick("packets"), sacks: pick("sacks") };
}

// ===== 🧾 الكلام - the caption =====
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}` : t;
};
const MAX_LINES = 15;
// mixed = باكتات وشكاير مع بعض: الوحدة مش معروفة من نوع الفاتورة، فالعدد لوحده - packets and sacks together: the invoice's kind doesn't tell the unit
export function captionOf(r: RepReceipt, by: string | null, replaces: string | null = null, mixed = false): string {
  const qty = (i: RepReceipt["items"][number]) =>
    i.unit === "كيلو" ? `${i.sacks ? `${sackWord(i.sacks)} · ` : ""}${weightText(i.qty)} كيلو` : `${n(i.qty)} ${i.unit ?? (mixed ? "" : r.saleKind === "sacks" ? "شيكارة" : "باكت")}`.trim();
  const pending = r.pendingPay ?? 0;
  const credit = Math.round((r.remaining - pending) * 100) / 100;
  const pay = [
    ...(r.payments ?? []).filter((p) => !p.failed).map((p) => `${p.text}: ${n(p.amount)}`),
    ...(pending > 0 ? [`دفعة لسه بتتسجل: ${n(pending)}`] : []),
    ...(credit > 0.004 ? [r.paid > 0 || pending > 0 ? `آجل: ${n(credit)}` : "آجل"] : []),
  ];
  return [
    `🧾 فاتورة رقم ${r.name}${replaces ? `\n✏️ بعد التعديل — بدل ${replaces}` : ""}`,
    `👤 العميل: ${r.customerName}`,
    `📦 الأصناف:`,
    ...r.items.slice(0, MAX_LINES).map((i) => `▫️ ${i.name} — ${qty(i)}`),
    ...(r.items.length > MAX_LINES ? [`▫️ و${r.items.length - MAX_LINES} أصناف كمان في الصورة`] : []),
    `💰 الإجمالي: ${n(r.total)} ج.م`,
    `💳 الدفع: ${pay.join(" + ") || "—"}`,
    ...(by ? [`✍️ عملها: ${by}`] : []),
    `🕐 الساعة: ${time12(r.time)}`,
  ].join("\n");
}

// ===== ➕ التسجيل - adding =====
// الجروبات من أصناف الفاتورة: القطاعي لجروبه، والرئيسي باكتات / شكاير، والاتنين مع بعض = الجروبين - the targets from the invoice's items:
// retail to its own; main by packets / sacks; both together = both groups
export function targetsOf(r: Pick<RepReceipt, "source" | "saleKind">, lines?: Row[]): WaTarget[] {
  if (r.source === "retail") return ["retail"];
  if (!lines?.length) return [r.saleKind === "sacks" ? "sacks" : "packets"];
  const kinds = new Set(lines.map((l): WaTarget => (isSackLine(l.stock_uom) || isWood(String(l.item_code ?? "")) ? "sacks" : "packets")));
  return WA_TARGETS.map((t) => t.id).filter((t) => kinds.has(t));
}
const madeBy = () => {
  const a = currentActor();
  return a ? a.by || a.user : null;
};
async function add(r: RepReceipt, targets: WaTarget[], by: string | null, replaces: string | null = null): Promise<number> {
  const groups = await invoiceGroups();
  const caption = captionOf(r, by, replaces, targets.length > 1);
  let added = 0;
  for (const t of targets) {
    const { group, off } = groups[t];
    if (off) continue;
    const rows = await q(
      `INSERT INTO ${T} (invoice, target, group_id, group_name, caption, receipt, status, error, tries) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
       ON CONFLICT (invoice, kind, target) DO NOTHING RETURNING id`,
      [r.name, t, group?.id ?? null, group?.name ?? "", caption, JSON.stringify(r), group ? "new" : "failed", group ? null : NO_GROUP, group ? 0 : MAX_TRIES]
    );
    added += rows.length;
  }
  return added;
}
const NO_GROUP = "مفيش جروب واتساب متظبط للنوع ده — اختاره من إدارة المصنع ← الإعدادات";

// بعد الحفظ على طول. مشكلة هنا عمرها ما بتوقف الفاتورة - right after saving; a problem here never stops the invoice
export async function invoiceSaved(r: RepReceipt, origin: string): Promise<void> {
  if (!r.factory || r.temporary || r.cancelled || r.date !== erpToday()) return;
  const by = madeBy();
  waitUntil(
    add(r, targetsOf(r), by)
      .then((added) => (added ? kick(origin) : undefined))
      .catch((e) => console.error(`[factory-wa] ${r.name}:`, e instanceof Error ? e.message : e))
  );
}
// الصورة بتتعمل في طلب لوحده (كروم) - the picture is made in its own request (Chrome)
export const kick = async (origin: string): Promise<void> =>
  void (await fetch(new URL("/api/factory-wa/run", origin), { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "x-it-secret": itAgentSecret() }, body: "{}" }));

// ===== 📤 العمل: الصورة ← الطابور - the work: the picture → the outbox =====
const DUE = `(status = 'new' OR (status = 'failed' AND claimed_at < now() - interval '60 seconds') OR (status = 'running' AND claimed_at < now() - interval '100 seconds')) AND tries < ${MAX_TRIES} AND group_id IS NOT NULL`;
export async function claimDue(): Promise<{ invoice: string; rows: Row[] } | null> {
  const rows = await q(
    `UPDATE ${T} SET status = 'running', error = NULL, tries = tries + 1, claimed_at = now()
     WHERE id IN (SELECT id FROM ${T} WHERE ${DUE} AND (invoice, kind) = (SELECT invoice, kind FROM ${T} WHERE ${DUE} ORDER BY id LIMIT 1) FOR UPDATE SKIP LOCKED) RETURNING *`
  );
  return rows[0] ? { invoice: String(rows[0].invoice), rows } : null;
}
export async function sendRows(rows: Row[], picture: (id: number) => Promise<Buffer>): Promise<void> {
  const failed = (id: unknown, e: unknown) => q(`UPDATE ${T} SET status = 'failed', error = $2 WHERE id = $1 AND status = 'running'`, [id, (e instanceof Error ? e.message : "حصل خطأ").slice(0, 300)]);
  try {
    let media: { id: string; fileName: string; mime: string; size: number } | null = null;
    if (rows[0].kind === "invoice") {
      const body = await picture(Number(rows[0].id));
      const id = `inv-${rows[0].id}-${Date.now().toString(36)}`;
      const fileName = `${rows[0].invoice}.png`;
      const bytes = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
      const { size } = await saveMedia({ id, body: bytes, mime: "image/png", fileName, own: true });
      media = { id, fileName, mime: "image/png", size };
    }
    for (const r of rows) await queueForInvoice({ table: T, rowId: Number(r.id), groupId: String(r.group_id), groupName: String(r.group_name), text: String(r.caption), media, keepHours: cfg.keepHours });
  } catch (e) {
    console.error(`[factory-wa] ${rows[0].invoice} failed:`, e instanceof Error ? e.message : e);
    for (const r of rows) await failed(r.id, e).catch(() => undefined);
    throw e;
  }
}
export async function rowReceipt(id: number): Promise<RepReceipt | null> {
  const [r] = await q(`SELECT receipt FROM ${T} WHERE id = $1`, [id]);
  return (r?.receipt as RepReceipt | undefined) ?? null;
}

// ===== ❌ الإلغاء والتعديل - cancels and edits =====
// اتبعتت (أو بتتبعت دلوقتي) = رسالة إلغاء لنفس الجروب. لسه في الطابور = بتتشال ومحدش يعرف عنها حاجة
// Sent (or being sent now) = a cancel message to the same group. Still in the outbox = taken out, the group never hears of it
export async function invoiceGone(invoice: string): Promise<void> {
  const rows = await q(`SELECT *, now() AS read_at FROM ${T} WHERE invoice = $1 AND kind = 'invoice' AND status NOT IN ('cancelled', 'dropped')`, [invoice]);
  let sent = false;
  for (const r of rows) {
    if (r.status !== "queued") {
      const [hit] = await q(`UPDATE ${T} SET status = 'dropped' WHERE id = $1 AND status <> 'queued' RETURNING id`, [r.id]);
      if (hit) continue;
    }
    const [now] = await q(`SELECT outbox_id, now() AS read_at FROM ${T} WHERE id = $1`, [r.id]);
    if (await voidPending(Number(now?.outbox_id))) {
      await q(`UPDATE ${T} SET status = 'dropped' WHERE id = $1`, [r.id]);
      continue;
    }
    const receipt = r.receipt as RepReceipt | null;
    await q(
      `INSERT INTO ${T} (invoice, kind, target, group_id, group_name, caption) VALUES ($1, 'cancel', $2, $3, $4, $5) ON CONFLICT (invoice, kind, target) DO NOTHING`,
      [invoice, r.target, r.group_id, r.group_name, `❌ اتلغت فاتورة رقم ${invoice}${receipt ? `\n👤 العميل: ${receipt.customerName}\n💰 الإجمالي: ${n(receipt.total)} ج.م` : ""}`]
    );
    await q(`UPDATE ${T} SET status = 'cancelled' WHERE id = $1`, [r.id]);
    sent = true;
  }
  if (!sent) return;
  // كلام بس (من غير كروم): بيدخل الطابور هنا على طول - text only (no Chrome): queued right here
  const mine = await q(`UPDATE ${T} SET status = 'running', tries = tries + 1, claimed_at = now() WHERE invoice = $1 AND kind = 'cancel' AND status = 'new' RETURNING *`, [invoice]);
  if (mine.length) await sendRows(mine, () => Promise.reject(new Error("no picture")));
}

async function freshReceipt(invoice: string): Promise<{ receipt: RepReceipt; targets: WaTarget[] }> {
  const { invoiceReceipt } = await import("./rep-sales");
  const [receipt, doc] = await Promise.all([invoiceReceipt(FACTORY, invoice), erpGetRaw("Sales Invoice", invoice)]);
  return { receipt, targets: targetsOf(receipt, (doc.items as Row[]) ?? []) };
}
// ✏️ فاتورة اتبعتت واتعدلت (رقم جديد): النسخة الجديدة بتتبعت كمان. المنبه (سؤال كمبيوتر الـ IT) بيعمل صورتها
// A sent invoice was edited (a new number): the new copy is sent too. The alarm (the IT PC's poll) makes its picture
export async function invoiceAmended(from: string, to: string): Promise<void> {
  const by = madeBy();
  const [known] = await q(`SELECT id, now() AS read_at FROM ${T} WHERE invoice = $1 AND kind = 'invoice' LIMIT 1`, [from]);
  if (!known || from === to) return;
  await new Promise((r) => setTimeout(r, 8_000)); // الدفعات بترجع على النسخة الجديدة بعدها بثواني - the payments go back on the new copy seconds later
  const { receipt, targets } = await freshReceipt(to);
  if (!receipt.cancelled) await add(receipt, targets, by, from);
}

// ===== 📋 الحالة و«ابعت تاني» - the state and "send again" =====
export async function waStates(invoices: string[]): Promise<Map<string, InvoiceWa>> {
  const out = new Map<string, InvoiceWa>();
  if (!invoices.length) return out;
  const rows = await q(`SELECT id, invoice, kind, target, group_name, status, error, tries, outbox_id, claimed_at, created_at FROM ${T} WHERE invoice = ANY($1::text[]) ORDER BY id`, [invoices]);
  const ids = rows.map((r) => Number(r.outbox_id)).filter(Boolean);
  const box = new Map((ids.length ? await waQuery(`SELECT id, status, error, expires_at, claimed_at FROM wa_outbox WHERE id = ANY($1::bigint[])`, [ids]) : []).map((o) => [Number(o.id), o]));
  const stateOf = (r: Row): { state: InvoiceWa["state"]; error: string | null } => {
    if (r.status === "dropped") return { state: "dropped", error: null };
    if (r.status === "running" || r.status === "new") return Number(r.tries) >= MAX_TRIES && Date.now() - ms(r.claimed_at) > BUSY_MS ? { state: "failed", error: "الصورة أخدت وقت طويل" } : { state: "waiting", error: null };
    if (r.status === "failed") return Number(r.tries) >= MAX_TRIES ? { state: "failed", error: r.error ? String(r.error) : null } : { state: "waiting", error: null };
    const o = box.get(Number(r.outbox_id));
    if (!o || o.status === "sent") return { state: "sent", error: null };
    const late = o.status === "pending" && ms(o.expires_at) > 0 && ms(o.expires_at) < Date.now();
    if (late || o.error === "expired") return { state: "failed", error: `كمبيوتر الـ IT ما بعتهاش خلال ${cfg.keepHours} ساعة` };
    return o.status === "failed" ? { state: "failed", error: o.error ? String(o.error) : null } : { state: "waiting", error: null };
  };
  const RANK: InvoiceWa["state"][] = ["failed", "waiting", "sent", "dropped"];
  for (const name of Array.from(new Set(rows.map((r) => String(r.invoice))))) {
    const all = rows.filter((r) => r.invoice === name);
    const cancels = all.filter((r) => r.kind === "cancel");
    const list = (cancels.length ? cancels : all).map((r) => ({ ...stateOf(r), group: String(r.group_name) }));
    const worst = list.reduce((a, b) => (RANK.indexOf(b.state) < RANK.indexOf(a.state) ? b : a));
    out.set(name, { state: worst.state, error: worst.error, cancelled: cancels.length > 0, groups: Array.from(new Set(list.map((l) => l.group).filter(Boolean))) });
  }
  return out;
}

export class FactoryWaError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}
// اللي فشل بس بيتبعت تاني (اللي وصل جروبه مبيتكررش) - only what failed is sent again (a group that got it never gets it twice)
export async function sendAgain(invoice: string): Promise<void> {
  const state = (await waStates([invoice])).get(invoice);
  if (!state) {
    const { receipt, targets } = await freshReceipt(invoice);
    if (receipt.cancelled) throw new FactoryWaError("الفاتورة دي ملغية");
    if (!(await add(receipt, targets, null))) throw new FactoryWaError("النوع ده مقفول إرساله من الإعدادات");
    return;
  }
  if (state.state === "waiting") throw new FactoryWaError("لسه مستنية في الطابور — هتتبعت لوحدها");
  if (state.state !== "failed") throw new FactoryWaError("اتبعتت خلاص");
  const rows = await q(`SELECT *, now() AS read_at FROM ${T} WHERE invoice = $1 AND kind = $2`, [invoice, state.cancelled ? "cancel" : "invoice"]);
  const groups = await invoiceGroups();
  for (const r of rows) {
    if (r.outbox_id) {
      const [o] = await waQuery(`SELECT status, now() AS read_at FROM wa_outbox WHERE id = $1`, [r.outbox_id]);
      if (!o || o.status === "sent") continue;
      if (o.status === "pending" && !(await voidPending(Number(r.outbox_id)))) continue;
    }
    // الجروب الحالي من الإعدادات (يمكن هو اللي كان غلط)؛ الإلغاء لنفس جروب الفاتورة - the group set now (it may have been the problem); a cancel
    // stays with the invoice's own group
    const group = r.kind === "cancel" ? { id: String(r.group_id), name: String(r.group_name) } : groups[r.target as WaTarget].group;
    if (!group || !(await visibleGroup(group.id))) throw new FactoryWaError(NO_GROUP, 400);
    await q(`UPDATE ${T} SET status = 'new', tries = 0, error = NULL, outbox_id = NULL, claimed_at = NULL, group_id = $2, group_name = $3 WHERE id = $1`, [r.id, group.id, group.name]);
  }
}

// ===== ⏰ المنبه: سؤال كمبيوتر الـ IT كل 5 ثواني - the alarm: the IT PC's 5-second poll =====
let woke = 0;
let checked = 0;
export async function wakeFactoryWa(origin: string): Promise<void> {
  if (Date.now() - woke < 10_000) return;
  woke = Date.now();
  // من غير claimed_at في الكلام = القراية متكيّشة ومبتصحّيش Neon - without claimed_at in the text the read stays cached and Neon sleeps
  const open = await q(`SELECT id, status FROM ${T} WHERE status IN ('new', 'failed', 'running') AND tries < ${MAX_TRIES} LIMIT 20`);
  if (open.length) await kick(origin);
  // 🔎 إلغاء اتعمل من ERPNext نفسه: كل 3 دقايق على فواتير آخر أسبوع - a cancel made in ERPNext itself: every 3 minutes, over the last week's invoices
  if (Date.now() - checked < 180_000) return;
  checked = Date.now();
  const since = new Date(Date.parse(erpToday()) - 7 * 86_400_000).toISOString();
  const live = await q(`SELECT DISTINCT invoice FROM ${T} WHERE kind = 'invoice' AND status = 'queued' AND created_at > $1`, [since]);
  if (!live.length) return;
  const states = await docStates("Sales Invoice", live.map((r) => String(r.invoice)));
  for (const [name, state] of Array.from(states)) if (state === "cancelled") await invoiceGone(name);
}
