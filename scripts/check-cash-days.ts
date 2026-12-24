// 🧾 فحص لايف (قراية بس من ERPNext و Neon): لكل مندوب ولكل يوم من بداية الخزن (treasuryStart) لحد النهارده —
// «تحصيل نقدي» في التقرير اليومي (نقدي البيع + التحصيل النقدي) لازم يساوي «دخول» اليوم ده في كشف خزنة المندوب، و«دخول» كشف
// الخزنة لازم يساوي مدين الخزنة في ERPNext (GL) بتاريخ اليوم ده (ناقص اللي اتنقل للتسوية نفس اليوم). أي فرق = FAIL بالأرقام
// Live check (read only, ERPNext + Neon): per rep and per day from treasuryStart to today, the daily report's cash in
// (cash sales + cash collections) must equal the treasury ledger's "in" for that day, and the ledger's "in" must equal the
// box's GL debit posted on that day (less what moved to the تسوية that day). Any difference = FAIL with the figures.
// node --env-file=.env.local scripts/run-ts.cjs scripts/check-cash-days.ts   (أو npm run check:cash-days)
import { dashboardConfig } from "@/config/dashboard.config";
import { repDayReport } from "@/lib/day-report";
import { repLedger, treasuryStart } from "@/lib/rep-ledger";
import { treasuryAccounts } from "@/lib/rep-treasury";
import { erpPost, erpToday } from "@/lib/erp";
import { addDays } from "@/lib/cairo-day";
import { repCashDays } from "@/lib/cash-days";
import { repById } from "@/lib/rep-auth";

const r2 = (n: number) => Math.round(n * 100) / 100;
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  return (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
}

export async function main() {
  const from = process.env.FROM ?? treasuryStart();
  const to = process.env.TO ?? erpToday();
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const { reps } = await treasuryAccounts();
  let bad = 0;
  for (const rep of dashboardConfig.sales.reps) {
    const acc = reps.find((r) => r.repId === rep.id)?.account;
    if (!acc) continue;
    const led = await repLedger(rep, "month", { from, to });
    // 📅 أيام النقدية: نقدي اليوم لازم = التقرير، والمتبقي = نقدي اليوم − اللي اتورّد - cash days: the day's cash = the report
    const cd = await repCashDays(repById(rep.id)!);
    const gl = await list<{ posting_date: string; debit: number; credit: number; remarks: string | null; voucher_no: string; voucher_type: string }>({
      doctype: "GL Entry",
      filters: [["account", "=", acc], ["is_cancelled", "=", 0], ["posting_date", ">=", from], ["posting_date", "<=", to]],
      fields: ["posting_date", "debit", "credit", "remarks", "voucher_no", "voucher_type"],
    });
    for (const d of days) {
      const m = (await repDayReport(rep.name, d)).money;
      const report = r2(m.salesCash + m.collections.cash);
      const ledgerIn = r2(led.days.find((x) => x.date === d)?.in ?? 0);
      // 🧾 فلوس اتنقلت للتسوية (قبل النظام / من غير فاتورة) بتخرج بقيد تسوية نفس اليوم، فبتتشال من الدخول - money moved to the تسوية leaves by a same-day JE
      const onDay = gl.filter((g) => String(g.posting_date).slice(0, 10) === d);
      const isTsw = (g: (typeof gl)[number]) => g.voucher_type === "Journal Entry" && /تسوية/.test(g.remarks ?? "");
      const glIn = r2(onDay.filter((g) => !isTsw(g)).reduce((s, g) => s + Number(g.debit || 0), 0) - onDay.filter(isTsw).reduce((s, g) => s + Number(g.credit || 0), 0));
      const day = cd.days.find((x) => x.date === d);
      const ok = Math.abs(report - ledgerIn) < 0.01 && Math.abs(ledgerIn - glIn) < 0.01 && Math.abs((day?.cashIn ?? 0) - report) < 0.01;
      if (!ok) bad++;
      const status = !day || (day.cashIn === 0 && day.transferred === 0) ? "—" : day.done ? "✅ اتورّد" : day.transferred > 0 ? `متبقي ${day.remaining}` : "مفتوح";
      console.log(`${ok ? "OK  " : "FAIL"} ${rep.id.padEnd(8)} ${d}  التقرير ${report}  كشف الخزنة ${ledgerIn}  ERPNext ${glIn}  يوم نقدي ${day?.cashIn ?? 0}  اتورّد ${day?.transferred ?? 0}  متبقي ${day?.remaining ?? 0}  ${status}`);
    }
  }
  for (const rep of dashboardConfig.sales.reps) {
    const r = repById(rep.id);
    if (!r || !reps.find((x) => x.repId === rep.id)?.account) continue;
    const cd = await repCashDays(r);
    const ok = Math.abs(cd.openTotal - cd.glBalance) < 0.01;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "FAIL"} ${rep.id.padEnd(8)} أيام مفتوحة ${cd.open.length} · ${cd.openTotal}  رصيد ERPNext ${cd.glBalance}`);
  }
  console.log(bad ? `${bad} FAIL` : "ALL OK");
  if (bad) process.exitCode = 1;
}
