// أنواع تطبيق المناديب (/rep) - المتصفح والسيرفر - rep app types (browser + server)

export type RepProductGroup = "packets" | "cartons" | "sacks";

import type { SaleUnit } from "./retail";
export interface RepSellUnit { unit: SaleUnit | null; label: string; factor: number; rate: number | null; problem: string | null }
export interface RepProduct {
  code: string; // item_code في ERPNext
  name: string; // "ربع كيلو" / "ربع كيلو كامل" / "شكاير برتقال ناعم"
  group: RepProductGroup;
  image: string | null; // من /public/products (زي صفحة المخازن) - from /public/products (like the stock page)
  rate: number | null; // سعر قايمة ERPNext (أسعار config بتغلبه من يوم سريانها، lib/price-book.ts)، null = مفيش سعر (مينفعش يتباع) - the price list rate; null = no price
  stock: number; // رصيد عربية المندوب - the rep's van stock
  uom: string;
  packets?: number; // كام باكت في الوحدة (كرتونة = 10 مثلا) - packets per unit (e.g. a carton = 10)
  section?: number; // رقم القسم في options.sections - the index in options.sections
  // false = الكود مش موجود في ERPNext (أو موقوف) أو مالوش سعر: بيظهر رمادي "مش متسجل في السيستم" ومينفعش يتضاف
  // false = the code isn't in ERPNext (or is disabled) or has no price: greyed "مش متسجل في السيستم", can't be added
  registered?: boolean;
  // 🛍️ شكاير المصنع: رصيد كل مخزن، وسعر بيتكتب (مفيش سعر للشيكارة في القايمة)، وسعر مقفول - the factory's sacks: stock per warehouse,
  // a price to type (no per-sack list price), a locked price
  stocks?: Record<string, number>;
  askPrice?: boolean;
  fixedPrice?: boolean;
  // 🏪 قطاعي: الصنف بيتباع بالكيس كمان (per = كام كيس في الباكت، problem = ليه مينفعش) - retail: also sold by the bag (per = bags in a packet; problem = why it can't be)
  bag?: { per: number; rate: number | null; problem: string | null };
  // ⚖️ شكاير وخشب القطاعي: وحدات البيع. factor = كام وحدة رصيد في الوحدة دي - retail sacks and wood: the selling units; factor = stock units in one
  units?: RepSellUnit[];
  single?: boolean; // 🏪 كيس قطاعي: صنف لوحده بيتباع بالكيس - a retail bag: an item of its own, sold by the bag
  erpName?: string; // اسمه في ERPNext لو غير اللي على الشاشة - its ERPNext name when the shown one differs
  icon?: string; // أيقونة مكان الصورة لو مش موجودة (نفس /prices) - the icon in the photo's place when it's missing (as /prices)
}

export interface RepCustomer {
  id: string; // name في ERPNext
  name: string; // customer_name
  phone: string | null;
  area?: string | null; // المنطقة (Territory أو مدينة العنوان) - the area (territory or address city)
  address?: string | null; // العنوان مكتوب سطر واحد - the address on one line
  own?: boolean; // 🏭 من عملاء المصنع (أو موزع) مش من خط مندوب - a factory customer (or a distributor), not on a rep's route
  distributor?: boolean; // 🏭 في قايمة المصنع: موزع (customers.distributors / مجموعة "موزع") - in the factory list: a distributor
}

// عميل جديد من التطبيق - a new customer from the app
export interface RepNewCustomer {
  name: string;
  phone: string; // فاضي = من غير - empty = none
  area: string; // المنطقة / المدينة
  address: string; // العنوان بالتفصيل
  type: string; // "جملة" / "قطاعي" (Customer Group)
  // 📍 إجباري، من GPS الموبايل بس. ageMs = عمر النقطة وقت الحفظ - required, from the phone GPS only; ageMs = the fix's age when saving
  gps?: { lat: number; lng: number; accuracy: number; ageMs: number } | null; // 🏭 المصنع: اختياري - optional for the factory
}

export interface RepInfo {
  id: string;
  name: string;
  van: string;
  color?: string; // لون الخط (حلقة الصورة) - the route color (the photo ring)
  route?: string | null; // "خط 2"
  // 🏭 المصنع (بيع مباشر): من غير عربية ولا تحميل ولا تارجت، وكل العملاء - the factory: no van, loads or target; all customers
  factory?: boolean;
  subtitle?: string; // "بيع مباشر من المصنع"
  // حدود الخصم للمندوب ده، وmanagerApproval = فيه MANAGER_PIN (المدير يوافق على أكبر من الحد)
  // This rep's discount limits; managerApproval = MANAGER_PIN is set (the manager may approve above the limit)
  discount: { enabled: boolean; maxPercent: number; maxAmount: number; reasons: string[]; managerApproval: boolean };
}

// طريقة دفع: كاش (خزنة المندوب) / فودافون كاش (محفظة) / انستاباي (حساب) - a payment method
export type RepPayMethod = "cash" | "vodafone" | "instapay";
// ⏳ تحويل آجل: جزء هيتحول بعدين — مش مدفوع في ERPNext (باقي على الفاتورة) ومتسجل كتحويل مستني
// A transfer arriving later: not paid in ERPNext (outstanding) and tracked as a pending transfer
export type RepPartMethod = RepPayMethod | "transfer";

// محفظة أو حساب ممكن الفلوس تدخله. problem = ليه مينفعش (مفيش Mode of Payment أو حساب افتراضي)
// A wallet / account the money can go to. problem = why it can't be used (no Mode of Payment or default account)
export interface RepPayTarget {
  id: string; // رقم الحساب (أو "rep" لخزنة المندوب) - the account number (or "rep" for the rep's cash box)
  label: string; // "كاش كريم عوض" / "انستاباي الحاج أشرف — الأساسية"
  numbers?: string[]; // أرقام فودافون كاش (wallets.accounts[].vodafoneNumbers) - the Vodafone Cash numbers
  mode: string | null; // Mode of Payment
  account: string | null; // الحساب الافتراضي للشركة - the company default account
  problem: string | null;
  opensOn?: string; // 🔒 مقفولة لحد اليوم ده (lib/wallet-lock) - locked until this day
}

// جزء من الدفع (الفاتورة ممكن تتدفع على كذا جزء: كاش + فودافون كاش + انستاباي، والباقي آجل)
// One part of the payment (an invoice can be paid in parts: cash + Vodafone Cash + InstaPay, the rest on credit)
export interface RepPayPart {
  method: RepPartMethod;
  target?: string | null; // المحفظة / الحساب (فودافون كاش / انستاباي) - the wallet / account
  amount: number;
  ref?: string | null; // رقم العملية (اختياري) - the transaction number (optional)
}
// جزء على الفاتورة المطبوعة - a part on the printed receipt
export interface RepReceiptPayment {
  text: string; // "فودافون كاش — محفظة 1 · رقم 123"
  amount: number;
  numbers?: string[]; // أرقام فودافون كاش للمحفظة دي - this wallet's Vodafone Cash numbers
  failed?: boolean; // اتسجلت الفاتورة والجزء ده لأ - the invoice saved but not this part
}

export interface RepPayTargets {
  cash: RepPayTarget;
  vodafone: RepPayTarget[];
  instapay: RepPayTarget[];
}

export interface RepOptions {
  rep: RepInfo;
  payTargets: RepPayTargets;
  today: string;
  products: RepProduct[];
  sections?: string[]; // عناوين أقسام الأصناف (من prices.sections) - the product section titles
  // 🛍️ المصنع بس: أصناف الشكاير ومخازنها - the factory only: the sack items and their warehouses
  sacks?: { products: RepProduct[]; warehouses: { id: string; label: string }[]; quickQty: number[] };
  // 🏪 المصنع بس: مصدر القطاعي بمخزنه وأسعاره. problem = لسه متعملش في ERPNext / مش متاح - the factory only: the retail source with its own stock and
  // prices; problem = not created in ERPNext yet / unavailable
  retail?: { problem: string | null; products: RepProduct[]; sacks: RepProduct[] };
  sectionNotes?: (string | null)[]; // كلام صغير بعد كل عنوان (prices.sections[].note) - small text after each title
  customers: RepCustomer[];
  recent: string[]; // عملاء المندوب الأخيرين (ids، الأحدث الأول) - the rep's recent customers (newest first)
  areas: string[]; // مناطق عملاء خط المندوب (الأكتر الأول) - his route customers' areas (most first)
  allAreas?: string[]; // كل المناطق (Territories في ERPNext) - every area (the ERPNext Territories)
  customerTypes: string[]; // "جملة" / "قطاعي"
  quickQty: number[];
  companyName: string;
  thanks: string;
  loadedAt: string;
  priceVersions?: import("./price-book").PriceVersion[]; // 💲 نسخ الأسعار من صفحة الإدارة - price versions from the control page
}

export interface RepInvoiceRequest {
  uuid: string; // مفتاح الفاتورة من الموبايل: الإعادة (الطابور) مش بتعمل نسختين - the phone's key: a retry never duplicates
  customer: string;
  items: { code: string; qty: number; rate?: number; unit?: SaleUnit; sacks?: number }[]; // ⚖️ sacks = عدد الشكاير في سطر بالوزن - the sack count of a by-weight line. rate = سعر اتكتب بإيد المصنع للشكاير بس، unit = بالكيس (قطاعي) - a price typed by the factory, sacks only; unit = by the bag (retail)
  source?: "retail" | "main"; // 🏪 مصدر البيع (من غيره = الرئيسي) - the sale's source (none = main)
  kind?: RepSaleKind; // 🏭 المصنع: شكاير / باكتات - the factory: sacks / packets
  warehouse?: string | null; // 🛍️ مخزن الشكاير - the sack warehouse
  paid: number;
  payMethod?: RepPayMethod; // لو paid > 0 - when paid > 0
  payTarget?: string | null; // id المحفظة / الحساب (فودافون كاش / انستاباي) - the wallet / account id
  payRef?: string | null; // رقم العملية (اختياري) - the transaction number (optional)
  payments?: RepPayPart[]; // الدفع على كذا جزء (لو موجود بيغلب paid / payMethod) - split payment (wins over paid / payMethod)
  discount: number; // الخصم بالجنيه (للمراجعة، السيرفر بيحسبه تاني) - the discount in EGP (the server recomputes it)
  discountMode?: "amount" | "percent";
  discountValue?: number; // الرقم اللي اتكتب (جنيه أو %) - the typed value (EGP or %)
  discountReason?: string | null;
  managerPin?: string | null; // موافقة المدير على خصم أكبر من الحد - the manager's approval above the limit
  confirmDuplicate?: boolean;
  createdAt: string; // ISO، وقت ما اتعملت على الموبايل - when it was made on the phone
  total?: number; // الإجمالي اللي المندوب شافه: للمقارنة بس، السيرفر بيحسبه من الأول - the total the rep saw: only compared; the server works it out itself
  queued?: boolean; // من طابور الموبايل (اتعملت من غير نت) - from the phone's queue (made offline)
  // ➕ إضافة على فاتورة متسجلة (فاتورة جديدة صغيرة مربوطة بيها، نفس اليوم ونفس العميل) - an add-on to a saved invoice
  addTo?: string | null;
}

// 🏭 نوع فاتورة المصنع - the factory invoice's kind
export type RepSaleKind = "sacks" | "packets";

export interface RepReceiptItem {
  name: string;
  qty: number;
  rate: number;
  amount: number;
  sacks?: number; // ⚖️ سطر بالوزن: عدد الشكاير (qty = الكيلو، rate = سعر الكيلو) - a by-weight line: the sacks (qty = kilos, rate = the kilo price)
  unit?: string; // 🏪 قطاعي: "باكت" / "كيس" / "شيكارة" - the retail line's unit
}

// الفاتورة للطباعة - the receipt to print
export interface RepReceipt {
  name: string; // رقم الفاتورة (أو "مؤقتة-…") - the invoice number (or a temporary one)
  temporary: boolean; // لسه في الطابور على الموبايل - still queued on the phone
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  repName: string;
  van: string;
  factory?: boolean; // 🏭 بيع مباشر من المصنع: الطباعة بتكتب "المصنع" مكان المندوب والعربية - prints "المصنع" instead of rep / van
  customerName: string;
  customerAddress?: string | null; // العنوان على الفاتورة - the address on the receipt
  items: RepReceiptItem[];
  subtotal: number;
  discount: number;
  discountReason?: string | null;
  total: number;
  paid: number;
  remaining: number;
  paymentMethod?: string | null; // "فودافون كاش — كاش كريم عوض · رقم 123" على الفاتورة - printed on the receipt
  paymentNumbers?: string[]; // أرقام فودافون كاش للمحفظة (سطر لوحده تحت الطريقة) - the wallet's numbers (own line)
  payments?: RepReceiptPayment[]; // كل جزء من الدفع لوحده - every payment part on its own line
  transfer?: number; // ⏳ تحويل آجل (من الباقي): بيتطبع لوحده غير الآجل - the later transfer (part of the remaining), printed apart
  pendingPay?: number; // ⏳ دفعة مستنية (ERPNext كان مشغول، بتتعاد لوحدها) — مش آجل - a pending payment (retried by itself) — not credit
  previousBalance: number | null; // رصيد العميل قبل الفاتورة - before this invoice
  newBalance: number | null; // بعدها - after it
  balanceNote?: string; // "رصيد العميل الحالي" وقت إعادة الطباعة - on a reprint
  companyName: string;
  thanks: string;
  cancelled?: boolean;
  copy?: boolean; // 🖨️ إعادة طباعة: "نسخة" على الفاتورة - a reprint: marked "نسخة"
  paymentError?: string | null; // الفاتورة اتسجلت والدفعة لأ - the invoice saved but the payment didn't
  // 💵 إيصال تحصيل (من غير أصناف): total = المبلغ، والرصيد قبل ← بعد - a collection receipt (no items): total = the amount
  kind?: "invoice" | "collection";
  note?: string | null; // ملاحظة التحصيل - the collection's note
  addTo?: string | null; // ➕ "إضافة على فاتورة <الأصلية>" - an add-on to this original invoice
  edited?: boolean; // ✏️ معدّلة: الأرقام بعد التعديلات - edited: the numbers after the edits
  saleKind?: RepSaleKind; // 🏭 المصنع: فاتورة شكاير / باكتات - the factory: a sacks / packets invoice
  source?: "retail" | "main"; // 🏭 المصنع: من القطاعي ولا الرئيسي - the factory: from the retail or the main warehouse
  customerPhone?: string | null;
  settlementDiscount?: number; // 🏷️ خصم تسوية على إيصال التحصيل - a settlement discount on the collection receipt
}

// 💵 تحصيل من الموبايل: مديونية عميل من خطه، من غير فاتورة - a collection from the phone: a route customer's debt, no sale
export interface RepCollectionRequest {
  uuid: string; // مفتاح الموبايل: الإعادة عمرها ما بتعمل تحصيلين - the phone's key: a retry never makes two
  customer: string;
  amount: number; // اللي المندوب شافه (للمقارنة مع مجموع الأجزاء) - what the rep saw (checked against the parts)
  payments: RepPayPart[]; // نقدي / فودافون كاش / انستاباي (فلوس دخلت بس) - cash / Vodafone Cash / InstaPay (money received only)
  note?: string | null;
  discount?: number; // 🏷️ خصم تسوية (اختياري): التحصيل + الخصم مش أكتر من المديونية - optional; collection + discount ≤ the debt
}

// 💵 تحصيل في "فواتيري النهارده" / لوحة الداشبورد - a collection in today's list / the dashboard sheet
export interface RepCollectionRow {
  id: number;
  receiptNo: string;
  date: string; // YYYY-MM-DD (القاهرة)
  entered?: string; // اليوم اللي اتسجل فيه فعلا (لو اتنقل بيبقى غير date) - the real entry day (differs from date when moved)
  time: string; // HH:mm
  repId: string;
  repName: string;
  customer: string;
  customerName: string;
  amount: number; // اللي اتسجل (عليه Payment Entry) - what was recorded (has a Payment Entry)
  posted: number;
  failed: number; // متسجلش - not recorded
  gone?: number; // ⚠️ مبلغ دفعته ملغية / ممسوحة في ERPNext من غير بديل (مش داخل في amount) - payments cancelled / deleted in ERPNext with no replacement (not in amount)
  // index = رقم الجزء في التحصيل (للتعديل)، via = جه من تعديل، reduced = اتشال منه بقيد - the part index (for edits), from an edit, lowered by a JE
  parts: { method: string; label: string; amount: number; state: "posted" | "failed" | "pending"; pe: string | null; peUrl?: string | null; account?: string | null; index?: number; target?: string | null; via?: string; reduced?: number; gone?: "cancelled" | "deleted"; was?: number }[];
  status: "posted" | "partial" | "failed" | "posting";
  note: string;
  area?: string; // 📍 منطقة العميل - the customer's area
  discount?: number; // 🏷️ خصم التسوية اللي اتعمل - the settlement discount done
  discountFailed?: number; // 🏷️ خصم اتطلب وما اتسجلش - asked for but not recorded
  before?: number | null; // المديونية قبل - the debt before
  after?: number | null; // المديونية بعد (بعد التحصيل والخصم) - after (after the collection and the discount)
  edits?: { id: number; kind: string; summary: string; by: string; byRole: string; at: string; status: string; error: string | null; docs: { doctype: string; name: string; url: string | null }[] }[];
}

export interface RepTodayInvoice {
  name: string;
  time: string;
  customerName: string;
  total: number;
  paid: number;
  remaining: number;
  cancelled: boolean;
  cancelRequested: boolean;
}

// 🔎 فواتير قديمة للمندوب (بالتاريخ / العميل / رقم الفاتورة) - the rep's older invoices
export interface RepInvoiceHit extends RepTodayInvoice {
  date: string;
}

// فاتورة في "فواتيري النهارده" / "فواتير الشهر": الباكتات وتقسيم الدفع وطلبات الإلغاء / التعديل
// An invoice in today's / this month's list: packets, the payment split and cancel / edit requests
export interface RepInvoiceRow extends RepInvoiceHit {
  packets: number;
  // طلب الإلغاء (من قاعدة بياناتنا): مستني / اتلغت / اترفض - the cancel request (from our database)
  cancelStatus: "pending" | "approved" | "rejected" | null;
  canDelete?: boolean; // 🗑️ المندوب يقدر يحذفها لوحده دلوقتي - the rep may delete it now, no approval
  payments: { text: string; amount: number }[];
  boxCash?: number; // 💼 نقدي يوم الفاتورة في خزنة المصنع - the invoice day's cash in the factory's box
  transfer?: number; // ⏳ تحويل آجل لسه موصلش (من الباقي) - a later transfer not yet confirmed (part of the remaining)
  pendingPay?: number; // ⏳ دفعة مستنية (من الباقي، مش آجل) — زرار 🔄 إعادة تسجيل الدفعة - a pending payment (part of the remaining, not credit)
  editRequested: boolean;
  customer?: string; // id العميل في ERPNext - the ERPNext customer id
  addOnOf?: string | null; // ➕ إضافة على الفاتورة دي (بتظهر تحتها) - an add-on to this invoice (shown under it)
  edited?: boolean; // ✏️ معدّلة (خصم / مرتجع / طريقة دفع / آجل) - edited
  saleKind?: RepSaleKind; // 🏭 المصنع بس - the factory only
  sacks?: number; // 🛍️ عدد الشكاير - the sack count
  source?: "retail" | "main"; // 🏪 المصنع بس - the factory only
  bags?: number; // الأكياس (قطاعي) - bags sold (retail)
  kg?: number; // ⚖️ اللي اتباع بالكيلو والطن، بالكيلو - sold by kilo / ton, in kilos
  wa?: import("./factory-wa-types").InvoiceWa; // 📲 المصنع بس: اتبعتت على الواتساب؟ - the factory only: sent on WhatsApp?
  by?: SaleBy; // 🏭 مين عملها ومنين - the factory: who made it and where
}
export interface SaleBy { manual: boolean; who: string | null } // manual = من ERPNext بإيده، مش من تطبيق - manual = made by hand in ERPNext, not by an app
// 🏪 حركة على مخزن القطاعي غير البيع: تعبئة / تحويل / جرد، أو تحصيل اتعمل من ERPNext على فاتورة منه - a retail warehouse operation other than a sale:
// filling / transfer / count, or a payment made in ERPNext on one of its invoices
export interface FactoryMove {
  doctype: "Stock Entry" | "Stock Reconciliation" | "Payment Entry";
  name: string;
  url: string;
  time: string;
  title: string;
  dir: "in" | "out" | "count" | "money";
  detail: string;
  lines: { name: string; qty: number; uom: string }[];
  amount: number | null;
  cancelled: boolean;
  by: SaleBy;
}
export type FactorySide = { invoices: number; total: number; packets: number; bags: number; sacks: number; money?: { sacks: number; packets: number; cash: number; wallets: number; credit: number } }; // money = لملخص الصندوق في تطبيق المصنع - for the box's summary in the factory app
// 🏭 يوم المصنع: الملخص + كل العمليات (فواتير وتحصيلات) - the factory's day: the summary + every operation (invoices and collections)
export interface FactoryDay {
  day: string;
  today: string;
  invoices: RepInvoiceRow[];
  collections: RepCollectionRow[];
  moves?: FactoryMove[];
  movesOk?: boolean; // false = حركات القطاعي ما اتقرتش - the retail movements couldn't be read
  box?: { balance: number } | null; // 💼 رصيد خزنة المصنع دلوقتي، null = مش متاح - the factory box's balance now, null = unavailable
  collectionsOk: boolean; // false = التحصيلات مش متاحة دلوقتي - the collections couldn't be read
  summary: { invoices: number; sacks: number; packets: number; total: number; sacksTotal: number; packetsTotal: number; cash: number; wallets: number; credit: number; collected: number; collections: number; bags: number; retail: FactorySide; main: FactorySide };
}
export type RepListTotals = { count: number; packets: number; total: number; paid: number; remaining: number };

export interface RepToday {
  invoices: RepInvoiceRow[];
  totals: RepListTotals;
}

export interface RepMonthInvoices {
  month: string; // YYYY-MM
  invoices: RepInvoiceRow[];
  totals: RepListTotals;
  // 💵 كل يوم فيه تحصيل (حتى من غير بيع) + إجمالي الشهر - every day with collections (even with no sale) + the month's total
  activity?: Record<string, { collections?: { amount: number; count: number } }>;
  activityTotals?: { collections: { amount: number; count: number } };
}

// 👤 بروفايلي: بيانات المندوب بس (من غير مرتبات) - My profile: only this rep's data (no salary)
export interface RepProfileDay {
  date: string;
  packets: number;
}
export interface RepProfileCalendarDay {
  date: string;
  status: "present" | "absent" | "off" | "holiday" | "leave" | "future" | "none";
  half?: boolean;
  fridayWork?: boolean;
}
// 🕘 آخر عملياته: الفواتير والتحصيلات مع بعض، الأحدث الأول - his last operations: invoices and collections together, newest first
export interface RepProfileOp { kind: "invoice" | "return" | "collection"; id: string; date: string; time: string; customer: string; amount: number; gone?: boolean }
export interface RepProfile {
  ops?: RepProfileOp[] | null;
  // 💰 العمولة (المندوب نفسه بس، مش المصنع) - the commission (this rep only, never the factory)
  commission?: import("./commission").Commission | null;
  rep: { id: string; name: string; van: string; route: string | null; color: string; factory?: boolean; subtitle?: string };
  // 🏭 المصنع: مبيعات النهارده (الشهر الحالي بس) - the factory: today's sales (current month only)
  today?: { packets: number; amount: number; invoices: number } | null;
  month: string;
  currentMonth: string;
  months: string[]; // الأحدث الأول - newest first
  sales: {
    packets: number;
    amount: number;
    target: number;
    remaining: number;
    sellingDays: number;
    avgPerDay: number;
    bestDay: RepProfileDay | null;
    days: []; // فاضية دايما (موبايلات لسه على النسخة القديمة) - always empty (phones still on the old page)
    products: { label: string; packets: number }[];
    invoices: number;
  } | null; // null = ERPNext مردش - ERPNext failed
  customers: {
    total: number;
    bought: number;
    new: number;
    stopped: number;
    stoppedDays: number;
  } | null;
  debt: { amount: number; customers: number; top: { id?: string; name: string; amount: number }[] } | null;
  attendance: {
    present: number;
    absent: number;
    absentDates: string[];
    fridays: number;
    todayFirstPunch: string | null;
    calendar: RepProfileCalendarDay[];
  } | null;
  collections: {
    cash: number;
    vodafone: number;
    instapay: number;
    other: number;
    total: number;
    payments: number;
  } | null;
  // ترتيب المناديب بالباكت في الشهر (مركز واسم وصورة بس، من غير أي أرقام). null = مفيش بيع لسه / مش متاح
  // The reps' order by packets this month (position, name, photo only, never numbers). null = no sales yet / unavailable
  leaderboard?: RepProfileLeader[] | null;
}

export interface RepProfileLeader {
  position: number; // التعادل = نفس المركز - ties share a position
  repName: string;
  photo: string;
  isMe: boolean;
}

// 👥 عملائي بالتفاصيل (قراية بس) - my customers in detail (read only)
export interface RepCustomerInfo extends RepCustomer {
  governorate: string | null;
  debt: number; // رصيد العميل (موجب = عليه) - the customer's balance (positive = owes)
  lastDate: string | null; // آخر شرا - last purchase
  daysSince: number | null;
  monthPackets: number;
  monthAmount: number;
  activeMonth: boolean; // اشترى الشهر ده - bought this month
  isNew: boolean; // جديد الشهر ده - new this month
  activity: "active" | "notActive" | "stopped"; // نفس قاعدة صفحة العملاء - the customers page's rule
  lastAmount?: number | null; // مبلغ آخر فاتورة - the last invoice's amount
  createdMonth?: boolean; // اتضاف في الشهر المختار (رقم «جداد الشهر») - added in the picked month (the «جداد الشهر» number)
  vanDebt?: number; // المفتوح من فواتير عربيته (رقم «المديونية») - open on his van's invoices (the «المديونية» number)
  offRoute?: boolean; // عليه فلوس لعربيته بس مش على خطه: عرض بس - owes his van but isn't on his route: view only
}
export interface RepCustomerList {
  customers: RepCustomerInfo[];
  activeDays: number;
  stoppedDays: number;
  month: string;
  owing?: RepCustomerInfo[]; // عملاء «المديونية» في البروفايل (?month=) - the profile's debt customers
  live: boolean; // المديونية من الحسابات دلوقتي (مش من الكاش) - the debt is the live ledger balance
  loadedAt: string;
}
export interface RepCustomerSheet {
  gps: { lat: number; lng: number } | null; // لوكيشنه المتسجل - his saved location
  newStatus: { status: "pending" | "approved" | "rejected"; reason: string } | null; // 🆕 لو اتسجل من التطبيق - when created from the app
  id: string;
  balance: number;
  months: { month: string; packets: number; amount: number }[]; // الشهر ده الأول + آخر 3 - this month first + the last 3
  invoices: { name: string; date: string; packets: number; sacks?: number; amount: number; paid: number; remaining: number; isReturn: boolean }[];
  lastCollection: { date: string; amount: number; mode: string | null } | null | undefined; // undefined = مقدرناش نجيبه - couldn't load
  created: string | null;
  firstDate: string | null;
  customer: RepCustomerInfo;
  canRemove?: boolean; // 🚫 شيله من الخط (المصنع لأ) - remove from the route (never the factory)
  canEdit: boolean; // على خطه ومش المصنع - on his route, not the factory
  payments: { date: string; amount: number; mode: string | null; kind: "in" | "out"; gone?: boolean }[] | null; // null = مقدرناش نجيبها - couldn't load
  pendingRemoval: { at: string; reason: string; debt: number } | null; // طلب شيل مستني الإدارة - a removal request waiting
}
