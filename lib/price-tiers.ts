// 📉 سلّم الأسعار بالكمية: نفس الحساب على /prices وتطبيق الفواتير والسيرفر. الأرقام نفسها في config (prices.versions) بس، ومفيش هنا أي import
// من config عشان ميتبعتش للمتصفح. الشريحة = مجموع باكتات المجموعة كلها في السلة، وسعرها على كل باكتات المجموعة
// The quantity tiers: the same math on /prices, in the invoice app and on the server. The numbers live only in config
// (prices.versions); config is not imported here, so it never reaches the /prices browser. The tier = the group's total packets in the cart, and its
// price applies to every packet of the group
export type Tier = { from: number; price: number };
export type TierGroup = { id: string; name: string; short: string; tiers: Tier[] };
export type Priceable = { id: string; name: string; price: number; group?: string }; // price = من غير خصم - before any discount
export type PricedLine = { id: string; name: string; qty: number; base: number; price: number; total: number; saved: number; tier?: string; group?: string };
export type GroupState = { group: TierGroup; count: number; at: number; next: { need: number; price: number; progress: number } | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

// "1-9" … "150+" (آخر شريحة = من كام وطالع - the last tier = from N up)
export const tierRange = (tiers: Tier[], i: number) => (tiers[i + 1] ? `${tiers[i].from}-${tiers[i + 1].from - 1}` : `${tiers[i].from}+`);
export const bestPrice = (g: TierGroup) => g.tiers[g.tiers.length - 1].price;

export function groupState(group: TierGroup, count: number): GroupState {
  let at = 0;
  group.tiers.forEach((t, i) => count >= t.from && (at = i));
  const next = group.tiers[at + 1];
  const from = group.tiers[at].from;
  return { group, count, at, next: next ? { need: next.from - count, price: next.price, progress: (count - from + 1) / (next.from - from + 1) } : null };
}

export function priceCart(items: { product: Priceable; qty: number }[], groups: TierGroup[]) {
  const states = groups.map((g) => groupState(g, items.reduce((n, i) => n + (i.product.group === g.id ? i.qty : 0), 0)));
  const lines = items.map(({ product: p, qty }): PricedLine => {
    const s = states.find((x) => x.group.id === p.group);
    const price = s ? s.group.tiers[s.at].price : p.price;
    return { id: p.id, name: p.name, qty, base: p.price, price, total: round2(price * qty), saved: round2((p.price - price) * qty), ...(s ? { tier: tierRange(s.group.tiers, s.at), group: s.group.id } : {}) };
  });
  const sum = (pick: (l: PricedLine) => number) => round2(lines.reduce((t, l) => t + pick(l), 0));
  return { lines, states, total: sum((l) => l.total), saved: sum((l) => l.saved) };
}

// "باكت واحد" / "باكتين" / "3 باكتات" / "15 باكت"
export const packetsText = (n: number) => (n === 1 ? "باكت واحد" : n === 2 ? "باكتين" : `${n} ${n <= 10 ? "باكتات" : "باكت"}`);
