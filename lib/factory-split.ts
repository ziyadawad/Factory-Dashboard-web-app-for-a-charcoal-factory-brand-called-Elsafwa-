// تقسيمة 🏭 المصنع: نفس الأسماء والترتيب في كل الصفحات، ومجموعهم = رقم المصنع بالظبط
// The factory's split: the same names and order on every page; together they are exactly the factory number
import { formatNumber } from "./format";
import type { FactorySplit } from "./types";

export const FACTORY_SPLIT_LABEL: Record<keyof FactorySplit, string> = { distributors: "موزعين", factory: "عملاء المصنع", other: "مبيعات مصنع أخرى" };
const ORDER: (keyof FactorySplit)[] = ["distributors", "factory", "other"];
export const factorySplitText = (s: FactorySplit) => ORDER.map((k) => `${FACTORY_SPLIT_LABEL[k]} ${formatNumber(s[k])}`).join(" · ");

// فحص التطوير: الأخطاء (فاضية = مظبوط) - the dev check: the errors found (empty = all good)
//   المناديب + المصنع = كل باكت الشهر، وأجزاء المصنع = المصنع - reps + factory = the month's packets, and the parts = the factory
export function packetErrors(n: { reps: number; factory: number; total: number; split: FactorySplit }): string[] {
  const parts = ORDER.reduce((t, k) => t + n.split[k], 0);
  return [
    ...(n.reps + n.factory === n.total ? [] : [`reps ${n.reps} + factory ${n.factory} = ${n.reps + n.factory}, but the month total is ${n.total}`]),
    ...(parts === n.factory ? [] : [`distributors ${n.split.distributors} + factory customers ${n.split.factory} + other ${n.split.other} = ${parts}, but the factory is ${n.factory}`]),
  ];
}
