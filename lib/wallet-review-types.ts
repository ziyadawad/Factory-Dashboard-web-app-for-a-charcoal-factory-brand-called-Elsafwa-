// 🔍 مراجعة المحفظة مع الإكسل: الأنواع المشتركة - reviewing a wallet against its Excel: the shared types
export type Dir = "in" | "out"; // وارد / منصرف
export interface ExcelLine { key: string; sheet: string; row: number; date: string; dir: Dir; amount: number; text: string; hint?: string }
export interface SystemLine {
  key: string;
  voucher: string;
  url: string;
  date: string;
  dir: Dir;
  amount: number;
  text: string; // العميل / المورد / البيان - the party or the note
  rep: string | null;
  pending?: true; // 📥 لسه مستني التأكيد - not confirmed yet
  spare?: true; // تأكيد زيادة لنفس الدفعة: آخر حاجة تتطابق - an extra confirmation of one receipt: matched last
  hint?: string;
}
export interface MatchRow {
  excel: ExcelLine[];
  system: SystemLine[];
  kind: "single" | "excelGroup" | "systemGroup"; // excelGroup = سطر إكسل بكذا حركة - one Excel line = several movements
  edge?: true; // حتة منها برّه الفترة - part of it is outside the period
  rep?: true; // المندوب مختلف: راجعها - a different rep: worth a look
}
export interface Totals { opening: number; in: number; out: number; closing: number }
export interface ReviewResult {
  wallet: string;
  label: string;
  account: string;
  erp: string; // أول لينك ERPNext - the ERPNext base URL
  file: string;
  sheets: { name: string; closing: number }[];
  from: string;
  to: string;
  at: string;
  by: string;
  excel: Totals;
  system: Totals;
  diff: number; // رصيد الإكسل − رصيد السيستم - Excel balance − system balance
  pending: { count: number; amount: number }; // جوه أرقام السيستم - already inside the system's numbers
  holding: { account: string; balance: number; extra: number } | null; // «تحت التأكيد»، وextra = اللي مالوش دفعة مستنية - extra = not explained by waiting receipts
  matched: MatchRow[];
  excelOnly: ExcelLine[];
  systemOnly: SystemLine[];
  warnings: string[];
}
export interface SheetInfo { name: string; lines: number; from: string | null; to: string | null; closing: number }
export interface ReviewState { sheets: string[]; result: ReviewResult | null; ignored: Record<string, { by: string; at: string }> }
