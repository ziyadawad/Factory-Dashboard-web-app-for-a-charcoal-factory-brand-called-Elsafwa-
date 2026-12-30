// 🛍️ اسم الشيكارة على الشاشة والفاتورة من غير تكرار («شيكارة فحم برتقال ناعم» ← «برتقال ناعم»)، ولون نوعها
// A sack's short name on screen (no repeated words) and its kind's colour (browser + server)
// 🖤 «درس» مش «ضرس» (الكود القديم في ERPNext بيفضل زي ما هو) - spelled «درس»; ERPNext's old codes stay
export const darsText = (name: string) => name.replace(/ضرس/g, "درس");
export const sackText = (name: string) => darsText(name).replace(/\s+/g, " ").trim();
export const sackShort = (name: string) => sackText(name).replace(/^شيكار[ةه]\s+/, "").replace(/^فحم\s+/, "").replace(/زايتون/, "زيتون").trim();
// برتقال أخضر، مانجو برتقاني، جازوارينا أسود، بلدي رمادي، والباقي كل نوع بلونه - برتقال green, مانجو orange, جازوارينا black, بلدي gray, each other type its own
const COLORS: [RegExp, string][] = [
  [/برتقال/, "#15803D"],
  [/مانج/, "#EA580C"],
  [/جازوارينا/, "#111111"],
  [/بلدي/, "#6B7280"],
  [/جواف/, "#DB2777"],
  [/زا?يتون/, "#6B7A12"],
  [/درس|ضرس/, "#1F2937"],
  [/توت/, "#7E22CE"],
  [/فواكه/, "#B91C1C"],
];
export const sackColor = (name: string) => COLORS.find(([re]) => re.test(name))?.[1] ?? "#92400E";
// النوع ودرجته على الشيكارة: «برتقال» و«خشن» - the type and its grade, as written on the sack: «برتقال», «خشن»
export function sackLabel(name: string): { type: string; grade: string } {
  const grade = /ناعم|خشن|تصدير/.exec(name)?.[0] ?? "";
  const type = sackShort(name).replace(/ناعم|خشن|تصدير|مكمورة|مصنع/g, "").replace(/زايتون/, "زيتون").replace(/\s+/g, " ").trim();
  return { type: type || "فحم", grade };
}
// كلام «3 شكاير» - "3 sacks" in words
export const sackCount = (n: number) => `${n.toLocaleString("en-US")} شيكارة`;

// 💰 حساب فاتورة الشكاير (الموبايل والسيرفر نفس الحساب): كل سطر × سعره، من غير شرايح - the sack invoice's math (phone and server):
// each line × its price, no tiers
export function sackTotals(items: { code: string; qty: number; rate: number | null }[]) {
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const lines = items.map((i) => ({ ...i, rate: r2(i.rate ?? 0), amount: r2(i.qty * r2(i.rate ?? 0)) }));
  return { lines, total: r2(lines.reduce((s, l) => s + l.amount, 0)) };
}
