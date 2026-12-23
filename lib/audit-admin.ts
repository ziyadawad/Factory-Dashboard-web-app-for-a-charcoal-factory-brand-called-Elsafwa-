// 🛡️ أدوات الأدمن في سجل العمليات: مسح سجلات الأبلكيشن (Neon بس) وإلغاء مستند معتمد في ERPNext (بعد معاينة + "تأكيد").
// المكان الوحيد في أبلكيشناتنا اللي بيلغي. مفيش مسح نهائي ولا amend في ERPNext أبدا، وكل حاجة بتتسجل في نفس السجل
// The admin tools of the operations log: delete app records (Neon only) and cancel a submitted ERPNext document (after a
// preview + typing "تأكيد"). The only place in our apps that cancels. Never a hard delete or an amend in ERPNext;
// everything is recorded in the same log
import { neon } from "@neondatabase/serverless";
import { basketDatabaseUrl } from "./customer-store";
import { erpAdminCancel, erpDocUrl, erpPost, TRANSACTION_DOCTYPES } from "./erp";
import { deleteTransfer } from "./rep-transfers";
import { opsDb, OPS_TABLE, type OpRow, type OpTarget } from "./ops-log";

export class AdminError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const sqlOf = () => {
  const url = basketDatabaseUrl();
  if (!url) throw new AdminError("مفيش قاعدة بيانات", 503);
  return neon(url);
};

// ===== 🗑️ مسح سجل من الأبلكيشن (Neon) - delete an app record (Neon) =====
// بيرجع وصف اللي اتمسح (للسجل) - returns a description of what was deleted (for the log)
export async function deleteAppRecord(target: OpTarget, actor: string): Promise<{ summary: string; snapshot: unknown }> {
  const sql = sqlOf();
  switch (target.kind) {
    case "order": {
      const rows = (await sql.query(`DELETE FROM order_requests WHERE code = $1 RETURNING *`, [target.code])) as Record<string, unknown>[];
      if (!rows.length) throw new AdminError("الطلب ده مش موجود (اتمسح قبل كده؟)", 404);
      return { summary: `مسح طلب العميل ${target.code} (${rows[0].name ?? ""})`, snapshot: rows[0] };
    }
    case "van_load": {
      // اللي اتعمله Stock Entry مش بيتمسح (الحركة في ERPNext) - one with a Stock Entry is never deleted (the move is in ERPNext)
      const rows = (await sql.query(`DELETE FROM van_load_requests WHERE id = $1 AND stock_entry IS NULL AND status NOT IN ('approved', 'approving') RETURNING *`, [target.id])) as Record<string, unknown>[];
      if (!rows.length) throw new AdminError("الطلب ده مش موجود، أو اتعمله Stock Entry (ده يتلغي من ERPNext بالإلغاء)", 409);
      return { summary: `مسح طلب تحميل / تفريغ #${target.id} (${rows[0].rep_name ?? ""})`, snapshot: rows[0] };
    }
    case "cancel_request": {
      const rows = (await sql.query(`DELETE FROM rep_cancel_requests WHERE invoice = $1 AND status <> 'approved' RETURNING *`, [target.invoice])) as Record<string, unknown>[];
      if (!rows.length) throw new AdminError("طلب الإلغاء ده مش موجود أو اتنفذ خلاص", 409);
      return { summary: `مسح طلب إلغاء الفاتورة ${target.invoice}`, snapshot: rows[0] };
    }
    case "transfer": {
      const rows = (await sql.query(`SELECT id FROM rep_transfers WHERE invoice = $1`, [target.invoice])) as Record<string, unknown>[];
      if (!rows.length) throw new AdminError("طلب التحويل ده مش موجود", 404);
      const done = await deleteTransfer(Number(rows[0].id), `${actor} (سجل العمليات)`);
      if (done === "not-found") throw new AdminError("طلب التحويل ده مش موجود", 404);
      if (done === "locked") throw new AdminError("طلب التحويل ده عليه دفعة / اتأكد — مش بيتمسح", 409);
      return { summary: `مسح طلب التحويل الآجل ${target.invoice}`, snapshot: done };
    }
  }
}

// مسح سطر من السجل نفسه (سطر مالوش سجل ولا مستند ERPNext) - delete a log line itself (one with no record and no ERPNext doc)
export async function deleteLogRow(row: OpRow): Promise<{ summary: string; snapshot: unknown }> {
  if (row.docs.length) throw new AdminError("السطر ده عليه مستند في ERPNext — الإلغاء من زرار الإلغاء", 409);
  if (row.action === "admin_cancel" || row.action === "admin_delete") throw new AdminError("سطور الأدمن نفسها مش بتتمسح", 409);
  const sql = await opsDb();
  if (!sql) throw new AdminError("مفيش قاعدة بيانات", 503);
  await sql.query(`DELETE FROM ${OPS_TABLE} WHERE id = $1`, [row.id]);
  return { summary: `مسح سطر من السجل #${row.id} (${row.action} — ${row.actor})`, snapshot: row };
}

// ===== 🛡️ إلغاء مستند معتمد في ERPNext: المعاينة - cancelling a submitted ERPNext document: the preview =====
type GlLine = { account: string; debit: number; credit: number; party: string | null };
type StockLine = { warehouse: string; item_code: string; actual_qty: number };
export interface CancelPreview {
  doctype: string;
  name: string;
  url: string;
  docstatus: number;
  title: string;
  date: string;
  amount: number | null;
  // اللي هيرجع: حركة الفلوس بالعكس، والمخزون بالعكس - what reverses: the money and the stock, reversed
  money: { account: string; debit: number; credit: number; party: string | null }[];
  stock: { warehouse: string; item: string; qty: number }[];
  // فواتير هترجع مش مدفوعة / هتتفك - invoices that become unpaid / unlinked
  invoices: { name: string; amount: number; url: string }[];
  // مستندات معتمدة مربوطة: لازم تتلغي الأول - linked submitted docs: must be cancelled first
  blockers: { doctype: string; name: string; url: string }[];
  warnings: string[];
  canCancel: boolean;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
async function getDoc(doctype: string, name: string): Promise<Record<string, unknown>> {
  const { message } = await erpPost<{ message: Record<string, unknown> }>("/api/method/frappe.client.get", { doctype, name });
  if (!message) throw new AdminError("المستند ده مش موجود في ERPNext", 404);
  return message;
}
async function list<T>(doctype: string, filters: unknown[], fields: string[], limit = 200): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: limit });
  return message ?? [];
}
function checkName(doctype: string, name: string) {
  if (!TRANSACTION_DOCTYPES.includes(doctype)) throw new AdminError(`الإلغاء لمستندات الحركة بس (${TRANSACTION_DOCTYPES.join("، ")})`);
  if (!/^[A-Za-z0-9-]{3,60}$/.test(name)) throw new AdminError("اسم مستند غلط");
}

export async function cancelPreview(doctype: string, name: string): Promise<CancelPreview> {
  checkName(doctype, name);
  const doc = await getDoc(doctype, name);
  const docstatus = num(doc.docstatus);
  const [gl, sle, linked] = await Promise.all([
    list<GlLine>("GL Entry", [["voucher_no", "=", name], ["is_cancelled", "=", 0]], ["account", "debit", "credit", "party"]),
    list<StockLine>("Stock Ledger Entry", [["voucher_no", "=", name], ["is_cancelled", "=", 0]], ["warehouse", "item_code", "actual_qty"]),
    erpPost<{ message: { docs?: Record<string, { name: string }[]> } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype, name })
      .then((r) => r.message?.docs ?? {})
      .catch(() => null),
  ]);
  const warnings: string[] = [];
  const blockers: CancelPreview["blockers"] = [];
  if (linked === null) warnings.push("⚠️ مش قادر أقرا المستندات المربوطة من ERPNext — ERPNext نفسه هيرفض الإلغاء لو فيه مستند مربوط معتمد");
  else
    for (const [dt, rows] of Object.entries(linked))
      for (const r of rows ?? []) if (!(dt === doctype && r.name === name)) blockers.push({ doctype: dt, name: r.name, url: erpDocUrl(dt, r.name) });
  // تجميع الفلوس والمخزون بالعكس - money and stock grouped, reversed
  const money = new Map<string, { account: string; debit: number; credit: number; party: string | null }>();
  for (const g of gl) {
    const key = `${g.account}|${g.party ?? ""}`;
    const m = money.get(key) ?? { account: g.account, debit: 0, credit: 0, party: g.party };
    // الإلغاء بيعكس: المدين يبقى دائن - the cancel reverses: debit becomes credit
    m.debit += num(g.credit);
    m.credit += num(g.debit);
    money.set(key, m);
  }
  const stock = new Map<string, { warehouse: string; item: string; qty: number }>();
  for (const s of sle) {
    const key = `${s.warehouse}|${s.item_code}`;
    const m = stock.get(key) ?? { warehouse: s.warehouse, item: s.item_code, qty: 0 };
    m.qty -= num(s.actual_qty);
    stock.set(key, m);
  }
  const invoices: CancelPreview["invoices"] = [];
  if (doctype === "Payment Entry")
    for (const r of (doc.references as Record<string, unknown>[] | undefined) ?? [])
      invoices.push({ name: String(r.reference_name), amount: num(r.allocated_amount), url: erpDocUrl(String(r.reference_doctype), String(r.reference_name)) });
  if (doctype === "Journal Entry")
    for (const r of (doc.accounts as Record<string, unknown>[] | undefined) ?? [])
      if (r.reference_name) invoices.push({ name: String(r.reference_name), amount: num(r.credit_in_account_currency) || num(r.debit_in_account_currency), url: erpDocUrl(String(r.reference_type), String(r.reference_name)) });
  if (doctype === "Sales Invoice") {
    warnings.push("💡 الأحسن تستخدم أدوات التصحيح الأول (تعديل خصم / مرتجع / تغيير طريقة الدفع / آجل): إلغاء فاتورة + amend بيكسر الروابط (زي ACC-SINV-2026-08366).");
    if (Number(doc.is_return) === 1 && doc.return_against) invoices.push({ name: String(doc.return_against), amount: num(doc.grand_total), url: erpDocUrl("Sales Invoice", String(doc.return_against)) });
  }
  if (docstatus !== 1) warnings.push(docstatus === 2 ? "المستند ده ملغي خلاص" : "المستند ده مسودة (مش معتمد) — مفيش حاجة تتلغي");
  if (blockers.length) warnings.push("🔗 فيه مستندات معتمدة مربوطة بيه: لازم تتلغي هي الأول (ERPNext هيرفض غير كده)");
  return {
    doctype,
    name,
    url: erpDocUrl(doctype, name),
    docstatus,
    title: String(doc.customer_name ?? doc.party_name ?? doc.customer ?? doc.party ?? doc.title ?? ""),
    date: String(doc.posting_date ?? ""),
    amount: doc.grand_total !== undefined ? num(doc.grand_total) : doc.paid_amount !== undefined ? num(doc.paid_amount) : doc.total_debit !== undefined ? num(doc.total_debit) : null,
    money: Array.from(money.values()),
    stock: Array.from(stock.values()).filter((s) => Math.abs(s.qty) > 1e-9),
    invoices,
    blockers,
    warnings,
    canCancel: docstatus === 1 && blockers.length === 0,
  };
}

// الإلغاء نفسه: بعد كتابة "تأكيد"، ومعاينة جديدة قبله على طول - the cancel itself: after typing "تأكيد", with a fresh preview right before
export async function adminCancel(doctype: string, name: string, confirm: unknown): Promise<CancelPreview> {
  if (typeof confirm !== "string" || confirm.trim() !== "تأكيد") throw new AdminError('اكتب "تأكيد" عشان تلغي');
  const preview = await cancelPreview(doctype, name);
  if (!preview.canCancel) throw new AdminError(preview.warnings.join(" — ") || "المستند ده مش بيتلغي", 409);
  await erpAdminCancel(doctype, name);
  const after = await getDoc(doctype, name);
  if (num(after.docstatus) !== 2) throw new AdminError("ERPNext مأكدش الإلغاء — افتح المستند وشوف", 502);
  return preview;
}
