// 👤 بروفايلي (تطبيق المناديب): مبيعات الشهر، العملاء، المديونية، الحضور (نفس قواعد الداشبورد) والتحصيل — للمندوب نفسه بس،
// ومن غير أي مرتبات. طلب واحد، كاش 60 ثانية لكل مندوب × شهر. كل جزء لو فشل بيرجع null والباقي بيظهر
// My profile (the rep app): the month's sales, customers, debt, attendance (the dashboard's rules) and collections — for
// this rep only, never salaries. One request, 60 s cache per rep × month. A failing part comes back null; the rest shows
import { dashboardConfig } from "@/config/dashboard.config";
import { controlSnapshot } from "./control-store";
import { attendanceDetails } from "./attendance-details";
import { customerRows } from "./customers";
import { tileFlags } from "./rep-customers";
import { erpPost, erpToday } from "./erp";
import { isMonth } from "./month";
import { repAttendance } from "./rep-attendance";
import { FACTORY, isFactory, type RepConfig } from "./rep-auth";
import { collectionRow, listLiveCollections, payTargets, routeCustomers } from "./rep-sales";
import type { RepCollection } from "./rep-collections";
import type { RepProfile, RepProfileCalendarDay, RepProfileLeader, RepProfileOp } from "./rep-types";
import { cartonLabels, regularLabels, repDetails } from "./sales";
import { commissionOf } from "./commission";
import { noCache } from "./no-cache";

const sales = dashboardConfig.sales;
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();

const cache = new Map<string, { at: number; value: Promise<RepProfile> }>();

export function repProfile(rep: RepConfig, monthRaw: string | null): Promise<RepProfile> {
  const today = erpToday();
  const current = today.slice(0, 7);
  const month = isMonth(monthRaw) && monthRaw <= current ? monthRaw : current;
  const key = `${rep.id}|${month}|${today}`;
  const hit = cache.get(key);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 60_000) return hit.value;
  const value = build(rep, month, today, current);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

async function build(rep: RepConfig, month: string, today: string, current: string): Promise<RepProfile> {
  const asOf = month === current ? today : lastDayOf(month);
  const soft = <T>(p: Promise<T>) => p.catch((e) => (console.warn("[rep-profile]", rep.id, e instanceof Error ? e.message : e), null));
  // 🏭 المصنع: بروفايل بسيط (النهارده + الشهر) من غير تارجت ولا ترتيب ولا حضور ولا عملاء ولا تحصيل
  // The factory: a simple profile (today + the month): no target, ranking, attendance, customers or collections
  if (isFactory(rep)) {
    const d = await soft(repDetails(rep.warehouse, month));
    const sold = (list: NonNullable<typeof d>["days"]) => list.reduce((s, x) => s + x.invoices.filter((i) => !i.isReturn).length, 0);
    const day = d?.days.find((x) => x.date === today);
    return {
      ...salesOnly(rep, month, current, d),
      today: month !== current || !d ? null : { packets: r2(day?.packets ?? 0), amount: r2(day?.amount ?? 0), invoices: day ? sold([day]) : 0 },
    };
  }
  const [details, people, rows, route, presence, collections, leaderboard, taken] = await Promise.all([
    soft(repDetails(rep.warehouse, month)),
    soft(attendanceDetails("reps", month)),
    soft(customerRows(month)),
    soft(routeCustomers(rep)),
    soft(repAttendance()),
    soft(collected(rep, month, asOf)),
    soft(leaderboardOf(rep, month)),
    soft(listLiveCollections(rep.id, `${month}-01`, asOf)),
  ]);

  // المبيعات - sales
  const salesPart = salesOf(details);

  // العملاء: خطه (من غير اللي اتشالوا) - customers: his route (minus the removed)
  let customersPart: RepProfile["customers"] = null;
  if (route && rows) {
    // نفس القواعد اللي بتفتح القوايم (repCustomerList)، فالرقم = عدد القايمة. «اشتروا» بالعميل مش بالزيارة
    // The same rules as the lists they open (repCustomerList), so the number = the list. "Bought" counts customers, not visits
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    const mine = route.list.map((c) => tileFlags(byId.get(c.id), month, current));
    customersPart = {
      total: route.list.length,
      bought: mine.filter((r) => r.activeMonth).length,
      new: mine.filter((r) => r.createdMonth).length,
      stopped: mine.filter((r) => r.activity === "stopped").length,
      stoppedDays: dashboardConfig.customers.status.stoppedDays,
    };
  }

  // المديونية لحد النهارده - debt as of today
  const debt = details?.debt
    ? { amount: r2(details.debt.amount), customers: details.debt.customers, top: details.debt.list.filter((c) => c.amount > 0).slice(0, 5).map((c) => ({ id: c.id, name: c.customer, amount: r2(c.amount) })) }
    : null;

  // الحضور (نفس حساب صفحة حضور المناديب) - attendance (the reps attendance page's math)
  let attendance: RepProfile["attendance"] = null;
  const emp = rep.employee ?? "";
  const person = emp ? people?.people.find((p) => p.id === emp || norm(p.erpName ?? p.name) === norm(emp) || norm(p.name) === norm(emp)) : undefined;
  if (person) {
    const calendar: RepProfileCalendarDay[] = person.days.map((d) => ({
      date: d.date,
      status: d.status as RepProfileCalendarDay["status"],
      ...(d.half ? { half: true } : {}),
      ...(d.quarter ? { quarter: true } : {}),
      ...(d.fridayWork ? { fridayWork: true } : {}),
    }));
    const since = presence?.[rep.id]?.since ?? null;
    attendance = {
      present: person.presentDays,
      absent: person.absentDays,
      absentDates: person.absentDates,
      fridays: person.days.reduce((s, d) => s + (d.fridayWork ?? 0), 0),
      todayFirstPunch: since ? String(since).slice(11, 16) || String(since).slice(0, 5) : null,
      calendar,
    };
  }

  const cfg = dashboardConfig.customers;
  return {
    rep: { id: rep.id, name: rep.name, van: rep.van, route: cfg.routes.find((r) => r.repId === rep.id)?.name ?? null, color: (cfg.repColors as Record<string, string>)[rep.id] ?? "#FF7A00" },
    month,
    currentMonth: current,
    months: details?.months?.length ? Array.from(new Set([current, ...details.months])).sort().reverse() : [current],
    sales: salesPart,
    // 💰 على نفس باكت الشهر (المرتجع مخصوم) - on the month's packets (returns subtracted)
    commission: salesPart ? commissionOf(salesPart.packets, month) : null,
    customers: customersPart,
    debt,
    attendance,
    collections,
    leaderboard,
    ops: opsOf(details, taken),
  };
}

// 🕘 آخر 15 عملية في الشهر: كل فاتورة وكل تحصيل (اللي دفعته راحت بيبان كده) - the month's last 15: every invoice and collection
function opsOf(details: Details, taken: RepCollection[] | null): RepProfileOp[] | null {
  if (!details && !taken) return null;
  const sold = [...(details?.days ?? [])].flatMap((d) =>
    d.invoices.map((i): RepProfileOp => ({ kind: i.isReturn ? "return" : "invoice", id: i.id, date: d.date, time: i.creation.slice(11, 16), customer: i.customer, amount: r2(i.amount) })));
  const got = (taken ?? []).map((c) => collectionRow(c)).map((c): RepProfileOp => ({
    kind: "collection", id: c.receiptNo, date: c.date, time: c.time, customer: c.customerName, amount: r2(c.amount || c.gone || c.failed), ...(c.amount > 0 ? {} : { gone: true }),
  }));
  return [...sold, ...got].sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time)).slice(0, 15);
}

// 📦 جزء المبيعات (المناديب والمصنع) - the sales part (reps and the factory)
type Details = Awaited<ReturnType<typeof repDetails>>;
function salesOf(details: Details): RepProfile["sales"] {
  if (!details) return null;
  // أيام البيع، الأقدم الأول (التعادل في أحسن يوم = الأقدم) - the selling days, oldest first (a tied best day = the earliest)
  const selling = details.days.map((d) => ({ date: d.date, packets: r2(d.packets) })).filter((d) => d.packets > 0).reverse();
  const best = selling.reduce<{ date: string; packets: number } | null>((b, d) => (!b || d.packets > b.packets ? d : b), null);
  const n = sales.products.length;
  const cols = details.total.columns;
  // كل صنف باسمه (من prices.products): العادي بالباكت وبعدين الكامل - each item by its name: regular, then full packs
  const products = [
    ...regularLabels().map((label, i) => ({ label, packets: r2(cols[i] ?? 0) })),
    ...cartonLabels().map((label, i) => ({ label, packets: r2(cols[n + i] ?? 0) })),
    // الأصناف اللي مش باكت (مش في sales.products) صنف لوحدها بعددها، ومش داخلة في الباكت
    // Non-packet items (not in sales.products) as their own item by count, never in the packets
    ...(details.extras?.items ?? []).map((x) => ({ label: x.label, packets: r2(x.qty) })),
  ];
  const packets = r2(details.total.packets);
  return {
    packets,
    amount: r2(details.total.amount + (details.extras?.amount ?? 0)),
    target: details.target,
    remaining: r2(Math.max(0, details.target - packets)),
    sellingDays: selling.length,
    avgPerDay: selling.length ? r2(packets / selling.length) : 0,
    bestDay: best,
    days: [], // للموبايلات اللي لسه فاتحة النسخة القديمة (رسمة الأيام اتشالت) - for phones still on the old page (its daily chart is gone)
    products,
    invoices: details.days.reduce((s, d) => s + d.invoices.filter((i) => !i.isReturn).length, 0) + (details.extras?.invoices ?? 0),
  };
}

// 🏭 بروفايل المصنع: المبيعات بس - the factory profile: sales only
function salesOnly(rep: RepConfig, month: string, current: string, details: Details): RepProfile {
  return {
    rep: { id: rep.id, name: rep.name, van: rep.van, route: null, color: "#FF7A00", factory: true, subtitle: FACTORY.subtitle },
    month,
    currentMonth: current,
    months: details?.months?.length ? Array.from(new Set([current, ...details.months])).sort().reverse() : [current],
    sales: salesOf(details),
    customers: null,
    debt: null,
    attendance: null,
    collections: null,
    leaderboard: null,
  };
}

// 🏆 ترتيب المناديب في الشهر بالباكت (نفس رقم المبيعات الكبير بالظبط: repDetails لكل مندوب، كاش 60 ثانية).
// بيتحسب هنا على السيرفر والرد فيه لكل مندوب: مركزه واسمه وصورته وهل هو اللي داخل — ولا باكت ولا فلوس ولا فواتير ولا فرق.
// التعادل = نفس المركز، والصفر آخر. null = الشهر لسه مفيهوش بيع أو مندوب مردش (أحسن من ترتيب غلط)
// The reps' ranking this month by packets (exactly the big sales number: repDetails per rep, 60 s cache).
// Computed here on the server; each row holds only position, name, photo and isMe — no packets, money, invoices or gaps.
// Ties share a position, zero sales come last. null = no sales yet this month or a rep failed (better than a wrong order)
async function leaderboardOf(rep: RepConfig, month: string): Promise<RepProfileLeader[] | null> {
  const all = await Promise.all(sales.reps.map((r) => repDetails(r.warehouse, month)));
  if (all.some((d) => !d)) return null;
  const users = (await controlSnapshot()).users;
  // 🖼️ الصورة اللي اختارها قبل الأصلية - the photo each one chose comes before the built-in one
  const photoOf = (id: string) => (users[`rep:${id}`]?.photo ? `/api/rep/photo?u=rep:${id}&r=2&v=${users[`rep:${id}`].photo}` : `/reps/${id}.jpg`);
  const packets = all.map((d) => r2(d!.total.packets));
  if (packets.every((p) => p <= 0)) return null;
  return sales.reps
    .map((r, i) => ({ position: 1 + packets.filter((p) => p > packets[i]).length, repName: r.name, photo: photoOf(r.id), isMe: r.id === rep.id }))
    .sort((a, b) => a.position - b.position);
}

// التحصيل: دفعات على خزنته، أو دفعات من التطبيق باسمه (فودافون / انستاباي حسابات مشتركة)
// Collections: payments into his cash box, or app payments in his name (Vodafone / InstaPay accounts are shared)
async function collected(rep: RepConfig, month: string, asOf: string): Promise<RepProfile["collections"]> {
  const targets = await payTargets(rep);
  const cashAccount = targets.cash.account;
  const vodafone = new Set(targets.vodafone.map((t) => t.account).filter(Boolean));
  const instapay = new Set(targets.instapay.map((t) => t.account).filter(Boolean));
  // + 💵 التحصيلات من التطبيق ("تحصيل - <المندوب> - COL-…") - + the app's collections
  const or: unknown[] = [["remarks", "like", `%تطبيق المناديب — ${rep.name} —%`], ["remarks", "like", `تحصيل - ${rep.name} - %`]];
  if (cashAccount) or.push(["paid_to", "=", cashAccount]);
  const { message: rows } = await erpPost<{ message: { name: string; paid_to: string; paid_amount: number }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Payment Entry",
    filters: [["payment_type", "=", "Receive"], ["docstatus", "=", 1], ["posting_date", ">=", `${month}-01`], ["posting_date", "<=", asOf]],
    or_filters: or,
    fields: ["name", "paid_to", "paid_amount"],
    limit_page_length: 0,
  });
  const out = { cash: 0, vodafone: 0, instapay: 0, other: 0, total: 0, payments: rows.length };
  for (const p of rows) {
    const a = Number(p.paid_amount) || 0;
    if (p.paid_to === cashAccount) out.cash += a;
    else if (vodafone.has(p.paid_to)) out.vodafone += a;
    else if (instapay.has(p.paid_to)) out.instapay += a;
    else out.other += a;
    out.total += a;
  }
  return { cash: r2(out.cash), vodafone: r2(out.vodafone), instapay: r2(out.instapay), other: r2(out.other), total: r2(out.total), payments: out.payments };
}
