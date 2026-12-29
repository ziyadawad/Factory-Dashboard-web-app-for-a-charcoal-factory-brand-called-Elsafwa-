// ✏️ سجل تعديلات الفواتير (Neon: invoice_edits) + أثرها على الأرقام. كل تعديل = مستند تصحيح جنب الفاتورة (قيد خصم / مرتجع /
// تحويل داخلي / قيد آجل / دفعة)، والفاتورة نفسها عمرها ما بتتلغي ولا بتتعدل. الصف ده هو كمان سجل «✏️ التعديلات» في الداشبورد
// (seen_at = «تم الاطلاع»).
// adjustments(): الأرقام الصح لكل فاتورة بعد التعديلات (للتقرير اليومي، فواتير المندوب، الطباعة، الإجماليات) من غير تكرار
// The invoice edit log (Neon: invoice_edits) + its effect on the numbers. Each edit = a correcting document next to the
// invoice (discount JE / return / internal transfer / credit JE / payment); the invoice itself is never cancelled or edited.
// This row is also the dashboard's «✏️ التعديلات» log (seen_at = «تم الاطلاع»).
// adjustments(): each invoice's right numbers after its edits (daily report, rep lists, receipts, totals), no double counting
import { neon, NeonQueryFunction } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpPost } from "./erp";

// col_* = 💵 تعديلات التحصيل (invoice = رقم الإيصال COL-xxxxx) - collection edits (invoice = the receipt number)
export type EditKind = "discount" | "return" | "method" | "to_credit" | "to_paid" | "col_method" | "col_amount" | "col_discount" | "amend" | "merge";
export type EditTotals = { total: number; discount: number; paid: number; remaining: number };
export interface EditDoc {
  doctype: string;
  name: string;
  url: string | null;
}
export interface EditDetails {
  items?: { code: string; name: string; qty: number; rate: number }[]; // المرتجع - the return
  packets?: number;
  line?: string; // سطر الدفع (مدفوع ← آجل / تغيير طريقة) - the payment line
  from?: string;
  to?: string;
  unallocated?: number; // خصم زاد عن الباقي = رصيد للعميل - discount beyond the remaining = a customer credit
  cash?: { pe: string; before: number; after: number }[]; // 💵 النقدي اللي قل مع التعديل - the cash that went down with the edit
  request?: Record<string, unknown>; // الطلب نفسه (للإعادة) - the request itself (for a retry)
  // ✏️ تعديل / 🔗 دمج: قبل ← بعد (الأصناف، الدفعات) - an edit / merge: before → after (items, payments)
  amend?: {
    before: { code: string; name: string; qty: number; rate: number }[];
    after: { code: string; name: string; qty: number; rate: number }[];
    payments: { pe: string; before: number; after: number }[];
    credit: number;
    extra: { method: string; amount: number; account: string | null } | null;
    merged: { returns: string[]; addons: string[] };
    date: { old: string; new: string };
  };
}
export interface InvoiceEdit {
  id: number;
  invoice: string;
  invoiceDate: string | null;
  repId: string;
  repName: string;
  customer: string;
  customerName: string;
  kind: EditKind;
  amount: number; // الخصم: + زيادة / − نقص؛ الباقي: المبلغ - discount: + up / − down; the rest: the amount
  summary: string;
  details: EditDetails;
  before: EditTotals | null;
  after: EditTotals | null;
  docs: EditDoc[];
  status: "posting" | "done" | "failed";
  error: string | null;
  by: string;
  byRole: "rep" | "admin";
  at: string; // ISO
  seenAt: string | null;
  seenBy: string | null;
}
export type EditRow = InvoiceEdit & { key: string };

export const KIND_TEXT: Record<EditKind, string> = {
  discount: "🏷️ الخصم",
  return: "↩️ مرتجع",
  method: "💳 طريقة الدفع",
  to_credit: "📒 مدفوع ← آجل",
  to_paid: "💵 آجل ← مدفوع",
  col_method: "💵 تحصيل — طريقة الدفع",
  col_amount: "💵 تحصيل — تعديل المبلغ",
  col_discount: "🏷️ خصم تسوية",
  amend: "✏️ تعديل الفاتورة",
  merge: "🔗 دمج في فاتورة واحدة",
};

// اسم الجدول (الاختبارات بس بتغيّره عشان متلمسش الجدول الحقيقي) - the table name (only tests change it, to keep off the real one)
export const EDITS_TABLE = /^[a-z_]{3,40}$/.test(process.env.INVOICE_EDITS_TABLE ?? "") ? process.env.INVOICE_EDITS_TABLE! : "invoice_edits";
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
export const editStoreAvailable = () => basketDatabaseUrl() !== null;
export async function editsDb(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      await sql.query(`CREATE TABLE IF NOT EXISTS ${EDITS_TABLE} (
        id bigserial PRIMARY KEY,
        key text NOT NULL UNIQUE,
        invoice text NOT NULL,
        invoice_date date,
        rep_id text NOT NULL DEFAULT '',
        rep_name text NOT NULL DEFAULT '',
        customer text NOT NULL DEFAULT '',
        customer_name text NOT NULL DEFAULT '',
        kind text NOT NULL,
        amount numeric NOT NULL DEFAULT 0,
        summary text NOT NULL DEFAULT '',
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        before_totals jsonb,
        after_totals jsonb,
        docs jsonb NOT NULL DEFAULT '[]'::jsonb,
        status text NOT NULL DEFAULT 'posting',
        error text,
        created_by text NOT NULL DEFAULT '',
        by_role text NOT NULL DEFAULT 'admin',
        created_at timestamptz NOT NULL DEFAULT now(),
        done_at timestamptz,
        seen_at timestamptz,
        seen_by text,
        locked_until timestamptz
      )`);
      await sql.query(`CREATE INDEX IF NOT EXISTS ${EDITS_TABLE}_invoice ON ${EDITS_TABLE} (invoice)`);
      await sql.query(`CREATE INDEX IF NOT EXISTS ${EDITS_TABLE}_created ON ${EDITS_TABLE} (created_at DESC)`);
      // تعديل واحد بس بيتسجل في نفس الوقت لكل فاتورة - one edit posting at a time per invoice
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${EDITS_TABLE}_one_posting ON ${EDITS_TABLE} (invoice) WHERE status = 'posting'`);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  await ready;
  return client;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
const docUrl = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};
export const toEdit = (r: Record<string, unknown>): EditRow => ({
  id: Number(r.id),
  key: str(r.key),
  invoice: str(r.invoice),
  invoiceDate: r.invoice_date ? new Date(String(r.invoice_date)).toISOString().slice(0, 10) : null,
  repId: str(r.rep_id),
  repName: str(r.rep_name),
  customer: str(r.customer),
  customerName: str(r.customer_name),
  kind: str(r.kind) as EditKind,
  amount: r2(num(r.amount)),
  summary: str(r.summary),
  details: (r.details as EditDetails) ?? {},
  before: (r.before_totals as EditTotals) ?? null,
  after: (r.after_totals as EditTotals) ?? null,
  docs: ((r.docs as { doctype: string; name: string }[]) ?? []).map((d) => ({ ...d, url: docUrl(d.doctype, d.name) })),
  status: str(r.status) as InvoiceEdit["status"],
  error: r.error ? str(r.error) : null,
  by: str(r.created_by),
  byRole: str(r.by_role) === "rep" ? "rep" : "admin",
  at: iso(r.done_at || r.created_at)!,
  seenAt: iso(r.seen_at),
  seenBy: r.seen_by ? str(r.seen_by) : null,
});
// من غير المفتاح والطلب الداخلي - without the key and the internal request
export const publicEdit = (r: EditRow): InvoiceEdit => {
  const e: Partial<EditRow> = { ...r, details: { ...r.details } };
  delete e.key;
  delete e.details!.request;
  return e as InvoiceEdit;
};

export async function editsOfInvoices(invoices: string[]): Promise<Map<string, EditRow[]>> {
  const out = new Map<string, EditRow[]>();
  if (!invoices.length) return out;
  const sql = await editsDb();
  if (!sql) return out;
  const rows = (await sql.query(`SELECT * FROM ${EDITS_TABLE} WHERE invoice = ANY($1::text[]) ORDER BY id`, [invoices])) as Record<string, unknown>[];
  const list = rows.map(toEdit);
  // 🔎 تعديل كل مستنداته اتلغت / اتمسحت في ERPNext = مبيتحسبش (ولا بيطبق) - an edit whose documents are all gone doesn't count
  const done = list.filter((e) => e.status === "done" && e.docs.length);
  if (done.length) {
    const { docStates, isGone } = await import("./erp-alive");
    const byType = new Map<string, string[]>();
    for (const d of done.flatMap((e) => e.docs)) byType.set(d.doctype, [...(byType.get(d.doctype) ?? []), d.name]);
    const states = new Map<string, ReturnType<typeof isGone>>();
    for (const [doctype, names] of Array.from(byType)) (await docStates(doctype, names)).forEach((v, k) => states.set(`${doctype}|${k}`, isGone(v)));
    for (const e of done) if (e.docs.every((d) => states.get(`${d.doctype}|${d.name}`))) Object.assign(e, { status: "failed", error: "🚫 اتلغت في ERPNext" });
  }
  for (const r of list) out.set(r.invoice, [...(out.get(r.invoice) ?? []), r]);
  return out;
}

// آخر التعديلات (الأحدث الأول): اللي لسه متشافتش كلها + آخر اللي اتشافت - the latest: every unseen + the latest seen
export async function listEdits(days = 14): Promise<InvoiceEdit[] | null> {
  const sql = await editsDb();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT * FROM ${EDITS_TABLE} WHERE seen_at IS NULL OR created_at > now() - ($1::int * interval '1 day') ORDER BY created_at DESC LIMIT 300`,
    [days]
  )) as Record<string, unknown>[];
  return rows.map((r) => publicEdit(toEdit(r)));
}
export async function markEditsSeen(ids: number[] | null, by: string): Promise<number> {
  const sql = await editsDb();
  if (!sql) return 0;
  const rows = (await (ids === null
    ? sql.query(`UPDATE ${EDITS_TABLE} SET seen_at = now(), seen_by = $1 WHERE seen_at IS NULL AND status <> 'posting' RETURNING id`, [by])
    : sql.query(`UPDATE ${EDITS_TABLE} SET seen_at = now(), seen_by = $2 WHERE seen_at IS NULL AND id = ANY($1::bigint[]) RETURNING id`, [ids, by]))) as unknown[];
  return rows.length;
}

// فرق الخصم (القيود) لفواتير تاريخها في الفترة، لكل مندوب - the discount JEs' delta for invoices dated in a range, per rep
export async function discountDeltasBetween(from: string, to: string): Promise<{ byRep: Map<string, number>; total: number }> {
  const byRep = new Map<string, number>();
  const sql = await editsDb().catch(() => null);
  if (!sql) return { byRep, total: 0 };
  const rows = (await sql.query(
    `SELECT rep_id, amount, docs FROM ${EDITS_TABLE} WHERE kind = 'discount' AND status = 'done' AND invoice_date >= $1 AND invoice_date <= $2`,
    [from, to]
  )) as { rep_id: string; amount: string; docs: { name: string }[] | null }[];
  // 🚫 قيد الخصم اتلغى في ERPNext = مبيتحسبش - the discount JE was cancelled in ERPNext = not counted
  const { docStates, isGone } = await import("./erp-alive");
  const states = await docStates("Journal Entry", rows.flatMap((r) => (r.docs ?? []).map((d) => d.name)));
  let total = 0;
  for (const r of rows) {
    if (r.docs?.length && r.docs.every((d) => isGone(states.get(d.name)))) continue;
    byRep.set(r.rep_id, r2((byRep.get(r.rep_id) ?? 0) + num(r.amount)));
    total += num(r.amount);
  }
  return { byRep, total: r2(total) };
}

// ===== الأثر على الأرقام - the effect on the numbers =====
export interface InvoiceAdjustment {
  edited: boolean;
  discountDelta: number; // + خصم زاد - more discount
  unallocated: number; // خصم بقى رصيد للعميل - discount that became a customer credit
  returnsTotal: number; // ≤ 0
  returnsDiscount: number; // ≤ 0
  returnsSelfOutstanding: number; // ≤ 0: مرتجع شايل رصيده لوحده (الفاتورة كانت مدفوعة) - a return holding its own credit
  returnItems: { code: string; qty: number; stockQty: number; uom?: string }[]; // qty > 0 = اترجع - returned
  returnNames: string[];
  toCredit: { line: string; amount: number }[]; // مدفوع ← آجل - paid → credit
}
const emptyAdj = (): InvoiceAdjustment => ({ edited: false, discountDelta: 0, unallocated: 0, returnsTotal: 0, returnsDiscount: 0, returnsSelfOutstanding: 0, returnItems: [], returnNames: [], toCredit: [] });

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
// المرتجعات المعتمدة على فواتير (من ERPNext) + التعديلات (من Neon) - submitted returns against invoices (ERPNext) + edits (Neon)
export async function adjustments(invoices: string[], known?: Map<string, EditRow[]>): Promise<Map<string, InvoiceAdjustment>> {
  const out = new Map<string, InvoiceAdjustment>();
  if (!invoices.length) return out;
  const SI = "`tabSales Invoice Item`";
  const [edits, rets, retItems] = await Promise.all([
    known ? Promise.resolve(known) : editsOfInvoices(invoices).catch(() => new Map<string, EditRow[]>()),
    list<{ name: string; return_against: string; grand_total: number; rounded_total: number; discount_amount: number; outstanding_amount: number; update_outstanding_for_self: number }>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "in", invoices]],
      fields: ["name", "return_against", "grand_total", "rounded_total", "discount_amount", "outstanding_amount", "update_outstanding_for_self"],
    }),
    list<{ against: string; item_code: string; qty: number; stock_qty: number; uom: string | null }>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "in", invoices]],
      fields: ["return_against as against", `${SI}.item_code as item_code`, `sum(${SI}.qty) as qty`, `sum(${SI}.stock_qty) as stock_qty`, `${SI}.uom as uom`],
      group_by: `return_against, ${SI}.item_code, ${SI}.uom`,
    }),
  ]);
  const get = (name: string) => {
    let a = out.get(name);
    if (!a) out.set(name, (a = emptyAdj()));
    return a;
  };
  for (const r of rets) {
    const a = get(r.return_against);
    a.edited = true;
    a.returnNames.push(r.name);
    a.returnsTotal = r2(a.returnsTotal + (num(r.rounded_total) || num(r.grand_total)));
    a.returnsDiscount = r2(a.returnsDiscount + num(r.discount_amount));
    if (Number(r.update_outstanding_for_self) === 1) a.returnsSelfOutstanding = r2(a.returnsSelfOutstanding + num(r.outstanding_amount));
  }
  for (const r of retItems) get(r.against).returnItems.push({ code: r.item_code, qty: -num(r.qty), stockQty: -num(r.stock_qty), ...(r.uom ? { uom: r.uom } : {}) });
  edits.forEach((rows, name) => {
    for (const e of rows) {
      if (e.status !== "done") continue;
      const a = get(name);
      a.edited = true;
      if (e.kind === "discount") {
        a.discountDelta = r2(a.discountDelta + e.amount);
        a.unallocated = r2(a.unallocated + num(e.details.unallocated));
      }
      if (e.kind === "to_credit" && e.details.line) a.toCredit.push({ line: e.details.line, amount: e.amount });
    }
  });
  return out;
}

// مدفوع ← آجل: السطر بيقل بالمبلغ (السطر ممكن يختفي) - paid → credit: the line shrinks by the amount (may vanish)
export function applyToCredit<T extends { id: string; amount: number }>(lines: T[], adj: InvoiceAdjustment | undefined): T[] {
  if (!adj?.toCredit.length) return lines;
  const out = lines.map((l) => ({ ...l }));
  for (const c of adj.toCredit) {
    const l = out.find((x) => x.id === c.line);
    if (l) l.amount = r2(l.amount - c.amount);
  }
  return out.filter((l) => Math.abs(l.amount) > 0.004);
}
// الباقي بعد التعديلات: الباقي في ERPNext + المرتجع اللي شايل رصيده − الخصم اللي بقى رصيد (بالسالب = رصيد للعميل)
// The remaining after edits: ERPNext's outstanding + returns holding their own credit − discount turned credit (< 0 = credit)
export const remainingAfter = (outstanding: number, adj: InvoiceAdjustment | undefined) => r2(outstanding + (adj?.returnsSelfOutstanding ?? 0) - (adj?.unallocated ?? 0));
export const totalAfter = (total: number, adj: InvoiceAdjustment | undefined) => r2(total + (adj?.returnsTotal ?? 0) - (adj?.discountDelta ?? 0));
