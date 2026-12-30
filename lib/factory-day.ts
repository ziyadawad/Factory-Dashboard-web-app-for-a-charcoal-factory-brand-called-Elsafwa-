// 🏭 يوم المصنع (الشاشة الرئيسية في تطبيقه): فواتير اليوم (شكاير وباكتات) + التحصيلات + الملخص. قراية بس
// The factory's day (its app's home screen): the day's invoices (sacks and packets) + collections + the summary. Read only
import { erpToday } from "./erp";
import { retailMovesOf } from "./factory-moves";
import { FACTORY } from "./rep-auth";
import { collectionRow, listLiveCollections, METHOD_LABEL, repDayInvoices } from "./rep-sales";
import type { FactoryDay, FactorySide } from "./rep-types";

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function factoryDay(dayRaw: string | null): Promise<FactoryDay> {
  const today = erpToday();
  const day = dayRaw && /^\d{4}-\d{2}-\d{2}$/.test(dayRaw) && dayRaw <= today ? dayRaw : today;
  const [invoices, cols, moves] = await Promise.all([
    repDayInvoices(FACTORY, day),
    listLiveCollections(FACTORY.id, day, day).catch((e) => {
      console.error("[factory] collections failed:", e instanceof Error ? e.message : e);
      return null;
    }),
    retailMovesOf(day).catch((e) => {
      console.error("[factory] retail moves failed:", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  const collections = (cols ?? []).map((c) => collectionRow(c)).filter((c) => c.date === day);
  const live = invoices.filter((i) => !i.cancelled);
  const sum = (f: (i: (typeof live)[number]) => number) => r2(live.reduce((s, i) => s + f(i), 0));
  // نقدي = خزنة / «دفعة» من غير طريقة؛ غير كده محفظة أو تحويل اتأكد - cash = a box or an unnamed payment; the rest = a wallet or a confirmed transfer
  const isCash = (text: string) => text.startsWith(METHOD_LABEL.cash) || text.startsWith("دفعة");
  const side = (source: "retail" | "main"): FactorySide => {
    const own = live.filter((i) => (i.source ?? "main") === source);
    const add = (f: (i: (typeof live)[number]) => number) => r2(own.reduce((s, i) => s + f(i), 0));
    const paid = own.flatMap((i) => i.payments);
    const box = r2(paid.filter((p) => isCash(p.text)).reduce((s, p) => s + p.amount, 0));
    const money = {
      sacks: add((i) => (i.saleKind === "sacks" ? i.total : 0)), packets: add((i) => (i.saleKind === "sacks" ? 0 : i.total)),
      cash: box, wallets: r2(paid.reduce((s, p) => s + p.amount, 0) - box), credit: add((i) => Math.max(0, i.remaining - (i.pendingPay ?? 0))),
    };
    return { money, invoices: own.length, total: add((i) => i.total), packets: add((i) => i.packets), bags: add((i) => i.bags ?? 0), sacks: add((i) => i.sacks ?? 0) };
  };
  const parts = live.flatMap((i) => i.payments);
  const cash = r2(parts.filter((p) => isCash(p.text)).reduce((s, p) => s + p.amount, 0));
  return {
    day,
    today,
    invoices,
    collections,
    moves: moves ?? [],
    movesOk: moves !== null,
    collectionsOk: cols !== null,
    summary: {
      invoices: live.length,
      sacks: sum((i) => i.sacks ?? 0),
      packets: sum((i) => i.packets),
      total: sum((i) => i.total),
      sacksTotal: sum((i) => (i.saleKind === "sacks" ? i.total : 0)),
      packetsTotal: sum((i) => (i.saleKind === "sacks" ? 0 : i.total)),
      cash,
      wallets: r2(parts.reduce((s, p) => s + p.amount, 0) - cash),
      credit: sum((i) => Math.max(0, i.remaining - (i.pendingPay ?? 0))),
      collected: r2(collections.reduce((s, c) => s + c.amount, 0)),
      collections: collections.filter((c) => c.amount > 0).length,
      bags: sum((i) => i.bags ?? 0),
      retail: side("retail"),
      main: side("main"),
    },
  };
}
