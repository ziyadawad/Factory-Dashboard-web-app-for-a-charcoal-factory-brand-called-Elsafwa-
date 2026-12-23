// 🖨️ تقرير يوم المندوب (صفحة واحدة): الأنواع اللي السيرفر بيرجعها وصفحة التقرير بترسمها
// A rep's daily report (one page): the shapes the server returns and the report page draws

export interface DayReportInvoice {
  id: string;
  time: string; // HH:mm (posting_time)
  customer: string;
  area: string | null;
  items: string; // "صغير 10 · وسط 5" (نفس أعمدة لوحة التفاصيل - the details panel's columns)
  packets: number;
  total: number; // grand total بعد الخصم - after the discount
  discount: number;
  paid: number; // اللي اتدفع يوم الفاتورة (من غير التحويل الآجل) - paid on the invoice's day (not the later transfer)
  remaining: number;
  method: string; // "نقدي" / "فودافون كاش — كاش كريم عوض" / "آجل" / "نقدي + آجل"
  transfer: { expected: number; approved: number; pending: number } | null; // ⏳ تحويل آجل
  isReturn: boolean;
  addOnOf: string | null; // ➕ إضافة على فاتورة <original> (بتتعرض تحتها - shown under it)
}

export interface DayReportCollection {
  receiptNo: string;
  time: string;
  customer: string;
  amount: number; // اللي اتسجل - recorded
  method: string; // "نقدي" / "فودافون كاش — ..." (+ لو متقسم - joined when split)
  parts?: { label: string; amount: number }[]; // ✂️ كل طريقة بمبلغها - every method with its amount
  before: number | null;
  after: number | null;
  failed: number; // متسجلش - not recorded
}

// فلوس دخلت بالطريقة: من البيع + من التحصيل - money in by method: from sales + from collections
export interface DayReportMoney {
  key: string; // "نقدي" / "فودافون كاش — كاش كريم عوض" / "انستاباي — ..."
  kind: "cash" | "vodafone" | "instapay" | "other";
  sales: number;
  collections: number;
  total: number;
}

export interface DayReportStockMove {
  id: string;
  time: string;
  kind: "load" | "unload" | "other"; // تحميل (داخل العربية) / تفريغ (خارج منها) - into / out of the van
  other: string; // المخزن التاني - the other warehouse
  items: string; // "وسط 40 · كبير 20"
  qty: number;
}

export interface DayReport {
  rep: { id: string; name: string; van: string; line: string; factory: boolean };
  date: string; // YYYY-MM-DD
  generatedAt: string; // ISO
  // نفس أرقام صف اليوم في لوحة التفاصيل بالظبط - exactly the day row of the details panel
  summary: {
    packets: number;
    amount: number;
    discount: number;
    customers: number;
    invoices: number; // فواتير البيع (من غير المرتجعات) - sale invoices (no returns)
    returns: number;
    moneyIn: number; // كل الفلوس اللي دخلت: مدفوع الفواتير + التحصيلات + التحويلات اللي اتأكدت - all money in
    remaining: number; // الباقي على العملاء (آجل) - left on customers (credit)
    collections: { count: number; amount: number };
    cashWithRep: number; // نقدي المفروض مع المندوب - the cash the rep should hold
  };
  columns: { label: string; value: number }[]; // الأصناف اللي اتباعت (اللي فيها بيع بس) - products sold (non-zero only)
  invoices: DayReportInvoice[]; // الإضافات بعد الأصلية على طول - add-ons right after their original
  collections: DayReportCollection[] | null; // null = سجل التحصيلات مش متاح - the log isn't available
  money: DayReportMoney[];
  transfers: { expected: number; approved: number; pending: number; count: number };
  truck: { moves: DayReportStockMove[]; stock: { name: string; qty: number }[] | null; stockTotal: number | null } | null; // null = المصنع - the factory
  notes: string[]; // حاجات مش متاحة (مثلا التحصيلات) - parts that couldn't be read
}
