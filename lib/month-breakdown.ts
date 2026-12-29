// تفاصيل دواير ملخص الشهر (البوب أب لما تدوس على دايرة) - قراية بس من ERPNext، بنفس فلاتر وحساب كل دايرة بالظبط
// (lib/month-summary.ts) عشان الإجمالي يطلع زي رقم الدايرة. كل مصدر بيتبني مرة واحدة لدوايره كلها (الوارد والمنصرف
// مع بعض ...) وبيتكيّش 5 دقايق في الذاكرة و Redis (stale-while-revalidate زي الملخص) فالبوب أب بيفتح على طول
// The month summary circle breakdowns (the popup when a circle is tapped) - read-only from ERPNext, with exactly the
// filters and math of each circle (lib/month-summary.ts) so the total equals the circle. Each source is built once for
// all its circles (money in + out together ...) and cached 5 min in memory and Redis (stale-while-revalidate like the
// summary), so the popup opens at once
import { dashboardConfig } from "@/config/dashboard.config";
import { isRemovedBatchId } from "./batches";
import { erpPost, erpToday } from "./erp";
import { stripActor } from "./actor-context";
import { isMonth } from "./month";
import { periods } from "./month-summary";
import { doctypeInfo } from "./production";
import { FACTORY_SPLIT_LABEL } from "./factory-split";
import { factoryKinds, packetsOf, productOfItem, type FactoryKind } from "./sales";
import { charcoalLines, WOOD_ITEMS } from "./charcoal";
import { loadStockBalances } from "./data-source";
import { redis, redisSettings } from "./redis";
import type { CircleId } from "./month-summary-types";
import type { BreakdownEntry, BreakdownId, BreakdownPart, BreakdownTab, MonthBreakdown } from "./month-breakdown-types";
import { noCache } from "./no-cache";

const CACHE_MS = 5 * 60_000;
const MAX_ENTRIES = 50;
const UNCLASSIFIED = "غير مصنف";
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

async function getList<T>(doctype: string, body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, limit_page_length: 0, ...body });
  return message;
}
// قايمة أسامي طويلة على كذا طلب - a long name list over several requests
async function inChunks<T>(names: string[], run: (chunk: string[]) => Promise<T[]>, size = 300): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < names.length; i += size) chunks.push(names.slice(i, i + size));
  return (await Promise.all(chunks.map(run))).flat();
}

// "5242 - مصاريف سيارات - AC" ← "مصاريف سيارات"
const shortAccount = (a: string) => a.replace(/^\s*\d+\s*-\s*/, "").replace(/\s*-\s*AC\s*$/i, "").trim() || a;
const shortWarehouse = (w: string) => w.replace(/\s*-\s*AC\s*$/i, "").trim() || w;
const clean = (s: unknown) =>
  stripActor(String(s ?? ""))
    .replace(/<[^>]+>/g, " ")
    .replace(/\bNo Remarks\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
const desc = (...bits: unknown[]) => bits.map(clean).filter(Boolean).filter((b, i, a) => a.indexOf(b) === i).join(" · ").slice(0, 160);

// ===== الأجزاء - the parts =====
type EntryIn = Omit<BreakdownEntry, "value">;
class Parts {
  private map = new Map<string, { value: number; entries: Map<string, BreakdownEntry> }>();
  private slot(name: string) {
    let p = this.map.get(name);
    if (!p) this.map.set(name, (p = { value: 0, entries: new Map() }));
    return p;
  }
  // قيمة + الحركة اللي وراها (نفس المستند في نفس الجزء بيتجمع) - a value + its entry (same document in one part adds up)
  add(name: string, value: number, entry?: EntryIn) {
    if (!Number.isFinite(value) || value === 0) return;
    const p = this.slot(name);
    p.value += value;
    if (entry) this.entry(name, entry, value);
  }
  // حركة بس (من غير ما تغير القيمة) - an entry only (the value is unchanged)
  entry(name: string, entry: EntryIn, value: number) {
    const p = this.slot(name);
    const hit = p.entries.get(entry.doc);
    if (hit) hit.value += value;
    else p.entries.set(entry.doc, { ...entry, value });
  }
  // الأجزاء من الكبير للصغير، ومجموعها بعد التقريب = الإجمالي بالظبط ("غير مصنف" = الفرق، آخر صف)
  // tolerance = فرق تقريب صغير بيتضاف لأكبر جزء بدل "غير مصنف" (رصيد الخشب: كل نوع فرعي متقرب لوحده)
  // The parts big → small; after rounding they add up to the total exactly ("غير مصنف" = the difference, last row).
  // tolerance = a small rounding difference added to the biggest part instead of "غير مصنف" (wood stock: each sub-type
  // is rounded on its own)
  build(total: number, decimals: number, tolerance = 0): BreakdownPart[] {
    const u = 10 ** decimals;
    const entriesOf = (m: Map<string, BreakdownEntry>) =>
      Array.from(m.values())
        .map((e) => ({ ...e, value: round(e.value, decimals) }))
        .filter((e) => e.value !== 0)
        .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.doc < b.doc ? 1 : -1));
    const named = Array.from(this.map.entries()).filter(([n]) => n !== UNCLASSIFIED);
    // التقريب بأكبر باقي: مجموع الأجزاء المتقربة = مجموعهم الحقيقي متقرب - largest remainder: rounded parts sum to their rounded sum
    const raw = named.map(([, p]) => p.value * u);
    const base = raw.map(Math.round);
    let delta = Math.round(raw.reduce((n, v) => n + v, 0)) - base.reduce((n, v) => n + v, 0);
    const order = raw.map((v, i) => i).sort((a, b) => (raw[b] - base[b]) * Math.sign(delta) - (raw[a] - base[a]) * Math.sign(delta));
    for (const i of order) {
      if (delta === 0) break;
      base[i] += Math.sign(delta);
      delta -= Math.sign(delta);
    }
    const parts: BreakdownPart[] = named
      .map(([name, p], i) => {
        const all = entriesOf(p.entries);
        return { name, value: base[i] / u, count: all.length, entries: all.slice(0, MAX_ENTRIES) };
      })
      .filter((p) => p.value !== 0)
      .sort((a, b) => b.value - a.value);
    let rest = round(total - parts.reduce((n, p) => n + p.value, 0), decimals);
    if (rest !== 0 && Math.abs(rest) <= tolerance && parts.length > 0) {
      parts[0].value = round(parts[0].value + rest, decimals);
      rest = 0;
    }
    const loose = this.map.get(UNCLASSIFIED);
    const looseEntries = loose ? entriesOf(loose.entries) : [];
    if (rest !== 0 || looseEntries.length > 0) {
      parts.push({ name: UNCLASSIFIED, value: rest, unclassified: true, count: looseEntries.length, entries: looseEntries.slice(0, MAX_ENTRIES) });
    }
    return parts;
  }
}

type Draft = { total: number; decimals: number; unit: string; tabs: { id: string; title: string; parts: Parts }[]; note?: string; tolerance?: number };
type Period = { from: string; to: string };

// ===== إجمالي الوارد / إجمالي المنصرف =====
// نفس cashFlow: كل مستند بيتصفّى على حسابات الفلوس كلها مع بعض (التحويل الداخلي بيتشال). المصدر = الحسابات التانية في نفس
// المستند (الوارد: الجانب الدائن، المنصرف: الجانب المدين)، والمبلغ بيتوزع عليهم بالنسبة. التاب التاني = لكل خزنة / محفظة
// Same as cashFlow: each voucher netted across all money accounts (internal moves removed). The source = the other
// accounts of the same voucher (money in: their credit side, money out: their debit side), shared out pro rata. The
// second tab = per cash box / wallet
const MONEY_ACCOUNTS = dashboardConfig.home.monthSummary.moneyAccounts;
type GlRow = { account: string; voucher_type: string; voucher_no: string; posting_date: string; debit: number | null; credit: number | null; party: string | null; remarks: string | null };
async function moneyGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const rows = await getList<GlRow>("GL Entry", {
    filters: [
      ["account", "in", MONEY_ACCOUNTS],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
      ["is_opening", "!=", "Yes"],
      ["voucher_type", "!=", "Period Closing Voucher"],
    ],
    fields: ["account", "voucher_type", "voucher_no", "posting_date", "debit", "credit", "party", "remarks"],
  });
  type V = { type: string; no: string; date: string; d: number; c: number; party: string; remarks: string; rows: GlRow[] };
  const vouchers = new Map<string, V>();
  const key = (type: string, no: string) => `${type}|${no}`;
  for (const r of rows) {
    const k = key(r.voucher_type, r.voucher_no);
    const v = vouchers.get(k) ?? { type: r.voucher_type, no: r.voucher_no, date: String(r.posting_date).slice(0, 10), d: 0, c: 0, party: "", remarks: "", rows: [] };
    v.d += Number(r.debit) || 0;
    v.c += Number(r.credit) || 0;
    v.party ||= clean(r.party);
    v.remarks ||= clean(r.remarks);
    v.rows.push(r);
    vouchers.set(k, v);
  }
  // الحسابات التانية في المستندات اللي فيها وارد أو منصرف - the other accounts of the vouchers with money in / out
  const moving = Array.from(vouchers.values()).filter((v) => Math.abs(v.d - v.c) > 0.0001);
  const counters = await inChunks(Array.from(new Set(moving.map((v) => v.no))), (chunk) =>
    getList<{ voucher_type: string; voucher_no: string; account: string; d: number | null; c: number | null }>("GL Entry", {
      filters: [
        ["voucher_no", "in", chunk],
        ["is_cancelled", "=", 0],
        ["account", "not in", MONEY_ACCOUNTS],
      ],
      fields: ["voucher_type", "voucher_no", "account", "sum(debit) as d", "sum(credit) as c"],
      group_by: "voucher_type, voucher_no, account",
    })
  );
  const counterOf = new Map<string, { account: string; net: number }[]>();
  for (const c of counters) {
    const k = key(c.voucher_type, c.voucher_no);
    const list = counterOf.get(k) ?? [];
    list.push({ account: c.account, net: (Number(c.d) || 0) - (Number(c.c) || 0) });
    counterOf.set(k, list);
  }

  const inSource = new Parts();
  const inBox = new Parts();
  const outSource = new Parts();
  const outBox = new Parts();
  let totalIn = 0;
  let totalOut = 0;
  for (const [k, v] of Array.from(vouchers)) {
    const internal = Math.min(v.d, v.c);
    const netIn = v.d - internal;
    const netOut = v.c - internal;
    totalIn += netIn;
    totalOut += netOut;
    // سند الدفع/القبض: اسم الطرف بس (الملاحظة الإنجليزي اللي ERPNext بيكتبها لوحده طويلة ومكررة) - a payment: the party only
    const entry = { date: v.date, doc: v.no, desc: v.type === "Payment Entry" && v.party ? v.party : desc(v.party, v.remarks) };
    // لكل خزنة (نفس توزيع cashFlow) - per box (cashFlow's share-out)
    for (const r of v.rows) {
      const d = Number(r.debit) || 0;
      const c = Number(r.credit) || 0;
      const rowIn = d - (v.d > 0 ? (d * internal) / v.d : 0);
      const rowOut = c - (v.c > 0 ? (c * internal) / v.c : 0);
      inBox.add(shortAccount(r.account), rowIn, entry);
      outBox.add(shortAccount(r.account), rowOut, entry);
    }
    // المصدر - the source
    const share = (amount: number, target: Parts, weights: { account: string; w: number }[]) => {
      if (amount <= 0.0001) return;
      const sum = weights.reduce((n, x) => n + x.w, 0);
      if (sum <= 0) return target.entry(UNCLASSIFIED, entry, amount);
      for (const x of weights) target.add(shortAccount(x.account), (amount * x.w) / sum, entry);
    };
    const others = counterOf.get(k) ?? [];
    share(netIn, inSource, others.filter((o) => o.net < 0).map((o) => ({ account: o.account, w: -o.net })));
    share(netOut, outSource, others.filter((o) => o.net > 0).map((o) => ({ account: o.account, w: o.net })));
  }
  const note = "التحويلات بين حساباتنا (الخزنة والمحافظ) مش داخلة";
  return {
    collected: {
      total: round(totalIn),
      decimals: 0,
      unit: "ج.م",
      note,
      tabs: [
        { id: "source", title: "حسب المصدر (الحساب)", parts: inSource },
        { id: "box", title: "حسب الخزنة / المحفظة", parts: inBox },
      ],
    },
    expenses: {
      total: round(totalOut),
      decimals: 0,
      unit: "ج.م",
      note,
      tabs: [
        { id: "source", title: "حسب البند (الحساب)", parts: outSource },
        { id: "box", title: "حسب الخزنة / المحفظة", parts: outBox },
      ],
    },
  };
}

// ===== صيانة عربيات / صيانة مصنع =====
// الدايرة = (مدين − دائن) على حسابات الكونفج. البند = "نوع المصروف" في سطور مطالبة المصروفات (Expense Claim) اللي وراها،
// وأي مستند تاني (قيد يومية ...) بنوعه. العربية: حقل vehicle، وإلا من الوصف (سوزوكي 1، الدبابة ...)
// The circle = (debit − credit) on the configured accounts. The line = the "expense type" of the Expense Claim lines
// behind it; any other voucher (journal entry ...) by its type. The vehicle: the vehicle field, else from the description
const ACC = dashboardConfig.home.monthSummary.accounts;
const VOUCHER_LABEL: Record<string, string> = {
  "Journal Entry": "قيود يومية",
  "Payment Entry": "مدفوعات",
  "Purchase Invoice": "فواتير شراء",
  "Expense Claim": "مطالبات مصروفات",
};
const norm = (s: string) => s.replace(/[ىي]/g, "ي").replace(/[ةه]/g, "ه").replace(/[أإآ]/g, "ا");
export function vehicleOf(text: string): string | null {
  const t = norm(text);
  const found = new Set<string>();
  for (const m of Array.from(t.matchAll(/سو?زوكي\s*(\d+)((?:\s*(?:و|،|,|-)\s*\d+)*)/g))) {
    found.add(`سوزوكي ${m[1]}`);
    for (const n of m[2].match(/\d+/g) ?? []) found.add(`سوزوكي ${n}`);
  }
  if (/دبابه/.test(t)) found.add("الدبابة");
  if (/م[يا]?تسو?بيشي/.test(t)) found.add("متسوبيشي");
  if (found.size === 0) return null;
  return found.size === 1 ? Array.from(found)[0] : "أكتر من عربية";
}
async function maintenanceGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const accounts = Array.from(new Set([...ACC.vehicleMaintenance, ...ACC.factoryMaintenance]));
  if (accounts.length === 0) return {};
  const rows = await getList<GlRow>("GL Entry", {
    filters: [
      ["account", "in", accounts],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
    ],
    fields: ["account", "voucher_type", "voucher_no", "posting_date", "debit", "credit", "party", "remarks"],
  });
  const claims = Array.from(new Set(rows.filter((r) => r.voucher_type === "Expense Claim").map((r) => r.voucher_no)));
  const child = "`tabExpense Claim Detail`";
  type Line = { name: string; employee_name: string | null; vehicle: string | null; remark: string | null; expense_type: string | null; description: string | null; amount: number | null; account: string; line_vehicle: string | null };
  const lines = await inChunks(claims, (chunk) =>
    getList<Line>("Expense Claim", {
      filters: [
        ["name", "in", chunk],
        ["Expense Claim Detail", "default_account", "in", accounts],
      ],
      fields: ["name", "employee_name", "vehicle", "remark", `${child}.expense_type as expense_type`, `${child}.description as description`, `${child}.sanctioned_amount as amount`, `${child}.default_account as account`, `${child}.vehicle as line_vehicle`],
    })
  );
  const linesOf = new Map<string, Line[]>();
  for (const l of lines) {
    const k = `${l.name}|${l.account}`;
    linesOf.set(k, [...(linesOf.get(k) ?? []), l]);
  }

  const circle = (accs: string[], second: "vehicle" | "account"): Draft => {
    const set = new Set(accs);
    const byLine = new Parts();
    const bySecond = new Parts();
    let total = 0;
    // مستند + حساب - per voucher + account
    const groups = new Map<string, { r: GlRow; net: number }>();
    for (const r of rows) {
      if (!set.has(r.account)) continue;
      const net = (Number(r.debit) || 0) - (Number(r.credit) || 0);
      total += net;
      const k = `${r.voucher_type}|${r.voucher_no}|${r.account}`;
      const g = groups.get(k) ?? { r, net: 0 };
      g.net += net;
      groups.set(k, g);
    }
    const secondOf = (r: GlRow, text: string, lineVehicle?: string | null) =>
      second === "account"
        ? shortAccount(r.account)
        : // حقل العربية في ERPNext ("سوزوكي 1 - AC" / "ميتسوبيشى") بيتوحد مع اللي في الوصف - the ERPNext vehicle field is unified with the description's
          (clean(lineVehicle) && (vehicleOf(clean(lineVehicle)) ?? shortWarehouse(clean(lineVehicle)))) || vehicleOf(text) || UNCLASSIFIED;
    for (const { r, net } of Array.from(groups.values())) {
      const date = String(r.posting_date).slice(0, 10);
      const ls = r.voucher_type === "Expense Claim" ? (linesOf.get(`${r.voucher_no}|${r.account}`) ?? []) : [];
      let covered = 0;
      for (const l of ls) {
        const amount = Number(l.amount) || 0;
        covered += amount;
        const text = `${clean(l.description)} ${clean(l.remark)}`;
        const entry = { date, doc: r.voucher_no, desc: desc(l.description, l.employee_name) };
        byLine.add(clean(l.expense_type) || "بدون نوع مصروف", amount, entry);
        bySecond.add(secondOf(r, text, l.line_vehicle || l.vehicle), amount, entry);
      }
      const rest = net - covered;
      if (Math.abs(rest) < 0.005) continue;
      const entry = { date, doc: r.voucher_no, desc: desc(r.party, r.remarks, VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type) };
      if (ls.length > 0) {
        // المطالبة متسجلة في الحساب بمبلغ غير سطورها - the claim's ledger amount differs from its lines
        byLine.entry(UNCLASSIFIED, entry, rest);
        bySecond.entry(UNCLASSIFIED, entry, rest);
        continue;
      }
      // 💸 صرف المناديب من التطبيق (قيد «صرف - المندوب - النوع - …»): بند لوحده بالنوع - app rep expenses: their own line, by type
      const repExp = r.voucher_type === "Journal Entry" ? /^(?:تصحيح )?صرف - .*? - (.+?) - /.exec(clean(r.remarks)) : null;
      byLine.add(repExp ? `💸 صرف مناديب — ${/^تصحيح/.test(clean(r.remarks)) ? "تصحيح" : repExp[1]}` : VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type, rest, entry);
      bySecond.add(secondOf(r, clean(r.remarks)), rest, entry);
    }
    return {
      total: round(total),
      decimals: 0,
      unit: "ج.م",
      note: `الحسابات: ${accs.map(shortAccount).join("، ")}`,
      tabs: [
        { id: "line", title: "حسب البند", parts: byLine },
        second === "vehicle" ? { id: "vehicle", title: "حسب العربية", parts: bySecond } : { id: "account", title: "حسب الحساب", parts: bySecond },
      ],
    };
  };
  return { vehicleMaint: circle(ACC.vehicleMaintenance, "vehicle"), factoryMaint: circle(ACC.factoryMaintenance, "account") };
}

// ===== باكت مبيوع / قيمة المبيعات =====
// نفس allPacketsBetween / salesValueBetween: كل فواتير البيع المعتمدة (المرتجع بالسالب). البايع = المندوب (مخزن
// عربيته)، وإلا الموزع (العميل)، وإلا المخزن اللي اتباع منه. قيمة الفاتورة (rounded_total) بتتوزع على أصنافها بنسبة صافي كل صنف
// Same as allPacketsBetween / salesValueBetween: every submitted sales invoice (returns negative). The seller = the rep
// (their van's warehouse), else the distributor (the customer), else the warehouse sold from. The invoice value
// (rounded_total) is shared over its items by each item's net amount
const SALES = dashboardConfig.sales;
const SOURCE_LABEL: Record<FactoryKind, string> = {
  distributors: `المصنع · ${FACTORY_SPLIT_LABEL.distributors}`,
  factory: `المصنع · ${FACTORY_SPLIT_LABEL.factory}`,
  other: `المصنع · ${FACTORY_SPLIT_LABEL.other}`,
};
const REP_BY_WH = new Map(SALES.reps.map((r) => [r.warehouse, r.name]));
const NAME_BY_CODE = new Map(dashboardConfig.prices.products.map((p) => [p.itemCode, p.name]));
async function salesGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const child = "`tabSales Invoice Item`";
  type Row = {
    name: string;
    posting_date: string;
    customer: string;
    customer_name: string | null;
    customer_group: string | null;
    rounded_total: number | null;
    grand_total: number | null;
    item_code: string;
    item_name: string | null;
    stock_qty: number | null;
    net_amount: number | null;
    warehouse: string | null;
  };
  const rows = await getList<Row>("Sales Invoice", {
    filters: [
      ["docstatus", "=", 1],
      ["posting_date", ">=", p.from],
      ["posting_date", "<=", p.to],
    ],
    fields: [
      "name",
      "posting_date",
      "customer",
      "customer_name",
      "customer_group",
      "rounded_total",
      "grand_total",
      `${child}.item_code as item_code`,
      `${child}.item_name as item_name`,
      `${child}.stock_qty as stock_qty`,
      `${child}.net_amount as net_amount`,
      `${child}.warehouse as warehouse`,
    ],
  });
  const products = productOfItem();
  // المناديب = بيع العربيات، والمصنع = أي بيع تاني (نفس تعريف كل الصفحات) - reps = van sales, the factory = any other sale (one definition everywhere)
  const kinds = await factoryKinds(rows.filter((r) => !REP_BY_WH.has(r.warehouse ?? "")).map((r) => ({ id: r.customer, group: r.customer_group })));
  const sourceOf = (r: Row) => (r.warehouse && REP_BY_WH.has(r.warehouse) ? "المناديب" : SOURCE_LABEL[kinds.get(r.customer) ?? "other"]);
  const sellerOf = (r: Row) => {
    const rep = r.warehouse ? REP_BY_WH.get(r.warehouse) : undefined;
    if (rep) return `المندوب ${rep}`;
    if (kinds.get(r.customer) === "distributors") return `الموزع ${clean(r.customer_name) || r.customer}`;
    return r.warehouse ? shortWarehouse(r.warehouse) : UNCLASSIFIED;
  };
  const productName = (r: Row) => NAME_BY_CODE.get(r.item_code) ?? (clean(r.item_name) || r.item_code);

  const pkProduct = new Parts();
  const pkSeller = new Parts();
  const pkSource = new Parts();
  const vProduct = new Parts();
  const vSeller = new Parts();
  let packets = 0;
  let value = 0;
  const invoices = new Map<string, Row[]>();
  for (const r of rows) invoices.set(r.name, [...(invoices.get(r.name) ?? []), r]);
  for (const [name, items] of Array.from(invoices)) {
    const head = items[0];
    const date = String(head.posting_date).slice(0, 10);
    const entry = { date, doc: name, desc: desc(head.customer_name || head.customer) };
    for (const r of items) {
      if (!products.has(r.item_code)) continue;
      const pk = packetsOf(r.item_code, Number(r.stock_qty ?? 0));
      packets += pk;
      pkProduct.add(productName(r), pk, entry);
      pkSeller.add(sellerOf(r), pk, entry);
      pkSource.add(sourceOf(r), pk, entry);
    }
    const total = Number(head.rounded_total) || Number(head.grand_total) || 0;
    value += total;
    vSeller.add(sellerOf(head), total, entry);
    const net = items.reduce((n, r) => n + (Number(r.net_amount) || 0), 0);
    if (net === 0) {
      vProduct.entry(UNCLASSIFIED, entry, total);
      continue;
    }
    for (const r of items) vProduct.add(productName(r), (total * (Number(r.net_amount) || 0)) / net, entry);
  }
  return {
    packets: {
      total: round(packets),
      decimals: 0,
      unit: "باكت",
      note: "كل فواتير البيع المعتمدة، والمرتجع بيتطرح",
      tabs: [
        { id: "product", title: "حسب الصنف", parts: pkProduct },
        { id: "seller", title: "حسب المندوب / الموزع", parts: pkSeller },
        { id: "source", title: "مناديب / مصنع", parts: pkSource },
      ],
    },
    salesValue: {
      total: round(value),
      decimals: 0,
      unit: "ج.م",
      note: "إجمالي كل فاتورة (بعد الخصم والتقريب)، والمرتجع بالسالب",
      tabs: [
        { id: "seller", title: "حسب المندوب / الموزع", parts: vSeller },
        { id: "product", title: "حسب الصنف", parts: vProduct },
      ],
    },
  };
}

// ===== شكاير منتجة: Stock Entry "Manufacture" (نفس فلاتر الدايرة) - sacks produced (the circle's filters) =====
const SACK_OF = new Map<string, { type: string; grade: string }>();
for (const [type, grades] of Object.entries(dashboardConfig.erp.stock.sacks)) {
  for (const [grade, f] of Object.entries(grades)) if (f.source === "erp") for (const code of f.itemCodes) SACK_OF.set(code, { type: type.replace(/^شكاير\s+/, ""), grade });
}
async function sacksGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const child = "`tabStock Entry Detail`";
  const rows = await getList<{ name: string; posting_date: string; item_code: string; qty: number | null }>("Stock Entry", {
    filters: [
      ["docstatus", "=", 1],
      ["stock_entry_type", "=", "Manufacture"],
      ["posting_date", "between", [p.from, p.to]],
      ["Stock Entry Detail", "item_code", "in", Array.from(SACK_OF.keys())],
      ["Stock Entry Detail", "t_warehouse", "is", "set"],
    ],
    fields: ["name", "posting_date", `${child}.item_code as item_code`, `${child}.transfer_qty as qty`],
  });
  const byType = new Parts();
  const byGrade = new Parts();
  let total = 0;
  for (const r of rows) {
    // نفس فلتر الدايرة بالظبط - exactly the circle's filter
    if (!SACK_OF.has(r.item_code)) continue;
    const q = Number(r.qty ?? 0);
    total += q;
    const s = SACK_OF.get(r.item_code)!;
    const entry = { date: String(r.posting_date).slice(0, 10), doc: r.name, desc: r.item_code };
    byType.add(s.type, q, entry);
    byGrade.add(s.grade, q, entry);
  }
  return {
    sacks: {
      total: round(total),
      decimals: 0,
      unit: "شكارة",
      note: "أذون التصنيع (Manufacture) اللي دخلت شكاير المخزن",
      tabs: [
        { id: "type", title: "حسب النوع", parts: byType },
        { id: "grade", title: "حسب الدرجة", parts: byGrade },
      ],
    },
  };
}

// ===== خشب دخل الأفران: الترولات الخارجة (Kiln Exit) بالوزن - wood into the kilns: the kiln exits by weight =====
async function productionGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const mapping = dashboardConfig.erp.batches;
  if (mapping.source !== "erp") throw new Error("erp.batches is manual");
  const info = await doctypeInfo(mapping);
  const has = (f: string) => info.fields.includes(f);
  const fields = ["name", "kiln", "exit_time", ...[mapping.typeField, mapping.roomField, mapping.batchIdField].filter(has), ...(info.hasWeight ? [mapping.weightField] : [])];
  const rows = await getList<Record<string, string | number | null>>(mapping.exitsDoctype, {
    filters: [
      ["exit_time", ">=", `${p.from} 00:00:00`],
      ["exit_time", "<=", `${p.to} 23:59:59`],
      ["docstatus", "!=", 2],
    ],
    fields,
  });
  const byType = new Parts();
  const byKiln = new Parts();
  let tons = 0;
  let unweighed = 0;
  for (const r of rows) {
    if (isRemovedBatchId(r[mapping.batchIdField])) continue; // ترول اتشال من طرحة - a removed trolley
    const date = String(r.exit_time ?? "").slice(0, 10);
    if (date < p.from || date > p.to) continue;
    const kg = Number(info.hasWeight ? r[mapping.weightField] : 0);
    const t = Number.isFinite(kg) && kg > 0 ? kg / 1000 : 0;
    if (t === 0) unweighed += 1;
    tons += t;
    const kiln = clean(r.kiln) || UNCLASSIFIED;
    const type = (has(mapping.typeField) && clean(r[mapping.typeField])) || UNCLASSIFIED;
    const room = has(mapping.roomField) ? clean(r[mapping.roomField]) : "";
    const entry = { date, doc: String(r.name), desc: desc(`${kiln} · ${type}`, room && `غرفة ${room}`, String(r.exit_time ?? "").slice(11, 16)) };
    byType.add(type, t, entry);
    byKiln.add(kiln, t, entry);
  }
  return {
    production: {
      total: round(tons, 2),
      decimals: 2,
      unit: "طن",
      note: unweighed > 0 ? `${unweighed} ترول من غير وزن (مش داخلين في الطن)` : "وزن الترولات الخارجة من الأفران",
      tabs: [
        { id: "type", title: "حسب نوع الخشب", parts: byType },
        { id: "kiln", title: "حسب الفرن", parts: byKiln },
      ],
    },
  };
}

// ===== خشب وارد / خشب مستهلك (Stock Ledger Entry، نفس woodFlows) - wood in / used (SLE, same as woodFlows) =====
const WOOD_TYPE = new Map<string, string>();
for (const [type, f] of Object.entries(dashboardConfig.erp.stock.wood)) if (f.source === "erp") for (const code of f.itemCodes) WOOD_TYPE.set(code, type);
const woodTypeOf = (item: string) => WOOD_TYPE.get(item) ?? item;
const ENTRY_TYPE_LABEL: Record<string, string> = {
  Manufacture: "تصنيع (الأفران)",
  "Material Issue": "صرف مواد",
  "Material Transfer": "تحويل بين المخازن",
  "Material Receipt": "استلام مواد",
  Repack: "إعادة تعبئة",
};
async function woodGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const buy = ["Purchase Invoice", "Purchase Receipt"];
  const rows = await getList<{ voucher_type: string; voucher_no: string; posting_date: string; item_code: string; warehouse: string; actual_qty: number | null }>("Stock Ledger Entry", {
    filters: [
      ["item_code", "in", WOOD_ITEMS],
      ["voucher_type", "in", [...buy, "Stock Entry"]],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
    ],
    fields: ["voucher_type", "voucher_no", "posting_date", "item_code", "warehouse", "actual_qty"],
  });
  const names = (types: string[]) => Array.from(new Set(rows.filter((r) => types.includes(r.voucher_type)).map((r) => r.voucher_no)));
  const [pi, pr, se] = await Promise.all([
    inChunks(names(["Purchase Invoice"]), (chunk) => getList<{ name: string; supplier: string; supplier_name: string | null }>("Purchase Invoice", { filters: [["name", "in", chunk]], fields: ["name", "supplier", "supplier_name"] })),
    inChunks(names(["Purchase Receipt"]), (chunk) => getList<{ name: string; supplier: string; supplier_name: string | null }>("Purchase Receipt", { filters: [["name", "in", chunk]], fields: ["name", "supplier", "supplier_name"] })),
    inChunks(names(["Stock Entry"]), (chunk) => getList<{ name: string; stock_entry_type: string | null }>("Stock Entry", { filters: [["name", "in", chunk]], fields: ["name", "stock_entry_type"] })),
  ]);
  const supplier = new Map([...pi, ...pr].map((x) => [x.name, clean(x.supplier_name) || x.supplier]));
  const seType = new Map(se.map((x) => [x.name, clean(x.stock_entry_type)]));

  const inType = new Parts();
  const inSupplier = new Parts();
  const useType = new Parts();
  const useKind = new Parts();
  let inTotal = 0;
  let used = 0;
  for (const r of rows) {
    const q = Number(r.actual_qty ?? 0);
    const date = String(r.posting_date).slice(0, 10);
    const type = woodTypeOf(r.item_code);
    if (buy.includes(r.voucher_type)) {
      inTotal += q;
      const who = supplier.get(r.voucher_no) || UNCLASSIFIED;
      const entry = { date, doc: r.voucher_no, desc: desc(who !== UNCLASSIFIED && who, type, shortWarehouse(r.warehouse)) };
      inType.add(type, q, entry);
      inSupplier.add(who, q, { ...entry, desc: desc(type, shortWarehouse(r.warehouse)) });
    } else {
      used -= q;
      const kind = seType.get(r.voucher_no) || "";
      const entry = { date, doc: r.voucher_no, desc: desc(type, ENTRY_TYPE_LABEL[kind] ?? kind) };
      useType.add(type, -q, entry);
      useKind.add(ENTRY_TYPE_LABEL[kind] ?? (kind || UNCLASSIFIED), -q, { ...entry, desc: desc(type, shortWarehouse(r.warehouse)) });
    }
  }
  return {
    woodIn: {
      total: round(inTotal, 1),
      decimals: 1,
      unit: "طن",
      note: "فواتير وإيصالات شراء الخشب",
      tabs: [
        { id: "type", title: "حسب النوع", parts: inType },
        { id: "supplier", title: "حسب المورد", parts: inSupplier },
      ],
    },
    woodUsed: {
      total: round(used, 1),
      decimals: 1,
      unit: "طن",
      note: "أذون المخزن (Stock Entry) على أصناف الخشب؛ التحويل بين المخازن بيلغي نفسه",
      tabs: [
        { id: "type", title: "حسب النوع", parts: useType },
        { id: "kind", title: "حسب نوع الإذن", parts: useKind },
      ],
    },
  };
}

// ===== فحم طالع من الأفران (lib/charcoal.ts) - charcoal out of the kilns =====
// مستند التصنيع مفيهوش فرن، فالتقسيم بصنف الفحم اللي طلع، وبنوع الخشب اللي اتصرف في نفس المستند (بالنسبة)
// A manufacture entry has no kiln, so the split is by the charcoal item produced, and by the wood type it consumed (pro rata)
async function charcoalGroup(p: Period): Promise<Partial<Record<BreakdownId, Draft>>> {
  const { lines, wood } = await charcoalLines(p.from, p.to);
  const woodOf = new Map<string, { type: string; qty: number }[]>();
  for (const w of wood) woodOf.set(w.voucher, [...(woodOf.get(w.voucher) ?? []), { type: woodTypeOf(w.item), qty: w.qty }]);
  const byItem = new Parts();
  const byWood = new Parts();
  let tons = 0;
  for (const l of lines) {
    if (l.date < p.from || l.date > p.to) continue;
    const t = l.kg / 1000;
    tons += t;
    const entry = { date: l.date, doc: l.voucher, desc: l.item };
    byItem.add(l.item, t, entry);
    const ws = (woodOf.get(l.voucher) ?? []).filter((w) => w.qty > 0);
    const sum = ws.reduce((n, w) => n + w.qty, 0);
    if (sum <= 0) byWood.entry(UNCLASSIFIED, entry, t);
    else for (const w of ws) byWood.add(w.type, (t * w.qty) / sum, entry);
  }
  return {
    charcoal: {
      total: round(tons, 1),
      decimals: 1,
      unit: "طن",
      note: "أذون التصنيع اللي صرفت خشب وطلّعت فحم (الصافي)",
      tabs: [
        { id: "item", title: "حسب صنف الفحم", parts: byItem },
        { id: "wood", title: "حسب نوع الخشب", parts: byWood },
      ],
    },
  };
}

// ===== رصيد الخشب الحالي (نفس كروت صفحة المخازن) لكل نوع حسب المخزن - wood stock now per type, by warehouse =====
async function stockGroup(): Promise<Partial<Record<BreakdownId, Draft>>> {
  const erp = dashboardConfig.erp.stock;
  const types = dashboardConfig.data.stock.rawMaterials.wood.types;
  const retail = new Set(erp.retailWarehouses);
  const today = erpToday();
  const [balances, recent] = await Promise.all([
    loadStockBalances(["item_code", "in", WOOD_ITEMS]),
    getList<{ voucher_type: string; voucher_no: string; posting_date: string; item_code: string; warehouse: string; actual_qty: number | null }>("Stock Ledger Entry", {
      filters: [
        ["item_code", "in", WOOD_ITEMS],
        ["is_cancelled", "=", 0],
        ["posting_date", "<=", today],
        ["actual_qty", "!=", 0],
      ],
      fields: ["voucher_type", "voucher_no", "posting_date", "item_code", "warehouse", "actual_qty"],
      order_by: "posting_datetime desc",
      limit_page_length: 3000,
    }),
  ]);
  const out: Partial<Record<BreakdownId, Draft>> = {};
  for (const type of types) {
    const subs = type.subTypes ? type.subTypes.map((s) => s.name) : [type.name];
    const byWarehouse = new Parts();
    const bySub = new Parts();
    let total = 0;
    for (const sub of subs) {
      const f = erp.wood[sub];
      if (f?.source !== "erp") continue;
      const fits = (item: string, wh: string) => f.itemCodes.includes(item) && (f.warehouses.length === 0 || f.warehouses.includes(wh)) && !retail.has(wh);
      const mine = balances.filter((b) => fits(b.item_code, b.warehouse));
      // نفس تقريب الكارت: كل نوع فرعي لوحده - the card's rounding: each sub-type on its own
      const subTotal = round(mine.reduce((n, b) => n + b.balance_qty, 0), 1);
      total += subTotal;
      for (const b of mine) {
        byWarehouse.add(shortWarehouse(b.warehouse), b.balance_qty);
        bySub.add(sub, b.balance_qty);
      }
      for (const r of recent) {
        if (!fits(r.item_code, r.warehouse)) continue;
        const entry = { date: String(r.posting_date).slice(0, 10), doc: r.voucher_no, desc: desc(VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type, sub) };
        byWarehouse.entry(shortWarehouse(r.warehouse), entry, Number(r.actual_qty ?? 0));
        bySub.entry(sub, { ...entry, desc: desc(VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type, shortWarehouse(r.warehouse)) }, Number(r.actual_qty ?? 0));
      }
    }
    out[`wood:${type.name}`] = {
      total: round(total, 1),
      decimals: 1,
      unit: "طن",
      tolerance: 0.05 * subs.length + 0.001,
      note: "الرصيد دلوقتي (من غير مخزن القطاعي)؛ الحركات = آخر حركات المخزن (+ داخل / − خارج)",
      tabs: [
        { id: "warehouse", title: "حسب المخزن", parts: byWarehouse },
        ...(subs.length > 1 ? [{ id: "sub", title: "حسب النوع الفرعي", parts: bySub }] : []),
      ],
    };
  }
  return out;
}

// ===== المصادر + الكاش - the sources + the cache =====
type Group = "money" | "maint" | "sales" | "sacks" | "production" | "wood" | "charcoal" | "stock";
const GROUP_OF: Record<CircleId, Group> = {
  collected: "money",
  expenses: "money",
  vehicleMaint: "maint",
  factoryMaint: "maint",
  packets: "sales",
  salesValue: "sales",
  sacks: "sacks",
  production: "production",
  woodIn: "wood",
  woodUsed: "wood",
  charcoal: "charcoal",
};
const groupOf = (id: string): Group | null => (id.startsWith("wood:") ? "stock" : ((GROUP_OF as Record<string, Group>)[id] ?? null));
const LOADERS: Record<Group, (p: Period) => Promise<Partial<Record<BreakdownId, Draft>>>> = {
  money: moneyGroup,
  maint: maintenanceGroup,
  sales: salesGroup,
  sacks: sacksGroup,
  production: productionGroup,
  wood: woodGroup,
  charcoal: charcoalGroup,
  stock: () => stockGroup(),
};

type GroupValue = Partial<Record<BreakdownId, MonthBreakdown>>;
type Entry = { at: number; value: GroupValue };
const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<GroupValue>>();
const redisKey = (k: string) => `month-breakdown:v3:${k}`;
const REDIS_TTL_S = 24 * 3600;

function inBackground(task: Promise<unknown>) {
  const quiet = task.catch((e) => console.warn("[month-breakdown] background refresh failed:", e instanceof Error ? e.message : e));
  try {
    const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
    ctx?.waitUntil?.(quiet);
  } catch {}
}

function build(month: string, group: Group): Promise<GroupValue> {
  const k = `${month}:${group}`;
  let pending = inFlight.get(k);
  if (!pending) {
    const { cur } = periods(month, erpToday());
    const updatedAt = new Date().toISOString();
    pending = LOADERS[group](cur)
      .then(async (drafts) => {
        const value: GroupValue = {};
        for (const [id, d] of Object.entries(drafts) as [BreakdownId, Draft][]) {
          const tabs: BreakdownTab[] = d.tabs.map((t) => ({ id: t.id, title: t.title, parts: t.parts.build(d.total, d.decimals, d.tolerance) }));
          value[id] = { id, month, from: cur.from, to: cur.to, total: d.total, decimals: d.decimals, unit: d.unit, tabs, ...(d.note ? { note: d.note } : {}), updatedAt };
        }
        const entry = { at: Date.now(), value };
        cache.set(k, entry);
        if (redisSettings()) await redis(["SET", redisKey(k), JSON.stringify(entry), "EX", REDIS_TTL_S]).catch(() => {});
        return value;
      })
      .finally(() => inFlight.delete(k));
    inFlight.set(k, pending);
  }
  return pending;
}

async function stored(k: string): Promise<Entry | null> {
  const hit = cache.get(k);
  if (hit) return hit;
  if (!redisSettings()) return null;
  try {
    const raw = await redis<string>(["GET", redisKey(k)]);
    const entry = raw ? (JSON.parse(raw) as Entry) : null;
    if (entry?.value) {
      cache.set(k, entry);
      return entry;
    }
  } catch {}
  return null;
}

export const isBreakdownId = (id: string | null): id is BreakdownId => !!id && groupOf(id) !== null;

// fresh = ابني دلوقتي (رقم الدايرة اتحدث ومش زي التفاصيل) - build now (the circle changed and differs from the breakdown)
export async function monthBreakdown(monthRaw: string | null, id: BreakdownId, fresh = false): Promise<MonthBreakdown | null> {
  const current = erpToday().slice(0, 7);
  const month = isMonth(monthRaw) && monthRaw <= current ? monthRaw : current;
  const group = groupOf(id)!;
  const k = `${month}:${group}`;
  const hit = fresh ? null : await stored(k);
  if (hit && hit.value[id]) {
    if (Date.now() - hit.at >= CACHE_MS) inBackground(build(month, group));
    return hit.value[id] ?? null;
  }
  // fresh من نسخة اتبنت من أقل من 20 ثانية = نفس النسخة - fresh within 20 s of a build = that build
  const recent = cache.get(k);
  if (fresh && recent && !noCache(recent.at) && Date.now() - recent.at < 20_000 && recent.value[id]) return recent.value[id] ?? null;
  return (await build(month, group))[id] ?? null;
}
