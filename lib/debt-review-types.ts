// أنواع «⚠️ مديونيات مش في الكشف» (المتصفح والسيرفر) - types of the "debts not on the sheet" list (browser and server)
export interface DebtReviewDoc {
  name: string;
  date: string;
  amount: number;
  url: string;
}
export interface DebtReviewLine {
  customer: string;
  debt: number; // دلوقتي (بالسالب = ليه فلوس) - now (negative = in credit)
  debtAtSheet: number; // آخر يوم الكشف - at the end of the sheet's day
  lastInvoice: DebtReviewDoc | null;
  lastPayment: DebtReviewDoc | null;
}
export interface DebtReviewPreview {
  customer: string;
  date: string;
  before: number; // الرصيد آخر اليوم ده - the balance at the end of that day
  amount: number; // المبلغ الصح - the right amount
  diff: number;
  now: number;
  after: number; // المديونية النهارده بعد القيد - today's debt after the JE
}
