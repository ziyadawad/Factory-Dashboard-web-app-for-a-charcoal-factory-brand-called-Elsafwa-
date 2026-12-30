// 👥 عملائي (تطبيق المناديب) بالتفاصيل: عملاء خطه بس (المصنع = الكل)، بنفس صفوف صفحة العملاء وقواعدها (نشط / مش نشط /
// متوقف، اشتروا الشهر، جداد). قراية بس — مفيش أي كتابة في ERPNext. المديونية = رصيد العميل في الحسابات (GL، نفس رقم التحصيل)
// My customers (the rep app) in detail: only his route's customers (the factory = all), from the customers page's rows and
// rules (active / not active / stopped, bought this month, new). Read only — no ERPNext write. The debt = the customer's
// ledger balance (GL, the collection tab's number)
import { dashboardConfig } from "@/config/dashboard.config";
import { pendingRemoval } from "./customer-changes";
import { reasonText } from "./customer-changes-types";
import type { CustomerRow } from "./customer-types";
import { customerDetails, customerRows, lastInvoices } from "./customers";
import { erpToday } from "./erp";
import { isMonth } from "./month";
import { newCustomerOf } from "./new-customers";
import { isFactory, type RepConfig } from "./rep-auth";
import { customerBalance, RepError, routeBalances, routeCustomers } from "./rep-sales";
import type { RepCustomer, RepCustomerInfo, RepCustomerList, RepCustomerSheet } from "./rep-types";
import { repDetails } from "./sales";

const r2 = (n: number) => Math.round(n * 100) / 100;

// مربعات «عملائي» في البروفايل وقوايمها من قاعدة واحدة. من غير صف (لسه متعمل من التطبيق) = جديد وعمره ما اشترى
// The profile's customer tiles and their lists share one rule. No row (just created from the app) = new and never bought
export const tileFlags = (r: CustomerRow | undefined, month: string, current: string) => ({
  activeMonth: r?.activeMonth ?? false,
  createdMonth: r ? (r.created ?? "").slice(0, 7) === month : month === current,
  activity: r?.activity ?? ("stopped" as const),
});

type Last = Map<string, { date: string; amount: number }>;
function infoOf(c: RepCustomer, r: CustomerRow | undefined, debt: number, last: Last, month: string, current: string): RepCustomerInfo {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    area: c.area ?? null,
    address: c.address ?? null,
    governorate: r?.addr?.state || null,
    ...(c.distributor ? { distributor: true } : {}),
    ...(c.own ? { own: true } : {}),
    debt: r2(debt),
    lastDate: r?.lastDate ?? null,
    lastAmount: last.get(c.id)?.amount ?? null,
    daysSince: r?.daysSince ?? null,
    monthPackets: Math.round(r?.month.packets ?? 0),
    monthAmount: r2(r?.month.amount ?? 0),
    isNew: r?.isNew ?? false,
    ...tileFlags(r, month, current),
  };
}

// month = الشهر المختار في البروفايل (من غيره: الشهر الحالي ومن غير قايمة المديونية) - the profile's picked month (without it: the
// current month and no debt list)
export async function repCustomerList(rep: RepConfig, monthRaw: string | null = null): Promise<RepCustomerList> {
  const current = erpToday().slice(0, 7);
  const month = isMonth(monthRaw) && monthRaw <= current ? monthRaw : current;
  const [route, { rows }, balances, last, details] = await Promise.all([
    routeCustomers(rep),
    customerRows(month),
    routeBalances(rep).catch(() => null),
    lastInvoices(),
    monthRaw !== null && !isFactory(rep) ? repDetails(rep.warehouse, month) : null,
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  // 🏭 «العملاء» عند المصنع = عملاء المصنع والموزعين بس (الفاتورة والتحصيل بيلاقوا الكل بالبحث) - the factory's customers page: its own only
  const customers = (isFactory(rep) ? route.list.filter((c) => c.own) : route.list).map((c) => {
    const r = byId.get(c.id);
    return infoOf(c, r, balances ? balances[c.id] ?? 0 : r?.debt ?? 0, last, month, current);
  });
  const mine = new Map(customers.map((c) => [c.id, c]));
  const owing = (details?.debt?.list ?? [])
    .filter((d) => d.amount > 0)
    .map((d): RepCustomerInfo => {
      const vanDebt = r2(d.amount);
      const own = mine.get(d.id);
      if (own) return { ...own, vanDebt };
      const r = byId.get(d.id);
      return { ...infoOf({ id: d.id, name: r?.name ?? d.customer, phone: r?.mobile ?? null, area: r?.area ?? null, address: r?.address ?? null }, r, vanDebt, last, month, current), vanDebt, offRoute: true };
    });
  const cfg = dashboardConfig.customers.status;
  return {
    customers, activeDays: cfg.activeDays, stoppedDays: cfg.stoppedDays, month, live: balances !== null, loadedAt: new Date().toISOString(),
    ...(monthRaw !== null ? { owing } : {}),
  };
}

// تفاصيل عميل واحد: على خطه (بيتعدل)، أو عليه فلوس لعربيته (عرض بس) - one customer: on his route (editable), or owing his van (view only)
export async function repCustomerSheet(rep: RepConfig, id: string): Promise<RepCustomerSheet> {
  const [route, { rows }] = await Promise.all([routeCustomers(rep), customerRows()]);
  const r = rows.find((x) => x.id === id);
  const own = route.list.find((c) => c.id === id);
  if (!own) {
    const owes = !isFactory(rep) && (await repDetails(rep.warehouse, null))?.debt?.list.some((d) => d.id === id && d.amount > 0);
    if (!owes || !r) throw new RepError("العميل ده مش على خطك", 403);
  }
  const [details, balance, fresh, open, last] = await Promise.all([
    customerDetails(id),
    customerBalance(id).catch(() => null),
    newCustomerOf(id).catch(() => null),
    pendingRemoval(id).catch(() => null),
    lastInvoices(),
  ]);
  const months = (details?.months ?? []).slice(-4).reverse(); // الشهر ده + آخر 3 - this month + the last 3
  const pay = details?.payments?.find((p) => p.kind === "in" && !p.gone) ?? null;
  const debt = balance ?? r2(r?.debt ?? 0);
  const current = erpToday().slice(0, 7);
  return {
    id,
    customer: { ...infoOf(own ?? { id, name: r!.name, phone: r!.mobile, area: r!.area, address: r!.address }, r, debt, last, current, current), ...(own ? {} : { offRoute: true }) },
    canEdit: !!own && (!isFactory(rep) || !!own.own),
    canRemove: !!own && !isFactory(rep),
    balance: debt,
    months: months.map((m) => ({ month: m.month, packets: m.packets, amount: m.amount })),
    invoices: (details?.invoices ?? []).slice(0, 8).map((i) => ({
      name: i.name,
      date: i.date,
      packets: i.packets,
      ...(isFactory(rep) && i.sacks ? { sacks: i.sacks } : {}),
      amount: i.amount,
      paid: i.paid,
      remaining: i.outstanding,
      isReturn: i.isReturn,
    })),
    payments: details?.payments ? details.payments.slice(0, 8).map((p) => ({ date: p.date, amount: p.amount, mode: p.mode, kind: p.kind, ...(p.gone ? { gone: true } : {}) })) : details ? null : [],
    lastCollection: pay ? { date: pay.date, amount: pay.amount, mode: pay.mode } : details?.payments === null ? undefined : null,
    gps: r?.gps ?? (fresh ? { lat: fresh.gps.lat, lng: fresh.gps.lng } : null),
    newStatus: fresh ? { status: fresh.status, reason: fresh.reason } : null,
    created: r?.created ?? null,
    firstDate: r?.firstDate ?? null,
    pendingRemoval: open ? { at: open.at, reason: reasonText(open.reason, open.note), debt: open.debt } : null,
  };
}
