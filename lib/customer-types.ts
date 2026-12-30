// صفحة العملاء (/customers): الأنواع اللي بتتبعت للمتصفح - the customers page: types sent to the browser
import type { BasketState } from "./customer-basket";

export type Totals = { packets: number; amount: number; invoices: number };
// جملة / قطاعي - wholesale / retail
export type Segment = "جملة" | "قطاعي";

export type CustomerNote = { text: string; tags: string[]; updatedAt: string };

export type CustomerRow = {
  id: string; // كود العميل في ERPNext - the ERPNext customer id
  name: string;
  mobile: string | null;
  area: string | null; // المنطقة (Territory أو مدينة العنوان) - territory or address city
  areaKey: string; // المنطقة بعد التوحيد (للتجميع) - normalized area (grouping key), "" = none
  address: string | null; // سطر 1 + سطر 2 (من غير المدينة: هي في المنطقة) - line 1 + line 2 (the city shows as the area)
  addr: { id: string; line1: string; line2?: string; city: string; state: string; phone: string } | null; // العنوان في ERPNext - the ERPNext address
  territory: string | null; // Territory في ERPNext (لو مش عامة) - the ERPNext territory (non-generic)
  gps: { lat: number; lng: number } | null;
  group: string | null; // مجموعة العميل في ERPNext - the ERPNext customer group
  segment: Segment;
  segmentSource: "override" | "details" | "group" | "rule"; // بالإيد / من الداشبورد (تصنيف:) / من المجموعة / من متوسط الفاتورة - by hand / group / average order
  avgPackets: number; // متوسط الباكت في الفاتورة (من الأول) - average packets per invoice (all time)
  isDistributor: boolean; // موزع (customers.distributors) - a distributor
  monthProducts: number[]; // باكتات الشهر لكل منتج (بترتيب products) - this month's packets per product
  type: string | null; // نوع العميل - customer type (from the rep app details, else the group)
  repId: string | null; // المندوب اللي بيخدمه - the rep who serves him
  repFromOverride: boolean;
  // 🔀 اتنقل لخط تاني (مسودة لحد الرفع): الخط اللي كان فيه (id المندوب أو MOVE_*) - moved (a draft until the upload): where he was
  movedFrom?: string;
  reps: string[]; // كل المناديب اللي باعوله آخر repLookbackDays يوم (المتثبت: هو + اللي باعوا بعد التثبيت) - every rep lately (pinned: him + those after the pin)
  newRepAfterPin?: boolean; // متثبت على خط، ومندوب تاني عمل له فاتورة بعد التثبيت - pinned, and another rep invoiced him after the pin
  // كل مندوب باعله (من الأول): فواتير آخر 90 يوم، كل الفواتير، وآخر شرا منه - every rep who ever sold to him
  repHistory: { id: string; invoices90: number; invoicesAll: number; last: string }[];
  created: string | null; // تاريخ إضافته - creation date
  firstDate: string | null; // أول شرا - first purchase
  lastDate: string | null; // آخر شرا - last purchase
  daysSince: number | null;
  month: Totals;
  lastMonth: Totals; // الشهر اللي فات كله - the whole previous month
  lastMonthToDate: Totals; // الشهر اللي فات لحد نفس اليوم (للمقارنة العادلة) - previous month up to the same day
  three: Totals; // آخر 3 شهور (90 يوم) - last 3 months (90 days)
  all: Totals;
  avgOrder: number;
  favorites: string[]; // أكتر المنتجات - top products
  debt: number;
  oldestUnpaid: { date: string; days: number } | null;
  isNew: boolean; // اتعمل الشهر ده واشترى الشهر ده - created this month AND bought this month
  activeMonth: boolean; // اشترى الشهر ده - bought this month
  // نشط (آخر 30 يوم) / مش نشط (31–60) / متوقف (+60 أو عمره ما اشترى) - customers.status
  activity: "active" | "notActive" | "stopped";
  inactive: boolean; // متوقف (activity === "stopped") - stopped
};

// نقل عميل (خانة rep في المسودة / customer_rep_pins): id المندوب، أو عملاء المصنع، أو موزع
// Moving a customer (the draft's rep / customer_rep_pins): a rep id, or the factory customers, or a distributor
export const MOVE_FACTORY = "__factory__";
export const MOVE_DIST = "__dist__";
export const MOVE_MULTI = "__multi__"; // "أكتر من مندوب" (مكان، مش هدف نقل) - "several reps" (a place, never a target)

export type CustomersRep = { id: string; name: string; van: string; color: string };
// خط = مندوب بعربيته، بالترتيب واسم الخط من customers.routes - a route = a rep with his van, order and name from customers.routes
export type CustomersRoute = { repId: string; name: string };

// السلة وعلامة "تمت المراجعة" (Postgres بتاعنا) - the basket and the "reviewed" flag (our Postgres)
export type BasketEntry = { id: string; route: string; reason: string; by: string; at: string };
export type ReviewEntry = { id: string; by: string; at: string };
// ✓ تمام لكل مشكلة (sheet / address / mobile / area / inactive / conflict) - ✓ تمام per problem
export type AckEntry = { id: string; problem: string; by: string; at: string };
// تعديل لسه متسجلش في ERPNext (بيتكتب على طول؛ اللي فشل بيفضل هنا) - an edit not yet written to ERPNext (written at once; a failure stays)
// governorate = المحافظة (Address → State)، rep = المندوب (الداشبورد بس) - rep is dashboard-only
export type DraftFields = { name?: string; mobile?: string; area?: string; address?: string; segment?: "جملة" | "قطاعي"; governorate?: string; rep?: string };
// sheet = الحقول اللي جت من شيتات المناديب - the fields that came from the reps' sheets
// error = آخر كتابة في ERPNext فشلت ليه - why the last ERPNext write failed
export type DraftEntry = { id: string; fields: DraftFields; by: string; at: string; mismatch?: Partial<Record<keyof DraftFields, string>>; sheet?: string[]; error?: string };
// نتيجة الكتابة في ERPNext بعد كل حركة (للرسالة الصغيرة) - the ERPNext write result after each action (for the toast)
export type SyncSummary = { written: number; matched: number; failed: number; pending: number; basket: number; errors: string[] };
// من شيتات المناديب: مختلف عن ERPNext / مش لاقيينه - from the reps' sheets: differs from ERPNext / not found
export type SheetConflict = {
  key: string;
  route: string;
  customerId: string;
  field: "mobile" | "area" | "address" | "governorate";
  sheetValue: string;
  erpValue: string;
  hint: string; // ليه الشيت غالبًا أحسن (ERPNext فيه المحافظة بس...) - why the sheet is probably better
  status: "" | "taken" | "kept";
};
export type SheetMissing = {
  key: string;
  route: string; // "" = عملاء المصنع - factory customers
  name: string;
  mobiles: string[];
  area: string;
  address: string;
  governorate: string;
  rep: string; // اسم المندوب في الشيت - the rep name in the sheet
  first: string;
  last: string;
  reason: "ambiguous" | "notFound";
  candidates: { id: string; name: string }[];
  status: "" | "new" | "dismissed"; // dismissed = «✓ سيبه» (اتلاقى / مش محتاجه) - skipped
};
export type BasketData = {
  enabled: boolean;
  basket: BasketEntry[]; // السلة القديمة بالإيد (مبقتش بتحدد مين في السلة) - the old manual basket (no longer decides membership)
  states?: BasketState[]; // «↩ استرجاع» / «❌ للحذف» - the manual basket marks
  dupOk?: string[]; // 👥 مجموعات أسماء متكررة اتأكد إنها محلات مختلفة - repeated-name groups confirmed as different shops
  dupRows?: { id: string; decision: string }[]; // 👥 قرار لكل عميل: distinct / review / main - a per-customer decision
  reviewed: ReviewEntry[];
  acks?: AckEntry[];
  drafts?: DraftEntry[];
  sheet?: { conflicts: SheetConflict[]; missing: SheetMissing[] };
  // 🗑️ محذوف من المندوب (شاله من تطبيقه؛ لسه في ERPNext) - removed by the rep (from his app; still in ERPNext)
  repRemoved?: { id: string; rep: string; reason: string; by: string; at: string }[];
};

// 📦 بيع الشهر بالمصدر (نفس تعريف lib/sales.ts): كل مندوب بعربيته، والمصنع = أي بيع تاني. كل العملاء، حتى اللي في السلة
// The month's sales by source (the lib/sales.ts definition): each rep by his van; the factory = every other sale. Every customer, basket included
export type SaleSource = string; // id المندوب، أو distributors / factory / other - a rep id, or distributors / factory / other
export type MonthSales = {
  total: number;
  lastTotal: number; // الشهر اللي فات كله - all of last month
  reps: number;
  factory: { total: number; distributors: number; factory: number; other: number };
  bySource: Record<SaleSource, { packets: number; customers: Record<string, Totals> }>;
};

export type CustomersData = {
  today: string;
  month: string;
  inactiveDays: number; // = customers.status.activeDays (حد "نشط") - the "active" limit
  stoppedDays: number; // = customers.status.stoppedDays (حد "متوقف") - the "stopped" limit
  reps: CustomersRep[];
  routes: CustomersRoute[];
  tags: string[];
  products: string[]; // أسامي المنتجات (ربع / نص / كيلو...) - product labels
  segmentMinAvgPackets: number;
  erpCustomerBase: string;
  territories: string[]; // المناطق (Territory) الموجودة في ERPNext - the existing ERPNext territories // رابط العميل في ERPNext من غير الكود (لزرار ✏️ تعديل) - the ERPNext customer link prefix
  customers: CustomerRow[];
  monthSales: MonthSales;
  notes: Record<string, CustomerNote>;
  notesEnabled: boolean;
  updatedAt: string;
};

export type CustomerInvoice = {
  name: string;
  date: string;
  time: string | null;
  packets: number;
  sacks?: number; // 🛍️ شكاير فحم من المصنع - the factory's charcoal sacks
  amount: number;
  paid: number;
  outstanding: number;
  isReturn: boolean;
  repId: string | null;
  url: string;
  // 💳 الدفع على أجزاء (كل Mode of Payment ومبلغه) - the payment parts (each Mode of Payment and its amount)
  parts?: { mode: string; amount: number }[];
};

export type CustomerPayment = { name: string; date: string; amount: number; mode: string | null; kind: "in" | "out"; url: string;
  receipt?: string; rep?: string; // 💵 من التطبيق: رقم الإيصال والمندوب - from the app: the receipt number and the rep
  gone?: boolean; // ⚠️ دفعته اتلغت / اتمسحت في ERPNext من غير بديل: مش مخصوم - its payment left ERPNext with no replacement: not deducted
};

export type CustomerDetails = {
  id: string;
  months: { month: string; packets: number; amount: number }[]; // آخر 12 شهر - last 12 months
  products: { label: string; packets: number }[];
  invoices: CustomerInvoice[];
  payments: CustomerPayment[] | null; // null = ERPNext مردش - ERPNext failed
  aging: { label: string; amount: number; invoices: number }[];
  unlinkedCredit: number; // اتخصم من الفواتير اللي لسه مفتوحة - taken off the invoices still open
  noInvoice: number; // عليه من غير فاتورة (قيد / رد فلوس) - owed with no invoice (a journal / a refund)
  erpUrl: string;
};
