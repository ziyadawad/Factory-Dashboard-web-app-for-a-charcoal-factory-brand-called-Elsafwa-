// 🧷 إلغاء + amend من غير ما فاتورة تفضل ملغية من غير بديل: إعادة عند deadlock / مفيش رد (بعد ما نتأكد إنها ما اتسجلتش)،
// متابعة السلسلة (‎-1 ← -2 …) لآخر نسخة معتمدة، وسجل في Neon قبل أول إلغاء عشان لو السيرفر وقع في النص المرة الجاية ترجّعه
// Cancel + amend that never leaves a cancelled document without a replacement: retries on a deadlock / no answer (after
// checking it wasn't saved), follows the chain (-1 ← -2 …) to the latest submitted version, and a Neon record written
// before the first cancel, so if the server dies half-way an admin can put it back (never on its own)
import { currentActor } from "./actor-context";
import { waitUntil } from "@vercel/functions";
import { neon } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { erpAdminCancel, erpAmendMoved, erpOutcomeUnknown, erpPost, ErpUnavailableError, ErpWriteBlocked } from "./erp";
import { markGone } from "./erp-alive";

type Doc = Record<string, unknown>;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const TRIES = 4;
const unknown = (e: unknown) => erpOutcomeUnknown(e) || e instanceof ErpUnavailableError;
const transient = (e: unknown) => unknown(e) || /deadlock|lock wait|QueryTimeout|TimestampMismatch|has been modified after|try again/i.test(text(e));

async function list<T>(body: Doc): Promise<T[]> {
  for (let i = 0; ; i++) {
    try {
      return (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
    } catch (e) {
      if (i >= 2 || !transient(e)) throw e;
      await pause(400 * (i + 1));
    }
  }
}
type Copy = { name: string; docstatus: number };
const copiesOf = (doctype: string, name: string) => list<Copy>({ doctype, filters: [["amended_from", "=", name]], fields: ["name", "docstatus"], order_by: "creation desc" });
export const liveCopy = async (doctype: string, name: string) => (await copiesOf(doctype, name)).find((c) => Number(c.docstatus) === 1)?.name ?? null;

// آخر نسخة معتمدة من المستند (لو هو معتمد أو ملوش نسخ = هو نفسه) - the latest submitted version (itself when submitted or never amended)
export async function latestDoc(doctype: string, name: string): Promise<string> {
  let at = name;
  for (let i = 0; i < 20; i++) {
    const [row] = await list<Copy>({ doctype, filters: [["name", "=", at]], fields: ["name", "docstatus"] });
    if (!row || Number(row.docstatus) !== 2) return row ? at : name;
    const copies = await copiesOf(doctype, at);
    const next = copies.find((c) => Number(c.docstatus) === 1) ?? copies.find((c) => Number(c.docstatus) === 2);
    if (!next) return at;
    at = next.name;
  }
  return at;
}

export async function cancelSafely(doctype: string, name: string): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await erpAdminCancel(doctype, name);
      break;
    } catch (e) {
      if (!transient(e)) throw e;
      if (unknown(e)) await pause(700);
      const [row] = await list<Copy>({ doctype, filters: [["name", "=", name]], fields: ["name", "docstatus"] });
      if (Number(row?.docstatus) === 2) break; // اتلغى فعلا والرد ضاع - it was cancelled; the answer got lost
      if (i >= TRIES) throw e;
      await pause(400 * 2 ** (i - 1));
    }
  }
  markGone(doctype, name);
}

// النسخة الجديدة. قبل أي إعادة بندوّر: لو اتسجلت فعلا بنرجّعها (عمرها ما تتعمل مرتين) - the new copy; before any retry we look
// for it, so it is never made twice
export async function amendSafely(doctype: string, doc: Doc, translate = false): Promise<{ name: string }> {
  const from = String(doc.amended_from);
  for (let i = 1; ; i++) {
    try {
      const made = await erpAmendMoved(doctype, doc, translate);
      // 📲 فاتورة مصنع اتبعتت على الواتساب واتعدلت ← النسخة الجديدة بتتبعت كمان - a factory invoice sent on WhatsApp was edited → its new copy goes too
      if (doctype === "Sales Invoice") waitUntil(import("./factory-wa").then((m) => m.invoiceAmended(from, made.name)).catch((e) => console.error(`[factory-wa] amend ${from}:`, text(e))));
      return made;
    } catch (e) {
      if (e instanceof ErpWriteBlocked) throw e;
      const duplicate = /Duplicate/i.test(text(e));
      if (!transient(e) && !duplicate) throw e;
      if (unknown(e)) await pause(900);
      const made = await liveCopy(doctype, from);
      if (made) return { name: made };
      if (i >= TRIES) throw e;
      await pause(400 * 2 ** (i - 1));
    }
  }
}

// رسالة ERPNext بالعربي (اللي بتتكرر) - ERPNext's frequent errors in plain Arabic
export function arabicErpError(e: unknown): string {
  const m = text(e);
  const s = /([\d.,]+) units of (?:Item )?(.+?) needed in (?:Warehouse )?(.+?) on (\d{4}-\d{2}-\d{2})/.exec(m);
  if (s) return `📦 رصيد ${s[2]} مش كفاية في ${s[3]} يوم ${s[4].split("-").reverse().join("/")} (ناقص ${Number(s[1])})`;
  if (/deadlock|lock wait/i.test(m)) return "ERPNext مشغول دلوقتي (زحمة على نفس المستندات) — جرّب تاني بعد دقيقة";
  if (/no answer|request failed|HTTP 5\d\d|not received/i.test(m)) return "ERPNext مردش — جرّب تاني بعد دقيقة";
  if (/frozen|closed|Fiscal Year/i.test(m)) return "الفترة دي مقفولة في ERPNext";
  return m.replace(/^ERPNext \S+: HTTP \d+ /, "ERPNext: ").slice(0, 300);
}

// ===== 📦 المخزن في اليوم الجديد - the stock on the new day =====
type Sle = { item_code: string; warehouse: string; actual_qty: number; qty_after_transaction: number; posting_date: string; posting_time: string; voucher_type: string; voucher_no: string; creation: string };
const SLE_FIELDS = ["item_code", "warehouse", "actual_qty", "qty_after_transaction", "posting_date", "posting_time", "voucher_type", "voucher_no", "creation"];
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// "9:05:03.12" ← "09:05:03" (المقارنة نص) - so times compare as text
const hms = (t: unknown) => String(t ?? "00:00:00").split(".")[0].split(":").map((x) => x.padStart(2, "0")).join(":");
const plusSecond = (t: string) => {
  const [h, m, s] = t.split(":").map(Number);
  const x = Math.min(86_399, h * 3600 + m * 60 + s + 1);
  return [Math.floor(x / 3600), Math.floor(x / 60) % 60, x % 60].map((n) => String(n).padStart(2, "0")).join(":");
};
export type StockNeed = { item: string; warehouse: string; qty: number };
// وقت في اليوم الجديد رصيد المخزن يكفي فيه (وفي كل حركة بعده) من غير المستندات اللي هتتلغى: الوقت الأصلي لو ينفع، وإلا أول وقت
// بعد حركة في نفس اليوم. مفيش = السبب، قبل ما أي حاجة تتلغى. needs = null ← نفس كميات المستندات نفسها
// A time on the new day at which the warehouse has enough (and at every later move) without the documents about to be
// cancelled: the original time if it works, else the first time after a move that day. None = the reason, before anything
// is cancelled. needs = null → the same quantities as those documents
export async function stockTimeOn(own: string[], needs: StockNeed[] | null, day: string, time: string, latest: string | null): Promise<{ time: string; problem: string | null }> {
  const mine = await list<Sle>({ doctype: "Stock Ledger Entry", filters: [["voucher_no", "in", own], ["is_cancelled", "=", 0]], fields: SLE_FIELDS });
  const want = new Map<string, StockNeed>();
  for (const n of needs ?? mine.map((s) => ({ item: s.item_code, warehouse: s.warehouse, qty: -num(s.actual_qty) }))) {
    const k = `${n.item}|${n.warehouse}`;
    want.set(k, { ...n, qty: (want.get(k)?.qty ?? 0) + n.qty });
  }
  const outs = Array.from(want.values()).filter((n) => n.qty > 0.0001);
  const wanted = hms(time);
  const start = latest && wanted > latest ? latest : wanted;
  if (!outs.length) return { time: start, problem: null };
  const lines = await Promise.all(
    outs.map(async (n) => {
      const base = [["item_code", "=", n.item], ["warehouse", "=", n.warehouse], ["is_cancelled", "=", 0]];
      const [before, after] = await Promise.all([
        list<Sle>({ doctype: "Stock Ledger Entry", filters: [...base, ["posting_date", "<", day]], fields: SLE_FIELDS, order_by: "posting_date desc, posting_time desc, creation desc", limit_page_length: 1 }),
        list<Sle>({ doctype: "Stock Ledger Entry", filters: [...base, ["posting_date", ">=", day]], fields: SLE_FIELDS, order_by: "posting_date asc, posting_time asc, creation asc" }),
      ]);
      const ours = mine.filter((s) => s.item_code === n.item && s.warehouse === n.warehouse);
      const rows = [...before, ...after].map((s) => ({ at: `${String(s.posting_date).slice(0, 10)} ${hms(s.posting_time)}`, creation: String(s.creation), after: num(s.qty_after_transaction), reco: s.voucher_type === "Stock Reconciliation", ours: own.includes(s.voucher_no) }));
      const ownAt = ours.map((s) => ({ at: `${String(s.posting_date).slice(0, 10)} ${hms(s.posting_time)}`, creation: String(s.creation), qty: num(s.actual_qty) }));
      const clean: { at: string; qty: number; reco: boolean }[] = [];
      let recoAt: string | null = null;
      for (const r of rows) {
        if (r.reco) recoAt = `${r.at}|${r.creation}`;
        // جرد بعد حركتنا بيثبّت الرصيد، فإلغاؤها مبيغيرش اللي بعده - a stock count after our move resets the balance
        const mineBefore = ownAt.filter((o) => `${o.at}|${o.creation}` <= `${r.at}|${r.creation}` && !(recoAt && `${o.at}|${o.creation}` < recoAt)).reduce((t, o) => t + o.qty, 0);
        if (!r.ours) clean.push({ at: r.at, qty: r.after - mineBefore, reco: r.reco });
        else clean.push({ at: r.at, qty: r.after - mineBefore, reco: false });
      }
      return { need: n, clean };
    })
  );
  const short = (t: string) => {
    const at = `${day} ${t}`;
    for (const { need, clean } of lines) {
      let have = 0;
      for (const c of clean) if (c.at <= at) have = c.qty;
      for (const c of clean) {
        if (c.at <= at) continue;
        if (c.reco) break;
        have = Math.min(have, c.qty);
      }
      if (have < need.qty - 0.0001) return { need, have };
    }
    return null;
  };
  const times = [start, ...Array.from(new Set(lines.flatMap((l) => l.clean.filter((c) => c.at.startsWith(day)).map((c) => plusSecond(c.at.slice(11)))))).sort(), ...(latest ? [latest] : [])].filter((t) => t >= start && (!latest || t <= latest));
  for (const t of times) if (!short(t)) return { time: t, problem: null };
  const s = short(times[times.length - 1] ?? start)!;
  const f = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
  return { time: start, problem: `📦 ${s.need.item}: ${s.need.warehouse} مكانش فيها كفاية يوم ${day.split("-").reverse().join("/")} (محتاج ${f(s.need.qty)}، الفاضل ${f(Math.max(0, s.have))}) — مفيش حاجة اتغيرت` };
}

// ===== 🧷 السجل قبل أول إلغاء - the record before the first cancel =====
const TABLE = "erp_half_done";
const STALE = "90 seconds"; // أطول من أطول طلب (60 ثانية) - longer than the longest request (60 s)
let ready: Promise<unknown> | null = null;
async function db() {
  const url = basketDatabaseUrl();
  if (!url) return null;
  const sql = neon(url);
  ready ??= sql.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (key text PRIMARY KEY, docs jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now(), first_at timestamptz NOT NULL DEFAULT now())`, []).then(() => sql.query(`ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS by_who text, ADD COLUMN IF NOT EXISTS what text`, [])).catch((e) => ((ready = null), Promise.reject(e)));
  await ready;
  return sql;
}
type Half = { doctype: string; name: string; to?: string }; // to = يومه الجديد (نقل تاريخ) - its new day (a date move)
// false = نفس المستند بيتغير دلوقتي من مكان تاني. docs بترتيب الرجوع (الفاتورة الأول) - false = the same document is being
// changed elsewhere right now. docs in restore order (the invoice first)
export async function beginChange(key: string, docs: Half[], who: { by?: string; what?: string } = {}): Promise<boolean> {
  const sql = await db();
  if (!sql) return true;
  const rows = (await sql.query(
    `INSERT INTO ${TABLE} (key, docs, by_who, what) VALUES ($1, $2::jsonb, $3, $4) ON CONFLICT (key) DO NOTHING RETURNING key`,
    [key, JSON.stringify(docs), who.by ?? currentActor()?.user ?? null, who.what ?? null]
  )) as unknown[];
  return rows.length > 0;
}
export async function endChange(key: string): Promise<void> {
  const sql = await db();
  if (sql) await sql.query(`DELETE FROM ${TABLE} WHERE key = $1`, [key]);
}
// ⚠️ اللي وقف في النص (السيرفر وقع / كل المحاولات فشلت): بيبان للأدمن بس، ومفيش حاجة بترجع لوحدها
// What stopped half-way (the server died / every retry failed): shown to the admins; nothing comes back on its own
export type HalfDone = { key: string; what: string; by: string; at: string; docs: { doctype: string; name: string; state: "live" | "replaced" | "cancelled" | "unknown"; now: string | null }[] };
const KINDS: Record<string, string> = { move: "📅 تغيير تاريخ", amend: "✏️ تعديل فاتورة", cut: "✏️ خصم / مرتجع", debtor: "💳 مدينون", "stock-doc": "📦 حركة مخزن" };
export async function listHalfDone(read: (doctype: string, name: string) => Promise<Doc>): Promise<HalfDone[]> {
  const sql = await db();
  if (!sql) return [];
  const rows = (await sql.query(`SELECT key, docs, by_who, what, first_at, now() AS x FROM ${TABLE} WHERE at < now() - interval '${STALE}' AND jsonb_array_length(docs) > 0 ORDER BY first_at DESC LIMIT 20`, [])) as { key: string; docs: Half[]; by_who: string | null; what: string | null; first_at: string }[];
  return Promise.all(
    rows.map(async (r) => ({
      key: r.key,
      what: r.what ?? KINDS[r.key.split(":")[0]] ?? r.key,
      by: r.by_who ?? "",
      at: new Date(r.first_at).toISOString(),
      docs: await Promise.all(
        r.docs.map(async (d) => {
          try {
            if (Number((await read(d.doctype, d.name)).docstatus) !== 2) return { ...d, state: "live" as const, now: d.name };
            const now = await latestDoc(d.doctype, d.name);
            return { ...d, state: now === d.name ? ("cancelled" as const) : ("replaced" as const), now: now === d.name ? null : now };
          } catch {
            return { ...d, state: "unknown" as const, now: null };
          }
        })
      ),
    }))
  );
}
// ↩️ بضغطة أدمن بس: كل مستند ملغي من غير نسخة بيرجع. لو الفاتورة نفسها اتنقلت خلاص، دفعتها بترجع على يومها الجديد
// Only on an admin's press: each cancelled doc without a copy comes back. When its invoice did move, the payment follows it to the new day
export async function restoreHalfDone(key: string, copy: (snapshot: Doc, date: string, note: string, refMap: Map<string, string>) => Doc, read: (doctype: string, name: string) => Promise<Doc>, follow?: (doctype: string, old: string, now: string) => Promise<void>): Promise<{ made: { doctype: string; old: string; name: string }[]; errors: string[] } | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(`UPDATE ${TABLE} SET at = now() WHERE key = $1 AND at < now() - interval '${STALE}' RETURNING docs`, [key])) as { docs: Half[] }[];
  if (!rows[0]) return null; // حد تاني ضغط / خلصت - someone else pressed, or it is done
  const docs = rows[0].docs;
  const made: { doctype: string; old: string; name: string }[] = [];
  const errors: string[] = [];
  const refMap = new Map<string, string>();
  let done = false; // النسخة الجديدة موجودة: مرتجع / إضافة اتلغوا عشان اتدمجوا فيها - the new copy exists: its return / add-on were merged into it
  for (const d of docs) {
    try {
      if (done && d.doctype === "Sales Invoice") continue;
      const snap = await read(d.doctype, d.name);
      if (Number(snap.docstatus) !== 2) continue;
      const live = await latestDoc(d.doctype, d.name);
      if (live !== d.name) {
        refMap.set(d.name, live);
        await follow?.(d.doctype, d.name, live);
        if (d === docs[0]) done = true;
        continue;
      }
      const day = done && d.to ? d.to : String(snap.posting_date).slice(0, 10);
      const x = await amendSafely(d.doctype, copy(snap, day, "↩️ الأدمن رجّعه بعد تغيير وقف في النص", refMap));
      refMap.set(d.name, x.name);
      await follow?.(d.doctype, d.name, x.name);
      made.push({ doctype: d.doctype, old: d.name, name: x.name });
    } catch (e) {
      errors.push(`${d.name}: ${arabicErpError(e)}`);
      console.error(`[half-done] ${d.name}:`, text(e));
    }
  }
  if (!errors.length) await endChange(key);
  return { made, errors };
}
