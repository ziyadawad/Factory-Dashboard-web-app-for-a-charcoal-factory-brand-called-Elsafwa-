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
import { repPacketsBetween, salesRepsForMonth } from "./sales";
import { redis, redisSettings } from "./redis";
import type { CircleId, MonthSummary, SummaryCircle, SummaryPart } from "./month-summary-types";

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

// الباكت المبيوع = نفس رقم صفحة "مبيعات المناديب" بالظبط (salesRepsForMonth: فواتير عربيات المناديب بس، المرتجع بيتطرح)
// Packets sold = exactly the "مبيعات المناديب" page number (salesRepsForMonth: rep van invoices only, returns subtracted)
async function packets(month: string, before: Period): Promise<SummaryCircle> {
  const [reps, prev] = await Promise.all([salesRepsForMonth(month), repPacketsBetween(before.from, before.to)]);
  if (!reps || reps.offline) throw new Error("sales reps unavailable");
  return circle(reps.totalPackets, prev);
}

// قيمة المبيعات من بيانات العملاء (كل الفواتير). lastMonthToDate هناك محسوب من النهارده: صح للشهر الحالي بس،
// ولشهر قديم بنجيب الشهر اللي قبله لوحده
// Sales value from the customers data (every invoice). Its lastMonthToDate is relative to today: right for the
// current month only; a past month is compared with its previous month's own data
async function salesValue(month: string, prev: string, isCurrent: boolean): Promise<SummaryCircle> {
  const [data, prevData] = await Promise.all([customersData(month), isCurrent ? Promise.resolve(null) : customersData(prev)]);
  const amount = data.customers.reduce((n, c) => n + c.month.amount, 0);
  const prevAmount = (prevData ? prevData.customers : data.customers).reduce((n, c) => n + (prevData ? c.month : c.lastMonthToDate).amount, 0);
  return circle(amount, prevAmount);
}

// ===== التقسيم حسب الحساب (من الكونفج) - the split by account (from the config) =====
type MoneyGroup = { label: string; color: string; accounts: string[] };
const OTHER = { label: "أخرى", color: "#64748B" };
const accountNumber = (name: string) => name.split(" - ")[0].trim();
function groupOf(groups: MoneyGroup[], account: string): { label: string; color: string } {
  const num = accountNumber(account);
  for (const g of groups) {
    for (const rule of g.accounts) {
      if (rule.startsWith("~") ? account.includes(rule.slice(1)) : rule.endsWith("*") ? /^\d/.test(num) && num.startsWith(rule.slice(0, -1)) : num === rule || account === rule) return g;
    }
  }
  return OTHER;
}
function toParts(groups: MoneyGroup[], byAccount: Map<string, number>): SummaryPart[] {
  const sums = new Map<string, { label: string; color: string; value: number }>();
  for (const g of [...groups, OTHER]) sums.set(g.label, { label: g.label, color: g.color, value: 0 });
  byAccount.forEach((v, account) => {
    sums.get(groupOf(groups, account).label)!.value += v;
  });
  const list = Array.from(sums.values()).filter((p) => p.value > 0.5);
  const total = list.reduce((n, p) => n + p.value, 0);
  return list.map((p) => ({ ...p, value: Math.round(p.value), pct: total > 0 ? round((p.value / total) * 100, 1) : 0 })).sort((a, b) => b.value - a.value);
}
const MS = dashboardConfig.home.monthSummary;

async function collected(cur: Period, before: Period): Promise<SummaryCircle> {
  const filters = (p: Period) => [
    ["docstatus", "=", 1],
    ["payment_type", "=", "Receive"],
    ["party_type", "=", "Customer"],
    ["posting_date", "between", [p.from, p.to]],
  ];
  // المحصّل الشهر ده متقسم على الحساب اللي دخلته الفلوس - this period split by the account the money went into
  const [rows, prev] = await Promise.all([
    getList<{ paid_to: string; total: number | null }>("Payment Entry", { filters: filters(cur), fields: ["paid_to", "sum(paid_amount) as total"], group_by: "paid_to" }),
    sumOf("Payment Entry", "paid_amount", filters(before)),
  ]);
  const byAccount = new Map(rows.map((r) => [String(r.paid_to ?? ""), Number(r.total ?? 0)]));
  const now = rows.reduce((n, r) => n + Number(r.total ?? 0), 0);
  return { ...circle(now, prev), parts: toParts(MS.collectionGroups, byAccount) };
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

// المصروفات الإجمالية + اتصرفت منين: مصروف كل قيد بيتوزع على الحسابات اللي اتقيدت دائن في نفس القيد (بالنسبة)
// Total expenses + where they were paid from: each voucher's expense is spread over the accounts credited in that same
// voucher (pro rata)
async function totalExpenses(cur: Period, before: Period): Promise<SummaryCircle> {
  const list = await totalExpenseAccounts();
  const [vouchers, prev] = await Promise.all([
    getList<{ voucher_no: string; net: number | null }>("GL Entry", {
      filters: [
        ["account", "in", list],
        ["posting_date", "between", [cur.from, cur.to]],
        ["is_cancelled", "=", 0],
      ],
      fields: ["voucher_no", "sum(debit) - sum(credit) as net"],
      group_by: "voucher_no",
    }),
    glNet(list, before),
  ]);
  const expenseOf = new Map(vouchers.map((v) => [v.voucher_no, Number(v.net ?? 0)]));
  const now = vouchers.reduce((n, v) => n + Number(v.net ?? 0), 0);
  const byAccount = new Map<string, number>();
  const add = (account: string, v: number) => byAccount.set(account, (byAccount.get(account) ?? 0) + v);
  const names = vouchers.filter((v) => Math.abs(Number(v.net ?? 0)) > 0.005).map((v) => v.voucher_no);
  const credits = new Map<string, { account: string; c: number }[]>();
  for (let i = 0; i < names.length; i += 400) {
    const rows = await getList<{ voucher_no: string; account: string; c: number | null }>("GL Entry", {
      filters: [
        ["voucher_no", "in", names.slice(i, i + 400)],
        ["account", "not in", list],
        ["is_cancelled", "=", 0],
      ],
      fields: ["voucher_no", "account", "sum(credit) - sum(debit) as c"],
      group_by: "voucher_no, account",
    });
    for (const r of rows) {
      const c = Number(r.c ?? 0);
      if (c > 0.005) credits.set(r.voucher_no, [...(credits.get(r.voucher_no) ?? []), { account: r.account, c }]);
    }
  }
  for (const name of names) {
    const e = expenseOf.get(name) ?? 0;
    const lines = credits.get(name) ?? [];
    const total = lines.reduce((n, l) => n + l.c, 0);
    if (total <= 0) add("", e);
    else for (const l of lines) add(l.account, (e * l.c) / total);
  }
  return { ...circle(now, prev), parts: toParts(MS.expenseSourceGroups, byAccount) };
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
  const [pk, sv, col, wood, prod, cha, veh, fac, exp, stock] = await Promise.all([
    settle("packets", packets(month, before)),
    settle("sales value", salesValue(month, prev, isCurrent)),
    settle("collected", collected(cur, before)),
    settle("wood flows", woodFlows(cur, before)),
    settle("production", production(cur, before)),
    settle("charity", charity(month, prev, before)),
    settle("vehicle maintenance", expense(ACC.vehicleMaintenance, cur, before)),
    settle("factory maintenance", expense(ACC.factoryMaintenance, cur, before)),
    settle("expenses", totalExpenses(cur, before)),
    settle("wood stock", woodStock()),
  ]);
  const circles: Record<CircleId, SummaryCircle | null> = {
    packets: pk,
    salesValue: sv,
    collected: col,
    woodIn: wood?.woodIn ?? null,
    woodUsed: wood?.woodUsed ?? null,
    production: prod,
    charity: cha,
    vehicleMaint: veh,
    factoryMaint: fac,
    expenses: exp,
  };
  return { month, today, isCurrent, updatedAt: new Date().toISOString(), circles, wood: stock };
}

// ===== الكاش: جاهز على طول (stale-while-revalidate) - the cache: always ready (stale-while-revalidate) =====
// الطلب عمره ما بيستنى ERPNext لو فيه نسخة (في الذاكرة أو Redis، حتى لو قديمة): بيرجعها على طول، ولو عدّى عليها 5 دقايق
// بيبني نسخة جديدة في الخلفية. Redis بيخلي النسخة تعيش بعد ما السيرفر (serverless) يقوم من جديد
// A request never waits for ERPNext when a copy exists (memory or Redis, even an old one): it's returned at once and,
// when older than 5 min, a new one is built in the background. Redis keeps the copy across serverless restarts
type Entry = { at: number; value: MonthSummary };
const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<MonthSummary>>();
const redisKey = (month: string) => `month-summary:v2:${month}`;
const REDIS_TTL_S = 7 * 24 * 3600;

// شغل بعد الرد (Vercel waitUntil لو موجود) - work after the response (Vercel waitUntil when available)
function inBackground(task: Promise<unknown>) {
  const quiet = task.catch((e) => console.warn("[month-summary] background refresh failed:", e instanceof Error ? e.message : e));
  try {
    const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
    ctx?.waitUntil?.(quiet);
  } catch {}
}

function refresh(month: string): Promise<MonthSummary> {
  let pending = inFlight.get(month);
  if (!pending) {
    pending = build(month)
      .then(async (value) => {
        // كله فشل = منحفظش (النسخة القديمة تفضل) - everything failed = keep the old copy
        if (Object.values(value.circles).some(Boolean) || value.wood) {
          const entry = { at: Date.now(), value };
          cache.set(month, entry);
          if (redisSettings()) await redis(["SET", redisKey(month), JSON.stringify(entry), "EX", REDIS_TTL_S]).catch(() => {});
          return value;
        }
        return cache.get(month)?.value ?? value;
      })
      .finally(() => inFlight.delete(month));
    inFlight.set(month, pending);
  }
  return pending;
}

async function stored(month: string): Promise<Entry | null> {
  const hit = cache.get(month);
  if (hit) return hit;
  if (!redisSettings()) return null;
  try {
    const raw = await redis<string>(["GET", redisKey(month)]);
    const entry = raw ? (JSON.parse(raw) as Entry) : null;
    if (entry?.value?.circles) {
      cache.set(month, entry);
      return entry;
    }
  } catch {}
  return null;
}

// تحديث في الخلفية كل 5 دقايق للشهر الحالي، طول ما حد بيفتح الداشبورد (آخر طلب من أقل من 15 دقيقة)
// Background refresh of the current month every 5 min while someone uses the dashboard (a request in the last 15 min)
let lastAsked = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
function keepWarm() {
  lastAsked = Date.now();
  if (ticker) return;
  ticker = setInterval(() => {
    if (Date.now() - lastAsked > 15 * 60_000) {
      clearInterval(ticker!);
      ticker = null;
      return;
    }
    const month = erpToday().slice(0, 7);
    const hit = cache.get(month);
    if (!hit || Date.now() - hit.at >= CACHE_MS) refresh(month).catch(() => {});
  }, 60_000);
  (ticker as { unref?: () => void }).unref?.();
}

export async function monthSummary(monthRaw: string | null): Promise<MonthSummary> {
  const today = erpToday();
  const current = today.slice(0, 7);
  const month = isMonth(monthRaw) && monthRaw <= current ? monthRaw : current;
  keepWarm();
  const hit = await stored(month);
  if (hit) {
    if (Date.now() - hit.at >= CACHE_MS) inBackground(refresh(month));
    return hit.value;
  }
  return refresh(month);
}
