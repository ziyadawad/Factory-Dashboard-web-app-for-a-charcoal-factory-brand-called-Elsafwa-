import type { ManualMark } from "./attendance-marks";
export type KilnStatus = "working" | "maintenance" | "stopped";

// حالة الشخص النهارده - a person's status today
export type PersonStatus = "present" | "absent" | "leave";

export interface AttendancePerson {
  id?: string; // Employee ID (بيفتح ملفه - opens the profile)
  name: string; // أول اسمين من employee_name - first two words of employee_name
  status: PersonStatus;
  half?: true; // ⏰ نص يوم اتسجل يدوي - a half day set by hand
  quarter?: true; // 🕐 حاضر وعليه خصم ربع يوم - present with a quarter-day deduction
  manual?: ManualMark; // ✏️ اتعدّل يدوي (مش من البصمة) - changed by hand, not from the fingerprint
}

// قسم حضور: total = كل اللي فيه، leave = إجازة (مش داخلين في النسبة)
// An attendance section: total = everyone in it, leave = on leave (left out of the percentage)
export interface AttendanceGroup {
  label: string;
  total: number;
  present: number;
  leave: number;
  people: AttendancePerson[]; // الحاضرين الأول - present first
}

// مصنع الإنتاج: 3 مجموعات - production factory with 3 sub-groups (its totals = their sum)
export interface ProductionFactory extends Omit<AttendanceGroup, "people"> {
  groups: {
    production: AttendanceGroup; // عمال إنتاج
    workshop: AttendanceGroup; // ورشة
    operators: AttendanceGroup; // أوبريتر
  };
}

// حضور عمال: مصنع إنتاج + تعبئة + يومية (السواقين والمناديب والغفر برّه)
// Workers attendance: factory + packing + daily (drivers, reps and guards are separate)
export interface WorkersAttendance {
  productionFactory: ProductionFactory;
  packing: AttendanceGroup;
  daily: AttendanceGroup;
  present: number;
  total: number;
}

// كل كروت الحضور - every attendance card
export interface Attendance {
  management: AttendanceGroup;
  workers: WorkersAttendance;
  drivers: AttendanceGroup;
  reps: AttendanceGroup;
  guards: AttendanceGroup;
  outside: AttendanceGroup; // خارج البصمة - not on the biometric
}

// نوع واحد جوه الكارت (عادي/كامل، ناعم/خشن/مكمورة...) - one type inside a stock card
// low when minimumThreshold > 0 and quantity <= minimumThreshold
export interface StockVariant {
  label: string; // المفتاح في الكونفج - the config key
  title?: string; // الاسم على الشاشة (لو مختلف عن label) - the name on screen, when it differs from label
  quantity: number; // للشكاير = المخزن الرئيسي بس - for sacks: MAIN warehouses only
  minimumThreshold: number;
}

// منتج معبأ - packaged product; its total = sum of variants (calculated in the UI)
export interface PackagedProduct {
  id: string;
  name: string; // المفتاح في الكونفج - the config key
  title?: string; // اسم الكارت على الشاشة - the card name on screen
  unit: string;
  image?: string;
  variants: StockVariant[];
  minimumThreshold: number; // الحد الأدنى للإجمالي (من config/stock-min.ts) - minimum for the card total
}

export interface WoodSubType {
  name: string;
  quantity: number;
  minimumThreshold: number;
}

// نوع خشب: رقم واحد أو أنواع فرعية - a wood type has either one quantity or subTypes
// (with subTypes, its quantity = their sum, calculated in the UI)
export interface WoodType {
  id: string;
  name: string;
  quantity?: number;
  minimumThreshold?: number;
  subTypes?: WoodSubType[];
}

export interface Wood {
  unit: string;
  types: WoodType[];
}

// الشكاير - sack card; its total = sum of variants (calculated in the UI)
export interface SackItem {
  id: string;
  name: string;
  unit: string;
  icon?: string;
  variants: StockVariant[];
  minimumThreshold: number; // الحد الأدنى للإجمالي (من config/stock-min.ts) - minimum for the card total
}

// مادة تعبئة (أكياس تعبئة، رولات، أكياس، بكر لاصق...) - packaging material, one quantity each
export interface PackagingItem {
  id: string;
  name: string; // المفتاح في الكونفج - the config key
  title?: string; // الاسم على الشاشة - the name on screen
  unit: string;
  quantity: number;
  minimumThreshold: number;
  icon?: string; // "plastic" | "roll" | "bag" | "tape"
}

// المواد الخام: الأخشاب ومواد التعبئة - raw materials: wood + packaging materials
export interface RawMaterials {
  wood: Wood;
  packaging: PackagingItem[];
}

// مخزن القطاعي (كارت في قسم الشكاير): كل الأصناف اللي في stock.retailWarehouses
// The retail warehouse card (in the sacks section): every item in stock.retailWarehouses
// مخزن القطاعي بيشيل أي صنف، فمفيش إجمالي واحد: باكتات (المعبأ بالباكت) وشكاير لوحدهم
// The retail warehouse holds any item, so there's no single total: packets (packaged, in packets) and sacks apart
export type RetailKind = "packaged" | "sacks" | "other";
export interface RetailStock {
  packets: number; // المنتجات المعبأة بالباكت (sales.packetsPerUnit) - packaged products in packets
  sacks: number; // الشكاير - sacks
  // اللي رصيده مش صفر، الأكبر الأول (qty بوحدة ERPNext، unit مختصرة) - non-zero, largest first (ERPNext unit, shortened)
  items: { itemCode: string; name: string; qty: number; unit: string; kind: RetailKind }[];
}

export interface Stock {
  packaged: PackagedProduct[];
  sacks: SackItem[];
  retail: RetailStock | null; // null = مفيش مخزن قطاعي في الكونفج أو ERPNext عمره ما رد - none configured or never loaded
  rawMaterials: RawMaterials;
}

export interface Kiln {
  id: string;
  name: string;
  status: KilnStatus;
}

export interface Kilns {
  working: number;
  maintenance: number;
  stopped: number;
  total: number;
  kilns: Kiln[];
}

// تغيير اليوم = incomingToday - outgoingToday (calculated in the UI)
export interface Treasury {
  balance: number;
  incomingToday: number; // وارد اليوم
  outgoingToday: number; // منصرف اليوم
}

// حركة واحدة على حساب (الخزنة أو محفظة) - one movement on an account (treasury or a wallet), a GL Entry
export interface AccountMove {
  id: string; // GL Entry name
  postingDate: string; // YYYY-MM-DD
  creation: string; // "YYYY-MM-DD HH:MM" بتوقيت ERPNext (مصر) - ERPNext time (Cairo)
  createdAt: number; // epoch ms
  lateDays: number; // أيام بين التاريخ والتسجيل الفعلي - days between posting date and the real entry
  debit: number; // وارد
  credit: number; // منصرف
  balanceAfter: number; // الرصيد بعد الحركة
  party: string; // الطرف (party أو against)
  remarks: string;
  voucherType: string;
  voucherNo: string;
  owner: string; // اسم اللي سجّلها - full name of who entered it
  out: MoveOut | null; // المنصرف: لمين وليه - an outgoing move: for whom and why
  // سلفة / قرض (صرف أو سداد) للموظف ده - an advance / loan (payout or repayment) of this employee
  advance: { employee: string | null; name: string } | null;
  // فلوس صدقات: المستند فيه سطر على حساب الصدقات؛ out / in = نصيب الصدقات بس من الحركة (مطالبة فيها بنود تانية بتتحسب بجزء الصدقات)
  // Charity money: the voucher has a charity-account line; out / in = the charity part only (a mixed claim counts its charity line)
  charity: { out: number; in: number } | null;
  // ↩️ زوج تصحيح (حركة غلط + تحويلها لخزنة المندوب): سطر باهت واحد ومش بيتحسب في الوارد / المنصرف
  // A correction pair (a wrong entry + its transfer to the rep's box): one faded line, not counted in / out
  correction?: { pair: string; role: "wrong" | "fix"; rep: string; amount: number; date: string; other: string } | null;
}

// منصرف: لمين وليه (من الطرف التاني في نفس المستند) - an outgoing move: who it was for and why (the voucher's other side)
export interface MoveOut {
  category: "employee" | "supplier" | "expense" | "other"; // تشيبس الفلتر - the filter chips
  kind: string; // "سلفة" / "مرتب" / "يومية" / "إضافي" / "عهدة" / "مصروف" / "صرف لموظف" / "مورد" / "عميل"
  employee: string | null; // ID الموظف - the employee ID
  name: string; // اسم الموظف أو الطرف - the employee or party name
  account: string; // الحساب (أو الحسابات) - the account(s)
  // سلفة: مربوطة بإيه (Loan بيتخصم من المرتب، تسوية مرتب، Employee Advance) - what an advance is tied to
  link: "loan" | "adjustment" | "employee_advance" | null;
  warn: boolean; // ⚠ سلفة مش متسجلة على المرتب - an advance not recorded against the salary
  // ميعاد استحقاق السلفة (للسلف بس) - the advance's due date (advances only)
  due?: { date: string; overdue: boolean; text: string } | null;
}

// سلف الشهر لكل موظف (من منصرف الحساب) - this month's advances per employee (from the account's outgoing moves)
export interface AdvanceSummary {
  total: number;
  people: { employee: string; name: string; amount: number; count: number }[];
}

// شهر فيه حركات - a month that has movements
export interface AccountMonth {
  month: string; // YYYY-MM
  count: number;
}

// تفاصيل حساب (لوحة الضغط على كارت الخزنة أو محفظة) - account details (treasury / wallet card click panel)
export interface AccountDetails {
  accountNumber: string;
  account: string; // الاسم الكامل في ERPNext - full ERPNext account name
  today: string;
  from: string; // أول يوم في الحركات اللي اتجابت - first fetched day
  to: string; // آخر يوم (آخر الشهر أو النهارده) - last fetched day (month end or today)
  month: string | null; // YYYY-MM في وضع الشهور - in month mode
  monthStart: string;
  months: AccountMonth[]; // وضع الشهور بس، الأحدث الأول - month mode only, newest first
  balance: number; // الرصيد الحالي (زي الكارت) - current balance (same as the card)
  openingBalance: number; // الرصيد قبل from - balance before from
  closingBalance: number; // الرصيد آخر يوم to - balance at the end of to
  totalIn: number; // وارد from..to
  totalOut: number; // منصرف from..to
  incomingToday: number;
  outgoingToday: number;
  movesToday: number;
  lastEntry: { creation: string; createdAt: number; owner: string } | null; // آخر تسجيل (بالـ creation)
  erpUrl: string; // عشان لينك "افتح في ERPNext" - for the "open in ERPNext" link
  moves: AccountMove[]; // الأحدث الأول - newest first
  advances: AdvanceSummary; // سلف الشهر (monthStart → to) - this month's advances
}

// ميعاد استحقاق سلفة / قرض - the due date of an advance / loan
// source: schedule = من جدول القرض في ERPNext، rule = من قاعدة المرتب (مفيش جدول أو مفيش صلاحية)
export interface AdvanceDue {
  id: string; // اسم القرض أو المستند - the loan or voucher name
  kind: "loan" | "employee_advance" | "salary_adjustment" | "advance";
  label: string;
  employee: string;
  employeeName: string;
  date: string; // تاريخ الصرف - when it was paid out
  amount: number | null;
  source: "schedule" | "rule";
  text: string; // "القسط الجاي: 500 ج.م يوم 1/12/2026" / "بتتخصم من مرتب شهر نوفمبر 2026"
  dueDate: string | null;
  dueAmount: number | null;
  left: number | null; // أقساط فاضلة - installments left
  remaining: number | null; // الباقي - total remaining
  monthly: number | null; // القسط الشهري - monthly installment
  method: string | null; // طريقة السداد - repayment method
  periods: number | null; // عدد الأقساط - number of installments
  startDate: string | null; // أول قسط - repayment start date
  overdue: boolean;
  overdueCount: number;
  overdueAmount: number;
  schedule: { date: string; amount: number; status: "paid" | "pending" | "overdue" }[];
  url: string | null; // افتح في ERPNext
  note: string | null; // ملاحظة (زي مفيش صلاحية) - a note (e.g. no permission)
}

// ===== عمليات مكررة (فحص قراية بس، آخر 60 يوم) - suspected duplicates (read-only check, last 60 days) =====
export interface SuspectedDuplicateDoc {
  name: string;
  url: string; // افتح في ERPNext
  owner: string; // الاسم الكامل - full name
  creation: string; // "2026-11-15 14:30"
  docstatus: number; // 0 مسودة، 1 معتمد - draft / submitted
  // للمقارنة جنب بعض: الخانات اللي اتقارنت وسطور الجدول - for the side-by-side view: the compared fields and the rows
  compare: { fields: [string, string][]; rows: string[] };
}
export interface SuspectedDuplicate {
  id: string;
  doctype: string;
  label: string; // "سند دفع" ...
  rule: string; // القاعدة اللي اتطابقت - the matched rule
  // sure = "مكررة أكيد" (كل حاجة زي بعض والكل معتمد)، draft = "مسودة شبه عملية متسجلة" (تحذير أخف)
  // sure = everything identical and all submitted; draft = a draft looks like a recorded one (a softer warning)
  level: "sure" | "draft";
  date: string; // "2026-11-15"
  amount: number | null; // null = مش بيظهر (تسويات المرتبات سرية) أو مالوش مبلغ - hidden or none
  summary: string; // الطرف / العميل / الصنف... - who / what
  docs: SuspectedDuplicateDoc[]; // الأقدم الأول - oldest first
}
export interface DuplicatesReport {
  scope: "money" | "stock";
  from: string;
  today: string;
  items: SuspectedDuplicate[]; // الأحدث الأول - newest first
  skipped: string[]; // DocTypes مش متاحة (صلاحيات) - doctypes not readable
  checked: number; // المجموعات اللي اتفحصت بالمستند كامل - first-pass groups checked on the full documents
  // اللي اتشال لأنه بيفرق في حاجة (وإيه اللي بيفرق) - groups dropped because something differs (and what)
  rejected: { doctype: string; label: string; docs: string[]; diffs: string[] }[];
}

// عملية صدقة في لوحة التفاصيل - one charity operation in the details panel
export interface CharityDetailOp {
  id: string;
  fund: string;
  date: string; // txn_date
  type: "out" | "in" | "opening";
  amount: number;
  balanceAfter: number; // رصيد الصندوق بعدها - the fund's balance after it
  totalAfter: number; // رصيد كل الصناديق بعدها - all funds' balance after it
  beneficiary: string;
  details: string;
  owner: string; // الاسم الكامل - full name
  creation: string; // "2026-11-15 14:30"
  lateDays: number; // creation − txn_date بالأيام - days between the date and its creation
  url: string; // افتح في ERPNext
  source: CharitySource | null; // "🔗 من الخزنة" - recorded automatically from this treasury voucher
  // "⚠ متسجلة مرتين": العملية التانية، وuncounted = اليدوية اللي مش محسوبة - the other copy; uncounted = the manual one
  duplicate: { id: string; url: string; uncounted: boolean } | null;
  // "🔗 مربوطة بمصروف HR-EXP-…": سطر مصروف موظف لنفس العملية (مش غلط، بيتحسب مرة واحدة) - the matching Expense Claim (normal flow)
  linkedClaim: { name: string; url: string } | null;
}

// تفاصيل صندوق صدقات (أو كل الصناديق لو fund = null) لشهر - one fund's (or all funds') details for a month
export interface CharityDetails {
  fund: string | null;
  month: string; // "2026-11"
  today: string;
  months: string[]; // الشهور اللي فيها عمليات، الأحدث الأول - months with operations, newest first
  balance: number; // الرصيد الحالي (زي الكارت) - current balance (same as the card)
  openingBalance: number; // رصيد أول الشهر - balance before the month
  totalIn: number; // إجمالي الإيداع (من غير الرصيد الافتتاحي) - deposits, opening balance excluded
  totalOut: number; // إجمالي الصرف
  closingBalance: number; // رصيد آخر الشهر (أو النهارده) - balance at month end (or today)
  count: number; // عدد العمليات في الشهر - operations in the month
  lastOp: { date: string; creation: string; createdAt: number; owner: string } | null; // آخر عملية (بالـ creation)
  ops: CharityDetailOp[]; // عمليات الشهر، الأحدث الأول - the month's operations, newest first
  duplicates: CharityDuplicatePair[]; // متسجلة مرتين (اللي في الصندوق ده) - recorded twice (this fund)
  unfunded: UnfundedCharity[] | null; // صدقة من غير صندوق (كل الصناديق بس) - all-funds view only
}

// الإنتاج والأفران (الصفحة 2) - production and kilns (page 2)
// نوع فحم (من خيارات charcoal_type في Kiln Exit) ولونه - a charcoal type (Kiln Exit charcoal_type options) and its color
export interface ProductionType {
  label: string; // "برتقال"
  color: string; // "#FF7A00"
}

// ترول خرج (سجل Kiln Exit)؛ الطرحة = 2 أو 3 منهم (lib/batches.ts) - one trolley out of a kiln; a batch = 2 or 3 of them
export interface ProductionExit {
  id: string;
  date: string; // "2026-11-14" بتوقيت القاهرة - Cairo time
  time: string; // "10:45"
  kiln: string; // "فرن 3"
  type: string; // اسم النوع (زي ProductionType.label)، "" = فاضي - the type label, "" = empty
  kg: number | null; // الوزن الصافي بالكيلو، null = بدون وزن (سجل قديم) - net weight in kg, null = no weight (old record)
  fullKg: number | null; // الوزن ممتلئ (الترول بالفحم) - full weight (trolley with charcoal)
  emptyKg: number | null; // الوزن فاضي (الترول لوحده) - empty weight (the trolley alone)
  trolley: string; // رقم / اسم الترول، "" = مش معروف - the trolley number / name, "" = unknown
  room: string; // الغرفة، "" = مش معروفة - the room, "" = unknown
  batchId: string; // الطرحة (batch_id)، "" = مفيش (بتتجمع بالقاعدة) - the batch id, "" = none (grouped by the rule)
  batchSize: number | null; // عدد ترولات الطرحة (batch_size) - trolleys in the batch
  live?: boolean; // جاية من الإيجنت على الشبكة ولسه مش في ERPNext - from the LAN agent, not in ERPNext yet
  liveId?: string; // سجل ERPNext اللي اتشاف الأول كحدث مباشر (id الحدث) - an ERPNext record first seen as a live event (its id)
}

// exits = من monthStart (أو امبارح لو النهارده أول الشهر) لحد النهارده، الأحدث الأول
// weightField = حقل الوزن موجود في الـ DocType، offline = ERPNext فشل ودي آخر نتيجة نجحت
// exits = from monthStart (or yesterday on the 1st) to today, newest first; weightField = the DocType has the
// weight field; offline = ERPNext failed and this is the last good result
export interface ProductionData {
  today: string;
  yesterday: string;
  monthStart: string;
  weightField: boolean;
  types: ProductionType[];
  kilns: { name: string; status: KilnStatus }[];
  exits: ProductionExit[];
  // فحم طالع من الأفران (من Stock Entry، بالكيلو)؛ null = فشل - charcoal out of the kilns (Stock Entry, kg); null = failed
  charcoal?: { todayKg: number; monthKg: number; last: { date: string; kg: number } | null } | null;
  updatedAt: string;
  offline: boolean;
}

// عملية صدقة (سجل Charity Transaction) - one charity operation (a Charity Transaction record)
export interface CharityOperation {
  id: string;
  date: string; // "2026-10-27"
  type: "out" | "in" | "opening"; // out = صرف، in = إيداع، opening = رصيد افتتاحي
  amount: number;
  beneficiary: string; // صُرفت لـ
  details: string;
}

// صندوق صدقات: balance = (الرصيد الافتتاحي + الإيداع) − الصرف من الأول، monthOut = صرف الشهر الحالي،
// opening = مجموع الرصيد الافتتاحي وتاريخ آخر سجل ليه (null = مفيش)،
// lastOut = آخر صرف (null = مفيش صرف)، recent = آخر عمليات صرف/إيداع الأحدث الأول (عددها sizes.page3.recentOpsCount، من غير الرصيد الافتتاحي)
// A charity fund: balance = all-time (opening + deposits) − spending, monthOut = this month's spending,
// opening = total opening balance and its latest record's date (null = none),
// lastOut = the latest spending (null = none), recent = the last صرف / إيداع newest first (sizes.page3.recentOpsCount of them, no opening balance)
export interface CharityFund {
  name: string;
  balance: number;
  monthOut: number;
  opening: { amount: number; date: string } | null;
  lastOut: CharityOperation | null;
  recent: CharityOperation[];
}

// الصدقات (الصفحة 3): offline = ERPNext مش بيرد ودي آخر بيانات نجحت
// Charity (page 3): offline = ERPNext failed and this is the last good data
export interface Charity {
  funds: CharityFund[];
  totalBalance: number; // إجمالي أرصدة الصدقات
  todayOut: number; // إجمالي صرف اليوم
  monthOut: number; // إجمالي صرف الشهر
  offline: boolean;
  duplicates: number; // "⚠ X صدقات مكررة" (يدوي + تلقائي لنفس العملية) - charity recorded twice
  unfunded: number | null; // "⚠ صدقة من غير صندوق" (null = مقدرناش نقرا) - treasury charity with no fund word
  unclear: number | null; // "⚠ صدقة مش واضحة" (صندوقين أو "خارجية" من غير رقم) - two boxes or no box number
}

// مستند الخزنة اللي العملية اتسجلت منه لوحدها - the treasury voucher an automatic operation came from
export interface CharitySource {
  type: string; // Payment Entry / Journal Entry / Expense Claim
  name: string;
  url: string;
  label?: string; // "مصروف موظف HR-EXP-… · اسم الموظف" لسطر صدقات في Expense Claim - for an Expense Claim row
}

// عملية صدقات متسجلة مرتين (نفس المصدر): auto = اللي بتتحسب، manual = النسخة الزيادة
// Recorded twice (the same source): auto = the copy that counts, manual = the extra copy
export interface CharityDuplicatePair {
  fund: string;
  type: "out" | "in";
  amount: number;
  manual: { id: string; date: string; url: string };
  auto: { id: string; date: string; url: string; source: CharitySource | null };
  // undefined = يدوي + تلقائي، records = سجلين بنفس المستند (أو الاتنين يدوي)، claims = سطرين مصروف موظف
  // undefined = a manual + an automatic record, records = two records (same voucher / both manual), claims = two claim rows
  kind?: "records" | "claims";
}

// صدقة على الخزنة من غير صندوق (أو أكتر من صندوق): مش بتتسجل لوحدها - treasury charity without a (single) fund
export interface UnfundedCharity {
  voucherType: string;
  voucherNo: string;
  url: string;
  date: string;
  type: "out" | "in";
  amount: number;
  text: string; // البيان - the voucher text
  funds: string[]; // الصناديق اللي اتلقت (أكتر من واحد = "many") - funds found
  // none = مفيش صندوق، many = أكتر من صندوق، unclear = "خارجية" من غير رقم - no box / several boxes / no number
  reason: "none" | "many" | "unclear";
}

// باكتات منتج واحد (ربع / نص / كيلو / 2 كيلو / 3 كيلو) - packets of one product
export interface ProductPackets {
  label: string;
  packets: number;
}

// مندوب: الأرقام كلها للشهر ده (صافي بعد المرتجعات) - a rep; every number is this month, net of returns
export interface RepSales {
  name: string;
  van: string;
  target: number;
  monthPackets: number;
  products: ProductPackets[]; // الصف الأول: الأصناف العادي بالباكت - row 1: regular items in packets
  cartons: ProductPackets[]; // الصف التاني: الكراتين بعددها (packets = عدد الكراتين) - row 2: carton count (packets = cartons)
  lastDay: { date: string; packets: number } | null; // آخر يوم فيه بيع الشهر ده - latest selling day this month
  sellingDays: number; // عدد الأيام اللي فيها بيع - days with sales
  lastMonthPackets: number; // الشهر اللي فات - last month
  isTop: boolean; // الأول في المبيعات - most packets this month
  debt: RepDebtSummary | null; // المديونية برّه (كل الفواتير المفتوحة، أي تاريخ) - outstanding debt (all open invoices, any date)
  monthDiscount?: number | null; // خصومات الشهر على فواتيره ج.م (null = الطلب فشل) - this month's discounts (null = failed)
}

// مديونية المندوب على الكارت - a rep's outstanding debt on the card
export interface RepDebtSummary {
  amount: number; // صافي المديونية (الفواتير المفتوحة ناقص المرتجعات) ج.م - net outstanding, EGP
  customers: number; // عدد العملاء اللي عليهم فلوس - customers who owe money
  overdue: boolean; // فيه فاتورة مفتوحة أقدم من sales.debtWarningDays - an unpaid invoice older than debtWarningDays
}

// صفحة مبيعات المناديب - reps sales page; offline = ERPNext failed and this is the last good data
// 🏭 المصنع = كل بيع مش من عربيات المناديب، مقسوم: موزعين / عملاء المصنع (عمرهم ما اشتروا من عربية) / أخرى (عملاء المناديب)
// The factory = every sale not from a rep's van, split into distributors / factory customers (never bought from a van) / other (the reps' customers)
export interface FactorySplit {
  distributors: number;
  factory: number;
  other: number;
}

export interface SalesReps {
  month: string; // "2026-11"
  reps: RepSales[];
  totalPackets: number;
  totalTarget: number;
  totalDebt: number | null; // إجمالي مديونية المناديب - all reps' outstanding debt
  // 🏭 مبيعات المصنع المباشرة (مخزن المصنع) — برّه أرقام المناديب والإجمالي فوق. null = ERPNext مردش
  // The factory's direct sales (its warehouse) — outside the reps' numbers and the total above. null = failed
  factory?: { name: string; van: string; packets: number; amount: number; invoices: number; split: FactorySplit | null } | null;
  offline: boolean;
}

// تفاصيل الحضور (لوحة الضغط على كارت حضور) - attendance details (the panel opened from an attendance card)
// present / absent / leave = يوم شغل، off = الإجازة الأسبوعية، holiday = من Holiday List،
// none = قبل التعيين أو قبل البصمة، future = لسه - none = before joining / before the biometric
export type DayStatus = "present" | "absent" | "leave" | "off" | "holiday" | "none" | "future";

export interface EmployeeDay {
  date: string; // YYYY-MM-DD
  status: DayStatus;
  firstPunch: string | null; // "08:12" أول بصمة في اليوم (حتى لو يوم إجازة) - first punch that day
  lastPunch?: string; // آخر بصمة لو غير الأولى (التقارير) - the last punch when not the first one (reports)
  half?: true; // نص يوم (حاضر بس بيتخصم نص يوم في المرتب) - half day (present, half a day off the salary)
  // 🕐 ربع يوم: يوم حضور كامل، والربع بيتخصم من سطر الخصم نفسه (Salary Adjustment) مش من هنا
  // A quarter day: a full present day; the quarter comes off through its own deduction (Salary Adjustment), never from here
  quarter?: true;
  // جمعة اشتغلها (بصمة أو Attendance حاضر يوم الإجازة الأسبوعية): 1 أو نص يوم 0.5 - "fixed" مالهمش
  // A worked Friday (a punch or a Present Attendance on the weekly day off): 1, or 0.5 for half - never "fixed"
  fridayWork?: 1 | 0.5;
  manual?: string; // ✏️ «من غايب لـحاضر» - changed by hand: from → to
}

export interface EmployeeAttendance {
  id: string; // Employee ID
  code: string | null; // كود البصمة - attendance_device_id
  name: string; // الاسم الكامل (أو اسم العرض من الكونفج) - full name (or the config display name)
  erpName?: string; // اسم ERPNext لو اسم العرض مختلف - the ERPNext name when a display name overrides it
  joinDate: string | null; // تاريخ التعيين - date of joining
  section: string; // اسم القسم - section label
  // القسم جه منين: البايو / كود البصمة / الفرع / قاعدة اليومية / الكونفج - where the section came from
  sectionFrom: "bio" | "code" | "branch" | "daily" | "config";
  today: PersonStatus; // نفس حالة الكارت - same status as the card
  todayFirstPunch: string | null;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  absentDates: string[];
  days: EmployeeDay[]; // كل أيام الشهر - every day of the month
  // أيام قبل أول الشهر تبع أسابيع اليومية (السبت → الجمعة) - days before the month that belong to the daily-pay weeks
  leadDays: EmployeeDay[];
}

export interface AttendanceDetails {
  month: string; // "2026-11"
  today: string;
  section: { key: string; label: string; present: number; absent: number; leave: number };
  trackingStartDate: string;
  weeklyOff: string[];
  holidayListsRead: boolean; // false = مفيش صلاحية على Holiday List (الإجازة الأسبوعية من الكونفج بس)
  // مبصمش النهارده: Active من غير بصمة ولا Attendance النهارده (فاضية يوم الجمعة/الإجازة الرسمية)
  // No punch today: Active employees with no checkin and no Attendance today (empty on a day off / holiday)
  notPunchedToday: { id: string; code: string | null; name: string }[];
  todayOff: boolean;
  erpUrl: string | null; // أصل ERPNext للينك "سجّل حضور" - ERPNext origin for the "mark attendance" link
  people: EmployeeAttendance[]; // الغايب النهارده الأول وبعدين بالاسم - absent today first, then by name
}

// تفاصيل المندوب يوم بيوم (لوحة التفاصيل) - a rep's daily details (the details panel)
// columns = القيم بنفس ترتيب RepDetails.columns (الأصناف بالباكت ثم الكراتين بعددها) - values in RepDetails.columns order
export interface RepInvoice {
  id: string;
  customer: string;
  isReturn: boolean;
  columns: number[];
  packets: number;
  amount: number;
  discount?: number; // الخصم الإضافي على الفاتورة ج.م - the invoice's additional discount (EGP)
  creation: string; // وقت التسجيل "2026-11-15 09:42" - when it was entered
  owner: string; // سجّلها (الاسم الكامل) - entered by (full name)
  lateDays: number; // اتسجلت بعد تاريخها بكام يوم - days between posting_date and creation
  discountEdit?: number; // ✏️ خصم اتعدّل بقيد (+ زاد / − قل)، داخل amount و discount - a discount JE (inside amount and discount)
}

export interface RepDay {
  date: string; // YYYY-MM-DD
  columns: number[];
  packets: number;
  amount: number;
  discount?: number; // خصومات اليوم - the day's discounts
  customers: number;
  invoices: RepInvoice[];
  collections?: { amount: number; count: number }; // 💵 تحصيلات اليوم (من غير بيع) - the day's collections (no sale)
  collectionRows?: import("./rep-types").RepCollectionRow[]; // نفسهم واحد واحد (اليوم المفتوح) - the same, one by one (the expanded day)
}

export interface RepDetails {
  month: string; // الشهر المختار - the selected month
  currentMonth: string; // الشهر الحالي (المديونية لحد النهارده) - the current month (debt is as of today)
  months: string[]; // الشهور اللي فيها بيع (السنة دي واللي فاتت)، الأحدث الأول - months with sales, newest first
  name: string;
  van: string;
  target: number;
  columns: string[];
  days: RepDay[]; // الأحدث فوق - newest first
  total: { columns: number[]; packets: number; amount: number; customers: number; discount?: number; collections?: { amount: number; count: number } };
  debt: RepDebt | null; // null = طلب المديونية فشل - the debt request failed
  // أصناف /prices اللي مش في sales.products: عددها لوحدها، ومبلغ وعدد الفواتير اللي فيها هي بس
  // (مش داخلين في packets ولا columns ولا total، فأرقام الداشبورد زي ما هي)
  // /prices items not in sales.products: their own count, plus the amount and number of the
  // invoices holding only them (not in packets, columns or total, so the dashboard's numbers are unchanged)
  extras?: { items: { code: string; label: string; qty: number }[]; amount: number; invoices: number };
  factorySplit?: FactorySplit | null; // 🏭 المصنع بس - the factory only
}

// ملخص سنة المندوب: صف لكل شهر - a rep's year summary: one row per month
export interface RepYearMonth {
  month: string;
  columns: number[];
  packets: number;
  amount: number;
  customers: number;
  target: number;
}

export interface RepYear {
  year: number;
  currentMonth: string;
  months: string[];
  name: string;
  van: string;
  columns: string[];
  list: RepYearMonth[]; // الأحدث فوق - newest first
  total: Omit<RepYearMonth, "month">;
}

// فاتورة مفتوحة (أو مرتجع لسه مخصومش) - an unpaid invoice (or an unallocated credit note)
export interface DebtInvoice {
  id: string;
  date: string; // YYYY-MM-DD
  daysAgo: number;
  isReturn: boolean;
  total: number;
  paid: number; // المدفوع كله (متربط + دفعات مش متربطة اتخصمت منها) - all paid, linked + unlinked applied
  unlinked: number; // من دفعات أو مرتجعات مش متربطة بالفاتورة في ERPNext - from payments or credit notes not linked to the invoice in ERPNext
  outstanding: number;
  url: string; // الفاتورة في ERPNext - the invoice in ERPNext
}

export interface DebtCustomer {
  id: string; // كود العميل في ERPNext - the ERPNext customer id
  customer: string;
  amount: number; // صافي مديونية العميل - net outstanding
  openInvoices: number; // الفواتير اللي عليها فلوس - invoices with money still due
  oldest: { date: string; daysAgo: number } | null; // أقدم فاتورة مفتوحة - oldest unpaid invoice
  unlinkedApplied: number; // دفعات مش متربطة اتخصمت من فواتير العربية دي - unlinked payments deducted from this van's invoices
  invoices: DebtInvoice[]; // الأقدم الأول - oldest first
}

// مديونية المندوب في لوحة التفاصيل - a rep's debt in the details panel
export interface RepDebt {
  amount: number;
  customers: number;
  unlinkedApplied: number; // دفعات العملاء اللي مش متربطة بفواتير واتخصمت - unlinked customer payments deducted
  warningDays: number;
  aging: { label: string; amount: number; invoices: number }[]; // 0–7 / 8–30 / أكتر من 30
  list: DebtCustomer[]; // الأكبر الأول - biggest first
}

// موزع: سحب الشهر ده (صافي بعد المرتجعات) - a distributor, this month net of returns
export interface DistributorSales {
  name: string;
  linked: boolean; // false = مفيش Customer ID في الكونفج - no Customer ID in the config
  featured: boolean;
  fullHeight: boolean; // عمود لوحده بطول الصفحة - its own full-height column
  monthPackets: number;
  monthAmount: number; // ج.م
  products: ProductPackets[];
  invoiceCount: number; // عدد الطلبيات (من غير المرتجعات) - invoices this month (returns excluded)
  // آخر طلبية (كل فواتير آخر يوم مع بعض) - the latest order day (all invoices of that day together)
  lastOrder: { date: string; packets: number; amount: number; daysAgo: number } | null;
  lastMonthPackets: number;
}

export interface Distributors {
  month: string;
  list: DistributorSales[];
  totalPackets: number;
  offline: boolean;
}

// محفظة / خزنة (الصفحة 5) - one cash wallet / Fawry account (page 5)
export interface WalletNumbers {
  balance: number; // ج.م، رصيد النهارده - balance as of today
  incomingToday: number; // مدين النهارده - today's debit
  outgoingToday: number; // دائن النهارده - today's credit
  // آخر قيد على الحساب - the latest GL entry
  lastMove: { date: string; amount: number; direction: "in" | "out" } | null;
}

export interface WalletCard {
  name: string;
  accountNumber: string; // رقم الحساب (للوحة التفاصيل) - account number (for the details panel)
  kind: "cash" | "fawry" | "bank"; // bank = حساب بنك (InstaPay) - a bank account (InstaPay)
  opensOn?: string; // 🔒 مقفولة لحد اليوم ده - locked until this day
  phones?: string[]; // 📱 موجودة = رقمها بيتعدّل من الكارت (الأدمن) - present = its number is edited on the card (admin)
  bankChip?: string; // "InstaPay · الأهلي" تحت الاسم (bank بس) - the chip under the name (bank only)
  linked: boolean; // false = مفيش حساب في الكونفج - no account in the config
  offline: boolean; // true = ERPNext فشل ودي آخر أرقام نجحت (أو مفيش أرقام) - failed: last good numbers (or none)
  numbers: WalletNumbers | null; // null = فشل ومفيش أرقام قديمة - failed with no last good numbers
}

export interface Wallets {
  list: WalletCard[];
}

export interface DashboardData {
  attendance: Attendance;
  wallets: Wallets;
  sales: SalesReps | null; // null = ERPNext فشل ومفيش نتيجة قديمة - ERPNext failed with no last good result
  distributors: Distributors | null; // null = ERPNext فشل ومفيش نتيجة قديمة
  stock: Stock;
  kilns: Kilns;
  treasury: Treasury;
  charity: Charity | null; // null = ERPNext فشل ومفيش نتيجة قديمة - ERPNext failed with no last good result
  updatedAt: string;
  erpOffline: boolean; // true when every ERPNext request failed on this refresh
  // حالة كل كارت: ok = جديد، stale = ERPNext فشل ودي آخر نتيجة نجحت، missing = فشل ومفيش نتيجة (الأرقام مش حقيقية)
  // Per card: ok = fresh, stale = ERPNext failed and this is the last good value, missing = failed with nothing to show
  sections: Record<SectionKey, SectionStatus>;
  erpErrors: string[]; // رسايل أخطاء ERPNext في التحديث ده (من غير مفاتيح) - this refresh's ERPNext errors (no secrets)
}

export type SectionKey = "attendance" | "treasury" | "kilns";
export type SectionStatus = "ok" | "stale" | "missing";

// مصدر كل رقم: "erp" = من ERPNext، "manual" = من أرقام الكونفج
// Where each number comes from: "erp" = ERPNext, "manual" = the config numbers
export type ConfigErpField = { source: "manual" } | { source: "erp"; account: string };

// قسم كامل من ERPNext ولا يدوي - a whole section from ERPNext or manual
export type ConfigErpSource = { source: "erp" | "manual" };

// نوع خشب معروف: الاسم، أسامي تانية بيتكتب بيها، ولونه - a known wood type: name, other spellings, color
// نوع خشب: الاسم، أسامي تانية، اللون، والأيقونة - a wood type: name, other spellings, color and icon
export type TypeIconName = "orange" | "mango" | "guava" | "grill";
export type ConfigBatchType = { label: string; aliases?: string[]; color: string; icon?: TypeIconName };

// الطرحات: exitsDoctype = سجل لكل طرحة خرجت - Batches: exitsDoctype = one record per batch out
export type ConfigErpBatches = (
  | { source: "manual" }
  | {
      source: "erp";
      exitsDoctype: string;
      typeField: string; // حقل النوع (Select) - the type field (Select)
      weightField: string; // حقل الوزن الصافي بالكيلو (Float) - the net weight field in kg (Float)
      // حقول اختيارية: بتتقري بس لو موجودة في الـ DocType - optional fields, read only when the DocType has them
      fullWeightField: string; // ممتلئ بالكيلو (Float) - full weight in kg (Float)
      emptyWeightField: string; // فاضي بالكيلو (Float) - empty weight in kg (Float)
      trolleyField: string; // الترول - the trolley
      roomField: string; // الغرفة - the room
      batchIdField: string; // الطرحة (Data) - the batch id
      batchSizeField: string; // عدد الترولات (Int) - trolleys in the batch
    }
) & { types: ConfigBatchType[]; defaultTypeColor: string; optionsCacheMinutes: number };

// الصدقات: doctype = سجل لكل عملية، funds = الصناديق بالترتيب - Charity: one record per operation, funds in order
export type ConfigErpCharity = {
  doctype: string;
  funds: string[];
  // صدقات الخزنة التلقائية - treasury charity recorded automatically
  auto: { treasuryAccounts: string[]; cashAccountTypes: string[]; since: string };
  // الصناديق وكلماتها - the boxes and their words (lib/charity-match.ts)
  boxes: { fund: string; keywords: string[]; charityKeywords?: string[] }[];
  unclearWords: string[]; // "خارجية" من غير رقم - a box word with no number
  unclearContext: string[]; // لازم يبقى معاها كلمة من دول - must come with one of these
  vouchersSince: string; // مستندات الكاش من التاريخ ده (لو مفيش رصيد افتتاحي) - cash vouchers from this date
  expenseClaimTypes: string[]; // أنواع مصروفات الموظفين اللي بتتحسب صدقة - Expense Claim Types counted as charity
  expenseClaimSince: string; // من التاريخ ده بس في الأرصدة - counted in the balances from this date
  excludeKeywords: string[]; // مش صدقة للصناديق (بتتشال من الصفحة) - not charity for the funds (removed from the page)
};

// رقم مخزن: مجموع actual_qty لكل itemCodes في warehouses (فاضية = كل المخازن)
// A stock number: total actual_qty of every itemCode in warehouses (empty = all warehouses)
export type ConfigErpStockItem =
  | { source: "manual" }
  | { source: "erp"; itemCodes: string[]; warehouses: string[] };

// المفتاح = الاسم زي ما هو في data.stock - keyed by the name used in data.stock
export type ConfigErpStockMap = Record<string, ConfigErpStockItem>;

// ============================================================
// أشكال الكونفج - config/dashboard.config.ts shapes
// كل ليستة في الكونفج متعرفة بنوعها عشان لو فضيتها الـ build ميقعش
// Every config list is typed so leaving it empty never breaks the build
// ============================================================

export interface ConfigPage {
  id: string;
  title: string;
  durationSeconds: number; // مدة الصفحة في التقليب التلقائي - seconds on screen when auto rotating
  enabled?: boolean; // false = الصفحة متوقفة (مش في التقليب ولا الأسهم ولا العداد) - false = page hidden everywhere
  // false = الصفحة موجودة في الأسهم والنقط بس، والتقليب التلقائي بيعديها - false = reachable by arrows/dots only, skipped by auto-rotation
  inRotation?: boolean;
  adminOnly?: boolean; // true = للأدمن بس (السيرفر بيمنع الباقيين) - the admin only (the server refuses everyone else)
}

// كارت في شاشة البداية /home (home.tiles في الكونفج) - a tile on the /home launcher (home.tiles in the config)
export type HomeMetric =
  | "attendance"
  | "wood"
  | "packaged"
  | "production"
  | "sales"
  | "wallets"
  | "treasury"
  | "charity"
  | "suppliers"
  | "customers"
  | "whatsapp"
  | "productionMonth"
  | "debtors"
  | "control"
  | "sell"
  | "website"
  | "none";
export interface HomeTileConfig {
  id: string;
  title: string;
  href: string;
  art: string; // الرسمة (components/home/TileArt) - the drawing (components/home/TileArt)
  color: string; // "#RRGGBB"
  metric: HomeMetric;
  newTab?: boolean; // true = يفتح في تاب جديد - opens in a new tab
}

// قسم حضور في الكونفج: أكواد البصمة (attendance_device_id) - رقم لوحده أو [من، لحد]
// An attendance section in the config: device codes, a single number or an inclusive [from, to] range
export interface ConfigAttendanceSection {
  label: string;
  codes: (number | [number, number])[];
}

export interface ConfigKiln {
  name: string;
  status: KilnStatus;
}

// minimum بدل minimumThreshold - config uses minimum instead of minimumThreshold
export interface ConfigVariant {
  label: string;
  quantity: number;
}

export interface ConfigPackagedProduct {
  name: string;
  title?: string;
  unit: string;
  image?: string;
  variants: ConfigVariant[];
}

export interface ConfigSack {
  name: string;
  unit: string;
  variants: ConfigVariant[];
}

export interface ConfigWoodSubType {
  name: string;
  quantity: number;
}

export interface ConfigWoodType {
  name: string;
  quantity?: number;
  subTypes?: ConfigWoodSubType[];
}

export interface ConfigPackagingItem {
  name: string;
  title?: string;
  quantity: number;
  unit: string;
  icon?: string; // "plastic" | "roll" | "bag" | "tape"
}

// المرتبات (لوحة الحضور بس، بعد زرار "💰 المرتب") - salaries (attendance panel only, behind the button)
// قيمة ممكن تكون مش متسجلة في ERPNext (manual = true يعني 0 ولازم تتراجع يدوي) - manual = not in ERPNext, shown as 0
export interface SalaryValue {
  value: number;
  manual: boolean;
}

export interface EmployeeSalary {
  id: string; // Employee ID
  kind: "monthly" | "daily" | "none"; // daily = عامل يومية (أيام الحضور × اليومية)، none = مش متسجل في السيستم
  // اليومية من ملف الموظف (عمال اليومية بس، 0 = مش متسجلة) - the daily rate (daily workers only, 0 = not recorded)
  dailyRate: number;
  // أيام الحضور الشهر ده لحد النهارده (نص اليوم = 0.5) وتواريخها - present days so far (half day = 0.5) and their dates
  presentDays: number;
  presentDates: { date: string; half: boolean }[];
  // عمال اليومية: كل أسبوع (السبت → الجمعة) فيه أيام من الشهر ده + الأسبوع اللي هيتقبض - daily workers: every week
  weeks: DailyWeek[];
  // بدل الجمعة (الشهريين بس): الجمع اللي اشتغلها × (الشامل ÷ 30) - Friday pay (monthly staff only)
  friday: { days: number; rate: number; amount: number; dates: { date: string; half: boolean }[] };
  total: number; // الأجر الشامل - salary (base + allowance)
  // المصدر: هيكل المرتب (Salary Structure Assignment) أو ملف الموظف (Employee.ctc) - where total came from
  source: "structure" | "employee" | null;
  // المرتب في ملف الموظف مختلف عن هيكل المرتب - Employee.ctc differs from the assignment
  mismatch: { ctc: number; structure: number } | null;
  perDay: number; // يومية = الشامل ÷ daysPerMonth
  daysPassed: number; // الأيام المحسوبة من 30 لحد النهارده (الشهر الكامل = 30 مهما كان طوله) - counted days out of 30 so far (a full month = 30 whatever its length)
  earned: number; // المرتب لحد النهارده = يومية × الأيام − خصم الغياب - earned so far
  absentDays: number; // أيام الغياب حتى النهارده (نص اليوم = 0.5) - absent days so far (half day = 0.5)
  absence: number; // خصم الغياب حتى النهارده - absence deduction so far
  advances: SalaryValue; // سلف الشهر
  loan: SalaryValue; // قسط القرض
  insurance: SalaryValue; // التأمينات
  // Additional Salary الشهر ده (إضافي، مكافأة، جزاء، تأخير...) - this month's Additional Salary lines
  adjustments: SalaryAdjustment[];
  bonuses: number; // مكافآت (مكافأة + Additional Salary Earning) بتدخل في المرتب - bonuses, part of the salary
  // الإضافي الشهر ده (اتصرف ولا لأ) ومش داخل في المرتب النهائي - this month's overtime, never in the final salary
  overtime: OvertimeSummary;
  extraDeductions: number; // خصومات Additional Salary + خصم Salary Adjustment - item deductions
  // عمود "خصومات": خصومات البنود + سلف الشهر - the "خصومات" column: item deductions + advances
  deductions: number;
  // عمود "أقساط": قسط Salary Adjustment + قسط القرض - the "أقساط" column: Salary Adjustment installments + loan
  installments: number;
  // عمود "سلف": سلف الشهر (Loan) + سلفة (Salary Adjustment) - the "سلف" column: loan advances + Salary Adjustment سلفة
  advanceTotal: number;
  // خارج البصمة: fixed / default_present (null = على البصمة) - outside-the-biometric mode (null = on the device)
  outsideMode: "fixed" | "default_present" | null;
  expectedNet: number; // الصافي المتوقع آخر الشهر (لو مغابش تاني) - expected net at month end (no more absences)
  // الإجمالي = المرتب النهائي (earned) + إضافي الأسبوع اللي لسه ما اتقبضش - earned so far + the unpaid week's overtime
  totalWithOvertime: number;
}

// يوم في أسبوع عامل اليومية: worked = 1 / 0.5 / 0 - one day of a daily worker's week
export interface DailyWeekDay {
  date: string;
  status: DayStatus;
  worked: number;
}

// أسبوع عامل يومية (السبت → الجمعة): total = أيام × اليومية + إضافي + مكافآت − خصومات − سلف
// A daily worker's week (Saturday → Friday): total = days × rate + overtime − deductions + bonuses
export interface DailyWeek {
  start: string;
  end: string;
  days: DailyWeekDay[];
  presentDays: number;
  pay: number; // أيام × اليومية - days × rate
  overtime: number;
  overtimeHours: number;
  deductions: number; // الخصومات بس (من غير السلف) - deductions only (advances apart)
  advances: number; // السلف اللي تاريخها في الأسبوع - advances dated in the week
  bonuses: number;
  // = pay + overtime + bonuses − deductions − advances
  total: number;
  // بنود الأسبوع بتواريخها (مكافآت، خصومات، سلف) - the week's dated items (bonuses, deductions, advances)
  items: SalaryAdjustment[];
  shown: boolean; // الأسبوع اللي في عمود "مستحق هذا الأسبوع" - the week in the "this week" column
  current: boolean; // الأسبوع اللي فيه النهارده - the week holding today
}

// Salary Adjustment متكررة (نفس الموظف + النوع + التاريخ + المبلغ، ونفس الساعات للإضافي): بتتحسب مرة واحدة
// A duplicated Salary Adjustment (same employee + type + date + amount, same hours for إضافي): counted once
export interface DuplicateInfo {
  count: number; // عدد المستندات - how many documents
  docs: { name: string; url: string }[]; // الأول هو اللي اتحسب - the first one is the one counted
}

// تكرار في قسم (للشريحة "⚠ X تسويات مكررة") - one duplicate group in a section
export interface SalaryDuplicate extends DuplicateInfo {
  employee: string;
  employeeName: string;
  type: string; // adjustment_type
  date: string;
  amount: number;
  hours: number;
}

// إضافي (Salary Adjustment) بيتصرف كاش - one cash-paid overtime entry
export interface OvertimeEntry {
  date: string; // "2026-11-01"
  hours: number;
  rate: number; // سعر الساعة - hour rate
  amount: number;
  duplicate?: DuplicateInfo | null;
}

// إضافي أسبوع (السبت → الجمعة) بيتصرف كاش - one week of overtime (Saturday → Friday), paid in cash
export interface OvertimeWeek {
  start: string;
  end: string;
  entries: OvertimeEntry[];
  total: number;
  hours: number;
  shown: boolean; // أسبوع "إضافي هذا الأسبوع" - the "this week" week
  current: boolean; // الأسبوع اللي فيه النهارده - the week holding today
}

// entries / total / hours = إضافي الشهر كله (اتصرف ولا لأ)، week = إضافي هذا الأسبوع (بيتقبض كاش السبت)
// entries / total / hours = the whole month (paid or not); week = this week's overtime (paid in cash on Saturday)
export interface OvertimeSummary {
  entries: OvertimeEntry[];
  total: number;
  hours: number;
  unpaid: number; // إضافي الأسبوع ده اللي لسه ما اتقبضش (أيامه في الشهر ده) - the current unpaid week's overtime (its days in this month)
  unpaidHours: number;
  week: number;
  weekHours: number;
  weeks: OvertimeWeek[];
}

// سطر في لوحة المرتب (من Additional Salary أو Salary Adjustment) - one line (Additional Salary or Salary Adjustment)
export interface SalaryAdjustment {
  // loan = سلفة Loan Disbursement، employee_advance = Employee Advance - an advance from a loan / an Employee Advance
  source: "additional_salary" | "salary_adjustment" | "loan" | "employee_advance";
  kind: "addition" | "deduction" | "installment" | "advance"; // advance = سلفة
  label: string; // "إضافي" / "خصم نص يوم" / "قسط" / اسم المكون
  component: string; // Salary Component أو adjustment_type
  sign: 1 | -1; // إضافة = +1، خصم/قسط = −1
  amount: number; // المبلغ بالجنيه (موجب) - amount in EGP (positive)
  date: string; // "2026-11-11"
  units: { count: number; unit: "day" | "hour" } | null; // لو المكون أيام أو ساعات - when the component is days / hours
  detail: string | null; // "4 ساعات × 50"
  reason: string | null; // السبب (لو متسجل) - reason, when recorded
  // القسط: الباقي بعد قسط الشهر ده وعدد الشهور - installment: remaining after this month, and months left
  remaining: { amount: number; months: number } | null;
  duplicate?: DuplicateInfo | null; // متكررة واتحسبت مرة واحدة - duplicated, counted once
}

export interface SectionSalaries {
  month: string; // "2026-11"
  today: string;
  daysPerMonth: number;
  people: EmployeeSalary[];
  // Salary Adjustment المتكررة في القسم (اتحسبت مرة واحدة) - the section's duplicated Salary Adjustments (counted once)
  duplicates: SalaryDuplicate[];
  // أسابيع اليومية: الأسبوع اللي فات ويوم قبضه، والأسبوع ده لحد النهارده - daily-pay weeks
  // أسبوع القبض الكاش (يومية العمال + إضافي الشهريين): يوم القبض = الأسبوع اللي خلص، غير كده = الأسبوع الحالي
  // The cash-pay week (daily pay + monthly overtime): on pay day the week that ended, otherwise this week
  dailyPay: { week: { start: string; end: string }; paidToday: boolean };
  // أيام أسبوع الإضافي اللي لسه ما اتقبضش جوه الشهر ده (null = شهر قديم، كله اتقبض) - the unpaid overtime week's days in this month (null = an old month, all paid)
  unpaidWeek: { start: string; end: string } | null;
  // جدول الشهريين: الشهريين بس. daily* = عمال اليومية اللي ليهم يومية
  // The monthly table: monthly staff only. daily* = daily workers with a rate
  totals: {
    total: number;
    absence: number;
    bonuses: number;
    deductions: number;
    advances: number; // سلف - advances
    overtime: number; // إضافي الشهر - this month's overtime
    overtimeHours: number;
    overtimeWeek: number; // إجمالي إضافي هذا الأسبوع (الكاش اللي يتجهز السبت) - this week's overtime cash
    overtimeWeekHours: number;
    dailyWeek: number; // إجمالي مستحق هذا الأسبوع - this week's total (the shown week)
    dailyMonth: number; // إجمالي الشهر لعمال اليومية
    totalWithOvertime: number;
    installments: number;
    fridayDays: number; // جمع اشتغلها (الشهريين) - worked Fridays (monthly staff)
    fridayPay: number; // بدل الجمعة - Friday pay
    earned: number;
    expectedNet: number;
    monthly: number;
    daily: number; // عمال اليومية اللي ليهم يومية - daily workers with a rate
  };
}

// ===== تفاصيل صنف في أرصدة المخازن (الضغط على كارت في الصفحة 2) - stock item details (click a page 2 card) =====
export type StockGroup = "packaged" | "sacks" | "wood" | "packaging" | "retail" | "item"; // retail = مخزن كامل بأصنافه، item = صنف في مخزن واحد - a whole warehouse / one item in one warehouse
export type StockCategory = "إنتاج" | "بيع" | "تحويل" | "تسوية" | "شراء";

// حركة مخزن واحدة (Stock Ledger Entry) - one stock movement
export interface StockMove {
  id: string;
  postingDate: string; // "2026-11-07"
  postingTime: string; // "14:45"
  creation: string; // "2026-11-08 09:12" وقت التسجيل - when it was entered
  lateDays: number; // اتسجلت بعد تاريخها بكام يوم - days entered after its posting date
  itemCode: string;
  warehouse: string;
  qty: number; // + وارد / − منصرف (فرق الرصيد في المخزن ده) - + in / − out (the warehouse balance change)
  balanceAfter: number | null; // رصيد الكارت بعدها (null = مخزن مش داخل في الرصيد) - card balance after (null = excluded warehouse)
  inScope: boolean;
  // الشكاير: الحركة في مخزن القطاعي (balanceAfter = رصيد القطاعي بعدها) - sacks: a retail-warehouse move
  // (balanceAfter = the retail balance after it)
  retail: boolean;
  category: StockCategory;
  voucherType: string;
  voucherNo: string;
  voucherLabel: string; // الغرض / نوع الحركة (Manufacture، بيع الي شركه التعبئة...) - purpose / entry type
  party: string; // العميل / المورد - customer / supplier
  van: string; // العربية (من مخزنها) - the van (from its warehouse)
  owner: string; // اسم اللي سجّلها - who entered it
  remarks: string;
}

export interface StockDetails {
  group: StockGroup;
  name: string;
  variant: string | null;
  variants: string[]; // الأنواع جوه الكارت - the card's variants
  itemCodes: string[];
  unit: string;
  decimals: number; // تقريب رقم الكارت - the card number's rounding
  today: string;
  month: string; // "2026-11"
  from: string;
  to: string;
  months: { month: string; count: number }[]; // الشهور اللي فيها حركات (الأحدث الأول) - months with movements
  balance: number; // الرصيد الحالي (نفس رقم الكارت) - current balance (same as the card)
  warehouses: { warehouse: string; qty: number; excluded: boolean; retail: boolean }[];
  // الشكاير بس: الرئيسي / القطاعي / الإجمالي لكل نوع في الكارت (كل الأنواع حتى لو نوع واحد مختار)
  // sacks only: MAIN / retail / total per variant of the card (every variant, even when one is selected)
  split: { label: string; main: number; retail: number; total: number }[] | null;
  // مخزن القطاعي بس: كل صنف فيه بالرصيد والوحدة وآخر حركة - retail card only: every item with qty, unit and last movement
  items: { itemCode: string; name: string; qty: number; unit: string; lastDate: string; kind: RetailKind }[] | null;
  openingBalance: number;
  closingBalance: number;
  totalIn: number;
  totalOut: number;
  byCategory: { category: StockCategory; in: number; out: number }[];
  daily: { date: string; in: number; out: number }[];
  // المبيعات (المنتجات والشكاير) - sales (packaged products and sacks)
  sales: { total: number; byRep: { name: string; qty: number }[]; byCustomer: { name: string; qty: number }[] } | null;
  // الخامات (خشب ومواد تعبئة): الاستهلاك والوارد بالمورد - raw materials: consumption and receipts by supplier
  raw: { consumption: number; purchasesTotal: number; bySupplier: { name: string; qty: number }[] } | null;
  moves: StockMove[]; // الأحدث الأول - newest first
  erpUrl: string;
}

// اللي بيحصل دلوقتي (كارت الرئيسية) - the live activity feed (main page card)
// in / out = وارد / منصرف خزنة أو محفظة، kiln = طرحة، sale / return = فاتورة بيع / مرتجع،
// stock = إذن مخزن، charity = صدقات، salary = تسوية مرتب (من غير مبلغ)
export type ActivityKind = "in" | "out" | "kiln" | "sale" | "return" | "stock" | "charity" | "salary" | "it_down" | "it_up" | "kiln_status";

export interface ActivityEvent {
  id: string; // "gl:ACC-GLE-…" - فريد لكل حدث - unique per event
  kind: ActivityKind;
  at: string; // "2026-11-14 13:43:09" بتوقيت القاهرة - Cairo time
  title: string; // "وارد — الخزنة"
  details: string; // "الهدى" / "فرن 3 · برتقال"
  amount: number | null; // ج.م (null = مفيش مبلغ، زي تسوية المرتب) - EGP (null = no amount, e.g. salary adjustments)
  extra: string | null; // "2,819 كجم" / "107 باكت" / "20 باكت ربع"
  badge: string | null; // سلفة / مرتب / مورد / مصروف ...
  doctype: string; // المستند اللي بيتفتح لما تدوس على الحدث - the document opened on click
  docname: string;
}

// تفاصيل حدث (لوحة بتتفتح لما تدوس عليه): كله متجهز على السيرفر كنصوص - event details, all formatted on the server
export interface ActivityDetailsTable {
  title: string;
  columns: { label: string; num?: boolean }[];
  rows: string[][];
  footer?: string[] | null;
}
export interface ActivityDetails {
  doctype: string;
  name: string;
  postingDate: string | null; // "2026-11-14"
  postingTime: string | null; // "13:55"
  owner: string; // اسم اللي سجّلها - who recorded it (full name)
  creation: string; // "2026-11-14 13:55:00"
  lateDays: number; // اتسجلت بعد تاريخها بكام يوم - days between the posting date and the creation
  erpUrl: string;
  // customer = رقم العميل في ERPNext (الخانة دي بتفتح تفاصيله) - the ERPNext customer id (the field opens his details)
  fields: { label: string; value: string; tone?: "in" | "out" | "accent"; customer?: string }[];
  tables: ActivityDetailsTable[];
  due?: AdvanceDue | null; // صندوق "ميعاد الاستحقاق" (سلفة / قرض بس) - the due box (advances / loans only)
}

// events = الأحدث الأول، now = وقت السيرفر بتوقيت القاهرة (الواجهة بتبعته since في الطلب الجاي)
// events = newest first; now = server time in Cairo (sent back as since on the next request)
export interface ActivityData {
  now: string;
  events: ActivityEvent[];
  offline: boolean;
}

// ===== IT والمراقبة: اللي بيبعته الإيجنت من جهاز IT في المصنع - IT & monitoring: what the factory IT agent sends =====
// مفيش أي باسورد هنا خالص - never any password here
export type ItDeviceType = "fingerprint" | "nvr" | "printer" | "pc" | "scale" | "other";

export interface ItInternet {
  up: boolean;
  since: string | null; // ISO: شغال / واقع من امتى - up / down since
  latencyMs: number | null;
}

// راوتر أو أكسس بوينت - a router or access point
export interface ItRouter {
  id: string;
  name: string;
  kind: "router" | "ap";
  ip: string;
  up: boolean;
  latencyMs: number | null;
  internet: boolean | null; // فيه نت من خلاله؟ (null = مش معروف) - internet through it? (null = unknown)
  since: string | null; // ISO
  uptimeTodayPct: number | null; // 0..100
}

// مجموعة الجهاز من الإيجنت: critical = الأجهزة المهمة، staff = أجهزة الموظفين، network = الشبكات، other = مش بيظهر
// The device group from the agent: critical, staff, network (shown as networks), other (hidden from the page)
export type ItDeviceGroup = "critical" | "staff" | "network" | "other";

export interface ItDevice {
  id: string;
  name: string;
  type: ItDeviceType;
  group: ItDeviceGroup;
  monitor: boolean; // other بس: أحداثه بتوصل لـ "اللي بيحصل دلوقتي" لو true - other only: its events reach the feed when true
  ip: string;
  up: boolean;
  latencyMs: number | null;
  lastSeen: string | null; // ISO: آخر رد - last reply
  since: string | null; // ISO
}

export interface ItEvent {
  id: string;
  at: string; // ISO
  kind: "down" | "up";
  targetName: string;
  targetType: "internet" | "router" | "ap" | ItDeviceType;
  ip: string | null;
}

export interface ItSnapshot {
  agent: { name: string; version: string } | null;
  sentAt: string | null; // ISO (ساعة جهاز الإيجنت) - ISO (the agent PC's clock)
  internet: ItInternet | null;
  routers: ItRouter[];
  devices: ItDevice[];
  events: ItEvent[]; // الأحدث الأول (السيرفر بيجمعها من كل التحديثات) - newest first (merged across updates)
}

// رد GET /api/it/status - the GET /api/it/status response
export interface ItStatus {
  receivedAt: string | null; // ISO: آخر تحديث وصل من الإيجنت - when the latest agent update arrived
  agentOnline: boolean; // وصل تحديث في آخر agentOfflineSeconds - an update arrived in the last agentOfflineSeconds
  data: ItSnapshot | null; // null = الإيجنت عمره ما بعت - the agent never sent anything
  storage: "redis" | "memory";
}

// ===== شاشة الأوبريتر (/operator) - the operator screen =====

// وزنة من الميزان مستنية الأوبريتر - a scale weighing waiting for the operator
export interface PendingWeighing {
  id: string;
  grossKg: number;
  time: string; // ISO - وقت الوزن - weighing time
  receivedAt: string; // ISO - وصلت السيرفر امتى - when the server got it
}

export interface OperatorTrolley {
  no: number;
  emptyKg: number;
}

// اختيارات الفورم - the form's choices
export interface OperatorOptions {
  kilns: string[]; // "فرن 1"…
  rooms: string[];
  types: { label: string; color: string }[];
  trolleys: OperatorTrolley[];
  manualField: boolean; // حقل "يدوي" موجود في Kiln Exit؟ - does Kiln Exit have the manual field?
}

// طرحة النهارده في "آخر الطرحات" - a today exit in "آخر الطرحات"
export interface OperatorExit {
  name: string;
  time: string; // "07:31"
  kiln: string;
  room: string;
  type: string;
  trolley: string;
  grossKg: number | null;
  tareKg: number | null;
  netKg: number | null;
  manual: boolean;
  date: string; // "2026-11-23"
  batchId: string; // "" = مفيش - none
  batchSize: number | null;
}

// اللي الفورم بيبعته للحفظ - what the form sends to save
export interface OperatorSaveRequest {
  kiln: string;
  room: string;
  type: string;
  trolley: number;
  tareKg: number | null; // للترول الجديد بس (المسجل وزنه من ERPNext) - only for an unknown trolley
  saveTrolley: boolean;
  grossKg: number; // لو من وزنة مستنية السيرفر بياخده منها - from the pending weighing when there is one
  pendingId: string | null;
  fromScale: boolean; // الوزن اتاخد من الميزان المباشر (مش متكتب بالإيد) - taken from the live scale, not typed
  confirmDuplicate: boolean; // الأوبريتر وافق رغم إن الترول اتسجل من شوية - confirmed despite a recent same trolley
  // الطرحة: batchId = كمّل طرحة مفتوحة (الفرن والغرفة والنوع بيتاخدوا منها)، أو null + batchSize = طرحة جديدة
  // The batch: batchId = continue an open batch (kiln, room and type come from it), or null + batchSize = a new batch
  batchId: string | null;
  batchSize: number | null;
}

// ملخص الطرحة بعد الحفظ - the batch summary after a save
export interface OperatorBatchSummary {
  batchId: string;
  kiln: string;
  size: number | null;
  trolleys: { trolley: string; netKg: number | null }[]; // الأقدم الأول - oldest first
  totalKg: number;
  complete: boolean;
}

// تعديل طرحة من شاشة الأوبريتر (ids = سجلات الطرحة دلوقتي، والترول من غير id = ترول جديد)
// A batch edit from the operator screen (ids = the batch's records now; a trolley without an id = a new trolley)
export interface OperatorBatchEditTrolley {
  id: string | null;
  trolley: string; // "" = من غير رقم - no number
  grossKg: number | null;
  tareKg: number | null;
  netKg: number | null; // بيتحسب من ممتلئ - فاضي لو الاتنين موجودين - computed from gross - tare when both are set
  removed: boolean;
}
export interface OperatorBatchEditRequest {
  ids: string[];
  batchId: string; // "" = متجمعة بالقاعدة (بتاخد batch_id جديد) - rule-grouped (gets a new batch_id)
  kiln: string;
  room: string;
  type: string;
  date: string; // تاريخ أول ترول - the first trolley's date
  time: string; // "07:15"
  size: number;
  trolleys: OperatorBatchEditTrolley[];
  by: string;
}
// سطر في سجل التعديلات - one audit log row
export interface OperatorBatchEditLog {
  id: number;
  batchId: string;
  exitName: string;
  action: "update" | "add" | "remove";
  changes: Record<string, { from: unknown; to: unknown }>;
  by: string;
  at: string; // ISO
}

// آخر قراية من الميزان (من /api/scale/live) - the latest scale reading
export interface LiveScaleReading {
  weightKg: number | null;
  stable: boolean;
  online: boolean; // الميزان نفسه متوصل بالإيجنت - the scale itself is connected to the agent
  at: string; // ISO - وقت القراية - reading time
  receivedAt: string; // ISO - وصلت السيرفر امتى - when the server got it
}

// ===== واتساب (الصفحة 7، قراية بس) - WhatsApp (page 7, read-only) =====
export type WaMessageType = "text" | "image" | "video" | "audio" | "voice" | "document" | "sticker" | "system";

export interface WaMedia {
  id: string;
  mime: string | null;
  fileName: string | null;
  size: number | null;
  available: boolean; // false = الملف مش متخزن أو اتمسح (أقدم من retentionDays.media) - not stored or already deleted
}

export interface WaMessage {
  id: string;
  groupId: string;
  sender: string;
  at: string; // ISO
  type: WaMessageType;
  text: string | null;
  reply: { id: string | null; sender: string; text: string } | null;
  media: WaMedia | null;
  deleted: boolean;
  groupName?: string; // في نتايج البحث بس - search results only
}

export interface WaGroup {
  id: string;
  name: string;
  participants: number | null;
  pictureId: string | null; // صورة الجروب (id في wa_media) - the group picture (a wa_media id)
  lastAt: string | null; // ISO
  lastSender: string | null;
  lastText: string | null; // معاينة آخر رسالة - the last message preview
  lastType: WaMessageType | null;
  // صورة آخر رسالة لو كانت صورة (للصورة الصغيرة في كارت الجروب) - the last message's image id (the row thumbnail)
  lastMediaId?: string | null;
  unread: number; // من آخر زيارة (اللي المتصفح بعتها) - since the last visit (sent by the browser)
  perDay: number; // متوسط الرسايل في اليوم آخر 30 يوم - average messages per day over the last 30 days
}

// حالة التخزين (من /api/wa/status وفي رد الجروبات) - the storage status (from /api/wa/status and in the groups reply)
export interface WaStatus {
  database: "neon-postgres";
  counts: { groups: number; messages: number; media: number };
  latestReceivedAt: string | null; // آخر رسالة وصلت السيرفر - the latest message to reach the server
  latestMessageAt: string | null;
  // صور النهارده (بتوقيت القاهرة): كام واحدة ليها ملف مترفع وكام لأ - today's images (Cairo): with an uploaded file or not
  imagesToday?: { total: number; uploaded: number; mediaIdNotUploaded: number; noMediaId: number };
  lastSyncAt: string | null;
  // آخر طلب من الإيجنت: اتبعت كام واتحفظ كام وليه اترفض - the agent's last request: sent / saved / why rejected
  lastIngest: {
    at: string;
    groups: { received: number; saved: number };
    messages: { received: number; saved: number; rejected: number };
    reasons: Record<string, number>;
    sampleRejectedKeys: string[] | null;
  } | null;
}

export interface WaGroupsResponse {
  groups: WaGroup[];
  status: WaStatus;
  lastSyncAt: string | null; // ISO: آخر مرة كمبيوتر الـ IT بعت حاجة اتحفظت - when the IT PC last sent anything saved
}

export interface WaMessagesResponse {
  group: WaGroup | null;
  messages: WaMessage[]; // before = الأحدث الأول، after = الأقدم الأول - before: newest first; after: oldest first
  hasMore: boolean;
  lastSyncAt: string | null;
}

// ===== الإرسال للواتساب من الداشبورد (lib/wa-send.ts) - sending to WhatsApp from the dashboard =====
// رسالة في الطابور: ⏳ pending لحد ما كمبيوتر الـ IT يبعتها، وبعدين ✓ sent أو ⚠ failed
// An outbox message: ⏳ pending until the IT PC sends it, then ✓ sent or ⚠ failed
export interface WaOutboxItem {
  id: number;
  groupId: string;
  groupName: string;
  text: string;
  // 📎 ملف بدل الكلام (الإيجنت بينزّله من url) - a file instead of the text (the agent downloads it from url)
  document?: { fileName: string; mime: string; size: number; url: string };
  image?: { fileName: string; mime: string; size: number; url: string }; // 🖼️ صورة، وtext هو الكلام اللي تحتها - a picture; text is its caption
  reply: { id: string; sender: string; text: string } | null;
  senderLabel: string; // "لوحة الإدارة"
  status: "pending" | "sent" | "failed";
  error: string | null;
  messageId: string | null; // id الرسالة في الواتساب بعد ما اتبعتت (لو الإيجنت قاله) - the WhatsApp message id once sent
  createdAt: string; // ISO
  doneAt: string | null;
}

// حالة الكتابة: configured = WA_SEND_PASSWORD متظبط، unlocked = الكوكي صالح لحد expiresAt
// The composer state: configured = WA_SEND_PASSWORD is set, unlocked = the cookie is valid until expiresAt
export interface WaSendSession {
  configured: boolean;
  unlocked: boolean;
  expiresAt: string | null;
  lockedUntil: string | null; // باسورد غلط كتير: مقفول لحد - too many wrong passwords: locked until
  triesLeft?: number;
}

// سطر في "سجل الإرسال" - one "سجل الإرسال" row
export interface WaSendLogEntry {
  id: number;
  at: string;
  groupName: string;
  text: string;
  result: "pending" | "sent" | "failed" | "rejected";
  detail: string | null;
}

// ===== الموردين (الصفحة 7) - suppliers (page 7) =====
export type SupplierCategory = "wood" | "plastic";

// كمية بوحدتها ("12.5 طن"، "300 كيلو جرام") - a quantity with its unit
export interface QtyByUnit {
  unit: string;
  qty: number;
}

export interface SupplierCard {
  name: string;
  group: string | null;
  category: SupplierCategory;
  balance: number; // موجب = ليه عندنا، سالب = لينا عنده - positive = we owe them, negative = advance paid
  lastSupply: { date: string; doc: string; qty: QtyByUnit[]; amount: number } | null;
  lastPayment: { date: string; amount: number } | null;
  month: { qty: QtyByUnit[]; amount: number }; // توريد الشهر ده - this month's supplies
}

export interface SuppliersData {
  today: string;
  monthStart: string;
  suppliers: SupplierCard[]; // الأكبر رصيد الأول - biggest balance first
  hiddenCount: number; // اتشالوا (مش خشب ولا بلاستيك، أو مش نشطين) - hidden (other categories or inactive)
  updatedAt: string;
}

// سطر صنف في فاتورة مشتريات - one item row of a purchase invoice
export interface SupplyItem {
  itemCode: string;
  itemName: string;
  woodType: string | null; // نوع الخشب (من erp.stock.wood) - the wood type
  qty: number;
  unit: string;
  rate: number;
  amount: number;
}

export interface SupplyDoc {
  doc: string; // ACC-PINV-…
  doctype: "Purchase Invoice";
  date: string;
  isReturn: boolean;
  billNo: string | null;
  remarks: string | null;
  total: number;
  outstanding: number;
  items: SupplyItem[];
}

export interface SupplierPayment {
  voucher: string;
  voucherType: string;
  date: string;
  createdAt: string; // "YYYY-MM-DD HH:mm" (وقت التسجيل) - when it was entered
  amount: number;
  from: string; // الخزنة / المحفظة اللي اتدفع منها - the wallet / treasury it was paid from
  reference: string | null;
}

// سطر كشف الحساب - one statement line
export interface StatementLine {
  date: string;
  createdAt: string;
  voucherType: string;
  voucher: string;
  description: string;
  debit: number; // مدين (دفعنا) - debit (we paid)
  credit: number; // دائن (فاتورة) - credit (an invoice)
  balance: number; // الرصيد بعدها (موجب = ليه عندنا) - balance after (positive = we owe them)
}

export interface SupplierDetails {
  name: string;
  group: string | null;
  category: SupplierCategory | null;
  balance: number;
  supplies: SupplyDoc[]; // الأحدث الأول - newest first
  payments: SupplierPayment[]; // الأحدث الأول - newest first
  statement: StatementLine[]; // الأقدم الأول - oldest first
  oldestUnpaid: { doc: string; date: string; days: number; outstanding: number } | null;
  erpUrl: string;
  today: string;
}

// حضور مندوب النهارده: حاضر، وأول بصمة ("2026-11-28 07:42:10" بتوقيت القاهرة، null = حاضر من غير بصمة)
// A rep's attendance today: present, and the first punch ("2026-11-28 07:42:10" Cairo time; null = present without a punch)
export type RepPresence = { present: boolean; since: string | null };
