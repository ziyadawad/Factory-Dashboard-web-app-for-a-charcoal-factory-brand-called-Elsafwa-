// ملخص الشهر (دواير شاشة "ملخص الشهر" من صفحة البداية) - قراية بس من ERPNext: دوال الداشبورد نفسها + مجاميع
// GL Entry (المصروفات) / Payment Entry (التحصيل) / Stock Ledger Entry (الخشب). كاش 5 دقايق لكل شهر، وكل رقم لوحده:
// لو فشل بيرجع null (الدايرة "—")
// The month summary circles - read-only from ERPNext: the dashboard's own loaders plus GL Entry (expenses) / Payment
// Entry (collections) / Stock Ledger Entry (wood) sums. Cached 5 min per month; each number on its own (failure = null)
import { dashboardConfig } from "@/config/dashboard.config";
import { erpGet, erpPost, erpToday } from "./erp";
import { isMonth, lastDayOf, prevMonthOf } from "./month";
import { customersData } from "./customers";
import { charityDetails } from "./charity-details";
import { getDashboardData } from "./data-source";
import { doctypeInfo } from "./production";
import { groupBatches, type BatchMember } from "./batches";
import type { CircleId, MonthSummary, SummaryCircle } from "./month-summary-types";

const CACHE_MS = 5 * 60_000;
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
// نسبة التغيير (null لو مفيش أساس) - percent change (null without a base)
const pct = (now: number, before: number) => (before > 0 ? round(((now - before) / before) * 100, 1) : null);

async function getList<T>(doctype: string, body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, limit_page_length: 0, ...body });
  return message;
}

// مجموع حقل في فترة (طلب واحد) - one field's sum over filters (one request)
async function sumOf(doctype: string, field: string, filters: unknown[]): Promise<number> {
  const rows = await getList<{ total: number | null }>(doctype, { filters, fields: [`sum(${field}) as total`] });
  return Number(rows[0]?.total ?? 0);
}

type Period = { from: string; to: string };

// الفترة دي والفترة اللي تقابلها الشهر اللي فات (الشهر الحالي = لحد نفس اليوم) - this period and last month's matching one
function periods(month: string, today: string) {
  const isCurrent = month === today.slice(0, 7);
  const prev = prevMonthOf(month);
  const cur: Period = { from: `${month}-01`, to: isCurrent ? today : lastDayOf(month) };
  const prevLast = lastDayOf(prev);
  const sameDay = `${prev}-${today.slice(8, 10)}`;
  const before: Period = { from: `${prev}-01`, to: isCurrent ? (sameDay < prevLast ? sameDay : prevLast) : prevLast };
  return { isCurrent, prev, cur, before };
}

// ===== كل رقم - each number =====
const circle = (value: number, prev: number, decimals = 0, extra?: SummaryCircle["extra"]): SummaryCircle => ({
  value: round(value, decimals),
  prev: round(prev, decimals),
  pct: pct(value, prev),
  ...(extra ? { extra } : {}),
});

// المبيعات من بيانات العملاء (كل الفواتير). lastMonth / lastMonthToDate هناك محسوبين من النهارده: صح للشهر الحالي بس،
// ولشهر قديم بنجيب الشهر اللي قبله لوحده
// Sales from the customers data (every invoice). Its lastMonth / lastMonthToDate are relative to today: right for the
// current month only; a past month is compared with its previous month's own data
async function sales(month: string, prev: string, isCurrent: boolean) {
  const [data, prevData] = await Promise.all([customersData(month), isCurrent ? Promise.resolve(null) : customersData(prev)]);
  let packets = 0, amount = 0, prevPackets = 0, prevAmount = 0;
  for (const c of data.customers) {
    packets += c.month.packets;
    amount += c.month.amount;
  }
  for (const c of prevData ? prevData.customers : data.customers) {
    const t = prevData ? c.month : c.lastMonthToDate;
    prevPackets += t.packets;
    prevAmount += t.amount;
  }
  return { packets: circle(packets, prevPackets), salesValue: circle(amount, prevAmount) };
}

async function collected(cur: Period, before: Period): Promise<SummaryCircle> {
  const filters = (p: Period) => [
    ["docstatus", "=", 1],
    ["payment_type", "=", "Receive"],
    ["party_type", "=", "Customer"],
    ["posting_date", "between", [p.from, p.to]],
  ];
  const [now, prev] = await Promise.all([sumOf("Payment Entry", "paid_amount", filters(cur)), sumOf("Payment Entry", "paid_amount", filters(before))]);
  return circle(now, prev);
}

// الخشب: وارد = فواتير / إيصالات الشراء، مستهلك = Stock Entry (التصنيع؛ التحويل بين المخازن بيلغي نفسه) - من Stock Ledger Entry
// Wood: in = purchase invoices / receipts, used = Stock Entries (manufacture; warehouse transfers cancel out), from SLE
const WOOD_ITEMS = Object.values(dashboardConfig.erp.stock.wood).flatMap((f) => (f.source === "erp" ? f.itemCodes : []));
async function woodFlows(cur: Period, before: Period) {
  const sum = (p: Period, types: string[]) =>
    sumOf("Stock Ledger Entry", "actual_qty", [
      ["item_code", "in", WOOD_ITEMS],
      ["voucher_type", "in", types],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
    ]);
  const buy = ["Purchase Invoice", "Purchase Receipt"];
  const [inNow, inPrev, useNow, usePrev] = await Promise.all([sum(cur, buy), sum(before, buy), sum(cur, ["Stock Entry"]), sum(before, ["Stock Entry"])]);
  return { woodIn: circle(inNow, inPrev, 1), woodUsed: circle(-useNow, -usePrev, 1) };
}

async function production(cur: Period, before: Period): Promise<SummaryCircle> {
  const mapping = dashboardConfig.erp.batches;
  if (mapping.source !== "erp") throw new Error("erp.batches is manual");
  const info = await doctypeInfo(mapping);
  const has = (f: string) => info.fields.includes(f);
  const fields = ["name", "kiln", "exit_time", ...(info.hasWeight ? [mapping.weightField] : []), ...[mapping.roomField, mapping.batchIdField, mapping.batchSizeField].filter(has)];
  const { data: rows } = await erpGet<{ data: Record<string, string | number | null>[] }>(`/api/resource/${encodeURIComponent(mapping.exitsDoctype)}`, {
    fields: JSON.stringify(fields),
    filters: JSON.stringify([
      ["exit_time", ">=", `${before.from} 00:00:00`],
      ["exit_time", "<=", `${cur.to} 23:59:59`],
      ["docstatus", "!=", 2],
    ]),
    limit_page_length: 0,
    order_by: "exit_time desc",
  });
  const exits: BatchMember[] = rows.map((r) => {
    const stamp = String(r.exit_time ?? "");
    const kg = Number(info.hasWeight ? r[mapping.weightField] : 0);
    return {
      id: String(r.name),
      date: stamp.slice(0, 10),
      time: stamp.slice(11, 16),
      kiln: String(r.kiln ?? "").trim(),
      room: has(mapping.roomField) ? String(r[mapping.roomField] ?? "").trim() : "",
      type: "",
      trolley: "",
      kg: Number.isFinite(kg) && kg > 0 ? kg : null,
      batchId: has(mapping.batchIdField) ? String(r[mapping.batchIdField] ?? "").trim() : "",
      batchSize: has(mapping.batchSizeField) ? Number(r[mapping.batchSizeField]) || null : null,
    };
  });
  const inP = (d: string, p: Period) => d >= p.from && d <= p.to;
  const tonsIn = (p: Period) => exits.filter((e) => inP(e.date, p)).reduce((n, e) => n + (e.kg ?? 0), 0) / 1000;
  const rules = { windowMinutes: dashboardConfig.production.batchWindowMinutes, maxTrolleys: dashboardConfig.production.maxTrolleysPerBatch };
  const batches = groupBatches(exits, rules).filter((b) => inP(b.date, cur)).length;
  return circle(tonsIn(cur), tonsIn(before), 2, { label: "طرحة", value: batches });
}

async function charity(month: string, prev: string, before: Period): Promise<SummaryCircle> {
  const [now, last] = await Promise.all([charityDetails(null, month), charityDetails(null, prev)]);
  const prevOut = last.ops.filter((o) => o.type === "out" && o.date <= before.to).reduce((n, o) => n + o.amount, 0);
  return circle(now.totalOut, prevOut);
}

// المصروفات: (مدين − دائن) على حسابات الكونفج - expenses: (debit − credit) on the configured accounts
const ACC = dashboardConfig.home.monthSummary.accounts;
let groupAccounts: { at: number; names: string[] } | null = null;
async function totalExpenseAccounts(): Promise<string[]> {
  if (groupAccounts && Date.now() - groupAccounts.at < 60 * 60_000) return groupAccounts.names;
  const rows = await getList<{ name: string }>("Account", {
    filters: [
      ["parent_account", "in", ACC.totalExpenseGroups],
      ["is_group", "=", 0],
    ],
    fields: ["name"],
  });
  const names = Array.from(new Set([...rows.map((r) => r.name), ...ACC.vehicleMaintenance, ...ACC.factoryMaintenance, ...ACC.salaries]));
  groupAccounts = { at: Date.now(), names };
  return names;
}
async function glNet(accounts: string[], p: Period): Promise<number> {
  if (accounts.length === 0) return 0;
  const rows = await getList<{ net: number | null }>("GL Entry", {
    filters: [
      ["account", "in", accounts],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
    ],
    fields: ["sum(debit) - sum(credit) as net"],
  });
  return Number(rows[0]?.net ?? 0);
}
async function expense(accounts: string[] | Promise<string[]>, cur: Period, before: Period): Promise<SummaryCircle> {
  const list = await accounts;
  const [now, prev] = await Promise.all([glNet(list, cur), glNet(list, before)]);
  return circle(now, prev);
}

// رصيد الخشب دلوقتي بالنوع (نفس كروت صفحة المخازن) - wood stock now by type (the stock page cards)
async function woodStock(): Promise<MonthSummary["wood"]> {
  const d = await getDashboardData();
  const wood = d.stock.rawMaterials.wood;
  const q = (v?: number) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    unit: wood.unit || "طن",
    types: wood.types.map((t) => ({ name: t.name, qty: round(t.subTypes ? t.subTypes.reduce((s, x) => s + q(x.quantity), 0) : q(t.quantity), 1) })),
  };
}

// ===== التجميع + الكاش - assembly + cache =====
const settle = async <T>(name: string, p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch (error) {
    console.error(`[month-summary] ${name} failed:`, error instanceof Error ? error.message : error);
    return null;
  }
};

async function build(month: string): Promise<MonthSummary> {
  const today = erpToday();
  const { isCurrent, prev, cur, before } = periods(month, today);
  const [sal, col, wood, prod, cha, veh, fac, wages, exp, stock] = await Promise.all([
    settle("sales", sales(month, prev, isCurrent)),
    settle("collected", collected(cur, before)),
    settle("wood flows", woodFlows(cur, before)),
    settle("production", production(cur, before)),
    settle("charity", charity(month, prev, before)),
    settle("vehicle maintenance", expense(ACC.vehicleMaintenance, cur, before)),
    settle("factory maintenance", expense(ACC.factoryMaintenance, cur, before)),
    settle("salaries", expense(ACC.salaries, cur, before)),
    settle("expenses", expense(totalExpenseAccounts(), cur, before)),
    settle("wood stock", woodStock()),
  ]);
  const circles: Record<CircleId, SummaryCircle | null> = {
    packets: sal?.packets ?? null,
    salesValue: sal?.salesValue ?? null,
    collected: col,
    woodIn: wood?.woodIn ?? null,
    woodUsed: wood?.woodUsed ?? null,
    production: prod,
    charity: cha,
    vehicleMaint: veh,
    factoryMaint: fac,
    salaries: wages,
    expenses: exp,
  };
  return { month, today, isCurrent, updatedAt: new Date().toISOString(), circles, wood: stock };
}

const cache = new Map<string, { at: number; value: MonthSummary }>();
const inFlight = new Map<string, Promise<MonthSummary>>();

export async function monthSummary(monthRaw: string | null): Promise<MonthSummary> {
  const today = erpToday();
  const current = today.slice(0, 7);
  const month = isMonth(monthRaw) && monthRaw <= current ? monthRaw : current;
  const hit = cache.get(month);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let pending = inFlight.get(month);
  if (!pending) {
    pending = build(month)
      .then((value) => {
        // كله فشل = منكيّشش (المحاولة الجاية تسأل تاني) - everything failed = don't cache
        if (Object.values(value.circles).some(Boolean) || value.wood) cache.set(month, { at: Date.now(), value });
        return value;
      })
      .finally(() => inFlight.delete(month));
    inFlight.set(month, pending);
  }
  return pending;
}
