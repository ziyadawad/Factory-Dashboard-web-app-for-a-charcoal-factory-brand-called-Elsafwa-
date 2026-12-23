// 🖨️ تقرير يوم المندوب (قراية بس من ERPNext و Neon، مفيش أي كتابة)
// أرقام اليوم (الباكت / المبلغ / الخصم / العملاء / الأصناف) من نفس repDetails بتاع لوحة التفاصيل، فبيطابقوا صف اليوم بالظبط
// (الفواتير الملغية مش داخلة). الدفع من Payment Entries يوم الفاتورة، التحصيلات من سجل التحصيل، التحويل الآجل من سجله،
// والعربية من Stock Entries اليوم + رصيد المخزن آخر اليوم (Stock Ledger Entry)
// A rep's daily report (read only from ERPNext and Neon, no writes at all). The day's numbers (packets / amount /
// discount / customers / products) come from the details panel's own repDetails, so they equal the day row exactly
// (cancelled invoices excluded). Payments = the invoice-day Payment Entries, collections = the collection log, later
// transfers = their log, the truck = the day's Stock Entries + the van's balance at the end of the day (Stock Ledger)
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "./erp";
import { findRep, repDetails } from "./sales";
import { catalog, collectionRow, METHOD_LABEL, paymentSetup, TRANSFER_MARK } from "./rep-sales";
import { collectionStoreAvailable, listCollections } from "./rep-collections";
import { transferLeft, transfersOfInvoices } from "./rep-transfers";
import { applyChanges, changesOfInvoices } from "./invoice-payments";
import { adjustments, applyToCredit, type InvoiceAdjustment } from "./invoice-edit-store";
import { addonOriginalOf } from "./invoice-addons";
import { customerRows } from "./customers";
import type { DayReport, DayReportCollection, DayReportInvoice, DayReportMoney, DayReportStockMove } from "./day-report-types";

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const qtyText = (n: number) => String(Math.round(n * 1000) / 1000);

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

// اسم طريقة الدفع من حساب الـ Payment Entry (نفس قاعدة تطبيق المناديب) - the method from the PE's account (the rep app's rule)
type Setup = Awaited<ReturnType<typeof paymentSetup>> | null;
function methodOf(setup: Setup, account: string | null, mode: string | null): { key: string; kind: DayReportMoney["kind"] } {
  const number = setup && account ? Array.from(setup.accounts).find(([, n]) => n === account)?.[0] : undefined;
  const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
  if (w) return w.kind === "bank" ? { key: `${METHOD_LABEL.instapay} — ${w.label}`, kind: "instapay" } : { key: `${METHOD_LABEL.vodafone} — ${w.label}`, kind: "vodafone" };
  return mode ? { key: METHOD_LABEL.cash, kind: "cash" } : { key: "دفعة", kind: "other" };
}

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

// تحميل / تفريغ العربية في اليوم (Stock Entries معتمدة) - the day's van loads / unloads (submitted Stock Entries)
async function stockMoves(warehouse: string, date: string, nameOf: (code: string) => string): Promise<DayReportStockMove[]> {
  const D = "`tabStock Entry Detail`";
  const fields = ["name", "posting_time", `${D}.item_code as item_code`, `${D}.transfer_qty as qty`, `${D}.s_warehouse as s`, `${D}.t_warehouse as t`];
  const base = [["docstatus", "=", 1], ["posting_date", "=", date]];
  const [ins, outs] = await Promise.all([
    list<{ name: string; posting_time: string; item_code: string; qty: number; s: string | null; t: string | null }>({ doctype: "Stock Entry", filters: [...base, ["Stock Entry Detail", "t_warehouse", "=", warehouse]], fields }),
    list<{ name: string; posting_time: string; item_code: string; qty: number; s: string | null; t: string | null }>({ doctype: "Stock Entry", filters: [...base, ["Stock Entry Detail", "s_warehouse", "=", warehouse]], fields }),
  ]);
  const byName = new Map<string, { time: string; into: Map<string, number>; out: Map<string, number>; others: Set<string> }>();
  const add = (r: (typeof ins)[number]) => {
    const e = byName.get(r.name) ?? { time: String(r.posting_time ?? "").slice(0, 5), into: new Map(), out: new Map(), others: new Set<string>() };
    byName.set(r.name, e);
    // نفس السطر ممكن يرجع في الطلبين لو المخزنين نفس العربية - the same line may come twice if both sides are the van
    if (r.t === warehouse && r.s !== warehouse) {
      e.into.set(r.item_code, (e.into.get(r.item_code) ?? 0) + num(r.qty));
      if (r.s) e.others.add(r.s);
    } else if (r.s === warehouse && r.t !== warehouse) {
      e.out.set(r.item_code, (e.out.get(r.item_code) ?? 0) + num(r.qty));
      if (r.t) e.others.add(r.t);
    }
  };
  // الطلب التاني بيرجع نفس السطور لو الاتنين اتطابقوا: نشيل التكرار بمفتاح السطر - dedupe lines that match both queries
  const seen = new Set<string>();
  for (const r of [...ins, ...outs]) {
    const k = `${r.name}|${r.item_code}|${r.s}|${r.t}|${r.qty}`;
    if (seen.has(k)) continue;
    seen.add(k);
    add(r);
  }
  const short = (w: string) => w.replace(/\s*-\s*AC$/, "");
  const text = (m: Map<string, number>) => Array.from(m, ([code, q]) => `${nameOf(code)} ${qtyText(q)}`).join(" · ");
  const sum = (m: Map<string, number>) => Array.from(m.values()).reduce((s, q) => s + q, 0);
  const moves: DayReportStockMove[] = [];
  byName.forEach((e, id) => {
    const into = sum(e.into);
    const out = sum(e.out);
    if (!into && !out) return;
    const kind = into && !out ? "load" : out && !into ? "unload" : "other";
    moves.push({
      id,
      time: e.time,
      kind,
      other: Array.from(e.others).map(short).join(" / "),
      items: kind === "unload" ? text(e.out) : kind === "load" ? text(e.into) : `داخل: ${text(e.into)} — خارج: ${text(e.out)}`,
      qty: Math.round((into - out) * 1000) / 1000,
    });
  });
  return moves.sort((a, b) => a.time.localeCompare(b.time));
}

export async function repDayReport(repRaw: string, date: string): Promise<DayReport> {
  const today = erpToday();
  checkDate(date, today);
  const rep = findRep(repRaw);
  if (!rep) throw new DayReportError("المندوب مش موجود", 404);
  const factory = rep.warehouse === dashboardConfig.sales.factory.warehouse;
  const notes: string[] = [];

  // 1) أرقام اليوم من لوحة التفاصيل نفسها - the day's numbers from the details panel itself
  const details = await repDetails(rep.warehouse, date.slice(0, 7));
  if (!details) throw new DayReportError("المندوب مش موجود", 404);
  const day = details.days.find((d) => d.date === date) ?? null;
  const ids = day ? day.invoices.map((i) => i.id) : [];

  // 2) تفاصيل الفواتير: الوقت والدفع والملاحظات - the invoices' time, payments and remarks
  const PER = "`tabPayment Entry Reference`";
  const items = catalog();
  const nameOf = (code: string) => items.find((c) => c.code === code)?.name ?? code;
  const [heads, pays, setup, transfers, cols, custs, moves, stock, changes, adjs] = await Promise.all([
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
    transfersOfInvoices(ids).catch(() => {
      notes.push("سجل التحويل الآجل مش متاح دلوقتي");
      return new Map();
    }),
    collectionStoreAvailable()
      ? listCollections(rep.id, date, date).catch(() => null)
      : Promise.resolve(null),
    customerRows()
      .then(({ rows }) => new Map(rows.map((r) => [r.id, r.area])))
      .catch(() => new Map<string, string | null>()),
    factory ? Promise.resolve(null) : stockMoves(rep.warehouse, date, nameOf).catch(() => {
      notes.push("حركات العربية مش متاحة دلوقتي");
      return null;
    }),
    factory ? Promise.resolve(null) : stockAt(rep.warehouse, date).catch(() => null),
    // ✏️ تغييرات طريقة الدفع من الإدارة - the admin's payment-method changes
    changesOfInvoices(ids).catch(() => {
      notes.push("سجل تغيير طريقة الدفع مش متاح دلوقتي");
      return new Map();
    }),
    // ✏️ تعديلات الفواتير: مدفوع ← آجل بيشيل من الدفع (الخصم جوه أرقام الفاتورة، والمرتجع صف لوحده)
    // invoice edits: paid → credit comes off the payments (the discount is inside the invoice numbers; a return is its own row)
    adjustments(ids).catch(() => {
      notes.push("سجل تعديلات الفواتير مش متاح دلوقتي");
      return new Map<string, InvoiceAdjustment>();
    }),
  ]);
  let changedAny = false;
  if (cols === null) notes.push("سجل التحصيلات مش متاح دلوقتي");

  const head = new Map(heads.map((h) => [h.name, h]));
  const money_: Map<string, DayReportMoney> = new Map();
  const addMoney = (key: string, kind: DayReportMoney["kind"], part: "sales" | "collections", amount: number) => {
    if (!amount) return;
    const m = money_.get(key) ?? { key, kind, sales: 0, collections: 0, total: 0 };
    m[part] = money(m[part] + amount);
    m.total = money(m.sales + m.collections);
    money_.set(key, m);
  };

  // كل فاتورة: المدفوع يوم الفاتورة بس (التحويل الآجل اللي اتأكد بعدين ليه سطر لوحده) - paid on the day only
  const invoices: DayReportInvoice[] = (day?.invoices ?? []).map((inv) => {
    const h = head.get(inv.id);
    const own = pays
      .filter((p) => p.ref === inv.id && String(p.posting_date).slice(0, 10) === date && !TRANSFER_MARK.test(p.remarks ?? ""))
      .map((p) => ({ id: p.name, amount: money(num(p.amount)), account: p.paid_to, mode: p.mode_of_payment, changed: false }));
    // الطريقة الجديدة بعد تغيير الإدارة (الجزء اللي اتنقل بيتحسب على الحساب الجديد) - the new method after an admin change
    const mine = applyToCredit(applyChanges(own, changes.get(inv.id), (base) => ({ ...base, changed: true })), adjs.get(inv.id));
    const changed = mine.some((p) => p.changed) || !!adjs.get(inv.id)?.edited || !!inv.discountEdit;
    if (changed) changedAny = true;
    const methods = new Map<string, number>();
    for (const p of mine) {
      const m = methodOf(setup, p.account, p.mode);
      const amount = money(num(p.amount));
      methods.set(m.key, money((methods.get(m.key) ?? 0) + amount));
      addMoney(m.key, m.kind, "sales", amount);
    }
    // فاتورة POS (من ERPNext على طول) - a POS invoice entered in ERPNext directly
    if (h && Number(h.is_pos) === 1 && num(h.paid_amount)) {
      methods.set(METHOD_LABEL.cash, money((methods.get(METHOD_LABEL.cash) ?? 0) + num(h.paid_amount)));
      addMoney(METHOD_LABEL.cash, "cash", "sales", money(num(h.paid_amount)));
    }
    const paid = money(Array.from(methods.values()).reduce((s, a) => s + a, 0));
    const remaining = inv.isReturn ? 0 : money(Math.max(0, inv.amount - paid));
    const t = transfers.get(inv.id);
    const transfer = t && t.status !== "void" && t.status !== "rejected" ? { expected: money(t.expected), approved: money(t.received), pending: transferLeft(t) } : null;
    const names = Array.from(methods.keys());
    const method = (inv.isReturn ? "مرتجع" : [...names, ...(remaining > 0 ? [transfer && transfer.pending > 0 ? "⏳ تحويل آجل" : "آجل"] : [])].join(" + ") || "—") + (changed ? " ✏️" : "");
    const columns = details.columns
      .map((label, i) => [label, inv.columns[i] ?? 0] as const)
      .filter(([, v]) => v)
      .map(([label, v]) => `${label} ${qtyText(Math.abs(v))}`)
      .join(" · ");
    return {
      id: inv.id,
      time: String(h?.posting_time ?? inv.creation.slice(11, 16)).slice(0, 5),
      customer: inv.customer,
      area: (h && custs.get(h.customer)) || null,
      items: columns,
      packets: inv.packets,
      total: inv.amount,
      discount: inv.discount ?? 0,
      paid,
      remaining,
      method,
      transfer,
      isReturn: inv.isReturn,
      addOnOf: addonOriginalOf(h?.remarks ?? null),
    };
  });
  // بالوقت، والإضافة تحت الأصلية على طول - by time, each add-on right under its original
  invoices.sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
  const present = new Set(invoices.map((i) => i.id));
  const ordered: DayReportInvoice[] = [];
  for (const inv of invoices) {
    if (inv.addOnOf && present.has(inv.addOnOf)) continue;
    ordered.push(inv, ...invoices.filter((x) => x.addOnOf === inv.id));
  }

  // التحصيلات (فلوس من غير بيع) - collections (money without a sale)
  const collections: DayReportCollection[] | null = cols
    ? cols
        .map((c) => collectionRow(c))
        .filter((r) => r.status !== "posting" || r.amount > 0)
        .map((r) => {
          const c = cols.find((x) => x.id === r.id)!;
          for (const p of c.parts) {
            if (p.state !== "posted") continue;
            addMoney(p.method === "cash" ? METHOD_LABEL.cash : p.targetLabel, p.method, "collections", money(p.amount));
          }
          return {
            receiptNo: r.receiptNo,
            time: r.time,
            customer: r.customerName,
            amount: r.amount,
            method: Array.from(new Set(c.parts.filter((p) => p.state === "posted").map((p) => (p.method === "cash" ? METHOD_LABEL.cash : p.targetLabel)))).join(" + ") || "—",
            // ✂️ كل طريقة بمبلغها (التقسيم) - every method with its amount (a split)
            parts: c.parts.filter((p) => p.state === "posted").map((p) => ({ label: p.method === "cash" ? METHOD_LABEL.cash : p.targetLabel, amount: money(p.amount) })),
            before: c.balanceBefore,
            after: r.after ?? c.balanceAfter,
            failed: r.failed,
          };
        })
        .sort((a, b) => a.time.localeCompare(b.time))
    : null;

  const sales = invoices.filter((i) => !i.isReturn);
  const tr = invoices.reduce(
    (s, i) => (i.transfer ? { expected: s.expected + i.transfer.expected, approved: s.approved + i.transfer.approved, pending: s.pending + i.transfer.pending, count: s.count + 1 } : s),
    { expected: 0, approved: 0, pending: 0, count: 0 }
  );
  const order: Record<DayReportMoney["kind"], number> = { cash: 0, vodafone: 1, instapay: 2, other: 3 };
  const moneyRows = Array.from(money_.values()).sort((a, b) => order[a.kind] - order[b.kind] || a.key.localeCompare(b.key, "ar"));
  const colTotal = money((collections ?? []).reduce((s, c) => s + c.amount, 0));
  const cashWithRep = money(moneyRows.filter((m) => m.kind === "cash").reduce((s, m) => s + m.total, 0));

  const truckStock = stock
    ? Array.from(stock, ([code, qty]) => ({ code, name: nameOf(code), qty: Math.round(qty * 1000) / 1000 }))
        .filter((s) => s.qty !== 0)
        .sort((a, b) => {
          const ia = items.findIndex((c) => c.code === a.code);
          const ib = items.findIndex((c) => c.code === b.code);
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.name.localeCompare(b.name, "ar");
        })
        .map(({ name, qty }) => ({ name, qty }))
    : null;
  if (!factory && stock === null) notes.push("رصيد العربية آخر اليوم مش متاح دلوقتي");
  if (changedAny) notes.push("✏️ = طريقة الدفع اتغيرت بواسطة الإدارة (الأرقام بالطريقة الجديدة)");

  return {
    rep: {
      id: rep.id,
      name: rep.name,
      van: rep.van,
      line: dashboardConfig.customers.routes.find((r) => r.repId === rep.id)?.name ?? "",
      factory,
    },
    date,
    generatedAt: new Date().toISOString(),
    summary: {
      packets: day?.packets ?? 0,
      amount: day?.amount ?? 0,
      discount: day?.discount ?? 0,
      customers: day?.customers ?? 0,
      invoices: sales.length,
      returns: invoices.length - sales.length,
      moneyIn: money(moneyRows.reduce((s, m) => s + m.total, 0) + tr.approved),
      remaining: money(sales.reduce((s, i) => s + i.remaining, 0)),
      collections: { count: (collections ?? []).filter((c) => c.amount > 0).length, amount: colTotal },
      cashWithRep,
    },
    columns: details.columns.map((label, i) => ({ label, value: day?.columns[i] ?? 0 })).filter((c) => c.value),
    invoices: ordered,
    collections,
    money: moneyRows,
    transfers: { expected: money(tr.expected), approved: money(tr.approved), pending: money(tr.pending), count: tr.count },
    truck: factory
      ? null
      : {
          moves: moves ?? [],
          stock: truckStock,
          stockTotal: truckStock ? Math.round(truckStock.reduce((s, x) => s + x.qty, 0) * 1000) / 1000 : null,
        },
    notes,
  };
}
