// ✏️ تعديل فاتورة متسجلة من غير موافقة ومن غير إلغاء: كل تعديل = مستند تصحيح جديد جنب الفاتورة، والفاتورة نفسها عمرها ما بتتلمس.
//   🏷️ الخصم ↑ X: قيد (مدين الخصم المسموح به / دائن العميل على الفاتورة دي — اللي يزيد عن الباقي رصيد للعميل)
//   💵 فاتورة مدفوعة: النقدي بيقل بنفس المبلغ في نفس الخطوة (lib/cash-cut.ts)؛ المحفظة / اللي اتورّد = رصيد للعميل
//      a paid invoice: its cash goes down by the same amount in the same step; wallet / deposited money = a credit
//   🏷️ الخصم ↓ X: القيد العكسي (مدين العميل على الفاتورة / دائن الخصم المسموح به) — بيبقى آجل على الفاتورة
//   ↩️ مرتجع: Sales Invoice is_return على الأصلية، نفس مخزن العربية ونفس الأسعار، update_stock (اللي اتدفع زيادة = رصيد للعميل)
//   💳 نقدي ↔ محفظة ↔ انستاباي: Internal Transfer (منطق تغيير طريقة الدفع الموجود)
//   📒 مدفوع ← آجل: قيد (مدين العميل على الفاتورة / دائن الحساب اللي استلم)
//   💵 آجل ← مدفوع: Payment Entry Receive على الفاتورة دي بس
// المندوب: فواتيره هو لحد editDays بعد التاريخ. الدخول الرئيسي: أي فاتورة. السيرفر بيحسب كل حاجة، مفتاح لكل تعديل، ومعاينة
// قبل ← بعد (الإجمالي، الخصم، المدفوع، الباقي)، وكل تعديل بيتسجل في invoice_edits (سجل «✏️ التعديلات»)
// Editing a saved invoice without approval and without cancelling: every edit = a NEW correcting document next to the
// invoice; the invoice itself is never touched (see the list above). A rep edits his own invoices up to editDays after their
// date; the main login any invoice. The server computes everything, one key per edit, a before → after preview, and every
// edit is logged in invoice_edits (the «✏️ التعديلات» log)
import { dashboardConfig } from "@/config/dashboard.config";
import { erpEditJournal, erpOutcomeUnknown, erpPost, erpPostAs, erpReturnInvoice, ErpUnavailableError, salesErpAuth } from "./erp";
import { correctionDay } from "./correction-days";
import { healMoves } from "./date-move";
import { FACTORY, isFactory, RepConfig } from "./rep-auth";
import { assertNotMainTreasury, erpReasonAr, forgetRepLists, paymentForInvoice, payTargets, RepError } from "./rep-sales";
import { allowedAccounts, changePayment, invoicePayments, lineText, planChange, type InvoicePayments } from "./invoice-payments";
import { EDITS_TABLE, editsDb, KIND_TEXT, publicEdit, toEdit, type EditDetails, type EditDoc, type EditKind, type EditRow, type EditTotals, type InvoiceEdit } from "./invoice-edit-store";
import { packetsOf, productOfItem } from "./sales";
import { bagsPer, isBagKey, lineKeyOf, plainKey, round6 } from "./retail";
import { cutText, planCashCuts, withCashCuts, type CashCut } from "./cash-cut";

const app = dashboardConfig.sales.repApp;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const KEY = /^[A-Za-z0-9-]{8,80}$/;
const KINDS: EditKind[] = ["discount", "return", "method", "to_credit", "to_paid"];
export const discountAccount = () => (app as { discountAccount?: string }).discountAccount ?? "5244 - خصم مسموح به - AC";
const marker = (id: number) => `[inv-edit:${String(id).padStart(6, "0")}]`;
const editKey = (id: number) => `edit-${String(id).padStart(6, "0")}`;

export type Actor = { rep?: RepConfig; by: string };
export type EditRequest = {
  kind?: unknown;
  invoice?: unknown;
  key?: unknown;
  discount?: unknown; // الخصم الجديد كله (مش الفرق) - the new whole discount (not the delta)
  items?: unknown; // [{ code, qty }] المرتجع - the return
  line?: unknown;
  amount?: unknown;
  to?: unknown;
  target?: unknown;
  source?: unknown;
};
export interface EditPlan {
  kind: EditKind;
  invoice: string;
  amount: number;
  summary: string;
  docs: string[]; // اللي هيتسجل في ERPNext بالكلام - what will be posted, in words
  before: EditTotals;
  after: EditTotals;
  details: EditDetails;
  warnings: string[];
}

const totalsOf = (d: InvoicePayments): EditTotals => ({ total: d.total, discount: d.discount, paid: d.paid, remaining: d.remaining });

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// ===== المعاينة (نفس الحساب اللي هيتسجل) - the preview (the very computation that will be posted) =====
export async function planEdit(body: EditRequest, actor: Actor): Promise<{ plan: EditPlan; data: InvoicePayments }> {
  const kind = body.kind as EditKind;
  if (!KINDS.includes(kind)) throw new RepError("نوع التعديل غلط");
  const invoice = str(body.invoice);
  const data = await invoicePayments(invoice, actor.rep ? { rep: actor.rep } : {});
  if (!data.editable.ok) throw new RepError(data.editable.reason ?? "مينفعش تتعدل", 403);
  if (!data.rep) throw new RepError("الفاتورة مش من عربية مندوب ولا من المصنع");
  const before = totalsOf(data);
  const warnings: string[] = [];

  if (kind === "discount") {
    const next = r2(num(body.discount));
    if (!Number.isFinite(Number(body.discount)) || next < 0) throw new RepError("الخصم مينفعش يبقى أقل من صفر");
    // الحد: إجمالي الأصناف بعد المرتجع - the cap: the items' total after returns
    if (next > data.subtotal + 0.004) throw new RepError(`الخصم مينفعش يزيد عن إجمالي الفاتورة (${fmt(data.subtotal)} ج.م)`);
    const delta = r2(next - data.discount);
    if (Math.abs(delta) < 0.01) throw new RepError("ده نفس الخصم الحالي");
    const up = delta > 0;
    const x = Math.abs(delta);
    const onInvoice = up ? r2(Math.min(x, Math.max(0, data.outstanding))) : x;
    const unallocated = up ? r2(x - onInvoice) : 0;
    const cash = await planCashCuts(invoice, data.lines, unallocated);
    const cut = cutOf(cash);
    const kept = r2(unallocated - cut);
    if (kept > 0) warnings.push(keptText(kept));
    if (!up && before.remaining <= 0.004) warnings.push(`الفاتورة كانت مدفوعة كلها — ${fmt(x)} ج.م هيبقوا آجل على الفاتورة`);
    return {
      data,
      plan: {
        kind,
        invoice,
        amount: delta,
        summary: `${KIND_TEXT.discount}: ${fmt(data.discount)} ← ${fmt(next)} (${up ? "+" : "−"}${fmt(x)})`,
        docs: [
          `Journal Entry واحد (معتمد): ${up ? "مدين" : "دائن"} «${discountAccount()}» ${fmt(x)}`,
          up
            ? `دائن العميل «${data.customer}» ${fmt(onInvoice + cut)} على الفاتورة ${invoice}${kept > 0 ? ` + ${fmt(kept)} رصيد للعميل (من غير فاتورة)` : ""}`
            : `مدين العميل «${data.customer}» ${fmt(x)} على الفاتورة ${invoice}`,
          ...cash.map(cutText),
        ],
        before,
        after: { total: r2(before.total - delta), discount: next, paid: r2(before.paid - cut), remaining: r2(before.remaining - delta + cut) },
        details: { unallocated: kept, to: String(next), ...(cash.length ? { cash } : {}) },
        warnings,
      },
    };
  }

  if (kind === "return") {
    const want = (Array.isArray(body.items) ? (body.items as { code?: unknown; qty?: unknown }[]) : [])
      .map((i) => ({ code: str(i.code), qty: round6(num(i.qty)) }))
      .filter((i) => i.code && i.qty > 0);
    if (!want.length) throw new RepError("اختار الأصناف اللي هترجع وكميتها");
    const lines: NonNullable<EditDetails["items"]> = [];
    for (const w of want) {
      const rows = data.items.filter((i) => i.code === w.code);
      const left = round6(rows.reduce((s, i) => s + i.qty - i.returned, 0));
      if (!rows.length) throw new RepError(`الصنف ${w.code} مش في الفاتورة`);
      if (w.qty > left + 0.0001) throw new RepError(`«${rows[0].name}»: الباقي اللي ممكن يترجع ${left} بس`);
      lines.push({ code: w.code, name: rows[0].name, qty: w.qty, rate: rows[0].rate });
    }
    // نفس خصم الفاتورة الأصلي كنسبة (المرتجع بيرجع بنفس السعر بعد الخصم) - the original invoice discount as a percentage
    const pct = discountPct(data);
    const gross = r2(lines.reduce((s, l) => s + l.qty * l.rate, 0));
    const value = r2(gross * (1 - pct / 100));
    const products = productOfItem();
    const packets = r2(lines.reduce((s, l) => s + (products.has(plainKey(l.code)) ? packetsOf(plainKey(l.code), l.qty / (isBagKey(l.code) ? bagsPer(plainKey(l.code)) ?? 1 : 1)) : 0), 0));
    const self = value > Math.max(0, data.outstanding) + 0.01;
    const over = self ? r2(value - Math.max(0, data.outstanding)) : 0;
    const cash = await planCashCuts(invoice, data.lines, over);
    const cut = cutOf(cash);
    const kept = r2(over - cut);
    if (kept > 0.009) warnings.push(keptText(kept));
    return {
      data,
      plan: {
        kind,
        invoice,
        amount: value,
        summary: `${KIND_TEXT.return}: ${lines.map((l) => `${l.name} × ${l.qty}`).join("، ")} = ${fmt(value)}`,
        docs: [
          `Sales Invoice مرتجع (Credit Note، معتمد) على ${invoice} — نفس مخزن العربية «${[...dashboardConfig.sales.reps, FACTORY].find((r) => r.id === data.rep!.id)?.warehouse ?? data.rep.name}» ونفس الأسعار${pct > 0 ? ` وخصم ${r2(pct)}%` : ""}، والبضاعة بترجع العربية`,
          kept > 0.009 ? "المرتجع شايل رصيده لوحده (رصيد للعميل)" : `بيقلل الباقي على ${invoice}`,
          ...cash.map(cutText),
        ],
        before,
        after: { total: r2(before.total - value), discount: r2(before.discount - r2(gross - value)), paid: r2(before.paid - cut), remaining: r2(before.remaining - value + cut) },
        details: { items: lines, packets, ...(cash.length ? { cash } : {}) },
        warnings,
      },
    };
  }

  if (kind === "method") {
    const p = await planChange(body, actor.rep ? { rep: actor.rep } : {});
    return {
      data,
      plan: {
        kind,
        invoice,
        amount: p.amount,
        summary: `${KIND_TEXT.method}: ${lineText(p.line)} ← ${p.to.label} (${fmt(p.amount)})`,
        docs: [`Payment Entry واحد Internal Transfer (معتمد): من «${p.from.account}» إلى «${p.to.account}» ${fmt(p.amount)}`],
        before,
        after: before,
        details: { line: p.line.id, from: lineText(p.line), to: p.to.label },
        warnings,
      },
    };
  }

  if (kind === "to_credit") {
    const line = data.lines.find((l) => l.id === str(body.line));
    if (!line) throw new RepError("سطر الدفع ده مش موجود (يمكن اتغير) — افتح الفاتورة تاني", 409);
    if (!line.changeable || !line.account) throw new RepError("السطر ده مينفعش يتغير من هنا");
    const amount = r2(num(body.amount));
    if (!(amount > 0) || amount > line.amount + 0.004) throw new RepError(`اكتب مبلغ من 1 لحد ${fmt(line.amount)}`);
    const from = await creditSource(data, line, body.source, actor);
    return {
      data,
      plan: {
        kind,
        invoice,
        amount,
        summary: `${KIND_TEXT.to_credit}: ${lineText(line)} ${fmt(amount)}`,
        docs: [`Journal Entry واحد (معتمد): مدين العميل «${data.customer}» ${fmt(amount)} على ${invoice} / دائن «${from.account}» (الفلوس ما وصلتش)`],
        before,
        after: { total: before.total, discount: before.discount, paid: r2(before.paid - amount), remaining: r2(before.remaining + amount) },
        details: { line: line.id, from: `${lineText(line)}${from.account !== line.account ? ` (من ${from.label})` : ""}`, to: "آجل", request: { account: from.account } },
        warnings,
      },
    };
  }

  // to_paid: دفعة على الفاتورة دي بس - a payment against this invoice only
  const amount = r2(num(body.amount));
  const due = r2(Math.max(0, data.remaining));
  if (!(due > 0)) throw new RepError("مفيش آجل على الفاتورة دي");
  if (!(amount > 0) || amount > due + 0.004) throw new RepError(`اكتب مبلغ من 1 لحد ${fmt(due)}`);
  const to = data.targets.find((t) => t.kind === body.to && t.id === str(body.target));
  if (!to) throw new RepError("اختار الفلوس دخلت فين");
  return {
    data,
    plan: {
      kind: "to_paid",
      invoice,
      amount,
      summary: `${KIND_TEXT.to_paid}: ${fmt(amount)} ← ${to.label}`,
      docs: [`Payment Entry استلام (معتمد) من «${data.customer}» ${fmt(amount)} على الفاتورة ${invoice} بس، في «${to.account}»`],
      before,
      after: { total: before.total, discount: before.discount, paid: r2(before.paid + amount), remaining: r2(before.remaining - amount) },
      details: { to: to.label },
      warnings,
    },
  };
}

const cutOf = (cash: CashCut[]) => r2(cash.reduce((t, c) => t + c.before - c.after, 0));
const keptText = (n: number) => `⚠️ ${fmt(n)} ج.م هيفضلوا رصيد للعميل: مدفوعين بمحفظة / تحصيل أو النقدي اتورّد خلاص — بلّغ الإدارة`;

// المستند المتجهز من ERPNext من غير الأسامي المؤقتة - ERPNext's mapped doc without its temporary names
const clean = (d: Record<string, unknown>) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) if (!k.startsWith("__") && !["name", "creation", "modified", "modified_by", "owner", "parent"].includes(k)) out[k] = v;
  return out;
};

// خصم الفاتورة الأصلي كنسبة من الأصناف - the original invoice discount as a share of the items
function discountPct(d: InvoicePayments): number {
  const gross = d.items.reduce((s, i) => s + i.qty * i.rate, 0);
  return gross > 0 ? Math.min(100, Math.max(0, (d.original.discount / gross) * 100)) : 0;
}

// مدفوع ← آجل: الفلوس تتشال منين (المندوب: من السطر بس، ومش بعد التصفير) - where the money is taken from
async function creditSource(data: InvoicePayments, line: InvoicePayments["lines"][number], source: unknown, actor: Actor): Promise<{ account: string; label: string }> {
  if (line.settled) {
    if (actor.rep) throw new RepError("النقدي ده اتصفّى للخزينة الرئيسية خلاص — التعديل من الإدارة", 409);
    if (source !== "line" && source !== "main") throw new RepError("نقدية المندوب اتصفّت للخزينة الرئيسية بعد الدفعة دي — اختار الفلوس تتشال منين", 409);
    if (source === "main") {
      if (!data.main.account) throw new RepError("حساب الخزينة الرئيسية مش متظبط");
      return { account: data.main.account, label: data.main.label };
    }
  }
  return { account: line.account!, label: line.target ?? line.accountLabel };
}

// ===== التنفيذ - posting =====
async function byKey(key: string): Promise<EditRow | null> {
  const sql = await editsDb();
  if (!sql) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  const rows = (await sql.query(`SELECT * FROM ${EDITS_TABLE} WHERE key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toEdit(rows[0]) : null;
}

// المستند اتعمل قبل كده؟ (إعادة بعد ما ERPNext مردش) - was the document already made? (a retry after no answer)
async function findDoc(row: EditRow): Promise<EditDoc[] | null> {
  const m = marker(row.id);
  if (row.kind === "discount" || row.kind === "to_credit") {
    const je = await list<{ name: string }>({ doctype: "Journal Entry", filters: [["cheque_no", "=", editKey(row.id)], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
    return je[0] ? [{ doctype: "Journal Entry", name: je[0].name, url: null }] : null;
  }
  if (row.kind === "return") {
    const si = await list<{ name: string }>({ doctype: "Sales Invoice", filters: [["remarks", "like", `%${m}%`], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
    return si[0] ? [{ doctype: "Sales Invoice", name: si[0].name, url: null }] : null;
  }
  if (row.kind === "to_paid") {
    const pe = await list<{ name: string }>({ doctype: "Payment Entry", filters: [["remarks", "like", `%${m}%`], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
    return pe[0] ? [{ doctype: "Payment Entry", name: pe[0].name, url: null }] : null;
  }
  return null; // method: changePayment نفسه بيدوّر بالمفتاح - changePayment looks its key up itself
}

async function post(row: EditRow, actor: Actor): Promise<EditDoc[]> {
  const found = await findDoc(row);
  if (found) return found;
  const req = (row.details.request ?? {}) as EditRequest & { account?: string };
  const first = await planEdit(req, actor);
  const cash = first.plan.details.cash ?? [];
  if (!cash.length) return postDoc(row, actor, req, first);
  // 💵 النقدي بيقل الأول، وبعده الخصم / المرتجع بينزل كله على الفاتورة (المعاينة بتتحسب تاني) - the cash goes down first, then the
  // discount / return lands wholly on the invoice (the plan is computed again)
  return withCashCuts(row.invoice, cash, first.plan.summary, (e) => erpOutcomeUnknown(e) || e instanceof ErpUnavailableError, async () => {
    const again = await planEdit(req, actor);
    if (again.plan.details.cash?.length) throw new RepError("الدفعات اتغيرت دلوقتي — افتح الفاتورة تاني", 409);
    return postDoc(row, actor, req, again);
  });
}
async function postDoc(row: EditRow, actor: Actor, req: EditRequest & { account?: string }, { plan, data }: Awaited<ReturnType<typeof planEdit>>): Promise<EditDoc[]> {
  const rep = [...dashboardConfig.sales.reps, FACTORY].find((r) => r.id === data.rep!.id)!;
  const who = actor.rep ? `المندوب ${actor.rep.name}` : "الإدارة";
  const remarks = `تعديل فاتورة ${row.invoice} (${who}): ${plan.summary} ${marker(row.id)}`;
  // 📅 كل مستند تصحيح بتاريخ يوم الفاتورة (نفس الشهر) - every correction document on the invoice's day (same month)
  const today = correctionDay(data.date);
  if (plan.kind === "method") {
    const { change } = await changePayment({ ...req, key: row.key }, actor.by, actor.rep ? { rep: actor.rep } : {});
    if (change.status !== "done" || !change.pe) throw new RepError(change.error ?? "التحويل ما اتعملش", 502);
    return [{ doctype: "Payment Entry", name: change.pe, url: null }];
  }
  if (plan.kind === "discount" || plan.kind === "to_credit") {
    const inv = (await erpPost<{ message: Record<string, unknown> }>("/api/method/frappe.client.get", { doctype: "Sales Invoice", name: row.invoice })).message;
    const receivable = str(inv.debit_to);
    const cost = str(((inv.items as Record<string, unknown>[]) ?? [])[0]?.cost_center) || app.costCenter;
    const party = { party_type: "Customer", party: data.customerId, account: receivable, cost_center: cost, branch: app.branch };
    const linked = { ...party, reference_type: "Sales Invoice", reference_name: row.invoice };
    const x = Math.abs(plan.amount);
    let accounts: Record<string, unknown>[];
    if (plan.kind === "discount") {
      const disc = { account: discountAccount(), cost_center: cost, branch: app.branch };
      if (plan.amount > 0) {
        const unalloc = r2(num(plan.details.unallocated));
        const onInv = r2(x - unalloc);
        accounts = [
          { ...disc, debit_in_account_currency: x, credit_in_account_currency: 0 },
          ...(onInv > 0 ? [{ ...linked, credit_in_account_currency: onInv, debit_in_account_currency: 0 }] : []),
          ...(unalloc > 0 ? [{ ...party, credit_in_account_currency: unalloc, debit_in_account_currency: 0, is_advance: "Yes" }] : []),
        ];
      } else {
        accounts = [
          { ...linked, debit_in_account_currency: x, credit_in_account_currency: 0 },
          { ...disc, credit_in_account_currency: x, debit_in_account_currency: 0 },
        ];
      }
    } else {
      const source = str(req.account) || (await creditSource(data, data.lines.find((l) => l.id === str(req.line))!, req.source, actor)).account;
      accounts = [
        { ...linked, debit_in_account_currency: x, credit_in_account_currency: 0 },
        { account: source, cost_center: cost, branch: app.branch, credit_in_account_currency: x, debit_in_account_currency: 0 },
      ];
    }
    const allowed = [discountAccount(), ...(await allowedAccounts())];
    const name = await erpEditJournal(
      { invoice: row.invoice, customer: data.customerId, receivable, accounts: allowed },
      {
        doctype: "Journal Entry",
        voucher_type: "Journal Entry",
        company: app.company,
        posting_date: today,
        cheque_no: editKey(row.id),
        cheque_date: today,
        user_remark: remarks,
        accounts,
        docstatus: 1,
      }
    );
    return [{ doctype: "Journal Entry", name, url: null }];
  }
  if (plan.kind === "return") {
    if (!rep.warehouse) throw new RepError("مخزن العربية مش متظبط");
    const auth = salesErpAuth();
    const { message: doc } = await erpPostAs<{ message: Record<string, unknown> }>(auth, "/api/method/erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return", { source_name: row.invoice });
    const want = new Map((plan.details.items ?? []).map((i) => [i.code, i.qty]));
    const items: Record<string, unknown>[] = [];
    for (const it of (doc.items as Record<string, unknown>[]) ?? []) {
      const code = lineKeyOf(it.item_code, it.uom);
      const left = want.get(code) ?? 0;
      if (left <= 0) continue;
      const can = Math.abs(num(it.qty)); // اللي لسه ممكن يترجع من السطر ده - what this line can still return
      const take = round6(Math.min(left, can));
      if (take <= 0) continue;
      want.set(code, round6(left - take));
      const cf = num(it.conversion_factor) || 1;
      items.push({ ...it, qty: -take, stock_qty: -take * cf, warehouse: it.warehouse || rep.warehouse });
    }
    // 🪵 خشب وشكاير في فاتورة واحدة = مخزنين، والمرتجع مخزن واحد - wood and sacks on one invoice are two warehouses; a return holds one
    if (new Set(items.map((i) => i.warehouse)).size > 1) throw new RepError("الأصناف دي من مخزنين — اعمل مرتجع للخشب لوحده وللشكاير لوحدها");
    if (Array.from(want.values()).some((q) => q > 0.0000001)) throw new RepError("الكمية أكبر من اللي ممكن يترجع — افتح الفاتورة تاني", 409);
    // الخصم كنسبة (المرتجع الجزئي بياخد نصيبه بس) - the discount as a percentage (a partial return takes its share only)
    const pct = discountPct(data);
    const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());
    const ret: Record<string, unknown> = {
      ...clean(doc),
      items: items.map(clean),
      posting_date: today,
      posting_time: now,
      set_posting_time: 1,
      due_date: today,
      update_stock: 1,
      is_pos: 0,
      payments: [],
      additional_discount_percentage: r2(pct),
      discount_amount: 0,
      // الباقي على الأصلية بيقل، إلا لو المرتجع أكبر منه (يفضل رصيد على المرتجع نفسه) - reduces the original's remaining unless bigger
      update_outstanding_for_self: plan.amount > Math.max(0, data.outstanding) + 0.01 ? 1 : 0,
      remarks,
      docstatus: 1,
    };
    delete ret.amended_from;
    const name = await erpReturnInvoice(auth, { against: row.invoice, warehouse: isFactory(rep) ? str(items[0]?.warehouse) || rep.warehouse : rep.warehouse, customer: data.customerId }, ret);
    return [{ doctype: "Sales Invoice", name, url: null }];
  }
  // to_paid
  const t = await payTargets(isFactory(rep) ? FACTORY : rep);
  const opt = data.targets.find((o) => o.kind === req.to && o.id === str(req.target));
  const target = [t.cash, ...t.vodafone, ...t.instapay].find((x) => x.account === opt?.account && !x.problem);
  if (!opt || !target) throw new RepError("الحساب ده مش متاح دلوقتي");
  await assertNotMainTreasury(rep, target.account);
  const name = await paymentForInvoice(salesErpAuth(), { invoice: row.invoice, amount: plan.amount, target, ref: editKey(row.id), remarks, date: today });
  return [{ doctype: "Payment Entry", name, url: null }];
}

async function run(row: EditRow, actor: Actor): Promise<InvoiceEdit> {
  const sql = (await editsDb())!;
  try {
    const docs = await post(row, actor);
    const after = await invoicePayments(row.invoice).then((d) => ({ total: d.total, discount: d.discount, paid: d.paid, remaining: d.remaining })).catch(() => null);
    const rows = (await sql.query(
      `UPDATE ${EDITS_TABLE} SET status = 'done', docs = $2::jsonb, after_totals = $3::jsonb, error = NULL, done_at = now(), locked_until = NULL WHERE id = $1 RETURNING *`,
      [row.id, JSON.stringify(docs.map(({ doctype, name }) => ({ doctype, name }))), after ? JSON.stringify(after) : null]
    )) as Record<string, unknown>[];
    forgetCaches(row);
    return publicEdit(toEdit(rows[0]));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
    await sql.query(`UPDATE ${EDITS_TABLE} SET status = $2, error = $3, locked_until = NULL WHERE id = $1`, [row.id, unknown ? "posting" : "failed", message.slice(0, 500)]);
    if (error instanceof RepError) throw error;
    throw new RepError(unknown ? "ERPNext مردش — اضغط تأكيد تاني (مش هيتعمل مرتين)" : `التعديل ما اتعملش: ${erpReasonAr(message)}`, unknown ? 503 : 502);
  }
}
// الكاشات اللي بتعرض الأرقام القديمة - caches still showing the old numbers
function forgetCaches(row: EditRow) {
  forgetRepLists(row.repId);
}

export async function applyEdit(body: EditRequest, actor: Actor): Promise<{ edit: InvoiceEdit; payments: InvoicePayments }> {
  const key = str(body.key);
  if (!KEY.test(key)) throw new RepError("مفتاح غلط — افتح الفاتورة تاني");
  const sql = await editsDb();
  if (!sql) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  const view = (inv: string) => invoicePayments(inv, actor.rep ? { rep: actor.rep } : {});
  // نفس المفتاح = نفس التعديل (ضغطتين / إعادة) - the same key = the same edit (double click / retry)
  const existing = await byKey(key);
  if (existing) {
    if (actor.rep && existing.repId !== actor.rep.id) throw new RepError("مفتاح غلط", 403);
    if (existing.status === "failed") throw new RepError(`التعديل ده ما اتعملش: ${existing.error ?? ""}`, 409);
    if (existing.status === "done") return { edit: publicEdit(existing), payments: await view(existing.invoice) };
    const claimed = (await sql.query(
      `UPDATE ${EDITS_TABLE} SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'posting' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`,
      [existing.id]
    )) as Record<string, unknown>[];
    if (!claimed[0]) throw new RepError("بيتسجل دلوقتي — استنى ثواني وافتح الفاتورة تاني", 409);
    return { edit: await run(toEdit(claimed[0]), actor), payments: await view(existing.invoice) };
  }
  // ↩️ دفعة وقفت في النص من تعديل قبل كده بترجع الأول - a payment left half-way by an earlier edit is put back first
  if (body.kind === "discount" || body.kind === "return") await healMoves();
  const { plan, data } = await planEdit(body, actor);
  // الطلب بيتحفظ عشان الإعادة تعمل نفس المستند - the request is kept so a retry makes the same document
  const request: Record<string, unknown> = { kind: body.kind, invoice: plan.invoice, discount: body.discount, items: body.items, line: body.line, amount: body.amount, to: body.to, target: body.target, source: body.source, ...(plan.details.request ?? {}) };
  let rows: Record<string, unknown>[];
  try {
    rows = (await sql.query(
      `INSERT INTO ${EDITS_TABLE} (key, invoice, invoice_date, rep_id, rep_name, customer, customer_name, kind, amount, summary, details, before_totals, created_by, by_role, locked_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, now() + interval '60 seconds') ON CONFLICT (key) DO NOTHING RETURNING *`,
      [
        key, plan.invoice, data.date, data.rep!.id, data.rep!.name, data.customerId, data.customer, plan.kind, plan.amount, plan.summary,
        JSON.stringify({ ...plan.details, request }), JSON.stringify(plan.before), actor.by, actor.rep ? "rep" : "admin",
      ]
    )) as Record<string, unknown>[];
  } catch (e) {
    if (/_one_posting/.test(e instanceof Error ? e.message : "")) throw new RepError("فيه تعديل على الفاتورة دي لسه بيتسجل — استنى ثانية وافتحها تاني", 409);
    throw e;
  }
  if (!rows[0]) return applyEdit(body, actor); // ضغطة تانية سبقت - a second click won the insert
  const edit = await run(toEdit(rows[0]), actor);
  return { edit, payments: await view(plan.invoice) };
}
