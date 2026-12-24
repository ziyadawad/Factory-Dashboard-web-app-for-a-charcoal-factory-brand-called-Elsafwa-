// ⏳ فروقات خزن المناديب (تحت المراجعة) — قراية بس: رصيد الحساب وكشفه. كل سطر = سطر في قيد الفروقات: التاريخ، المستند الأصلي
// (لينك ERPNext)، الخزنة اللي يخصها (أول كود حساب في ملاحظة السطر غير خزنة القيد، ومن غيره = فرق قديم على نفس الخزنة) والسبب
// The reps' box differences (under review) — read-only: the account's balance and statement. Each line = a line of a
// differences JE: the date, the original document (ERPNext link), the box it relates to (the first account code in the
// line's note other than the JE's own box; none = an old difference on that same box) and the reason
import { BOX_DIFF_ACCOUNT_NAME, erpDocUrl, erpGetRaw, erpPost } from "./erp";
import { treasuryAccounts } from "./rep-treasury";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
const url = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};

export interface BoxDiffLine {
  date: string;
  je: { name: string; url: string | null };
  doc: { name: string; url: string | null } | null;
  box: { code: string; account: string; label: string; old: boolean }; // الخزنة اللي يخصها - the box it relates to
  via: string; // خزنة القيد (اللي اتصلّحت) - the JE's box (the one corrected)
  amount: number; // + = الخزنة دي فيها رصيد مش موجود - + = that box shows money it never had
  reason: string;
}
export interface BoxDiffStatement {
  available: boolean;
  account: string | null;
  balance: number;
  byBox: { label: string; amount: number }[];
  lines: BoxDiffLine[];
  generatedAt: string;
}

export async function boxDiffStatement(): Promise<BoxDiffStatement> {
  const base = { generatedAt: new Date().toISOString() };
  const acc = (await list<{ name: string }>({ doctype: "Account", filters: [["account_name", "=", BOX_DIFF_ACCOUNT_NAME]], fields: ["name"] }))[0]?.name ?? null;
  if (!acc) return { ...base, available: false, account: null, balance: 0, byBox: [], lines: [] };
  const gl = await list<{ voucher_type: string; voucher_no: string; posting_date: string; debit: number; credit: number }>({
    doctype: "GL Entry",
    filters: [["account", "=", acc], ["is_cancelled", "=", 0]],
    fields: ["voucher_type", "voucher_no", "posting_date", "debit", "credit"],
    order_by: "posting_date asc, creation asc",
  });
  const balance = r2(gl.reduce((t, g) => t + num(g.debit) - num(g.credit), 0));
  // أسماء الخزن (المندوب) - box names (the rep)
  const { reps } = await treasuryAccounts().catch(() => ({ reps: [] as { account: string | null; repName: string }[] }));
  const cash = await list<{ name: string }>({ doctype: "Account", filters: [["is_group", "=", 0], ["account_type", "=", "Cash"]], fields: ["name"] });
  const byCode = new Map(cash.map((a) => [a.name.split(" ")[0], a.name]));
  // اسم الحساب في ERPNext (ومعاه المندوب اللي الخزنة دي بتاعته في الأبلكيشن لو مختلف) - ERPNext's name (+ the app's rep if different)
  const labelOf = (account: string) => {
    const short = account.replace(/^\d+\s*-\s*/, "").replace(/\s*-\s*AC$/, "").replace(/^خزنة\s*/, "");
    const rep = reps.find((r) => r.account === account)?.repName;
    const first = (t: string) => t.split(" ")[0].replace(/[ىي]/g, "ي");
    return `${account.split(" ")[0]} ${short}${rep && first(rep) !== first(short) ? ` (خزنة ${rep} في الأبلكيشن)` : ""}`;
  };
  const lines: BoxDiffLine[] = [];
  for (const v of Array.from(new Set(gl.filter((g) => g.voucher_type === "Journal Entry").map((g) => g.voucher_no)))) {
    const je = await erpGetRaw<{ posting_date: string; accounts: { account: string; debit_in_account_currency: number; credit_in_account_currency: number; user_remark?: string | null }[] }>("Journal Entry", v);
    for (const row of je.accounts ?? []) {
      if (row.account === acc) continue;
      const remark = String(row.user_remark ?? "");
      const doc = /ACC-[A-Z]+-\d{4}-\d+(?:-\d+)?/.exec(remark)?.[0] ?? null;
      const own = row.account.split(" ")[0];
      const code = Array.from(remark.matchAll(/\b(1\d{3})\b/g)).map((m) => m[1]).find((c) => c !== own && byCode.has(c));
      const account = code ? byCode.get(code)! : row.account;
      lines.push({
        date: String(je.posting_date).slice(0, 10),
        je: { name: v, url: url("Journal Entry", v) },
        doc: doc ? { name: doc, url: url("Payment Entry", doc) } : null,
        box: { code: account.split(" ")[0], account, label: code ? labelOf(account) : `قديم — ${labelOf(account)}`, old: !code },
        via: labelOf(row.account),
        amount: r2(num(row.debit_in_account_currency) - num(row.credit_in_account_currency)),
        reason: remark.replace(/^ACC-[A-Z]+-\d{4}-\d+(?:-\d+)?\s*—\s*/, ""),
      });
    }
  }
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.box.label, r2((sums.get(l.box.label) ?? 0) + l.amount));
  return { ...base, available: true, account: acc, balance, byBox: Array.from(sums, ([label, amount]) => ({ label, amount })), lines };
}
