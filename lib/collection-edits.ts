// 💵✏️ تعديل تحصيل متسجل من غير إلغاء: كل تعديل = مستند جديد جنب الدفعة، والدفعة نفسها عمرها ما بتتلمس
//   💳 تغيير طريقة الدفع (نقدي ↔ محفظة ↔ انستاباي، كله أو جزء): Internal Transfer من حساب الجزء للحساب الجديد
//   ✏️ تعديل المبلغ بالنقص: قيد (مدين العميل على فواتير الدفعة، الأحدث الأول / دائن الحساب اللي استلم)
//   ✏️ تعديل المبلغ بالزيادة: Payment Entry Receive جديد بالفرق على أقدم فواتير العميل
//   🏷️ خصم تسوية: قيد (مدين الخصم المسموح به / دائن العميل على أقدم فواتيره أو فاتورة مختارة) — مش أكتر من رصيد العميل
// كل تعديل بمفتاح (الإعادة عمرها ما بتعمل مستندين)، ومعاينة قبل ← بعد، وبيتسجل في invoice_edits (سجل «✏️ التعديلات»،
// invoice = رقم الإيصال). الإلغاء: من سجل العمليات بس (الأدمن)
// Editing a saved collection without cancelling: every edit = a NEW document next to the payment (see above); the payment
// itself is never touched. One key per edit (a retry never makes two documents), a before → after preview, and every edit is
// logged in invoice_edits (the «✏️ التعديلات» log, invoice = the receipt number). Cancelling: from the admin log only
import { dashboardConfig } from "@/config/dashboard.config";
import { erpEditJournal, erpOutcomeUnknown, erpPost, ErpUnavailableError, salesErpAuth } from "./erp";
import { FACTORY, RepConfig, repById } from "./rep-auth";
import {
  assertNotMainTreasury, collectionPayment, customerBalance, erpReasonAr, forgetRepLists, liveOne, openInvoicesOf, payTargets, peByMarker, receivableAccount, RepError,
} from "./rep-sales";
import { getCollection, updateCollectionAfterEdit, type CollectionMethod, type CollectionPart, type RepCollection } from "./rep-collections";
import { EDITS_TABLE, editsDb, editsOfInvoices, KIND_TEXT, publicEdit, toEdit, type EditRow, type EditTotals, type InvoiceEdit } from "./invoice-edit-store";
import { allowedAccounts } from "./invoice-payments";
import { discountAccount } from "./invoice-edits";
import { accountBalances, postTransfer, treasuryAccounts } from "./rep-treasury";
import type { RepPayTarget } from "./rep-types";
import { correctionDay } from "./correction-days";
import { cairoDateOf } from "./cairo-day";

const app = dashboardConfig.sales.repApp;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const KEY = /^[A-Za-z0-9-]{8,80}$/;
const id6 = (id: number) => String(id).padStart(6, "0");
const editKey = (id: number) => `edit-${id6(id)}`;
const METHOD: Record<CollectionMethod, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي" };
export type ColEditKind = "col_method" | "col_amount" | "col_discount";
const KINDS: ColEditKind[] = ["col_method", "col_amount", "col_discount"];

export type ColActor = { rep?: RepConfig; by: string };
export type ColEditRequest = {
  kind?: unknown;
  collection?: unknown; // id
  key?: unknown;
  part?: unknown; // رقم الجزء (طريقة / نقص) - the part index (method / lowering)
  amount?: unknown; // طريقة: المبلغ اللي هيتحول؛ مبلغ: المبلغ الجديد كله؛ خصم: الخصم - method: moved; amount: the new whole; discount: it
  to?: unknown; // cash | vodafone | instapay
  target?: unknown; // المحفظة - the wallet
  invoice?: unknown; // 🏷️ خصم على فاتورة مختارة (اختياري) - a discount on a chosen invoice (optional)
};
export interface ColEditPlan {
  kind: ColEditKind;
  collection: number;
  receiptNo: string;
  amount: number;
  summary: string;
  docs: string[];
  before: EditTotals;
  after: EditTotals;
  warnings: string[];
}
type Alloc = { invoice: string; amount: number };
type Plan = ColEditPlan & {
  c: RepCollection;
  rep: RepConfig;
  part?: number;
  target?: RepPayTarget & { method: CollectionMethod };
  alloc?: Alloc[]; // سطور العميل في القيد - the customer's JE lines
  rest?: number; // من غير فاتورة - unlinked
};

const postedOf = (c: RepCollection) => r2(c.parts.filter((p) => p.state === "posted").reduce((s, p) => s + p.amount, 0));

// 🏷️ خصم التسوية اللي اتعمل على إيصالات (من سجل التعديلات) - the settlement discount done on receipts (from the edit log)
export async function collectionEditsOf(receiptNos: string[]): Promise<Map<string, EditRow[]>> {
  if (!receiptNos.length) return new Map();
  return editsOfInvoices(receiptNos).catch(() => new Map<string, EditRow[]>());
}
export const discountDone = (rows: EditRow[] | undefined) => r2((rows ?? []).filter((e) => e.kind === "col_discount" && e.status === "done").reduce((s, e) => s + e.amount, 0));

async function targetFor(rep: RepConfig, to: unknown, target: unknown): Promise<RepPayTarget & { method: CollectionMethod }> {
  if (to !== "cash" && to !== "vodafone" && to !== "instapay") throw new RepError("اختار الطريقة الجديدة");
  const method: CollectionMethod = to;
  const t = await payTargets(rep);
  const found = method === "cash" ? t.cash : method === "instapay" ? t.instapay[0] : t.vodafone.find((w) => w.id === str(target));
  if (!found) throw new RepError(method === "vodafone" ? "اختار المحفظة" : "الحساب مش متاح");
  if (found.problem || !found.account) throw new RepError(`مينفعش على "${found.label}": ${found.problem ?? "من غير حساب"}`);
  return { ...found, method };
}
const labelOf = (t: RepPayTarget & { method: CollectionMethod }) => (t.method === "cash" ? METHOD.cash : `${METHOD[t.method]} — ${t.label}`);

// فواتير الدفعة (اللي اتوزعت عليها) - the invoices a Payment Entry was allocated to
async function peInvoices(pe: string | null): Promise<Alloc[]> {
  if (!pe) return [];
  try {
    const { message } = await erpPost<{ message: Record<string, unknown> }>("/api/method/frappe.client.get", { doctype: "Payment Entry", name: pe });
    if (message.payment_type !== "Receive") return [];
    return ((message.references as Record<string, unknown>[]) ?? [])
      .filter((r) => r.reference_doctype === "Sales Invoice" && num(r.allocated_amount) > 0)
      .map((r) => ({ invoice: str(r.reference_name), amount: r2(num(r.allocated_amount)) }));
  } catch {
    return [];
  }
}

// ===== المعاينة (نفس الحساب اللي هيتسجل) - the preview (the very computation that will be posted) =====
export async function planCollectionEdit(body: ColEditRequest, actor: ColActor): Promise<Plan> {
  const kind = body.kind as ColEditKind;
  if (!KINDS.includes(kind)) throw new RepError("نوع التعديل غلط");
  const id = Number(body.collection);
  if (!Number.isInteger(id) || id <= 0) throw new RepError("التحصيل مش موجود");
  const raw = await getCollection(id);
  if (!raw) throw new RepError("التحصيل مش موجود", 404);
  const c = await withTreasuryFixes(await liveOne(raw));
  // المندوب: خصم التسوية على تحصيله هو بس (مع التحصيل) - a rep: the settlement discount on his own collection only
  if (actor.rep && (kind !== "col_discount" || c.repId !== actor.rep.id)) throw new RepError("التعديل ده من الإدارة بس", 403);
  if (c.status === "posting") throw new RepError("التحصيل لسه بيتسجل — استنى ثواني", 409);
  const posted = postedOf(c);
  if (!(posted > 0)) throw new RepError("التحصيل ده ما اتسجلش في ERPNext — مفيش حاجة تتعدل");
  const rep = repById(c.repId) ?? (c.repId === FACTORY.id ? FACTORY : null);
  if (!rep) throw new RepError("المندوب بتاع التحصيل ده مش موجود في الإعدادات");
  const [balance, edits] = await Promise.all([customerBalance(c.customer), collectionEditsOf([c.receiptNo])]);
  const disc = discountDone(edits.get(c.receiptNo));
  const before: EditTotals = { total: posted, discount: disc, paid: posted, remaining: balance };
  const warnings: string[] = [];
  const base = { kind, collection: c.id, receiptNo: c.receiptNo, c, rep, before, warnings };

  if (kind === "col_method") {
    const part = Number(body.part);
    const p = c.parts[part];
    if (!p || p.state !== "posted" || !(p.amount > 0) || !p.account) throw new RepError("الجزء ده مش موجود (يمكن اتغير) — افتح التحصيل تاني", 409);
    const x = r2(num(body.amount));
    if (!(x > 0)) throw new RepError("اكتب المبلغ اللي هيتحول");
    if (x > p.amount + 0.004) throw new RepError(`المبلغ أكبر من الجزء (${fmt(p.amount)} ج.م)`);
    const to = await targetFor(rep, body.to, body.target);
    if (to.account === p.account) throw new RepError("الفلوس في الحساب ده أصلاً — اختار طريقة تانية");
    await assertNotMainTreasury(rep, to.account);
    const bal = (await accountBalances([p.account]).catch(() => new Map<string, number>())).get(p.account);
    if (typeof bal === "number" && bal < x - 0.004) warnings.push(`رصيد «${p.targetLabel}» دلوقتي ${fmt(bal)} ج.م بس (يمكن اتصفّى) — التحويل هيطلع منه برضه`);
    return {
      ...base,
      part,
      target: to,
      amount: x,
      summary: `${KIND_TEXT.col_method}: ${p.targetLabel} ${fmt(x)} ← ${labelOf(to)}`,
      docs: [`Payment Entry جديد (Internal Transfer، معتمد) ${fmt(x)} ج.م: من «${p.account}» إلى «${to.account}»`],
      after: before,
    };
  }

  if (kind === "col_amount") {
    const next = r2(num(body.amount));
    if (!(next > 0)) throw new RepError("المبلغ الجديد لازم يبقى أكبر من صفر (الإلغاء من سجل العمليات بس)");
    const delta = r2(next - posted);
    if (Math.abs(delta) < 0.01) throw new RepError("ده نفس المبلغ الحالي");
    if (delta < 0) {
      const d = -delta;
      // الجزء اللي هيتشال منه: المختار، وإلا آخر جزء متسجل يكفي - the part to take it from: the chosen one, else the last that covers it
      const idx = body.part !== undefined && body.part !== null && body.part !== "" ? Number(body.part) : c.parts.map((p, i) => [p, i] as const).reverse().find(([p]) => p.state === "posted" && p.amount >= d - 0.004 && p.account)?.[1] ?? -1;
      const p = c.parts[idx];
      if (!p || p.state !== "posted" || !p.account) throw new RepError("اختار الجزء اللي الفلوس هتتشال منه");
      if (d > p.amount + 0.004) throw new RepError(`الجزء ده فيه ${fmt(p.amount)} ج.م بس — اختار جزء تاني`);
      // سطور العميل على فواتير الدفعة، الأحدث الأول (بترجع الباقي عليها) - on the payment's invoices, newest first
      const alloc: Alloc[] = [];
      let left = d;
      for (const a of (await peInvoices(p.pe)).reverse()) {
        if (left <= 0.004 || alloc.length >= 12) break;
        const take = r2(Math.min(left, a.amount));
        alloc.push({ invoice: a.invoice, amount: take });
        left = r2(left - take);
      }
      if (p.method === "cash") warnings.push(`${fmt(d)} ج.م هيتشالوا من «${p.targetLabel}» (خزنة المندوب)`);
      return {
        ...base,
        part: idx,
        amount: delta,
        alloc,
        rest: r2(left),
        summary: `${KIND_TEXT.col_amount}: ${fmt(posted)} ← ${fmt(next)} (−${fmt(d)} من ${p.targetLabel})`,
        docs: [
          `Journal Entry واحد (معتمد): دائن «${p.account}» ${fmt(d)}`,
          `مدين العميل «${c.customerName}» ${fmt(d)}${alloc.length ? ` على ${alloc.map((a) => `${a.invoice} (${fmt(a.amount)})`).join("، ")}` : ""}${left > 0.004 ? `${alloc.length ? " + " : " "}${fmt(left)} من غير فاتورة` : ""}`,
        ],
        after: { total: next, discount: disc, paid: next, remaining: r2(balance + d) },
      };
    }
    const d = delta;
    if (d > balance + 0.01) throw new RepError(`الزيادة (${fmt(d)}) أكبر من رصيد العميل دلوقتي (${fmt(balance)} ج.م)`);
    const first = c.parts.find((p) => p.state === "posted");
    const to = await targetFor(rep, body.to ?? first?.method, body.target ?? first?.target);
    await assertNotMainTreasury(rep, to.account);
    return {
      ...base,
      target: to,
      amount: d,
      summary: `${KIND_TEXT.col_amount}: ${fmt(posted)} ← ${fmt(next)} (+${fmt(d)} ${labelOf(to)})`,
      docs: [`Payment Entry جديد (Receive، معتمد) ${fmt(d)} ج.م على «${to.account}» — على أقدم فواتير العميل`],
      after: { total: next, discount: disc, paid: next, remaining: r2(balance - d) },
    };
  }

  // 🏷️ خصم تسوية - a settlement discount
  const z = r2(num(body.amount));
  if (!(z > 0)) throw new RepError("اكتب خصم التسوية");
  if (z > balance + 0.01) throw new RepError(`خصم التسوية أكبر من رصيد العميل (${fmt(Math.max(0, balance))} ج.م)`);
  const open = await openInvoicesOf(c.customer);
  const chosen = str(body.invoice);
  if (chosen && !open.some((o) => o.name === chosen)) throw new RepError("الفاتورة دي مش مفتوحة على العميل ده");
  const order = chosen ? open.filter((o) => o.name === chosen) : open;
  const alloc: Alloc[] = [];
  let left = z;
  for (const o of order) {
    if (left <= 0.004 || alloc.length >= 12) break;
    const take = r2(Math.min(left, o.outstanding));
    alloc.push({ invoice: o.name, amount: take });
    left = r2(left - take);
  }
  if (left > 0.004) warnings.push(`${fmt(left)} ج.م من الخصم مش على فاتورة (رصيد افتتاحي / قيد) — هيتسجل على العميل من غير فاتورة`);
  return {
    ...base,
    amount: z,
    alloc,
    rest: r2(left),
    summary: `${KIND_TEXT.col_discount}: ${fmt(z)} ج.م (${c.receiptNo})`,
    docs: [
      `Journal Entry واحد (معتمد): مدين «${discountAccount()}» ${fmt(z)}`,
      `دائن العميل «${c.customerName}» ${alloc.map((a) => `${fmt(a.amount)} على ${a.invoice}`).join("، ")}${left > 0.004 ? `${alloc.length ? " + " : ""}${fmt(left)} من غير فاتورة` : ""}`,
    ],
    after: { total: posted, discount: r2(disc + z), paid: posted, remaining: r2(balance - z) },
  };
}

// ===== التنفيذ - posting =====
// 🛠️ لو الدفعة اتنقلت بتصحيح خزنة (fix-<PE>: من الخزينة الرئيسية لخزنة المندوب) الفلوس بقت هناك: أي تعديل بعدها يطلع من
// الحساب الجديد (مش من الحساب القديم اللي في سجل التحصيل) - when a treasury fix (fix-<PE>) moved the payment to the rep's box,
// the money is there now: any later edit takes it from the new account, not the old one stored on the collection
async function withTreasuryFixes(c0: RepCollection): Promise<RepCollection> {
  // 📥 جزء محفظة اتأكد: فلوسه في المحفظة مش في «تحت التأكيد» - a confirmed wallet part: its money is in the wallet, not in holding
  const now = await (await import("./wallet-receipts")).confirmedAccounts(c0.parts.filter((p) => p.state === "posted").map((p) => ({ pe: p.pe, account: p.account })));
  const c = now.size ? { ...c0, parts: c0.parts.map((p) => (p.pe && now.has(p.pe) ? { ...p, account: now.get(p.pe)! } : p)) } : c0;
  const pes = c.parts.filter((p) => p.state === "posted" && p.pe && p.account).map((p) => p.pe as string);
  if (!pes.length) return c;
  const fixes = await list<{ reference_no: string; paid_from: string; paid_to: string; paid_amount: number }>({
    doctype: "Payment Entry",
    filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "in", pes.map((pe) => `fix-${pe}`)]],
    fields: ["reference_no", "paid_from", "paid_to", "paid_amount"],
  });
  if (!fixes.length) return c;
  const { reps } = await treasuryAccounts();
  const parts = c.parts.map((p) => {
    const f = fixes.find((x) => x.reference_no === `fix-${p.pe}` && x.paid_from === p.account && Math.abs(num(x.paid_amount) - p.amount) < 0.01);
    if (!f) return p;
    const box = reps.find((r) => r.account === f.paid_to);
    return { ...p, account: f.paid_to, targetLabel: box ? `نقدي — خزنة ${box.repName}` : p.targetLabel };
  });
  return { ...c, parts };
}

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
async function byKey(key: string): Promise<EditRow | null> {
  const sql = await editsDb();
  if (!sql) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  const rows = (await sql.query(`SELECT * FROM ${EDITS_TABLE} WHERE key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toEdit(rows[0]) : null;
}
const upMarker = (c: RepCollection, id: number) => `[rep-collection:${c.uuid}:e${id6(id)}]`;

async function journal(plan: Plan, id: number, lines: Record<string, unknown>[], remarks: string): Promise<string> {
  const found = await list<{ name: string }>({ doctype: "Journal Entry", filters: [["cheque_no", "=", editKey(id)], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
  if (found[0]) return found[0].name;
  const receivable = await receivableAccount();
  const party = { party_type: "Customer", party: plan.c.customer, account: receivable, cost_center: app.costCenter, branch: app.branch };
  // 📅 تصحيح التحصيل بتاريخ يوم التحصيل نفسه (نفس الشهر) - a collection correction on the collection's own day (same month)
  const today = correctionDay(plan.c.movedDay ?? cairoDateOf(plan.c.createdAt));
  const accounts = lines.map((l) => (l.customer ? { ...party, ...l, customer: undefined } : { cost_center: app.costCenter, branch: app.branch, ...l }));
  for (const a of accounts) delete (a as Record<string, unknown>).customer;
  const invoices = (plan.alloc ?? []).map((a) => a.invoice);
  return erpEditJournal(
    { invoice: invoices[0] ?? "", invoices, customer: plan.c.customer, receivable, accounts: [discountAccount(), ...(await allowedAccounts())] },
    { doctype: "Journal Entry", voucher_type: "Journal Entry", company: app.company, posting_date: today, cheque_no: editKey(id), cheque_date: today, user_remark: remarks, accounts, docstatus: 1 }
  );
}

async function post(row: EditRow, actor: ColActor): Promise<{ docs: { doctype: string; name: string }[]; plan: Plan }> {
  const req = (row.details.request ?? {}) as ColEditRequest;
  const plan = await planCollectionEdit(req, actor);
  const { c, rep } = plan;
  const who = actor.rep ? `المندوب ${actor.rep.name}` : actor.by || "الإدارة";
  const remarks = `تعديل تحصيل ${c.receiptNo} (${who}): ${plan.summary} [col-edit:${id6(row.id)}]`;
  const done = (p: CollectionPart) => p.edit === row.id || (p.applied ?? []).includes(row.id);
  const parts = c.parts.map((p) => ({ ...p }));

  if (plan.kind === "col_method") {
    const p = parts[plan.part!];
    const to = plan.target!;
    const pe = await postTransfer({
      date: correctionDay(c.movedDay ?? cairoDateOf(c.createdAt)),
      key: `paychg-col-${id6(row.id)}`,
      from: p.account!,
      to: to.account!,
      mode: to.mode ?? app.modeOfPayment,
      amount: plan.amount,
      remarks: `تغيير طريقة دفع تحصيل ${c.receiptNo}: ${p.targetLabel} -> ${labelOf(to)} (${who})`,
      allowed: await allowedAccounts(),
    });
    if (!parts.some(done)) {
      p.amount = r2(p.amount - plan.amount);
      p.applied = [...(p.applied ?? []), row.id];
      parts.push({ method: to.method, target: to.method === "cash" ? null : to.id, targetLabel: labelOf(to), account: to.account, mode: to.mode, amount: plan.amount, ref: "", state: "posted", pe, error: null, via: `↔ من ${p.targetLabel}`, edit: row.id });
      await updateCollectionAfterEdit(c.id, { parts });
    }
    return { docs: [{ doctype: "Payment Entry", name: pe }], plan };
  }

  if (plan.kind === "col_amount" && plan.amount < 0) {
    const d = -plan.amount;
    const p = parts[plan.part!];
    const name = await journal(
      plan,
      row.id,
      [
        ...(plan.alloc ?? []).map((a) => ({ customer: true, reference_type: "Sales Invoice", reference_name: a.invoice, debit_in_account_currency: a.amount, credit_in_account_currency: 0 })),
        ...((plan.rest ?? 0) > 0.004 ? [{ customer: true, debit_in_account_currency: plan.rest, credit_in_account_currency: 0 }] : []),
        { account: p.account, credit_in_account_currency: d, debit_in_account_currency: 0 },
      ],
      remarks
    );
    if (!parts.some(done)) {
      p.amount = r2(p.amount - d);
      p.reduced = r2((p.reduced ?? 0) + d);
      p.applied = [...(p.applied ?? []), row.id];
      await updateCollectionAfterEdit(c.id, { parts, amount: r2(postedOf(c) - d) });
    }
    return { docs: [{ doctype: "Journal Entry", name }], plan };
  }

  if (plan.kind === "col_amount") {
    const to = plan.target!;
    const marker = upMarker(c, row.id);
    const pe =
      (await peByMarker(marker)) ??
      (await collectionPayment(salesErpAuth(), {
        customer: c.customer,
        amount: plan.amount,
        target: to,
        ref: c.receiptNo,
        remarks: `تحصيل - ${rep.name} - ${c.receiptNo} (تعديل المبلغ +${fmt(plan.amount)}، ${who}) — ${labelOf(to)} ${marker}`,
      }));
    if (!parts.some(done)) {
      parts.push({ method: to.method, target: to.method === "cash" ? null : to.id, targetLabel: labelOf(to), account: to.account, mode: to.mode, amount: plan.amount, ref: "", state: "posted", pe, error: null, via: "✏️ زيادة المبلغ", edit: row.id });
      await updateCollectionAfterEdit(c.id, { parts, amount: r2(postedOf(c) + plan.amount) });
    }
    return { docs: [{ doctype: "Payment Entry", name: pe }], plan };
  }

  // 🏷️ خصم تسوية - a settlement discount
  const name = await journal(
    plan,
    row.id,
    [
      { account: discountAccount(), debit_in_account_currency: plan.amount, credit_in_account_currency: 0 },
      ...(plan.alloc ?? []).map((a) => ({ customer: true, reference_type: "Sales Invoice", reference_name: a.invoice, credit_in_account_currency: a.amount, debit_in_account_currency: 0 })),
      ...((plan.rest ?? 0) > 0.004 ? [{ customer: true, credit_in_account_currency: plan.rest, debit_in_account_currency: 0, is_advance: "Yes" }] : []),
    ],
    remarks
  );
  return { docs: [{ doctype: "Journal Entry", name }], plan };
}

async function run(row: EditRow, actor: ColActor): Promise<InvoiceEdit> {
  const sql = (await editsDb())!;
  try {
    const { docs, plan } = await post(row, actor);
    const after = await customerBalance(plan.c.customer)
      .then((b) => ({ ...plan.after, remaining: b }))
      .catch(() => plan.after);
    const rows = (await sql.query(
      `UPDATE ${EDITS_TABLE} SET status = 'done', docs = $2::jsonb, after_totals = $3::jsonb, error = NULL, done_at = now(), locked_until = NULL WHERE id = $1 RETURNING *`,
      [row.id, JSON.stringify(docs), JSON.stringify(after)]
    )) as Record<string, unknown>[];
    forgetRepLists(row.repId);
    return publicEdit(toEdit(rows[0]));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
    await sql.query(`UPDATE ${EDITS_TABLE} SET status = $2, error = $3, locked_until = NULL WHERE id = $1`, [row.id, unknown ? "posting" : "failed", message.slice(0, 500)]);
    if (error instanceof RepError) throw error;
    throw new RepError(unknown ? "ERPNext مردش — اضغط تأكيد تاني (مش هيتعمل مرتين)" : `التعديل ما اتعملش: ${erpReasonAr(message)}`, unknown ? 503 : 502);
  }
}

export async function applyCollectionEdit(body: ColEditRequest, actor: ColActor): Promise<{ edit: InvoiceEdit }> {
  const key = str(body.key);
  if (!KEY.test(key)) throw new RepError("مفتاح غلط — افتح التحصيل تاني");
  const sql = await editsDb();
  if (!sql) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  // نفس المفتاح = نفس التعديل (ضغطتين / إعادة) - the same key = the same edit (double click / retry)
  const existing = await byKey(key);
  if (existing) {
    if (actor.rep && existing.repId !== actor.rep.id) throw new RepError("مفتاح غلط", 403);
    if (existing.status === "failed") throw new RepError(`التعديل ده ما اتعملش: ${existing.error ?? ""}`, 409);
    if (existing.status === "done") return { edit: publicEdit(existing) };
    const claimed = (await sql.query(
      `UPDATE ${EDITS_TABLE} SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'posting' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`,
      [existing.id]
    )) as Record<string, unknown>[];
    if (!claimed[0]) throw new RepError("بيتسجل دلوقتي — استنى ثواني وافتح التحصيل تاني", 409);
    return { edit: await run(toEdit(claimed[0]), actor) };
  }
  const plan = await planCollectionEdit(body, actor);
  const request: Record<string, unknown> = { kind: body.kind, collection: plan.collection, part: body.part, amount: body.amount, to: body.to, target: body.target, invoice: body.invoice };
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(plan.c.createdAt));
  let rows: Record<string, unknown>[];
  try {
    rows = (await sql.query(
      `INSERT INTO ${EDITS_TABLE} (key, invoice, invoice_date, rep_id, rep_name, customer, customer_name, kind, amount, summary, details, before_totals, created_by, by_role, locked_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, now() + interval '60 seconds') ON CONFLICT (key) DO NOTHING RETURNING *`,
      [
        key, plan.receiptNo, date, plan.c.repId, plan.c.repName, plan.c.customer, plan.c.customerName, plan.kind, plan.amount, plan.summary,
        JSON.stringify({ line: body.part === undefined ? undefined : String(body.part), request }), JSON.stringify(plan.before), actor.by, actor.rep ? "rep" : "admin",
      ]
    )) as Record<string, unknown>[];
  } catch (e) {
    if (/_one_posting/.test(e instanceof Error ? e.message : "")) throw new RepError("فيه تعديل على التحصيل ده لسه بيتسجل — استنى ثانية وافتحه تاني", 409);
    throw e;
  }
  if (!rows[0]) return applyCollectionEdit(body, actor); // ضغطة تانية سبقت - a second click won the insert
  return { edit: await run(toEdit(rows[0]), actor) };
}

// المعاينة للعرض (من غير الحاجات الداخلية) - the preview for display (without internals)
export const publicPlan = (p: Plan): ColEditPlan => ({
  kind: p.kind, collection: p.collection, receiptNo: p.receiptNo, amount: p.amount, summary: p.summary, docs: p.docs, before: p.before, after: p.after, warnings: p.warnings,
});
