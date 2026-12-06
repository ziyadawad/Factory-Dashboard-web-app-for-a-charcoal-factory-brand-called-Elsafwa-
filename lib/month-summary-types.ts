// ملخص الشهر (من كارت "ملخص الشهر" في صفحة البداية): مربع لكل قسم برقم كبير وسطرين ونسبة عن الشهر اللي فات
// The month summary (from the launcher's "ملخص الشهر" tile): one box per area with a big number, two lines and a
// trend vs last month

export type SummaryBoxId =
  | "sales"
  | "collection"
  | "production"
  | "stock"
  | "treasury"
  | "wallets"
  | "suppliers"
  | "charity"
  | "attendance"
  | "customers";

export interface SummaryLine {
  label: string;
  value?: number | null; // رقم (null = مقدرناش نجيبه) - a number (null = could not be read)
  unit?: string;
  text?: string; // كلام بدل الرقم (مثلا اسم المندوب) - text instead of a number (e.g. a rep's name)
}

export interface SummaryBox {
  main: number | null;
  unit: string;
  decimals?: number; // كام رقم بعد العلامة - digits after the point
  lines: SummaryLine[];
  // نسبة التغيير عن نفس الفترة الشهر اللي فات (الشهر الحالي = لحد نفس اليوم). pct null = مفيش أساس للمقارنة.
  // goodWhenUp false = الطلوع وحش (أحمر) زي المديونية. note بدل النسبة لو الرقم لحظي (زي المخازن)
  // Change vs the same period last month (current month = up to the same day). pct null = nothing to compare.
  // goodWhenUp false = going up is bad (red), e.g. debt. note replaces the trend for a point-in-time number (stock)
  trend: { pct: number | null; label?: string; goodWhenUp?: boolean; points?: boolean } | null;
  note?: string;
}

export interface MonthSummary {
  month: string; // YYYY-MM
  today: string;
  isCurrent: boolean;
  updatedAt: string;
  boxes: Record<SummaryBoxId, SummaryBox | null>; // null = القسم ده فشل - this area failed
}
