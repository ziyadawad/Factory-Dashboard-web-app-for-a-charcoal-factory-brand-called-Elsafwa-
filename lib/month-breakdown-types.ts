// تفاصيل دايرة من دواير ملخص الشهر (البوب أب لما تدوس على دايرة): الرقم متقسم على أجزائه (تاب أو أكتر)، وكل جزء ليه
// آخر الحركات اللي وراه. "غير مصنف" = الفرق بين إجمالي الدايرة ومجموع الأجزاء (عمره ما بيستخبى)
// A month summary circle broken down (the popup when a circle is tapped): the number split into its parts (one or more
// tabs), each part with the latest entries behind it. "غير مصنف" = the circle total minus the parts (never hidden)
import type { CircleId } from "./month-summary-types";

// دواير رصيد الخشب: "wood:<النوع>" - the wood stock circles: "wood:<type>"
export type BreakdownId = CircleId | `wood:${string}`;

export interface BreakdownEntry {
  date: string; // YYYY-MM-DD
  doc: string; // رقم المستند - the document no.
  desc: string;
  value: number;
}

export interface BreakdownPart {
  name: string;
  value: number;
  unclassified?: boolean; // صف "غير مصنف" - the unclassified row
  count: number; // عدد الحركات كلها (entries = آخر 50 بس) - all entries (entries = the latest 50 only)
  entries: BreakdownEntry[];
}

export interface BreakdownTab {
  id: string;
  title: string;
  parts: BreakdownPart[];
}

export interface MonthBreakdown {
  id: BreakdownId;
  month: string;
  from: string;
  to: string;
  total: number;
  decimals: number;
  unit: string; // وحدة الجزء (ج.م / باكت / طن ...) - the part unit
  tabs: BreakdownTab[];
  note?: string; // سطر صغير بيشرح المصدر - a small line on the source
  updatedAt: string;
}
