// ملخص الشهر (من كارت "ملخص الشهر" في صفحة البداية): دواير كبيرة لكل رقم + مجموعة دواير صغيرة لرصيد الخشب
// The month summary (from the launcher's "ملخص الشهر" tile): big circles, one per number, plus a group of small
// circles for the wood stock by type

export type CircleId =
  | "packets"
  | "salesValue"
  | "collected"
  | "woodIn"
  | "woodUsed"
  | "production"
  | "charity"
  | "vehicleMaint"
  | "factoryMaint"
  | "expenses";

export interface SummaryCircle {
  value: number | null; // الفترة دي - this period
  prev: number | null; // نفس الفترة الشهر اللي فات (الشهر الحالي = لحد نفس اليوم) - last month's matching period
  pct: number | null; // نسبة التغيير (null = مفيش أساس) - percent change (null = nothing to compare)
  extra?: { label: string; value: number; unit?: string }; // سطر صغير جوه الدايرة (زي عدد الطرحات) - a small inner line
  parts?: SummaryPart[]; // التقسيم (المحصّل / المصروفات) - the split (collections / expenses)
}

// جزء من التقسيم: الاسم واللون من الكونفج - a slice of the split: label and color from the config
export interface SummaryPart {
  label: string;
  color: string;
  value: number;
  pct: number; // من الإجمالي - share of the total
}

export interface MonthSummary {
  month: string; // YYYY-MM
  today: string;
  isCurrent: boolean;
  updatedAt: string;
  circles: Record<CircleId, SummaryCircle | null>; // null = الرقم ده فشل - this number failed
  wood: { types: { name: string; qty: number }[]; unit: string } | null; // رصيد الخشب دلوقتي - wood stock now
}
