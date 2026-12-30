// صفحة العملاء (/customers) على السيرفر: قراية بس من ERPNext (Customer + Address + Sales Invoice المعتمدة + الدفعات)
// والملاحظات بس في Redis. كاش customers.cacheMinutes في الذاكرة، وبيتجاب بس لما الصفحة تتفتح
// The customers page, server side: read-only from ERPNext (Customer + Address + submitted Sales Invoices + payments);
// only the notes live in Redis. In-memory cache of customers.cacheMinutes, loaded only when the page is open
import { waitUntil } from "@vercel/functions";
import { readCopy, saveCopy } from "./shared-copy";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpDocUrl, erpPost, erpToday } from "./erp";
import { lastDayOf } from "./month";
import { devCheckPackets, factoryKindOf, loadUnlinkedPayments, packetsOf, productOfItem } from "./sales";
import { normalizeArabic } from "./arabic";
import { customerStore } from "./customer-store";
import { cairoDateOf } from "./cairo-day";
import { receivableAccount } from "./debt-match";
import { isSackLine } from "./factory-sacks";
import { MOVE_DIST, MOVE_FACTORY, type Segment } from "./customer-types";
import { govAsArea, isGovernorate, moveRow } from "./customer-insights";
import type { CustomerDetails, CustomerInvoice, CustomerNote, CustomerPayment, CustomerRow, CustomersData, MonthSales, Totals } from "./customer-types";
import { aliasText } from "./rep-alias";
import { noCache } from "./no-cache";
import { locationOfDetails } from "./customer-location";

const cfg = dashboardConfig.customers;
const sales = dashboardConfig.sales;

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const money = (n: number) => Math.round(n * 100) / 100;
const day = (v: unknown) => String(v ?? "").slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// ===== التحميل - loading =====
type CustomerDoc = {
  name: string;
  customer_name: string | null;
  mobile_no: string | null;
  territory: string | null;
  customer_group: string | null;
  customer_details: string | null;
  customer_primary_address: string | null;
  customer_primary_contact: string | null;
  creation: string | null;
};
type AddressDoc = { name: string; address_line1: string | null; address_line2: string | null; city: string | null; state: string | null; phone: string | null; customer: string };
type ContactDoc = { mobile_no: string | null; phone: string | null; name: string; customer: string };
type InvoiceDoc = {
  name: string;
  customer: string;
  posting_date: string;
  posting_time: string | null;
  grand_total: number;
  rounded_total: number | null;
  outstanding_amount: number;
  is_return: number;
  debit_to: string;
};
type LineDoc = { name: string; item_code: string; warehouse: string | null; uom?: string | null; qty: number };

type Invoice = {
  name: string;
  customer: string;
  date: string;
  time: string | null;
  total: number;
  outstanding: number; // بعد الدفعات / المرتجعات المش متربطة - after unlinked payments / credit notes
  rawOutstanding: number;
  isReturn: boolean;
  packets: number;
  products: number[]; // باكتات كل منتج (sales.products) - packets per product
  van: string | null; // مخزن العربية - the van warehouse
  sacks: number; // 🛍️ شكاير فحم - charcoal sacks
  bySource: Record<string, number>; // باكت كل مصدر: id المندوب، أو "" = المصنع - packets per source: rep id, "" = the factory
};

type Model = {
  data: Omit<CustomersData, "notes" | "notesEnabled" | "monthSales">;
  invoicesBy: Map<string, Invoice[]>; // الأقدم الأول - oldest first
  noInvoice: Map<string, number>; // عليه من غير فاتورة - owed with no invoice
};

// العنوان = سطر 1 + سطر 2 (لينك الـ GPS اللي التطبيق بيحطه في سطر 2 مش عنوان، والسطر المتكرر بيتكتب مرة)
// The address = line 1 + line 2 (the GPS link the app stores in line 2 is not an address; a repeated line shows once)
function addressText(line1?: string | null, line2?: string | null): string | null {
  const one = (line1 ?? "").trim();
  const two = /GPS:|https?:\/\//i.test(line2 ?? "") ? "" : (line2 ?? "").trim();
  return [one, normalizeArabic(two) === normalizeArabic(one) ? "" : two].filter(Boolean).join(" — ") || null;
}

const GENERIC_TERRITORY = new Set(["All Territories", "Egypt", "Rest Of The World", "مصر"]);

function gpsOf(...texts: (string | null | undefined)[]): { lat: number; lng: number } | null {
  for (const text of texts) {
    const m = /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/.exec(text ?? "");
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

// جملة / قطاعي: بالإيد (segmentOverrides) ← مجموعة العميل (segmentRule.groups) ← متوسط الباكت في الفاتورة
// Wholesale / retail: by hand (segmentOverrides) → the customer group (segmentRule.groups) → average packets per invoice
// النوع اللي اتحدد من الداشبورد: سطر "تصنيف: جملة" في Customer Details (مش Customer Group) - the type set from the dashboard
export const detailsSegment = (details: string | null | undefined): Segment | null => (/تصنيف:\s*(جملة|قطاعي)/.exec(details ?? "")?.[1] as Segment | undefined) ?? null;
function segmentOf(id: string, group: string | null, avgPackets: number, details?: string | null): { segment: Segment; source: "override" | "details" | "group" | "rule" } {
  const manual = cfg.segmentOverrides[id];
  if (manual === "جملة" || manual === "قطاعي") return { segment: manual, source: "override" };
  const set = detailsSegment(details);
  if (set) return { segment: set, source: "details" };
  const byGroup = group ? cfg.segmentRule.groups[group] : undefined;
  if (byGroup === "جملة" || byGroup === "قطاعي") return { segment: byGroup, source: "group" };
  return { segment: avgPackets >= cfg.segmentRule.minAvgPackets ? "جملة" : "قطاعي", source: "rule" };
}
const DISTRIBUTOR_IDS = new Set(cfg.distributors);
const DISTRIBUTOR_GROUPS = new Set(cfg.distributorGroups);

function typeOf(c: CustomerDoc): string | null {
  const fromDetails = /نوع العميل:\s*([^\n]+)/.exec(c.customer_details ?? "")?.[1]?.trim();
  if (fromDetails) return fromDetails;
  const group = (c.customer_group ?? "").trim();
  return group && !/^all customer groups$/i.test(group) && group !== "كل مجموعات العملاء" ? group : null;
}

// الداتا الخام من ERPNext (مش بتعتمد على الشهر): بتتجاب مرة كل cacheMinutes، وكل شهر بيتحسب منها في الذاكرة
// The raw ERPNext data (month-independent): loaded once per cacheMinutes; every month is computed from it in memory
type Raw = {
  today: string;
  loadedAt: string;
  customers: CustomerDoc[];
  territoryRows: { name: string; is_group: number }[];
  invoicesBy: Map<string, Invoice[]>;
  noInvoice: Map<string, number>; // عليه من غير فاتورة - owed with no invoice
  vanToRep: Map<string, string>;
  addrByName: Map<string, AddressDoc>;
  addrByCustomer: Map<string, AddressDoc>;
  phoneByContact: Map<string, string>;
  phoneByCustomer: Map<string, string>;
};

async function loadRaw(): Promise<Raw> {
  const today = erpToday();
  const child = "`tabSales Invoice Item`";
  const [customers, addresses, contacts, headers, lines, unlinked, territoryRows] = await Promise.all([
    list<CustomerDoc>({
      doctype: "Customer",
      filters: [["disabled", "=", 0]],
      fields: ["name", "customer_name", "mobile_no", "territory", "customer_group", "customer_details", "customer_primary_address", "customer_primary_contact", "creation"],
      order_by: "customer_name asc",
    }),
    list<AddressDoc>({
      doctype: "Address",
      fields: ["name", "address_line1", "address_line2", "city", "state", "phone", "`tabDynamic Link`.link_name as customer"],
      filters: [["Dynamic Link", "link_doctype", "=", "Customer"], ["disabled", "=", 0]],
      order_by: "`tabAddress`.is_primary_address desc, `tabAddress`.creation desc",
    }).catch(() => [] as AddressDoc[]),
    // جهات الاتصال (للموبايل لو Customer.mobile_no فاضي) - contacts (the phone when Customer.mobile_no is empty)
    list<ContactDoc>({
      doctype: "Contact",
      fields: ["name", "mobile_no", "phone", "`tabDynamic Link`.link_name as customer"],
      filters: [["Dynamic Link", "link_doctype", "=", "Customer"]],
      order_by: "`tabContact`.is_primary_contact desc, `tabContact`.creation desc",
    }).catch(() => [] as ContactDoc[]),
    list<InvoiceDoc>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1]],
      fields: ["name", "customer", "posting_date", "posting_time", "grand_total", "rounded_total", "outstanding_amount", "is_return", "debit_to"],
      order_by: "posting_date asc, name asc",
    }),
    // سطور الفواتير متجمعة (فاتورة × صنف × مخزن) - invoice lines grouped (invoice × item × warehouse)
    list<LineDoc>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1]],
      fields: ["name", `${child}.item_code as item_code`, `${child}.warehouse as warehouse`, `${child}.stock_uom as uom`, `sum(${child}.stock_qty) as qty`],
      group_by: `name, ${child}.item_code, ${child}.warehouse, ${child}.stock_uom`,
    }),
    loadUnlinkedPayments(), // لو فشلت = الداتا القديمة، مش مديونية من غير خصم - failed = the last good data, never a debt without them
    // المناطق الموجودة في ERPNext (لقايمة المناطق في التعديل ولملف Territory.csv) - existing territories (edit dropdown + Territory.csv)
    list<{ name: string; is_group: number }>({ doctype: "Territory", fields: ["name", "is_group"] }).catch(() => [] as { name: string; is_group: number }[]),
  ]);

  // ===== الفواتير - invoices =====
  const products = productOfItem();
  const vanToRep = new Map(sales.reps.map((r) => [r.warehouse, r.id]));
  const receivable = await receivableAccount();
  const invoices = new Map<string, Invoice>();
  for (const h of headers) {
    // 💳 فاتورة على حساب تاني («مدينون متنوعون») مش مديونية بيع - an invoice on another account (sundry debtors) isn't a sales debt
    const open = h.debit_to === receivable ? money(num(h.outstanding_amount)) : 0;
    invoices.set(h.name, {
      name: h.name,
      customer: h.customer,
      date: day(h.posting_date),
      time: h.posting_time ? String(h.posting_time).slice(0, 8) : null,
      total: money(num(h.rounded_total) || num(h.grand_total)),
      outstanding: open,
      rawOutstanding: open,
      isReturn: !!h.is_return,
      packets: 0,
      products: sales.products.map(() => 0),
      van: null,
      sacks: 0,
      bySource: {},
    });
  }
  for (const l of lines) {
    const inv = invoices.get(l.name);
    if (!inv) continue;
    if (l.warehouse && vanToRep.has(l.warehouse)) inv.van ??= l.warehouse;
    if (isSackLine(l.uom)) inv.sacks += num(l.qty);
    const index = products.get(l.item_code);
    if (index === undefined) continue;
    const packets = packetsOf(l.item_code, num(l.qty));
    inv.packets += packets;
    const source = (l.warehouse && vanToRep.get(l.warehouse)) || "";
    inv.bySource[source] = (inv.bySource[source] ?? 0) + packets;
    inv.products[index] += packets;
  }
  const invoicesBy = new Map<string, Invoice[]>();
  for (const inv of Array.from(invoices.values())) {
    const arr = invoicesBy.get(inv.customer) ?? [];
    arr.push(inv);
    invoicesBy.set(inv.customer, arr);
  }

  // ===== المديونية: الدفعات والمرتجعات المش متربطة على أقدم الفواتير الأول (زي صفحة المناديب) =====
  // Debt: unlinked payments and credit notes go to the oldest open invoices first (same as the reps page)
  // اللي يفضل عليه بعد كل فواتيره (قيد / رد فلوس من غير فاتورة) = noInvoice، فالمديونية = رصيد ERPNext بالظبط
  // What he owes beyond all his invoices (a journal / refund with no invoice) = noInvoice, so the debt = the ERPNext balance exactly
  const noInvoice = new Map<string, number>();
  for (const [customer, credit] of Array.from(unlinked)) if (credit < -0.004 && !invoicesBy.has(customer)) noInvoice.set(customer, money(-credit));
  for (const [customer, arr] of Array.from(invoicesBy.entries())) {
    let credit = unlinked.get(customer) ?? 0;
    for (const inv of arr) {
      if (inv.outstanding < 0) {
        credit -= inv.outstanding;
        inv.outstanding = 0;
      }
    }
    if (credit < -0.004) noInvoice.set(customer, money(-credit));
    for (const inv of arr) {
      if (credit <= 0) break;
      if (inv.outstanding <= 0) continue;
      const applied = Math.min(credit, inv.outstanding);
      inv.outstanding = money(inv.outstanding - applied);
      credit -= applied;
    }
  }

  // ===== العناوين - addresses =====
  const addrByName = new Map(addresses.map((a) => [a.name, a]));
  const addrByCustomer = new Map<string, AddressDoc>();
  for (const a of addresses) if (!addrByCustomer.has(a.customer)) addrByCustomer.set(a.customer, a);
  const phoneByContact = new Map<string, string>();
  const phoneByCustomer = new Map<string, string>();
  for (const c of contacts) {
    const phone = (c.mobile_no || c.phone || "").trim();
    if (!phone) continue;
    phoneByContact.set(c.name, phone);
    if (!phoneByCustomer.has(c.customer)) phoneByCustomer.set(c.customer, phone);
  }

  return { today, loadedAt: new Date().toISOString(), customers, territoryRows, invoicesBy, noInvoice, vanToRep, addrByName, addrByCustomer, phoneByContact, phoneByCustomer };
}

// شهر واحد من الداتا الخام (حساب في الذاكرة بس، من غير ERPNext) - one month from the raw data (in-memory compute, no ERPNext)
function buildModel(raw: Raw, month: string): Model {
  const { today, customers, territoryRows, invoicesBy, noInvoice, vanToRep, addrByName, addrByCustomer, phoneByContact, phoneByCustomer } = raw;
  // ===== العملاء - customers =====
  const lookbackFrom = addDays(today, -cfg.repLookbackDays);
  const threeFrom = addDays(today, -90);
  const [ty, tm] = today.split("-").map(Number);
  const prevMonth = tm === 1 ? `${ty - 1}-12` : `${ty}-${String(tm - 1).padStart(2, "0")}`;
  const prevSameDay = `${prevMonth}-${today.slice(8, 10)}`;
  const repIds = new Set(sales.reps.map((r) => r.id));
  const areaSpellings = new Map<string, Map<string, number>>();
  const zero = (): Totals => ({ packets: 0, amount: 0, invoices: 0 });

  // فاتورة بتاريخ لسه مجاش (غلطة كتابة) متتحسبش في الشهر، زي صفحة المناديب وملخص الشهر
  // An invoice dated in the future (a typing mistake) is not counted in the month, like the reps page and the month summary
  const inMonth = (date: string) => date.startsWith(month) && date <= today;

  const rows: CustomerRow[] = customers.map((c) => {
    // العنوان الأساسي، وإلا أحدث عنوان مربوط بالعميل - the primary address, else the newest one linked to the customer
    const a = (c.customer_primary_address && addrByName.get(c.customer_primary_address)) || addrByCustomer.get(c.name);
    const territory = c.territory && !GENERIC_TERRITORY.has(c.territory) ? c.territory.trim() : null;
    // المنطقة = Territory، ولو هو محافظة (أو فاضي) = مدينة العنوان، ولو هي كمان محافظة = من غير منطقة (المحافظة في عمودها)
    // The area = the Territory; a governorate (or empty) one falls back to the address city; a governorate city = no area
    const city = a?.city?.trim() || null;
    // ...ولو مفيش أدق: المحافظة نفسها لو هي من customers.governorateAsArea (زي "الشرقية") - else the governorate itself when listed
    const area =
      (territory && !isGovernorate(territory) ? territory : null) ||
      (city && !isGovernorate(city) ? city : null) ||
      (territory && govAsArea(territory) ? territory : null) ||
      (city && govAsArea(city) ? city : null);
    const areaKey = area ? normalizeArabic(area) : "";
    if (areaKey) {
      const spell = areaSpellings.get(areaKey) ?? new Map<string, number>();
      spell.set(area!, (spell.get(area!) ?? 0) + 1);
      areaSpellings.set(areaKey, spell);
    }
    // الموبايل: العميل ← جهة الاتصال الأساسية ← أي جهة اتصال مربوطة ← العنوان - customer → primary contact → any linked contact → address
    const contactPhone = (c.customer_primary_contact && phoneByContact.get(c.customer_primary_contact)) || phoneByCustomer.get(c.name);
    const arr = invoicesBy.get(c.name) ?? [];
    const month_ = zero();
    const lastMonth = zero();
    const lastMonthToDate = zero();
    const three = zero();
    const all = zero();
    const productTotals = sales.products.map(() => 0);
    const monthProducts = sales.products.map(() => 0);
    const repCounts = new Map<string, number>();
    const history = new Map<string, { id: string; invoices90: number; invoicesAll: number; last: string }>();
    let firstDate: string | null = null;
    let lastDate: string | null = null;
    let lastRep: string | null = null;
    let debt = noInvoice.get(c.name) ?? 0;
    let oldestUnpaid: string | null = null;
    for (const inv of arr) {
      const add = (t: Totals) => {
        t.packets += inv.packets;
        t.amount += inv.total;
        if (!inv.isReturn) t.invoices += 1;
      };
      add(all);
      if (inv.date >= threeFrom) add(three);
      if (inMonth(inv.date)) add(month_);
      if (inv.date.startsWith(prevMonth)) {
        add(lastMonth);
        if (inv.date <= prevSameDay) add(lastMonthToDate);
      }
      inv.products.forEach((p, i) => (productTotals[i] += p));
      if (inMonth(inv.date)) inv.products.forEach((p, i) => (monthProducts[i] += p));
      if (!inv.isReturn) {
        firstDate ??= inv.date;
        lastDate = inv.date;
        const rep = inv.van ? vanToRep.get(inv.van) ?? null : null;
        if (rep) {
          lastRep = rep;
          if (inv.date >= lookbackFrom) repCounts.set(rep, (repCounts.get(rep) ?? 0) + 1);
          const h = history.get(rep) ?? { id: rep, invoices90: 0, invoicesAll: 0, last: inv.date };
          h.invoicesAll += 1;
          if (inv.date >= lookbackFrom) h.invoices90 += 1;
          h.last = inv.date; // الفواتير بالترتيب فآخر واحدة = آخر شرا - invoices are in order, so the last one wins
          history.set(rep, h);
        }
      }
      if (inv.outstanding > 0) {
        debt += inv.outstanding;
        oldestUnpaid ??= inv.date;
      }
    }
    const override = cfg.repOverrides[c.name];
    const ranked = Array.from(repCounts.entries()).sort((x, y) => y[1] - x[1]);
    const repId = override && repIds.has(override) ? override : ranked[0]?.[0] ?? lastRep;
    const created = c.creation ? day(c.creation) : null;
    const daysSince = lastDate ? Math.max(0, daysBetween(lastDate, today)) : null;
    const favorites = productTotals
      .map((p, i) => ({ label: sales.products[i].label, p }))
      .filter((x) => x.p > 0)
      .sort((x, y) => y.p - x.p)
      .slice(0, 3)
      .map((x) => x.label);
    const round = (t: Totals): Totals => ({ packets: Math.round(t.packets), amount: money(t.amount), invoices: t.invoices });
    return {
      id: c.name,
      name: aliasText((c.customer_name || c.name).trim()), // من غير الاسم القديم للمندوب - without the rep's old name
      mobile: (c.mobile_no || contactPhone || a?.phone || "").trim() || null,
      area,
      areaKey,
      address: addressText(a?.address_line1, a?.address_line2),
      gps: gpsOf(locationOfDetails(c.customer_details), a?.address_line2, a?.address_line1), // اللي التطبيق كتبه على العميل الأول - the app's line on the customer first
      // العنوان الحقيقي في ERPNext - the real ERPNext address
      addr: a ? { id: a.name, line1: (a.address_line1 ?? "").trim(), line2: (a.address_line2 ?? "").trim(), city: (a.city ?? "").trim(), state: (a.state ?? "").trim(), phone: (a.phone ?? "").trim() } : null,
      territory: c.territory?.trim() || null,
      type: typeOf(c),
      group: c.customer_group?.trim() || null,
      ...(() => {
        const avgPackets = all.invoices > 0 ? Math.round((all.packets / all.invoices) * 10) / 10 : 0;
        const seg = segmentOf(c.name, c.customer_group?.trim() || null, avgPackets, c.customer_details);
        return { avgPackets, segment: seg.segment, segmentSource: seg.source };
      })(),
      isDistributor: DISTRIBUTOR_IDS.has(c.name) || (!!c.customer_group && DISTRIBUTOR_GROUPS.has(c.customer_group.trim())),
      monthProducts: monthProducts.map((p) => Math.round(p)),
      repId,
      repFromOverride: !!(override && repIds.has(override)),
      reps: ranked.map(([id]) => id),
      repHistory: Array.from(history.values()).sort((x, y) => y.invoices90 - x.invoices90 || y.invoicesAll - x.invoicesAll || y.last.localeCompare(x.last)),
      created,
      firstDate,
      lastDate,
      daysSince,
      month: round(month_),
      lastMonth: round(lastMonth),
      lastMonthToDate: round(lastMonthToDate),
      three: round(three),
      all: round(all),
      avgOrder: all.invoices > 0 ? money(all.amount / all.invoices) : 0,
      favorites,
      debt: money(Math.max(0, debt)),
      oldestUnpaid: oldestUnpaid ? { date: oldestUnpaid, days: Math.max(0, daysBetween(oldestUnpaid, today)) } : null,
      // جديد = اتعمل الشهر ده واشترى الشهر ده (اللي اتعمل ومشتراش = متوقف مش جديد) - new = created AND bought this month
      // (created but never bought = stopped, not new). اشترى الشهر ده = فاتورة (مش مرتجع) في الشهر المختار - bought = an invoice in the picked month
      isNew: !!created?.startsWith(month) && month_.invoices > 0,
      activeMonth: month_.invoices > 0,
      // الحالة من customers.status - the status from customers.status
      activity:
        daysSince !== null && daysSince <= cfg.status.activeDays ? "active" : daysSince !== null && daysSince <= cfg.status.stoppedDays ? "notActive" : "stopped",
      inactive: daysSince === null || daysSince > cfg.status.stoppedDays,
    };
  });

  // المنطقة بأكتر كتابة متكررة - each area shown with its most common spelling
  const label = new Map<string, string>();
  for (const [key, spell] of Array.from(areaSpellings.entries())) {
    label.set(key, Array.from(spell.entries()).sort((x, y) => y[1] - x[1])[0][0]);
  }
  for (const row of rows) if (row.areaKey) row.area = label.get(row.areaKey) ?? row.area;

  return {
    data: {
      today,
      month,
      inactiveDays: cfg.status.activeDays,
      stoppedDays: cfg.status.stoppedDays,
      reps: sales.reps.map((r) => ({ id: r.id, name: r.name, van: r.van, color: cfg.repColors[r.id] ?? "#9CA3AF" })),
      // الخطوط بترتيب الكونفج (والمناديب اللي مش مكتوبين بيتضافوا في الآخر) - routes in config order (unlisted reps appended)
      routes: [
        ...cfg.routes.filter((r) => repIds.has(r.repId)),
        ...sales.reps.filter((r) => !cfg.routes.some((x) => x.repId === r.id)).map((r, i) => ({ repId: r.id, name: `خط ${cfg.routes.length + i + 1}` })),
      ],
      tags: cfg.tags,
      products: sales.products.map((p) => p.label),
      segmentMinAvgPackets: cfg.segmentRule.minAvgPackets,
      erpCustomerBase: erpDocUrl("Customer", ""),
      territories: territoryRows.filter((t) => !t.is_group && !GENERIC_TERRITORY.has(t.name)).map((t) => t.name),
      customers: rows,
      updatedAt: raw.loadedAt,
    },
    invoicesBy,
    noInvoice,
  };
}

// ===== الكاش: الخام (طلب واحد في نفس الوقت، cacheMinutes) + كل شهر محسوب لوحده =====
// The cache: the raw data (one load at a time, cacheMinutes) + every month computed once from it
let rawCache: { at: number; raw: Raw } | null = null;
let rawLoading: Promise<Raw> | null = null;
const monthModels = new Map<string, Model>(); // بتتمسح مع كل تحميل خام جديد - cleared with every new raw load
const FRESH_MS = cfg.cacheMinutes * 60_000;
const STALE_MS = 3 * FRESH_MS; // نسخة أقدم شوية بتظهر على طول والجديدة بتيجي في الخلفية - a slightly older copy shows at once while the new one loads behind
function reload(): Promise<Raw> {
  const started = Date.now();
  rawLoading ??= loadRaw()
    .then((r) => {
      rawCache = { at: started, raw: r };
      monthModels.clear();
      keepAlive(saveCopy("customers", started, r, STALE_MS / 1000));
      return r;
    })
    .finally(() => {
      rawLoading = null;
    });
  return rawLoading;
}
const keepAlive = (p: Promise<unknown>) => {
  const quiet = p.catch(() => undefined);
  try {
    waitUntil(quiet);
  } catch {} // برّه Vercel - outside Vercel
};
async function raw(): Promise<Raw> {
  const usable = (at: number, ms: number) => !noCache(at) && Date.now() - at < ms;
  if (rawCache && usable(rawCache.at, FRESH_MS)) return rawCache.raw;
  if (rawLoading && !rawCache) return rawLoading;
  const copy = await readCopy<Raw>("customers");
  if (copy && copy.at > copyFrom && usable(copy.at, STALE_MS) && copy.value.today === erpToday() && copy.at > (rawCache?.at ?? 0)) {
    rawCache = { at: copy.at, raw: copy.value };
    monthModels.clear();
  }
  if (rawCache && usable(rawCache.at, STALE_MS) && rawCache.raw.today === erpToday()) {
    if (!usable(rawCache.at, FRESH_MS)) keepAlive(reload());
    return rawCache.raw;
  }
  return reload();
}
async function model(selectedMonth?: string): Promise<Model> {
  const r = await raw();
  const month = selectedMonth && /^\d{4}-\d{2}$/.test(selectedMonth) ? selectedMonth : r.today.slice(0, 7);
  let m = monthModels.get(month);
  if (!m) {
    m = buildModel(r, month);
    monthModels.set(month, m);
  }
  return m;
}
let copyFrom = 0; // نسخة أقدم من آخر مسح متتستخدمش - a copy older than the last invalidation is not used
function invalidate() {
  copyFrom = Date.now();
  rawCache = null;
  monthModels.clear();
}

// ===== الملاحظات والتاجات (Neon) - notes and tags =====
export const notesEnabled = () => customerStore() !== null;

async function allNotes(): Promise<Record<string, CustomerNote>> {
  try {
    return (await customerStore()?.notes()) ?? {};
  } catch (error) {
    console.error("[customers] notes read failed:", error instanceof Error ? error.message : error);
    return {};
  }
}

export async function saveNote(id: string, text: string, tags: string[]): Promise<CustomerNote | null> {
  const cleanText = text.trim().slice(0, 2000);
  const cleanTags = Array.from(new Set(tags.map((t) => t.trim().slice(0, 40)).filter(Boolean))).slice(0, 12);
  const note: CustomerNote | null = cleanText || cleanTags.length ? { text: cleanText, tags: cleanTags, updatedAt: new Date().toISOString() } : null;
  const store = customerStore();
  if (!store) throw new Error("no database");
  await store.saveNote(id, note);
  return note;
}

// ===== المندوب المتثبت (Postgres بتاعنا): النقل / التعيين نهائي - the pinned rep (our Postgres): a move is final =====
// زي customers.repOverrides بالظبط (والكونفج بيغلب). العميل بيتحسب على الخط ده في كل حتة، و"أكتر من مندوب" مش بيظهر
// تاني بسبب فواتير قديمة: بس لو مندوب تاني عمل له فاتورة *بعد* يوم التثبيت (newRepAfterPin)
// Exactly like customers.repOverrides (the config wins). He counts on that route everywhere, and "several reps" never comes
// back because of old invoices: only when another rep invoices him *after* the pin day (newRepAfterPin)
async function withPins(rows: CustomerRow[], invoicesBy: Map<string, Invoice[]>): Promise<CustomerRow[]> {
  let pins: Map<string, { rep: string; at: string }>;
  try {
    pins = (await customerStore()?.pinsAt()) ?? new Map();
  } catch (error) {
    console.error("[customers] rep pins read failed:", error instanceof Error ? error.message : error);
    return rows;
  }
  if (pins.size === 0) return rows;
  const repIds = new Set(sales.reps.map((r) => r.id));
  const vanToRep = new Map(sales.reps.map((r) => [r.warehouse, r.id]));
  return rows.map((r) => {
    const pin = pins.get(r.id);
    if (!pin || cfg.repOverrides[r.id]) return r;
    // 🔀 نقل لعملاء المصنع / موزع - moved to the factory customers / a distributor
    if (pin.rep === MOVE_FACTORY || pin.rep === MOVE_DIST) return moveRow(r, pin.rep);
    if (!repIds.has(pin.rep)) return r;
    const pinDay = pin.at.slice(0, 10);
    const after = new Set<string>();
    for (const inv of invoicesBy.get(r.id) ?? []) {
      const rep = inv.van ? vanToRep.get(inv.van) : undefined;
      if (!inv.isReturn && rep && rep !== pin.rep && inv.date > pinDay) after.add(rep);
    }
    return { ...r, repId: pin.rep, repFromOverride: true, isDistributor: false, reps: [pin.rep, ...Array.from(after)], ...(after.size ? { newRepAfterPin: true } : {}) };
  });
}

// ===== بيع الشهر بالمصدر (المناديب / المصنع) - the month's sales by source (reps / factory) =====
function monthSalesOf(rows: CustomerRow[], invoicesBy: Map<string, Invoice[]>, month: string, today: string): MonthSales {
  const [y, m] = month.split("-").map(Number);
  const lastMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const bySource: MonthSales["bySource"] = Object.fromEntries([...sales.reps.map((r) => r.id), "distributors", "factory", "other"].map((id) => [id, { packets: 0, customers: {} }]));
  let lastTotal = 0;
  for (const [id, invoices] of Array.from(invoicesBy.entries())) {
    const row = rowOf.get(id); // مفيش = عميل متوقف (disabled) في ERPNext، وبيعه بيتحسب برضه - missing = disabled in ERPNext; its sales still count
    const kind = factoryKindOf(!!row?.isDistributor, row ? row.repId !== null : invoices.some((i) => i.van && !i.isReturn));
    for (const inv of invoices) {
      if (inv.date.startsWith(lastMonth)) lastTotal += inv.packets;
      if (!inv.date.startsWith(month) || inv.date > today) continue;
      for (const [rep, packets] of Object.entries(inv.bySource)) {
        const source = bySource[rep || kind];
        source.packets += packets;
        const c = (source.customers[id] ??= { packets: 0, amount: 0, invoices: 0 });
        c.packets += packets;
        c.amount = money(c.amount + inv.total);
        if (!inv.isReturn) c.invoices += 1;
      }
    }
  }
  for (const s of Object.values(bySource)) s.packets = Math.round(s.packets);
  const reps = sales.reps.reduce((t, r) => t + bySource[r.id].packets, 0);
  const [distributors, factory, other] = [bySource.distributors.packets, bySource.factory.packets, bySource.other.packets];
  const factoryTotal = distributors + factory + other;
  return { total: reps + factoryTotal, lastTotal: Math.round(lastTotal), reps, factory: { total: factoryTotal, distributors, factory, other }, bySource };
}

// ===== اللي بيتبعت - what is served =====
export async function customersData(selectedMonth?: string): Promise<CustomersData> {
  const [m, notes] = await Promise.all([model(selectedMonth), allNotes()]);
  const customers = await withPins(m.data.customers, m.invoicesBy);
  const monthSales = monthSalesOf(customers, m.invoicesBy, m.data.month, m.data.today);
  const monthEnd = [lastDayOf(m.data.month), m.data.today].sort()[0];
  void devCheckPackets("customers page", `${m.data.month}-01`, monthEnd, { reps: monthSales.reps, factory: monthSales.factory.total, split: monthSales.factory });
  return { ...m.data, customers, monthSales, notes, notesEnabled: notesEnabled() };
}

// تحميل من الأول (بعد رفع ملفات ERPNext أو الرفع المباشر) - reload from scratch (after an ERPNext import / direct write)
export async function reloadCustomers(): Promise<Model["data"]> {
  invalidate();
  return (await model()).data;
}

export async function customerExists(id: string): Promise<boolean> {
  return (await model()).data.customers.some((c) => c.id === id);
}

export async function customerRows(month?: string): Promise<{ rows: CustomerRow[]; data: Model["data"] }> {
  const m = await model(month);
  return { rows: await withPins(m.data.customers, m.invoicesBy), data: m.data };
}
// 🧾 آخر فاتورة بيع (مش مرتجع) لكل عميل - each customer's last sale invoice (not a return)
export async function lastInvoices(): Promise<Map<string, { date: string; amount: number }>> {
  const { invoicesBy } = await model();
  const out = new Map<string, { date: string; amount: number }>();
  for (const [id, list] of Array.from(invoicesBy)) {
    const last = list.filter((i) => !i.isReturn).pop();
    if (last) out.set(id, { date: last.date, amount: last.total });
  }
  return out;
}

// ===== بعد الكتابة في ERPNext: العميل بيتحدث في الكاش على طول (من غير تحميل كل الفواتير تاني) =====
// After an ERPNext write: the customer is updated in the cache at once (without reloading every invoice)
export type CustomerPatch = {
  name?: string;
  segment?: Segment;
  mobile?: string;
  territory?: string;
  group?: string;
  addr?: { id: string; line1: string; city: string; state: string; phone: string };
};
export function patchCustomer(id: string, p: CustomerPatch) {
  for (const m of Array.from(monthModels.values())) {
    const row = m.data.customers.find((c) => c.id === id);
    if (row) patchRow(row, p);
  }
}
function patchRow(row: CustomerRow, p: CustomerPatch) {
  if (p.name) row.name = p.name;
  if (p.segment) {
    row.segment = p.segment;
    row.segmentSource = "details";
  }
  if (p.mobile !== undefined) row.mobile = p.mobile || null;
  if (p.territory !== undefined) row.territory = p.territory || null;
  if (p.addr) {
    const line2 = row.addr?.id === p.addr.id ? row.addr.line2 : undefined; // التعديل مش بيلمس سطر 2 - an edit never touches line 2
    row.addr = { ...p.addr, line2 };
    row.address = addressText(p.addr.line1, line2);
  }
  if (p.group !== undefined) {
    row.group = p.group || null;
    const seg = row.segmentSource === "details" ? { segment: row.segment, source: "details" as const } : segmentOf(row.id, row.group, row.avgPackets);
    row.segment = seg.segment;
    row.segmentSource = seg.source;
  }
  const territory = row.territory && !GENERIC_TERRITORY.has(row.territory) && !isGovernorate(row.territory) ? row.territory : null;
  const city = row.addr?.city && !isGovernorate(row.addr.city) ? row.addr.city : null;
  const gov = [row.territory, row.addr?.city].find((v) => v && govAsArea(v)) ?? null;
  row.area = territory || city || gov;
  row.areaKey = row.area ? normalizeArabic(row.area) : "";
}
// عميل جديد اتعمل في ERPNext: التحميل الجاي من الأول - a new ERPNext customer: the next load starts from scratch
export function invalidateCustomers() {
  invalidate();
}

const AGING = [
  { label: "0–7 أيام", max: 7 },
  { label: "8–30 يوم", max: 30 },
  { label: "31–60 يوم", max: 60 },
  { label: "أكتر من 60 يوم", max: Infinity },
];

export async function customerDetails(id: string): Promise<CustomerDetails | null> {
  const m = await model();
  if (!m.data.customers.some((c) => c.id === id)) return null;
  const today = m.data.today;
  const arr = m.invoicesBy.get(id) ?? [];
  const vanToRep = new Map(sales.reps.map((r) => [r.warehouse, r.id]));

  // آخر 12 شهر - the last 12 months
  const [y, mo] = today.split("-").map(Number);
  const months: CustomerDetails["months"] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), packets: 0, amount: 0 });
  }
  const byMonth = new Map(months.map((x) => [x.month, x]));
  const productTotals = sales.products.map(() => 0);
  const aging = AGING.map((b) => ({ label: b.label, amount: 0, invoices: 0 }));
  for (const inv of arr) {
    const bucket = byMonth.get(inv.date.slice(0, 7));
    if (bucket) {
      bucket.packets += inv.packets;
      bucket.amount += inv.total;
    }
    inv.products.forEach((p, i) => (productTotals[i] += p));
    if (inv.outstanding > 0) {
      const days = Math.max(0, daysBetween(inv.date, today));
      const index = AGING.findIndex((b) => days <= b.max);
      aging[index].amount = money(aging[index].amount + inv.outstanding);
      aging[index].invoices += 1;
    }
  }
  for (const x of months) {
    x.packets = Math.round(x.packets);
    x.amount = money(x.amount);
  }

  const invoices: CustomerInvoice[] = arr
    .slice()
    .reverse()
    .map((inv) => ({
      name: inv.name,
      date: inv.date,
      time: inv.time,
      packets: Math.round(inv.packets),
      ...(inv.sacks ? { sacks: Math.round(inv.sacks) } : {}),
      amount: inv.total,
      paid: money(inv.total - (inv.isReturn ? inv.rawOutstanding : inv.outstanding)), // المدفوع + الباقي = المبلغ دايما - paid + left = the amount, always
      outstanding: inv.outstanding,
      isReturn: inv.isReturn,
      repId: inv.van ? vanToRep.get(inv.van) ?? null : null,
      url: erpDocUrl("Sales Invoice", inv.name),
    }));

  // 💳 أجزاء الدفع لكل فاتورة (Payment Entry Reference ← Mode of Payment) - the payment parts of every invoice
  try {
    const names = invoices.slice(0, 120).map((i) => i.name);
    if (names.length) {
      const refs = await list<{ invoice: string; mode_of_payment: string | null; amount: number }>({
        doctype: "Payment Entry",
        filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", names]],
        fields: ["`tabPayment Entry Reference`.reference_name as invoice", "mode_of_payment", "sum(`tabPayment Entry Reference`.allocated_amount) as amount"],
        group_by: "`tabPayment Entry Reference`.reference_name, mode_of_payment",
      });
      const byInv = new Map<string, { mode: string; amount: number }[]>();
      for (const r of refs) byInv.set(r.invoice, [...(byInv.get(r.invoice) ?? []), { mode: r.mode_of_payment || "—", amount: money(num(r.amount)) }]);
      for (const inv of invoices) if (byInv.has(inv.name)) inv.parts = byInv.get(inv.name);
    }
  } catch (error) {
    console.error("[customers] invoice payment parts failed:", error instanceof Error ? error.message : error);
  }

  let payments: CustomerPayment[] | null = null;
  try {
    const rows = await list<{ name: string; posting_date: string; paid_amount: number; mode_of_payment: string | null; payment_type: string }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["party_type", "=", "Customer"], ["party", "=", id]],
      fields: ["name", "posting_date", "paid_amount", "mode_of_payment", "payment_type"],
      order_by: "posting_date desc, creation desc",
    });
    payments = rows.map((p) => ({
      name: p.name,
      date: day(p.posting_date),
      amount: money(num(p.paid_amount)),
      mode: p.mode_of_payment,
      kind: p.payment_type === "Pay" ? "out" : "in",
      url: erpDocUrl("Payment Entry", p.name),
    }));
  } catch (error) {
    console.error("[customers] payments failed:", error instanceof Error ? error.message : error);
  }

  // 💵 تحصيلات التطبيق: رقم الإيصال والمندوب جنب دفعته، واللي دفعته راحت من ERPNext بيبان (مش مخصوم) بدل ما يختفي
  // The app's collections: the receipt and the rep beside the payment; one whose payment left ERPNext shows (not deducted) instead of vanishing
  if (payments) {
    try {
      const [{ collectionsOf }, { liveCollections }] = await Promise.all([import("./rep-collections"), import("./rep-sales")]);
      const byPe = new Map(payments.map((p) => [p.name, p]));
      for (const c of await liveCollections(await collectionsOf(id))) {
        const lost = money(c.parts.reduce((t, p) => t + (p.gone ? p.was ?? 0 : 0), 0));
        const label = c.parts.filter((p) => p.state === "posted" && (p.was ?? p.amount) > 0).map((p) => p.targetLabel).join(" + ");
        for (const part of c.parts) {
          const p = part.pe ? byPe.get(part.pe) : undefined;
          if (p) Object.assign(p, { receipt: c.receiptNo, rep: c.repName, ...(c.parts.some((x) => x.via) && label ? { mode: label } : {}) });
        }
        if (lost > 0) payments.push({ name: c.receiptNo, date: c.movedDay ?? cairoDateOf(c.createdAt), amount: lost, mode: label || null, kind: "in", url: "", receipt: c.receiptNo, rep: c.repName, gone: true });
      }
      payments.sort((a, b) => b.date.localeCompare(a.date));
    } catch (error) {
      console.error("[customers] app collections failed:", error instanceof Error ? error.message : error);
    }
  }

  return {
    id,
    months,
    products: sales.products.map((p, i) => ({ label: p.label, packets: Math.round(productTotals[i]) })),
    invoices,
    payments,
    aging,
    // اللي اتخصم من فواتير لسه مفتوحة بس (اللي غطّى فواتير قديمة خلاص مالوش لازمة هنا) - taken off invoices still open only
    unlinkedCredit: money(arr.reduce((t, i) => t + (i.outstanding > 0 ? i.rawOutstanding - i.outstanding : 0), 0)),
    noInvoice: money(m.noInvoice.get(id) ?? 0),
    erpUrl: erpDocUrl("Customer", id),
  };
}
