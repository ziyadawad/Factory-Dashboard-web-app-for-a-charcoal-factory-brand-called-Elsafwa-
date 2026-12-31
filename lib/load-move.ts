// 📅 نقل تحميل عربية ليوم تاني (الأدمن بس)، ومعاه مبيعات وتحصيلات اليوم لو عايز. نقل تاريخ وبس: البضاعة بتفضل في المخزن لحد اليوم الجديد
// وبعدها بتطلع للعربية، وعمر ما بيبقى فيه تحميلين. ERPNext مانع الرصيد السالب، فالفواتير اللي اتباعت من التحميل لازم تتلغي قبله:
//   off) كل فاتورة معتمدة عليه بتتلغي ومعاها دفعاتها (بعد نسخة كاملة) swap) التحميل: إلغاء + amend في نفس الطلب، ولو وقع بيرجع زي ما كان
//   on) الفواتير بترجع (في اليوم الجديد، أو في يومها لو من يوم تاني) pay) الدفعات بتترجع مربوطة rest) باقي مبيعات وتحصيلات اليوم
// السيرفر هو اللي بيقرر الخطوة الجاية من السجل (load_moves)، فالضغط مرتين أو الإعادة بيكملوا من نفس المكان. التحميل ماتنقلش = كله بيرجع
// Moving a van's load to another day (admins only), with that day's sales and collections if wanted. A plain re-date: the goods stay in the
// store until the new day, then go to the van, and there are never two loads. ERPNext refuses negative stock, so invoices sold from the
// load must be off first: off) each dependent invoice is cancelled with its payments (after a whole copy) swap) the load's cancel + amend in
// one request, restored if it fails on) the invoices return (on the new day, or on their own when from another) pay) the payments return,
// linked rest) the day's other sales and collections. The server picks the next step from the record (load_moves), so a double click or a
// retry continues from the same place. The load didn't move = everything goes back
import { basketDatabaseUrl } from "./customer-store";
import { boxesAfterMove, copyOf, dmy, followNames, isManualDoc, MoveError, moveOperation, partyBalance, planAround, type MoveResult, type MoveTarget } from "./date-move";
import { amendSafely, arabicErpError, cancelSafely, latestDoc, liveCopy, stockTimeOn } from "./erp-amend-safe";
import { erpGetRaw, erpPost, erpToday } from "./erp";
import { neon } from "./neon-db";
import type { RepConfig } from "./rep-auth";
import { listCollections, setCollectionMoving } from "./rep-collections";
import type { LoadCheck, LoadJob, LoadJobItem, LoadPlan } from "./load-move-types";

type Doc = Record<string, unknown>;
type Sle = { item_code: string; actual_qty: number; qty_after_transaction: number; posting_date: string; posting_time: string; voucher_type: string; voucher_no: string; creation: string };
const FIELDS = ["item_code", "actual_qty", "qty_after_transaction", "posting_date", "posting_time", "voucher_type", "voucher_no", "creation"];
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const EPS = 0.0001;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const hms = (t: unknown) => String(t ?? "0:0:0").split(".")[0].split(":").map((x) => x.padStart(2, "0")).join(":");
const clock = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date());
const after = (t: string) => {
  const [h, m, s] = t.split(":").map(Number);
  const x = Math.min(86_399, h * 3600 + m * 60 + s + 1);
  return [Math.floor(x / 3600), Math.floor(x / 60) % 60, x % 60].map((n) => String(n).padStart(2, "0")).join(":");
};
const list = async <T>(doctype: string, filters: unknown[], fields: string[], extra: Doc = {}): Promise<T[]> =>
  (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, ...extra })).message ?? [];

// ===== 📦 دفتر المخزن: يتلعب عليه قبل ما أي حاجة تتعمل - a warehouse's ledger to try changes on before doing anything =====
type Row = { at: string; creation: string; item: string; qty: number; set: number | null; no: string; type: string }; // set = جرد بيثبّت الرصيد - a count sets the balance
type Extra = { at: string; item: string; qty: number };
export type Ledger = { warehouse: string; opening: Map<string, number>; rows: Row[] };
export async function ledgerOf(warehouse: string, items: string[], from: string): Promise<Ledger> {
  if (!items.length) return { warehouse, opening: new Map(), rows: [] };
  const base = [["warehouse", "=", warehouse], ["item_code", "in", items], ["is_cancelled", "=", 0]];
  const [rows, before] = await Promise.all([
    list<Sle>("Stock Ledger Entry", [...base, ["posting_date", ">=", from]], FIELDS, { order_by: "posting_date asc, posting_time asc, creation asc" }),
    Promise.all(items.map(async (item) => {
      const [r] = await list<Sle>("Stock Ledger Entry", [["warehouse", "=", warehouse], ["item_code", "=", item], ["is_cancelled", "=", 0], ["posting_date", "<", from]], FIELDS, { order_by: "posting_date desc, posting_time desc, creation desc", limit_page_length: 1 });
      return [item, num(r?.qty_after_transaction)] as const;
    })),
  ]);
  return {
    warehouse,
    opening: new Map(before),
    rows: rows.map((r) => ({ at: `${String(r.posting_date).slice(0, 10)} ${hms(r.posting_time)}`, creation: String(r.creation), item: r.item_code, qty: num(r.actual_qty), set: r.voucher_type === "Stock Reconciliation" ? num(r.qty_after_transaction) : null, no: r.voucher_no, type: r.voucher_type })),
  };
}
// أول وقت الرصيد بيبقى فيه بالسالب بسبب التغيير ده (سالب من الأصل = مش بسببه) - the first moment this change makes the balance negative (already negative = not its doing)
type Short = { item: string; at: string; day: string; short: number };
export function shortIn(l: Ledger, without: Set<string>, add: Extra[]): Short | null {
  const rows = [...l.rows.map((r) => ({ ...r, is: !without.has(r.no), was: true })), ...add.map((a) => ({ ...a, creation: "~", set: null, no: "", is: true, was: false }))].sort((a, b) => a.at.localeCompare(b.at) || a.creation.localeCompare(b.creation));
  const [run, base] = [new Map(l.opening), new Map(l.opening)];
  for (const r of rows) {
    if (r.was) base.set(r.item, r.set ?? (base.get(r.item) ?? 0) + r.qty);
    if (!r.is) continue;
    const next = r.set ?? (run.get(r.item) ?? 0) + r.qty;
    run.set(r.item, next);
    if (next < -EPS && r.set === null && next < (base.get(r.item) ?? 0) - EPS) return { item: r.item, at: r.at, day: r.at.slice(0, 10), short: -next };
  }
  return null;
}
const f = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
const shortText = (s: Short, warehouse: string) => `📦 ${s.item}: ${warehouse} مفيهاش كفاية يوم ${dmy(s.day)} (ناقص ${f(s.short)})`;

type InvoiceLines = { name: string; warehouse: string; time: string; lines: { item: string; qty: number }[] };
async function linesOf(invoices: string[]): Promise<InvoiceLines[]> {
  if (!invoices.length) return [];
  const rows = await list<Sle & { warehouse: string }>("Stock Ledger Entry", [["voucher_type", "=", "Sales Invoice"], ["voucher_no", "in", invoices], ["is_cancelled", "=", 0]], [...FIELDS, "warehouse"]);
  const out = new Map<string, InvoiceLines>();
  for (const r of rows) {
    const k = `${r.voucher_no}|${r.warehouse}`;
    const x = out.get(k) ?? { name: r.voucher_no, warehouse: r.warehouse, time: hms(r.posting_time), lines: [] };
    x.lines.push({ item: r.item_code, qty: num(r.actual_qty) });
    out.set(k, x);
  }
  return Array.from(out.values()).sort((a, b) => a.time.localeCompare(b.time));
}
// 🧾 كل فاتورة في اليوم الجديد بعد اللي قبلها: بوقتها لو ينفع، وإلا أول وقت ينفع في نفس اليوم. null = دخلت، وإلا السبب
// Each invoice on the new day after the ones before it: at its own time if that works, else the first time that day that does
function place(l: Ledger, without: Set<string>, add: Extra[], x: InvoiceLines, day: string, from: string, latest: string): string | null {
  const gone = new Set([...Array.from(without), x.name]);
  const start = [x.time, from].sort()[1];
  const times = [start, ...[...l.rows, ...add].filter((r) => r.at.startsWith(day)).map((r) => after(r.at.slice(11))), latest].map((t) => (t > latest ? latest : t)).filter((t) => t >= start || t === latest);
  let why: ReturnType<typeof shortIn> = null;
  for (const t of Array.from(new Set(times)).sort()) {
    const mine = x.lines.map((i) => ({ at: `${day} ${t}`, ...i }));
    const s = shortIn(l, gone, [...add, ...mine]);
    if (!s) {
      without.add(x.name);
      add.push(...mine);
      return null;
    }
    why = s;
  }
  return why ? shortText(why, l.warehouse) : null;
}
const latestOn = (day: string) => (day === erpToday() ? clock() : "23:59:59");

// ☑️ كذا فاتورة مع بعض ليوم تاني: المخزن يكفيهم كلهم؟ وخزن المناديب متبقاش بالسالب - several invoices together to another day: does
// the warehouse cover them all, and do the reps' boxes stay above zero?
export async function batchCheck(invoices: string[], payments: string[], oldDay: string, day: string): Promise<{ blocked: { name: string; reason: string }[]; problems: string[] }> {
  if (!DAY.test(day) || !DAY.test(oldDay) || invoices.length > 120 || payments.length > 240) throw new MoveError("طلب غلط");
  const [docs, problems] = await Promise.all([linesOf(invoices), boxesAfterMove(payments, oldDay, day)]);
  const blocked: { name: string; reason: string }[] = [];
  for (const w of Array.from(new Set(docs.map((d) => d.warehouse)))) {
    const mine = docs.filter((d) => d.warehouse === w);
    const l = await ledgerOf(w, Array.from(new Set(mine.flatMap((d) => d.lines.map((x) => x.item)))), oldDay < day ? oldDay : day);
    const [without, add] = [new Set<string>(), [] as Extra[]];
    for (const x of mine) {
      const why = place(l, without, add, x, day, "00:00:00", latestOn(day));
      if (why && !blocked.some((b) => b.name === x.name)) blocked.push({ name: x.name, reason: why });
    }
  }
  return { blocked, problems };
}

// ===== 🚚 التحميل - the load =====
interface Load { name: string; day: string; time: string; from: string; items: { item: string; qty: number }[]; raw: Doc; manualBy: string | null }
async function loadDoc(rep: RepConfig, doc: unknown): Promise<Load> {
  if (typeof doc !== "string" || !/^[A-Za-z0-9-]{3,60}$/.test(doc)) throw new MoveError("مستند غلط");
  const name = await latestDoc("Stock Entry", doc);
  const raw = await erpGetRaw("Stock Entry", name);
  if (num(raw.docstatus) !== 1) throw new MoveError("التحميل ده ملغي خلاص", 409);
  const lines = (raw.items as Doc[]) ?? [];
  const from = String(lines[0]?.s_warehouse ?? "");
  if (raw.purpose !== "Material Transfer" || !lines.length || lines.some((l) => l.t_warehouse !== rep.warehouse || l.s_warehouse !== from)) throw new MoveError("المستند ده مش تحميل عربية بس (فيه مخازن تانية) — مينفعش يتنقل من هنا", 409);
  if (raw.work_order || ((raw.additional_costs as Doc[]) ?? []).length) throw new MoveError("المستند ده عليه أمر شغل / تكلفة إضافية — بيتعدل من ERPNext", 409);
  // أكواد الأبلكيشن والكميات بوحدة المخزن من دفتر المخزن نفسه - the app's codes and stock-unit quantities, from the ledger itself
  const sle = await list<Sle>("Stock Ledger Entry", [["voucher_no", "=", name], ["warehouse", "=", rep.warehouse], ["is_cancelled", "=", 0]], FIELDS);
  const items = new Map<string, number>();
  for (const s of sle) items.set(s.item_code, (items.get(s.item_code) ?? 0) + num(s.actual_qty));
  return { name, day: String(raw.posting_date).slice(0, 10), time: hms(raw.posting_time), from, items: Array.from(items, ([item, qty]) => ({ item, qty })), raw, manualBy: isManualDoc(raw) };
}
function checkDay(day: unknown, old: string): string {
  if (typeof day !== "string" || !DAY.test(day)) throw new MoveError("اختار اليوم الجديد");
  if (day > erpToday()) throw new MoveError("مينفعش تنقل لبكرة أو بعده");
  if (day === old) throw new MoveError("التحميل أصلا في اليوم ده");
  return day;
}
// 🔎 التحميل + مبيعات وتحصيلات نفس اليوم (قراية بس) - the load + that day's sales and collections (read only)
export async function loadPlan(rep: RepConfig, doc: unknown, date: unknown): Promise<LoadPlan> {
  const load = await loadDoc(rep, doc);
  const day = checkDay(date, load.day);
  const [sold, cols] = await Promise.all([
    list<Sle>("Stock Ledger Entry", [["warehouse", "=", rep.warehouse], ["voucher_type", "=", "Sales Invoice"], ["posting_date", "=", load.day], ["is_cancelled", "=", 0], ["actual_qty", "<", 0]], ["voucher_no", "posting_time"], { order_by: "posting_time asc" }),
    listCollections(rep.id, load.day, load.day),
  ]);
  const names = Array.from(new Set(sold.map((s) => s.voucher_no)));
  const heads = names.length ? await list<{ name: string; customer_name: string; grand_total: number }>("Sales Invoice", [["name", "in", names]], ["name", "customer_name", "grand_total"]) : [];
  const head = new Map(heads.map((h) => [h.name, h]));
  return {
    doc: load.name, day: load.day, date: day, from: load.from, manualBy: load.manualBy,
    items: load.items.map((i) => ({ code: i.item, qty: i.qty })),
    targets: [
      ...names.map((name): LoadJobItem => ({ kind: "invoice", name, label: `🧾 ${head.get(name)?.customer_name ?? name} — ${f(num(head.get(name)?.grand_total))}`, state: "wait" })),
      ...(cols ?? []).filter((c) => c.status !== "cancelled" && c.parts.some((p) => p.state === "posted")).map((c): LoadJobItem => ({ kind: "collection", id: c.id, label: `💵 ${c.customerName} — ${f(c.amount)}`, state: "wait" })),
    ],
  };
}
type Off = { names: string[]; stuck: string | null };
// 🧾 أقل عدد فواتير لازم يتلغي عشان التحميل يعرف يتلغي (ERPNext بيرفض السالب ولو لحظة) - the fewest invoices to take off so the load can be cancelled
// (ERPNext refuses a negative even for a moment)
function mustGo(l: Ledger, load: string): Off {
  const names: string[] = [];
  for (let i = 0; i < 80; i++) {
    const s = shortIn(l, new Set([load, ...names]), []);
    if (!s) return { names, stuck: null };
    const out = l.rows.filter((r) => r.item === s.item && r.at <= s.at && r.qty < 0 && r.no !== load && !names.includes(r.no));
    const last = out.filter((r) => r.type === "Sales Invoice").pop();
    if (!last) return { names, stuck: `📦 ${s.item}: ${out.length ? `${out[out.length - 1].no} (${dmy(out[out.length - 1].at.slice(0, 10))})` : `حركة يوم ${dmy(s.day)}`} طالعة من التحميل ده ومش فاتورة — لازم تتعدل من ERPNext الأول` };
    names.push(last.no);
  }
  return { names, stuck: "فواتير كتير معتمدة على التحميل ده — مينفعش يتنقل مرة واحدة" };
}
interface Sim { problems: string[]; blocked: LoadCheck["blocked"]; time: string; base: Short | null }
// 🧮 الشكل النهائي: التحميل في اليوم الجديد بس (كأنه ماطلعش قبله)، والفواتير بعده. بوقته لو ينفع، وإلا أول وقت ينفع للمخزن والعربية
// The final picture: the load on the new day only (as if it never left before), the invoices after it. At its own time if that works,
// else the first time that suits both the store and the van
function simulate(load: Load, van: Ledger, store: Ledger, mine: InvoiceLines[], day: string): Sim {
  const latest = latestOn(day);
  const wanted = load.time > latest ? latest : load.time;
  const times = [...van.rows, ...store.rows].filter((r) => r.at.startsWith(day)).map((r) => after(r.at.slice(11))).filter((t) => t <= latest).sort();
  let best: Sim | null = null;
  const rank = (x: Sim) => (x.base ? 1000 : 0) + (x.problems.length ? 500 : 0) + x.blocked.length;
  for (const time of Array.from(new Set([wanted, "00:00:00", ...times]))) {
    const at = `${day} ${time}`;
    const problems: string[] = [];
    const out = shortIn(store, new Set([load.name]), load.items.map((i) => ({ at, item: i.item, qty: -i.qty })));
    if (out) problems.push(shortText(out, store.warehouse));
    const without = new Set([load.name, ...mine.map((x) => x.name)]);
    const add: Extra[] = load.items.map((i) => ({ at, ...i }));
    const base = shortIn(van, without, add);
    const blocked: LoadCheck["blocked"] = [];
    if (!base)
      for (const x of mine) {
        const why = place(van, without, add, x, day, after(time), latest);
        if (why) blocked.push({ name: x.name, reason: why });
      }
    const sim = { problems, blocked, time, base };
    if (!rank(sim)) return sim;
    if (!best || rank(sim) < rank(best)) best = sim;
  }
  return best!;
}
type Checked = LoadCheck & { time: string };
// ✅ يكفي ولا لأ، ومين لازم يتلغي ويرجع - does everything still fit, and what must go off and come back
async function loadCheck(rep: RepConfig, load: Load, day: string, invoices: string[], payments: string[]): Promise<Checked> {
  const start = day < load.day ? day : load.day;
  const items = load.items.map((i) => i.item);
  const [sold, boxes] = await Promise.all([
    list<{ voucher_no: string }>("Stock Ledger Entry", [["warehouse", "=", rep.warehouse], ["voucher_type", "=", "Sales Invoice"], ["posting_date", "=", load.day], ["is_cancelled", "=", 0], ["actual_qty", "<", 0]], ["voucher_no"]),
    boxesAfterMove(payments, load.day, day),
  ]);
  const dayAll = Array.from(new Set([...invoices, ...sold.map((x) => x.voucher_no)]));
  const all = (await linesOf(dayAll)).filter((d) => d.warehouse === rep.warehouse);
  const mine = all.filter((d) => invoices.includes(d.name));
  const [van, store] = await Promise.all([ledgerOf(rep.warehouse, Array.from(new Set([...items, ...all.flatMap((d) => d.lines.map((x) => x.item))])), start), ledgerOf(load.from, items, start)]);
  const sim = simulate(load, van, store, mine, day);
  const problems = [...boxes, ...sim.problems];
  let needDay: string[] = [];
  if (sim.base) {
    // 🧾 لو فواتير اليوم اتنقلت معاه المشكلة بتتحل؟ يبقى هي السبب، وبنقول كده بصراحة - would moving the day's invoices with it fix it? then say so plainly
    const rest = all.filter((d) => !invoices.includes(d.name) && d.lines.some((x) => items.includes(x.item)));
    if (rest.length && !simulate(load, van, store, all, day).base) needDay = rest.map((d) => d.name);
    else problems.push(`${shortText(sim.base, rep.warehouse)} — العربية كانت محتاجة التحميل ده قبل اليوم الجديد`);
  }
  const off = mustGo(van, load.name);
  if (off.stuck && !sim.base) problems.push(off.stuck);
  const heldNames = off.names.filter((n) => !invoices.includes(n));
  const heads = heldNames.length || needDay.length ? await list<Doc>("Sales Invoice", [["name", "in", [...heldNames, ...needDay]]], ["name", "customer_name", "grand_total", "posting_date", "owner"]) : [];
  const label = (n: string) => {
    const h = heads.find((x) => x.name === n);
    return `🧾 ${h?.customer_name ?? n} — ${f(num(h?.grand_total))}`;
  };
  return {
    problems, blocked: sim.base ? [] : sim.blocked, time: sim.time, crossMonth: load.day.slice(0, 7) !== day.slice(0, 7), needDay: needDay.map(label),
    off: off.names.filter((n) => invoices.includes(n)),
    held: sim.base ? [] : heldNames.map((n) => ({ name: n, label: label(n), day: String(heads.find((h) => h.name === n)?.posting_date ?? "").slice(0, 10), manual: isManualDoc(heads.find((h) => h.name === n) ?? {}) })),
  };
}
export const checkLoad = async (rep: RepConfig, doc: unknown, date: unknown, invoices: string[], payments: string[]): Promise<LoadCheck> => {
  const load = await loadDoc(rep, doc);
  const { time, ...check } = await loadCheck(rep, load, checkDay(date, load.day), invoices, payments);
  void time;
  return check;
};

// ===== 🗂️ السجل - the record =====
let ready: Promise<unknown> | null = null;
async function db() {
  const url = basketDatabaseUrl();
  if (!url) throw new MoveError("مفيش قاعدة بيانات", 503);
  const sql = neon(url);
  ready ??= (async () => {
    for (const q of SCHEMA) await sql.query(q, []);
  })().catch((e) => ((ready = null), Promise.reject(e)));
  await ready;
  return sql;
}
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS load_moves (id bigserial PRIMARY KEY, rep_id text NOT NULL, doc text NOT NULL, bridge text, new_doc text, from_day date NOT NULL, to_day date NOT NULL, cross_ok boolean NOT NULL DEFAULT false,
       manual_ok boolean NOT NULL DEFAULT false, items jsonb NOT NULL, backup jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'open', note text, by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  // phase = الخطوة الحالية (فاضية = نقل بالطريقة القديمة)، plans = خطط الفواتير الملغية مؤقتا، busy_until = قفل الخطوة - the current step (empty = an
  // old-style move), the plans of invoices off for now, and the step's lock
  `ALTER TABLE load_moves ADD COLUMN IF NOT EXISTS phase text, ADD COLUMN IF NOT EXISTS back boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS at_time text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS plans jsonb NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS busy_until timestamptz`,
  // 🔒 نقل واحد مفتوح بس للعربية: الضغط مرتين عمره ما يعمل اتنين - one open move per van: a double click never makes two
  `CREATE UNIQUE INDEX IF NOT EXISTS load_moves_one_open ON load_moves (rep_id) WHERE status = 'open' AND phase IS NOT NULL`,
];
const COLS = `id, rep_id, doc, bridge, new_doc, from_day::text AS from_day, to_day::text AS to_day, cross_ok, manual_ok, items, status, note, by, phase, back, at_time, now() AS read_at`; // read_at = من غير كاش - uncached
const toJob = (r: Doc): LoadJob => ({
  id: Number(r.id), repId: String(r.rep_id), doc: String(r.doc), bridge: r.bridge ? String(r.bridge) : null, newDoc: r.new_doc ? String(r.new_doc) : null, day: String(r.from_day), date: String(r.to_day),
  crossOk: r.cross_ok === true, manualOk: r.manual_ok === true, items: r.items as LoadJobItem[], phase: (r.phase as LoadJob["phase"]) ?? null, back: r.back === true, time: String(r.at_time ?? ""), status: r.status as LoadJob["status"], note: r.note ? String(r.note) : null, by: String(r.by),
});
export async function openLoadJobs(repId: string): Promise<LoadJob[]> {
  return ((await (await db()).query(`SELECT ${COLS} FROM load_moves WHERE rep_id = $1 AND status = 'open' ORDER BY id DESC LIMIT 5`, [repId])) as Doc[]).map(toJob);
}
export async function loadJob(id: unknown): Promise<LoadJob> {
  const [r] = (await (await db()).query(`SELECT ${COLS} FROM load_moves WHERE id = $1`, [Number(id) || 0])) as Doc[];
  if (!r) throw new MoveError("النقل ده مش موجود", 404);
  return toJob(r);
}
// 💾 نسخة من المستندات قبل أول إلغاء - a copy of the documents before their first cancel
const backup = async (id: number, docs: Doc[]) => {
  await (await db()).query(`UPDATE load_moves SET backup = $2::jsonb || backup, updated_at = now() WHERE id = $1`, [id, JSON.stringify(Object.fromEntries(docs.map((d) => [String(d.name), d])))]);
};

// ===== ✍️ التنفيذ - the steps =====
type OffDoc = { doctype: string; name: string; date: string; to: string; stays: boolean };
interface OffPlan { docs: OffDoc[]; needs: { item: string; warehouse: string; qty: number }[]; linked: number[]; customer: { id: string; balance: number } | null }
export interface LoadStep { job: LoadJob; event: string | null; moved: { target: MoveTarget; result: MoveResult; reason: string } | null }

// 1) السجل بس: مفيش حاجة بتتغير في ERPNext لسه - the record only: nothing changes in ERPNext yet
export async function startLoadMove(rep: RepConfig, input: Doc, by: string): Promise<LoadJob> {
  const load = await loadDoc(rep, input.doc);
  const day = checkDay(input.date, load.day);
  const sql = await db();
  const open = (await sql.query(`SELECT id, phase, now() AS read_at FROM load_moves WHERE status = 'open' AND ((rep_id = $1 AND phase IS NOT NULL) OR $2 IN (doc, bridge, new_doc))`, [rep.id, load.name])) as Doc[];
  if (open.some((o) => o.phase)) throw new MoveError("العربية دي عليها نقل تحميل لسه مكملش — كمّله الأول", 409);
  if (open.length) throw new MoveError("التحميل ده جزء من نقل قديم ساب تحميل مكرر — لازم يتراجع الأول", 409);
  const plan = await loadPlan(rep, load.name, day);
  const want = Array.isArray(input.items) ? (input.items as Doc[]) : [];
  const chosen = plan.targets.filter((t) => want.some((w) => w.kind === t.kind && (t.kind === "invoice" ? w.name === t.name : Number(w.id) === t.id)));
  if (chosen.length !== want.length) throw new MoveError("مبيعات أو تحصيلات اليوم اتغيرت — اعمل المعاينة من الأول", 409);
  const picked = chosen.flatMap((i) => (i.kind === "invoice" ? [i.name!] : []));
  const check = await loadCheck(rep, load, day, picked, []);
  const why = [...check.problems, ...check.blocked.map((b) => `${b.name}: ${b.reason}`), ...(check.needDay.length ? [`فيه مبيعات في نفس اليوم معتمدة على التحميل: ${check.needDay.join("، ")} — علّم «انقل معاه مبيعات وتحصيلات اليوم ده»`] : [])];
  if (why.length) throw new MoveError(why.join(" · "), 409);
  const seen = Array.isArray(input.held) ? input.held.map(String) : [];
  if (check.held.some((h) => !seen.includes(h.name))) throw new MoveError("فيه فواتير جديدة اتباعت من التحميل — اعمل المعاينة تاني", 409);
  const owners = picked.length ? await list<Doc>("Sales Invoice", [["name", "in", picked]], ["name", "owner"]) : [];
  const manual = [...(load.manualBy ? [`${load.name} (${load.manualBy})`] : []), ...owners.flatMap((d) => (isManualDoc(d) ? [`${d.name} (${isManualDoc(d)})`] : [])), ...check.held.filter((h) => h.manual).map((h) => `${h.name} (${h.manual})`)];
  if (manual.length && input.manualOk !== true) throw new MoveError(`اتعمل يدوي: ${manual.join("، ")} — محتاج موافقتك`, 409);
  if (check.crossMonth && input.crossMonth !== true) throw new MoveError("النقل بين شهرين محتاج موافقة", 409, true);
  const items: LoadJobItem[] = [
    ...check.held.map((h): LoadJobItem => ({ kind: "invoice", name: h.name, label: h.label, hold: h.day, off: true, state: "wait" })),
    ...chosen.map((i) => ({ ...i, ...(i.kind === "invoice" && check.off.includes(i.name!) ? { off: true } : {}) })),
  ];
  const [row] = (await sql.query(
    `INSERT INTO load_moves (rep_id, doc, from_day, to_day, cross_ok, manual_ok, items, backup, by, phase, at_time) VALUES ($1, $2, $3::date, $4::date, $5, $6, $7::jsonb, $8::jsonb, $9, 'off', $10)
     ON CONFLICT (rep_id) WHERE status = 'open' AND phase IS NOT NULL DO NOTHING RETURNING ${COLS}`,
    [rep.id, load.name, load.day, day, input.crossMonth === true, input.manualOk === true, JSON.stringify(items), JSON.stringify({ [load.name]: load.raw }), by, check.time]
  )) as Doc[];
  if (!row) throw new MoveError("النقل ده بدأ خلاص — كمّله", 409);
  return toJob(row);
}

const setItem = async (job: LoadJob, i: number, patch: Partial<LoadJobItem>) => {
  await (await db()).query(`UPDATE load_moves SET items = jsonb_set(items, ARRAY[$2::text], $3::jsonb), updated_at = now() WHERE id = $1`, [job.id, String(i), JSON.stringify({ ...job.items[i], ...patch })]);
};
const setPhase = async (job: LoadJob, phase: LoadJob["phase"], back = job.back, note = job.note) => {
  await (await db()).query(`UPDATE load_moves SET phase = $2, back = $3, note = $4, updated_at = now() WHERE id = $1`, [job.id, phase, back, note?.slice(0, 500) ?? null]);
};
async function plansOf(id: number): Promise<{ plans: Record<string, OffPlan>; backup: Record<string, Doc> }> {
  const [r] = (await (await db()).query(`SELECT plans, backup, now() AS read_at FROM load_moves WHERE id = $1`, [id])) as Doc[];
  return { plans: (r?.plans ?? {}) as Record<string, OffPlan>, backup: (r?.backup ?? {}) as Record<string, Doc> };
}
const alive = async (doctype: string, name: string) => Number((await list<{ docstatus: number }>(doctype, [["name", "=", name]], ["docstatus"]))[0]?.docstatus) === 1;

// 🧾 فاتورة ودفعاتها بتتلغي مؤقتا. الخطة والنسخة بيتحفظوا قبل أول إلغاء، والإعادة بتكمل منهم - an invoice and its payments go off; the plan and copies
// are saved before the first cancel, and a retry continues from them
async function takeOff(rep: RepConfig, job: LoadJob, i: number): Promise<void> {
  const item = job.items[i];
  let plan: OffPlan | undefined = (await plansOf(job.id)).plans[String(i)];
  if (!plan) {
    const name = await latestDoc("Sales Invoice", item.name!);
    const head = await erpGetRaw("Sales Invoice", name);
    const p = await planAround(name, item.hold ? String(head.posting_date).slice(0, 10) : job.date, !!item.hold);
    if (p.manual.length && !job.manualOk) throw new MoveError(`${p.manual.join("، ")} اتعمل يدوي — محتاج موافقتك`, 409);
    if (p.problems.length) throw new MoveError(`${item.label}: ${p.problems.join(" · ")}`, 409);
    const lines = await linesOf([name]);
    plan = {
      docs: p.docs.map((d) => ({ doctype: d.doctype, name: d.name, date: d.date, to: d.to, stays: !!d.stays })), linked: p.linked, customer: p.customer ? { id: p.customer.id, balance: p.customer.balance } : null,
      needs: lines.flatMap((l) => l.lines.map((x) => ({ item: x.item, warehouse: l.warehouse, qty: -x.qty }))),
    };
    await backup(job.id, p.snapshots);
    await (await db()).query(`UPDATE load_moves SET plans = plans || $2::jsonb, updated_at = now() WHERE id = $1`, [job.id, JSON.stringify({ [String(i)]: plan })]);
  }
  for (const c of plan.linked) await setCollectionMoving(c, true);
  for (const d of plan.docs) if (await alive(d.doctype, d.name)) await cancelSafely(d.doctype, d.name); // الدفعات قبل الفاتورة - the payments before the invoice
  await setItem(job, i, { state: "off", error: undefined });
}

// النسخة الجديدة لمستند ملغي مؤقتا (لو اتعملت قبل كده بترجع هي) - the new copy of a document that went off (one made before is returned)
async function bring(d: OffDoc, snap: Doc, date: string, note: string, refs: Map<string, string>, time?: string): Promise<string> {
  if (await alive(d.doctype, d.name)) return d.name; // متلغاش أصلا - it never went off
  const made = await liveCopy(d.doctype, d.name);
  if (made) return made;
  const copy = copyOf(snap, date, note, d.date, refs);
  if (time) copy.posting_time = time;
  return (await amendSafely(d.doctype, copy)).name;
}
// 🧾 الفاتورة ترجع: في اليوم الجديد، أو في يومها (من يوم تاني / بنرجّع كل حاجة) - the invoice returns: on the new day, or its own (another day's / putting back)
async function putInvoice(job: LoadJob, i: number): Promise<void> {
  const { plans, backup: docs } = await plansOf(job.id);
  const plan = plans[String(i)];
  const d = plan.docs.find((x) => x.doctype === "Sales Invoice")!;
  const own = job.back || !!job.items[i].hold;
  let time: string | undefined;
  if (!own) {
    const fit = await stockTimeOn(["-"], plan.needs, d.to, hms(docs[d.name].posting_time), latestOn(d.to));
    if (fit.problem) throw new MoveError(fit.problem.replace(" — مفيش حاجة اتغيرت", ""), 409);
    time = fit.time;
  }
  const note = own ? `🔁 رجعت في نفس يومها بعد ${job.back ? "وقف " : ""}نقل التحميل ${job.doc}` : `📅 اتنقل من ${dmy(d.date)} لـ ${dmy(d.to)} - مع تحميل ${job.doc} (${job.by})`;
  const now = await bring(d, docs[d.name], own ? d.date : d.to, note, new Map(), time);
  await followNames([{ doctype: d.doctype, old: d.name, new: now }].filter((x) => x.old !== x.new), [], true);
  await setItem(job, i, { state: "back", now, error: undefined });
}
// 💳 دفعاتها، مربوطة بالأرقام الجديدة لكل الفواتير اللي رجعت - its payments, linked to the new numbers of every returned invoice
async function putPayments(job: LoadJob, i: number): Promise<void> {
  const { plans, backup: docs } = await plansOf(job.id);
  const plan = plans[String(i)];
  const refs = new Map(job.items.flatMap((x, k) => (x.now && plans[String(k)] ? [[plans[String(k)].docs.find((d) => d.doctype === "Sales Invoice")!.name, x.now] as [string, string]] : [])));
  const names: { doctype: string; old: string; new: string }[] = [];
  for (const d of plan.docs.filter((x) => x.doctype === "Payment Entry")) {
    const own = job.back || !!job.items[i].hold || d.stays;
    const now = await bring(d, docs[d.name], own ? d.date : d.to, own ? `📅 اترجعت على الفاتورة بعد نقل التحميل ${job.doc}` : `📅 اتنقل من ${dmy(d.date)} لـ ${dmy(d.to)} - مع تحميل ${job.doc} (${job.by})`, refs);
    if (now !== d.name) names.push({ doctype: d.doctype, old: d.name, new: now });
  }
  await followNames(names, plan.linked, true);
  for (const c of plan.linked) await setCollectionMoving(c, false);
  await setItem(job, i, { state: job.back ? "wait" : "done", off: false, error: undefined });
}

// 🚚 إلغاء + amend في نفس الطلب. بيبص الأول: لو اتنقل قبل كده (الرد ضاع) مبيتعملش تاني - cancel + amend in one request. Looks first: already moved
// (a lost answer) is never done again
async function swapLoad(rep: RepConfig, job: LoadJob): Promise<string> {
  const load = await loadDoc(rep, job.doc);
  let now = load.name;
  if (load.day !== job.date) {
    const { applyChange } = await import("./stock-admin");
    now = (await applyChange({ action: "edit", doctype: "Stock Entry", name: load.name, key: `load-move-${job.id}`, reason: `📅 اتنقل من ${dmy(job.day)} لـ ${dmy(job.date)} (${job.by})`, date: job.date, qtys: {} }, true, job.time)).result.name;
  }
  await (await db()).query(`UPDATE load_moves SET new_doc = $2, updated_at = now() WHERE id = $1`, [job.id, now]);
  await (await import("./van-loads")).loadEntryMoved(job.doc, now, job.by, `📅 من ${dmy(job.day)} لـ ${dmy(job.date)}`);
  return now;
}

// ▶️ الخطوة الجاية (السيرفر بيختارها). قفل: خطوة واحدة في المرة - the next step (the server picks it). Locked: one step at a time
export async function stepLoadMove(rep: RepConfig, id: unknown, by: string): Promise<LoadStep> {
  const sql = await db();
  const [mine] = (await sql.query(`UPDATE load_moves SET busy_until = now() + interval '75 seconds' WHERE id = $1 AND (busy_until IS NULL OR busy_until < now()) RETURNING id`, [Number(id) || 0])) as Doc[];
  const job = await loadJob(id);
  if (job.status !== "open") {
    if (mine) await sql.query(`UPDATE load_moves SET busy_until = NULL WHERE id = $1`, [job.id]);
    return { job, event: null, moved: null };
  }
  if (!mine) throw new MoveError("النقل ده شغال دلوقتي — استنى دقيقة وكمّل", 409);
  try {
    const { event = null, moved = null } = await step(rep, job, by);
    return { job: await loadJob(job.id), event, moved };
  } finally {
    await sql.query(`UPDATE load_moves SET busy_until = NULL WHERE id = $1`, [job.id]).catch(() => {});
  }
}
async function step(rep: RepConfig, job: LoadJob, by: string): Promise<{ event?: string; moved?: LoadStep["moved"] }> {
  if (!job.phase) throw new MoveError("ده نقل بالطريقة القديمة وساب تحميل مكرر — محتاج مراجعة", 409);
  // 🔒 التحصيلات اللي دفعاتها ملغية مؤقتا بتفضل مقفولة على المندوب طول النقل - collections whose payments are off for now stay locked for the rep
  if (job.phase !== "rest")
    for (const [i, p] of Object.entries((await plansOf(job.id)).plans)) if (job.items[Number(i)]?.off) for (const c of p.linked) await setCollectionMoving(c, true);
  const giveUp = async (e: unknown) => {
    const why = e instanceof Error && e.name !== "Error" && !(e instanceof MoveError) && "status" in e ? e.message : e instanceof MoveError ? e.message : arabicErpError(e);
    await setPhase(job, "on", true, why);
    return { event: `↩️ بيرجّع كل حاجة زي ما كانت: ${why}` };
  };
  const next = (ok: (i: LoadJobItem) => boolean) => job.items.findIndex(ok);
  if (job.phase === "off") {
    const i = next((x) => !!x.off && x.state === "wait");
    if (i < 0) return setPhase(job, "swap").then(() => ({}));
    try {
      await takeOff(rep, job, i);
      return { event: `⏸️ ${job.items[i].name} اتلغت مؤقتا لحد ما التحميل يتنقل` };
    } catch (e) {
      return giveUp(e);
    }
  }
  if (job.phase === "swap") {
    try {
      const now = await swapLoad(rep, job);
      await setPhase(job, "on");
      return { event: `🚚 التحميل ${job.doc} ← ${now} يوم ${dmy(job.date)}` };
    } catch (e) {
      // التحميل فين دلوقتي؟ في يومه = كله يرجع. ملغي ولسه مرجعش = يستنى - where is the load now? on its day = all goes back; cancelled and not back yet = wait
      const at = await loadDoc(rep, job.doc).catch(() => null);
      if (at?.day === job.date) return {};
      if (at) return giveUp(e);
      throw new MoveError(`⚠️ التحميل ${job.doc} ممكن يكون اتلغى ولسه مرجعش — استنى 3 دقايق ودوس «كمّل» (بيرجع لوحده): ${e instanceof Error ? e.message : String(e)}`, 502);
    }
  }
  const gone = (await plansOf(job.id)).plans;
  if (job.phase === "on") {
    const i = next((x) => !!x.off && !x.now && x.state !== "back" && !!gone[String(job.items.indexOf(x))]);
    if (i < 0) return setPhase(job, "pay").then(() => ({}));
    try {
      await putInvoice(job, i);
      return { event: `🧾 ${job.items[i].name} رجعت` };
    } catch (e) {
      const why = e instanceof MoveError ? e.message : arabicErpError(e);
      await setItem(job, i, { error: why });
      throw new MoveError(`⚠️ الفاتورة ${job.items[i].name} ملغية مؤقتا ولسه مرجعتش: ${why} — صلّح السبب ودوس «كمّل»`, 502);
    }
  }
  if (job.phase === "pay") {
    const i = next((x) => x.state === "back");
    if (i >= 0) {
      try {
        await putPayments(job, i);
        return { event: `💳 دفعات ${job.items[i].now} رجعت` };
      } catch (e) {
        throw new MoveError(`⚠️ دفعة الفاتورة ${job.items[i].now} لسه مرجعتش: ${e instanceof MoveError ? e.message : arabicErpError(e)} — دوس «كمّل»`, 502);
      }
    }
    // 👤 أرصدة العملاء زي ما كانت؟ - the customers' balances as they were?
    const first = new Map<string, number>();
    for (const p of Object.values(gone)) if (p.customer && !first.has(p.customer.id)) first.set(p.customer.id, p.customer.balance);
    const changed: string[] = [];
    for (const [c, was] of Array.from(first)) {
      const now = await partyBalance(c).catch(() => NaN);
      if (Number.isFinite(now) && Math.abs(now - was) > 0.009) changed.push(`${c}: ${f(was)} ← ${f(now)}`);
    }
    const note = [job.note, changed.length ? `⚠️ رصيد اتغير أثناء النقل، راجعه: ${changed.join("، ")}` : null].filter(Boolean).join(" · ") || null;
    (await import("./rep-sales")).forgetRepLists(rep.id);
    if (job.back) {
      await setPhase(job, "pay", true, note);
      await (await db()).query(`UPDATE load_moves SET status = 'dropped', updated_at = now() WHERE id = $1`, [job.id]);
      return { event: `↩️ النقل اتلغى وكل حاجة رجعت زي ما كانت${note ? ` — ${note}` : ""}` };
    }
    return setPhase(job, "rest", false, note).then(() => ({}));
  }
  // باقي مبيعات وتحصيلات اليوم (نفس محرك النقل). اللي يقع بيفضل في يومه والسبب جنبه - the day's other sales and collections (the same move engine); a
  // failed one stays on its day with its reason
  const i = next((x) => x.state === "wait");
  if (i >= 0) return { moved: await moveRest(job, i, by) };
  const left = job.items.filter((x) => x.state === "failed").length;
  await (await db()).query(`UPDATE load_moves SET status = 'done', updated_at = now() WHERE id = $1`, [job.id]);
  return { event: `✅ النقل خلص${job.items.length ? ` ومعاه ${job.items.filter((x) => x.state === "done" && !x.hold).length} عملية` : ""}${left ? ` (${left} ماتنقلوش)` : ""}` };
}
async function moveRest(job: LoadJob, i: number, by: string): Promise<LoadStep["moved"]> {
  const item = job.items[i];
  const target: MoveTarget = item.kind === "invoice" ? { kind: "invoice", name: await latestDoc("Sales Invoice", item.name!) } : { kind: "collection", id: item.id! };
  // خلصت قبل كده والرد ضاع؟ - finished before, with the answer lost?
  if (target.kind === "invoice" && String((await erpGetRaw("Sales Invoice", target.name)).posting_date).slice(0, 10) === job.date) return setItem(job, i, { state: "done", error: undefined }).then(() => null);
  const reason = `مع تحميل ${job.doc} — بواسطة ${by}`;
  try {
    const result = await moveOperation(target, job.date, reason, job.crossOk, async (docs) => {
      const manual = docs.map((d) => [d.name, isManualDoc(d)] as const).filter(([, who]) => who);
      if (manual.length && !job.manualOk) throw new MoveError(`${manual.map(([n, who]) => `${n} اتعمل يدوي بواسطة ${who}`).join("، ")} — محتاج موافقتك`, 409);
      await backup(job.id, docs);
    }, { by, startedAt: Date.now() });
    const now = result.moved.find((m) => m.doctype === "Sales Invoice")?.new;
    await setItem(job, i, result.ok ? { state: "done", error: undefined, ...(now ? { now } : {}) } : { state: "failed", error: result.error ?? "النقل مكملش" });
    return { target, result, reason };
  } catch (e) {
    await setItem(job, i, { state: "failed", error: e instanceof Error ? e.message.slice(0, 400) : String(e) });
    return null;
  }
}
// ↩️ إلغاء النقل قبل ما التحميل يتحرك: الفواتير بترجع في يومها - calling the move off before the load moves: the invoices return to their day
export async function dropLoadMove(id: unknown): Promise<LoadJob> {
  const job = await loadJob(id);
  if (job.status !== "open" || job.back) return job;
  if (job.phase !== "off" && job.phase !== "swap") throw new MoveError("التحميل اتنقل خلاص — كمّل", 409);
  const rows = (await (await db()).query(`UPDATE load_moves SET phase = 'on', back = true, updated_at = now() WHERE id = $1 AND phase IN ('off', 'swap') AND (busy_until IS NULL OR busy_until < now()) RETURNING id`, [job.id])) as Doc[];
  if (!rows.length) throw new MoveError("النقل ده شغال دلوقتي — استنى دقيقة", 409);
  return loadJob(job.id);
}
