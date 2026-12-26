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
import { collectionRow, listLiveCollections, paymentSetup, TRANSFER_MARK, walletNumberOf } from "./rep-sales";
import { collectionStoreAvailable } from "./rep-collections";
import { treasuryAccounts } from "./rep-treasury";
import { applyChanges, changesOfInvoices } from "./invoice-payments";
import { adjustments, applyToCredit, editsOfInvoices, remainingAfter, type EditRow, type InvoiceAdjustment } from "./invoice-edit-store";
import { isCollectionPayment, originInvoice } from "./leftover-money";
import { CORRECTION_REF, EDIT_MARK, dm } from "./correction-days";
import { addonOriginalOf } from "./invoice-addons";
import type { DayReport, DayReportFix, DayReportMoney, DayReportRow, DayReportStockRow } from "./day-report-types";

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
const itemLabel = (code: string) => code.replace(/^باكت\s+/, "").replace(/^كيس\s+/, "").replace(/\s*جازورينا$/, "").replace(/^كارتونة فحم مضغوط$/, "كرتونة").trim();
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
type Kind = "cash" | "vodafone" | "instapay" | "other";
type Pay = { kind: Kind; wallet: string | null; amount: number };
type Setup = Awaited<ReturnType<typeof paymentSetup>> | null;
// من حساب الـ Payment Entry (نفس قاعدة تطبيق المناديب) - from the PE's account (the rep app's rule)
function methodOf(setup: Setup, account: string | null, mode: string | null): { kind: Kind; wallet: string | null } {
  const number = walletNumberOf(setup, account);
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

export async function repDayReport(repRaw: string, date: string): Promise<DayReport> {
  const today = erpToday();
  checkDate(date, today);
  const rep = findRep(repRaw);
  if (!rep) throw new DayReportError("المندوب مش موجود", 404);
  const factory = rep.warehouse === dashboardConfig.sales.factory.warehouse;
  const notes: string[] = [];

  // 1) فواتير اليوم من لوحة التفاصيل نفسها (الملغية مش داخلة)، من ERPNext على طول (من غير كاش) عشان التقرير يبقى لايف
  // The day's invoices from the details panel (no cancelled), straight from ERPNext (no cache) so the report is always live
  const details = await repDetails(rep.warehouse, date.slice(0, 7), { fresh: true });
  if (!details) throw new DayReportError("المندوب مش موجود", 404);
  const day = details.days.find((d) => d.date === date) ?? null;
  const ids = day ? day.invoices.map((i) => i.id) : [];

  const PER = "`tabPayment Entry Reference`";
  // 💸 صرف المندوب في اليوم (بعد فحص ERPNext) - the rep's expenses that day (after the ERPNext check)
  const expensesP = factory ? Promise.resolve([]) : import("./rep-expenses").then((x) => x.expensesOfDay(rep.id, date)).catch(() => null);
  const editRows = await editsOfInvoices(ids).catch(() => {
    notes.push("سجل تعديلات الفواتير مش متاح دلوقتي");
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
  const [heads, pays, setup, cols, closing, flows, changes, adjs, phone, rets] = await Promise.all([
    ids.length
      ? list<{ name: string; posting_time: string; customer: string; remarks: string | null; is_pos: number; paid_amount: number; discount_amount: number; outstanding_amount: number }>({
          doctype: "Sales Invoice",
          filters: [["name", "in", ids]],
          fields: ["name", "posting_time", "customer", "remarks", "is_pos", "paid_amount", "discount_amount", "outstanding_amount"],
        })
      : Promise.resolve([]),
    ids.length
      ? list<{ name: string; ref: string; posting_date: string; reference_no: string | null; mode_of_payment: string | null; paid_to: string | null; remarks: string | null; unallocated_amount: number; amount: number }>({
          doctype: "Payment Entry",
          filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", ids]],
          fields: ["name", `${PER}.reference_name as ref`, "posting_date", "reference_no", "mode_of_payment", "paid_to", "remarks", "unallocated_amount", `sum(${PER}.allocated_amount) as amount`],
          group_by: `\`tabPayment Entry\`.name, ${PER}.reference_name`,
        })
      : Promise.resolve([]),
    paymentSetup().catch(() => null),
    // 💵 التحصيلات بعد فحص ERPNext (الملغية من غير بديل بتبان ومش محسوبة) - collections after the ERPNext check (cancelled ones are shown, not counted)
    collectionStoreAvailable() ? listLiveCollections(rep.id, date, date).catch(() => null) : Promise.resolve(null),
    factory ? Promise.resolve(null) : stockAt(rep.warehouse, date).catch(() => null),
    factory ? Promise.resolve(null) : dayFlows(rep.warehouse, date).catch(() => null),
    changesOfInvoices(ids).catch(() => {
      notes.push("سجل تغيير طريقة الدفع مش متاح دلوقتي");
      return new Map();
    }),
    adjustments(ids, editRows).catch(() => new Map<string, InvoiceAdjustment>()),
    repPhone((rep as { employee?: string }).employee),
    // ↩️ مرتجعات اتعملت بأداة التعديل على فواتير اليوم (حتى لو اتسجلت بعدين) - tool returns against the day's invoices (even posted later)
    ids.length
      ? list<{ name: string; return_against: string; posting_date: string; grand_total: number; rounded_total: number; remarks: string | null }>({
          doctype: "Sales Invoice",
          filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "in", ids]],
          fields: ["name", "return_against", "posting_date", "grand_total", "rounded_total", "remarks"],
        }).catch(() => [])
      : Promise.resolve([]),
  ]);
  if (cols === null && collectionStoreAvailable()) notes.push("سجل التحصيلات مش متاح دلوقتي");

  // 💰 الفلوس - the money
  const m: DayReportMoney = {
    cash: 0,
    vodafone: { total: 0, wallets: [] },
    instapay: 0,
    credit: 0,
    other: 0,
    expenses: { total: 0, items: [] },
    salesCash: 0,
    collections: { total: 0, count: 0, cash: 0, vodafone: 0, instapay: 0, other: 0 },
    discounts: { total: 0, invoices: 0, collections: 0 },
    totalIn: 0,
    debt: null,
  };
  const wallets = new Map<string, number>();
  // from = البيع ولا التحصيل (للإجماليات) - from = sales or collections (for the totals)
  const addMoney = (p: Pay, from: "sale" | "collection" = "sale") => {
    if (!p.amount) return;
    if (from === "collection") {
      const c = m.collections;
      c.total = money(c.total + p.amount);
      if (p.kind === "cash" || p.kind === "vodafone" || p.kind === "instapay") c[p.kind] = money(c[p.kind] + p.amount);
      else c.other = money(c.other + p.amount);
    } else if (p.kind === "cash") m.salesCash = money(m.salesCash + p.amount);
    if (p.kind === "cash") m.cash = money(m.cash + p.amount);
    else if (p.kind === "vodafone") {
      m.vodafone.total = money(m.vodafone.total + p.amount);
      wallets.set(p.wallet ?? "—", money((wallets.get(p.wallet ?? "—") ?? 0) + p.amount));
    } else if (p.kind === "instapay") m.instapay = money(m.instapay + p.amount);
    else m.other = money(m.other + p.amount);
  };

  // 👥 البيع: كل فاتورة بحالتها دلوقتي (الإجمالي بعد الخصم / المرتجع، كل الدفعات اللي عليها، الباقي دلوقتي).
  // في فلوس اليوم: دفعات يوم الفاتورة + تصحيحاتها من أدواتنا (حتى لو اتسجلت بعدين). أي دفعة تانية بعد اليوم بتبان في السطر بس
  // The sales: each invoice as it is NOW (total after discount edits / returns, every payment on it, the remaining now).
  // In the day's money: payments of the invoice day + its corrections from our tools (even posted later). Any other later
  // payment only shows on the row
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
  const counted = new Map<string, number>(); // المدفوع المحسوب على اليوم لكل فاتورة - the paid counted on the day, per invoice
  const sales: (DayReportRow & { cust: string })[] = (day?.invoices ?? [])
    // مرتجع من أداة التعديل: جوه فاتورته الأصلية على يومها - a tool return: inside its original invoice, on its day
    .filter((inv) => !(inv.isReturn && EDIT_MARK.test(head.get(inv.id)?.remarks ?? "")))
    .map((inv) => {
      const h = head.get(inv.id);
      const own = pays
        .filter((p) => p.ref === inv.id)
        .map((p) => {
          const d = String(p.posting_date).slice(0, 10);
          const transfer = TRANSFER_MARK.test(p.remarks ?? "");
          const correction = CORRECTION_REF.test(String(p.reference_no ?? "").trim());
          if (correction && d > date) corrDocs.add(p.name);
          return { id: p.name, amount: money(num(p.amount)), account: p.paid_to, mode: p.mode_of_payment, date: d, counted: !transfer && (d === date || (correction && d > date)), transfer };
        });
      const mine = applyToCredit(applyChanges(own, changes.get(inv.id), (base) => base), adjs.get(inv.id));
      const all: (Pay & { counted: boolean; date: string; transfer: boolean })[] = mine.map((p) => ({ ...methodOf(setup, p.account, p.mode), amount: money(num(p.amount)), counted: p.counted, date: p.date, transfer: p.transfer }));
      if (h && Number(h.is_pos) === 1 && num(h.paid_amount)) all.push({ kind: "cash", wallet: null, amount: money(num(h.paid_amount)), counted: true, date, transfer: false });
      const dayPays = all.filter((p) => p.counted);
      dayPays.forEach((p) => addMoney(p));
      // 🏷️ خصم الفاتورة دلوقتي (بعد تعديل الخصم / المرتجع، محسوب على يومها) - the invoice's discount now (on its day)
      if (!inv.isReturn) {
        const adj = adjs.get(inv.id);
        const disc = money(num(h?.discount_amount) + (adj?.returnsDiscount ?? 0) + (adj?.discountDelta ?? 0));
        if (disc > 0) m.discounts.invoices = money(m.discounts.invoices + disc);
      }
      // الإجمالي دلوقتي: بعد تعديل الخصم ومرتجع الأداة (من لوحة التفاصيل) - the total now: after discount edits and tool returns
      const amount = money(inv.amount);
      const paid = money(all.reduce((s, p) => s + p.amount, 0));
      counted.set(inv.id, money(dayPays.reduce((s, p) => s + p.amount, 0)));

      // ✏️ اللي اتغير بعد اليوم ده - what changed after this day
      const changedLater: string[] = [];
      for (const e of editRows.get(inv.id) ?? []) {
        if (e.status !== "done") continue;
        const d = cairoDay(e.at);
        if (d > date) {
          changedLater.push(`${e.summary} (${dm(d)})`);
          for (const doc of e.docs ?? []) corrDocs.add(doc.name);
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
      for (const p of all.filter((x) => !x.counted && x.amount > 0.004)) changedLater.push(`+${payText([p])} ${dm(p.date)} — ${p.transfer ? "تحويل اتأكد" : "دفعة بعد اليوم"} (مش محسوبة في فلوس اليوم)`);

      // ⚠️ المبلغ = المدفوع + آجل، والآجل زي الباقي في ERPNext، والدفعة مش فاضل منها حاجة بره الفاتورة
      // The amount = paid + credit, the credit = ERPNext's remaining, and nothing of its payments is left outside the invoice
      const problems: string[] = [];
      if (!inv.isReturn) {
        const free = money(pays.filter((p) => p.ref === inv.id && !isCollectionPayment(p)).reduce((t, p) => t + num(p.unallocated_amount), 0));
        const left = h ? remainingAfter(num(h.outstanding_amount), adjs.get(inv.id)) : null;
        if (paid - amount > 0.01) problems.push(`المدفوع ${fmt(paid)} أكتر من المبلغ ${fmt(amount)} بـ ${fmt(paid - amount)}`);
        else if (left !== null && Math.abs(amount - paid - left) > 0.01) problems.push(`المبلغ ${fmt(amount)} − المدفوع ${fmt(paid)} = ${fmt(amount - paid)} بس الباقي في ERPNext ${fmt(left)}`);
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
        payText: inv.isReturn ? "مرتجع" : payText(all) || "—",
        discount: 0,
        credit: inv.isReturn ? 0 : money(Math.max(0, amount - paid)),
        debtBefore: null,
        debtAfter: null,
        addOnOf: addonOriginalOf(h?.remarks ?? null),
        edited: changedLater.length ? changedLater : null,
        check: problems.length ? problems.join(" · ") : null,
      };
    });
  // 📒 آجل النهارده: الباقي من بيع اليوم بعد فلوس اليوم (والتصحيحات) - today's credit: what the day's money (with corrections) left
  m.credit = money(sales.filter((s) => s.kind === "sale").reduce((a, s) => a + Math.max(0, (s.amount ?? 0) - (counted.get(s.id) ?? 0)), 0));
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
    .filter(({ r }) => r.amount > 0 || r.gone)
    .map(({ c, r }) => {
      const list: Pay[] = c.parts
        .filter((p) => p.state === "posted" && p.amount > 0)
        .map((p) => ({ kind: p.method, wallet: p.method === "cash" ? null : p.targetLabel.split(" — ").slice(1).join(" — ") || null, amount: money(p.amount) }));
      list.forEach((p) => addMoney(p, "collection"));
      if (r.amount > 0) m.collections.count += 1;
      if ((r.discount ?? 0) > 0) m.discounts.collections = money(m.discounts.collections + (r.discount ?? 0));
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
  // ⚠️ دفعات نقدي دخلت خزنة المندوب في ERPNext من غير فاتورة ولا تحصيل (مثلا الفاتورة اتمسحت بعد الدفعة): فلوس دخلت فعلا،
  // فبتتحسب مع التحصيلات (فلوس من عميل من غير بيع النهارده) وعليها علامة عشان الإجماليات تبقى زي ERPNext
  // Cash posted into the rep's box in ERPNext with no invoice and no collection (e.g. the invoice was deleted after the
  // payment): real money in, so it counts with the collections (money from a customer without a sale today), flagged, so
  // the totals match ERPNext
  const orphans = factory ? [] : await orphanPayments(rep.id, date, new Set((cols ?? []).flatMap((c) => [c.receiptNo, ...c.parts.map((p) => p.pe ?? "")]).filter(Boolean))).catch(() => {
    notes.push("دفعات من غير فاتورة مش متاحة دلوقتي");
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
    // 📒 مديونية عملاء التقرير كلها بعد اليوم (اللي عليهم بس؛ الرصيد لصالح العميل لوحده) - the report customers' total debt after the day
    m.debt = { total: money(custs.reduce((s, c) => s + Math.max(0, end.get(c) ?? 0), 0)), customers: custs.filter((c) => (end.get(c) ?? 0) > 0.004).length, credit: money(custs.reduce((s, c) => s + Math.max(0, -(end.get(c) ?? 0)), 0)) };
    const byTime = [...sales, ...collections].sort((a, b) => b.time.localeCompare(a.time) || (a.kind === "collection" ? -1 : 1));
    const running = new Map<string, number>();
    for (const r of byTime) {
      const after = running.has(r.cust) ? running.get(r.cust)! : end.get(r.cust) ?? 0;
      // البيع: اللي اتحسب على اليوم بس (الدفعات اللي بعده مش في رصيد آخر اليوم) - a sale: only what counted on the day
      const delta = r.kind === "collection" ? -(r.paid + r.discount) : (r.amount ?? 0) - (counted.get(r.id) ?? r.paid);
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
        const row = byLabel.get(label) ?? { label, load: 0, sold: 0, count: 0 };
        // 📦 الحمولة = صافي اليوم (أول اليوم + التحميل − التفريغ)، فالجرد = الحمولة − المباع - the net load, so count = load − sold
        row.load = qty(row.load + conv(start + f.load - f.unload));
        row.sold = qty(row.sold + conv(f.sold));
        row.count = qty(row.count + conv(end));
        byLabel.set(label, row);
      }
      const rows = Array.from(byLabel.values())
        .filter((r) => r.load || r.sold || r.count)
        .sort((a, b) => {
          const ia = lab.order.indexOf(a.label);
          const ib = lab.order.indexOf(b.label);
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.label.localeCompare(b.label, "ar");
        });
      const sum = (k: keyof Omit<DayReportStockRow, "label">) => qty(rows.reduce((s, r) => s + r[k], 0));
      stock = { rows, total: { load: sum("load"), sold: sum("sold"), count: sum("count") } };
      // البيع في العربية لازم يساوي باكتات الفواتير (لو لأ: فواتير من غير تحديث مخزن) - the van's sold must equal the invoices' packets
      const invoicePackets = qty((day?.invoices ?? []).reduce((s, r) => s + (r.packets ?? 0), 0));
      // مرتجع الأداة بيتحسب على يوم فاتورته، فالمخزن الفعلي ممكن يختلف عن الفواتير يومها - a tool return counts on its invoice's day
      const toolTouched = toolRets.size > 0 || heads.some((h) => EDIT_MARK.test(h.remarks ?? ""));
      if (!toolTouched && Math.abs(stock.total.sold - invoicePackets) > 0.5) notes.push(`⚠️ المباع من مخزن العربية (${fmt(stock.total.sold)}) مش زي باكتات الفواتير (${fmt(invoicePackets)})`);
    }
  }

  // 💸 صرف: بيتشال من النقدي اللي معاه - expenses come off the cash he holds
  const exps = await expensesP;
  if (exps === null) notes.push("سجل الصرف مش متاح دلوقتي");
  for (const e of (exps ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    // 📅 المتأخر على يومه هنا، ومعاه وقت التسجيل الحقيقي - a backdated one shows on its day, with the real entry time
    const at = new Date(e.createdAt);
    const late = e.late ? ` · 📅 متأخر (اتسجل ${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(at)})` : "";
    m.expenses.items.push({ type: e.typeLabel, reason: `${e.reason}${late}`, amount: e.amount, receiptNo: e.receiptNo });
    m.expenses.total = money(m.expenses.total + e.amount);
  }
  m.cash = money(m.cash - m.expenses.total);
  m.discounts.total = money(m.discounts.invoices + m.discounts.collections);
  // 💰 كل الفلوس اللي دخلت (من غير ما الصرف يتشال) - all the money that came in (expenses not taken off)
  m.totalIn = money(m.cash + m.expenses.total + m.vodafone.total + m.instapay);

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
      credit: money(sales.reduce((s, r) => s + (r.credit ?? 0), 0)),
      collections: money(collections.reduce((s, r) => s + r.paid, 0)),
      collectionsCount: collections.filter((r) => r.paid > 0).length,
      invoices: live.length,
    },
    fixes,
    notes,
  };
}
