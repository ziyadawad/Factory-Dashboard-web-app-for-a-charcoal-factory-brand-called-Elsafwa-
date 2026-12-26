// 📄 كشف حساب عميل من دفتر الأستاذ (GL Entry) على حساب العملاء: المعتمد بس، الملغي برّه. قراية بس، ومفيش حاجة بتتخزن
//   - سطر لكل مستند بالتاريخ، والرصيد بعده. رصيد أول المدة = كل اللي قبل أول يوم
//   - رصيد آخر المدة بيتقارن بمجموع مستقل من ERPNext في نفس اليوم، والإجماليات لازم تطلع نفس الرصيد
//   - طريقة الدفع بعد أي «تغيير طريقة دفع» (paychg-…)، وقيد فيه خصم ودفع مع بعض بيتقسم سطرين
// A customer's account statement from the General Ledger on the receivable account: submitted only, cancelled excluded.
// Read-only, nothing stored
//   - one row per document by date with the balance after it; the opening balance = everything before the first day
//   - the closing balance is compared with an independent ERPNext sum on that day, and the totals must lead to it too
//   - payment methods are after any "method change" (paychg-…); a journal with both a discount and money is split in two rows
import { dashboardConfig } from "@/config/dashboard.config";
import { cairoToday } from "./cairo-day";
import { customerRows } from "./customers";
import { debtsAt, receivableAccount } from "./debt-match";
import { erpPost } from "./erp";
import { discountAccount } from "./invoice-edits";
import { paymentSetup, walletNumberOf } from "./rep-sales";
import { retailItemName, shortUnit } from "./retail-names";
import { packetsOf, productOfItem } from "./sales";
import { mainTreasuryAccount, walletConfig } from "./wallet-holding";
import type { Statement, StatementItem, StatementKind, StatementRow } from "./statement-types";

const company = dashboardConfig.sales.repApp.company;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const day = (v: unknown) => String(v ?? "").slice(0, 10);
const n2 = (v: number) => r2(v).toLocaleString("en-US");
const zero = (v: number) => Math.abs(v) < 0.005;

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
async function inChunks<T>(names: string[], load: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 100) out.push(...(await load(names.slice(i, i + 100))));
  return out;
}

type Gl = { posting_date: string; voucher_type: string; voucher_no: string; debit: number; credit: number; against_voucher: string | null; creation: string };
type Voucher = { type: string; no: string; date: string; creation: string; net: number; refs: string[] };
type Pe = { name: string; payment_type: string; paid_amount: number; paid_to: string | null; paid_from: string | null; mode_of_payment: string | null; reference_no: string | null };
type Move = { paid_amount: number; paid_from: string; paid_to: string; mode_of_payment: string | null; remarks: string | null };
type Je = { name: string; voucher_type: string; user_remark: string | null; cheque_no: string | null; line: string; account: string; party: string | null; debit: number; credit: number };
type Si = { name: string; is_return: number; discount_amount: number; line: string; code: string; qty: number; stock_qty: number; uom: string | null; rate: number; amount: number };

// اسم الحساب من غير الرقم والشركة - an account's name without its number and company
const bareAccount = (a: string) => a.replace(/^\d+\s*-\s*/, "").replace(/\s*-\s*AC$/, "").trim();
const isBox = (a: string) => a === mainTreasuryAccount() || /(^|\s)(خزنة|الخزينة)(\s|$)/.test(bareAccount(a));

type Setup = { accounts: Map<string, string> };
// طريقة الدفع للعميل: نقدي / اسم المحفظة / انستاباي… - the method as the customer knows it
function methodOf(setup: Setup, account: string | null, mode: string | null): string {
  const wallet = walletConfig(walletNumberOf(setup, account));
  if (wallet) return wallet.label;
  if (account && isBox(account)) return "نقدي";
  return account ? bareAccount(account) : mode || "دفعة";
}

// الملاحظة الداخلية من غير العلامات بتاعتنا - an internal remark without our own markers
const cleanRemark = (t: string | null) =>
  (t ?? "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s*[-–—]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s\-–—]+$/, "")
    .slice(0, 110);

const shortDoc = (d: string) => d.replace(/^ACC-(SINV|PAY)-\d{4}-0*/, "");
function refsText(refs: string[]): string {
  const invoices = Array.from(new Set(refs.filter((x) => /SINV/.test(x)))).map(shortDoc);
  if (!invoices.length) return "تحت الحساب";
  return invoices.length > 3 ? `على ${invoices.length} فواتير` : `على فاتورة ${invoices.join(" / ")}`;
}

// "Nos" (وحدة ERPNext الافتراضية) = قطعة - ERPNext's default unit = a piece
const unitName = (uom: string | null) => (!uom || /^(nos|unit|piece)/i.test(uom.trim()) ? "قطعة" : shortUnit(uom) || "قطعة");

// العميل من رقم فاتورة (كارت المندوب عنده الاسم بس) - the customer from an invoice (the rep card only knows his name)
export async function customerOfInvoice(invoice: string): Promise<string | null> {
  const rows = await list<{ customer: string }>({ doctype: "Sales Invoice", filters: [["name", "=", invoice]], fields: ["customer"], limit_page_length: 1 });
  return rows[0]?.customer ?? null;
}

async function profile(id: string): Promise<Statement["customer"] | null> {
  // بيانات صفحة العملاء (بالمندوب)، ولو اتأخرت أو العميل مش فيها: من ERPNext على طول - the customers page's row (with the rep), else ERPNext
  const slow = new Promise<null>((ok) => setTimeout(() => ok(null), 12_000));
  const known = await Promise.race([customerRows().catch(() => null), slow]);
  const row = known?.rows.find((r) => r.id === id);
  if (row) {
    const rep = row.repId ? dashboardConfig.sales.reps.find((r) => r.id === row.repId)?.name ?? null : null;
    return { id, name: row.name, phone: row.mobile, address: row.address, area: row.area, rep: row.isDistributor ? "موزع" : rep ?? "المصنع (بيع مباشر)" };
  }
  const [doc] = await list<{ name: string; customer_name: string | null; mobile_no: string | null; territory: string | null }>({
    doctype: "Customer",
    filters: [["name", "=", id]],
    fields: ["name", "customer_name", "mobile_no", "territory"],
    limit_page_length: 1,
  });
  return doc ? { id, name: doc.customer_name || doc.name, phone: doc.mobile_no, address: null, area: doc.territory, rep: null } : null;
}

export async function customerStatement(id: string, fromRaw: string | null, toRaw: string | null): Promise<Statement | null> {
  const first = await build(id, fromRaw, toRaw);
  // مستند اتسجل بين الطلبين = فرق وهمي: محاولة تانية قبل التحذير - a document posted between the two requests: retry once before warning
  return first && !first.check.ok ? build(id, fromRaw, toRaw) : first;
}

async function build(id: string, fromRaw: string | null, toRaw: string | null): Promise<Statement | null> {
  const today = cairoToday();
  const to = toRaw ?? today;
  const receivable = await receivableAccount();
  const party = [["company", "=", company], ["party_type", "=", "Customer"], ["party", "=", id], ["is_cancelled", "=", 0], ["posting_date", "<=", to]];
  const [customer, gl, erp, accounts, setup] = await Promise.all([
    profile(id),
    list<Gl>({
      doctype: "GL Entry",
      filters: [...party, ["account", "=", receivable]],
      fields: ["posting_date", "voucher_type", "voucher_no", "debit", "credit", "against_voucher", "creation"],
      order_by: "posting_date asc, creation asc",
    }),
    debtsAt([id], to).then((m) => m.get(id) ?? 0),
    list<{ account: string; d: number; c: number }>({ doctype: "GL Entry", filters: [...party, ["account", "!=", receivable]], fields: ["account", "sum(debit) as d", "sum(credit) as c"], group_by: "account" }),
    paymentSetup(),
  ]);
  if (!customer) return null;
  const from = fromRaw ?? (gl[0] ? day(gl[0].posting_date) : to);

  let opening = 0;
  const vouchers = new Map<string, Voucher>();
  for (const g of gl) {
    const date = day(g.posting_date);
    const net = num(g.debit) - num(g.credit);
    if (date < from) {
      opening += net;
      continue;
    }
    const key = `${g.voucher_type}|${g.voucher_no}`;
    const v = vouchers.get(key) ?? { type: g.voucher_type, no: g.voucher_no, date, creation: g.creation, net: 0, refs: [] };
    v.net += net;
    if (g.against_voucher && g.against_voucher !== g.voucher_no) v.refs.push(g.against_voucher);
    vouchers.set(key, v);
  }
  opening = r2(opening);
  const all = Array.from(vouchers.values());
  const names = (type: string) => all.filter((v) => v.type === type).map((v) => v.no);
  const SI = "`tabSales Invoice Item`";
  const JA = "`tabJournal Entry Account`";

  const [lines, pes, jes] = await Promise.all([
    names("Sales Invoice").length
      ? list<Si>({
          doctype: "Sales Invoice",
          filters: [["docstatus", "=", 1], ["customer", "=", id], ["posting_date", ">=", from], ["posting_date", "<=", to]],
          fields: ["name", "is_return", "discount_amount", `${SI}.name as line`, `${SI}.item_code as code`, `${SI}.qty as qty`, `${SI}.stock_qty as stock_qty`, `${SI}.uom as uom`, `${SI}.rate as rate`, `${SI}.amount as amount`],
          order_by: `posting_date asc, ${SI}.idx asc`,
        })
      : Promise.resolve([] as Si[]),
    inChunks(names("Payment Entry"), (part) =>
      list<Pe>({ doctype: "Payment Entry", filters: [["name", "in", part]], fields: ["name", "payment_type", "paid_amount", "paid_to", "paid_from", "mode_of_payment", "reference_no"] })
    ),
    inChunks(names("Journal Entry"), (part) =>
      list<Je>({
        doctype: "Journal Entry",
        filters: [["name", "in", part]],
        fields: ["name", "voucher_type", "user_remark", "cheque_no", `${JA}.name as line`, `${JA}.account as account`, `${JA}.party as party`, `${JA}.debit as debit`, `${JA}.credit as credit`],
      })
    ),
  ]);

  // ✏️ تغييرات طريقة الدفع (تحويل داخلي على فاتورة / تحصيل من بتوع العميل) - method changes on his invoices / collections
  const refsOf = new Map(all.filter((v) => v.type === "Payment Entry").map((v) => [v.no, v.refs]));
  const moves = pes.length
    ? await list<Move>({
        doctype: "Payment Entry",
        filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "like", "paychg-%"], ["posting_date", ">=", from]],
        fields: ["paid_amount", "paid_from", "paid_to", "mode_of_payment", "remarks"],
        order_by: "creation asc",
      })
    : [];
  const baseOf = (x: string) => x.replace(/^(.+-\d{4}-\d+)-\d+$/, "$1");
  type Part = { account: string | null; mode: string | null; amount: number };
  const parts = new Map<string, Part[]>(pes.map((p) => [p.name, [{ account: p.payment_type === "Pay" ? p.paid_from : p.paid_to, mode: p.mode_of_payment, amount: num(p.paid_amount) }]]));
  for (const m of moves) {
    const inv = /فاتورة (\S+?):/.exec(m.remarks ?? "")?.[1];
    const col = /تحصيل (COL-\d+)/.exec(m.remarks ?? "")?.[1];
    const mine = pes.filter((p) => (col ? p.reference_no === col : !!inv && (refsOf.get(p.name) ?? []).some((x) => baseOf(x) === baseOf(inv))));
    const options = mine.flatMap((p) => (parts.get(p.name) ?? []).filter((x) => x.account === m.paid_from && x.amount >= num(m.paid_amount) - 0.009).map((x) => ({ p, x })));
    const hit = options.find((o) => zero(o.x.amount - num(m.paid_amount))) ?? options[0];
    if (!hit) continue;
    hit.x.amount = r2(hit.x.amount - num(m.paid_amount));
    parts.get(hit.p.name)!.push({ account: m.paid_to, mode: m.mode_of_payment, amount: num(m.paid_amount) });
  }

  // ===== السطور - the rows =====
  const productIndex = productOfItem();
  const itemsBy = new Map<string, { isReturn: boolean; discount: number; items: StatementItem[] }>();
  for (const l of lines) {
    const inv = itemsBy.get(l.name) ?? { isReturn: !!l.is_return, discount: num(l.discount_amount), items: [] };
    if (l.code) {
      const packaged = productIndex.has(l.code);
      inv.items.push({
        code: l.code,
        name: retailItemName(l.code),
        qty: r2(num(l.qty)),
        unit: packaged ? "باكت" : unitName(l.uom),
        packets: packaged ? r2(packetsOf(l.code, num(l.stock_qty))) : 0,
        price: r2(num(l.rate)),
        total: r2(num(l.amount)),
      });
    }
    itemsBy.set(l.name, inv);
  }
  const summary = (items: StatementItem[]): string => {
    const by = new Map<string, number>();
    for (const i of items) {
      const label = i.packets ? i.name : `${i.unit} ${i.name}`;
      by.set(label, (by.get(label) ?? 0) + Math.abs(i.packets || i.qty));
    }
    const packets = Math.abs(items.reduce((s, i) => s + i.packets, 0));
    return `${Array.from(by, ([label, q]) => `${n2(q)} ${/^\d/.test(label) ? "× " : ""}${label}`).join(" · ")}${packets ? ` (${n2(packets)} باكت)` : ""}`;
  };

  const rows: StatementRow[] = [];
  const methods = new Map<string, number>();
  const pay = (label: string, amount: number) => methods.set(label, r2((methods.get(label) ?? 0) + amount));
  const add = (v: Voucher, kind: StatementKind, net: number, text: string, extra: Partial<StatementRow> = {}) => {
    if (zero(net)) return;
    rows.push({ key: `${v.no}#${rows.length}`, date: v.date, kind, doc: v.no, text, debit: net > 0 ? r2(net) : 0, credit: net < 0 ? r2(-net) : 0, balance: 0, packets: 0, items: [], itemsDiscount: 0, ...extra });
  };
  const jeLines = new Map<string, Je[]>();
  for (const j of jes) jeLines.set(j.name, [...(jeLines.get(j.name) ?? []), j]);
  const peBy = new Map(pes.map((p) => [p.name, p]));

  // نفس اليوم: الفواتير الأول وبعدين الباقي بترتيب التسجيل - same day: invoices first, then the rest in posting order
  all.sort((a, b) => a.date.localeCompare(b.date) || Number(b.type === "Sales Invoice") - Number(a.type === "Sales Invoice") || a.creation.localeCompare(b.creation));
  for (const v of all) {
    if (v.type === "Sales Invoice") {
      const inv = itemsBy.get(v.no);
      const isReturn = inv?.isReturn ?? v.net < 0;
      const items = inv?.items ?? [];
      const discount = Math.abs(inv?.discount ?? 0);
      const text = `${summary(items) || "رصيد افتتاحي"}${discount > 0.004 ? ` — بعد خصم ${n2(discount)}` : ""}`;
      add(v, isReturn ? "return" : "invoice", v.net, text, { items, packets: r2(items.reduce((s, i) => s + i.packets, 0)), itemsDiscount: r2(discount) });
      continue;
    }
    if (v.type === "Payment Entry") {
      const p = peBy.get(v.no);
      const sign = v.net > 0 ? -1 : 1; // رد فلوس = بالسالب في المدفوع - a refund is negative in "paid"
      const money = Math.min(Math.abs(v.net), p ? num(p.paid_amount) : Math.abs(v.net));
      const mine = (parts.get(v.no) ?? []).filter((x) => x.amount > 0.004);
      const whole = mine.reduce((s, x) => s + x.amount, 0);
      const labels: string[] = [];
      let left = money;
      mine.forEach((x, i) => {
        const amount = i === mine.length - 1 ? r2(left) : r2((x.amount / whole) * money);
        left -= amount;
        const label = methodOf(setup, x.account, x.mode);
        pay(label, sign * amount);
        labels.push(mine.length > 1 ? `${label} ${n2(amount)}` : label);
      });
      if (!mine.length) pay("دفعة", sign * money);
      add(v, sign > 0 ? "payment" : "refund", -sign * money, `${labels.join(" + ") || "دفعة"} — ${refsText(v.refs)}`);
      // اللي اتقفل على العميل أكتر من المدفوع = خصم جوه الدفعة - credited above the money = a discount inside the payment
      add(v, "discount", -sign * (Math.abs(v.net) - money), `خصم مع الدفعة — ${refsText(v.refs)}`);
      continue;
    }
    // قيد يومية: بالحساب المقابل (خصم مسموح به / خزنة أو محفظة / غيره) - a journal: by its other side (discount / money / other)
    const j = jeLines.get(v.no) ?? [];
    const remark = cleanRemark(j[0]?.user_remark ?? null);
    const others = j.filter((x) => !x.party);
    const alone = j.length > 0 && j.every((x) => !x.party || (x.party === id && x.account === receivable));
    const buckets = new Map<string, { kind: "discount" | "money" | "settlement"; label: string; net: number }>();
    for (const o of others) {
      const wallet = walletNumberOf(setup, o.account);
      const kind = o.account === discountAccount() ? "discount" : wallet || isBox(o.account) ? "money" : "settlement";
      const label = kind === "money" ? methodOf(setup, o.account, null) : "";
      const b = buckets.get(kind + label) ?? { kind, label, net: 0 };
      b.net += num(o.credit) - num(o.debit); // نفس اتجاه العميل - the customer's direction
      buckets.set(kind + label, b);
    }
    const split = Array.from(buckets.values());
    const fits = alone && split.length > 0 && zero(split.reduce((s, b) => s + b.net, 0) - v.net);
    if (!fits || split.every((b) => b.kind === "settlement")) {
      const isOpening = j[0]?.voucher_type === "Opening Entry";
      add(v, isOpening ? "opening" : "settlement", v.net, isOpening ? remark || "رصيد افتتاحي" : /^debtfix-/.test(j[0]?.cheque_no ?? "") ? "مطابقة رصيد" : remark || "قيد تسوية");
      continue;
    }
    for (const b of split) {
      if (b.kind === "discount") add(v, "discount", b.net, remark || (b.net < 0 ? "خصم مسموح به" : "إلغاء خصم"));
      else if (b.kind === "money") {
        pay(b.label, -b.net);
        add(v, b.net < 0 ? "payment" : "refund", b.net, `${b.label} — ${remark || refsText(v.refs)}`);
      } else add(v, "settlement", b.net, remark || "قيد تسوية");
    }
  }

  let balance = opening;
  for (const r of rows) r.balance = balance = r2(balance + r.debit - r.credit);
  const closing = r2(balance);

  // ===== الإجماليات - the totals =====
  const netOf = (...kinds: StatementKind[]) => r2(rows.filter((r) => kinds.includes(r.kind)).reduce((s, r) => s + r.debit - r.credit, 0));
  const units = new Map<string, number>();
  for (const r of rows) for (const i of r.items) if (!i.packets) units.set(i.unit, r2((units.get(i.unit) ?? 0) + i.qty));
  const returned = r2(rows.filter((r) => r.kind === "return").reduce((s, r) => s + Math.abs(r.packets), 0));
  const totals: Statement["totals"] = {
    debit: r2(rows.reduce((s, r) => s + r.debit, 0)),
    credit: r2(rows.reduce((s, r) => s + r.credit, 0)),
    sales: netOf("invoice"),
    invoices: rows.filter((r) => r.kind === "invoice").length,
    packets: r2(rows.reduce((s, r) => s + r.packets, 0)),
    returnedPackets: returned,
    otherUnits: Array.from(units, ([unit, qty]) => ({ unit, qty })).filter((u) => !zero(u.qty)),
    paid: r2(Array.from(methods.values()).reduce((s, x) => s + x, 0)),
    methods: Array.from(methods, ([label, amount]) => ({ label, amount })).filter((m) => !zero(m.amount)).sort((a, b) => b.amount - a.amount),
    returns: r2(-netOf("return")),
    discounts: r2(-netOf("discount")),
    invoiceDiscounts: r2(rows.reduce((s, r) => s + (r.kind === "invoice" ? r.itemsDiscount : 0), 0)),
    settlements: netOf("settlement", "opening"),
  };
  const fromTotals = r2(opening + totals.sales - totals.returns - totals.paid - totals.discounts + totals.settlements);
  const problem = !zero(erp - closing)
    ? `رصيد آخر المدة في الكشف ${n2(closing)} ورصيد ERPNext في نفس اليوم ${n2(erp)} — فرق ${n2(closing - erp)}`
    : !zero(fromTotals - closing)
      ? `الإجماليات بتطلع ${n2(fromTotals)} ورصيد آخر المدة ${n2(closing)} — فرق ${n2(fromTotals - closing)}`
      : null;
  return {
    customer,
    from,
    to,
    today,
    generatedAt: new Date().toISOString(),
    opening,
    closing,
    rows,
    totals,
    check: { erp: r2(erp), ok: !problem, problem },
    otherAccounts: accounts.map((a) => ({ account: bareAccount(a.account), balance: r2(num(a.d) - num(a.c)) })).filter((a) => !zero(a.balance)),
  };
}
