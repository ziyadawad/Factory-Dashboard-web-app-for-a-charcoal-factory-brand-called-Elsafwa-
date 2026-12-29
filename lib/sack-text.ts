// 🛍️ اسم الشيكارة على الشاشة والفاتورة من غير تكرار («شيكارة فحم برتقال ناعم» ← «برتقال ناعم»)، ولون نوعها
// A sack's short name on screen (no repeated words) and its kind's colour (browser + server)
export const sackText = (name: string) => name.replace(/\s+/g, " ").trim();
export const sackShort = (name: string) => sackText(name).replace(/^شيكار[ةه]\s+/, "").replace(/^فحم\s+/, "").replace(/زايتون/, "زيتون").trim();
const COLORS: [RegExp, string][] = [
  [/برتقال/, "#F97316"],
  [/جازوارينا/, "#22C55E"],
  [/مانج/, "#F5B800"],
  [/جواف/, "#F472B6"],
  [/زا?يتون/, "#A3B83A"],
  [/درس|ضرس/, "#94A3B8"],
  [/توت/, "#A855F7"],
];
export const sackColor = (name: string) => COLORS.find(([re]) => re.test(name))?.[1] ?? "#FB923C";
// كلام «3 شكاير» - "3 sacks" in words
export const sackCount = (n: number) => `${n.toLocaleString("en-US")} شيكارة`;

// 💰 حساب فاتورة الشكاير (الموبايل والسيرفر نفس الحساب): كل سطر × سعره، من غير شرايح - the sack invoice's math (phone and server):
// each line × its price, no tiers
export function sackTotals(items: { code: string; qty: number; rate: number | null }[]) {
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const lines = items.map((i) => ({ ...i, rate: r2(i.rate ?? 0), amount: r2(i.qty * r2(i.rate ?? 0)) }));
  return { lines, total: r2(lines.reduce((s, l) => s + l.amount, 0)) };
}
