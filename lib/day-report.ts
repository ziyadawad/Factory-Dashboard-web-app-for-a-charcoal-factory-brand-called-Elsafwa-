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
import { addDays } from "./cairo-day";
import { carriedOf, eveningNet, type EveningRow } from "./evening-load";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "./erp";
import { findRep, packetsOf, productOfItem, cartonOfItem, regularLabels, cartonLabels, repDetails } from "./sales";
import { collectionRow, listLiveCollections, paymentSetup, walletNumberOf } from "./rep-sales";
import { collectionStoreAvailable } from "./rep-collections";
import { treasuryAccounts } from "./rep-treasury";
import { applyChanges, changesOfInvoices } from "./invoice-payments";
import { adjustments, applyToCredit, editsOfInvoices, remainingAfter, type EditRow, type InvoiceAdjustment } from "./invoice-edit-store";
import { isCollectionPayment, originInvoice } from "./leftover-money";
import { EDIT_MARK, appMade, dm } from "./correction-days";
import { addonOriginalOf } from "./invoice-addons";
import { laterFirst, payText, paysTotal, sumRows } from "./day-report-math";
import type { DayPay, DayReport, DayReportCheck, DayReportFix, DayReportRow, DayReportStockRow } from "./day-report-types";

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const qty = (n: number) => Math.round(n * 1000) / 1000;
const fmt = (n: number) => money(n).toLocaleString("en-US");

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// 💲 السعر لكل فاتورة: سعر الباكت اللي اتباع بيه بس ("530")؛ أصناف بأسعار مختلفة = كل صنف بسعره ("كبير 530 · 2 كيلو 630").
// من غير فئة ولا "سعر خاص" (الخصم في مكانه)
// The price per invoice: only the packet rate actually sold ("530"); items at different rates = each with its rate
// ("كبير 530 · 2 كيلو 630"). No tier, no "special price" wording (the discount stays in its own place)
const itemLabel = (code: string) => code.replace(/^باكت\s+/, "").replace(/^كيس\s+/, "").replace(/\s*جازوارينا$/, "").replace(/^كارتونة فحم مضغوط$/, "كرتونة").trim();
export function packetPriceText(lines: { code: string; rate: number }[]): string | null {
  const byItem = new Map<string, number>();
  for (const l of lines) if (l.rate > 0 && !byItem.has(l.code)) byItem.set(l.code, l.rate);
  if (!byItem.size) return null;
  const rates = new Set(byItem.values());
  if (rates.size === 1) return fmtRate(Array.from(rates)[0]);
  return Array.from(byItem, ([code, rate]) => `${itemLabel(code)} ${fmtRate(rate)}`).join(" · ");
}
const fmtRate = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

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
type Kind = DayPay["kind"];
type Setup = Awaited<ReturnType<typeof paymentSetup>> | null;
// من حساب الـ Payment Entry (نفس قاعدة تطبيق المناديب) - from the PE's account (the rep app's rule)
function methodOf(setup: Setup, account: string | null, mode: string | null): { kind: Kind; wallet: string | null } {
  const number = walletNumberOf(setup, account);
  const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
  if (w) return { kind: w.kind === "bank" ? "instapay" : "vodafone", wallet: w.label };
  return mode ? { kind: "cash", wallet: null } : { kind: "other", wallet: null };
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

// 📅 مستند اتسجل وتاريخه لسه مجاش (فاتورة يوم 1/12 مكتوب عليها 30/12): بضاعته خرجت من العربية فعلاً، ودفتر المخزن مش شايفها قبل
// تاريخها، فالجرد كان بيطلع زيادة. الجرد = رصيد ERPNext الفعلي − الحركات اللي اتسجلت بعد اليوم. من 26/12/2026 بس: الأيام اللي
// قبلها اتراجعت بأرقامها وبتفضل زي ما هي
// A document entered with a date still to come (an invoice of 1/12 dated 30/12): its goods really left the van, yet the ledger
// doesn't show it before its date, so the count came out too high. The count = ERPNext's actual stock − the moves entered after
// the day. From 26/12/2026 only: earlier days were already reviewed with their numbers and stay as they are
const REAL_COUNT_FROM = "2026-12-26";
async function countAt(warehouse: string, date: string): Promise<Map<string, number>> {
  if (date < REAL_COUNT_FROM) return stockAt(warehouse, date);
  for (let tryNo = 1; ; tryNo++) {
    const [ledger, bins, later] = await Promise.all([
      stockAt(warehouse, date),
      list<{ item_code: string; actual_qty: number }>({ doctype: "Bin", filters: [["warehouse", "=", warehouse]], fields: ["item_code", "actual_qty"] }),
      list<{ item_code: string; actual_qty: number; creation: string }>({
        doctype: "Stock Ledger Entry",
        filters: [["warehouse", "=", warehouse], ["is_cancelled", "=", 0], ["posting_date", ">", date]],
        fields: ["item_code", "actual_qty", "creation"],
      }),
    ]);
    const real = new Map(bins.map((b) => [b.item_code, num(b.actual_qty)]));
    const expected = new Map(ledger);
    for (const r of later) {
      const q = num(r.actual_qty);
      if (r.creation.slice(0, 10) <= date) expected.set(r.item_code, (expected.get(r.item_code) ?? 0) + q);
      else real.set(r.item_code, (real.get(r.item_code) ?? 0) - q);
    }
    // 🔎 مراجعة داخلية: الدفتر لازم يوصل لنفس الرصيد الفعلي. لو لأ (حركة اتسجلت وإحنا بنقرا): قراية تانية، والرصيد الفعلي هو اللي بيمشي
    // An internal check: the ledger must reach the same actual stock. If not (a move landed while reading): read again; the actual stock wins
    const off = Array.from(new Set([...Array.from(real.keys()), ...Array.from(expected.keys())])).filter((c) => Math.abs((real.get(c) ?? 0) - (expected.get(c) ?? 0)) > 0.001);
    if (!off.length) return real;
    if (tryNo >= 2) {
      console.error(`[day-report] stock ledger and actual stock differ on ${date}: ${off.length} item(s) - using the actual stock`);
      return real;
    }
  }
}

// حركات اليوم في العربية لكل صنف (بيع / مرتجع / تحميل / تفريغ) - the day's moves per item (sale / return / load / unload)
async function dayFlows(warehouse: string, date: string) {
  // الأسبوع اللي قبله كمان: آخر يوم العربية اتحركت فيه، عشان تحميل ليلته (الخميس بالليل ← السبت) - the week before too: the van's last
  // moving day, for its evening load (Thursday night → Saturday)
  const all = await list<EveningRow>({
    doctype: "Stock Ledger Entry",
    filters: [["warehouse", "=", warehouse], ["is_cancelled", "=", 0], ["posting_date", "between", [addDays(date, -7), date]]],
    fields: ["item_code", "voucher_type", "posting_date", "posting_time", "actual_qty"],
  });
  const rows = all.filter((r) => String(r.posting_date).slice(0, 10) === date);
  const last = all.reduce((d, r) => (r.posting_date < date && r.posting_date > d ? String(r.posting_date).slice(0, 10) : d), "");
  const out = new Map<string, { load: number; unload: number; sold: number }>();
  for (const r of rows) {
    const f = out.get(r.item_code) ?? { load: 0, unload: 0, sold: 0 };
    const q = num(r.actual_qty);
    if (r.voucher_type === "Sales Invoice" || r.voucher_type === "Delivery Note") f.sold -= q; // المرتجع بيقلل المباع - a return lowers sold
    else if (q > 0) f.load += q;
    else f.unload -= q;
    out.set(r.item_code, f);
  }
  return { items: out, last, before: eveningNet(all, last), after: eveningNet(rows, date) };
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

// ⚠️ دفعات استلام في خزنة المندوب يوم date من غير ما تتربط بفاتورة (unallocated = المبلغ كله) ومش تحصيل من التطبيق.
// الوقت ومين = بتوع أول دفعة في سلسلة الـ amend - Receive payments into the rep's box that day linked to no invoice and
// not an app collection. The time = the first payment in the amend chain
async function orphanPayments(repId: string, date: string, known: Set<string>) {
  const account = (await treasuryAccounts()).reps.find((x) => x.repId === repId)?.account;
  if (!account) return [];
  type P = { name: string; party: string; party_name: string; paid_amount: number; unallocated_amount: number; reference_no: string | null; remarks: string | null; creation: string; amended_from: string | null };
  const rows = (
    await list<P>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["posting_date", "=", date], ["paid_to", "=", account]],
      fields: ["name", "party", "party_name", "paid_amount", "unallocated_amount", "reference_no", "remarks", "creation", "amended_from"],
    })
  ).filter((p) => num(p.paid_amount) > 0 && Math.abs(num(p.unallocated_amount) - num(p.paid_amount)) < 0.01 && !/^COL-/i.test(String(p.reference_no ?? "").trim()) && !known.has(p.name));
  const first = new Map<string, string>(); // name → أول creation - the first creation
  let want = rows.filter((p) => p.amended_from).map((p) => [p.name, p.amended_from as string] as [string, string]);
  for (let hop = 0; hop < 4 && want.length; hop++) {
    const olds = await list<{ name: string; creation: string; amended_from: string | null }>({ doctype: "Payment Entry", filters: [["name", "in", want.map(([, o]) => o)]], fields: ["name", "creation", "amended_from"] });
    const by = new Map(olds.map((o) => [o.name, o]));
    const next: [string, string][] = [];
    for (const [pe, old] of want) {
      const o = by.get(old);
      if (!o) continue;
      first.set(pe, o.creation);
      if (o.amended_from) next.push([pe, o.amended_from]);
    }
    want = next;
  }
  return rows.map((p) => ({ name: p.name, customer: p.party, customerName: p.party_name || p.party, amount: money(num(p.paid_amount)), time: String(first.get(p.name) ?? p.creation).slice(11, 16), origin: originInvoice(p) }));
}

// 🛡️ كل دفعات اليوم (Receive) اللي تخص المندوب ده في ERPNext: الدفعة ← فواتيرها ومخازنها. منها: التحصيل اللي اتسجل في ERPNext
// على طول (على فاتورة يوم تاني) بيبقى صف في الجدول، وأي دفعة تانية مش في الجدول بتبان في الفحص الأحمر
// Every Receive payment of the day that belongs to this rep in ERPNext, with its invoices. From it: a collection entered
// straight in ERPNext (on another day's invoice) becomes a table row, and any other payment missing from the table is flagged
interface DayPe {
  name: string;
  party: string;
  party_name: string;
  paid_amount: number;
  unallocated_amount: number;
  paid_to: string | null;
  mode_of_payment: string | null;
  reference_no: string | null;
  remarks: string | null;
  owner: string;
  creation: string;
  refs: { invoice: string; day: string; amount: number; mine: boolean }[];
}
async function paymentsOfDay(rep: { id: string; warehouse: string; name: string }, date: string): Promise<DayPe[]> {
  const PER = "`tabPayment Entry Reference`";
  const rows = await list<Omit<DayPe, "refs"> & { inv: string | null; allocated: number }>({
    doctype: "Payment Entry",
    filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["party_type", "=", "Customer"], ["posting_date", "=", date]],
    fields: ["name", "party", "party_name", "paid_amount", "unallocated_amount", "paid_to", "mode_of_payment", "reference_no", "remarks", "owner", "creation", `${PER}.reference_name as inv`, `${PER}.allocated_amount as allocated`],
    order_by: "creation asc",
  });
  const origins = rows.map((r) => (r.inv ? null : originInvoice(r))).filter((x): x is string => !!x);
  const names = Array.from(new Set([...rows.map((r) => r.inv), ...origins].filter((x): x is string => !!x)));
  const invs = names.length
    ? await list<{ name: string; posting_date: string; warehouse: string; item: string | null }>({ doctype: "Sales Invoice", filters: [["name", "in", names]], fields: ["name", "posting_date", "`tabSales Invoice Item`.warehouse as warehouse", "`tabSales Invoice Item`.item_code as item"] })
    : [];
  const vans = new Set(dashboardConfig.sales.reps.map((r) => r.warehouse));
  const packs = productOfItem();
  const factory = rep.warehouse === dashboardConfig.sales.factory.warehouse;
  const inv = new Map<string, { day: string; mine: boolean }>();
  for (const i of invs) {
    // 🏭 المصنع: فواتير الباكت / الكرتونة بس زي لوحته (شكاير الفحم والخامات مش في التقرير) - the factory: packet / carton invoices
    // only, as in its panel (bulk sacks and raw materials are not in this report)
    const mine = factory ? !vans.has(i.warehouse) && !!i.item && packs.has(i.item) : i.warehouse === rep.warehouse;
    inv.set(i.name, { day: String(i.posting_date).slice(0, 10), mine: mine || !!inv.get(i.name)?.mine });
  }
  const out = new Map<string, DayPe>();
  for (const { inv: ref, allocated, ...r } of rows) {
    const p = out.get(r.name) ?? { ...r, refs: [] };
    const i = ref ? inv.get(ref) : undefined;
    if (ref && i) p.refs.push({ invoice: ref, day: i.day, amount: money(num(allocated)), mine: i.mine });
    out.set(r.name, p);
  }
  // على فاتورة من فواتيره، أو من غير فاتورة وأصلها فاتورته - on one of his invoices, or detached from one of his
  return Array.from(out.values()).filter((p) => p.refs.some((x) => x.mine) || (!p.refs.length && !!inv.get(originInvoice(p) ?? "")?.mine));
}

export async function repDayReport(repRaw: string, date: string): Promise<DayReport> {
  const today = erpToday();
  checkDate(date, today);
  const rep = findRep(repRaw);
  if (!rep) throw new DayReportError("المندوب مش موجود", 404);
  const factory = rep.warehouse === dashboardConfig.sales.factory.warehouse;
  const notes: string[] = [];
  const late: string[] = []; // سجلات فلوس مردتش - money logs that didn't answer

  // 1) فواتير اليوم من لوحة التفاصيل نفسها (الملغية مش داخلة)، من ERPNext على طول (من غير كاش) عشان التقرير يبقى لايف
  // The day's invoices from the details panel (no cancelled), straight from ERPNext (no cache) so the report is always live
  const details = await repDetails(rep.warehouse, date.slice(0, 7), { fresh: true });
  if (!details) throw new DayReportError("المندوب مش موجود", 404);
  const day = details.days.find((d) => d.date === date) ?? null;
  const ids = day ? day.invoices.map((i) => i.id) : [];

  const PER = "`tabPayment Entry Reference`";
  const editRows = await editsOfInvoices(ids).catch(() => {
    late.push("سجل تعديلات الفواتير");
    return new Map<string, EditRow[]>();
  });
  // 💲 أسعار أصناف الفواتير (للسعر / الفئة) - the invoices' item rates (for the price / tier column)
  const ratesP = ids.length
    ? list<{ name: string; item_code: string; rate: number; qty: number }>({
        doctype: "Sales Invoice",
        filters: [["name", "in", ids]],
        fields: ["name", "`tabSales Invoice Item`.item_code as item_code", "`tabSales Invoice Item`.rate as rate", "`tabSales Invoice Item`.qty as qty"],
        order_by: "`tabSales Invoice Item`.idx asc",
      }).catch(() => {
        notes.push("أسعار الأصناف مش متاحة دلوقتي");
        return [];
      })
    : Promise.resolve([]);
  const [heads, pays, setup, cols, closing, flows, changes, adjs, phone, rets, dayPes, paper] = await Promise.all([
    ids.length
      ? list<{ name: string; posting_time: string; customer: string; remarks: string | null; is_pos: number; paid_amount: number; discount_amount: number; outstanding_amount: number }>({
          doctype: "Sales Invoice",
          filters: [["name", "in", ids]],
          fields: ["name", "posting_time", "customer", "remarks", "is_pos", "paid_amount", "discount_amount", "outstanding_amount"],
        })
      : Promise.resolve([]),
    ids.length
      ? list<{ name: string; ref: string; posting_date: string; reference_no: string | null; mode_of_payment: string | null; paid_to: string | null; remarks: string | null; unallocated_amount: number; owner: string; amount: number }>({
          doctype: "Payment Entry",
          filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", ids]],
          fields: ["name", `${PER}.reference_name as ref`, "posting_date", "reference_no", "mode_of_payment", "paid_to", "remarks", "unallocated_amount", "owner", `sum(${PER}.allocated_amount) as amount`],
          group_by: `\`tabPayment Entry\`.name, ${PER}.reference_name`,
        })
      : Promise.resolve([]),
    paymentSetup().catch(() => null),
    // 💵 التحصيلات بعد فحص ERPNext (الملغية من غير بديل بتبان ومش محسوبة) - collections after the ERPNext check (cancelled ones are shown, not counted)
    collectionStoreAvailable() ? listLiveCollections(rep.id, date, date).catch(() => null) : Promise.resolve(null),
    factory ? Promise.resolve(null) : countAt(rep.warehouse, date).catch(() => null),
    factory ? Promise.resolve(null) : dayFlows(rep.warehouse, date).catch(() => null),
    changesOfInvoices(ids).catch(() => {
      late.push("سجل تغيير طريقة الدفع");
      return new Map();
    }),
    adjustments(ids, editRows).catch(() => {
      late.push("تعديلات الفواتير (خصم / مرتجع)");
      return new Map<string, InvoiceAdjustment>();
    }),
    repPhone((rep as { employee?: string }).employee),
    // ↩️ مرتجعات اتعملت بأداة التعديل على فواتير اليوم (حتى لو اتسجلت بعدين) - tool returns against the day's invoices (even posted later)
    ids.length
      ? list<{ name: string; return_against: string; posting_date: string; grand_total: number; rounded_total: number; remarks: string | null }>({
          doctype: "Sales Invoice",
          filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "in", ids]],
          fields: ["name", "return_against", "posting_date", "grand_total", "rounded_total", "remarks"],
        }).catch(() => [])
      : Promise.resolve([]),
    paymentsOfDay(rep, date).catch(() => null),
    // 📋 قيود مطابقة المديونية على الشيت (debtfix-…) على فواتير اليوم - the debt-match journals on the day's invoices
    ids.length
      ? list<{ name: string; ref: string; amount: number }>({
          doctype: "Journal Entry",
          filters: [["docstatus", "=", 1], ["cheque_no", "like", "debtfix-%"], ["Journal Entry Account", "reference_name", "in", ids]],
          fields: ["name", "`tabJournal Entry Account`.reference_name as ref", "`tabJournal Entry Account`.credit_in_account_currency as amount"],
        }).catch(() => [])
      : Promise.resolve([]),
  ]);
  // 🛡️ جزء من الفلوس مردش = الأرقام ناقصة: الفحص بيقول كده بدل ما التقرير يطلع كأنه كامل - a money part that didn't load = the
  // numbers are incomplete: the check says so rather than printing them as if whole
  const checks: DayReportCheck[] = [];
  const missing = (label: string) => checks.push({ label, table: 0, other: 0, diff: 0, against: "erp", note: "مش متاح دلوقتي — الأرقام ناقصة، دوس 🔄 تحديث" });
  if (cols === null && collectionStoreAvailable()) missing("سجل التحصيلات");
  late.forEach(missing);
  if (setup === null) missing("حسابات المحافظ");
  if (dayPes === null) missing("دفعات اليوم في ERPNext");

  // 👥 البيع: كل فاتورة بحالتها دلوقتي (الإجمالي بعد الخصم / المرتجع، كل الدفعات اللي عليها، الباقي دلوقتي).
  // المدفوع في الصف = دفعات يوم الفاتورة بس (تصحيحات أدواتنا بتتسجل على يومها أصلا)، والآجل = المبلغ − المدفوع. اللي اتدفع بعد
  // اليوم بيبان تحت الجدول ومحسوب على يومه، فالجدول والكروت نفس الأرقام
  // The sales: each invoice's total as it is NOW (after discount edits / returns). The row's paid = the invoice day's payments
  // only (our tools post corrections on that day), credit = amount − paid. Anything paid later is listed under the table and
  // counted on its own day, so the table and the cards are the same numbers
  const head = new Map(heads.map((h) => [h.name, h]));
  const toolRets = new Map<string, { name: string; amount: number; date: string }[]>();
  for (const r of rets) {
    if (!EDIT_MARK.test(r.remarks ?? "")) continue;
    toolRets.set(r.return_against, [...(toolRets.get(r.return_against) ?? []), { name: r.name, amount: money(num(r.rounded_total) || num(r.grand_total)), date: String(r.posting_date).slice(0, 10) }]);
  }
  const cairoDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const rateLines = new Map<string, { code: string; rate: number; qty: number }[]>();
  for (const r of await ratesP) rateLines.set(r.name, [...(rateLines.get(r.name) ?? []), { code: String(r.item_code ?? ""), rate: num(r.rate), qty: num(r.qty) }]);
  const corrDocs = new Set<string>(); // مستندات التصحيح اللي اتسجلت بعد اليوم (للمديونية) - corrections posted after the day (for the debt)
  const start = (dashboardConfig.sales.repApp as { treasuryStart?: string }).treasuryStart ?? "2026-12-22";
  const setupMethod = (account: string | null, mode: string | null) => methodOf(setup, account, mode);
  const walletLabel = (p: { paid_to: string | null; mode_of_payment: string | null }) => {
    const k = setupMethod(p.paid_to, p.mode_of_payment);
    return k.kind === "cash" ? "💵 نقدي" : k.kind === "instapay" ? "🏦 انستاباي" : k.kind === "vodafone" ? `📱 ${k.wallet}` : "دفعة";
  };
  // 📅 دفعة على الفاتورة لازم تكون بتاريخها: اتسجلت من عندنا بتاريخ تاني في نفس الشهر = غلطة بتبان - an invoice's payment must carry
  // its date: posted by us on another day of the same month = an error that shows
  const misdated = (p: { reference_no?: string | null; remarks?: string | null; owner?: string | null }, day: string, invoiceDay: string) =>
    day !== invoiceDay && day >= start && day.slice(0, 7) === invoiceDay.slice(0, 7) && !isCollectionPayment(p) && appMade(p.owner);
  const sales: DayReportRow[] = (day?.invoices ?? [])
    // مرتجع من أداة التعديل: جوه فاتورته الأصلية على يومها - a tool return: inside its original invoice, on its day
    .filter((inv) => !(inv.isReturn && EDIT_MARK.test(head.get(inv.id)?.remarks ?? "")))
    .map((inv) => {
      const h = head.get(inv.id);
      const own = pays
        .filter((p) => p.ref === inv.id)
        .map((p) => {
          const d = String(p.posting_date).slice(0, 10);
          const col = isCollectionPayment(p); // 💵 تحصيل على فاتورة نفس اليوم: ليه صفه هو - a same-day collection has its own row
          if (misdated(p, d, date)) checks.push({ label: `${walletLabel(p)} — ${inv.customer} (${inv.id})`, table: 0, other: money(num(p.amount)), diff: money(-num(p.amount)), against: "erp", note: `الدفعة ${p.name} متسجلة يوم ${dm(d)} والفاتورة يوم ${dm(date)}` });
          return { id: p.name, amount: money(num(p.amount)), account: p.paid_to, mode: p.mode_of_payment, date: d, counted: d === date && !col, col };
        });
      const mine = applyToCredit(applyChanges(own, changes.get(inv.id), (base) => base), adjs.get(inv.id));
      const all: (DayPay & { counted: boolean; date: string; col: boolean })[] = mine.map((p) => ({ ...setupMethod(p.account, p.mode), amount: money(num(p.amount)), counted: p.counted, date: p.date, col: p.col }));
      if (h && Number(h.is_pos) === 1 && num(h.paid_amount)) all.push({ kind: "cash", wallet: null, amount: money(num(h.paid_amount)), counted: true, date, col: false });
      const dayPays: DayPay[] = all.filter((p) => p.counted).map(({ kind, wallet, amount }) => ({ kind, wallet, amount }));
      // 🏷️ خصم الفاتورة دلوقتي (بعد تعديل الخصم / المرتجع، محسوب على يومها) - the invoice's discount now (on its day)
      const adj = adjs.get(inv.id);
      const discount = inv.isReturn ? 0 : Math.max(0, money(num(h?.discount_amount) + (adj?.returnsDiscount ?? 0) + (adj?.discountDelta ?? 0)));
      // الإجمالي دلوقتي: بعد تعديل الخصم ومرتجع الأداة (من لوحة التفاصيل) - the total now: after discount edits and tool returns
      const amount = money(inv.amount);
      const paid = paysTotal(dayPays);
      const allPaid = paysTotal(all); // كل اللي عليها لحد دلوقتي (لفحص الباقي في ERPNext) - everything on it by now (for the ERPNext remaining)

      // ✏️ اللي اتغير بعد اليوم ده - what changed after this day
      const changedLater: string[] = [];
      for (const e of editRows.get(inv.id) ?? []) {
        if (e.status !== "done") continue;
        const d = cairoDay(e.at);
        if (d > date) {
          changedLater.push(`${e.summary} (${dm(d)})`);
          for (const doc of e.docs ?? []) if (doc.doctype !== "Payment Entry") corrDocs.add(doc.name);
        }
      }
      const editKeys = new Set((editRows.get(inv.id) ?? []).map((e) => e.key));
      for (const c of changes.get(inv.id) ?? []) {
        const d = c.status === "done" ? cairoDay(c.at) : "";
        if (d > date && !editKeys.has(String((c as { key?: string }).key ?? ""))) changedLater.push(`✏️ ${c.fromLabel} ← ${c.toLabel}: ${fmt(c.amount)} (${dm(d)})`);
      }
      for (const r of toolRets.get(inv.id) ?? []) {
        corrDocs.add(r.name);
        if (r.date > date && !changedLater.some((x) => x.includes("↩️"))) changedLater.push(`↩️ مرتجع ${fmt(Math.abs(r.amount))} (${dm(r.date)})`);
      }
      const later = all.filter((x) => !x.counted && x.amount > 0.004).map((p) => `${payText([p])} يوم ${dm(p.date)}${p.col ? " (تحصيل)" : ""}`);
      const sheet = money(paper.filter((x) => x.ref === inv.id).reduce((t, x) => t + num(x.amount), 0));
      if (sheet > 0.004) later.push(`${fmt(sheet)} مطابقة مديونية على الشيت`);

      // ⚠️ المبلغ = المدفوع + آجل، والآجل زي الباقي في ERPNext، والدفعة مش فاضل منها حاجة بره الفاتورة
      // The amount = paid + credit, the credit = ERPNext's remaining, and nothing of its payments is left outside the invoice
      const problems: string[] = [];
      if (!inv.isReturn) {
        const free = money(pays.filter((p) => p.ref === inv.id && !isCollectionPayment(p)).reduce((t, p) => t + num(p.unallocated_amount), 0));
        const left = h ? remainingAfter(num(h.outstanding_amount), adjs.get(inv.id)) : null;
        if (allPaid - amount > 0.01) problems.push(`المدفوع ${fmt(allPaid)} أكتر من المبلغ ${fmt(amount)} بـ ${fmt(allPaid - amount)}`);
        else if (left !== null && Math.abs(amount - allPaid - sheet - left) > 0.01) problems.push(`المبلغ ${fmt(amount)} − المدفوع لحد دلوقتي ${fmt(allPaid + sheet)} = ${fmt(amount - allPaid - sheet)} بس الباقي في ERPNext ${fmt(left)}`);
        if (free > 0.01) problems.push(`${fmt(free)} من دفعاتها مش على أي فاتورة (رصيد)`);
      }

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
        price: inv.isReturn ? null : packetPriceText(rateLines.get(inv.id) ?? []),
        packets: inv.packets,
        amount,
        paid,
        pays: dayPays,
        payText: payText(dayPays) || (inv.isReturn ? "مرتجع" : "—"),
        discount,
        credit: inv.isReturn ? 0 : money(Math.max(0, amount - paid)),
        debtBefore: null,
        debtAfter: null,
        addOnOf: addonOriginalOf(h?.remarks ?? null),
        edited: changedLater.length ? changedLater : null,
        later: later.length ? later : null,
        check: problems.length ? problems.join(" · ") : null,
      };
    });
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
  const collections: DayReportRow[] = (cols ?? [])
    .map((c) => ({ c, r: collectionRow(c, undefined, edits.get(c.receiptNo) ?? []) }))
    .filter(({ r }) => r.amount > 0 || r.gone)
    .map(({ c, r }) => {
      const list: DayPay[] = c.parts
        .filter((p) => p.state === "posted" && p.amount > 0)
        .map((p) => ({ kind: p.method, wallet: p.method === "cash" ? null : p.targetLabel.split(" — ").slice(1).join(" — ") || null, amount: money(p.amount) }));
      return {
        kind: "collection" as const,
        id: r.receiptNo,
        time: r.time,
        customer: r.customerName,
        cust: c.customer,
        items: null,
        packets: null,
        amount: null,
        paid: paysTotal(list),
        pays: list,
        // ⚠️ دفعته ملغية في ERPNext من غير بديل: بتبان ومش محسوبة - its payment is cancelled with no replacement: shown, not counted
        payText: [payText(list), r.gone ? `⚠️ ${fmt(r.gone)} ملغي من غير بديل` : ""].filter(Boolean).join(" + ") || "—",
        discount: r.discount ?? 0,
        credit: null,
        debtBefore: null,
        debtAfter: null,
        addOnOf: null,
        edited: null,
        check: r.gone ? `${fmt(r.gone)} ج.م ملغي في ERPNext من غير بديل — مش محسوب` : Math.abs(list.reduce((t, p) => t + p.amount, 0) - r.amount) > 0.01 ? `التحصيل ${fmt(r.amount)} بس المتسجل في ERPNext ${fmt(list.reduce((t, p) => t + p.amount, 0))}` : null,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  // 🧾 تحصيل اتسجل في ERPNext على طول (مش من التطبيق): دفعة النهارده على فاتورة يوم تاني = صف تحصيل في الجدول. والفحص: كل دفعة
  // للمندوب النهارده لازم تكون في الجدول بمبلغها، وإلا بتبان بالأحمر
  // A collection entered straight in ERPNext (not from the app): today's payment on another day's invoice = a collection row.
  // And the check: each of the rep's payments of the day must be in the table with its amount, else it shows in red
  const known = new Map((cols ?? []).flatMap((c) => c.parts.filter((p) => p.state === "posted" && p.pe).map((p) => [p.pe as string, p] as const)));
  const flag = (p: DayPe, amount: number, note: string) => checks.push({ label: `${walletLabel(p)} — ${p.party_name || p.party}`, table: 0, other: money(amount), diff: money(-amount), against: "erp", note });
  for (const p of dayPes ?? []) {
    const part = known.get(p.name);
    if (part) {
      // مبلغ التحصيل في الجدول = دفعته في ERPNext (إلا لو اتعدل بقيد) - a collection's amount = its ERPNext payment (unless a journal edited it)
      if (!part.reduced && !part.via && Math.abs(part.amount - num(p.paid_amount)) > 0.01)
        checks.push({ label: `${walletLabel(p)} — ${p.party_name || p.party}`, table: part.amount, other: money(num(p.paid_amount)), diff: money(part.amount - num(p.paid_amount)), against: "erp", note: `الدفعة ${p.name} مبلغها مختلف في ERPNext` });
      continue;
    }
    if (isCollectionPayment(p)) {
      if (cols === null) continue;
      // تحصيل مش في قايمة اليوم: بتاع مندوب تاني؟ - a collection not in today's list: another rep's?
      const id = /COL-0*(\d+)/.exec(`${p.reference_no ?? ""} ${p.remarks ?? ""}`)?.[1];
      const c = id ? await import("./rep-collections").then((x) => x.getCollection(Number(id))).catch(() => null) : null;
      if (!c || c.repId === rep.id) flag(p, num(p.paid_amount), `الدفعة ${p.name} (${p.reference_no ?? "تحصيل"}) في ERPNext النهارده ومش في سجل التحصيلات`);
      continue;
    }
    if (!p.refs.length) {
      // محفظة من غير فاتورة (النقدي ليه فحصه تحت) - a wallet payment on no invoice (cash has its own check below)
      if (date >= start && setupMethod(p.paid_to, p.mode_of_payment).kind !== "cash") flag(p, num(p.paid_amount), `الدفعة ${p.name} مش على أي فاتورة، فمش محسوبة`);
      continue;
    }
    const lost = p.refs.filter((x) => x.mine && x.day === date && !ids.includes(x.invoice));
    if (lost.length) flag(p, lost.reduce((s, x) => s + x.amount, 0), `الدفعة ${p.name} على ${lost.map((x) => x.invoice).join("، ")} ومش في الجدول`);
    const wrong = p.refs.filter((x) => x.mine && misdated(p, date, x.day));
    for (const x of wrong) flag(p, x.amount, `الدفعة ${p.name} على فاتورة يوم ${dm(x.day)} (${x.invoice}) بس متسجلة النهارده`);
    const old = p.refs.filter((x) => x.mine && x.day !== date && !wrong.includes(x));
    if (!old.length) continue;
    // الزيادة عن الفواتير (رصيد للعميل) دخلت برضه - what's beyond the invoices (the customer's credit) came in too
    const amount = money(old.reduce((s, x) => s + x.amount, 0) + (p.refs.every((x) => old.includes(x)) ? num(p.unallocated_amount) : 0));
    const pays: DayPay[] = [{ ...setupMethod(p.paid_to, p.mode_of_payment), amount }];
    collections.push({
      kind: "collection",
      id: p.name,
      time: String(p.creation).slice(11, 16),
      customer: p.party_name || p.party,
      cust: p.party,
      items: null,
      packets: null,
      amount: null,
      paid: amount,
      pays,
      payText: payText(pays) || "—",
      discount: 0,
      credit: null,
      debtBefore: null,
      debtAfter: null,
      addOnOf: null,
      edited: null,
    });
  }
  collections.sort((a, b) => a.time.localeCompare(b.time));
  // ⚠️ دفعات نقدي دخلت خزنة المندوب في ERPNext من غير فاتورة ولا تحصيل (مثلا الفاتورة اتمسحت بعد الدفعة): فلوس دخلت فعلا،
  // فبتتحسب مع التحصيلات (فلوس من عميل من غير بيع النهارده) وعليها علامة عشان الإجماليات تبقى زي ERPNext
  // Cash posted into the rep's box in ERPNext with no invoice and no collection (e.g. the invoice was deleted after the
  // payment): real money in, so it counts with the collections (money from a customer without a sale today), flagged, so
  // the totals match ERPNext
  const orphans = factory ? [] : await orphanPayments(rep.id, date, new Set((cols ?? []).flatMap((c) => [c.receiptNo, ...c.parts.map((p) => p.pe ?? "")]).filter(Boolean))).catch(() => {
    missing("دفعات من غير فاتورة");
    return [];
  });
  // 🧾 من 22/12: الفلوس دي بتتنقل للتسوية (مش فلوس فاتورة ولا تحصيل)، فبتبان في الجدول بعلامة بس ومش بتتحسب في النقدي اللي
  // المفروض معاه ولا في الإجماليات - from 22/12 this money moves to the تسوية (not invoice / collection money): listed with a
  // mark only, never counted in the cash he should hold or the totals
  const movedKeys = orphans.length
    ? new Set(
        (await list<{ cheque_no: string }>({ doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["cheque_no", "in", orphans.map((o) => `tsw-mv-${o.name}`)]], fields: ["cheque_no"] }).catch(() => [])).map((j) => j.cheque_no.slice(7))
      )
    : new Set<string>();
  // 🧾 اللي اتنقل للتسوية مش بيظهر في التقرير خالص (ولا سطر ولا ملحوظة ولا إجمالي) — بيبان في شاشة «🧾 تسوية» بس.
  // اللي لسه ما اتنقلش بيفضل بعلامة عشان حد ينقله - moved to the تسوية: not in the report at all (only the rep's تسوية
  // screen); not moved yet: still flagged so someone moves it
  const open = orphans.filter((o) => !movedKeys.has(o.name));
  // 🧷 العميل عليه فاتورة النهارده = الدفعة دي زيادة / مكررة عليها (المدفوعة الأول). التصليح: إلغاء فلوس الفاتورة الأصلية الملغية
  // The customer has an invoice today = an extra / duplicate payment on it (a paid one first). The fix: cancel what the gone original left
  const saleFor = (customer: string) => {
    const mine = sales.filter((s) => s.kind === "sale" && s.cust === customer);
    return mine.find((s) => !s.credit) ?? mine[0] ?? null;
  };
  const { docStates, isGone } = await import("./erp-alive");
  const origins = open.length ? await docStates("Sales Invoice", open.map((o) => o.origin ?? "")) : new Map();
  // 🚫 الزيادة / المكررة عمرها ما بتبقى سطر في التقرير: في قايمة التصليح بس - an extra / duplicate is never a report row: only in the fix list
  const fixes: DayReportFix[] = [];
  const loose: typeof open = [];
  for (const o of open) {
    const sale = saleFor(o.customer);
    const gone = o.origin && isGone(origins.get(o.origin)) ? o.origin : null;
    if (sale || gone) {
      fixes.push({ payment: o.name, customer: o.customerName, amount: o.amount, on: sale?.id ?? null, invoice: gone });
      continue;
    }
    loose.push(o);
    collections.push({
      kind: "collection",
      id: o.name,
      time: o.time,
      customer: `${o.customerName} ⚠️ دفعة من غير فاتورة — ⚠️ لازم تتنقل للتسوية`,
      cust: o.customer,
      items: null,
      packets: null,
      amount: null,
      paid: 0, // مش محسوبة في مجموع الجدول - kept out of the table's total
      pays: [],
      payText: `${fmt(o.amount)} نقدي — مش محسوبة (🧾 التسوية)`,
      discount: 0,
      credit: null,
      debtBefore: null,
      debtAfter: null,
      addOnOf: null,
      edited: null,
    });
  }
  if (loose.length) {
    collections.sort((a, b) => a.time.localeCompare(b.time));
    notes.push(`${loose.length} دفعة نقدي في خزنته من غير فاتورة (${loose.map((o) => o.name).join("، ")}) — لازم تتنقل للتسوية، ومش محسوبة في النقدي اللي المفروض معاه`);
  }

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
    // + تصحيحات فواتير اليوم اللي اتسجلت بعده (على يوم الفاتورة) - + the day's invoice corrections posted later (on the invoice day)
    const late = custs.length && corrDocs.size
      ? await list<{ party: string; d: number; c: number }>({
          doctype: "GL Entry",
          filters: [["party_type", "=", "Customer"], ["party", "in", custs], ["is_cancelled", "=", 0], ["posting_date", ">", date], ["voucher_no", "in", Array.from(corrDocs)]],
          fields: ["party", "sum(debit) as d", "sum(credit) as c"],
          group_by: "party",
        })
      : [];
    const end = new Map(gl.map((g) => [g.party, money(num(g.d) - num(g.c))]));
    for (const g of late) end.set(g.party, money((end.get(g.party) ?? 0) + num(g.d) - num(g.c)));
    const byTime = [...sales, ...collections].sort(laterFirst);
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
      const nights = { before: new Map<string, number>(), after: new Map<string, number>() };
      const codes = new Set([...Array.from(closing.keys()), ...Array.from(flows.items.keys())]);
      for (const code of Array.from(codes)) {
        const f = flows.items.get(code) ?? { load: 0, unload: 0, sold: 0 };
        const end = closing.get(code) ?? 0;
        const start = end - f.load + f.unload + f.sold;
        const conv = (q: number) => lab.of(code, q).value;
        const { label } = lab.of(code, 0);
        // 🌙 تحميل الليلة دي لشغل بكرة: بيتشال من الحمولة ومن الجرد. وتحميل الليلة اللي قبلها جوه أول اليوم أصلا - this evening's load is
        // tomorrow's: out of both the load and the count. The previous evening's is already in the day's start
        const next = carriedOf(flows.after.get(code) ?? 0, end);
        const prev = carriedOf(flows.before.get(code) ?? 0, start);
        if (next) nights.after.set(label, qty((nights.after.get(label) ?? 0) + conv(next)));
        if (prev) nights.before.set(label, qty((nights.before.get(label) ?? 0) + conv(prev)));
        const row = byLabel.get(label) ?? { label, load: 0, sold: 0, count: 0 };
        // 📦 الحمولة = صافي اليوم (أول اليوم + التحميل − التفريغ)، فالجرد = الحمولة − المباع - the net load, so count = load − sold
        row.load = qty(row.load + conv(start + f.load - f.unload - next));
        row.sold = qty(row.sold + conv(f.sold));
        row.count = qty(row.count + conv(end - next));
        byLabel.set(label, row);
      }
      const byOrder = (a: { label: string }, b: { label: string }) => {
        const ia = lab.order.indexOf(a.label);
        const ib = lab.order.indexOf(b.label);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.label.localeCompare(b.label, "ar");
      };
      const rows = Array.from(byLabel.values())
        .filter((r) => r.load || r.sold || r.count)
        .sort(byOrder);
      const night = (title: string, m: Map<string, number>) => {
        const list = Array.from(m, ([label, q]) => ({ label, qty: q })).sort(byOrder);
        return list.length ? { title, rows: list, total: qty(list.reduce((s, r) => s + r.qty, 0)) } : undefined;
      };
      const before = night(flows.last === addDays(date, -1) ? "تحميل امبارح بالليل" : `تحميل يوم ${flows.last.split("-").reverse().slice(0, 2).join("/")} بالليل`, nights.before);
      const after = night("تحميل بالليل (لشغل اليوم اللي بعده، مش في الجرد)", nights.after);
      const sum = (k: keyof Omit<DayReportStockRow, "label">) => qty(rows.reduce((s, r) => s + r[k], 0));
      stock = { rows, total: { load: sum("load"), sold: sum("sold"), count: sum("count") }, ...(before ? { before } : {}), ...(after ? { after } : {}) };
      // البيع في العربية لازم يساوي باكتات الفواتير (لو لأ: فواتير من غير تحديث مخزن) - the van's sold must equal the invoices' packets
      const invoicePackets = qty((day?.invoices ?? []).reduce((s, r) => s + (r.packets ?? 0), 0));
      // مرتجع الأداة بيتحسب على يوم فاتورته، فالمخزن الفعلي ممكن يختلف عن الفواتير يومها - a tool return counts on its invoice's day
      const toolTouched = toolRets.size > 0 || heads.some((h) => EDIT_MARK.test(h.remarks ?? ""));
      if (!toolTouched && Math.abs(stock.total.sold - invoicePackets) > 0.5) notes.push(`⚠️ المباع من مخزن العربية (${fmt(stock.total.sold)}) مش زي باكتات الفواتير (${fmt(invoicePackets)})`);
    }
  }

  // 🧮 الكروت وصف الإجمالي من نفس الصفوف اللي بتتعرض (مكان واحد: lib/day-report-math) - the cards and the total row, from the very
  // rows shown (one place: lib/day-report-math)
  const rows = [...orderedSales, ...collections];
  const { money: m, totals } = sumRows(rows);
  // 🏪🏭 المصنع: تقسيم اليوم قطاعي / رئيسي من نفس فواتير تطبيقه - the factory: the day split retail / main, from its app's own invoices
  const summary = factory ? await import("./factory-day").then((f) => f.factoryDay(date)).then((d) => d.summary).catch(() => (notes.push("تقسيم قطاعي / رئيسي مش متاح دلوقتي"), null)) : null;
  return {
    sources: summary && summary.retail.invoices > 0 ? { retail: summary.retail, main: summary.main } : null,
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
    rows,
    totals,
    fixes,
    checks,
    notes,
  };
}
