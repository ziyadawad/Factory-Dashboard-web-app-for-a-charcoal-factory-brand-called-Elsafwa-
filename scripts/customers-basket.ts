// 🗑️ السلة لكل خط (نفس الحسبة اللي في الصفحة: lib/customer-basket.ts) - قراية بس
// The basket per route (the same rule as the page) - read-only
//   npm run customers:basket
import { dashboardConfig } from "../config/dashboard.config";
import { BASKET_TABS, basketTabsOf, type BasketTab } from "../lib/customer-basket";
import { customerStore } from "../lib/customer-store";
import { customerRows } from "../lib/customers";
import { isMisfit, moveRow } from "../lib/customer-insights";

export async function main() {
  const cfg = dashboardConfig.customers;
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const [{ states }, drafts] = await Promise.all([store.list(), store.drafts()]);
  const { rows } = await customerRows();
  // النقل اللي لسه متسجلش بيتطبق زي الصفحة - pending moves apply as on the page
  const moveTo = new Map(drafts.filter((d) => d.fields.rep && !d.sheet?.includes("rep")).map((d) => [d.id, d.fields.rep!]));
  const live = rows.map((r) => (moveTo.has(r.id) ? moveRow(r, moveTo.get(r.id)!) : r));
  const marks = new Map(states.map((x) => [x.id, x.state]));
  const held = new Map(states.map((x) => [x.id, x.tabs ?? []]));
  const pad = (v: unknown, n: number) => String(v).padStart(n);
  console.log(`\n${"الخط".padEnd(8)} ${pad("في الخط", 8)} ${pad("السلة", 6)}  ${BASKET_TABS.map((t) => `${t.icon} ${t.label}`).join(" | ")}`);
  for (const rt of cfg.routes) {
    const own = live.filter((r) => !r.isDistributor && !isMisfit(r) && r.repId === rt.repId);
    const tabs = new Map(own.map((r) => [r.id, basketTabsOf(r, marks.get(r.id), cfg.status.stoppedDays, true, held.get(r.id))]));
    const inBasket = own.filter((r) => tabs.get(r.id)!.length > 0);
    const n = (k: BasketTab) => inBasket.filter((r) => tabs.get(r.id)!.includes(k)).length;
    console.log(`${rt.name.padEnd(8)} ${pad(own.length - inBasket.length, 8)} ${pad(inBasket.length, 6)}  ${BASKET_TABS.map((t) => pad(n(t.key), 4)).join(" | ")}`);
  }
  console.log(`\n(في الخط = بياناته كاملة واشترى آخر ${cfg.status.stoppedDays} يوم، أو «↩ استرجاع». عميل ناقصه كذا حاجة بيتعد في كل تاب)`);
}
