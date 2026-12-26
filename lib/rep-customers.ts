// 👥 عملائي (تطبيق المناديب) بالتفاصيل: عملاء خطه بس (المصنع = الكل)، بنفس صفوف صفحة العملاء وقواعدها (نشط / مش نشط /
// متوقف، اشتروا الشهر، جداد). قراية بس — مفيش أي كتابة في ERPNext. المديونية = رصيد العميل في الحسابات (GL، نفس رقم التحصيل)
// My customers (the rep app) in detail: only his route's customers (the factory = all), from the customers page's rows and
// rules (active / not active / stopped, bought this month, new). Read only — no ERPNext write. The debt = the customer's
// ledger balance (GL, the collection tab's number)
import { dashboardConfig } from "@/config/dashboard.config";
import { customerDetails, customerRows } from "./customers";
import { erpToday } from "./erp";
import { newCustomerOf } from "./new-customers";
import type { RepConfig } from "./rep-auth";
import { customerBalance, RepError, routeBalances, routeCustomers } from "./rep-sales";
import type { RepCustomerInfo, RepCustomerList, RepCustomerSheet } from "./rep-types";

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function repCustomerList(rep: RepConfig): Promise<RepCustomerList> {
  const [route, { rows }, balances] = await Promise.all([routeCustomers(rep), customerRows(), routeBalances(rep).catch(() => null)]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const customers: RepCustomerInfo[] = route.list.map((c) => {
    const r = byId.get(c.id);
    const debt = balances ? balances[c.id] ?? 0 : r?.debt ?? 0;
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      area: c.area ?? null,
      address: c.address ?? null,
      governorate: r?.addr?.state || null,
      ...(c.distributor ? { distributor: true } : {}),
      debt: r2(debt),
      lastDate: r?.lastDate ?? null,
      daysSince: r?.daysSince ?? null,
      monthPackets: Math.round(r?.month.packets ?? 0),
      monthAmount: r2(r?.month.amount ?? 0),
      activeMonth: r?.activeMonth ?? false,
      isNew: r?.isNew ?? false,
      // من غير صف (لسه متعمل من التطبيق) = عمره ما اشترى = متوقف، زي صفحة العملاء - no row (just created) = never bought = stopped
      activity: r?.activity ?? "stopped",
    };
  });
  const cfg = dashboardConfig.customers.status;
  return { customers, activeDays: cfg.activeDays, stoppedDays: cfg.stoppedDays, month: erpToday().slice(0, 7), live: balances !== null, loadedAt: new Date().toISOString() };
}

// تفاصيل عميل واحد من خطه: الموبايل والعنوان والرصيد وباكت الشهر وآخر 3 شهور وآخر الفواتير وآخر تحصيل
// One route customer's details: phone, address, balance, packets this month and the last 3 months, last invoices, last collection
export async function repCustomerSheet(rep: RepConfig, id: string): Promise<RepCustomerSheet> {
  const route = await routeCustomers(rep);
  if (!route.ids.has(id)) throw new RepError("العميل ده مش على خطك", 403);
  const [details, balance, { rows }, fresh] = await Promise.all([customerDetails(id), customerBalance(id).catch(() => null), customerRows(), newCustomerOf(id).catch(() => null)]);
  const r = rows.find((x) => x.id === id);
  const months = (details?.months ?? []).slice(-4).reverse(); // الشهر ده + آخر 3 - this month + the last 3
  const pay = details?.payments?.find((p) => p.kind === "in") ?? null;
  return {
    id,
    balance: balance ?? r2(r?.debt ?? 0),
    months: months.map((m) => ({ month: m.month, packets: m.packets, amount: m.amount })),
    invoices: (details?.invoices ?? []).slice(0, 8).map((i) => ({
      name: i.name,
      date: i.date,
      packets: i.packets,
      amount: i.amount,
      paid: i.paid,
      remaining: i.outstanding,
      isReturn: i.isReturn,
    })),
    lastCollection: pay ? { date: pay.date, amount: pay.amount, mode: pay.mode } : details?.payments === null ? undefined : null,
    gps: r?.gps ?? (fresh ? { lat: fresh.gps.lat, lng: fresh.gps.lng } : null),
    newStatus: fresh ? { status: fresh.status, reason: fresh.reason } : null,
    created: r?.created ?? null,
    firstDate: r?.firstDate ?? null,
  };
}
