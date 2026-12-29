// 💰 الأسعار بتاريخ السريان: المصدر الوحيد هو config (prices.versions)، ونفس الدوال على /prices وعلى تطبيق الفواتير وعلى السيرفر.
// النسخة الشغالة = آخر effectiveFrom بدأ (بتوقيت القاهرة). قبل أول نسخة: تطبيق الفواتير ماشي بأسعار ERPNext زي ما كان
// متستوردش الملف ده في كومبوننت على /prices (بيستورد config) - do not import this in a /prices client component (it imports config)
// Dated prices: config (prices.versions) is the only source, and /prices, the invoice app and the server share these
// functions. The active version = the latest effectiveFrom already started (Cairo). Before the first one the invoice app
// keeps the ERPNext prices
import { dashboardConfig } from "@/config/dashboard.config";
import { priceCart, type TierGroup } from "./price-tiers";
import { codeOfKey } from "./rep-item-key";
import { isBagKey } from "./retail";
import { sackTotals } from "./sack-text";

const { versions, queuedInvoiceHours } = dashboardConfig.prices;
// sacks = أسعار الشكاير على /prices (اختياري: مش موجود = config) - the sacks' prices on /prices (optional: missing = config)
export type PriceVersion = (typeof versions)[number] & { sacks?: Record<string, number> };
const byDate = (list: PriceVersion[]) => [...list].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
let ORDERED: PriceVersion[] = byDate(versions);
// 💲 النسخ اللي اتعملت من صفحة «إدارة المصنع» (Neon) فوق نسخ config: نفس اليوم = نسخة الصفحة تكسب. السيرفر بيحمّلها قبل أي حساب
// (loadPriceVersions) والموبايل بياخدها مع الأصناف (RepOptions.priceVersions)
// The versions made on the control page (Neon) on top of config's; on the same day the page's wins. The server loads them
// before any math (loadPriceVersions); the phone gets them with the items (RepOptions.priceVersions)
let extraKey = "[]";
export function setExtraVersions(extra: PriceVersion[] | undefined): void {
  const key = JSON.stringify(extra ?? []);
  if (key === extraKey) return;
  extraKey = key;
  const days = new Set((extra ?? []).map((v) => v.effectiveFrom));
  ORDERED = byDate([...versions.filter((v) => !days.has(v.effectiveFrom)), ...(extra ?? [])]);
}
export const allPriceVersions = (): PriceVersion[] => ORDERED;

export const cairoDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(ms));

// النسخة الشغالة يوم date ("YYYY-MM-DD")، null = لسه مفيش - the version active on that day; null = none yet
export const priceVersionOn = (date: string): PriceVersion | null => ORDERED.filter((v) => v.effectiveFrom <= date).pop() ?? null;
// /prices بتعرض أول نسخة حتى قبل ما تبدأ (اتعلنت للعملاء) - /prices shows the first version even before it starts (already announced)
export const publicPriceVersion = (date: string): PriceVersion => priceVersionOn(date) ?? ORDERED[0];

export const versionGroups = (v: PriceVersion): TierGroup[] => v.tierGroups.map(({ id, name, short, tiers }) => ({ id, name, short, tiers }));
export const versionGroupOf = (v: PriceVersion, itemCode: string) => v.tierGroups.find((g) => g.itemCodes.includes(itemCode));
// سعر أول شريحة أو السعر الثابت؛ null = الصنف مش في النسخة - the first tier's price or the fixed one; null = not in the version
export const versionPrice = (v: PriceVersion, itemCode: string): number | null => versionGroupOf(v, itemCode)?.tiers[0].price ?? v.fixed[itemCode] ?? null;

// ===== تطبيق الفواتير - the invoice app =====
// key = مفتاح التطبيق "name:…" دايما (كود لوحده ممكن يتقرا ككود قديم، rep-item-key.ts)، rate = سعر ERPNext. نفس الحساب على الموبايل (عرض) وعلى السيرفر (الفاتورة)
// key = always the "name:…" app key (a bare code could be read as an old one, rep-item-key.ts), rate = the ERPNext price. The same math on the phone (display) and the server (the invoice)
export function priceInvoice(items: { key: string; name: string; qty: number; rate: number | null }[], date: string) {
  const v = priceVersionOn(date);
  return priceCart(
    items.map((it) => {
      const code = codeOfKey(it.key);
      return { qty: it.qty, product: { id: it.key, name: it.name, price: (v && versionPrice(v, code)) ?? it.rate ?? 0, group: v ? versionGroupOf(v, code)?.id : undefined } };
    }),
    v ? versionGroups(v) : []
  );
}

// 🏪 فاتورة القطاعي: الباكتات بنفس شرايح المصنع، والأكياس والشكاير كل سطر × سعره (الأكياس مش بتتعد في الشريحة). ترتيب السطور زي ما هو
// A retail invoice: packets at the factory's own tiers; bags and sacks each line × its price (bags don't count toward a tier). Keeps the line order
export function priceRetailCart(items: { key: string; name: string; qty: number; rate: number | null }[], sacks: boolean, date: string) {
  const flat = (key: string) => sacks || isBagKey(key);
  const tiered = priceInvoice(items.filter((i) => !flat(i.key)), date);
  const plain = sackTotals(items.filter((i) => flat(i.key)).map((i) => ({ code: i.key, qty: i.qty, rate: i.rate })));
  const lines = items.map((i) => {
    const t = tiered.lines.find((l) => l.id === i.key && !flat(i.key));
    if (t) return { code: i.key, name: i.name, qty: t.qty, rate: t.price, base: t.base, amount: t.total };
    const l = plain.lines.find((x) => x.code === i.key)!;
    return { code: i.key, name: i.name, qty: l.qty, rate: l.rate, base: l.rate, amount: l.amount };
  });
  return { lines, states: tiered.states, total: Math.round((tiered.total + plain.total) * 100) / 100 };
}

// يوم تسعير الفاتورة = النهارده. فاتورة اتعملت من غير نت (واتطبعت للعميل) قبل التغيير بتفضل بسعر يومها لو وصلت خلال
// queuedInvoiceHours؛ بعد كده سعر النهارده - an invoice is priced at today's prices. One made offline (and printed for the
// customer) before a change keeps its own day's prices if it arrives within queuedInvoiceHours; later = today's
export function invoicePriceDate(createdAt: unknown, today: string, now: number): string {
  const made = typeof createdAt === "string" ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(made) || made > now || now - made > queuedInvoiceHours * 3_600_000) return today;
  const date = cairoDate(made);
  return date < today ? date : today;
}
