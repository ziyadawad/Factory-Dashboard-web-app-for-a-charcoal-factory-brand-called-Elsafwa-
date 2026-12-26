// 🧮 حساب تقرير اليوم من مكان واحد: كل كارت (العدد، المبلغ، النقدي، كل محفظة، آجل، مديونية، خصومات، صرف، النقدي اللي
// المفروض يسلّمه، إجمالي الفلوس اللي دخلت) بيتجمع من نفس صفوف جدول العملاء. السيرفر بيحسب بيه، والصفحة بتعيد نفس الحساب من
// الصفوف قبل العرض / الطباعة (selfCheck): أي فرق = شريط أحمر بالفرق. من غير أي استيراد من السيرفر (شغال في المتصفح كمان)
// The daily report's math in one place: every card is summed from the very rows of the customers table. The server computes
// with it, and the page recomputes from the rows before showing / printing (selfCheck): any difference = a red strip naming
// it. No server imports (it runs in the browser too)
import type { DayPay, DayReport, DayReportCheck, DayReportMoney, DayReportRow } from "./day-report-types";

export const r2 = (n: number) => Math.round(n * 100) / 100;
const q3 = (n: number) => Math.round(n * 1000) / 1000;
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const add = (rows: DayReportRow[], f: (r: DayReportRow) => number) => r2(rows.reduce((s, r) => s + f(r), 0));

// "كاش زياد عوض" ← "زياد"، "كاش أ. حمادة" ← "أ. حمادة"، "كاش الحاج أشرف" ← "الحاج أشرف" - a wallet's short owner name
function walletShort(label: string): string {
  const words = label.replace(/^(كاش|محفظة|انستاباي)\s+/, "").trim().split(/\s+/);
  return /^(أ\.|ا\.|الحاج|الحاجة|م\.|د\.)$/.test(words[0] ?? "") ? words.slice(0, 2).join(" ") : words[0] ?? label;
}
// "5,000 فودافون (زياد) + 4,300 نقدي" - grouped by method + wallet
export function payText(pays: DayPay[]): string {
  const g = new Map<string, number>();
  for (const p of pays) {
    if (Math.abs(p.amount) < 0.005) continue;
    const k = p.kind === "cash" ? "نقدي" : p.kind === "vodafone" ? `فودافون (${walletShort(p.wallet ?? "")})` : p.kind === "instapay" ? "انستاباي" : "دفعة";
    g.set(k, r2((g.get(k) ?? 0) + p.amount));
  }
  return Array.from(g, ([k, a]) => `${fmt(a)} ${k}`).join(" + ");
}
export const paysTotal = (pays: DayPay[]) => r2(pays.reduce((s, p) => s + p.amount, 0));

// الأحدث الأول (تحصيل نفس الدقيقة بعد البيع) — نفس الترتيب اللي المديونية بتتحسب بيه - latest first (a same-minute collection
// after the sale); the order the running debt is computed in
export const laterFirst = (a: DayReportRow, b: DayReportRow) =>
  b.time.localeCompare(a.time) || Number(b.kind === "collection") - Number(a.kind === "collection") || b.id.localeCompare(a.id);

// 📒 مديونية عملاء التقرير بعد اليوم = آخر "المديونية بعد" لكل عميل - the customers' debt after the day = each one's last "after"
function debtOf(rows: DayReportRow[]): DayReportMoney["debt"] {
  const last = new Map<string, number>();
  for (const r of [...rows].sort(laterFirst)) {
    if (r.debtAfter === null) return null;
    if (!last.has(r.cust)) last.set(r.cust, r.debtAfter);
  }
  const all = Array.from(last.values());
  return { total: r2(all.reduce((s, d) => s + Math.max(0, d), 0)), customers: all.filter((d) => d > 0.004).length, credit: r2(all.reduce((s, d) => s + Math.max(0, -d), 0)) };
}

// 🧮 كل الكروت + صف الإجمالي من الصفوف - every card + the total row, from the rows
export function sumRows(rows: DayReportRow[], expenses: DayReportMoney["expenses"]["items"]): { money: DayReportMoney; totals: DayReport["totals"] } {
  const sales = rows.filter((r) => r.kind !== "collection");
  const cols = rows.filter((r) => r.kind === "collection");
  const by = (list: DayReportRow[], kind: DayPay["kind"]) => add(list, (r) => paysTotal(r.pays.filter((p) => p.kind === kind)));
  const wallets = new Map<string, number>();
  for (const r of rows) for (const p of r.pays) if (p.kind === "vodafone") wallets.set(p.wallet ?? "—", r2((wallets.get(p.wallet ?? "—") ?? 0) + p.amount));
  const spent = r2(expenses.reduce((s, e) => s + e.amount, 0));
  const salesCash = by(sales, "cash");
  const col = { cash: by(cols, "cash"), vodafone: by(cols, "vodafone"), instapay: by(cols, "instapay"), other: by(cols, "other") };
  const cashIn = r2(salesCash + col.cash);
  const vodafone = by(rows, "vodafone");
  const instapay = by(rows, "instapay");
  const other = by(rows, "other");
  const credit = add(sales, (r) => r.credit ?? 0);
  const invoices = add(sales, (r) => r.discount);
  const settled = add(cols, (r) => r.discount);
  const collected = add(cols, (r) => r.paid);
  const count = cols.filter((r) => r.paid > 0).length;
  return {
    money: {
      cash: r2(cashIn - spent),
      vodafone: { total: vodafone, wallets: Array.from(wallets, ([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount) },
      instapay,
      credit,
      other,
      expenses: { total: spent, items: expenses },
      salesCash,
      collections: { total: collected, count, ...col },
      discounts: { total: r2(invoices + settled), invoices, collections: settled },
      totalIn: r2(cashIn + vodafone + instapay + other),
      debt: debtOf(rows),
    },
    totals: {
      packets: q3(sales.reduce((s, r) => s + (r.packets ?? 0), 0)),
      amount: add(sales, (r) => r.amount ?? 0),
      paid: add(rows, (r) => r.paid),
      credit,
      collections: collected,
      collectionsCount: count,
      invoices: sales.filter((r) => r.kind === "sale").length,
    },
  };
}

// 🛡️ الفحص قبل العرض / الطباعة: مجموع أعمدة الجدول = الكروت (كل محفظة والنقدي)، وكل صف: المدفوع = مجموع دفعاته والمبلغ =
// المدفوع + آجل، + فحص السيرفر مع ERPNext (r.checks). فاضي = مظبوط
// The check before showing / printing: the table's columns = the cards (each wallet and cash), each row's paid = its payments
// and amount = paid + credit, + the server's check against ERPNext (r.checks). Empty = all match
export function selfCheck(r: DayReport): DayReportCheck[] {
  const out: DayReportCheck[] = [];
  const { money: m, totals: t } = sumRows(r.rows, r.money.expenses.items);
  const eq = (label: string, table: number, card: number) => {
    if (Math.abs(table - card) > 0.009) out.push({ label, table: r2(table), other: r2(card), diff: r2(table - card), against: "card" });
  };
  const c = r.money;
  eq("📦 العدد", t.packets, r.totals.packets);
  eq("🧾 المبلغ", t.amount, r.totals.amount);
  eq("💵 تحصيل نقدي", m.salesCash + m.collections.cash, c.salesCash + c.collections.cash);
  const cards = new Map(c.vodafone.wallets.map((w) => [w.label, w.amount]));
  const table = new Map(m.vodafone.wallets.map((w) => [w.label, w.amount]));
  for (const label of Array.from(new Set([...Array.from(cards.keys()), ...Array.from(table.keys())]))) eq(`📱 ${label}`, table.get(label) ?? 0, cards.get(label) ?? 0);
  eq("🏦 انستاباي", m.instapay, c.instapay);
  eq("📒 آجل", m.credit, c.credit);
  if (m.debt && c.debt) eq("👥 مديونية", m.debt.total, c.debt.total);
  eq("🏷️ خصومات", m.discounts.total, c.discounts.total);
  eq("💸 صرف", m.expenses.total, c.expenses.total);
  eq("💼 النقدي اللي المفروض يسلّمه", m.cash, c.cash);
  eq("💰 إجمالي الفلوس اللي دخلت", m.totalIn, c.totalIn);
  // صف الإجمالي: عمود المدفوع = كل الفلوس اللي دخلت - the total row: the paid column = all the money in
  eq("عمود «المدفوع»", r.totals.paid, c.totalIn);
  for (const x of r.rows) {
    eq(`${x.customer} (${x.id}): المدفوع`, x.paid, paysTotal(x.pays));
    if (x.kind === "sale" && x.amount !== null && x.paid <= x.amount) eq(`${x.customer} (${x.id}): المبلغ`, r2(x.paid + (x.credit ?? 0)), x.amount);
  }
  return [...out, ...r.checks];
}
