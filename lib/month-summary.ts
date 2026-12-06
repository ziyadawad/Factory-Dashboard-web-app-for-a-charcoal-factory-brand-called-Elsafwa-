// ملخص الشهر (للوحة "ملخص الشهر" من صفحة البداية) - قراية بس من ERPNext، من نفس دوال الداشبورد + شوية مجاميع
// GL Entry / Payment Entry / Purchase Invoice. كاش 5 دقايق لكل شهر، وكل قسم لوحده: لو فشل بيرجع null (المربع "—")
// The month summary (the launcher's "ملخص الشهر" view) - read-only from ERPNext: the dashboard's own loaders plus a few
// GL Entry / Payment Entry / Purchase Invoice sums. Cached 5 min per month; each area on its own (failure = null box)
import { dashboardConfig } from "@/config/dashboard.config";
import { erpBalanceOn, erpGet, erpPost, erpToday } from "./erp";
import { isMonth, lastDayOf, prevMonthOf } from "./month";
import { customersData } from "./customers";
import { salesRepsForMonth } from "./sales";
import { suppliersData } from "./suppliers";
import { charityDetails } from "./charity-details";
import { attendanceDetails } from "./attendance-details";
import { getDashboardData } from "./data-source";
import { doctypeInfo } from "./production";
import { groupBatches, type BatchMember } from "./batches";
import type { AttendanceSectionKey } from "./data-source";
import type { MonthSummary, SummaryBox, SummaryBoxId } from "./month-summary-types";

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

// ===== كل قسم - each area =====

async function salesAndCustomers(month: string, prev: string, isCurrent: boolean) {
  // lastMonth / lastMonthToDate في بيانات العملاء محسوبين من النهارده: صح للشهر الحالي بس، ولشهر قديم بنجيب الشهر اللي قبله لوحده
  // The customers data's lastMonth / lastMonthToDate are relative to today: right for the current month only; a past
  // month is compared with its own previous month's data
  const [data, reps, prevData] = await Promise.all([
    customersData(month),
    salesRepsForMonth(month).catch(() => null),
    isCurrent ? Promise.resolve(null) : customersData(prev),
  ]);
  let packets = 0, amount = 0, prevPackets = 0, debt = 0, debtors = 0, active = 0, prevActive = 0, isNew = 0, stopped = 0;
  for (const c of data.customers) {
    packets += c.month.packets;
    amount += c.month.amount;
    if (c.debt > 0) {
      debt += c.debt;
      debtors += 1;
    }
    if (c.month.invoices > 0) active += 1;
    if (c.isNew) isNew += 1;
    if (c.activity === "stopped") stopped += 1;
  }
  for (const c of prevData ? prevData.customers : data.customers) {
    const t = prevData ? c.month : c.lastMonthToDate;
    prevPackets += t.packets;
    if (t.invoices > 0) prevActive += 1;
  }
  const top = reps?.reps.reduce<(typeof reps.reps)[number] | null>((best, r) => (!best || r.monthPackets > best.monthPackets ? r : best), null);
  const sales: SummaryBox = {
    main: round(packets),
    unit: "باكت",
    lines: [
      { label: "القيمة", value: round(amount), unit: "ج.م" },
      { label: "أعلى مندوب", text: top && top.monthPackets > 0 ? `${top.name} (${Math.round(top.monthPackets).toLocaleString("en-US")})` : "—" },
    ],
    trend: { pct: pct(packets, prevPackets) },
  };
  const customers: SummaryBox = {
    main: active,
    unit: "عميل اشترى",
    lines: [
      { label: "جديد", value: isNew, unit: "عميل" },
      { label: "متوقف", value: stopped, unit: "عميل" },
    ],
    trend: { pct: pct(active, prevActive) },
  };
  return { sales, customers, debt: { total: round(debt), debtors } };
}

async function collection(cur: Period, before: Period, debt: { total: number; debtors: number } | null): Promise<SummaryBox> {
  const filters = (p: Period) => [
    ["docstatus", "=", 1],
    ["payment_type", "=", "Receive"],
    ["party_type", "=", "Customer"],
    ["posting_date", "between", [p.from, p.to]],
  ];
  const [now, prev] = await Promise.all([sumOf("Payment Entry", "paid_amount", filters(cur)), sumOf("Payment Entry", "paid_amount", filters(before))]);
  return {
    main: round(now),
    unit: "ج.م",
    lines: [
      { label: "إجمالي المديونية", value: debt ? debt.total : null, unit: "ج.م" },
      { label: "عملاء عليهم فلوس", value: debt ? debt.debtors : null, unit: "عميل" },
    ],
    trend: { pct: pct(now, prev), label: "المحصّل" },
  };
}

async function production(cur: Period, before: Period): Promise<SummaryBox> {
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
  const kgIn = (p: Period) => exits.filter((e) => inP(e.date, p)).reduce((n, e) => n + (e.kg ?? 0), 0);
  const rules = { windowMinutes: dashboardConfig.production.batchWindowMinutes, maxTrolleys: dashboardConfig.production.maxTrolleysPerBatch };
  const batches = groupBatches(exits, rules).filter((b) => inP(b.date, cur)).length;
  const tons = kgIn(cur) / 1000;
  const days = new Set(exits.filter((e) => inP(e.date, cur)).map((e) => e.date)).size;
  return {
    main: round(tons, 2),
    unit: "طن",
    decimals: 2,
    lines: [
      { label: "الطرحات", value: batches, unit: "طرحة" },
      { label: "متوسط يوم الشغل", value: days ? round(tons / days, 2) : 0, unit: "طن" },
    ],
    trend: { pct: pct(tons, kgIn(before) / 1000) },
  };
}

async function stock(): Promise<SummaryBox> {
  const d = await getDashboardData();
  const q = (v?: number) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const packaged = d.stock.packaged.reduce((n, p) => n + p.variants.reduce((s, v) => s + q(v.quantity), 0), 0);
  const sacks = d.stock.sacks.reduce((n, p) => n + p.variants.reduce((s, v) => s + q(v.quantity), 0), 0);
  const wood = d.stock.rawMaterials.wood;
  const woodTotal = wood.types.reduce((n, t) => n + (t.subTypes ? t.subTypes.reduce((s, x) => s + q(x.quantity), 0) : q(t.quantity)), 0);
  return {
    main: round(packaged),
    unit: d.stock.packaged[0]?.unit || "باكت",
    lines: [
      { label: "الخشب", value: round(woodTotal, 1), unit: wood.unit || "طن" },
      { label: "الشكاير", value: round(sacks), unit: d.stock.sacks[0]?.unit || "شكارة" },
    ],
    trend: null,
    note: "الرصيد دلوقتي",
  };
}

type Flow = { debit: number; credit: number };
async function glFlows(accounts: string[], p: Period): Promise<Map<string, Flow>> {
  if (accounts.length === 0) return new Map();
  const rows = await getList<{ account: string; debit: number | null; credit: number | null }>("GL Entry", {
    filters: [
      ["account", "in", accounts],
      ["posting_date", "between", [p.from, p.to]],
      ["is_cancelled", "=", 0],
    ],
    fields: ["account", "sum(debit) as debit", "sum(credit) as credit"],
    group_by: "account",
  });
  return new Map(rows.map((r) => [r.account, { debit: Number(r.debit ?? 0), credit: Number(r.credit ?? 0) }]));
}

async function treasury(cur: Period, before: Period): Promise<SummaryBox> {
  const field = dashboardConfig.erp.treasury.balance;
  if (field.source !== "erp") throw new Error("treasury is manual");
  const account = field.account;
  const [flows, balance, prevBalance] = await Promise.all([glFlows([account], cur), erpBalanceOn(account, cur.to), erpBalanceOn(account, before.to)]);
  const f = flows.get(account) ?? { debit: 0, credit: 0 };
  return {
    main: round(balance),
    unit: "ج.م",
    lines: [
      { label: "وارد الشهر", value: round(f.debit), unit: "ج.م" },
      { label: "منصرف الشهر", value: round(f.credit), unit: "ج.م" },
    ],
    trend: { pct: pct(balance, prevBalance), label: "الرصيد" },
  };
}

async function wallets(cur: Period, before: Period): Promise<SummaryBox> {
  const cfg = dashboardConfig.wallets;
  const numbers = cfg.accounts.map((a) => a.accountNumber).filter(Boolean);
  const found = await getList<{ name: string }>("Account", {
    filters: [
      ["account_number", "in", numbers],
      ["company", "=", cfg.company],
      ["is_group", "=", 0],
    ],
    fields: ["name"],
  });
  const accounts = found.map((a) => a.name);
  const [now, prev, balances] = await Promise.all([glFlows(accounts, cur), glFlows(accounts, before), Promise.all(accounts.map((a) => erpBalanceOn(a, cur.to)))]);
  const sum = (m: Map<string, Flow>, k: keyof Flow) => Array.from(m.values()).reduce((n, f) => n + f[k], 0);
  const total = balances.reduce((n, b) => n + (Number.isFinite(b) ? b : 0), 0);
  return {
    main: round(total),
    unit: "ج.م",
    lines: [
      { label: "وارد الشهر", value: round(sum(now, "debit")), unit: "ج.م" },
      { label: "منصرف الشهر", value: round(sum(now, "credit")), unit: "ج.م" },
    ],
    trend: { pct: pct(sum(now, "debit"), sum(prev, "debit")), label: "الوارد" },
  };
}

async function suppliers(cur: Period, before: Period): Promise<SummaryBox> {
  const data = await suppliersData();
  const settle = dashboardConfig.suppliers.settleThreshold;
  const owe = data.suppliers.filter((s) => s.balance >= settle).reduce((n, s) => n + s.balance, 0);
  const names = data.suppliers.map((s) => s.name);
  if (names.length === 0) return { main: round(owe), unit: "ج.م", lines: [], trend: null };
  const supplied = (p: Period) =>
    sumOf("Purchase Invoice", "grand_total", [
      ["docstatus", "=", 1],
      ["supplier", "in", names],
      ["posting_date", "between", [p.from, p.to]],
    ]);
  const paid = (p: Period) =>
    sumOf("Payment Entry", "paid_amount", [
      ["docstatus", "=", 1],
      ["payment_type", "=", "Pay"],
      ["party_type", "=", "Supplier"],
      ["party", "in", names],
      ["posting_date", "between", [p.from, p.to]],
    ]);
  const [supNow, supPrev, paidNow] = await Promise.all([supplied(cur), supplied(before), paid(cur)]);
  return {
    main: round(owe),
    unit: "ج.م",
    lines: [
      { label: "توريد الشهر", value: round(supNow), unit: "ج.م" },
      { label: "المدفوع الشهر ده", value: round(paidNow), unit: "ج.م" },
    ],
    trend: { pct: pct(supNow, supPrev), label: "التوريد" },
  };
}

async function charity(month: string, prev: string, before: Period): Promise<SummaryBox> {
  const [now, last] = await Promise.all([charityDetails(null, month), charityDetails(null, prev)]);
  const prevOut = last.ops.filter((o) => o.type === "out" && o.date <= before.to).reduce((n, o) => n + o.amount, 0);
  return {
    main: round(now.totalOut),
    unit: "ج.م",
    lines: [
      { label: "الأرصدة", value: round(now.balance), unit: "ج.م" },
      { label: "إيداع الشهر", value: round(now.totalIn), unit: "ج.م" },
    ],
    trend: { pct: pct(now.totalOut, prevOut), label: "الصرف" },
  };
}

async function attendance(month: string, prev: string): Promise<SummaryBox> {
  const keys = Object.keys(dashboardConfig.attendance.sections) as AttendanceSectionKey[];
  const rate = async (m: string) => {
    const all = await Promise.all(keys.map((k) => attendanceDetails(k, m).catch(() => null)));
    if (all.every((x) => x === null)) throw new Error("attendance failed");
    const people = new Map<string, { present: number; absent: number }>();
    for (const d of all) for (const p of d?.people ?? []) people.set(p.id, { present: p.presentDays, absent: p.absentDays });
    let present = 0, absent = 0;
    people.forEach((p) => {
      present += p.present;
      absent += p.absent;
    });
    return { rate: present + absent > 0 ? (present / (present + absent)) * 100 : null, absent, people: people.size };
  };
  const [now, last] = await Promise.all([rate(month), rate(prev).catch(() => null)]);
  const diff = now.rate !== null && last?.rate != null ? round(now.rate - last.rate, 1) : null;
  return {
    main: now.rate === null ? null : round(now.rate, 1),
    unit: "%",
    decimals: 1,
    lines: [
      { label: "أيام الغياب", value: now.absent, unit: "يوم" },
      { label: "عدد الموظفين", value: now.people, unit: "موظف" },
    ],
    trend: { pct: diff, points: true },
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
  const sc = await settle("sales/customers", salesAndCustomers(month, prev, isCurrent));
  const [col, prod, stk, trs, wal, sup, cha, att] = await Promise.all([
    settle("collection", collection(cur, before, sc?.debt ?? null)),
    settle("production", production(cur, before)),
    settle("stock", stock()),
    settle("treasury", treasury(cur, before)),
    settle("wallets", wallets(cur, before)),
    settle("suppliers", suppliers(cur, before)),
    settle("charity", charity(month, prev, before)),
    settle("attendance", attendance(month, prev)),
  ]);
  const boxes: Record<SummaryBoxId, SummaryBox | null> = {
    sales: sc?.sales ?? null,
    collection: col,
    production: prod,
    stock: stk,
    treasury: trs,
    wallets: wal,
    suppliers: sup,
    charity: cha,
    attendance: att,
    customers: sc?.customers ?? null,
  };
  return { month, today, isCurrent, updatedAt: new Date().toISOString(), boxes };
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
        if (Object.values(value.boxes).some(Boolean)) cache.set(month, { at: Date.now(), value });
        return value;
      })
      .finally(() => inFlight.delete(month));
    inFlight.set(month, pending);
  }
  return pending;
}
