// 📅 نقل تحميل عربية ليوم تاني (الأدمن بس)، ومعاه مبيعات وتحصيلات اليوم لو عايز. ERPNext مانع الرصيد السالب، فالتحميل اللي اتباع منه مينفعش
// يتلغي لوحده، وإلغاء كل فواتير اليوم مرة واحدة خطر لو حاجة وقفت. عشان كده خطوة خطوة، وكل خطوة لوحدها سليمة:
//   1) التحميل بينزل في اليوم الجديد (مؤقت، بس لو العربية محتاجاه) 2) الفواتير واحدة واحدة ومعاها دفعاتها 3) التحصيلات
//   4) التحميل الأصلي إلغاء + amend بالتاريخ الجديد، والمؤقت بيتلغي
// كل ده في سجل في Neon (load_moves) ومعاه نسخة من كل مستند قبل أول إلغاء: لو وقف في النص بيتكمل من مكانه
// Moving a van's load to another day (admins only), with that day's sales and collections if wanted. ERPNext refuses negative
// stock, so a load that was sold from can't simply be cancelled, and cancelling a whole day's invoices at once is unsafe. So it goes
// step by step, each safe on its own: a temporary load on the new day (only when the van needs it), the invoices one by one with
// their payments, the collections, then the original load's cancel + amend and the temporary one's cancel. A Neon record keeps the
// progress and a copy of every document before its first cancel, so a stopped move continues from where it was
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { boxesAfterMove, dmy, isManualDoc, MoveError, moveOperation, type MoveResult, type MoveTarget } from "./date-move";
import { cancelSafely, latestDoc, stockTimeOn } from "./erp-amend-safe";
import { erpCreateVanTransfer, erpGetRaw, erpPost, erpToday } from "./erp";
import { neon } from "./neon-db";
import type { RepConfig } from "./rep-auth";
import { listCollections } from "./rep-collections";
import type { LoadCheck, LoadJob, LoadJobItem, LoadPlan } from "./load-move-types";

type Doc = Record<string, unknown>;
type Sle = { item_code: string; actual_qty: number; qty_after_transaction: number; posting_date: string; posting_time: string; voucher_type: string; voucher_no: string; creation: string };
const FIELDS = ["item_code", "actual_qty", "qty_after_transaction", "posting_date", "posting_time", "voucher_type", "voucher_no", "creation"];
const cfg = dashboardConfig.sales.vanLoading;
const app = dashboardConfig.sales.repApp;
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
type Row = { at: string; creation: string; item: string; qty: number; set: number | null; no: string }; // set = جرد بيثبّت الرصيد - a count sets the balance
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
    rows: rows.map((r) => ({ at: `${String(r.posting_date).slice(0, 10)} ${hms(r.posting_time)}`, creation: String(r.creation), item: r.item_code, qty: num(r.actual_qty), set: r.voucher_type === "Stock Reconciliation" ? num(r.qty_after_transaction) : null, no: r.voucher_no })),
  };
}
// أول وقت الرصيد بيبقى فيه بالسالب بعد التغيير ده - the first moment the balance goes negative after this change
export function shortIn(l: Ledger, without: Set<string>, add: Extra[]): { item: string; day: string; short: number } | null {
  const rows = [...l.rows.filter((r) => !without.has(r.no)), ...add.map((a) => ({ ...a, creation: "~", set: null, no: "" }))].sort((a, b) => a.at.localeCompare(b.at) || a.creation.localeCompare(b.creation));
  const run = new Map(l.opening);
  for (const r of rows) {
    const next = r.set ?? (run.get(r.item) ?? 0) + r.qty;
    run.set(r.item, next);
    if (next < -EPS && r.set === null) return { item: r.item, day: r.at.slice(0, 10), short: -next };
  }
  return null;
}
const f = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
const shortText = (s: { item: string; day: string; short: number }, warehouse: string) => `📦 ${s.item}: ${warehouse} مكانش فيها كفاية يوم ${dmy(s.day)} (ناقص ${f(s.short)})`;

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
// ✅ يكفي ولا لأ، ومحتاج تحميل مؤقت ولا لأ. gone = المؤقت لو اتعمل - does everything still fit, and is a temporary load needed?
export async function loadCheck(rep: RepConfig, load: Load, day: string, invoices: string[], payments: string[]): Promise<LoadCheck & { time: string }> {
  const start = day < load.day ? day : load.day;
  const latest = latestOn(day);
  const [docs, boxes, source] = await Promise.all([
    linesOf(invoices),
    boxesAfterMove(payments, load.day, day),
    stockTimeOn(["-"], load.items.map((i) => ({ item: i.item, warehouse: load.from, qty: i.qty })), day, load.time, latest),
  ]);
  const mine = docs.filter((d) => d.warehouse === rep.warehouse);
  const l = await ledgerOf(rep.warehouse, Array.from(new Set([...load.items.map((i) => i.item), ...mine.flatMap((d) => d.lines.map((x) => x.item))])), start);
  const problems = [...boxes, ...(source.problem ? [source.problem] : [])];
  // من غيره خالص والعربية لسه ماشية = مفيش داعي للمؤقت - the van is fine without it altogether = no temporary load
  const bridge = !!shortIn(l, new Set([load.name]), []);
  const without = new Set([load.name]);
  const add: Extra[] = load.items.map((i) => ({ at: `${day} ${source.time}`, ...i }));
  // الفواتير كلها برّه يومها الأول، وبعدها بتتحط في اليوم الجديد واحدة واحدة - all the invoices leave their day, then land one by one
  for (const x of mine) without.add(x.name);
  const base = shortIn(l, without, add);
  if (base) problems.push(`${shortText(base, rep.warehouse)} — العربية كانت محتاجة التحميل ده في يومه`);
  const blocked: LoadCheck["blocked"] = [];
  if (!base)
    for (const x of mine) {
      const why = place(l, without, add, x, day, after(source.time), latest);
      if (why) blocked.push({ name: x.name, reason: why });
    }
  return { problems, blocked, bridge, time: source.time, crossMonth: load.day.slice(0, 7) !== day.slice(0, 7) };
}
export const checkLoad = async (rep: RepConfig, doc: unknown, date: unknown, invoices: string[], payments: string[]): Promise<LoadCheck> => {
  const load = await loadDoc(rep, doc);
  const { problems, blocked, bridge, crossMonth } = await loadCheck(rep, load, checkDay(date, load.day), invoices, payments);
  return { problems, blocked, bridge, crossMonth };
};

// ===== 🗂️ السجل - the record =====
let ready: Promise<unknown> | null = null;
async function db() {
  const url = basketDatabaseUrl();
  if (!url) throw new MoveError("مفيش قاعدة بيانات", 503);
  const sql = neon(url);
  ready ??= sql.query(
    `CREATE TABLE IF NOT EXISTS load_moves (id bigserial PRIMARY KEY, rep_id text NOT NULL, doc text NOT NULL, bridge text, new_doc text, from_day date NOT NULL, to_day date NOT NULL, cross_ok boolean NOT NULL DEFAULT false,
       manual_ok boolean NOT NULL DEFAULT false, items jsonb NOT NULL, backup jsonb NOT NULL DEFAULT '{}'::jsonb, status text NOT NULL DEFAULT 'open', note text, by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
    []
  ).catch((e) => ((ready = null), Promise.reject(e)));
  await ready;
  return sql;
}
const COLS = `id, rep_id, doc, bridge, new_doc, from_day::text AS from_day, to_day::text AS to_day, cross_ok, manual_ok, items, status, note, by, now() AS read_at`; // read_at = من غير كاش - uncached
const toJob = (r: Doc): LoadJob => ({
  id: Number(r.id), repId: String(r.rep_id), doc: String(r.doc), bridge: r.bridge ? String(r.bridge) : null, newDoc: r.new_doc ? String(r.new_doc) : null, day: String(r.from_day), date: String(r.to_day),
  crossOk: r.cross_ok === true, manualOk: r.manual_ok === true, items: r.items as LoadJobItem[], status: r.status as LoadJob["status"], note: r.note ? String(r.note) : null, by: String(r.by),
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
const marker = (id: number) => `[van-load:${900_000_000 + id}]`; // رقم بعيد عن طلبات التحميل - far from the loading requests' ids
const byMarker = async (id: number) => (await list<{ name: string }>("Stock Entry", [["remarks", "like", `%${marker(id)}%`], ["docstatus", "=", 1]], ["name"], { limit_page_length: 1 }))[0]?.name ?? null;

// 1) السجل + التحميل في اليوم الجديد (مؤقت لو العربية محتاجاه) - the record + the load on the new day (temporary when the van needs it)
export async function startLoadMove(rep: RepConfig, input: Doc, by: string): Promise<LoadJob> {
  const load = await loadDoc(rep, input.doc);
  const day = checkDay(input.date, load.day);
  const plan = await loadPlan(rep, load.name, day);
  const want = Array.isArray(input.items) ? (input.items as Doc[]) : [];
  const items = plan.targets.filter((t) => want.some((w) => w.kind === t.kind && (t.kind === "invoice" ? w.name === t.name : Number(w.id) === t.id)));
  if (items.length !== want.length) throw new MoveError("مبيعات أو تحصيلات اليوم اتغيرت — اعمل المعاينة من الأول", 409);
  if (load.manualBy && input.manualOk !== true) throw new MoveError(`التحميل ${load.name} اتعمل يدوي بواسطة ${load.manualBy} — محتاج موافقتك`, 409);
  const check = await loadCheck(rep, load, day, items.flatMap((i) => (i.kind === "invoice" ? [i.name!] : [])), []);
  const why = [...check.problems, ...check.blocked.map((b) => `${b.name}: ${b.reason}`)];
  if (why.length) throw new MoveError(why.join(" · "), 409);
  if (check.crossMonth && input.crossMonth !== true) throw new MoveError("النقل بين شهرين محتاج موافقة", 409, true);
  const sql = await db();
  const open = (await sql.query(`SELECT id, now() AS read_at FROM load_moves WHERE doc = $1 AND status = 'open'`, [load.name])) as Doc[];
  if (open.length) throw new MoveError("التحميل ده عليه نقل مفتوح لسه مكملش — كمّله الأول", 409);
  const [row] = (await sql.query(
    `INSERT INTO load_moves (rep_id, doc, from_day, to_day, cross_ok, manual_ok, items, backup, by) VALUES ($1, $2, $3::date, $4::date, $5, $6, $7::jsonb, $8::jsonb, $9) RETURNING ${COLS}`,
    [rep.id, load.name, load.day, day, input.crossMonth === true, input.manualOk === true, JSON.stringify(items), JSON.stringify({ [load.name]: load.raw }), by]
  )) as Doc[];
  const job = toJob(row);
  try {
    if (!check.bridge) {
      await amendLoad(job, by);
      return loadJob(job.id);
    }
    if (!(cfg.sources as string[]).includes(load.from)) throw new MoveError(`${load.from} مش من مخازن التحميل — التحميل ده بيتنقل من ERPNext`, 409);
    await erpCreateVanTransfer({ vans: dashboardConfig.sales.reps.map((r) => r.warehouse), sources: cfg.sources, stockEntryType: cfg.stockEntryType, company: app.company }, {
      doctype: "Stock Entry", stock_entry_type: cfg.stockEntryType, purpose: "Material Transfer", company: app.company, from_warehouse: load.from, to_warehouse: rep.warehouse, docstatus: 1,
      set_posting_time: 1, posting_date: day, posting_time: check.time,
      remarks: `🔁 مؤقت لحد ما ينتهي نقل ${load.name} لـ ${dmy(day)} (${by}) ${marker(job.id)}`,
      items: load.items.map((i) => ({ item_code: i.item, qty: i.qty, s_warehouse: load.from, t_warehouse: rep.warehouse, cost_center: app.costCenter, branch: app.branch })),
    }).catch(async (e) => {
      if (!(await byMarker(job.id))) throw e; // الرد ضاع بس اتسجل - the answer was lost but it was saved
    });
    await sql.query(`UPDATE load_moves SET bridge = $2, updated_at = now() WHERE id = $1`, [job.id, await byMarker(job.id)]);
  } catch (e) {
    // مفيش حاجة اتعملت: السجل بيتقفل - nothing was done: the record closes
    const [now, made] = await Promise.all([loadJob(job.id), byMarker(job.id).catch(() => "?")]);
    if (!now.newDoc && !made) await sql.query(`UPDATE load_moves SET status = 'failed', note = $2, updated_at = now() WHERE id = $1`, [job.id, String(e instanceof Error ? e.message : e).slice(0, 300)]);
    throw e;
  }
  return loadJob(job.id);
}

// 2) + 3) فاتورة أو تحصيل واحد (نفس محرك النقل بفحوصاته) - one invoice or collection (the same move engine with its checks)
export async function moveLoadItem(job: LoadJob, at: unknown, reason: string): Promise<{ result: MoveResult | null; job: LoadJob }> {
  const i = Number(at);
  const item = job.items[i];
  if (job.status !== "open" || !item || !(job.bridge || job.newDoc)) throw new MoveError("الخطوة دي مش متاحة", 409);
  if (item.state === "done") return { result: null, job };
  const target: MoveTarget = item.kind === "invoice" ? { kind: "invoice", name: await latestDoc("Sales Invoice", item.name!) } : { kind: "collection", id: item.id! };
  const save = async (patch: Partial<LoadJobItem>) => {
    await (await db()).query(`UPDATE load_moves SET items = jsonb_set(items, ARRAY[$2::text], $3::jsonb), updated_at = now() WHERE id = $1`, [job.id, String(i), JSON.stringify({ ...item, ...patch })]);
  };
  // خلصت قبل كده والرد ضاع؟ - finished before, with the answer lost?
  if (item.kind === "invoice" && String((await erpGetRaw("Sales Invoice", (target as { name: string }).name)).posting_date).slice(0, 10) === job.date) {
    await save({ state: "done", error: undefined });
    return { result: null, job: await loadJob(job.id) };
  }
  try {
    const result = await moveOperation(target, job.date, reason, job.crossOk, async (docs) => {
      const manual = docs.map((d) => [d.name, isManualDoc(d)] as const).filter(([, by]) => by);
      if (manual.length && !job.manualOk) throw new MoveError(`${manual.map(([n, by]) => `${n} اتعمل يدوي بواسطة ${by}`).join("، ")} — محتاج موافقتك`, 409);
      await backup(job.id, docs);
    });
    const now = result.moved.find((m) => m.doctype === "Sales Invoice")?.new;
    await save(result.ok ? { state: "done", error: undefined, ...(now ? { now } : {}) } : { state: "failed", error: result.error ?? "النقل مكملش" });
    return { result, job: await loadJob(job.id) };
  } catch (e) {
    await save({ state: "failed", error: e instanceof Error ? e.message.slice(0, 400) : String(e) });
    throw e;
  }
}

async function amendLoad(job: LoadJob, by: string): Promise<string> {
  const { applyChange, StockError } = await import("./stock-admin");
  try {
    const { result } = await applyChange({ action: "edit", doctype: "Stock Entry", name: job.doc, key: `load-move-${job.id}`, reason: `📅 اتنقل من ${dmy(job.day)} لـ ${dmy(job.date)} (${by})`, date: job.date, qtys: {} }, true);
    await (await db()).query(`UPDATE load_moves SET new_doc = $2, updated_at = now() WHERE id = $1`, [job.id, result.name]);
    await (await import("./van-loads")).loadEntryMoved(job.doc, result.name, by, `📅 من ${dmy(job.day)} لـ ${dmy(job.date)}`);
    return result.name;
  } catch (e) {
    throw e instanceof StockError ? new MoveError(e.message, e.status) : e;
  }
}
// 4) التحميل الأصلي ليومه الجديد، والمؤقت بيتلغي - the original load to its new day; the temporary one is cancelled
export async function finishLoadMove(rep: RepConfig, id: unknown, by: string): Promise<LoadJob> {
  let job = await loadJob(id);
  if (job.status !== "open") return job;
  if (!job.newDoc) {
    // فاتورة ماتنقلتش وبتعتمد على التحميل في يومه؟ يقف هنا والسبب يبان - an invoice left behind that needs the load on its day? stop here and say so
    const load = await loadDoc(rep, job.doc);
    if (load.day !== job.date) {
      const s = shortIn(await ledgerOf(rep.warehouse, load.items.map((i) => i.item), job.date < job.day ? job.date : job.day), new Set([load.name]), []);
      if (s) throw new MoveError(`${shortText(s, rep.warehouse)} — فيه بيع لسه محتاج التحميل في يومه القديم. اتأكد إن كل الفواتير اتنقلت وجرّب تاني`, 409);
      await amendLoad(job, by);
    } else await (await db()).query(`UPDATE load_moves SET new_doc = $2 WHERE id = $1`, [job.id, load.name]); // اتعمل والرد ضاع - done, with the answer lost
    job = await loadJob(job.id);
  }
  const temp = job.bridge ? await byMarker(job.id) : null;
  if (temp) await cancelSafely("Stock Entry", temp);
  await (await db()).query(`UPDATE load_moves SET status = 'done', updated_at = now() WHERE id = $1`, [job.id]);
  return loadJob(job.id);
}
// ↩️ وقف قبل ما أي فاتورة تتنقل: المؤقت بيتلغي وكل حاجة زي ما كانت - stopped before any invoice moved: the temporary load goes and all is as it was
export async function dropLoadMove(rep: RepConfig, id: unknown): Promise<LoadJob> {
  const job = await loadJob(id);
  if (job.status !== "open") return job;
  if (job.newDoc || job.items.some((i) => i.state === "done")) throw new MoveError("فيه حاجات اتنقلت خلاص — كمّل النقل", 409);
  const temp = await byMarker(job.id);
  if (temp) {
    const load = await loadDoc(rep, temp);
    const s = shortIn(await ledgerOf(rep.warehouse, load.items.map((i) => i.item), load.day), new Set([temp]), []);
    if (s) throw new MoveError(`${shortText(s, rep.warehouse)} — كمّل النقل`, 409);
    await cancelSafely("Stock Entry", temp);
  }
  await (await db()).query(`UPDATE load_moves SET status = 'dropped', updated_at = now() WHERE id = $1`, [job.id]);
  return loadJob(job.id);
}
