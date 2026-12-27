// 📄 كشف حساب عميل: الأنواع المشتركة بين السيرفر والشاشة والإكسيل - customer account statement: types shared by the server, screen and Excel
export type StatementKind = "opening" | "invoice" | "return" | "payment" | "refund" | "discount" | "settlement";
export const STATEMENT_KIND_LABEL: Record<StatementKind, string> = {
  opening: "رصيد افتتاحي",
  invoice: "فاتورة",
  return: "مرتجع",
  payment: "تحصيل",
  refund: "رد فلوس",
  discount: "خصم",
  settlement: "تسوية",
};
export type StatementItem = { code: string; name: string; qty: number; unit: string; packets: number; price: number; total: number };
export type StatementRow = {
  key: string;
  date: string; // YYYY-MM-DD
  kind: StatementKind;
  label?: string; // اسم النوع لو غير المعتاد (كشف مدين) - the type's name when not the usual one (a debtor's statement)
  doc: string;
  text: string; // البيان - the description
  debit: number; // مدين (عليه) - owed by him
  credit: number; // دائن (دفع) - paid / credited
  balance: number; // الرصيد بعده - the balance after it
  packets: number; // للفواتير (المرتجع بالسالب) - for invoices (a return is negative)
  items: StatementItem[];
  itemsDiscount: number; // خصم على الفاتورة نفسها - a discount on the invoice itself
};
export type Statement = {
  debtor?: true; // 💳 كشف مدين متنوع، مش عميل - a sundry debtor's statement, not a customer's
  customer: { id: string; name: string; phone: string | null; address: string | null; area: string | null; rep: string | null };
  from: string;
  to: string;
  today: string;
  generatedAt: string;
  opening: number;
  closing: number;
  rows: StatementRow[];
  totals: {
    debit: number;
    credit: number;
    sales: number;
    invoices: number;
    packets: number; // بعد المرتجع - net of returns
    returnedPackets: number;
    otherUnits: { unit: string; qty: number }[]; // شكاير وغيرها (مش باكت) - sacks etc. (not packets)
    paid: number;
    methods: { label: string; amount: number }[];
    returns: number;
    discounts: number; // خصومات مسجلة لوحدها - discounts posted on their own
    invoiceDiscounts: number; // خصم متخصم جوه الفواتير (متحسب في صافي المبيعات) - already inside the invoices' net
    settlements: number; // بالموجب = زودت المديونية - positive = raised the debt
  };
  // الفحص: رصيد ERPNext في آخر يوم (طلب مستقل) لازم = رصيد آخر المدة - ERPNext's balance on the last day (a separate request)
  check: { erp: number; ok: boolean; problem: string | null };
  otherAccounts: { account: string; balance: number }[]; // رصيد على حسابات تانية (مش في الكشف) - balances on other accounts (not included)
};

const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
export const statementFileName = (s: Pick<Statement, "customer" | "from" | "to">) => `كشف-حساب-${safe(s.customer.name)}-${s.from}-${s.to}`;
