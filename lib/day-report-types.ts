import type { FactorySide } from "./rep-types";
// 🖨️ تقرير يوم المندوب (صفحة واحدة): الأنواع اللي السيرفر بيرجعها وصفحة التقرير بترسمها. بالترتيب: الهيدر، 💰 الفلوس،
// 📦 الباكتات والجرد، 👥 العملاء (البيع وتحته التحصيلات في نفس الجدول)
// A rep's daily report (one page): the shapes the server returns and the page draws. In order: header, 💰 money,
// 📦 packets and stock count, 👥 customers (sales, then the collections under them in the same table)

// 💰 الفلوس - the money
export interface DayReportMoney {
  cash: number; // 💵 نقدي معاه = نقدي البيع + نقدي التحصيل - cash sales + cash collections
  vodafone: { total: number; wallets: { label: string; amount: number }[] }; // 📱 كل محفظة بمبلغها - each wallet with its amount
  instapay: number; // 🏦
  credit: number; // 📒 آجل النهارده: الباقي من بيع النهارده بس - the unpaid part of today's sales only
  other: number; // دفعات بحساب مش معروف (نادر) - payments to an unknown account (rare)
  // 🧮 الإجماليات (نفس القواعد: التصحيحات على يوم الفاتورة، الملغي مش داخل) - the totals (same rules)
  salesCash: number; // 🧾 نقدي من بيع النهارده بس - cash from today's sales only
  collections: { total: number; count: number; cash: number; vodafone: number; instapay: number; other: number }; // 💵 تحصيلات (من غير بيع) بكل طريقة - collections per method
  discounts: { total: number; invoices: number; collections: number }; // 🏷️ خصومات النهارده (فواتير + خصم تسوية في التحصيل) - today's discounts
  totalIn: number; // 💰 إجمالي الفلوس اللي دخلت = نقدي + فودافون + انستاباي (بيع + تحصيل) - all money in
  // 📒 مديونية عملاء التقرير كلها بعد اليوم (null = مش متاحة) - the report customers' total debt after the day (null = unavailable)
  debt: { total: number; customers: number; credit: number } | null;
}

// 📦 صنف: الحمولة (صافي اليوم: أول اليوم + التحميل − التفريغ) | المباع | الجرد (= الحمولة − المباع، اللي لازم يفضل في العربية)
// A product type: load (the day's net: start + loads − unloads) | sold | count (= load − sold, what must remain in the truck)
// 🌙 تحميل بالليل: before = اللي قبل اليوم (جوه الحمولة)، after = بتاع الليلة دي (محسوب لبكرة، مش في الحمولة ولا الجرد)
// Evening loads: before = the previous evening's (inside the load), after = this evening's (tomorrow's: in neither load nor count)
export interface NightLoad {
  title: string;
  rows: { label: string; qty: number }[];
  total: number;
}
export interface DayReportStockRow {
  label: string;
  load: number;
  sold: number;
  count: number;
}

// 💳 دفعة محسوبة على اليوم في صف: منها الكروت كلها بتتجمع - a payment counted on the day in a row: every card sums these
export interface DayPay {
  kind: "cash" | "vodafone" | "instapay" | "other";
  wallet: string | null;
  amount: number;
}
// 🛡️ فرق في الفحص: مجموع الجدول قصاد الكارت أو قصاد ERPNext (note = السبب بالكلام). diff = الجدول − التاني
// A self-check difference: the table against the card, or against ERPNext (note = the reason in words). diff = table − other
export interface DayReportCheck {
  label: string;
  table: number;
  other: number;
  diff: number;
  against: "card" | "erp";
  note?: string;
}

// 👥 سطر في جدول العملاء: بيعة أو 💵 تحصيل - a customers-table row: a sale or a collection
export interface DayReportRow {
  kind: "sale" | "return" | "collection";
  id: string; // الفاتورة / رقم الإيصال - the invoice / receipt number
  time: string; // HH:mm
  customer: string;
  cust: string; // كود العميل في ERPNext (للمديونية) - the ERPNext customer id (for the debt)
  items: string | null; // "صغير 1 · وسط 3 · كبير 14"
  price?: string | null; // 💲 سعر الباكت اللي اتباع بيه: "530" / "كبير 530 · 2 كيلو 630" (بيع بس - sales only)
  packets: number | null;
  amount: number | null; // إجمالي الفاتورة - the invoice total
  // المدفوع = مجموع pays: اللي محسوب على اليوم ده بس (اللي اتدفع بعده بيبان في later ومحسوب على يومه هو)
  // paid = the sum of pays: only what counts on this day (paid later = shown in later, counted on its own day)
  paid: number;
  pays: DayPay[];
  payText: string; // "5,000 فودافون (زياد) + 4,300 نقدي" / "—"
  discount: number; // 🏷️ خصم الفاتورة / خصم تسوية في التحصيل - the invoice's discount / a collection's settlement discount
  credit: number | null; // آجل من البيعة دي يومها (المبلغ − المدفوع) - this sale's credit on the day (amount − paid)
  debtBefore: number | null;
  debtAfter: number | null; // مديونية العميل كلها بعدها - the customer's whole debt after it
  addOnOf: string | null; // ➕ إضافة على فاتورة - an add-on to an invoice
  // ✏️ معدّلة: اللي اتغير في الفاتورة بعد اليوم ده (الخصم، آجل ← مدفوع، الطريقة، مرتجع، دفعة بعدين) - what changed after that day
  edited: string[] | null;
  // 💵 اتدفع على الفاتورة بعد اليوم ده (محسوب على يوم الدفع مش هنا) - paid on it after this day (counted on that day, not here)
  later?: string[] | null;
  // ⚠️ المبلغ مش بيساوي المدفوع + آجل: الفرق بالكلام (null = مظبوط) - amount ≠ paid + credit: the difference in words (null = fine)
  check?: string | null;
}
// 🧷 دفعة زيادة / مكررة في خزنته: مش سطر في التقرير، بتبان فوقه بس للي يقدر يصلّحها. invoice = الفاتورة الملغية اللي سابتها
// An extra / duplicate payment in his box: never a report row, only listed above it for whoever can fix it. invoice = the gone one that left it
export interface DayReportFix {
  payment: string;
  customer: string;
  amount: number;
  on: string | null; // الفاتورة اللي هي زيادة عليها - the invoice it duplicates
  invoice: string | null;
}

export interface DayReport {
  rep: { id: string; name: string; van: string; line: string; phone: string | null; factory: boolean };
  date: string; // YYYY-MM-DD
  generatedAt: string; // ISO
  money: DayReportMoney;
  stock: { rows: DayReportStockRow[]; total: Omit<DayReportStockRow, "label">; before?: NightLoad; after?: NightLoad } | null; // null = المصنع / مش متاح - the factory / unavailable
  rows: DayReportRow[]; // البيع بالوقت، وبعده التحصيلات بالوقت - sales by time, then collections by time
  totals: { packets: number; amount: number; paid: number; credit: number; collections: number; collectionsCount: number; invoices: number };
  fixes: DayReportFix[];
  checks: DayReportCheck[]; // 🛡️ فحص السيرفر مع ERPNext (فاضي = مظبوط) - the server's check against ERPNext (empty = fine)
  sources?: { retail: FactorySide; main: FactorySide } | null; // 🏪🏭 المصنع: قطاعي / رئيسي (باكتات وشكاير وأكياس)، لما يبقى فيه بيع قطاعي بس - the factory: retail / main, only when there are retail sales
  notes: string[]; // حاجات مش متاحة - parts that couldn't be read
}
