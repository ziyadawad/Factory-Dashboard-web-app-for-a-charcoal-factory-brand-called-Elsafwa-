// ملخص الشهر (دواير شاشة "ملخص الشهر" من صفحة البداية) - قراية بس من ERPNext: دوال الداشبورد نفسها + مجاميع
// GL Entry (الوارد / المنصرف / الصيانة) / Sales Invoice (المبيعات) / Stock Ledger Entry (الخشب والفحم). كاش 5 دقايق
// لكل شهر، وكل رقم لوحده: لو فشل بيرجع null (الدايرة "—")
// The month summary circles - read-only from ERPNext: the dashboard's own loaders plus GL Entry (money in / out,
// maintenance) / Sales Invoice (sales) / Stock Ledger Entry (wood, charcoal) sums. Cached 5 min per month; each number
// on its own (failure = null)
import { dashboardConfig } from "@/config/dashboard.config";
import { erpGet, erpPost, erpToday } from "./erp";
import { isMonth, lastDayOf, prevMonthOf } from "./month";
import { getDashboardData } from "./data-source";
import { doctypeInfo } from "./production";
import { groupBatches, isRemovedBatchId, type BatchMember } from "./batches";
import { allPacketsBetween, devCheckPackets, repPacketsBetween, salesValueBetween } from "./sales";
import { charcoalKgByDay, sumKg, WOOD_ITEMS } from "./charcoal";
import { redis, redisSettings } from "./redis";
import type { CircleId, MoneyAccountRow, MoneyBreakdown, MonthSummary, SummaryCircle } from "./month-summary-types";
import { noCache } from "./no-cache";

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
export function periods(month: string, today: string) {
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

// الباكت المبيوع = كل فواتير البيع (مناديب + موزعين + أي فاتورة تانية)، المرتجع بيتطرح
// Packets sold = every sales invoice (reps + distributors + any other), returns subtracted
async function packets(cur: Period, before: Period): Promise<SummaryCircle> {
  const [now, prev, reps] = await Promise.all([allPacketsBetween(cur.from, cur.to), allPacketsBetween(before.from, before.to), repPacketsBetween(cur.from, cur.to)]);
  void devCheckPackets("month summary", cur.from, cur.to, { reps, factory: round(now - reps) });
  return { ...circle(now, prev), split: { reps, factory: round(now - reps) } };
}

// قيمة المبيعات = كل فواتير البيع المعتمدة (المرتجع بالسالب) - sales value = every submitted sales invoice (returns negative)
async function salesValue(cur: Period, before: Period): Promise<SummaryCircle> {
  const [now, prev] = await Promise.all([salesValueBetween(cur.from, cur.to), salesValueBetween(before.from, before.to)]);
  return circle(now, prev);
}

// ===== إجمالي الوارد / إجمالي المنصرف (GL Entry على كل حسابات الفلوس) =====
// كل مستند (voucher) بيتصفّى على كل حسابات الفلوس مع بعض: المدين = دخل، الدائن = خرج، واللي موجود في الناحيتين
// (min) = تحويل بين حساباتنا فبيتشال من الاتنين. على مستوى الحساب التحويل بيتوزع بالنسبة
// Total in / out (GL Entry on every money account): each voucher is netted across all money accounts together:
// debit = in, credit = out, and the part on both sides (min) is a move between our own accounts, removed from both.
// Per account, that transfer part is shared out pro rata
const MONEY_ACCOUNTS = dashboardConfig.home.monthSummary.moneyAccounts;
type GlRow = { account: string; voucher_type: string; voucher_no: string; debit: number | null; credit: number | null };
async function cashFlow(p: Period): Promise<MoneyBreakdown> {
  const rows = await getList<GlRow>("GL Entry", {
    filters: [
      ["account", "in", MONEY_ACCOUNTS],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
      ["is_opening", "!=", "Yes"],
      ["voucher_type", "!=", "Period Closing Voucher"],
    ],
    fields: ["account", "voucher_type", "voucher_no", "debit", "credit"],
  });
  const vouchers = new Map<string, { d: number; c: number }>();
  const key = (r: GlRow) => `${r.voucher_type}|${r.voucher_no}`;
  for (const r of rows) {
    const v = vouchers.get(key(r)) ?? { d: 0, c: 0 };
    v.d += Number(r.debit) || 0;
    v.c += Number(r.credit) || 0;
    vouchers.set(key(r), v);
  }
  const byAccount = new Map<string, MoneyAccountRow>();
  for (const r of rows) {
    const v = vouchers.get(key(r))!;
    const internal = Math.min(v.d, v.c);
    const d = Number(r.debit) || 0;
    const c = Number(r.credit) || 0;
    const tIn = v.d > 0 ? (d * internal) / v.d : 0;
    const tOut = v.c > 0 ? (c * internal) / v.c : 0;
    const a = byAccount.get(r.account) ?? { account: r.account, grossIn: 0, grossOut: 0, transferIn: 0, transferOut: 0, in: 0, out: 0 };
    a.grossIn += d;
    a.grossOut += c;
    a.transferIn += tIn;
    a.transferOut += tOut;
    a.in += d - tIn;
    a.out += c - tOut;
    byAccount.set(r.account, a);
  }
  const accounts = Array.from(byAccount.values())
    .map((a) => ({ ...a, grossIn: round(a.grossIn), grossOut: round(a.grossOut), transferIn: round(a.transferIn), transferOut: round(a.transferOut), in: round(a.in), out: round(a.out) }))
    .sort((x, y) => MONEY_ACCOUNTS.indexOf(x.account) - MONEY_ACCOUNTS.indexOf(y.account));
  const totalIn = Array.from(vouchers.values()).reduce((n, v) => n + v.d - Math.min(v.d, v.c), 0);
  const totalOut = Array.from(vouchers.values()).reduce((n, v) => n + v.c - Math.min(v.d, v.c), 0);
  const transfers = Array.from(vouchers.values()).reduce((n, v) => n + Math.min(v.d, v.c), 0);
  return { from: p.from, to: p.to, totalIn: round(totalIn), totalOut: round(totalOut), transfers: round(transfers), accounts };
}

function logMoney(month: string, m: MoneyBreakdown) {
  console.log(`[month-summary] ${month} money ${m.from} → ${m.to}: in ${m.totalIn}, out ${m.totalOut}, internal transfers left out ${m.transfers}`);
  console.table(m.accounts);
}

async function money(month: string, cur: Period, before: Period) {
  const [now, prev] = await Promise.all([cashFlow(cur), cashFlow(before)]);
  logMoney(month, now);
  return { moneyIn: circle(now.totalIn, prev.totalIn), moneyOut: circle(now.totalOut, prev.totalOut), breakdown: now };
}

// الخشب: وارد = فواتير / إيصالات الشراء، مستهلك = Stock Entry (التصنيع؛ التحويل بين المخازن بيلغي نفسه) - من Stock Ledger Entry
// Wood: in = purchase invoices / receipts, used = Stock Entries (manufacture; warehouse transfers cancel out), from SLE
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
  // الترولات اللي اتشالت من طرحة مش بتتعد - removed trolleys never count
  const exits: BatchMember[] = rows.filter((r) => !isRemovedBatchId(r[mapping.batchIdField])).map((r) => {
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

// فحم طالع من الأفران (طن): Stock Entry "Manufacture" اللي بتصرف خشب - lib/charcoal.ts
// Charcoal out of the kilns (tons): "Manufacture" Stock Entries that consume wood - lib/charcoal.ts
async function charcoal(cur: Period, before: Period): Promise<SummaryCircle> {
  const byDay = await charcoalKgByDay(before.from, cur.to);
  return circle(sumKg(byDay, cur.from, cur.to) / 1000, sumKg(byDay, before.from, before.to) / 1000, 1);
}

// شكاير منتجة: الشكاير اللي دخلت المخزن من Stock Entry "Manufacture" (كل الأنواع والدرجات من erp.stock.sacks)
// Sacks produced: sacks received from "Manufacture" Stock Entries (every type and grade in erp.stock.sacks)
const SACK_ITEMS = Object.values(dashboardConfig.erp.stock.sacks).flatMap((m) => Object.values(m).flatMap((f) => (f.source === "erp" ? f.itemCodes : [])));
async function sacks(cur: Period, before: Period): Promise<SummaryCircle> {
  const child = "`tabStock Entry Detail`";
  const sum = async (p: Period) => {
    const rows = await getList<{ total: number | null }>("Stock Entry", {
      filters: [
        ["docstatus", "=", 1],
        ["stock_entry_type", "=", "Manufacture"],
        ["posting_date", "between", [p.from, p.to]],
        ["Stock Entry Detail", "item_code", "in", SACK_ITEMS],
        ["Stock Entry Detail", "t_warehouse", "is", "set"],
      ],
      fields: [`sum(${child}.transfer_qty) as total`],
    });
    return Number(rows[0]?.total ?? 0);
  };
  const [now, prev] = await Promise.all([sum(cur), sum(before)]);
  return circle(now, prev);
}

// الصيانة: (مدين − دائن) على حسابات الكونفج - maintenance: (debit − credit) on the configured accounts
const ACC = dashboardConfig.home.monthSummary.accounts;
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
  const { isCurrent, cur, before } = periods(month, today);
  const [pk, sv, cash, wood, prod, coal, sk, veh, fac, stock] = await Promise.all([
    settle("packets", packets(cur, before)),
    settle("sales value", salesValue(cur, before)),
    settle("money in / out", money(month, cur, before)),
    settle("wood flows", woodFlows(cur, before)),
    settle("production", production(cur, before)),
    settle("charcoal", charcoal(cur, before)),
    settle("sacks", sacks(cur, before)),
    settle("vehicle maintenance", expense(ACC.vehicleMaintenance, cur, before)),
    settle("factory maintenance", expense(ACC.factoryMaintenance, cur, before)),
    settle("wood stock", woodStock()),
  ]);
  const circles: Record<CircleId, SummaryCircle | null> = {
    packets: pk,
    salesValue: sv,
    collected: cash?.moneyIn ?? null,
    woodIn: wood?.woodIn ?? null,
    woodUsed: wood?.woodUsed ?? null,
    production: prod,
    charcoal: coal,
    sacks: sk,
    vehicleMaint: veh,
    factoryMaint: fac,
    expenses: cash?.moneyOut ?? null,
  };
  return { month, today, isCurrent, updatedAt: new Date().toISOString(), circles, wood: stock, money: cash?.breakdown ?? null };
}

// ===== الكاش: جاهز على طول (stale-while-revalidate) - the cache: always ready (stale-while-revalidate) =====
// الطلب عمره ما بيستنى ERPNext لو فيه نسخة (في الذاكرة أو Redis، حتى لو قديمة): بيرجعها على طول، ولو عدّى عليها 5 دقايق
// بيبني نسخة جديدة في الخلفية. Redis بيخلي النسخة تعيش بعد ما السيرفر (serverless) يقوم من جديد
// A request never waits for ERPNext when a copy exists (memory or Redis, even an old one): it's returned at once and,
// when older than 5 min, a new one is built in the background. Redis keeps the copy across serverless restarts
type Entry = { at: number; value: MonthSummary };
const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<MonthSummary>>();
const redisKey = (month: string) => `month-summary:v5:${month}`;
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

// للبوب أب بتاع التفاصيل: النسخة المحفوظة (من غير ما نبني) + بناء نسخة جديدة دلوقتي لو رقم التفاصيل مش زي رقم الدايرة
// For the breakdown popup: the stored copy (never builds) + a fresh build now when a breakdown total differs from its circle
export async function storedMonthSummary(month: string): Promise<MonthSummary | null> {
  return (await stored(month))?.value ?? null;
}
export function rebuildMonthSummary(month: string): Promise<MonthSummary> {
  if (!isMonth(month) || month > erpToday().slice(0, 7)) return monthSummary(month);
  const hit = cache.get(month);
  // متبنتش من أقل من 20 ثانية بس - not rebuilt within the last 20 s
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 20_000) return Promise.resolve(hit.value);
  return refresh(month);
}
