// 🖨️ تقرير يوم المندوب (قراية بس من ERPNext و Neon، مفيش أي كتابة). صفحة واحدة بالترتيب ده بالظبط:
// 1) الهيدر  2) 💰 الفلوس: نقدي معاه (بيع + تحصيل) / فودافون كاش (وكل محفظة) / انستاباي / آجل النهارده
// 3) 📦 الباكتات والجرد لكل صنف: الحمولة (رصيد العربية أول اليوم + التحميل) | المباع | (التفريغ) | الجرد
// 4) 👥 العملاء: كل بيعة سطر، وتحتها التحصيلات "💵 تحصيل" في نفس الجدول، بمديونية العميل بعد كل سطر
// الفواتير من نفس repDetails بتاع لوحة التفاصيل (الملغية مش داخلة)، الدفع من Payment Entries يوم الفاتورة (المعتمدة بس)،
// التحصيلات من سجل التحصيل بعد فحص ERPNext (الملغي مش داخل)، والعربية من Stock Ledger Entries
// A rep's daily report (read only from ERPNext and Neon, no writes). One page, exactly this order: header; money (cash on
// him = sales + collections / Vodafone Cash with each wallet / InstaPay / today's credit); packets and stock count per type
// (load = the van's stock at the start of the day + loads | sold | (unloads) | count); customers (one row per sale, then the
// collections in the same table, with the customer's debt after each row). Invoices from the details panel's repDetails
// (cancelled excluded), payments = submitted invoice-day PEs, collections = the log after the ERPNext check (gone ones
// excluded), the truck = Stock Ledger Entries
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "./erp";
import { findRep, packetsOf, productOfItem, cartonOfItem, regularLabels, cartonLabels, repDetails } from "./sales";
import { collectionRow, listLiveCollections, paymentSetup, TRANSFER_MARK } from "./rep-sales";
import { collectionStoreAvailable } from "./rep-collections";
import { applyChanges, changesOfInvoices } from "./invoice-payments";
import { adjustments, applyToCredit, type InvoiceAdjustment } from "./invoice-edit-store";
import { addonOriginalOf } from "./invoice-addons";
import type { DayReport, DayReportMoney, DayReportRow, DayReportStockRow } from "./day-report-types";

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const qty = (n: number) => Math.round(n * 1000) / 1000;
const fmt = (n: number) => money(n).toLocaleString("en-US");

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

export class DayReportError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// اليوم المسموح: من يناير السنة اللي فاتت لحد النهارده (زي لوحة التفاصيل) - January last year .. today (as the panel)
function checkDate(date: string, today: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new DayReportError("التاريخ غلط");
  if (date > today) throw new DayReportError("اليوم ده لسه مجاش");
  if (date < `${Number(today.slice(0, 4)) - 1}-01-01`) throw new DayReportError("التقرير متاح من يناير السنة اللي فاتت بس");
}

// ===== الطريقة - the method =====
type Kind = "cash" | "vodafone" | "instapay" | "other";
type Pay = { kind: Kind; wallet: string | null; amount: number };
type Setup = Awaited<ReturnType<typeof paymentSetup>> | null;
// من حساب الـ Payment Entry (نفس قاعدة تطبيق المناديب) - from the PE's account (the rep app's rule)
function methodOf(setup: Setup, account: string | null, mode: string | null): { kind: Kind; wallet: string | null } {
  const number = setup && account ? Array.from(setup.accounts).find(([, n]) => n === account)?.[0] : undefined;
  const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
  if (w) return { kind: w.kind === "bank" ? "instapay" : "vodafone", wallet: w.label };
  return mode ? { kind: "cash", wallet: null } : { kind: "other", wallet: null };
}
// "كاش زياد عوض" ← "زياد"، "كاش أ. حمادة" ← "أ. حمادة"، "كاش الحاج أشرف" ← "الحاج أشرف" - a wallet's short owner name
function walletShort(label: string): string {
  const words = label.replace(/^(كاش|محفظة|انستاباي)\s+/, "").trim().split(/\s+/);
  return /^(أ\.|ا\.|الحاج|الحاجة|م\.|د\.)$/.test(words[0] ?? "") ? words.slice(0, 2).join(" ") : words[0] ?? label;
}
// "5,000 فودافون (زياد) + 4,300 نقدي" - grouped by method + wallet
function payText(pays: Pay[]): string {
  const g = new Map<string, number>();
  for (const p of pays) {
    if (!(p.amount > 0.004)) continue;
    const k = p.kind === "cash" ? "نقدي" : p.kind === "vodafone" ? `فودافون (${walletShort(p.wallet ?? "")})` : p.kind === "instapay" ? "انستاباي" : "دفعة";
    g.set(k, money((g.get(k) ?? 0) + p.amount));
  }
  return Array.from(g, ([k, a]) => `${fmt(a)} ${k}`).join(" + ");
}

// ===== 📦 العربية - the truck =====
// رصيد مخزن العربية آخر اليوم: آخر حركة لكل صنف لحد اليوم ده (زي تقرير Stock Balance) - the van's balance at the day's end
async function stockAt(warehouse: string, date: string): Promise<Map<string, number>> {
  const base = [["warehouse", "=", warehouse], ["is_cancelled", "=", 0], ["posting_date", "<=", date]];
  const latest = await list<{ item_code: string; at: string }>({
    doctype: "Stock Ledger Entry",
    filters: base,
    fields: ["item_code", "max(posting_datetime) as at"],
    group_by: "item_code",
  });
  const out = new Map<string, number>();
  if (!latest.length) return out;
  const rows = await list<{ item_code: string; posting_datetime: string; creation: string; qty_after_transaction: number }>({
    doctype: "Stock Ledger Entry",
    filters: [...base, ["posting_datetime", "in", Array.from(new Set(latest.map((r) => r.at)))]],
    fields: ["item_code", "posting_datetime", "creation", "qty_after_transaction"],
  });
  const at = new Map(latest.map((r) => [r.item_code, r.at]));
  const last = new Map<string, { creation: string; qty: number }>();
  for (const r of rows) {
    if (at.get(r.item_code) !== r.posting_datetime) continue;
    const cur = last.get(r.item_code);
    if (!cur || r.creation > cur.creation) last.set(r.item_code, { creation: r.creation, qty: num(r.qty_after_transaction) });
  }
  last.forEach((v, code) => out.set(code, v.qty));
  return out;
}

// حركات اليوم في العربية لكل صنف (بيع / مرتجع / تحميل / تفريغ) - the day's moves per item (sale / return / load / unload)
async function dayFlows(warehouse: string, date: string) {
  const rows = await list<{ item_code: string; voucher_type: string; q: number }>({
    doctype: "Stock Ledger Entry",
    filters: [["warehouse", "=", warehouse], ["is_cancelled", "=", 0], ["posting_date", "=", date]],
    fields: ["item_code", "voucher_type", "actual_qty as q"],
  });
  const out = new Map<string, { load: number; unload: number; sold: number }>();
  for (const r of rows) {
    const f = out.get(r.item_code) ?? { load: 0, unload: 0, sold: 0 };
    const q = num(r.q);
    if (r.voucher_type === "Sales Invoice" || r.voucher_type === "Delivery Note") f.sold -= q; // المرتجع بيقلل المباع - a return lowers sold
    else if (q > 0) f.load += q;
    else f.unload -= q;
    out.set(r.item_code, f);
  }
  return out;
}

// الصنف ← اسم العمود (نفس أعمدة لوحة التفاصيل، والأصناف التانية باسمها) - item → column label (the panel's columns; others by name)
function labeler() {
  const products = productOfItem();
  const cartons = cartonOfItem();
  const regular = regularLabels();
  const carton = cartonLabels();
  const extra = new Map(dashboardConfig.prices.products.filter((p) => !products.has(p.itemCode)).map((p) => [p.itemCode, p.name.replace(/^كرتونة فحم /, "")]));
  const order = [...regular, ...carton];
  return {
    order,
    of(code: string, q: number): { label: string; value: number } {
      const c = cartons.get(code);
      if (c !== undefined) return { label: carton[c], value: q };
      const i = products.get(code);
      if (i !== undefined) return { label: regular[i], value: packetsOf(code, q) };
      return { label: extra.get(code) ?? code, value: q };
    },
  };
}

async function repPhone(employee: string | undefined): Promise<string | null> {
  if (!employee) return null;
  try {
    const { message } = await erpPost<{ message: { cell_number?: string | null } | null }>("/api/method/frappe.client.get_value", { doctype: "Employee", filters: { name: employee }, fieldname: ["cell_number"] });
    return message?.cell_number?.trim() || null;
  } catch {
    return null;
  }
}

export async function repDayReport(repRaw: string, date: string): Promise<DayReport> {
  const today = erpToday();
  checkDate(date, today);
  const rep = findRep(repRaw);
  if (!rep) throw new DayReportError("المندوب مش موجود", 404);
  const factory = rep.warehouse === dashboardConfig.sales.factory.warehouse;
  const notes: string[] = [];

  // 1) فواتير اليوم من لوحة التفاصيل نفسها (الملغية مش داخلة) - the day's invoices from the details panel (no cancelled)
  const details = await repDetails(rep.warehouse, date.slice(0, 7));
  if (!details) throw new DayReportError("المندوب مش موجود", 404);
  const day = details.days.find((d) => d.date === date) ?? null;
  const ids = day ? day.invoices.map((i) => i.id) : [];

  const PER = "`tabPayment Entry Reference`";
  // 💸 صرف المندوب في اليوم (بعد فحص ERPNext) - the rep's expenses that day (after the ERPNext check)
  const expensesP = factory ? Promise.resolve([]) : import("./rep-expenses").then((x) => x.expensesOfDay(rep.id, date)).catch(() => null);
  const [heads, pays, setup, cols, closing, flows, changes, adjs, phone] = await Promise.all([
    ids.length
      ? list<{ name: string; posting_time: string; customer: string; remarks: string | null; is_pos: number; paid_amount: number }>({
          doctype: "Sales Invoice",
          filters: [["name", "in", ids]],
          fields: ["name", "posting_time", "customer", "remarks", "is_pos", "paid_amount"],
        })
      : Promise.resolve([]),
    ids.length
      ? list<{ name: string; ref: string; posting_date: string; mode_of_payment: string | null; paid_to: string | null; remarks: string | null; amount: number }>({
          doctype: "Payment Entry",
          filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", ids]],
          fields: ["name", `${PER}.reference_name as ref`, "posting_date", "mode_of_payment", "paid_to", "remarks", `sum(${PER}.allocated_amount) as amount`],
          group_by: `\`tabPayment Entry\`.name, ${PER}.reference_name`,
        })
      : Promise.resolve([]),
    paymentSetup().catch(() => null),
    // 💵 التحصيلات بعد فحص ERPNext (الملغية / الممسوحة مش داخلة) - collections after the ERPNext check (gone ones excluded)
    collectionStoreAvailable() ? listLiveCollections(rep.id, date, date).catch(() => null) : Promise.resolve(null),
    factory ? Promise.resolve(null) : stockAt(rep.warehouse, date).catch(() => null),
    factory ? Promise.resolve(null) : dayFlows(rep.warehouse, date).catch(() => null),
    changesOfInvoices(ids).catch(() => {
      notes.push("سجل تغيير طريقة الدفع مش متاح دلوقتي");
      return new Map();
    }),
    adjustments(ids).catch(() => {
      notes.push("سجل تعديلات الفواتير مش متاح دلوقتي");
      return new Map<string, InvoiceAdjustment>();
    }),
    repPhone((rep as { employee?: string }).employee),
  ]);
  if (cols === null && collectionStoreAvailable()) notes.push("سجل التحصيلات مش متاح دلوقتي");

  // 💰 الفلوس - the money
  const m: DayReportMoney = { cash: 0, vodafone: { total: 0, wallets: [] }, instapay: 0, credit: 0, other: 0, expenses: { total: 0, items: [] } };
  const wallets = new Map<string, number>();
  const addMoney = (p: Pay) => {
    if (!p.amount) return;
    if (p.kind === "cash") m.cash = money(m.cash + p.amount);
    else if (p.kind === "vodafone") {
      m.vodafone.total = money(m.vodafone.total + p.amount);
      wallets.set(p.wallet ?? "—", money((wallets.get(p.wallet ?? "—") ?? 0) + p.amount));
    } else if (p.kind === "instapay") m.instapay = money(m.instapay + p.amount);
    else m.other = money(m.other + p.amount);
  };

  // 👥 البيع - the sales
  const head = new Map(heads.map((h) => [h.name, h]));
  const sales: (DayReportRow & { cust: string })[] = (day?.invoices ?? []).map((inv) => {
    const h = head.get(inv.id);
    const own = pays
      .filter((p) => p.ref === inv.id && String(p.posting_date).slice(0, 10) === date && !TRANSFER_MARK.test(p.remarks ?? ""))
      .map((p) => ({ id: p.name, amount: money(num(p.amount)), account: p.paid_to, mode: p.mode_of_payment }));
    const mine = applyToCredit(applyChanges(own, changes.get(inv.id), (base) => base), adjs.get(inv.id));
    const list: Pay[] = mine.map((p) => ({ ...methodOf(setup, p.account, p.mode), amount: money(num(p.amount)) }));
    if (h && Number(h.is_pos) === 1 && num(h.paid_amount)) list.push({ kind: "cash", wallet: null, amount: money(num(h.paid_amount)) });
    list.forEach(addMoney);
    const paid = money(list.reduce((s, p) => s + p.amount, 0));
    const credit = inv.isReturn ? 0 : money(Math.max(0, inv.amount - paid));
    const items = details.columns
      .map((label, i) => [label, inv.columns[i] ?? 0] as const)
      .filter(([, v]) => v)
      .map(([label, v]) => `${label} ${qty(Math.abs(v))}`)
      .join(" · ");
    return {
      kind: inv.isReturn ? "return" : "sale",
      id: inv.id,
      time: String(h?.posting_time ?? inv.creation.slice(11, 16)).slice(0, 5),
      customer: inv.customer,
      cust: h?.customer ?? inv.customer,
      items: items || null,
      packets: inv.packets,
      amount: inv.amount,
      paid,
      payText: inv.isReturn ? "مرتجع" : payText(list) || "—",
      discount: 0,
      credit,
      debtBefore: null,
      debtAfter: null,
      addOnOf: addonOriginalOf(h?.remarks ?? null),
    };
  });
  m.credit = money(sales.filter((s) => s.kind === "sale").reduce((a, s) => a + (s.credit ?? 0), 0));
  // بالوقت، والإضافة تحت الأصلية على طول - by time, each add-on right under its original
  sales.sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
  const present = new Set(sales.map((i) => i.id));
  const orderedSales: typeof sales = [];
  for (const s of sales) {
    if (s.addOnOf && present.has(s.addOnOf)) continue;
    orderedSales.push(s, ...sales.filter((x) => x.addOnOf === s.id));
  }

  // 💵 التحصيلات - the collections
  const { collectionEditsOf } = await import("./collection-edits");
  const edits = cols ? await collectionEditsOf(cols.map((c) => c.receiptNo)) : new Map();
  const collections: (DayReportRow & { cust: string })[] = (cols ?? [])
    .map((c) => ({ c, r: collectionRow(c, undefined, edits.get(c.receiptNo) ?? []) }))
    .filter(({ r }) => r.amount > 0)
    .map(({ c, r }) => {
      const list: Pay[] = c.parts
        .filter((p) => p.state === "posted" && p.amount > 0)
        .map((p) => ({ kind: p.method, wallet: p.method === "cash" ? null : p.targetLabel.split(" — ").slice(1).join(" — ") || null, amount: money(p.amount) }));
      list.forEach(addMoney);
      return {
        kind: "collection" as const,
        id: r.receiptNo,
        time: r.time,
        customer: r.customerName,
        cust: c.customer,
        items: null,
        packets: null,
        amount: null,
        paid: r.amount,
        payText: payText(list) || "—",
        discount: r.discount ?? 0,
        credit: null,
        debtBefore: null,
        debtAfter: null,
        addOnOf: null,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time));
  m.vodafone.wallets = Array.from(wallets, ([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  if (m.other > 0) notes.push(`دفعات بحساب مش معروف: ${fmt(m.other)} ج.م`);

  // 📒 مديونية العميل بعد كل سطر: رصيده آخر اليوم (GL) ونرجع بالعكس بالوقت - each row's debt after: the end-of-day GL balance, walked back by time
  const custs = Array.from(new Set([...sales, ...collections].map((r) => r.cust)));
  try {
    const gl = custs.length
      ? await list<{ party: string; d: number; c: number }>({
          doctype: "GL Entry",
          filters: [["party_type", "=", "Customer"], ["party", "in", custs], ["is_cancelled", "=", 0], ["posting_date", "<=", date], ["company", "=", dashboardConfig.sales.repApp.company]],
          fields: ["party", "sum(debit) as d", "sum(credit) as c"],
          group_by: "party",
        })
      : [];
    const end = new Map(gl.map((g) => [g.party, money(num(g.d) - num(g.c))]));
    const byTime = [...sales, ...collections].sort((a, b) => b.time.localeCompare(a.time) || (a.kind === "collection" ? -1 : 1));
    const running = new Map<string, number>();
    for (const r of byTime) {
      const after = running.has(r.cust) ? running.get(r.cust)! : end.get(r.cust) ?? 0;
      const delta = r.kind === "collection" ? -(r.paid + r.discount) : (r.amount ?? 0) - r.paid;
      r.debtAfter = money(after);
      r.debtBefore = money(after - delta);
      running.set(r.cust, r.debtBefore);
    }
  } catch {
    notes.push("مديونية العملاء مش متاحة دلوقتي");
  }

  // 📦 الباكتات والجرد - packets and stock count
  let stock: DayReport["stock"] = null;
  if (!factory) {
    if (closing === null || flows === null) notes.push("جرد العربية مش متاح دلوقتي");
    else {
      const lab = labeler();
      const byLabel = new Map<string, DayReportStockRow>();
      const codes = new Set([...Array.from(closing.keys()), ...Array.from(flows.keys())]);
      for (const code of Array.from(codes)) {
        const f = flows.get(code) ?? { load: 0, unload: 0, sold: 0 };
        const end = closing.get(code) ?? 0;
        const start = end - f.load + f.unload + f.sold;
        const conv = (q: number) => lab.of(code, q).value;
        const { label } = lab.of(code, 0);
        const row = byLabel.get(label) ?? { label, load: 0, sold: 0, unload: 0, count: 0 };
        row.load = qty(row.load + conv(start + f.load));
        row.sold = qty(row.sold + conv(f.sold));
        row.unload = qty(row.unload + conv(f.unload));
        row.count = qty(row.count + conv(end));
        byLabel.set(label, row);
      }
      const rows = Array.from(byLabel.values())
        .filter((r) => r.load || r.sold || r.unload || r.count)
        .sort((a, b) => {
          const ia = lab.order.indexOf(a.label);
          const ib = lab.order.indexOf(b.label);
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.label.localeCompare(b.label, "ar");
        });
      const sum = (k: keyof Omit<DayReportStockRow, "label">) => qty(rows.reduce((s, r) => s + r[k], 0));
      stock = { rows, total: { load: sum("load"), sold: sum("sold"), unload: sum("unload"), count: sum("count") } };
      // البيع في العربية لازم يساوي باكتات الفواتير (لو لأ: فواتير من غير تحديث مخزن) - the van's sold must equal the invoices' packets
      const invoicePackets = qty(sales.reduce((s, r) => s + (r.packets ?? 0), 0));
      if (Math.abs(stock.total.sold - invoicePackets) > 0.5) notes.push(`⚠️ المباع من مخزن العربية (${fmt(stock.total.sold)}) مش زي باكتات الفواتير (${fmt(invoicePackets)})`);
    }
  }

  // 💸 صرف: بيتشال من النقدي اللي معاه - expenses come off the cash he holds
  const exps = await expensesP;
  if (exps === null) notes.push("سجل الصرف مش متاح دلوقتي");
  for (const e of (exps ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    m.expenses.items.push({ type: e.typeLabel, reason: e.reason, amount: e.amount, receiptNo: e.receiptNo });
    m.expenses.total = money(m.expenses.total + e.amount);
  }
  m.cash = money(m.cash - m.expenses.total);

  const strip = ({ cust: _c, ...r }: DayReportRow & { cust: string }): DayReportRow => (void _c, r);
  const live = sales.filter((s) => s.kind === "sale");
  return {
    rep: {
      id: rep.id,
      name: rep.name,
      van: rep.van,
      line: dashboardConfig.customers.routes.find((r) => r.repId === rep.id)?.name ?? "",
      phone,
      factory,
    },
    date,
    generatedAt: new Date().toISOString(),
    money: m,
    stock,
    rows: [...orderedSales.map(strip), ...collections.map(strip)],
    totals: {
      packets: qty(sales.reduce((s, r) => s + (r.packets ?? 0), 0)),
      amount: money(sales.reduce((s, r) => s + (r.amount ?? 0), 0)),
      paid: money([...sales, ...collections].reduce((s, r) => s + r.paid, 0)),
      credit: m.credit,
      collections: money(collections.reduce((s, r) => s + r.paid, 0)),
      collectionsCount: collections.length,
      invoices: live.length,
    },
    notes,
  };
}
