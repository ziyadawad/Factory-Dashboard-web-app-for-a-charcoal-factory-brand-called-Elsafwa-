// 📑 تقارير جاهزة: لقطة أرقام الـ 5 تقارير ليوم (قراية بس من ERPNext و Neon). نفس مصادر الداشبورد: تقرير اليوم (repDayReport)
// لليومي، ولوحة التفاصيل (repDetails) للتراكمي. المديونية «حتى يوم»: الباقي دلوقتي ناقص كل حركة اتسجلت بعد اليوم ده (Payment
// Ledger)، والدفعات اللي مش متربطة على أقدم فواتير العميل الأول زي الداشبورد. وفي الآخر فحص كل رقم من مصدر تاني
// Ready reports: a day's numbers for the 5 reports (read only from ERPNext and Neon). The dashboard's own sources: the daily
// report (repDayReport) for the day, the details panel (repDetails) for month-to-date. Debt "as of" a day = what is open now
// minus every ledger entry dated after it, with unlinked payments applied to the customer's oldest invoices first, like the
// dashboard. Then every number is checked against a second source
import { SACK_WAREHOUSES } from "./rep-auth";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpDocUrl, erpPost, erpToday } from "./erp";
import { repDayReport } from "./day-report";
import { paysTotal, selfCheck } from "./day-report-math";
import { loadUnlinkedPayments, packetsOf, productOfItem, repDebts, repDetails } from "./sales";
import { paymentSetup, walletNumberOf } from "./rep-sales";
import { applyChanges, changesOfInvoices } from "./invoice-payments";
import { adjustments, applyToCredit } from "./invoice-edit-store";
import { receivableAccount } from "./debt-match";
import { addDays, prevMonth } from "./cairo-day";
import { r2, type DayRowData, type Named, type ReadyCheck, type ReadySnapshot } from "./ready-reports-types";
import type { DayReport } from "./day-report-types";
import type { RepDetails } from "./types";

const cfg = dashboardConfig.readyReports;
const sales = dashboardConfig.sales;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const dayOf = (v: unknown) => String(v ?? "").slice(0, 10);
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
const codesOf = (stockName: string) => new Set(Object.values(dashboardConfig.erp.stock.packaged[stockName] ?? {}).flatMap((f) => (f.source === "erp" ? f.itemCodes : [])));

// ===== 📒 المديونية حتى يوم - debt as of a day =====
interface OpenInvoice {
  name: string;
  customer: string;
  date: string;
  van: string | null;
  open: number; // قبل الدفعات اللي مش متربطة - before unlinked payments
  left: number; // بعدها (زي الداشبورد) - after them (as on the dashboard)
}
type InvoiceHead = { name: string; customer: string; posting_date: string; outstanding_amount: number; warehouse: string | null };
export async function debtsAsOf(day: string): Promise<{ invoices: OpenInvoice[]; balances: Map<string, number> }> {
  const SI = "`tabSales Invoice Item`";
  const fields = ["name", "customer", "posting_date", "outstanding_amount", `${SI}.warehouse as warehouse`];
  // 📅 مستند بتاريخ بعد النهارده (اتكتب غلط لقدام) محسوب زي الداشبورد - a document dated after today (typed ahead) counts, as on the dashboard
  const today = [erpToday(), day].sort()[1];
  const after = (d: string) => d > day && d <= today;
  const account = await receivableAccount();
  const [now, later, unlinked, ledger] = await Promise.all([
    list<InvoiceHead>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["outstanding_amount", "!=", 0], ["debit_to", "=", account]], fields, group_by: `name, ${SI}.warehouse` }),
    list<{ party: string; account: string; t: string; no: string; amount: number }>({
      doctype: "Payment Ledger Entry",
      filters: [["delinked", "=", 0], ["party_type", "=", "Customer"], ["account", "=", account], ["posting_date", ">", day], ["posting_date", "<=", today]],
      fields: ["party", "account", "against_voucher_type as t", "against_voucher_no as no", "sum(amount) as amount"],
      group_by: "party, account, against_voucher_type, against_voucher_no",
    }),
    loadUnlinkedPayments(),
    list<{ party: string; amount: number }>({
      doctype: "Payment Ledger Entry",
      filters: [["delinked", "=", 0], ["party_type", "=", "Customer"], ["account", "=", account]],
      fields: ["party", "sum(amount) as amount"],
      group_by: "party",
    }),
  ]);
  const vans = new Set(sales.reps.map((r) => r.warehouse));
  const known = new Set(now.map((r) => r.name));
  // فواتير اتقفلت بعد اليوم ده: كانت لسه مفتوحة ساعتها - invoices closed after that day were still open then
  const closed = Array.from(new Set(later.filter((x) => x.t === "Sales Invoice" && !known.has(x.no)).map((x) => x.no)));
  const extra = closed.length ? await list<InvoiceHead>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["name", "in", closed]], fields, group_by: `name, ${SI}.warehouse` }) : [];
  const byName = new Map<string, OpenInvoice>();
  for (const r of [...now, ...extra]) {
    const van = r.warehouse && vans.has(r.warehouse) ? r.warehouse : null;
    const have = byName.get(r.name);
    if (have) have.van ??= van;
    else byName.set(r.name, { name: r.name, customer: r.customer, date: dayOf(r.posting_date), van, open: num(r.outstanding_amount), left: 0 });
  }
  const credit = new Map(unlinked);
  const balances = new Map(ledger.map((x) => [x.party, num(x.amount)]));
  for (const x of later) {
    if (x.account === account) balances.set(x.party, (balances.get(x.party) ?? 0) - num(x.amount));
    const inv = x.t === "Sales Invoice" ? byName.get(x.no) : undefined;
    if (inv) inv.open -= num(x.amount);
    else credit.set(x.party, (credit.get(x.party) ?? 0) + num(x.amount));
  }
  const byCustomer = new Map<string, OpenInvoice[]>();
  for (const inv of Array.from(byName.values())) {
    inv.open = r2(inv.open);
    if (Math.abs(inv.open) < 0.005) continue;
    if (inv.open < 0 || after(inv.date)) credit.set(inv.customer, (credit.get(inv.customer) ?? 0) - inv.open);
    else byCustomer.set(inv.customer, [...(byCustomer.get(inv.customer) ?? []), inv]);
  }
  const invoices: OpenInvoice[] = [];
  for (const [customer, own] of Array.from(byCustomer.entries())) {
    let free = Math.max(0, credit.get(customer) ?? 0);
    own.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    for (const inv of own) {
      const used = Math.min(free, inv.open);
      free -= used;
      inv.left = r2(inv.open - used);
      invoices.push(inv);
    }
  }
  // عليه من غير فاتورة (قيد / رد فلوس): سطر من غير رقم على أقدم فاتورة مفتوحة، فمجموع العميل = رصيده في ERPNext
  // Owed with no invoice (a journal / a refund): a line with no number, dated as his oldest open one, so his total = the ERPNext balance
  for (const [customer, c] of Array.from(credit.entries())) {
    const first = byCustomer.get(customer)?.[0];
    if (c < -0.004) invoices.push({ name: "", customer, date: first?.date ?? "", van: first?.van ?? null, open: 0, left: r2(-c) });
  }
  return { invoices, balances };
}

const emptyRow = (): DayRowData => ({ packets: 0, value: 0, paid: 0, credit: 0, sacks: 0 });

export async function buildReadySnapshot(day: string, by: string): Promise<ReadySnapshot> {
  const month = day.slice(0, 7);
  const from = `${month}-01`;
  const products = productOfItem();
  const sackCodes = codesOf(cfg.sackStock);

  const vans = new Map(sales.reps.map((r) => [r.warehouse, r.id]));
  const SI = "`tabSales Invoice Item`";
  const PER = "`tabPayment Entry Reference`";
  const checks: ReadyCheck[] = [];
  const passed: string[] = [];
  const notes: string[] = [];

  // الموزع بكل أساميه في ERPNext (وفروعه «الاسم - …» لو متعلم branches) - a distributor with all his ERPNext names (and his branches)
  const branched = cfg.distributors.filter((d) => d.branches).flatMap((d) => d.customers.map((c) => ["name", "like", `${c} - %`]));
  const branches = branched.length ? (await list<{ name: string }>({ doctype: "Customer", or_filters: branched, fields: ["name"] })).map((x) => x.name) : [];
  const distributors = cfg.distributors.map((d) => ({ ...d, customers: [...d.customers, ...(d.branches ? branches.filter((b) => d.customers.some((c) => b.startsWith(`${c} - `))) : [])] }));

  const people = [...sales.reps, sales.factory];
  // تقارير اليوم اتنين اتنين عشان ERPNext ميتزحمش - the daily reports two at a time, so ERPNext isn't flooded
  const dayReports = (async () => {
    const out = new Map<string, DayReport>();
    const queue = [...people];
    await Promise.all([0, 1].map(async () => { for (let p = queue.shift(); p; p = queue.shift()) out.set(p.id, await repDayReport(p.warehouse, day)); }));
    return out;
  })();
  type Line = { name: string; customer: string; customer_name: string | null; posting_date: string; is_return: number; grand_total: number; item: string; qty: number; net: number; warehouse: string };
  const [reports, details, debts, setup, lines] = await Promise.all([
    dayReports,
    Promise.all(people.map(async (p) => [p.id, await repDetails(p.warehouse, month)] as const)).then((x) => new Map(x)),
    debtsAsOf(day),
    paymentSetup(),
    list<Line>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1], ["posting_date", ">=", from], ["posting_date", "<=", day], ["Sales Invoice Item", "item_code", "in", Array.from(products.keys())]],
      fields: ["name", "customer", "customer_name", "posting_date", "is_return", "grand_total", `${SI}.item_code as item`, `${SI}.stock_qty as qty`, `${SI}.net_amount as net`, `${SI}.warehouse as warehouse`],
    }),
  ]);
  // 🛍️ شكاير الفحم (مخازن شكاير المصنع): اليوم والشهر، لوحدها — مش جوه الباكت ولا الأكياس الـ 3 كيلو - the factory's charcoal sacks
  // (its sack warehouses): the day and the month, apart — never inside the packets or the 3 kg bags
  const coalRows = await list<{ d: string; qty: number; net: number }>({
    doctype: "Sales Invoice",
    filters: [["docstatus", "=", 1], ["posting_date", ">=", from], ["posting_date", "<=", day], ["Sales Invoice Item", "warehouse", "in", [...SACK_WAREHOUSES, sales.factory.retail.warehouse]], ["Sales Invoice Item", "stock_uom", "like", `${sales.factory.sacks.uomPrefix}%`]],
    fields: ["posting_date as d", `sum(${SI}.stock_qty) as qty`, `sum(${SI}.net_amount) as net`],
    group_by: "posting_date",
  });
  const coalOf = (rows: typeof coalRows) => ({ count: r2(rows.reduce((s, x) => s + num(x.qty), 0)), value: Math.round(rows.reduce((s, x) => s + num(x.net), 0)) });
  const coal = { day: coalOf(coalRows.filter((x) => dayOf(x.d) === day)), month: coalOf(coalRows) };
  const customerOf = new Map(lines.map((l) => [l.name, l.customer]));
  const distOf = (customer: string) => distributors.find((d) => d.customers.includes(customer));

  // ===== التراكمي من لوحة التفاصيل - month-to-date from the details panel =====
  const n = sales.products.findIndex((p) => p.stockName === cfg.sackStock);
  const pressedAt = sales.products.findIndex((p) => p.stockName === cfg.pressedStock);
  type Inv = { id: string; who: string; customer: string; date: string; packets: number; sacks: number; pressed: number; amount: number; isReturn: boolean };
  const invoices: Inv[] = [];
  const saleDays = new Set<string>();
  for (const p of people) {
    const d: RepDetails | null | undefined = details.get(p.id);
    if (!d) throw new Error(`details of ${p.id} unavailable`);
    for (const x of d.days) {
      if (x.date > day) continue;
      if (x.packets > 0) saleDays.add(x.date);
      for (const i of x.invoices) {
        const sacks = i.columns[n] ?? 0;
        invoices.push({ id: i.id, who: p.id, customer: customerOf.get(i.id) ?? i.customer, date: x.date, packets: r2(i.packets - sacks), sacks, pressed: i.columns[pressedAt] ?? 0, amount: i.amount, isReturn: i.isReturn });
      }
    }
  }

  // ===== 🧾 تقرير 1 و 2 (اليومي) من تقرير اليوم - reports 1 and 2 from the daily report =====
  const rowsOf = (id: string) => (reports.get(id)?.rows ?? []).filter((r) => r.kind !== "collection");
  const addRow = (into: DayRowData, r: DayReport["rows"][number], sacks: number) => {
    const amount = r.amount ?? 0;
    const paid = paysTotal(r.pays);
    into.packets = r2(into.packets + (r.packets ?? 0) - sacks);
    into.sacks = r2(into.sacks + sacks);
    into.value = r2(into.value + amount);
    into.paid = r2(into.paid + paid);
    into.credit = r2(into.credit + amount - paid);
  };
  const sacksOf = new Map(invoices.map((i) => [i.id, i.sacks]));
  const r1: Record<string, DayRowData> = {};
  for (const rep of sales.reps) {
    r1[rep.id] = emptyRow();
    for (const r of rowsOf(rep.id)) addRow(r1[rep.id], r, sacksOf.get(r.id) ?? 0);
  }
  // الموزعين من اللستة، وعملاء المصنع اللي اشتروا اليوم ده بأساميهم لحد ما الصفحة تكفي، والباقي «المصنع»
  // The listed distributors, then the day's factory buyers by name while the page has room, the rest as «المصنع»
  const factoryRows = rowsOf(sales.factory.id);
  const buyers = Array.from(new Set(factoryRows.map((r) => r.cust).filter((c) => !distOf(c))));
  const room = Math.max(0, cfg.dayRows - distributors.length);
  const named = buyers.length <= room ? buyers : buyers.slice(0, Math.max(0, room - 1));
  const r2Names: Named[] = distributors.map(({ key, name }) => ({ key, name }));
  named.forEach((c, i) => r2Names.push({ key: `x${i + 1}`, name: factoryRows.find((r) => r.cust === c)?.customer ?? c }));
  r2Names.push({ key: "factory", name: sales.factory.name });
  const r2rows: Record<string, DayRowData> = Object.fromEntries(r2Names.map((x) => [x.key, emptyRow()]));
  for (const r of factoryRows) {
    const at = named.indexOf(r.cust);
    addRow(r2rows[distOf(r.cust)?.key ?? (at >= 0 ? `x${at + 1}` : "factory")], r, sacksOf.get(r.id) ?? 0);
  }

  // ===== 📊 تقرير 5 - report 5 =====
  const r5reps: NonNullable<ReadySnapshot["r5"]>["reps"] = {};
  for (const rep of sales.reps) {
    const own = invoices.filter((i) => i.who === rep.id);
    const today = own.filter((i) => i.date === day);
    const total = (l: Inv[], f: (i: Inv) => number) => r2(l.reduce((s, i) => s + f(i), 0));
    const big = (i: Inv) => Math.abs(i.packets) >= cfg.wholesaleMinPackets;
    r5reps[rep.id] = {
      dPackets: total(today, (i) => i.packets), cPackets: total(own, (i) => i.packets),
      wholesale: total(own.filter(big), (i) => i.packets), retail: total(own.filter((i) => !big(i)), (i) => i.packets),
      dVisits: today.filter((i) => !i.isReturn).length, cVisits: own.filter((i) => !i.isReturn).length,
      dPressed: total(today, (i) => i.pressed), cPressed: total(own, (i) => i.pressed), sacks: total(own, (i) => i.sacks),
    };
  }
  const factoryInv = invoices.filter((i) => i.who === sales.factory.id);
  const r5Names: Named[] = [...[...distributors].sort((a, b) => cfg.detailsOrder.indexOf(a.key) - cfg.detailsOrder.indexOf(b.key)).filter((d) => d.always || factoryInv.some((i) => d.customers.includes(i.customer))).map(({ key, name }) => ({ key, name })), { key: "factory", name: sales.factory.name }];
  const r5dists: NonNullable<ReadySnapshot["r5"]>["dists"] = {};
  for (const d of r5Names) {
    const own = factoryInv.filter((i) => (distOf(i.customer)?.key ?? "factory") === d.key);
    const today = own.filter((i) => i.date === day);
    const total = (l: Inv[], f: (i: Inv) => number) => r2(l.reduce((s, i) => s + f(i), 0));
    r5dists[d.key] = {
      dVisits: today.filter((i) => !i.isReturn).length, cVisits: own.filter((i) => !i.isReturn).length,
      dPackets: total(today, (i) => i.packets), cPackets: total(own, (i) => i.packets),
      dPressed: total(today, (i) => i.pressed), cPressed: total(own, (i) => i.pressed), sacks: total(own, (i) => i.sacks),
    };
  }
  const valueReps = r2(invoices.filter((i) => i.who !== sales.factory.id).reduce((s, i) => s + i.amount, 0));
  const valueDists = r2(factoryInv.reduce((s, i) => s + i.amount, 0));
  const sacksValue = r2(lines.filter((l) => sackCodes.has(l.item)).reduce((s, l) => s + num(l.net), 0));

  // طرق الدفع لفواتير الشهر: بعد تغيير الطريقة / مدفوع ← آجل، زي باقي الداشبورد - the month's invoices by payment method
  const ids = invoices.map((i) => i.id);
  const [pays, changes, adjs] = ids.length
    ? await Promise.all([
        list<{ name: string; ref: string; paid_to: string | null; mode: string | null; amount: number }>({
          doctype: "Payment Entry",
          filters: [["docstatus", "=", 1], ["posting_date", "<=", day], ["Payment Entry Reference", "reference_name", "in", ids]],
          fields: ["name", `${PER}.reference_name as ref`, "paid_to", "mode_of_payment as mode", `sum(${PER}.allocated_amount) as amount`],
          group_by: `\`tabPayment Entry\`.name, ${PER}.reference_name`,
        }),
        changesOfInvoices(ids),
        adjustments(ids),
      ])
    : [[], new Map(), new Map()];
  const split = { cash: 0, vodafone: 0, debt: 0, instapay: 0, other: 0 };
  const payBy = new Map<string, { id: string; amount: number; account: string | null; mode: string | null }[]>();
  for (const p of pays) payBy.set(p.ref, [...(payBy.get(p.ref) ?? []), { id: p.name, amount: num(p.amount), account: p.paid_to, mode: p.mode }]);
  for (const [ref, own] of Array.from(payBy.entries())) {
    for (const p of applyToCredit(applyChanges(own, changes.get(ref), (base) => base), adjs.get(ref))) {
      const number = walletNumberOf(setup, p.account);
      const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
      split[w ? (w.kind === "bank" ? "instapay" : "vodafone") : "cash"] += p.amount;
    }
  }
  const monthIds = new Set(ids);
  split.debt = debts.invoices.filter((i) => monthIds.has(i.name)).reduce((s, i) => s + i.open, 0);
  for (const k of ["cash", "vodafone", "debt", "instapay"] as const) split[k] = r2(split[k]);
  const value = r2(valueReps + valueDists);
  split.other = r2(value - split.cash - split.vodafone - split.debt - split.instapay);

  // ===== 📒 تقرير 3 و 4 - reports 3 and 4 =====
  const months3 = [prevMonth(prevMonth(month)), prevMonth(month), month];
  const r3rows: NonNullable<ReadySnapshot["r3"]>["rows"] = {};
  for (const rep of sales.reps) {
    const row = { old: 0, m: Object.fromEntries(months3.map((m) => [m, 0])) as Record<string, number> };
    for (const i of debts.invoices) {
      if (i.van !== rep.warehouse) continue;
      const m = i.date > day ? month : i.date.slice(0, 7);
      if (m in row.m) row.m[m] = r2(row.m[m] + i.left);
      else row.old = r2(row.old + i.left);
    }
    r3rows[rep.id] = row;
  }
  const yearAgo = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  const distCustomers = distributors.flatMap((d) => d.customers);
  const lastPays = await list<{ party: string; d: string; amount: number }>({
    doctype: "Payment Entry",
    filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["party_type", "=", "Customer"], ["party", "in", distCustomers], ["posting_date", "<=", day]],
    fields: ["party", "posting_date as d", "sum(paid_amount) as amount"],
    group_by: "party, posting_date",
    order_by: "posting_date desc",
  });
  const months4 = new Set<string>();
  const r4rows: NonNullable<ReadySnapshot["r4"]>["rows"] = {};
  const r4Names: Named[] = [];
  for (const d of distributors) {
    const row = { old: 0, m: {} as Record<string, number>, lastDate: null as string | null, lastAmount: null as number | null };
    for (const i of debts.invoices) {
      if (!d.customers.includes(i.customer) || i.van || i.left < 0.005) continue; // فواتير العربيات في تقرير المناديب - van invoices are in the reps' report
      if (i.date < yearAgo) row.old = r2(row.old + i.left);
      else {
        const m = i.date.slice(0, 7);
        months4.add(m);
        row.m[m] = r2((row.m[m] ?? 0) + i.left);
      }
    }
    const own = lastPays.filter((p) => d.customers.includes(p.party));
    const last = own.reduce<string | null>((a, p) => (!a || dayOf(p.d) > a ? dayOf(p.d) : a), null);
    if (last) {
      row.lastDate = last;
      row.lastAmount = r2(own.filter((p) => dayOf(p.d) === last).reduce((s, p) => s + num(p.amount), 0));
    }
    if (last || row.old || Object.keys(row.m).length) {
      r4rows[d.key] = row;
      r4Names.push({ key: d.key, name: d.name });
    }
  }
  const monthList4 = (months4.size ? Array.from(months4) : [month]).sort();
  for (const row of Object.values(r4rows)) for (const m of monthList4) row.m[m] ??= 0;

  // ===== ⚠️ الفحص من مصدر تاني - the checks, from a second source =====
  const check = (c: ReadyCheck, ok = Math.abs(c.a - c.b) < 0.51) => (ok ? undefined : checks.push({ ...c, a: r2(c.a), b: r2(c.b) }));
  const group = (title: string, run: () => void) => {
    const before = checks.length;
    run();
    if (checks.length === before) passed.push(title);
  };
  const lineRows = new Map<string, { packets: number; amount: number }>(); // المندوب ← اليوم من الفواتير نفسها - per rep, the day from the raw invoices
  const seen = new Set<string>();
  for (const l of lines) {
    if (dayOf(l.posting_date) !== day) continue;
    const who = vans.get(l.warehouse) ?? sales.factory.id;
    const x = lineRows.get(who) ?? { packets: 0, amount: 0 };
    x.packets += packetsOf(l.item, num(l.qty));
    if (!seen.has(l.name)) x.amount += num(l.grand_total);
    seen.add(l.name);
    lineRows.set(who, x);
  }
  const salesLink = "/?page=sales";
  group("اليومي = فواتير ERPNext المعتمدة", () => {
    for (const p of people) {
      const own = p.id === sales.factory.id ? Object.values(r2rows) : [r1[p.id]];
      const s = (f: (r: DayRowData) => number) => own.reduce((t, r) => t + f(r), 0);
      const raw = lineRows.get(p.id) ?? { packets: 0, amount: 0 };
      const report = p.id === sales.factory.id ? ("r2" as const) : ("r1" as const);
      check({ report, title: `${p.name}: عدد الباكت + الأكياس`, a: s((r) => r.packets + r.sacks), b: raw.packets, aLabel: "التقرير", bLabel: "فواتير ERPNext", unit: "باكت", href: salesLink });
      check({ report, title: `${p.name}: قيمة المبيعات`, a: s((r) => r.value), b: raw.amount, aLabel: "التقرير", bLabel: "فواتير ERPNext", unit: "ج.م", note: "لو فيه خصم / مرتجع اتعمل بعد الفاتورة، التقرير بيطرحه", href: salesLink });
    }
  });
  group("تقرير اليوم في مبيعات المناديب سليم", () => {
    for (const p of people) {
      const rep = reports.get(p.id);
      if (!rep) continue;
      for (const c of selfCheck(rep)) checks.push({ report: p.id === sales.factory.id ? "r2" : "r1", title: `${p.name}: ${c.label}`, a: c.table, b: c.other, aLabel: "الجدول", bLabel: c.against === "erp" ? "ERPNext" : "الكارت", unit: "ج.م", note: c.note, href: salesLink });
      for (const t of rep.notes) notes.push(`${p.name}: ${t}`);
    }
  });
  group("اليومي في تفاصيل المبيعات = تقرير 1 و 2", () => {
    for (const rep of sales.reps) {
      check({ report: "r5", title: `${rep.name}: باكت اليوم`, a: r5reps[rep.id].dPackets, b: r1[rep.id].packets, aLabel: "تفاصيل المبيعات", bLabel: "يومي المناديب", unit: "باكت", href: salesLink });
      check({ report: "r5", title: `${rep.name}: زيارات اليوم`, a: r5reps[rep.id].dVisits, b: rowsOf(rep.id).filter((r) => r.kind === "sale").length, aLabel: "تفاصيل المبيعات", bLabel: "يومي المناديب", unit: "فاتورة", href: salesLink });
    }
    check({ report: "r5", title: "الموزعين والمصنع: باكت اليوم", a: Object.values(r5dists).reduce((s, x) => s + x.dPackets, 0), b: Object.values(r2rows).reduce((s, x) => s + x.packets, 0), aLabel: "تفاصيل المبيعات", bLabel: "يومي الموزعين", unit: "باكت", href: salesLink });
  });
  group("باكت الشهر = فواتير ERPNext", () => {
    const all = invoices.reduce((s, i) => s + i.packets + i.sacks, 0);
    check({ report: "r5", title: "إجمالي باكت الشهر + الأكياس", a: all, b: lines.reduce((s, l) => s + packetsOf(l.item, num(l.qty)), 0), aLabel: "التقرير", bLabel: "فواتير ERPNext", unit: "باكت", href: salesLink });
  });
  group("طرق الدفع = إجمالي قيمة المبيعات", () => {
    check({ report: "r5", title: "خزنة + فودافون + مديونية + انستا باي", a: value - split.other, b: value, aLabel: "طرق الدفع", bLabel: "قيمة المبيعات", unit: "ج.م", note: "الفرق قيود تسوية على فواتير الشهر (مش دفعة) — باينة سطر لوحدها في التقرير", href: salesLink });
  });
  const leftBy = new Map<string, number>();
  for (const i of debts.invoices) leftBy.set(i.customer, r2((leftBy.get(i.customer) ?? 0) + i.left));
  const balanceCheck = (report: "r3" | "r4", customers: string[]) => {
    for (const c of customers) check({ report, title: c, a: leftBy.get(c) ?? 0, b: Math.max(0, debts.balances.get(c) ?? 0), aLabel: "التقرير", bLabel: "رصيد العميل في ERPNext", unit: "ج.م", note: "دفعات أو سلف للعميل على حساب تاني غير حساب العملاء", href: erpDocUrl("Customer", c) });
  };
  if (day === erpToday()) {
    const dash = await repDebts(day);
    group("مديونية المناديب = كروت المديونية في الداشبورد", () => {
      for (const rep of sales.reps) check({ report: "r3", title: rep.name, a: r3rows[rep.id].old + Object.values(r3rows[rep.id].m).reduce((s, x) => s + x, 0), b: dash.get(rep.warehouse)?.amount ?? 0, aLabel: "التقرير", bLabel: "كارت المندوب", unit: "ج.م", href: salesLink });
    });
  }
  group("مديونية المناديب = أرصدة العملاء في ERPNext", () => balanceCheck("r3", Array.from(new Set(debts.invoices.filter((i) => i.van).map((i) => i.customer)))));
  group("مديونية الموزعين = أرصدة العملاء في ERPNext", () => balanceCheck("r4", distCustomers.filter((c) => leftBy.has(c) || Math.abs(debts.balances.get(c) ?? 0) > 0.5)));
  notes.push("«مديونية» في تفاصيل المبيعات = الباقي على فواتير الشهر ده (مناديب + موزعين + مصنع) قبل السلف — مش نفس إجمالي تقرير مديونية المناديب");
  // مديونية موزع على فاتورة من عربية مندوب: في تقرير المناديب مش هنا - a distributor's van invoice sits in the reps' report
  const vanDist = debts.invoices.filter((i) => i.van && distCustomers.includes(i.customer) && i.left > 0.5);
  if (vanDist.length) notes.push(`مديونية موزعين على فواتير عربيات (متحسبة في مديونية المناديب بس): ${vanDist.map((i) => `${i.customer} ${i.left.toLocaleString("en-US")}`).join("، ")}`);
  // عملاء مصنع عليهم مديونية باكت، مش موزعين - factory packet customers with debt who aren't distributors
  const others = debts.invoices.filter((i) => !i.van && !distCustomers.includes(i.customer) && i.left > 0.5);
  if (others.length) {
    const packed = new Set((await list<{ name: string }>({ doctype: "Sales Invoice", filters: [["name", "in", others.map((i) => i.name)], ["Sales Invoice Item", "item_code", "in", Array.from(products.keys())]], fields: ["name"], group_by: "name" })).map((x) => x.name));
    const by = new Map<string, number>();
    for (const i of others) if (packed.has(i.name)) by.set(i.customer, r2((by.get(i.customer) ?? 0) + i.left));
    if (by.size) notes.push(`عملاء مصنع عليهم مديونية باكت ومش في تقرير الموزعين: ${Array.from(by, ([c, a]) => `${c} ${a.toLocaleString("en-US")}`).join("، ")}`);
  }

  return {
    v: 1, day, generatedAt: new Date().toISOString(), by,
    names: { reps: sales.reps.map((r) => ({ key: r.id, name: r.name })), r2: r2Names, r4: r4Names, r5: r5Names },
    r1, r2: r2rows, coal, sources: reports.get(sales.factory.id)?.sources ?? null,
    r3: { months: months3, rows: r3rows },
    r4: { months: monthList4, rows: r4rows },
    r5: { reps: r5reps, dists: r5dists, days: saleDays.size, sacksValue, valueReps, valueDists, split, wholesaleMin: cfg.wholesaleMinPackets },
    checks, passed, notes,
  };
}
export const previousDay = (day: string) => addDays(day, -1);
