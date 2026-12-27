// 💳 تفاصيل مدين (الأنواع المشتركة بين السيرفر والشاشة) - a debtor's details (types shared by the server and the screen)
export type DebtorKind = "opening" | "given" | "repaid" | "settlement" | "invoice";
export const DEBTOR_KIND: Record<DebtorKind, string> = { opening: "رصيد افتتاحي", given: "اتصرفله", repaid: "دفع جزء", settlement: "تسوية", invoice: "فاتورة" };
export const DEBTOR_DOC: Record<string, string> = { "Journal Entry": "قيد يومية", "Payment Entry": "سند دفع / قبض", "Sales Invoice": "فاتورة بيع" };

export interface DebtorMove {
  doctype: string;
  name: string;
  date: string;
  kind: DebtorKind;
  cancelled: boolean;
  replacedBy: string | null; // النسخة المعدلة بدل الملغي - the amended copy that replaced it
  note: string;
  against: string; // الحساب / الطرف المقابل - the other side
  debit: number;
  credit: number;
  balance: number | null; // null = ملغي - cancelled
  by: string;
  manual: boolean; // اتعمل يدوي على ERPNext (مش من أبلكيشناتنا) - made by hand in ERPNext, not by our apps
  created: string;
  url: string;
}
export interface DebtorDetails {
  party: string;
  account: string;
  balance: number; // نفس رقم الدايرة (طلب مستقل) - the circle's number (a separate request)
  diff: number; // آخر رصيد في الجدول − رقم الدايرة - the last running balance − the circle
  first: string | null;
  last: string | null;
  given: number;
  repaid: number;
  future: number; // حركات بتاريخ بعد النهارده (مش في الدايرة) - moves dated after today (not in the circle)
  moves: DebtorMove[];
}

export type DebtorAction = "pay" | "give" | "edit" | "cancel" | "settle";
export interface DebtorRequest {
  action: DebtorAction;
  party: string;
  preview?: boolean;
  key?: string; // للجديد: الإعادة بترجّع نفس القيد - for new entries: a retry returns the same one
  expect?: number; // الرصيد اللي اتعرض في المعاينة - the balance shown in the preview
  amount?: number;
  date?: string;
  account?: string;
  note?: string;
  reason?: string;
  doctype?: string;
  name?: string;
}
export interface DebtorPreview {
  title: string;
  balance: { before: number; after: number };
  changes: { label: string; before: string; after: string }[];
  docs: { op: "create" | "cancel" | "amend"; doctype: string; name: string | null; text: string; url: string | null }[];
  accounts: { account: string; before: number; after: number }[];
  manualBy: string | null; // المستند يدوي: مين عمله - a hand-made document: who made it
  warnings: string[];
}
export interface DebtorOptions {
  treasuries: string[];
  accounts: string[];
  writeOff: string | null;
}
