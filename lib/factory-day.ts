// 🏭 يوم المصنع (الشاشة الرئيسية في تطبيقه): فواتير اليوم (شكاير وباكتات) + التحصيلات + الملخص. قراية بس
// The factory's day (its app's home screen): the day's invoices (sacks and packets) + collections + the summary. Read only
import { erpPost, erpToday } from "./erp";
import { isCollectionPayment } from "./leftover-money";
import { retailMovesOf } from "./factory-moves";
import { FACTORY } from "./rep-auth";
import { waStates } from "./factory-wa";
import { collectionRow, forgetRepLists, listLiveCollections, METHOD_LABEL, repDayInvoices } from "./rep-sales";
import { accountBalances } from "./rep-treasury";
import type { FactoryDay, FactorySide } from "./rep-types";

const r2 = (n: number) => Math.round(n * 100) / 100;
const BOX = FACTORY.cashAccount ?? "";

// 💼 النقدي اللي المفروض دخل خزنة المصنع يوم date من سجلاته: نقدي فواتير اليوم + التحصيل النقدي + دفعات اليوم على فواتير أيام
// تانية (من ERPNext على طول). بيتقارن بكشف الخزنة قبل التوريد، زي تقرير اليوم بتاع المندوب
// The cash the factory's box should have taken that day, from its own records: the day's invoices' cash + cash collections +
// that day's payments on other days' invoices (entered in ERPNext). Compared with the box ledger before a deposit, as a rep's report is
export async function factoryBoxCash(date: string): Promise<number> {
  const box = BOX;
  const PER = "`tabPayment Entry Reference`";
  forgetRepLists(FACTORY.id);
  const [invoices, cols, pays] = await Promise.all([
    repDayInvoices(FACTORY, date),
    listLiveCollections(FACTORY.id, date, date),
    erpPost<{ message: { name: string; inv: string; reference_no: string | null; remarks: string | null; amount: number }[] }>("/api/method/frappe.client.get_list", {
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["posting_date", "=", date], ["paid_to", "=", box], ["Payment Entry Reference", "reference_doctype", "=", "Sales Invoice"]],
      fields: ["name", `${PER}.reference_name as inv`, "reference_no", "remarks", `${PER}.allocated_amount as amount`],
      limit_page_length: 0,
    }).then((r) => r.message ?? []),
  ]);
  if (!cols) throw new Error("سجل التحصيلات مش متاح"); // منورّدش على تخمين - no deposit on a guess
  const own = new Set(invoices.map((i) => i.name));
  return r2(
    invoices.reduce((s, i) => s + (i.cancelled ? 0 : i.boxCash ?? 0), 0) +
      cols.filter((c) => collectionRow(c).date === date).flatMap((c) => c.parts).reduce((s, p) => s + (p.state === "posted" && p.account === box ? p.amount : 0), 0) +
      pays.reduce((s, p) => s + (own.has(p.inv) || isCollectionPayment(p) ? 0 : Number(p.amount) || 0), 0)
  );
}

export async function factoryDay(dayRaw: string | null): Promise<FactoryDay> {
  const today = erpToday();
  const day = dayRaw && /^\d{4}-\d{2}-\d{2}$/.test(dayRaw) && dayRaw <= today ? dayRaw : today;
  const [invoices, cols, moves, box] = await Promise.all([
    repDayInvoices(FACTORY, day),
    listLiveCollections(FACTORY.id, day, day).catch((e) => {
      console.error("[factory] collections failed:", e instanceof Error ? e.message : e);
      return null;
    }),
    retailMovesOf(day).catch((e) => {
      console.error("[factory] retail moves failed:", e instanceof Error ? e.message : e);
      return null;
    }),
    // 💼 رصيد خزنة المصنع لايف - the factory box's live balance
    accountBalances([BOX]).then((m) => ({ balance: m.get(BOX) ?? 0 }), (e) => {
      console.error("[factory] box balance failed:", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  // 📲 حالة كل فاتورة على الواتساب؛ لو مش متاحة السجل بيفتح من غيرها - every invoice's WhatsApp state; the log opens without it when unavailable
  const wa = await waStates(invoices.map((i) => i.name)).catch((e) => (console.error("[factory] whatsapp states failed:", e instanceof Error ? e.message : e), null));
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
    invoices: wa ? invoices.map((i) => (wa.has(i.name) ? { ...i, wa: wa.get(i.name) } : i)) : invoices,
    collections,
    moves: moves ?? [],
    movesOk: moves !== null,
    box,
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
