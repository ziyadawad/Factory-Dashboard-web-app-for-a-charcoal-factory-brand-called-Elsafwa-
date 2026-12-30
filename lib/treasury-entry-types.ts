// ➕ تدخيل خزنة: الأنواع المشتركة - a manual main-treasury entry: the shared types
export type EntryKind = "in" | "out"; // وارد / صارف - in / out
export type PartyType = "Customer" | "Supplier" | "Employee";
export interface EntryAccount {
  name: string; // اسمه الكامل في ERPNext - its full ERPNext name
  used: number; // كام مرة في آخر القيود على الخزنة - times in the latest entries on the treasury
  party: PartyType | null; // محتاج طرف - it needs a party
  parties: { id: string; name: string }[]; // الأكتر استخدام - the most used
  costCenter: string;
}
export interface EntryOptions {
  today: string;
  treasury: string;
  balance: number;
  accounts: EntryAccount[];
  costCenters: string[];
  scanned: number; // اتقرا كام قيد - how many entries were read
}
export interface EntryLine {
  key: string; // بيمنع التكرار - stops duplicates
  kind: EntryKind;
  account: string;
  party: string | null;
  amount: number;
  note: string;
  costCenter: string;
}
export interface EntryPreview {
  date: string;
  before: number;
  after: number;
  lines: { key: string; debit: string; credit: string; party: string | null; amount: number; note: string; costCenter: string; warning: string | null }[];
  warnings: string[];
}
export interface EntryResult {
  saved: { key: string; name: string; url: string }[];
  failed: { key: string; error: string }[];
}
export const shortName = (a: string) => a.replace(/ - AC$/, "").replace(/^\d+ - /, "");
