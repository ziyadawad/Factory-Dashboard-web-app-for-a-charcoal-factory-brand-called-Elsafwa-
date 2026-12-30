// المبيعات: صفحة مبيعات المناديب وصفحة الموزعين - sales: the reps page and the distributors page
// قراية بس من ERPNext (Sales Invoice المعتمدة) - read-only from ERPNext (submitted Sales Invoices)
import { docActors } from "./doc-actor";
import { discountDeltasBetween, editsOfInvoices, type EditRow } from "./invoice-edit-store";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpDocUrl, erpPost, erpToday } from "./erp";
import { isMonth, monthBoundsOf } from "./month";
import { aliasText } from "./rep-alias";
import { packetErrors } from "./factory-split";
import { customerStore } from "./customer-store";
import { MOVE_DIST, MOVE_FACTORY } from "./customer-types";
import {
  DebtCustomer,
  DebtInvoice,
  DistributorSales,
  Distributors,
  FactorySplit,
  ProductPackets,
  RepDay,
  RepDebt,
  RepDebtSummary,
  RepDetails,
  RepInvoice,
  RepSales,
  RepYear,
  RepYearMonth,
  SalesReps,
} from "./types";
import { noCache } from "./no-cache";
import { lastWrite } from "./last-write";

const sales = dashboardConfig.sales;

// ===== التواريخ - dates (YYYY-MM-DD, Cairo) =====

const pad = (n: number) => String(n).padStart(2, "0");

// أول يوم في الشهر ده وفي الشهر اللي فات - first day of this month and of last month
function monthBounds(today: string) {
  const [year, month] = today.split("-").map(Number);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return {
    month: today.slice(0, 7),
    monthStart: `${today.slice(0, 7)}-01`,
    prevMonth: `${prevYear}-${pad(prevMonth)}`,
    prevMonthStart: `${prevYear}-${pad(prevMonth)}-01`,
  };
}

// عدد الأيام بين تاريخين - whole days between two dates
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

// ===== الأصناف ← المنتج - item code -> product =====

// كل صنف معبأ ← رقم المنتج في sales.products (الأكواد من erp.stock.packaged) - item code -> product index
export function productOfItem(): Map<string, number> {
  const map = new Map<string, number>();
  sales.products.forEach((product, index) => {
    const variants = dashboardConfig.erp.stock.packaged[product.stockName] ?? {};
    for (const field of Object.values(variants)) {
      if (field.source === "erp") for (const code of field.itemCodes) map.set(code, index);
    }
  });
  return map;
}

// كل صنف كرتونة ← رقمه في sales.cartons (النوع "كامل") - carton item code -> index in sales.cartons
export function cartonOfItem(): Map<string, number> {
  const map = new Map<string, number>();
  sales.cartons.forEach((carton, index) => {
    const field = dashboardConfig.erp.stock.packaged[carton.stockName]?.["كامل"];
    if (field?.source === "erp") for (const code of field.itemCodes) map.set(code, index);
  });
  return map;
}

export const packetsOf = (itemCode: string, stockQty: number) => stockQty * (sales.packetsPerUnit[itemCode] ?? 1);

const emptyProducts = (): ProductPackets[] => sales.products.map((p) => ({ label: p.label, packets: 0 }));

// اسم الصنف من prices.products (نفس مصدر /prices وتطبيق المناديب) بكود ERPNext، وإلا الاسم القديم من الكونفج
// The item's name from prices.products (same source as /prices and the rep app) by ERPNext code, else the config label
const nameByCode = new Map(dashboardConfig.prices.products.map((p) => [p.itemCode, p.name]));
const variantName = (stockName: string, variant: string, fallback: string) => {
  const field = dashboardConfig.erp.stock.packaged[stockName]?.[variant];
  const code = field?.source === "erp" ? field.itemCodes[0] : undefined;
  return (code && nameByCode.get(code)) || fallback;
};
// صف الكارت الأول (العادي: صغير / وسط / كبير / جامبو / 3 كيلو) والتاني (الكامل: ربع / نص / كيلو / 2 كيلو)
// The card's first row (regular items) and second row (the full packs)
export const regularLabels = (): string[] => sales.products.map((p) => variantName(p.stockName, "عادي", p.label));
export const cartonLabels = (): string[] => sales.cartons.map((c) => variantName(c.stockName, "كامل", c.label));

const round = (value: number) => Math.round(value);

// تارجت المندوب لشهر: monthTargets["YYYY-MM"] لو موجود، وإلا target بتاعه، وإلا التارجت العام
// A rep's target for a month: monthTargets["YYYY-MM"] if set, else the rep's target, else the global one
export function repTarget(rep: (typeof sales.reps)[number], month: string): number {
  return rep.monthTargets?.[month] ?? rep.target ?? sales.monthlyTarget;
}
const money = (value: number) => Math.round(value * 100) / 100;

// get_list بـ POST (القوايم أطول من الـ URL) - get_list over POST (the lists are too long for a URL)
async function getList<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", {
    doctype: "Sales Invoice",
    limit_page_length: 0,
    ...body,
  });
  return message;
}

// ===== المناديب / المصنع: التعريف الواحد لكل الصفحات - reps / factory: the one definition every page uses =====
// المناديب = كل بيع من مخازن العربيات الأربعة (مهما كان العميل)، والمصنع = أي بيع تاني. الإجمالي = الاتنين
// Reps = every sale from the 4 van warehouses (whoever the customer is); the factory = every other sale. Total = both
const VAN_WAREHOUSES = sales.reps.map((r) => r.warehouse);
const isFactoryWarehouse = (warehouse: string) => warehouse === sales.factory.warehouse;
const soldFrom = (warehouse: string): [string, string, string, string | string[]] =>
  isFactoryWarehouse(warehouse) ? ["Sales Invoice Item", "warehouse", "not in", VAN_WAREHOUSES] : ["Sales Invoice Item", "warehouse", "=", warehouse];

export type FactoryKind = keyof FactorySplit;
export const factoryKindOf = (isDistributor: boolean, hasRep: boolean): FactoryKind => (isDistributor ? "distributors" : hasRep ? "other" : "factory");
// نوع كل عميل اشترى من المصنع، بنفس قاعدة صفحة العملاء (repId / isDistributor) من غير تحميل كل الفواتير
// Each factory buyer's kind, by the customers page's own rule (repId / isDistributor), without loading every invoice
export async function factoryKinds(customers: { id: string; group: string | null }[]): Promise<Map<string, FactoryKind>> {
  const cfg = dashboardConfig.customers;
  const ids = Array.from(new Set(customers.map((c) => c.id)));
  if (!ids.length) return new Map();
  const [bought, pins] = await Promise.all([
    getList<{ customer: string }>({
      filters: [
        ["docstatus", "=", 1],
        ["is_return", "=", 0],
        ["customer", "in", ids],
        ["Sales Invoice Item", "warehouse", "in", VAN_WAREHOUSES],
      ],
      fields: ["customer"],
      group_by: "customer",
    }),
    Promise.resolve(customerStore()?.pinsAt()).catch((error) => {
      console.error("[sales] customer pins failed:", error instanceof Error ? error.message : error);
      return undefined;
    }),
  ]);
  const fromVan = new Set(bought.map((b) => b.customer));
  const groups = new Map(customers.map((c) => [c.id, c.group?.trim() ?? ""]));
  const repIds = new Set(sales.reps.map((r) => r.id));
  return new Map(
    ids.map((id): [string, FactoryKind] => {
      const override = repIds.has(cfg.repOverrides[id]);
      const pin = cfg.repOverrides[id] ? undefined : pins?.get(id)?.rep;
      if (pin === MOVE_DIST) return [id, "distributors"];
      if (pin === MOVE_FACTORY) return [id, "factory"];
      if (pin && repIds.has(pin)) return [id, "other"];
      return [id, factoryKindOf(cfg.distributors.includes(id) || cfg.distributorGroups.includes(groups.get(id) ?? ""), override || fromVan.has(id))];
    })
  );
}
async function factorySplitBetween(from: string, to: string): Promise<FactorySplit> {
  const child = "`tabSales Invoice Item`";
  const rows = await getList<{ customer: string; customer_group: string | null; item_code: string; qty: number | null }>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
      soldFrom(sales.factory.warehouse),
      ["Sales Invoice Item", "item_code", "in", Array.from(productOfItem().keys())],
    ],
    fields: ["customer", "customer_group", `${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`],
    group_by: `customer, customer_group, ${child}.item_code`,
  });
  const kinds = await factoryKinds(rows.map((r) => ({ id: r.customer, group: r.customer_group })));
  const out: FactorySplit = { distributors: 0, factory: 0, other: 0 };
  for (const r of rows) out[kinds.get(r.customer) ?? "other"] += packetsOf(r.item_code, Number(r.qty ?? 0));
  return { distributors: round(out.distributors), factory: round(out.factory), other: round(out.other) };
}

// ===== المناديب - reps =====

type RepRow = { posting_date: string; warehouse: string; item_code: string; qty: number };

// طلب واحد متجمع: باكتات كل يوم × مخزن عربية × صنف من أول الشهر اللي فات لحد آخر اليوم المطلوب
// (stock_qty في المرتجع بالسالب فبيتطرح لوحده)
// One grouped request: stock qty per day × van warehouse × item from last month's start to the range end
// (return lines have a negative stock_qty, so they subtract by themselves)
// ↩️ مرتجع أداة التعديل بيتحسب على يوم فاتورته الأصلية (زي التقرير اليومي وتفاصيل المندوب): بنشيله من يوم تسجيله ونحطه على
// يوم الفاتورة - a tool return counts on its original invoice's day (like the daily report and the rep details)
async function loadRepRows(from: string, to: string): Promise<RepRow[]> {
  const [rows, shifts] = await Promise.all([
    loadRepRowsRaw(from, to),
    toolReturnShifts(from, to).catch((error) => {
      console.error("[erp] tool return shifts failed:", error instanceof Error ? error.message : error);
      return [] as RepRow[];
    }),
  ]);
  if (!shifts.length) return rows;
  const key = (r: RepRow) => `${String(r.posting_date).slice(0, 10)}|${r.warehouse}|${r.item_code}`;
  const out = new Map(rows.map((r) => [key(r), { ...r, posting_date: String(r.posting_date).slice(0, 10) }]));
  for (const s of shifts) {
    const k = key(s);
    const cur = out.get(k);
    if (cur) cur.qty = (cur.qty ?? 0) + (s.qty ?? 0);
    else out.set(k, { ...s });
  }
  return Array.from(out.values());
}
// تصحيحات الصفوف: (−) على يوم تسجيل المرتجع و (+) على يوم الفاتورة، جوه الفترة بس - row corrections: off the return's posting
// day, onto the invoice's day, inside the range only
async function toolReturnShifts(from: string, to: string): Promise<RepRow[]> {
  const child = "`tabSales Invoice Item`";
  const rets = await getList<{ name: string; posting_date: string; return_against: string; warehouse: string; item_code: string; qty: number }>({
    filters: [
      ["docstatus", "=", 1],
      ["is_return", "=", 1],
      ["posting_date", ">=", from],
      ["remarks", "like", "%inv-edit:%"],
      ["Sales Invoice Item", "warehouse", "in", sales.reps.map((r) => r.warehouse)],
    ],
    fields: ["name", "posting_date", "return_against", "remarks", `${child}.warehouse as warehouse`, `${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`],
    group_by: `name, ${child}.warehouse, ${child}.item_code`,
  });
  const tool = rets.filter((r) => /\[inv-edit:\d{6}\]/.test(String((r as { remarks?: string }).remarks ?? "")) && r.return_against);
  if (!tool.length) return [];
  const { invoiceDates } = await import("./correction-days");
  const days = await invoiceDates(tool.map((r) => r.return_against));
  const out: RepRow[] = [];
  for (const r of tool) {
    const posted = String(r.posting_date).slice(0, 10);
    const day = days.get(r.return_against);
    if (!day || day === posted) continue;
    const qty = Number(r.qty ?? 0);
    if (posted <= to) out.push({ posting_date: posted, warehouse: r.warehouse, item_code: r.item_code, qty: -qty });
    if (day >= from && day <= to) out.push({ posting_date: day, warehouse: r.warehouse, item_code: r.item_code, qty });
  }
  return out;
}
async function loadRepRowsRaw(from: string, to: string): Promise<RepRow[]> {
  const child = "`tabSales Invoice Item`";
  return getList<RepRow>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
      ["Sales Invoice Item", "warehouse", "in", sales.reps.map((r) => r.warehouse)],
      ["Sales Invoice Item", "item_code", "in", Array.from(productOfItem().keys())],
    ],
    fields: [
      "posting_date",
      `${child}.warehouse as warehouse`,
      `${child}.item_code as item_code`,
      `sum(${child}.stock_qty) as qty`,
    ],
    group_by: `posting_date, ${child}.warehouse, ${child}.item_code`,
  });
}

// month / prevMonth للشهر المختار ("الشهر اللي فات" نسبي ليه) - the picked month and its previous month
export function repsFrom(rows: RepRow[], month: string, prevMonth: string, debts: Map<string, RepDebt> | null = null): Omit<SalesReps, "offline"> {
  const products = productOfItem();
  const cartonIndex = cartonOfItem();
  const reps: RepSales[] = sales.reps.map((rep) => {
    const own = rows.filter((row) => row.warehouse === rep.warehouse);
    const breakdown = emptyProducts();
    // الإجمالي بالباكت زي الأول (الكراتين جواه)، والصف الأول من غير الكراتين - packet total as before (cartons included); row 1 without cartons
    const regular: ProductPackets[] = regularLabels().map((label) => ({ label, packets: 0 }));
    const cartons: ProductPackets[] = cartonLabels().map((label) => ({ label, packets: 0 }));
    const byDay = new Map<string, number>();
    let lastMonthPackets = 0;
    for (const row of own) {
      const index = products.get(row.item_code);
      if (index === undefined) continue;
      const packets = packetsOf(row.item_code, row.qty ?? 0);
      const date = String(row.posting_date).slice(0, 10);
      if (date.startsWith(prevMonth)) lastMonthPackets += packets;
      if (!date.startsWith(month)) continue;
      breakdown[index].packets += packets;
      const carton = cartonIndex.get(row.item_code);
      if (carton === undefined) regular[index].packets += packets;
      else cartons[carton].packets += row.qty ?? 0;
      byDay.set(date, (byDay.get(date) ?? 0) + packets);
    }
    const sellingDays = Array.from(byDay.entries()).filter(([, packets]) => packets > 0);
    const last = sellingDays.sort(([a], [b]) => b.localeCompare(a))[0];
    const monthPackets = round(breakdown.reduce((sum, p) => sum + p.packets, 0));
    return {
      name: rep.name,
      van: rep.van,
      target: repTarget(rep, month),
      monthPackets,
      products: regular.map((p) => ({ ...p, packets: round(p.packets) })),
      cartons: cartons.map((c) => ({ ...c, packets: round(c.packets) })),
      lastDay: last ? { date: last[0], packets: round(last[1]) } : null,
      sellingDays: sellingDays.length,
      lastMonthPackets: round(lastMonthPackets),
      isTop: false,
      debt: debts ? debtSummary(debts.get(rep.warehouse)) : null,
    };
  });
  const best = Math.max(0, ...reps.map((r) => r.monthPackets));
  for (const rep of reps) rep.isTop = best > 0 && rep.monthPackets === best;
  return {
    month,
    reps,
    totalPackets: reps.reduce((sum, r) => sum + r.monthPackets, 0),
    totalTarget: reps.reduce((sum, r) => sum + r.target, 0),
    totalDebt: debts ? money(reps.reduce((sum, r) => sum + (r.debt?.amount ?? 0), 0)) : null,
  };
}

// ===== المديونية برّه - outstanding debt =====
// كل الفواتير المعتمدة اللي لسه عليها فلوس (أي تاريخ)، متقسمة على المناديب بمخزن العربية زي الكروت.
// المرتجعات (Credit Note) اللي لسه مخصومتش outstanding بتاعها بالسالب فبتطرح لوحدها.
// الدفعات اللي مش متربطة بفواتير (Payment Entry فيها unallocated_amount) بتتخصم من مديونية العميل:
// بتتوزع على أقدم فواتيره المفتوحة الأول (من أي مخزن) زي ما Payment Reconciliation في ERPNext بيعمل.
// Every submitted invoice with money still due (any date), split by van warehouse like the cards.
// Unallocated credit notes have a negative outstanding, so they subtract by themselves.
// Payments not linked to invoices (Payment Entry unallocated_amount) are deducted per customer, applied to
// the customer's oldest open invoices first (any warehouse), the way ERPNext Payment Reconciliation would.

type DebtRow = {
  name: string;
  customer: string;
  customer_name: string | null;
  posting_date: string;
  is_return: number;
  grand_total: number;
  rounded_total: number | null;
  outstanding_amount: number;
  warehouse: string | null;
};

// كل الفواتير المفتوحة (أي مخزن، عشان الدفعات تتوزع على أقدم فواتير العميل كلها): صف لكل (فاتورة × مخزن)
// Every open invoice (any warehouse, so payments go to the customer's oldest invoices overall): a row per (invoice × warehouse)
async function loadDebtRows(): Promise<DebtRow[]> {
  const child = "`tabSales Invoice Item`";
  const { receivableAccount } = await import("./debt-match");
  return getList<DebtRow>({
    filters: [
      ["docstatus", "=", 1],
      ["debit_to", "=", await receivableAccount()],
      ["outstanding_amount", "!=", 0],
    ],
    fields: [
      "name",
      "customer",
      "customer_name",
      "posting_date",
      "is_return",
      "grand_total",
      "rounded_total",
      "outstanding_amount",
      `${child}.warehouse as warehouse`,
    ],
    group_by: `name, ${child}.warehouse`,
    order_by: "posting_date asc, name asc",
  });
}

// رصيد كل عميل على حساب العملاء من دفتر الأستاذ (الملغي برّه) - every customer's receivable balance from the ledger (cancelled excluded)
export async function receivableBalances(): Promise<Map<string, number>> {
  const { receivableAccount } = await import("./debt-match");
  const rows = await getList<{ party: string; d: number | null; c: number | null }>({
    doctype: "GL Entry",
    filters: [["account", "=", await receivableAccount()], ["party_type", "=", "Customer"], ["is_cancelled", "=", 0]],
    fields: ["party", "sum(debit) as d", "sum(credit) as c"],
    group_by: "party",
  });
  return new Map(rows.map((r) => [r.party, money((r.d ?? 0) - (r.c ?? 0))]));
}

// 💳 المرجع = رصيد العميل في ERPNext: اللي مش متربط = المفتوح على فواتيره − رصيده. فمجموع الباقي على الفواتير بعد التوزيع = الرصيد
// دايما (دفعة / قيد / مرتجع، أي نوع). بالسالب = عليه رصيد من غير فاتورة (قيد / رد فلوس)
// The reference = the customer's ERPNext balance: unlinked = open on his invoices − his balance. So what is left on the invoices
// after the allocation always adds up to the balance (payment / journal / credit note, whatever it is). Negative = he owes money
// with no invoice behind it (a journal / a refund)
export async function loadUnlinkedPayments(): Promise<Map<string, number>> {
  const { receivableAccount } = await import("./debt-match");
  const [open, balances] = await Promise.all([
    getList<{ customer: string; amount: number }>({
      filters: [["docstatus", "=", 1], ["outstanding_amount", "!=", 0], ["debit_to", "=", await receivableAccount()]],
      fields: ["customer", "sum(outstanding_amount) as amount"],
      group_by: "customer",
    }),
    receivableBalances(),
  ]);
  const credit = new Map<string, number>();
  for (const r of open) credit.set(r.customer, r.amount ?? 0);
  for (const [party, b] of Array.from(balances)) credit.set(party, (credit.get(party) ?? 0) - b);
  for (const [party, v] of Array.from(credit)) credit.set(party, money(v));
  return credit;
}

const AGING = [
  { label: "0–7 أيام", max: 7 },
  { label: "8–30 يوم", max: 30 },
  { label: "أكتر من 30 يوم", max: Infinity },
];

type OpenInvoice = { row: DebtRow; van: string | null; date: string; outstanding: number; unlinked: number };

// مديونية كل مخزن عربية - each van warehouse's debt
function debtsFrom(rows: DebtRow[], unlinked: Map<string, number>, today: string): Map<string, RepDebt> {
  const warningDays = sales.debtWarningDays;
  const vans = new Set(sales.reps.map((r) => r.warehouse));

  // فاتورة واحدة لكل اسم، ومخزن العربية لو أي سطر منها من عربية - one entry per invoice, with its van if any line is from one
  const invoices = new Map<string, OpenInvoice>();
  for (const row of rows) {
    const van = row.warehouse && vans.has(row.warehouse) ? row.warehouse : null;
    const existing = invoices.get(row.name);
    if (existing) {
      existing.van ??= van;
      continue;
    }
    const outstanding = money(row.outstanding_amount ?? 0);
    invoices.set(row.name, { row, van, date: String(row.posting_date).slice(0, 10), outstanding, unlinked: 0 });
  }

  // الدفعات والمرتجعات اللي مش متربطة: على أقدم فواتير العميل المفتوحة الأول (فالمديونية عمرها ما تبقى بالسالب)
  // Unlinked payments and credit notes: oldest open invoices first (so a debt never goes negative)
  const byCustomer = new Map<string, OpenInvoice[]>();
  const credits = new Map(unlinked);
  for (const invoice of Array.from(invoices.values())) {
    const customer = invoice.row.customer;
    if (invoice.outstanding < 0) {
      credits.set(customer, (credits.get(customer) ?? 0) - invoice.outstanding);
      invoice.outstanding = 0;
      continue;
    }
    const list = byCustomer.get(customer) ?? [];
    list.push(invoice);
    byCustomer.set(customer, list);
  }
  for (const [customer, list] of Array.from(byCustomer.entries())) {
    let credit = credits.get(customer) ?? 0;
    if (credit <= 0) continue;
    list.sort((a, b) => a.date.localeCompare(b.date) || a.row.name.localeCompare(b.row.name));
    for (const invoice of list) {
      if (credit <= 0) break;
      const applied = Math.min(credit, invoice.outstanding);
      invoice.unlinked = money(applied);
      invoice.outstanding = money(invoice.outstanding - applied);
      credit -= applied;
    }
  }

  const result = new Map<string, RepDebt>();
  for (const rep of sales.reps) {
    const customers = new Map<string, DebtCustomer>();
    const aging = AGING.map((b) => ({ ...b, amount: 0, invoices: 0 }));
    for (const open of Array.from(invoices.values())) {
      if (open.van !== rep.warehouse) continue;
      const { row, date, outstanding } = open;
      let customer = customers.get(row.customer);
      if (!customer) {
        customer = { id: row.customer, customer: aliasText(row.customer_name || row.customer), amount: 0, openInvoices: 0, oldest: null, unlinkedApplied: 0, invoices: [] };
        customers.set(row.customer, customer);
      }
      if (outstanding === 0) continue; // اتغطت بدفعة أو مرتجع مش متربط - covered by an unlinked payment or credit note
      const daysAgo = Math.max(0, daysBetween(date, today));
      const total = money(row.rounded_total || row.grand_total || 0);
      const invoice: DebtInvoice = {
        id: row.name,
        date,
        daysAgo,
        isReturn: !!row.is_return,
        total,
        paid: money(total - outstanding),
        unlinked: open.unlinked,
        outstanding,
        url: erpDocUrl("Sales Invoice", row.name),
      };
      customer.unlinkedApplied += open.unlinked; // على اللي لسه مفتوح بس - on the ones still open only
      customer.invoices.push(invoice);
      customer.amount += outstanding;
      if (outstanding > 0) {
        customer.openInvoices += 1;
        if (!customer.oldest || date < customer.oldest.date) customer.oldest = { date, daysAgo };
      }
      const bucket = aging.find((b) => daysAgo <= b.max)!;
      bucket.amount += outstanding;
      if (outstanding > 0) bucket.invoices += 1;
    }
    const list = Array.from(customers.values())
      .map((c) => ({
        ...c,
        amount: money(c.amount),
        unlinkedApplied: money(c.unlinkedApplied),
        invoices: c.invoices.sort((a, b) => a.date.localeCompare(b.date)),
      }))
      .filter((c) => c.amount !== 0 || c.openInvoices > 0)
      .sort((a, b) => b.amount - a.amount);
    result.set(rep.warehouse, {
      amount: money(list.reduce((sum, c) => sum + c.amount, 0)),
      customers: list.filter((c) => c.amount > 0).length,
      unlinkedApplied: money(Array.from(customers.values()).reduce((sum, c) => sum + c.unlinkedApplied, 0)),
      warningDays,
      aging: aging.map(({ label, amount, invoices }) => ({ label, amount: money(amount), invoices })),
      list,
    });
  }
  return result;
}

// اللي بيظهر على الكارت - what the card shows
function debtSummary(debt: RepDebt | undefined): RepDebtSummary | null {
  if (!debt) return null;
  return {
    amount: debt.amount,
    customers: debt.customers,
    overdue: debt.list.some((c) => c.oldest !== null && c.oldest.daysAgo > debt.warningDays),
  };
}

// كاش 60 ثانية للمديونية (الكروت واللوحة بيستخدموا نفس النتيجة) - 60 s cache shared by the cards and the panel
let debtCache: { at: number; today: string; value: Map<string, RepDebt> } | null = null;
let debtInFlight: Promise<Map<string, RepDebt>> | null = null;
let debtStarted = 0;

export async function repDebts(today: string): Promise<Map<string, RepDebt>> {
  if (debtCache && debtCache.today === today && !noCache(debtCache.at) && Date.now() - debtCache.at < sales.cacheSeconds * 1000) return debtCache.value;
  // تحميل بدأ قبل آخر عملية = أرقامه قديمة: منستناهوش - a load that began before the last action has old figures: not joined
  if (debtInFlight && debtStarted >= lastWrite()) return debtInFlight;
  const started = (debtStarted = Date.now());
  const mine: Promise<Map<string, RepDebt>> = Promise.all([loadDebtRows(), loadUnlinkedPayments()])
    .then(([rows, unlinked]) => {
      const value = debtsFrom(rows, unlinked, today);
      if (debtStarted === started) debtCache = { at: Date.now(), today, value };
      return value;
    })
    .finally(() => {
      if (debtInFlight === mine) debtInFlight = null;
    });
  return (debtInFlight = mine);
}

// المديونية لو فشلت متوقعش الصفحة: الكارت بيكتب "—" - a failed debt request never breaks the page: the card shows "—"
async function repDebtsOrNull(today: string): Promise<Map<string, RepDebt> | null> {
  try {
    return await repDebts(today);
  } catch (error) {
    console.error("[erp] sales debt failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

// ===== الموزعين - distributors =====

type DistributorRow = {
  name: string;
  customer: string;
  posting_date: string;
  is_return: number;
  grand_total: number;
  item_code: string | null;
  stock_qty: number | null;
};

// فواتير الموزعين بسطورها من أول الشهر اللي فات (طلب واحد) - distributors' invoices with their lines, one request
async function loadDistributorRows(today: string): Promise<DistributorRow[]> {
  const customers = sales.distributors.map((d) => d.customer).filter(Boolean);
  if (customers.length === 0) return [];
  const { prevMonthStart } = monthBounds(today);
  const child = "`tabSales Invoice Item`";
  return getList<DistributorRow>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", prevMonthStart],
      ["posting_date", "<=", today],
      ["customer", "in", customers],
    ],
    fields: [
      "name",
      "customer",
      "posting_date",
      "is_return",
      "grand_total",
      `${child}.item_code as item_code`,
      `${child}.stock_qty as stock_qty`,
    ],
  });
}

export function distributorsFrom(rows: DistributorRow[], today: string): Omit<Distributors, "offline"> {
  const { month, prevMonth } = monthBounds(today);
  const products = productOfItem();
  const list: DistributorSales[] = sales.distributors.map((distributor) => {
    const own = distributor.customer ? rows.filter((row) => row.customer === distributor.customer) : [];
    const breakdown = emptyProducts();
    // الفاتورة الواحدة بتيجي سطر لكل صنف: المبلغ مرة واحدة لكل فاتورة - one row per line: count each invoice's total once
    const invoices = new Map<string, { date: string; isReturn: boolean; amount: number; packets: number }>();
    let lastMonthPackets = 0;
    for (const row of own) {
      const date = String(row.posting_date).slice(0, 10);
      let invoice = invoices.get(row.name);
      if (!invoice) {
        invoice = { date, isReturn: !!row.is_return, amount: row.grand_total ?? 0, packets: 0 };
        invoices.set(row.name, invoice);
      }
      const index = row.item_code ? products.get(row.item_code) : undefined;
      if (index === undefined || !row.item_code) continue;
      const packets = packetsOf(row.item_code, row.stock_qty ?? 0);
      invoice.packets += packets;
      if (date.startsWith(prevMonth)) lastMonthPackets += packets;
      if (date.startsWith(month)) breakdown[index].packets += packets;
    }
    const all = Array.from(invoices.values());
    const thisMonth = all.filter((inv) => inv.date.startsWith(month));
    // آخر طلبية = آخر يوم فيه فاتورة بيع (مش مرتجع) - the last order = latest day with a sale (not a return)
    const orders = all.filter((inv) => !inv.isReturn);
    const lastDate = orders.reduce<string | null>((latest, inv) => (!latest || inv.date > latest ? inv.date : latest), null);
    const lastDay = orders.filter((inv) => inv.date === lastDate);
    return {
      name: distributor.name,
      linked: !!distributor.customer,
      featured: !!distributor.featured,
      fullHeight: !!distributor.fullHeight,
      monthPackets: round(breakdown.reduce((sum, p) => sum + p.packets, 0)),
      monthAmount: money(thisMonth.reduce((sum, inv) => sum + inv.amount, 0)),
      products: breakdown.map((p) => ({ ...p, packets: round(p.packets) })),
      invoiceCount: thisMonth.filter((inv) => !inv.isReturn).length,
      lastOrder: lastDate
        ? {
            date: lastDate,
            packets: round(lastDay.reduce((sum, inv) => sum + inv.packets, 0)),
            amount: money(lastDay.reduce((sum, inv) => sum + inv.amount, 0)),
            daysAgo: daysBetween(lastDate, today),
          }
        : null,
      lastMonthPackets: round(lastMonthPackets),
    };
  });
  return { month, list, totalPackets: list.reduce((sum, d) => sum + d.monthPackets, 0) };
}

// ===== كاش 60 ثانية + آخر نتيجة نجحت - 60 s cache + last good result =====

type Cached<T> = { at: number; month: string; value: T };

// البيع بيتسجل مرة في اليوم: ERPNext بيتسأل مرة كل cacheSeconds بالكتير، ولو فشل آخر نتيجة نجحت
// في نفس الشهر مع offline، ولو مفيش null (الصفحة تكتب "غير متصل")
// Sales change once a day: ERPNext is asked at most once per cacheSeconds; on failure the last good
// result of the same month is returned marked offline, else null ("غير متصل")
function cachedSection<T extends { month: string }>(key: string, load: (today: string) => Promise<T>) {
  let good: Cached<T> | null = null;
  let inFlight: Promise<T> | null = null;
  let started = 0;
  return async (results: { fromErp: boolean; failed: boolean; error?: string }[]): Promise<(T & { offline: boolean }) | null> => {
    const today = erpToday();
    const month = today.slice(0, 7);
    if (good && good.month === month && !noCache(good.at) && Date.now() - good.at < sales.cacheSeconds * 1000) {
      return { ...good.value, offline: false };
    }
    try {
      if (!inFlight || started < lastWrite()) {
        started = Date.now();
        const mine: Promise<T> = load(today).finally(() => {
          if (inFlight === mine) inFlight = null;
        });
        inFlight = mine;
      }
      const from = started;
      const value = await inFlight;
      if (from === started) good = { at: Date.now(), month, value };
      results.push({ fromErp: true, failed: false });
      return { ...value, offline: false };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const fallback = good?.month === month ? good.value : null;
      console.error(`[erp] ${key} failed, showing ${fallback ? "last good value" : '"غير متصل"'}:`, message);
      results.push({ fromErp: true, failed: true, error: message });
      return fallback && { ...fallback, offline: true };
    }
  };
}

// ✏️ قيود الخصم على فواتير (من سجل التعديلات) - discount JEs on invoices (from the edit log)
async function discountEditsOf(names: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const unique = Array.from(new Set(names));
  if (!unique.length) return out;
  const edits = await editsOfInvoices(unique).catch(() => new Map<string, EditRow[]>());
  edits.forEach((rows, name) => {
    const d = rows.filter((e) => e.kind === "discount" && e.status === "done").reduce((s, e) => s + e.amount, 0);
    if (Math.abs(d) > 0.004) out.set(name, money(d));
  });
  return out;
}

// خصومات فترة على فواتير المناديب المعتمدة - discounts on the reps' submitted invoices in a range
async function loadRepDiscounts(from: string, to: string): Promise<Map<string, number>> {
  const child = "`tabSales Invoice Item`";
  const rows = await getList<{ name: string; warehouse: string; discount_amount: number }>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
      ["discount_amount", "!=", 0],
      ["Sales Invoice Item", "warehouse", "in", sales.reps.map((r) => r.warehouse)],
    ],
    fields: ["name", "discount_amount", `${child}.warehouse as warehouse`],
    group_by: `name, ${child}.warehouse`,
  });
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.warehouse, (out.get(r.warehouse) ?? 0) + (Number(r.discount_amount) || 0));
  return out;
}

export const salesRepsSection = cachedSection("sales reps", async (today) => {
  const { month, prevMonth, prevMonthStart } = monthBounds(today);
  const [rows, debts, discounts, factory] = await Promise.all([
    loadRepRows(prevMonthStart, today),
    repDebtsOrNull(today),
    loadRepDiscounts(`${month}-01`, today).catch((error) => {
      console.error("[erp] rep discounts failed:", error instanceof Error ? error.message : error);
      return null;
    }),
    factorySales(month),
  ]);
  const result = repsFrom(rows, month, prevMonth, debts);
  // + ✏️ قيود الخصم على فواتير الشهر - + discount JEs on this month's invoices
  const edited = await discountDeltasBetween(`${month}-01`, today).catch(() => null);
  result.reps.forEach((r, i) => (r.monthDiscount = discounts ? money((discounts.get(sales.reps[i].warehouse) ?? 0) + (edited?.byRep.get(sales.reps[i].id) ?? 0)) : null));
  if (factory) void devCheckPackets("reps page", `${month}-01`, today, { reps: result.totalPackets, factory: factory.packets, split: factory.split });
  return { ...result, factory };
});

// باكتات المناديب في فترة (نفس حساب صفحة مبيعات المناديب) - the reps' packets in a date range (the reps page math)
export async function repPacketsBetween(from: string, to: string): Promise<number> {
  const products = productOfItem();
  const rows = await loadRepRows(from, to);
  return round(rows.reduce((n, r) => n + (products.has(r.item_code) ? packetsOf(r.item_code, r.qty ?? 0) : 0), 0));
}

// كل الباكت المبيوع في فترة: كل فواتير البيع المعتمدة (مناديب + موزعين + أي فاتورة تانية)، المرتجع بيتطرح
// (stock_qty بالسالب) - every packet sold in a date range: all submitted sales invoices (reps + distributors + any
// other invoice); returns subtract (negative stock_qty)
export async function allPacketsBetween(from: string, to: string): Promise<number> {
  const products = productOfItem();
  const child = "`tabSales Invoice Item`";
  const rows = await getList<{ item_code: string; qty: number | null }>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
      ["Sales Invoice Item", "item_code", "in", Array.from(products.keys())],
    ],
    fields: [`${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`],
    group_by: `${child}.item_code`,
  });
  return round(rows.reduce((n, r) => n + packetsOf(r.item_code, Number(r.qty ?? 0)), 0));
}

// 🧪 فحص وقت التطوير بس (مش بيشتغل على اللايف ومش بيظهر في أي شاشة): أرقام الصفحة ضد إجمالي متحسب لوحده من ERPNext
// والنتيجة في الـ terminal. split / total الناقصين بيتجابوا هنا. فاتورة اتسجلت في نفس الثانية ممكن تطلع فرق مؤقت
// Dev only (never on the live site, never on a screen): the page's numbers against a total asked for on its own from
// ERPNext; the result goes to the terminal. A missing split is fetched here. An invoice saved in that very second can
// show a passing difference
export async function devCheckPackets(page: string, from: string, to: string, n: { reps: number; factory: number; split?: FactorySplit | null }): Promise<string[]> {
  if (process.env.NODE_ENV === "production") return [];
  try {
    const [total, split] = await Promise.all([allPacketsBetween(from, to), n.split ?? factorySplitBetween(from, to)]);
    const errors = packetErrors({ ...n, total, split });
    if (errors.length) console.error(`[packets-check] ❌ ${page} ${from} → ${to}: ${errors.join(" | ")}`);
    else console.log(`[packets-check] ✅ ${page} ${from} → ${to}: reps ${n.reps} + factory ${n.factory} (${split.distributors} + ${split.factory} + ${split.other}) = ${total}`);
    return errors;
  } catch (error) {
    console.warn(`[packets-check] ${page}: not checked -`, error instanceof Error ? error.message : error);
    return [];
  }
}

// قيمة كل فواتير البيع المعتمدة في فترة (المرتجع بالسالب) - the value of every submitted sales invoice in a range (returns negative)
export async function salesValueBetween(from: string, to: string): Promise<number> {
  const rows = await getList<{ grand_total: number | null; rounded_total: number | null }>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
    ],
    fields: ["grand_total", "rounded_total"],
  });
  // − ✏️ قيود الخصم (المرتجع فاتورة بالسالب أصلاً) - minus discount JEs (a return is already a negative invoice)
  const edited = await discountDeltasBetween(from, to).catch(() => null);
  return rows.reduce((n, r) => n + (Number(r.rounded_total) || Number(r.grand_total) || 0), 0) - (edited?.total ?? 0);
}

// ===== مبيعات المناديب لشهر مختار (منتقي الشهر في الهيدر) - reps sales for a picked month (the header picker) =====
// نفس حساب الشهر الحالي بالظبط، بس للشهر المختار: "الشهر اللي فات" نسبي ليه، والمديونية دايماً لحد النهارده
// Exactly the current month's math, for the picked month: "last month" is relative to it, debt stays as of today
// كاش 60 ثانية لكل شهر + آخر نتيجة نجحت لكل شهر (زي cachedSection) - 60 s cache per month + last good per month
const repsMonthGood = new Map<string, { at: number; today: string; value: Omit<SalesReps, "offline"> }>();
const repsMonthInFlight = new Map<string, { started: number; work: Promise<SalesReps | null> }>();

export async function salesRepsForMonth(month: string): Promise<SalesReps | null> {
  const today = erpToday();
  const current = today.slice(0, 7);
  const safe = isMonth(month) && month <= current ? month : current;
  const key = `${safe}|${today}`;
  const hit = repsMonthGood.get(safe);
  if (hit && hit.today === today && !noCache(hit.at) && Date.now() - hit.at < sales.cacheSeconds * 1000) {
    return { ...hit.value, offline: false };
  }
  let pending = repsMonthInFlight.get(key);
  if (!pending || pending.started < lastWrite()) {
    const started = Date.now();
    const current = () => repsMonthInFlight.get(key)?.started === started;
    const work = (async () => {
      const bounds = monthBoundsOf(safe, today);
      const [rows, debts, discounts, factory] = await Promise.all([
        loadRepRows(bounds.prevMonthStart, bounds.monthEnd),
        repDebtsOrNull(today),
        loadRepDiscounts(bounds.monthStart, bounds.monthEnd).catch((error) => {
          console.error("[erp] rep discounts failed:", error instanceof Error ? error.message : error);
          return null;
        }),
        factorySales(safe),
      ]);
      const result = { ...repsFrom(rows, safe, bounds.prevMonth, debts), factory };
      result.reps.forEach((r, i) => (r.monthDiscount = discounts ? money(discounts.get(sales.reps[i].warehouse) ?? 0) : null));
      if (current()) repsMonthGood.set(safe, { at: Date.now(), today, value: result });
      if (factory) void devCheckPackets("reps page", bounds.monthStart, bounds.monthEnd, { reps: result.totalPackets, factory: factory.packets, split: factory.split });
      return { ...result, offline: false };
    })()
      .catch((error) => {
        console.error("[erp] sales reps month failed:", error instanceof Error ? error.message : error);
        const fallback = repsMonthGood.get(safe);
        return fallback && fallback.today === today ? { ...fallback.value, offline: true } : null;
      })
      .finally(() => current() && repsMonthInFlight.delete(key));
    pending = { started, work };
    repsMonthInFlight.set(key, pending);
  }
  return pending.work;
}
export const distributorsSection = cachedSection("distributors", async (today) =>
  distributorsFrom(await loadDistributorRows(today), today)
);

// ===== تفاصيل المندوب يوم بيوم (بتتجاب بس لما اللوحة تتفتح) - a rep's daily details (only when the panel opens) =====

type DetailRow = {
  name: string;
  customer: string;
  customer_name: string | null;
  posting_date: string;
  is_return: number;
  grand_total: number;
  discount_amount: number | null;
  item_code: string | null;
  stock_qty: number | null;
  owner: string | null;
  creation: string | null;
  remarks?: string | null;
  return_against?: string | null;
};
// ↩️ مرتجع اتعمل بأداة تعديل الفواتير: بيتحسب جوه فاتورته الأصلية على يومها - a tool return counts inside its original, on its day
const TOOL_RETURN = /\[inv-edit:\d{6}\]/;
const isToolReturn = (r: DetailRow) => !!r.is_return && TOOL_RETURN.test(r.remarks ?? "");

// سطور فواتير عربية المندوب في فترة (طلب واحد) - the van's invoice lines in a date range, one request
async function loadDetailRows(warehouse: string, from: string, to: string): Promise<DetailRow[]> {
  const child = "`tabSales Invoice Item`";
  return getList<DetailRow>({
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", from],
      ["posting_date", "<=", to],
      soldFrom(warehouse),
    ],
    fields: [
      "name",
      "customer",
      "customer_name",
      "posting_date",
      "is_return",
      "grand_total",
      "discount_amount",
      "owner",
      "creation",
      "remarks",
      `${child}.item_code as item_code`,
      `${child}.stock_qty as stock_qty`,
    ],
    order_by: "posting_date desc, name asc",
  });
}

// مرتجعات الأداة على فواتير الصفوف دي (أي يوم اتسجلت فيه) - tool returns against these rows' invoices (posted any day)
async function loadToolReturns(rows: DetailRow[]): Promise<DetailRow[]> {
  const names = Array.from(new Set(rows.filter((r) => !r.is_return).map((r) => r.name)));
  if (!names.length) return [];
  const child = "`tabSales Invoice Item`";
  return getList<DetailRow>({
    filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "in", names], ["remarks", "like", "%inv-edit:%"]],
    fields: ["name", "return_against", "customer", "customer_name", "posting_date", "is_return", "grand_total", "discount_amount", "owner", "creation", "remarks", `${child}.item_code as item_code`, `${child}.stock_qty as stock_qty`],
  });
}

// الأعمدة: الأصناف العادي (بالباكت) وبعدها الكراتين (بعددها) زي صفين الكارت - columns: regular products, then cartons, like the card's two chip rows
export const detailColumns = (): string[] => [...regularLabels(), ...cartonLabels()];

function detailsFrom(
  rep: (typeof sales.reps)[number],
  rows: DetailRow[],
  month: string,
  today: string,
  debt: RepDebt | null,
  names: Map<string, string>,
  months: string[],
  discountEdits: Map<string, number> = new Map(),
  toolReturns: DetailRow[] = []
): RepDetails {
  // اتسجلت إمتى ومين سجّلها (من غير أي تغيير في الأرقام) - when and by whom (numbers unchanged)
  const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  const entered = (row: DetailRow, date: string) => {
    const creation = String(row.creation ?? "").slice(0, 16);
    return {
      creation,
      owner: names.get(row.name) ?? names.get(row.owner ?? "") ?? row.owner ?? "",
      lateDays: creation ? Math.max(0, dayDiff(date, creation.slice(0, 10))) : 0,
    };
  };
  const products = productOfItem();
  const cartonIndex = cartonOfItem();
  const width = sales.products.length + sales.cartons.length;
  const blank = () => new Array<number>(width).fill(0);
  // أصناف /prices اللي مش في sales.products (مفيش دلوقتي: المضغوط بقى باكت) - /prices items not in sales.products (none now: the compressed carton counts as a packet)
  const extraName = new Map(dashboardConfig.prices.products.filter((p) => !products.has(p.itemCode)).map((p) => [p.itemCode, p.name]));
  const extraQty = new Map<string, Map<string, number>>(); // فاتورة ← صنف ← كمية - invoice → item → qty

  // الفاتورة بتيجي سطر لكل صنف: المبلغ مرة واحدة لكل فاتورة - one row per line: each invoice's total counted once
  const invoices = new Map<string, RepInvoice & { date: string; touches: boolean }>();
  for (const row of rows) {
    if (isToolReturn(row)) continue; // على يوم فاتورته (تحت) - on its invoice's day (below)
    const date = String(row.posting_date).slice(0, 10);
    let invoice = invoices.get(row.name);
    if (!invoice) {
      invoice = {
        id: row.name,
        customer: aliasText(row.customer_name || row.customer),
        isReturn: !!row.is_return,
        columns: blank(),
        packets: 0,
        // ✏️ قيد خصم بعد الفاتورة: على يوم الفاتورة نفسها (المرتجع ليه صف لوحده) - a discount JE on the invoice's own day
        amount: money((row.grand_total ?? 0) - (discountEdits.get(row.name) ?? 0)),
        discount: money((row.discount_amount ?? 0) + (discountEdits.get(row.name) ?? 0)),
        ...(discountEdits.has(row.name) ? { discountEdit: discountEdits.get(row.name) } : {}),
        ...entered(row, date),
        date,
        touches: false,
      };
      invoices.set(row.name, invoice);
    }
    if (row.item_code && extraName.has(row.item_code)) {
      const byItem = extraQty.get(row.name) ?? new Map<string, number>();
      byItem.set(row.item_code, (byItem.get(row.item_code) ?? 0) + (row.stock_qty ?? 0));
      extraQty.set(row.name, byItem);
      continue;
    }
    const index = row.item_code ? products.get(row.item_code) : undefined;
    if (index === undefined || !row.item_code) continue;
    const qty = row.stock_qty ?? 0;
    const carton = cartonIndex.get(row.item_code);
    // نفس حساب الكارت: العادي بالباكت، الكرتونة بعددها، والإجمالي بالباكت - same math as the card
    if (carton === undefined) invoice.columns[index] += packetsOf(row.item_code, qty);
    else invoice.columns[sales.products.length + carton] += qty;
    invoice.packets += packetsOf(row.item_code, qty);
    invoice.touches = true;
  }

  // ↩️ مرتجعات الأداة: المبلغ والباكتات بيقلّوا من الفاتورة الأصلية - tool returns: amount and packets come off the original
  const counted = new Set<string>();
  for (const row of toolReturns) {
    const invoice = invoices.get(String(row.return_against ?? ""));
    if (!invoice) continue;
    if (!counted.has(row.name)) {
      counted.add(row.name);
      invoice.amount = money(invoice.amount + (row.grand_total ?? 0));
      invoice.discount = money((invoice.discount ?? 0) + (row.discount_amount ?? 0));
    }
    const index = row.item_code ? products.get(row.item_code) : undefined;
    if (index === undefined || !row.item_code) continue;
    const qty = row.stock_qty ?? 0;
    const carton = cartonIndex.get(row.item_code);
    if (carton === undefined) invoice.columns[index] += packetsOf(row.item_code, qty);
    else invoice.columns[sales.products.length + carton] += qty;
    invoice.packets += packetsOf(row.item_code, qty);
  }

  const days = new Map<string, RepDay>();
  for (const invoice of Array.from(invoices.values())) {
    if (!invoice.touches || !invoice.date.startsWith(month)) continue;
    let day = days.get(invoice.date);
    if (!day) {
      day = { date: invoice.date, columns: blank(), packets: 0, amount: 0, discount: 0, customers: 0, invoices: [] };
      days.set(invoice.date, day);
    }
    day.invoices.push({
      id: invoice.id,
      customer: invoice.customer,
      isReturn: invoice.isReturn,
      columns: invoice.columns,
      packets: invoice.packets,
      amount: invoice.amount,
      discount: invoice.discount,
      creation: invoice.creation,
      owner: invoice.owner,
      lateDays: invoice.lateDays,
    });
    invoice.columns.forEach((value, i) => (day!.columns[i] += value));
    day.packets += invoice.packets;
    day.amount += invoice.amount;
    day.discount = (day.discount ?? 0) + (invoice.discount ?? 0);
  }

  const list = Array.from(days.values())
    .map((day) => ({
      ...day,
      columns: day.columns.map(round),
      packets: round(day.packets),
      amount: money(day.amount),
      discount: money(day.discount ?? 0),
      // العملاء = عدد العملاء المختلفين في فواتير البيع (من غير المرتجعات) - distinct customers on sale invoices
      customers: new Set(day.invoices.filter((inv) => !inv.isReturn).map((inv) => inv.customer)).size,
      invoices: day.invoices.map((inv) => ({ ...inv, columns: inv.columns.map(round), packets: round(inv.packets) })),
    }))
    .filter((day) => day.packets !== 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  const totals = blank();
  for (const day of list) day.columns.forEach((value, i) => (totals[i] += value));

  // الأصناف الإضافية في الشهر: الكمية من كل الفواتير، والمبلغ والعدد من الفواتير اللي فيها هي بس (التانية مبلغها محسوب فوق)
  // Extra items this month: qty from every invoice; amount and count from invoices holding only them (the rest are counted above)
  const extraTotals = new Map<string, number>();
  let extraAmount = 0;
  let extraInvoices = 0;
  for (const [id, byItem] of Array.from(extraQty.entries())) {
    const invoice = invoices.get(id);
    if (!invoice || !invoice.date.startsWith(month)) continue;
    for (const [code, qty] of Array.from(byItem.entries())) extraTotals.set(code, (extraTotals.get(code) ?? 0) + qty);
    if (!invoice.touches) {
      extraAmount += invoice.amount;
      if (!invoice.isReturn) extraInvoices++;
    }
  }
  const extras = extraName.size
    ? {
        items: Array.from(extraName.entries()).map(([code, label]) => ({ code, label, qty: round(extraTotals.get(code) ?? 0) })),
        amount: money(extraAmount),
        invoices: extraInvoices,
      }
    : undefined;
  return {
    month,
    currentMonth: today.slice(0, 7),
    months,
    name: rep.name,
    van: rep.van,
    target: repTarget(rep, month),
    columns: detailColumns(),
    days: list,
    total: {
      columns: totals,
      packets: list.reduce((sum, d) => sum + d.packets, 0),
      amount: money(list.reduce((sum, d) => sum + d.amount, 0)),
      customers: list.reduce((sum, d) => sum + d.customers, 0),
      discount: money(list.reduce((sum, d) => sum + (d.discount ?? 0), 0)),
    },
    debt,
    ...(extras ? { extras } : {}),
  };
}

// ===== الشهور اللي فيها بيع + اختيار شهر / سنة - months with sales + picking a month / a year =====

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
};

// كاش بسيط 60 ثانية + طلب واحد في نفس الوقت لكل مفتاح - a simple 60 s cache + one in-flight request per key
function cached<T>() {
  const store = new Map<string, { at: number; value: T }>();
  const inFlight = new Map<string, { started: number; work: Promise<T> }>();
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = store.get(key);
    if (hit && !noCache(hit.at) && Date.now() - hit.at < sales.cacheSeconds * 1000) return Promise.resolve(hit.value);
    let pending = inFlight.get(key);
    if (!pending || pending.started < lastWrite()) {
      const started = Date.now();
      const current = () => inFlight.get(key)?.started === started;
      const work = load()
        .then((value) => {
          if (current()) store.set(key, { at: Date.now(), value });
          return value;
        })
        .finally(() => current() && inFlight.delete(key));
      pending = { started, work };
      inFlight.set(key, pending);
    }
    return pending.work;
  };
}

// الشهور (السنة دي واللي فاتت) اللي فيها بيع للمندوب، الأحدث الأول، والشهر الحالي دايماً موجود
// The months (this year and last year) with sales for the rep, newest first; the current month is always listed
const monthsCache = cached<string[]>();
function repMonths(warehouse: string, today: string): Promise<string[]> {
  const from = `${Number(today.slice(0, 4)) - 1}-01-01`;
  return monthsCache(`${warehouse}|${today}`, async () => {
    const child = "`tabSales Invoice Item`";
    const rows = await getList<{ posting_date: string; item_code: string; qty: number }>({
      filters: [
        ["docstatus", "=", 1],
        ["posting_date", ">=", from],
        ["posting_date", "<=", today],
        soldFrom(warehouse),
        ["Sales Invoice Item", "item_code", "in", Array.from(productOfItem().keys())],
      ],
      fields: ["posting_date", `${child}.item_code as item_code`, `sum(${child}.stock_qty) as qty`],
      group_by: `posting_date, ${child}.item_code`,
    });
    const perDay = new Map<string, number>();
    for (const row of rows) {
      const date = String(row.posting_date).slice(0, 10);
      perDay.set(date, (perDay.get(date) ?? 0) + packetsOf(row.item_code, row.qty ?? 0));
    }
    const months = new Set<string>([today.slice(0, 7)]);
    perDay.forEach((packets, date) => {
      if (round(packets) !== 0) months.add(date.slice(0, 7));
    });
    return Array.from(months).sort().reverse();
  });
}

// + 🏭 المصنع (كل بيع مش من عربية مندوب) عشان لوحة التفاصيل وبروفايل التطبيق — مش جوه sales.reps فمش بيدخل في أرقام المناديب
// + the factory (every sale not from a rep's van) for the details panel and the app profile — never in the reps' numbers
export const findRep = (warehouseOrName: string) =>
  [...sales.reps, sales.factory].find((r) => r.warehouse === warehouseOrName || r.name === warehouseOrName || r.van === warehouseOrName);

// 🏭 مبيعات المصنع في الشهر (كل فاتورة مش من عربية مندوب، نفس حساب لوحة المندوب) - null = ERPNext مردش
// The factory's sales this month (every invoice not from a rep's van, the rep panel's math); null = failed
async function factorySales(month: string): Promise<SalesReps["factory"]> {
  try {
    const d = await repDetails(sales.factory.warehouse, month);
    if (!d) return null;
    return {
      name: sales.factory.name,
      van: sales.factory.van,
      packets: d.total.packets,
      amount: money(d.total.amount + (d.extras?.amount ?? 0)),
      invoices: d.days.reduce((s, day) => s + day.invoices.filter((i) => !i.isReturn).length, 0) + (d.extras?.invoices ?? 0),
      split: d.factorySplit ?? null,
    };
  } catch (error) {
    console.error("[erp] factory sales failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

// الشهر المسموح: من يناير السنة اللي فاتت لحد الشهر الحالي - allowed: January last year .. the current month
function validMonth(month: string, today: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
  return month >= `${Number(today.slice(0, 4)) - 1}-01` && month <= today.slice(0, 7);
}

// كاش 60 ثانية لكل مندوب × شهر (بيتسأل بس لما حد يفتح اللوحة / يختار الشهر)
// 60 s cache per rep × month (asked only when someone opens the panel / picks the month)
const detailCache = cached<RepDetails>();

// fresh: من ERPNext على طول من غير الكاش (التقرير اليومي لايف) - straight from ERPNext, no cache (the daily report is live)
export async function repDetails(warehouseOrName: string, month?: string | null, opts: { fresh?: boolean } = {}): Promise<RepDetails | null> {
  const rep = findRep(warehouseOrName);
  if (!rep) return null;
  const today = erpToday();
  const selected = month && validMonth(month, today) ? month : today.slice(0, 7);
  const to = selected === today.slice(0, 7) ? today : lastDay(selected);
  const load = async () => {
    // المديونية دايماً لحد النهارده (مش مرتبطة بالشهر) - debt is always as of today (not tied to the month)
    const factory = isFactoryWarehouse(rep.warehouse);
    const [rows, debts, months, split] = await Promise.all([
      loadDetailRows(rep.warehouse, `${selected}-01`, to),
      repDebtsOrNull(today),
      repMonths(rep.warehouse, today).catch(() => [today.slice(0, 7)]),
      factory
        ? factorySplitBetween(`${selected}-01`, to).catch((error) => {
            console.error("[erp] factory split failed:", error instanceof Error ? error.message : error);
            return null;
          })
        : undefined,
    ]);
    // الأسامي الكاملة لمين سجّل الفواتير - full names of whoever entered the invoices
    const names = await docActors(rows.map((r) => ({ name: r.name, owner: r.owner ?? "", remarks: (r as { remarks?: string | null }).remarks ?? null, rep: rep.name }))); // 👤 «Sales App · المندوب» / «Dashboard · aya» / اسم يوزر ERPNext
    const [edits, toolReturns] = await Promise.all([
      discountEditsOf(rows.map((r) => r.name)),
      loadToolReturns(rows).catch((error) => {
        console.error("[erp] tool returns failed:", error instanceof Error ? error.message : error);
        return [] as DetailRow[];
      }),
    ]);
    const base = detailsFrom(rep, rows, selected, today, debts?.get(rep.warehouse) ?? null, names, months, edits, toolReturns);
    // 💵 كل يوم فيه تحصيل (من غير بيع كمان) - every day with a collection (without a sale too)
    const details = factory ? base : await withActivity(base, rep.id, `${selected}-01`, to);
    return factory ? { ...details, factorySplit: split } : details;
  };
  return opts.fresh ? load() : detailCache(`${rep.warehouse}|${selected}|${today}`, load);
}

// 💵 التحصيلات يوم بيوم (Neon، بعد فحص ERPNext) على أيام الجدول، واليوم اللي فيه تحصيل بس بيبقى صف لوحده (باكت ومبيعات
// صفر). الفشل = الجدول زي ما هو من غيرهم. Collections per day (Neon, after the ERPNext check) on the table's days; a day
// with only collections gets its own row (zero packets and sales). A failure = the table as it was, without them
type DayActivity = { amount: number; count: number };
async function withActivity(d: RepDetails, repId: string, from: string, to: string): Promise<RepDetails> {
  try {
    const { listLiveCollections, collectionRow, peUrlOf } = await import("./rep-sales");
    const cols = await listLiveCollections(repId, from, to);
    const add = (m: Map<string, DayActivity>, day: string, amount: number) => {
      if (amount <= 0) return;
      const x = m.get(day) ?? { amount: 0, count: 0 };
      m.set(day, { amount: money(x.amount + amount), count: x.count + 1 });
    };
    const colBy = new Map<string, DayActivity>();
    const rowsBy = new Map<string, ReturnType<typeof collectionRow>[]>();
    const peUrl = peUrlOf();
    for (const c of cols ?? []) {
      const row = collectionRow(c, peUrl);
      add(colBy, row.date, row.amount);
      if (row.amount > 0 || row.gone) rowsBy.set(row.date, [...(rowsBy.get(row.date) ?? []), row]);
    }
    const width = d.total.columns.length;
    const days = new Map(d.days.map((day) => [day.date, { ...day }]));
    for (const date of Array.from(rowsBy.keys())) {
      if (date < from || date > to) continue;
      if (!days.has(date)) days.set(date, { date, columns: new Array<number>(width).fill(0), packets: 0, amount: 0, customers: 0, invoices: [] });
    }
    const list = Array.from(days.values()).sort((a, b) => b.date.localeCompare(a.date));
    for (const day of list) {
      const c = colBy.get(day.date);
      if (c) day.collections = c;
      if (rowsBy.has(day.date)) day.collectionRows = (rowsBy.get(day.date) ?? []).sort((a, b) => a.time.localeCompare(b.time));
    }
    const sum = (m: Map<string, DayActivity>) => ({ amount: money(Array.from(m.values()).reduce((s, x) => s + x.amount, 0)), count: Array.from(m.values()).reduce((s, x) => s + x.count, 0) });
    return { ...d, days: list, total: { ...d.total, collections: sum(colBy) } };
  } catch (error) {
    console.error("[sales] day activity failed:", error instanceof Error ? error.message : error);
    return d;
  }
}

// ملخص السنة: صف لكل شهر فيه بيع + إجمالي السنة (نفس حساب جدول الشهر بالظبط)
// The year summary: a row per month with sales + the year total (exactly the month table's math)
const yearCache = cached<RepYear>();

export async function repYear(warehouseOrName: string, year: number): Promise<RepYear | null> {
  const rep = findRep(warehouseOrName);
  if (!rep) return null;
  const today = erpToday();
  const thisYear = Number(today.slice(0, 4));
  if (year !== thisYear && year !== thisYear - 1) return null;
  const to = year === thisYear ? today : `${year}-12-31`;
  return yearCache(`${rep.warehouse}|${year}|${today}`, async () => {
    const [rows, months] = await Promise.all([
      loadDetailRows(rep.warehouse, `${year}-01-01`, to),
      repMonths(rep.warehouse, today).catch(() => [today.slice(0, 7)]),
    ]);
    const toolReturns = await loadToolReturns(rows).catch(() => [] as DetailRow[]);
    const width = sales.products.length + sales.cartons.length;
    const list: RepYearMonth[] = [];
    for (let m = 12; m >= 1; m--) {
      const month = `${year}-${pad(m)}`;
      const own = rows.filter((r) => String(r.posting_date).startsWith(month));
      if (own.length === 0) continue;
      const details = detailsFrom(rep, own, month, today, null, new Map(), [], new Map(), toolReturns);
      if (details.days.length === 0) continue;
      list.push({ month, ...details.total, target: details.target });
    }
    const totals = new Array<number>(width).fill(0);
    for (const row of list) row.columns.forEach((v, i) => (totals[i] += v));
    return {
      year,
      currentMonth: today.slice(0, 7),
      months,
      name: rep.name,
      van: rep.van,
      columns: detailColumns(),
      list,
      total: {
        columns: totals,
        packets: list.reduce((s, r) => s + r.packets, 0),
        amount: money(list.reduce((s, r) => s + r.amount, 0)),
        customers: list.reduce((s, r) => s + r.customers, 0),
        target: list.reduce((s, r) => s + r.target, 0),
      },
    };
  });
}

// كل فواتير المندوب في سنة يوم بيوم (للبحث عن عميل في "كل الشهور") - نفس حساب جدول الشهر، بس على السنة كلها
// All of a rep's invoices in a year, day by day (for the customer search across "كل الشهور") - the month table's math over the whole year
const yearDaysCache = cached<RepDetails>();

export async function repYearDays(warehouseOrName: string, year: number): Promise<RepDetails | null> {
  const rep = findRep(warehouseOrName);
  if (!rep) return null;
  const today = erpToday();
  const thisYear = Number(today.slice(0, 4));
  if (year !== thisYear && year !== thisYear - 1) return null;
  const to = year === thisYear ? today : `${year}-12-31`;
  return yearDaysCache(`${rep.warehouse}|${year}|${today}`, async () => {
    const [rows, months] = await Promise.all([
      loadDetailRows(rep.warehouse, `${year}-01-01`, to),
      repMonths(rep.warehouse, today).catch(() => [today.slice(0, 7)]),
    ]);
    const names = await docActors(rows.map((r) => ({ name: r.name, owner: r.owner ?? "", remarks: (r as { remarks?: string | null }).remarks ?? null, rep: rep.name }))); // 👤 «Sales App · المندوب» / «Dashboard · aya» / اسم يوزر ERPNext
    // "month" هنا = السنة ("2026") فكل أيام السنة بتدخل - "month" here is the year, so every day of the year is kept
    const [edits, toolReturns] = await Promise.all([discountEditsOf(rows.map((r) => r.name)), loadToolReturns(rows).catch(() => [] as DetailRow[])]);
    return detailsFrom(rep, rows, String(year), today, null, names, months, edits, toolReturns);
  });
}
