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
  | "charcoal"
  | "sacks"
  | "vehicleMaint"
  | "factoryMaint"
  | "expenses";

export interface SummaryCircle {
  value: number | null; // الفترة دي - this period
  prev: number | null; // نفس الفترة الشهر اللي فات (الشهر الحالي = لحد نفس اليوم) - last month's matching period
  pct: number | null; // نسبة التغيير (null = مفيش أساس) - percent change (null = nothing to compare)
  split?: { reps: number; factory: number }; // الباكت المبيوع: المناديب (عربياتهم) + المصنع (أي بيع تاني) - packets sold: reps (vans) + factory (any other sale)
  extra?: { label: string; value: number; unit?: string }; // سطر صغير جوه الدايرة (زي عدد الطرحات) - a small inner line
}

export interface MonthSummary {
  month: string; // YYYY-MM
  today: string;
  isCurrent: boolean;
  updatedAt: string;
  circles: Record<CircleId, SummaryCircle | null>; // null = الرقم ده فشل - this number failed
  wood: { types: { name: string; qty: number }[]; unit: string } | null; // رصيد الخشب دلوقتي - wood stock now
  // تفاصيل إجمالي الوارد / المنصرف لكل حساب (بتتطبع في الكونسول للمراجعة) - the in / out breakdown per account (console)
  money?: MoneyBreakdown | null;
}

// gross = كل المدين / الدائن على الحساب، transfer = اللي منه كان تحويل بين حساباتنا، in / out = الباقي (داخل في الإجمالي)
// gross = all debits / credits on the account, transfer = the part that was a move between our own accounts,
// in / out = the rest (counted in the totals)
export interface MoneyAccountRow {
  account: string;
  grossIn: number;
  grossOut: number;
  transferIn: number;
  transferOut: number;
  in: number;
  out: number;
}
export interface MoneyBreakdown {
  from: string;
  to: string;
  totalIn: number;
  totalOut: number;
  transfers: number; // مجموع التحويلات الداخلية اللي اتشالت - the internal transfers left out
  accounts: MoneyAccountRow[];
}
