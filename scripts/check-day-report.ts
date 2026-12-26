// 🛡️ فحص تقرير اليوم لكل مندوب وكل يوم (قراية بس): npm run check:report -- 2026-12-01 2026-12-26 [islam,karim]
// 1) مجموع جدول العملاء = الكروت (كل محفظة والنقدي)، وكل دفعة للمندوب في ERPNext يومها موجودة في الجدول (selfCheck)
// 2) من بداية النظام (treasuryStart): النقدي = كشف الخزنة / التوريد، وكل محفظة = شاشة تأكيد المحافظ
// The daily-report check for every rep and every day (read only). 1) the customers table = the cards (each wallet and cash) and
// every ERPNext payment of the rep that day is in the table. 2) from the system's start: the cash = the treasury statement /
// the deposit, each wallet = the wallet-confirm screen
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "@/lib/erp";
import { repDayReport } from "@/lib/day-report";
import { selfCheck } from "@/lib/day-report-math";
import { repLedger, treasuryStart } from "@/lib/rep-ledger";
import { repWalletReceipts } from "@/lib/wallet-receipts";
import { addDays } from "@/lib/cairo-day";

const r2 = (n: number) => Math.round(n * 100) / 100;
const out = (s: string) => process.stdout.write(s + "\n");
const retry = async <T>(f: () => Promise<T>): Promise<T> => {
  for (let i = 0; ; i++)
    try {
      return await f();
    } catch (e) {
      if (i >= 3) throw e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
};

export async function main() {
  console.log = () => {};
  const args = process.argv.slice(2);
  const from = process.env.FROM ?? args[0] ?? `${erpToday().slice(0, 7)}-01`;
  const to = process.env.TO ?? args[1] ?? erpToday();
  const want = (process.env.REPS ?? args[2] ?? "").split(",").filter(Boolean);
  const s = dashboardConfig.sales;
  const reps = [...s.reps, s.factory].filter((r) => !want.length || want.includes(r.id));
  let days = 0;
  let bad = 0;
  for (const rep of reps) {
    const isFactory = rep.id === s.factory.id;
    const first = from > treasuryStart() ? from : treasuryStart();
    const live = !isFactory && first <= to;
    const [ledger, wallets] = await Promise.all([
      live ? retry(() => repLedger(rep as never, null, { from: first, to })) : null,
      live ? retry(() => repWalletReceipts(rep.id, first, to)) : [],
    ]);
    const list: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
    const lines: string[] = [];
    const work = async () => {
      for (let d; (d = list.shift()); ) {
        const day = d;
        const r = await retry(() => repDayReport(rep.name, day));
        const diffs = selfCheck(r).map((c) => `${c.label}: table ${c.table} / ${c.against} ${c.other}${c.note ? ` (${c.note})` : ""}`);
        for (const x of r.rows) if (x.check) diffs.push(`row ${x.id}: ${x.check}`);
        if (live && day >= first) {
          const kinds = new Set(["sale", "collection", "change", "edit", "fix"]);
          const box = r2((ledger?.days.find((x) => x.date === day)?.entries ?? []).filter((e) => kinds.has(e.kind)).reduce((t, e) => t + e.amount, 0));
          const cash = r2(r.money.salesCash + r.money.collections.cash);
          if (Math.abs(box - cash) > 0.009) diffs.push(`cash: report ${cash} / treasury statement ${box}`);
          const got = new Map<string, number>();
          for (const w of wallets) if (w.date === day) got.set(w.walletLabel, r2((got.get(w.walletLabel) ?? 0) + w.amount));
          const mine = new Map(r.money.vodafone.wallets.map((w) => [w.label, w.amount]));
          if (r.money.instapay) for (const a of dashboardConfig.wallets.accounts) if (a.kind === "bank" && got.has(a.label)) mine.set(a.label, r.money.instapay);
          for (const k of Array.from(new Set([...Array.from(got.keys()), ...Array.from(mine.keys())])))
            if (Math.abs((got.get(k) ?? 0) - (mine.get(k) ?? 0)) > 0.009) diffs.push(`${k}: report ${mine.get(k) ?? 0} / wallet confirm ${got.get(k) ?? 0}`);
        }
        days++;
        if (diffs.length) bad++;
        lines.push(`${diffs.length ? "FAIL" : "OK  "} ${rep.id} ${day} in ${r.money.totalIn} cash ${r.money.cash} credit ${r.money.credit}${diffs.map((x) => `\n       - ${x}`).join("")}`);
      }
    };
    await Promise.all([work(), work()]);
    lines.sort((a, b) => a.slice(5).localeCompare(b.slice(5))).forEach(out);
  }
  // 📥 تأكيد محفظة دفعته اتلغت ومفيش ليها نسخة: الفلوس في المحفظة ومش على العميل ولا في أي تقرير - a wallet confirmation whose payment
  // was cancelled with no copy: the money is in the wallet but on no customer and in no report
  if (process.env.WALLETS !== "0") {
    const list = async <T>(filters: unknown[], fields: string[]) =>
      (await retry(() => erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype: "Payment Entry", filters, fields, limit_page_length: 0 }))).message ?? [];
    const conf = await list<{ name: string; reference_no: string; paid_amount: number; paid_to: string }>([["docstatus", "=", 1], ["reference_no", "like", "wconf-%"]], ["name", "reference_no", "paid_amount", "paid_to"]);
    const base = (n: string) => n.replace(/^(.+-\d{4}-\d+)-\d+$/, "$1");
    for (const c of conf) {
      const pe = c.reference_no.slice(6);
      const all = await list<{ name: string; docstatus: number; party_name: string }>([["name", "like", `${base(pe)}%`]], ["name", "docstatus", "party_name"]);
      if (all.some((x) => base(x.name) === base(pe) && x.docstatus === 1)) continue;
      bad++;
      out(`FAIL wallet: ${c.name} confirmed ${c.paid_amount} into ${c.paid_to} but its payment ${pe} (${all[0]?.party_name ?? "?"}) is cancelled`);
    }
  }
  out(`${days} days, ${bad} not matching`);
  process.exit(bad ? 1 : 0);
}
