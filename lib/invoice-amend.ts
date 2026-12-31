// ✏️ تعديل الفاتورة = فاتورة واحدة متصلّحة (مش مرتجع + إضافة): فك الدفعات ← إلغاء الفاتورة ← Amend (نفس الرقم -1، نفس العميل
// ونفس التاريخ إلا لو اتغير) بالأصناف / الكميات / الأسعار / الخصم الجديدة ← اعتماد ← رجوع نفس الدفعات عليها. المدفوع أكتر من
// الإجمالي الجديد = رصيد للعميل (الدفعة فاضل منها جزء مش متوزع)، أقل = آجل أو دفعة جديدة بالطريقة اللي اتختارت. المخزن بيمشي
// لوحده (update_stock). 🔗 الدمج: المرتجع والإضافة بيتلغوا والأصلية بتتعدل بالصافي (نفس الأسعار، نفس الإجمالي).
// كل الفحوصات قبل أي كتابة (المعاينة نفس الحساب)؛ فشل بعد الإلغاء = كل حاجة بترجع زي ما كانت من النسخ المحفوظة.
// An invoice edit = ONE corrected invoice (no return + add-on pair): unlink payments → cancel → amend (same number -1, same
// customer, same date unless changed) with the new items / qtys / rates / discount → submit → the same payments back on it.
// Paid above the new total = a customer credit (part of the payment stays unallocated); below = credit (آجل) or a new
// payment by the chosen method. Stock follows (update_stock). 🔗 Merge: the return and add-on are cancelled and the original
// is amended with the NET items (same rates, same total). Every check runs before any write (the preview is the same
// computation); a failure after the cancel = everything goes back from the saved copies.
import { notForSale } from "./removed-products";
import { erpDocUrl, erpGetRaw, erpPost, erpToday, salesErpAuth } from "./erp";
import { amendSafely, arabicErpError, beginChange, cancelSafely, endChange, latestDoc, stockTimeOn } from "./erp-amend-safe";
import { copyOf } from "./date-move";
import { heldCash, resized } from "./cash-cut";
import { isWeight, unitOfUom } from "./retail";
import { FACTORY, isFactory, repById, repOfWarehouse, type RepConfig } from "./rep-auth";
import { lockOn } from "./wallet-lock";
import { assertNotMainTreasury, catalog, discountRules, forgetRepLists, paymentForInvoice, payMarker, payTargets, prices, RepError, vanStock } from "./rep-sales";
import { priceInvoice } from "./price-book";
import { loadPriceVersions } from "./control-store";
import { itemKey } from "./rep-item-key";
import { isRetailWarehouse, isSackLine, isSackWarehouse, sackItems } from "./factory-sacks";
import { editDays } from "./invoice-payments";
import { EDITS_TABLE, editsDb } from "./invoice-edit-store";
import { basketDatabaseUrl } from "./customer-store";
import { neon } from "./neon-db";
import { mainTreasuryAccount } from "./wallet-holding";
import { stripActor } from "./actor-context";
import { editJournals } from "./leftover-money";
import type { RepPayMethod } from "./rep-types";

type Doc = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[A-Za-z0-9-]{3,60}$/;
const urlOf = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
// الفاتورة بأكواد الأبلكيشن (الأصناف مترجمة) - the invoice with app item codes (items translated)
const getDoc = async (doctype: string, name: string) => (await erpPost<{ message: Doc }>("/api/method/frappe.client.get", { doctype, name })).message;

export type AmendItem = { code: string; qty: number; rate?: number | null };
export type AmendExtra = { method: "credit" | RepPayMethod; target?: string | null };
export interface AmendRequest {
  invoice: string;
  merge?: boolean; // 🔗 دمج المرتجع / الإضافة في الأصلية - merge the return / add-on into the original
  items?: AmendItem[];
  discount?: { mode: "amount" | "percent"; value: number } | null;
  date?: string | null; // الداشبورد بس - the dashboard only
  extra?: AmendExtra | null; // الزيادة: آجل أو دفعة جديدة - the increase: credit or a new payment
  reason?: string;
}
export type Actor = { rep?: RepConfig; by: string };
type Line = { code: string; name: string; qty: number; rate: number };
type Totals = { subtotal: number; discount: number; total: number; paid: number; remaining: number };
export interface AmendPreview {
  invoice: string;
  merge: boolean;
  customer: { id: string; name: string; balance: number; expected: number };
  rep: { id: string; name: string } | null;
  date: { old: string; new: string };
  before: { lines: Line[]; totals: Totals };
  after: { lines: Line[]; totals: Totals; credit: number; extra: { method: string; amount: number; account: string | null } | null };
  payments: { pe: string; date: string; amount: number; before: number; after: number; url: string | null }[];
  cancel: { doctype: string; name: string; url: string | null }[]; // بترتيب الإلغاء - in cancel order
  merged: { returns: string[]; addons: string[] };
  stock: { code: string; name: string; need: number; available: number }[];
  catalog: { code: string; name: string }[];
  discountInput: { mode: "amount" | "percent"; value: number };
  payTargets: { cash: boolean; instapay: boolean; vodafone: { id: string; label: string; locked?: string }[] };
  problems: string[];
  notes: string[];
}
interface Plan extends AmendPreview {
  si: Doc; // الأصلية (مترجمة) - the original (translated)
  snaps: Map<string, { doctype: string; doc: Doc; translate: boolean }>;
  newDoc: Doc;
  cuts: Map<string, number>; // 💵 الدفعة النقدي ← مبلغها الجديد (0 = بتتلغى) - cash payment → its new amount (0 = cancelled)
  alloc: Map<string, number>; // الدفعة ← المبلغ على الفاتورة الجديدة - payment → amount on the new invoice
  extraTarget: Awaited<ReturnType<typeof payTargets>>["cash"] | null;
  repCfg: RepConfig | null;
  groupNames: Set<string>;
}

const linesOf = (doc: Doc, sign = 1): Line[] =>
  ((doc.items as Doc[]) ?? []).map((i) => ({ code: String(i.item_code), name: String(i.item_name ?? i.item_code), qty: sign * num(i.qty), rate: r2(num(i.rate)) }));
const totalOf = (d: Doc) => r2(num(d.rounded_total) || num(d.grand_total));
// نفس الصنف بنفس السعر = سطر واحد - the same item at the same rate = one line
function mergeLines(all: Line[]): Line[] {
  const map = new Map<string, Line>();
  for (const l of all) {
    const k = `${l.code}|${l.rate}`;
    const cur = map.get(k);
    if (cur) cur.qty = r2(cur.qty + l.qty);
    else map.set(k, { ...l });
  }
  // المرتجع بيتخصم من نفس الصنف حتى لو السعر مختلف (الأقدم الأول) - a return comes off the same item even at another rate
  const out = Array.from(map.values());
  for (const neg of out.filter((l) => l.qty < 0)) {
    for (const pos of out.filter((l) => l.code === neg.code && l.qty > 0)) {
      const take = Math.min(pos.qty, -neg.qty);
      pos.qty = r2(pos.qty - take);
      neg.qty = r2(neg.qty + take);
      if (neg.qty >= 0) break;
    }
  }
  return out.filter((l) => Math.abs(l.qty) > 0.0001);
}
const subtotalOf = (lines: Line[]) => r2(lines.reduce((t, l) => t + l.qty * l.rate, 0));

// المستندات المعتمدة المربوطة - the submitted linked documents
async function linkedDocs(doctype: string, name: string): Promise<{ doctype: string; name: string }[]> {
  const r = await erpPost<{ message: { docs?: unknown } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype, name });
  const docs = r.message?.docs;
  if (Array.isArray(docs)) return docs.map((d) => ({ doctype: String((d as Doc).doctype), name: String((d as Doc).name) }));
  return Object.entries((docs ?? {}) as Record<string, { name: string }[]>).flatMap(([dt, rows]) => (rows ?? []).map((x) => ({ doctype: dt, name: x.name })));
}
async function partyBalance(customer: string): Promise<number> {
  const rows = await list<{ bal: number }>({ doctype: "GL Entry", filters: [["party_type", "=", "Customer"], ["party", "=", customer], ["is_cancelled", "=", 0]], fields: ["sum(debit) - sum(credit) as bal"] });
  return r2(num(rows[0]?.bal));
}

// ===== 🔎 الخطة (المعاينة = نفس الحساب) - the plan (the preview = the same computation) =====
async function buildPlan(req: AmendRequest, actor: Actor): Promise<Plan> {
  if (!NAME.test(String(req.invoice ?? ""))) throw new RepError("رقم الفاتورة غلط");
  const problems: string[] = [];
  const notes: string[] = [];
  const si = await getDoc("Sales Invoice", req.invoice);
  const snaps: Plan["snaps"] = new Map([[req.invoice, { doctype: "Sales Invoice", doc: si, translate: true }]]);
  if (Number(si.docstatus) !== 1) problems.push(Number(si.docstatus) === 2 ? "الفاتورة دي اتلغت في ERPNext" : "الفاتورة مش معتمدة");
  if (Number(si.is_return) === 1) problems.push("دي فاتورة مرتجع — اتعدل الأصلية");
  const oldDate = String(si.posting_date ?? "").slice(0, 10);
  const wh = String(((si.items as Doc[]) ?? [])[0]?.warehouse ?? si.set_warehouse ?? "");
  const repCfg = repOfWarehouse(wh);
  // 🏪 القطاعي: فاتورة شكاير كاملة بتتعدل زي أي فاتورة شكاير. أكياس أو كيلو أو طن: مرتجع / خصم / إلغاء وفاتورة جديدة - retail: an all-sacks invoice is
  // amended like any sack invoice; bags, kilos or tons: return / discount / cancel and make anew
  // ⚖️ وأي سطر بالوزن (كيلو / طن) كذلك في الرئيسي - and so is any by-weight line (kilo / ton) from main
  if (repCfg && isFactory(repCfg) && ((si.items as Doc[]) ?? []).some((l) => isWeight(unitOfUom(l.item_code, l.uom)))) throw new RepError("فاتورة فيها أصناف بالوزن: تعديل الأصناف مش متاح — اعمل مرتجع أو ألغيها واعمل واحدة جديدة");
  if (isRetailWarehouse(wh) && ((si.items as Doc[]) ?? []).some((l) => !isSackLine(l.uom))) throw new RepError("فاتورة قطاعي: تعديل الأصناف مش متاح — اعمل مرتجع أو ألغيها واعمل واحدة جديدة");
  // 🔒 المندوب: فواتيره هو جوه مهلة التعديل، ومن غير تغيير تاريخ - a rep: own invoices within the edit window, no date change
  if (actor.rep) {
    if (!repCfg || repCfg.id !== actor.rep.id) throw new RepError("الفاتورة دي مش من عربيتك", 403);
    const until = new Date(Date.parse(`${oldDate}T00:00:00Z`) + editDays() * 86_400_000).toISOString().slice(0, 10);
    if (erpToday() > until) problems.push(`مهلة التعديل خلصت (لحد ${until.split("-").reverse().join("/")}) — كلّم الإدارة`);
    if (req.date && req.date !== oldDate) problems.push("تغيير التاريخ من الداشبورد بس");
  }
  const newDate = !actor.rep && req.date && DAY.test(req.date) ? req.date : oldDate;
  if (newDate > erpToday()) problems.push("مينفعش تاريخ بعد النهارده");

  // 🔗 المرتجعات والإضافات على الفاتورة - its returns and add-ons
  const [rets, addonRows] = await Promise.all([
    list<{ name: string }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "=", req.invoice]], fields: ["name"] }),
    list<{ name: string }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 0], ["remarks", "like", `%إضافة على فاتورة ${req.invoice}%`]], fields: ["name"] }),
  ]);
  const returns = rets.map((r) => r.name);
  const addons = addonRows.map((r) => r.name).filter((n) => n !== req.invoice);
  const merge = !!req.merge;
  if (!merge && (returns.length || addons.length)) problems.push(`الفاتورة عليها ${[returns.length && `مرتجع (${returns.join("، ")})`, addons.length && `إضافة (${addons.join("، ")})`].filter(Boolean).join(" و")} — اضغط «🔗 دمج في فاتورة واحدة» الأول`);
  if (merge && !returns.length && !addons.length) problems.push("مفيش مرتجع ولا إضافة على الفاتورة دي — مفيش حاجة تتدمج");
  const groupDocs: Doc[] = [si];
  for (const n of [...returns, ...addons]) {
    const d = await getDoc("Sales Invoice", n);
    snaps.set(n, { doctype: "Sales Invoice", doc: d, translate: true });
    groupDocs.push(d);
    if (merge && String(((d.items as Doc[]) ?? [])[0]?.warehouse ?? "") !== wh) problems.push(`${n} من مخزن تاني — مينفعش تتدمج`);
  }
  const groupNames = new Set([req.invoice, ...returns, ...addons]);

  // 💳 الدفعات: على الفاتورة / الإضافة بس، مش تحصيل ولا على فواتير تانية، ومفيش أي مستند تاني مربوط
  // The payments: on the invoice / add-on only, not a collection nor on other invoices; no other linked document
  const pes = new Map<string, Doc>();
  const names = Array.from(groupNames);
  for (const n of names) {
    try {
      for (const d of await linkedDocs("Sales Invoice", n)) if (!groupNames.has(d.name) && d.doctype !== "Payment Entry") problems.push(`${n} مربوط بيها ${d.doctype} ${d.name} — مينفعش تتعدل من هنا`);
    } catch {
      problems.push(`مش قادر أقرا المستندات المربوطة بـ ${n} من ERPNext — جرّب تاني`);
    }
  }
  const [peRefs, jeLinked, jeEdits] = await Promise.all([
    list<{ name: string }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", names]], fields: ["name"], group_by: "`tabPayment Entry`.name" }),
    list<{ name: string }>({ doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["Journal Entry Account", "reference_name", "in", names]], fields: ["name"], group_by: "`tabJournal Entry`.name" }),
    // 🏷️ خصم على فاتورة مدفوعة = قيد مش مربوط بيها: لازم يتشاف هو كمان - a paid invoice's discount JE isn't linked: seen too
    Promise.all(names.map((n) => editJournals(n))).then((x) => x.flat()),
  ]);
  const jeRefs = Array.from(new Set([...jeLinked, ...jeEdits].map((j) => j.name)), (name) => ({ name }));
  for (const j of jeRefs) problems.push(`الفاتورة عليها قيد ${j.name} (تعديل قديم: خصم / آجل) — مينفعش تتعدل من هنا`);
  for (const { name } of peRefs) {
    const pe = await erpGetRaw("Payment Entry", name);
    const refs = (pe.references as Doc[]) ?? [];
    const isCollection = /^COL-/.test(String(pe.reference_no ?? "")) || /\[rep-collection:|^تحصيل - /.test(stripActor(String(pe.remarks ?? "")));
    if (String(pe.payment_type) !== "Receive") problems.push(`الدفعة ${name} مش استلام (${pe.payment_type}) — مينفعش تتعدل من هنا`);
    else if (isCollection || refs.some((x) => !groupNames.has(String(x.reference_name)))) problems.push(`الدفعة ${name} تحصيل / نازلة على فواتير تانية — مينفعش تتعدل من هنا`);
    else if ([String(pe.paid_to ?? ""), String(pe.paid_from ?? "")].includes(mainTreasuryAccount())) problems.push(`الدفعة ${name} على الخزينة الرئيسية — مقفولة`);
    pes.set(name, pe);
    snaps.set(name, { doctype: "Payment Entry", doc: pe, translate: false });
  }
  // ⏳ دفعة لسه بتتأكد في المحافظ = استنى - a payment still being confirmed in the wallets = wait
  const url = basketDatabaseUrl();
  if (url && pes.size) {
    const sql = neon(url);
    const exists = (await sql.query(`SELECT to_regclass('wallet_confirmations') AS t`)) as { t: string | null }[];
    if (exists[0]?.t) {
      const rows = (await sql.query(`SELECT pe, status FROM wallet_confirmations WHERE pe = ANY($1::text[])`, [Array.from(pes.keys())])) as { pe: string; status: string }[];
      for (const r of rows) if (r.status !== "done") problems.push(`تأكيد المحفظة للدفعة ${r.pe} لسه مكملش — استنى الأول`);
    }
  }

  // 🧾 قبل - before
  const beforeLines = mergeLines(groupDocs.flatMap((d) => linesOf(d)));
  const oldTotal = r2(totalOf(si) - returns.reduce((t, n) => t + Math.abs(totalOf(snaps.get(n)!.doc)), 0) + addons.reduce((t, n) => t + totalOf(snaps.get(n)!.doc), 0));
  const oldDiscount = r2(groupDocs.reduce((t, d) => t + (Number(d.is_return) === 1 ? -Math.abs(num(d.discount_amount)) : num(d.discount_amount)), 0));
  const paidOf = (pe: Doc) => r2(((pe.references as Doc[]) ?? []).filter((x) => groupNames.has(String(x.reference_name))).reduce((t, x) => t + num(x.allocated_amount), 0));
  const oldPaid = r2(Array.from(pes.values()).reduce((t, pe) => t + paidOf(pe), 0));

  // 🧾 بعد - after
  // 🛍️ فاتورة شكاير: أصنافها هي، وسعر السطر اللي على الفاتورة بيفضل زي ما هو (المصنع كتبه) - a sack invoice: its own items, and a line's
  // price already on the invoice stays (the factory typed it)
  const sacks = isSackWarehouse(wh) || isRetailWarehouse(wh);
  // 🚫 «مش للبيع» مش بيتضاف، بس اللي على الفاتورة أصلا بيفضل - a not-for-sale item can't be added, but one already on the invoice stays
  const items = (sacks ? (await sackItems()).map((c) => ({ code: c.code, name: c.name })) : catalog().map((c) => ({ code: c.code, name: c.name }))).filter((c) => !notForSale(c.code) || beforeLines.some((l) => l.code === c.code));
  const known = new Map(items.map((c) => [c.code, c]));
  const rateFor = (code: string, listed: number | undefined) => {
    const was = beforeLines.find((l) => l.code === code)?.rate;
    return sacks ? was ?? (FACTORY.sacks.askPrice.includes(code) ? null : listed ?? null) : listed ?? was ?? null;
  };
  let afterLines: Line[];
  let discount: number;
  if (merge) {
    // نفس الأسعار ونفس الإجمالي: الخصم = الفرق - the same rates and total: the discount = the difference
    afterLines = beforeLines.filter((l) => l.qty > 0);
    if (beforeLines.some((l) => l.qty < 0)) problems.push("المرتجع أكتر من المتباع في صنف — مينفعش يتدمج");
    discount = r2(subtotalOf(afterLines) - oldTotal);
    if (discount < -0.01) problems.push("الإجمالي بعد الدمج أكبر من الأصناف — راجعها يدوي");
  } else {
    // من غير أصناف = الفاتورة زي ما هي (بداية شاشة التعديل) - no items = the invoice as it is (the editor's start)
    const wanted = (req.items ?? linesOf(si).map((l) => ({ code: l.code, qty: l.qty, rate: l.rate }))).map((i) => ({ code: String(i.code ?? "").replace(/^name:/, ""), qty: num(i.qty), rate: i.rate === null || i.rate === undefined ? null : num(i.rate) })).filter((i) => i.qty > 0);
    if (!wanted.length) problems.push("الفاتورة لازم يبقى فيها صنف واحد على الأقل (لإلغاء الفاتورة كلها استخدم 🗑️ حذف)");
    const codes = Array.from(new Set(wanted.map((i) => i.code)));
    for (const c of codes) if (!known.has(c) && !beforeLines.some((l) => l.code === c)) problems.push(`الصنف ${c} مش في قايمة الأصناف`);
    const priceDate = newDate;
    await loadPriceVersions();
    const priceMap = codes.length ? await prices(codes, true, priceDate) : new Map<string, { rate: number; uom: string }>();
    // الشرايح من الكونفج بتتحسب تاني على الكميات الجديدة؛ الداشبورد يقدر يكتب سعر بإيده - tiers recalculated; the dashboard may set a rate
    const priced = priceInvoice(wanted.map((i) => ({ key: itemKey(i.code), name: known.get(i.code)?.name ?? i.code, qty: i.qty, rate: rateFor(i.code, priceMap.get(i.code)?.rate) })), priceDate);
    afterLines = wanted.map((i, idx) => {
      const auto = r2(priced.lines[idx]?.price ?? 0);
      const rate = !actor.rep && i.rate !== null && i.rate > 0 ? r2(i.rate) : auto;
      return { code: i.code, name: known.get(i.code)?.name ?? beforeLines.find((l) => l.code === i.code)?.name ?? i.code, qty: i.qty, rate };
    });
    for (const l of afterLines) if (!(l.rate > 0)) problems.push(`${l.name}: مفيش سعر`);
    const sub = subtotalOf(afterLines);
    const d = req.discount ?? (num(si.additional_discount_percentage) > 0 ? { mode: "percent" as const, value: num(si.additional_discount_percentage) } : { mode: "amount" as const, value: num(si.discount_amount) });
    discount = r2(d.mode === "percent" ? (sub * Math.max(0, d.value)) / 100 : Math.max(0, d.value));
    if (discount > sub) problems.push("الخصم أكبر من إجمالي الأصناف");
    // المندوب: الخصم مقفول عليه = ميزودش الخصم - a rep with discounts off can't raise it
    if (actor.rep && repCfg && !discountRules(repCfg).enabled && discount > oldDiscount + 0.01) problems.push("الخصم مقفول عليك — كلّم الإدارة");
  }
  const subtotal = subtotalOf(afterLines);
  const newTotal = r2(subtotal - discount);

  // 📦 المخزن: الزيادة لازم تبقى موجودة في العربية (اللي اتباع قبل كده بيرجع الأول) - the increase must be in the van
  const stock: AmendPreview["stock"] = [];
  const codesAll = Array.from(new Set([...afterLines, ...beforeLines].map((l) => l.code)));
  const bins = wh && codesAll.length ? await vanStock(wh, codesAll) : new Map<string, number>();
  for (const code of codesAll) {
    const need = r2(afterLines.filter((l) => l.code === code).reduce((t, l) => t + l.qty, 0));
    const had = r2(beforeLines.filter((l) => l.code === code).reduce((t, l) => t + l.qty, 0));
    const available = r2((bins.get(code) ?? 0) + had);
    if (need > had) stock.push({ code, name: afterLines.find((l) => l.code === code)?.name ?? code, need, available });
    if (need > available + 0.0001) problems.push(`${afterLines.find((l) => l.code === code)?.name ?? code}: الموجود في العربية ${fmt(available)} بس (محتاج ${fmt(need)})`);
  }

  // 💳 توزيع نفس الدفعات على الفاتورة الجديدة (الأقدم الأول)؛ الزيادة = رصيد للعميل - the same payments on the new invoice
  const alloc = new Map<string, number>();
  let left = newTotal;
  const payments: AmendPreview["payments"] = [];
  // المحفظة الأول والنقدي بعدها: اللي يزيد بيطلع من النقدي (لو لسه في خزنة المندوب) - wallets first, cash after: any extra comes
  // off the cash (while it is still in the rep's box)
  const held = oldPaid > newTotal + 0.009 ? await heldCash(Array.from(pes, ([name, pe]) => ({ name, account: String(pe.paid_to ?? ""), date: String(pe.posting_date).slice(0, 10) }))) : new Set<string>();
  const cuts = new Map<string, number>();
  for (const [name, pe] of Array.from(pes.entries()).sort((a, b) => Number(held.has(a[0])) - Number(held.has(b[0])) || String(a[1].posting_date).localeCompare(String(b[1].posting_date)))) {
    const had = paidOf(pe);
    const take = r2(Math.max(0, Math.min(had, left)));
    left = r2(left - take);
    alloc.set(name, take);
    // دفعة كلها على الفاتورة بس - only a payment wholly on the invoice
    if (held.has(name) && had - take > 0.009 && Math.abs(num(pe.paid_amount) - had) < 0.01) cuts.set(name, take);
    payments.push({ pe: name, date: String(pe.posting_date).slice(0, 10), amount: r2(num(pe.paid_amount)), before: had, after: take, url: urlOf("Payment Entry", name) });
  }
  const allocated = r2(newTotal - left);
  const cutTotal = r2(Array.from(cuts).reduce((t, [n, now]) => t + paidOf(pes.get(n)!) - now, 0));
  const credit = r2(Math.max(0, oldPaid - allocated - cutTotal)); // اتدفع زيادة = رصيد للعميل - paid above = a customer credit
  // الزيادة: آجل أو دفعة جديدة - the increase: credit or a new payment
  let extra: AmendPreview["after"]["extra"] = null;
  let extraTarget: Plan["extraTarget"] = null;
  if (left > 0.009 && req.extra && req.extra.method !== "credit") {
    if (!repCfg) problems.push("مش عارف مندوب الفاتورة (المخزن) — الدفعة الجديدة مينفعش");
    else {
      const t = await payTargets(repCfg);
      const m = req.extra.method;
      const target = m === "cash" ? t.cash : m === "instapay" ? t.instapay[0] : t.vodafone.find((w) => w.id === req.extra?.target);
      if (!target) problems.push(m === "vodafone" ? "اختار محفظة فودافون كاش" : "الحساب مش موجود");
      else if (target.problem) problems.push(`مينفعش تستلم على "${target.label}": ${target.problem}`);
      else {
        extraTarget = target;
        extra = { method: m, amount: left, account: target.account };
      }
    }
  }
  const extraPaid = extra?.amount ?? 0;
  let targetsOut: AmendPreview["payTargets"] = { cash: false, instapay: false, vodafone: [] };
  if (repCfg) {
    const t = await payTargets(repCfg).catch(() => null);
    if (t) targetsOut = { cash: !!t.cash && !t.cash.problem, instapay: !!t.instapay[0] && !t.instapay[0].problem, vodafone: t.vodafone.filter((w) => !w.problem || w.problem === lockOn(w.opensOn)).map((w) => ({ id: w.id, label: w.label, ...(w.problem ? { locked: w.problem } : {}) })) };
  }
  const balance = await partyBalance(String(si.customer));
  const expected = r2(balance - oldTotal + newTotal - extraPaid + cutTotal);
  if (Math.abs(newTotal - oldTotal) < 0.009 && !merge && JSON.stringify(mergeLines(afterLines)) === JSON.stringify(beforeLines) && newDate === oldDate) problems.push("مفيش تغيير");
  if (cutTotal > 0) notes.push(`💵 النقدي هيقل ${fmt(cutTotal)} من خزنة المندوب في نفس الخطوة (رجعوا للعميل كاش)`);
  if (credit > 0) notes.push(`⚠️ ${fmt(credit)} هيفضلوا رصيد للعميل: مدفوعين بمحفظة أو النقدي اتورّد خلاص — بلّغ الإدارة`);
  if (left > 0.009 && !extra) notes.push(`📒 ${fmt(left)} آجل على الفاتورة`);
  if (newDate !== oldDate) notes.push(`📅 الفاتورة هتبقى يوم ${newDate.split("-").reverse().join("/")} — الدفعات فاضلة في أيامها (الفلوس اتقبضت يومها). لنقل الفلوس كمان: 📅 تغيير التاريخ`);
  if (merge) notes.push(`🔗 ${[...returns, ...addons].join("، ")} هيتلغوا والفاتورة هتبقى بالصافي — نفس الإجمالي ${fmt(oldTotal)}`);

  // ✍️ النسخة الجديدة (من غير أي كتابة) - the new copy (nothing written)
  const newDoc = copyOf(si, newDate, `✏️ ${merge ? "دمج المرتجع / الإضافة في فاتورة واحدة" : "تعديل الفاتورة"} - ${actor.by}${req.reason ? ` - ${req.reason}` : ""}`, oldDate, new Map());
  const template = ((si.items as Doc[]) ?? [])[0] ?? {};
  const KEEP = ["warehouse", "cost_center", "branch", "income_account", "expense_account"];
  newDoc.items = afterLines.map((l) => {
    const same = ((si.items as Doc[]) ?? []).find((i) => String(i.item_code) === l.code) ?? template;
    const row: Doc = { item_code: l.code, item_name: l.name, description: l.name, qty: l.qty, rate: l.rate, price_list_rate: l.rate, discount_percentage: 0, discount_amount: 0, margin_rate_or_amount: 0 };
    for (const k of KEEP) if (same[k] ?? template[k]) row[k] = same[k] ?? template[k];
    if (same !== template && same.uom) {
      row.uom = same.uom;
      row.conversion_factor = same.conversion_factor;
    }
    return row;
  });
  for (const k of ["total", "net_total", "base_total", "base_net_total", "grand_total", "base_grand_total", "rounded_total", "base_rounded_total", "rounding_adjustment", "base_rounding_adjustment", "outstanding_amount", "total_qty", "in_words", "base_in_words", "paid_amount", "base_paid_amount", "change_amount", "write_off_amount", "total_advance", "advances", "packed_items", "payment_schedule", "discount_amount", "base_discount_amount", "additional_discount_percentage", "total_taxes_and_charges", "base_total_taxes_and_charges"]) delete newDoc[k];
  newDoc.ignore_pricing_rule = 1;
  if (discount > 0.009) {
    newDoc.apply_discount_on = "Grand Total";
    if (!merge && req.discount?.mode === "percent") newDoc.additional_discount_percentage = req.discount.value;
    else if (!merge && !req.discount && num(si.additional_discount_percentage) > 0) newDoc.additional_discount_percentage = num(si.additional_discount_percentage);
    else newDoc.discount_amount = discount;
  }
  newDoc.due_date = newDate;
  // 📦 يوم تاني أو كمية أكبر: المخزن لازم يكفي وقتها، والفحص قبل ما أي حاجة تتلغى - another day or a bigger quantity: the stock must
  // suffice at that time, checked before anything is cancelled
  if (!problems.length && (newDate !== oldDate || stock.length)) {
    const now = newDate === erpToday() ? new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date()) : null;
    const rows = newDoc.items as Doc[];
    const fit = await stockTimeOn(names, rows.map((i) => ({ item: String(i.item_code), warehouse: String(i.warehouse ?? wh), qty: num(i.qty) * (num(i.conversion_factor) || 1) })), newDate, String(newDoc.posting_time ?? "00:00:00"), now);
    if (fit.problem) problems.push(fit.problem);
    newDoc.posting_time = fit.time;
  }

  const cancel = [
    ...Array.from(pes.keys()).map((n) => ({ doctype: "Payment Entry", name: n, url: urlOf("Payment Entry", n) })),
    ...returns.map((n) => ({ doctype: "Sales Invoice", name: n, url: urlOf("Sales Invoice", n) })),
    ...addons.map((n) => ({ doctype: "Sales Invoice", name: n, url: urlOf("Sales Invoice", n) })),
    { doctype: "Sales Invoice", name: req.invoice, url: urlOf("Sales Invoice", req.invoice) },
  ];
  const rep = repCfg ? { id: repCfg.id, name: repCfg.name } : null;
  if (repCfg && isFactory(repCfg)) notes.push("🏭 فاتورة مصنع");
  return {
    invoice: req.invoice,
    merge,
    customer: { id: String(si.customer), name: String(si.customer_name ?? si.customer), balance, expected },
    rep,
    date: { old: oldDate, new: newDate },
    before: { lines: beforeLines, totals: { subtotal: subtotalOf(beforeLines), discount: oldDiscount, total: oldTotal, paid: oldPaid, remaining: r2(oldTotal - oldPaid) } },
    after: { lines: afterLines, totals: { subtotal, discount, total: newTotal, paid: r2(allocated + extraPaid), remaining: r2(newTotal - allocated - extraPaid) }, credit, extra },
    payments,
    cancel,
    merged: { returns, addons },
    stock,
    catalog: items,
    discountInput: req.discount ?? (num(si.additional_discount_percentage) > 0 ? { mode: "percent", value: num(si.additional_discount_percentage) } : { mode: "amount", value: num(si.discount_amount) }),
    payTargets: targetsOut,
    problems,
    notes,
    si,
    snaps,
    newDoc,
    cuts,
    alloc,
    extraTarget,
    repCfg,
    groupNames,
  };
}
const publicOf = (p: Plan): AmendPreview => {
  const { si: _si, snaps: _s, newDoc: _n, alloc: _a, cuts: _c, extraTarget: _e, repCfg: _r, groupNames: _g, ...pub } = p;
  void _si; void _s; void _n; void _a; void _c; void _e; void _r; void _g;
  return pub;
};
// 🔗 ملغية وليها نسخة ‎-1 / -2: الشغل على آخر نسخة معتمدة - cancelled with a -1 / -2 copy: work on the latest submitted one
const onLatest = async (req: AmendRequest): Promise<AmendRequest> => (NAME.test(String(req.invoice ?? "")) ? { ...req, invoice: await latestDoc("Sales Invoice", req.invoice) } : req);
export async function amendPreview(req: AmendRequest, actor: Actor): Promise<AmendPreview> {
  return publicOf(await buildPlan(await onLatest(req), actor));
}

// ===== ✅ التنفيذ - the edit =====
export interface AmendResult {
  ok: boolean;
  newInvoice: string | null;
  docs: { doctype: string; name: string }[];
  error: string | null;
  balance: { expected: number; after: number } | null;
  preview: AmendPreview;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function applyAmend(asked: AmendRequest, actor: Actor): Promise<AmendResult> {
  const startedAt = Date.now();
  const req = await onLatest(asked);
  const plan = await buildPlan(req, actor);
  if (plan.problems.length) throw new RepError(plan.problems.join(" · "), 409);
  // ⏱️ السيرفر بيقف بعد 60 ثانية: ERPNext بطيء = مفيش حاجة بتبدأ - the server stops at 60 s: when ERPNext is slow, nothing starts
  if (Date.now() - startedAt > 55_000 - Math.min(45_000, plan.cancel.length * 20_000)) throw new RepError("ERPNext بطيء دلوقتي — مفيش حاجة اتغيرت. جرّب تاني بعد شوية", 503);
  const preview = publicOf(plan);
  const sql = await editsDb();
  if (!sql) throw new RepError("قاعدة البيانات مش متاحة — التعديل لازم يتسجل", 503);
  // 🔒 تعديل واحد في نفس الوقت لكل فاتورة - one edit at a time per invoice
  const key = `amend-${req.invoice}-${Date.now()}`;
  let editId: number;
  try {
    const rows = (await sql.query(
      `INSERT INTO ${EDITS_TABLE} (key, invoice, invoice_date, rep_id, rep_name, customer, customer_name, kind, amount, summary, details, before_totals, after_totals, created_by, by_role)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15) RETURNING id`,
      [key, req.invoice, plan.date.old, plan.rep?.id ?? "", plan.rep?.name ?? "", plan.customer.id, plan.customer.name, plan.merge ? "merge" : "amend", r2(plan.after.totals.total - plan.before.totals.total), summaryOf(plan), JSON.stringify(detailsOf(plan, null)), JSON.stringify(totalsOut(plan.before.totals)), JSON.stringify(totalsOut(plan.after.totals)), actor.by, actor.rep ? "rep" : "admin"]
    )) as { id: number }[];
    editId = Number(rows[0].id);
  } catch (e) {
    if (/one_posting|duplicate key/i.test(String(e))) throw new RepError("فيه تعديل تاني بيتسجل على الفاتورة دي دلوقتي — استنى شوية", 409);
    throw e;
  }

  // 🧷 السجل قبل أول إلغاء: لو السيرفر وقع في النص كله بيرجع - the record before the first cancel: a crash half-way is put back
  const lockKey = `amend:${req.invoice}`;
  if (!(await beginChange(lockKey, restoreOrder(plan, plan.cancel).map((d) => ({ doctype: d.doctype, name: d.name })), { by: actor.by }))) {
    await sql.query(`UPDATE ${EDITS_TABLE} SET status = 'failed', error = 'locked' WHERE id = $1`, [editId]);
    throw new RepError("الفاتورة دي بتتغير دلوقتي — استنى شوية وجرّب تاني", 409);
  }
  const refMap = new Map<string, string>();
  const done: { doctype: string; name: string }[] = [];
  const cancelled: { doctype: string; name: string }[] = [];
  let error: string | null = null;
  let newInvoice: string | null = null;
  try {
    // 1) الإلغاء بالترتيب: الدفعات ← المرتجع ← الإضافة ← الفاتورة (واحدة ورا التانية) - cancel in order, one by one
    for (const d of plan.cancel) {
      await cancelSafely(d.doctype, d.name);
      cancelled.push(d);
      await pause(250);
    }
    // 2) الفاتورة الجديدة - the new invoice
    try {
      const made = await amendSafely("Sales Invoice", plan.newDoc, true);
      newInvoice = made.name;
      refMap.set(req.invoice, made.name);
      done.push({ doctype: "Sales Invoice", name: made.name });
    } catch (e) {
      error = arabicErpError(e);
    }
    if (!newInvoice) {
      // ↩️ رجوع كل حاجة زي ما كانت (الأصلية، المرتجع، الإضافة، الدفعات) - everything back as it was
      error = `التعديل ما اتعملش (${error}) — ${await restore(plan, cancelled, refMap)}`;
    } else {
      // 3) نفس الدفعات على الفاتورة الجديدة - the same payments on the new invoice
      for (const [name, amount] of Array.from(plan.alloc.entries())) {
        const snap = plan.snaps.get(name)!.doc;
        const cut = plan.cuts.get(name);
        if (cut !== undefined && cut <= 0.009) continue; // 💵 كلها رجعت للعميل كاش - all of it went back to the customer in cash
        const day = String(snap.posting_date).slice(0, 10);
        const note = `✏️ اترجعت على ${newInvoice} بعد ${plan.merge ? "الدمج" : "تعديل الفاتورة"}${cut === undefined ? "" : ` (النقدي ${fmt(num(snap.paid_amount))} ← ${fmt(cut)})`}`;
        const copy = cut === undefined ? copyOf(snap, day, note, day, new Map()) : resized(snap, cut, note, newInvoice);
        const ref = ((snap.references as Doc[]) ?? []).find((x) => plan.groupNames.has(String(x.reference_name)));
        copy.references = amount > 0.009 && ref ? [{ reference_doctype: "Sales Invoice", reference_name: newInvoice, allocated_amount: amount }] : [];
        delete copy.unallocated_amount;
        delete copy.total_allocated_amount;
        delete copy.base_total_allocated_amount;
        delete copy.difference_amount;
        try {
          const made = await amendSafely("Payment Entry", copy);
          refMap.set(name, made.name);
          done.push({ doctype: "Payment Entry", name: made.name });
        } catch (e) {
          error = `${error ? `${error} · ` : ""}⚠️ الدفعة ${name} اتلغت ومرجعتش (افتحها في ERPNext ودوس Amend وبعدها Submit): ${arabicErpError(e)}`;
        }
        await pause(250);
      }
      // 4) دفعة جديدة بالزيادة - a new payment for the increase
      if (plan.after.extra && plan.extraTarget) {
        try {
          if (plan.repCfg) await assertNotMainTreasury(plan.repCfg, plan.extraTarget.account);
          const pe = await paymentForInvoice(salesErpAuth(), {
            invoice: newInvoice,
            amount: plan.after.extra.amount,
            target: plan.extraTarget,
            ref: "",
            marker: payMarker(newInvoice, 90),
            date: plan.date.new,
            remarks: `✏️ زيادة بعد تعديل الفاتورة ${req.invoice} — ${plan.rep?.name ?? ""} — ${actor.by}`,
          });
          done.push({ doctype: "Payment Entry", name: pe });
        } catch (e) {
          error = `${error ? `${error} · ` : ""}الفاتورة اتعدلت بس الدفعة الجديدة (${fmt(plan.after.extra.amount)}) ما اتسجلتش — سجّلها من «💵 آجل ← مدفوع»: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
    }
  } catch (e) {
    // وقع في الإلغاء نفسه: اللي اتلغى يرجع - failed during the cancels: what was cancelled comes back
    error = `${arabicErpError(e)} — ${cancelled.length ? await restore(plan, cancelled, refMap) : "مفيش حاجة اتغيرت"}`;
  }

  // مستند لسه ملغي من غير نسخة = السجل بيفضل عشان يرجع - a doc still without a copy = the record stays so it is put back
  if (cancelled.every((d) => refMap.has(d.name) || (newInvoice && (plan.cuts.get(d.name) ?? 1) <= 0.009) || plan.merged.returns.includes(d.name) || plan.merged.addons.includes(d.name))) await endChange(lockKey).catch(() => {});

  // 5) Neon بيمشي ورا الرقم الجديد - Neon follows the new number
  if (newInvoice) {
    try {
      await followNewNumbers(refMap, plan);
    } catch (e) {
      error = `${error ? `${error} · ` : ""}Neon: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  // 6) رصيد العميل لازم يبقى زي المتوقع - the customer's balance must be the expected one
  const after = await partyBalance(plan.customer.id).catch(() => NaN);
  if (Number.isFinite(after) && Math.abs(after - plan.customer.expected) > 0.009) error = `${error ? `${error} · ` : ""}⚠️ رصيد العميل ${fmt(after)} مش زي المتوقع ${fmt(plan.customer.expected)} — راجع ERPNext`;
  await sql.query(`UPDATE ${EDITS_TABLE} SET status = $2, error = $3, invoice = $4, docs = $5::jsonb, details = $6::jsonb, done_at = now() WHERE id = $1`, [
    editId,
    newInvoice ? "done" : "failed",
    error,
    newInvoice ?? req.invoice,
    JSON.stringify(done),
    JSON.stringify(detailsOf(plan, newInvoice)),
  ]);
  if (plan.repCfg) forgetRepLists(plan.repCfg.id);
  return { ok: !!newInvoice && !error, newInvoice, docs: done, error, balance: Number.isFinite(after) ? { expected: plan.customer.expected, after } : null, preview };
}

// ↩️ كل اللي اتلغى بيرجع من النسخ المحفوظة (الفاتورة الأول، بعدها المرتجع / الإضافة، بعدها الدفعات) - restore from the saved copies
const restoreOrder = <T extends { doctype: string; name: string }>(plan: Plan, docs: T[]): T[] => [...docs.filter((d) => d.name === plan.invoice), ...docs.filter((d) => d.doctype === "Sales Invoice" && d.name !== plan.invoice), ...docs.filter((d) => d.doctype === "Payment Entry")];
async function restore(plan: Plan, cancelled: { doctype: string; name: string }[], refMap: Map<string, string>): Promise<string> {
  const back: string[] = [];
  const failed: string[] = [];
  for (const d of restoreOrder(plan, cancelled)) {
    const s = plan.snaps.get(d.name)!;
    const date = String(s.doc.posting_date).slice(0, 10);
    const copy = copyOf(s.doc, date, "↩️ رجع زي ما كان بعد فشل التعديل", date, refMap);
    if (d.doctype === "Sales Invoice" && copy.return_against && refMap.has(String(copy.return_against))) copy.return_against = refMap.get(String(copy.return_against));
    if (d.doctype === "Sales Invoice" && typeof copy.remarks === "string") for (const [o, n] of Array.from(refMap)) copy.remarks = (copy.remarks as string).split(o).join(n);
    try {
      const made = await amendSafely(d.doctype, copy, s.translate);
      refMap.set(d.name, made.name);
      back.push(`${d.name} ← ${made.name}`);
    } catch (e) {
      failed.push(`${d.name} (${e instanceof Error ? e.message.slice(0, 100) : e})`);
    }
    await pause(250);
  }
  return failed.length ? `⚠️ رجع: ${back.join("، ") || "—"} · مرجعش (Amend + Submit من ERPNext): ${failed.join("، ")}` : `كل حاجة رجعت زي ما كانت (${back.join("، ")})`;
}

// 🗂️ سجلات Neon على الرقم الجديد - Neon records on the new numbers
async function followNewNumbers(refMap: Map<string, string>, plan: Plan) {
  const url = basketDatabaseUrl();
  if (!url) return;
  const sql = neon(url);
  const has = async (t: string) => !!((await sql.query(`SELECT to_regclass($1) AS t`, [t])) as { t: string | null }[])[0]?.t;
  const inv = refMap.get(plan.invoice);
  if (!inv) return;
  for (const [table, col] of [["rep_transfers", "invoice"], ["rep_cancel_requests", "invoice"], [EDITS_TABLE, "invoice"], ["invoice_payment_changes", "invoice"]] as const) {
    if (await has(table)) await sql.query(`UPDATE ${table} SET ${col} = $2 WHERE ${col} = $1`, [plan.invoice, inv]);
  }
  if (await has("rep_invoice_addons")) {
    await sql.query(`UPDATE rep_invoice_addons SET original = $2 WHERE original = $1`, [plan.invoice, inv]);
    // 🔗 الإضافة اللي اتدمجت: متتعدش تاني في «التعديلات» - a merged add-on: no longer listed as news
    if (plan.merged.addons.length) await sql.query(`UPDATE rep_invoice_addons SET seen_at = COALESCE(seen_at, now()), seen_by = COALESCE(seen_by, 'دمج') WHERE addon = ANY($1::text[])`, [plan.merged.addons]);
  }
  for (const [old, now] of Array.from(refMap)) {
    if (old === plan.invoice) continue;
    if (await has("wallet_confirmations")) await sql.query(`UPDATE wallet_confirmations SET pe = $2 WHERE pe = $1`, [old, now]);
    if (await has("invoice_payment_changes")) await sql.query(`UPDATE invoice_payment_changes SET pe = $2 WHERE pe = $1`, [old, now]);
  }
}

const totalsOut = (t: Totals) => ({ total: t.total, discount: t.discount, paid: t.paid, remaining: t.remaining });
function summaryOf(p: Plan): string {
  const diff = r2(p.after.totals.total - p.before.totals.total);
  return p.merge
    ? `🔗 دمج ${[...p.merged.returns, ...p.merged.addons].join(" + ")} في ${p.invoice} — الإجمالي ${fmt(p.after.totals.total)}`
    : `✏️ تعديل ${p.invoice}: ${fmt(p.before.totals.total)} ← ${fmt(p.after.totals.total)}${diff ? ` (${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))})` : ""}${p.after.credit > 0 ? ` · رصيد للعميل ${fmt(p.after.credit)}` : ""}`;
}
function detailsOf(p: Plan, newInvoice: string | null) {
  return {
    from: p.invoice,
    to: newInvoice ?? undefined,
    amend: {
      before: p.before.lines,
      after: p.after.lines,
      payments: p.payments.map((x) => ({ pe: x.pe, before: x.before, after: x.after })),
      credit: p.after.credit,
      extra: p.after.extra,
      merged: p.merged,
      date: p.date,
    },
  };
}

// ===== 🔗 كل الفواتير اللي عليها مرتجع / إضافة من يوم - every invoice with a return / add-on since a day =====
export async function mergeCandidates(since: string): Promise<{ invoice: string; customer: string; rep: string | null; returns: string[]; addons: string[] }[]> {
  const [rets, adds] = await Promise.all([
    list<{ name: string; return_against: string }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["posting_date", ">=", since], ["return_against", "is", "set"]], fields: ["name", "return_against"] }),
    list<{ name: string; remarks: string }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 0], ["posting_date", ">=", since], ["remarks", "like", "%إضافة على فاتورة %"]], fields: ["name", "remarks"] }),
  ]);
  const map = new Map<string, { returns: string[]; addons: string[] }>();
  const get = (n: string) => map.get(n) ?? (map.set(n, { returns: [], addons: [] }), map.get(n)!);
  for (const r of rets) get(r.return_against).returns.push(r.name);
  for (const a of adds) {
    const orig = /إضافة على فاتورة ([A-Za-z0-9][A-Za-z0-9-]*)/.exec(String(a.remarks))?.[1];
    if (orig && orig !== a.name) get(orig).addons.push(a.name);
  }
  if (!map.size) return [];
  const sis = await list<{ name: string; customer_name: string; docstatus: number; is_return: number; set_warehouse: string | null }>({ doctype: "Sales Invoice", filters: [["name", "in", Array.from(map.keys())]], fields: ["name", "customer_name", "docstatus", "is_return", "set_warehouse"] });
  return sis
    .filter((s) => Number(s.docstatus) === 1 && Number(s.is_return) === 0)
    .map((s) => ({ invoice: s.name, customer: s.customer_name, rep: s.set_warehouse ? repOfWarehouse(s.set_warehouse)?.name ?? null : null, ...map.get(s.name)! }));
}
export const repForId = (id: string) => repById(id);
