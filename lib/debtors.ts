// 💳 المدينون المتنوعون: الرصيد الختامي لحد النهارده (home.debtors في الكونفج). قراية بس من ERPNext
// - الحساب مجموعة: دايرة لكل حساب مباشر تحته، والحساب اللي هو نفسه مجموعة بيتجمع فيه كل اللي تحته (lft / rgt)
// - حساب عادي (مش مجموعة): دايرة لكل طرف (party) رصيده مش صفر، الأكبر الأول
// الرصيد = مجموع (المدين − الدائن) من GL Entry لحد النهارده من غير الملغي، زي الخزنة والصدقات
// 💳 Sundry debtors: the closing balance up to today (home.debtors in the config). Read-only from ERPNext
// - a group account: one circle per direct child; a child that is a group rolls up everything under it (lft / rgt)
// - a ledger (not a group): one circle per party with a non-zero balance, biggest first
// Balance = sum(debit − credit) from GL Entry up to today, cancelled excluded, as for the treasury / charity
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "./erp";
import { noCache } from "./no-cache";

export type DebtorsItem = { name: string; balance: number };
export type DebtorsData = {
  account: string;
  mode: "accounts" | "parties";
  total: number;
  items: DebtorsItem[];
  asOf: string;
  updatedAt: string;
};

const cfg = dashboardConfig.home.debtors;
const money = (n: number) => Math.round(n * 100) / 100;

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

type Account = { name: string; account_name: string; is_group: number; parent_account: string | null; lft: number; rgt: number; disabled: number };

async function load(): Promise<DebtorsData> {
  const today = erpToday();
  const [root] = await list<Account>({ doctype: "Account", filters: [["name", "=", cfg.account]], fields: ["name", "account_name", "is_group", "parent_account", "lft", "rgt", "disabled"] });
  if (!root) throw new Error(`account not found: ${cfg.account}`);
  const glBase = [["posting_date", "<=", today], ["is_cancelled", "=", 0]];

  if (!root.is_group) {
    // حساب عادي: بالطرف - a ledger: by party
    const rows = await list<{ party: string | null; d: number | null; c: number | null }>({
      doctype: "GL Entry",
      filters: [["account", "=", root.name], ...glBase],
      fields: ["party", "sum(debit) as d", "sum(credit) as c"],
      group_by: "party",
    });
    const all = rows.map((r) => ({ name: (r.party ?? "").trim() || "من غير طرف", balance: money((r.d ?? 0) - (r.c ?? 0)) }));
    const total = money(all.reduce((s, x) => s + x.balance, 0));
    const items = all.filter((x) => Math.abs(x.balance) >= 0.5).sort((a, b) => b.balance - a.balance);
    return { account: root.name, mode: "parties", total, items, asOf: today, updatedAt: new Date().toISOString() };
  }

  // مجموعة: الحسابات اللي تحتها كلها، وكل واحد بيتجمع في ابنه المباشر - a group: every account under it, rolled up to its direct child
  const under = await list<Account>({
    doctype: "Account",
    filters: [["lft", ">", root.lft], ["rgt", "<", root.rgt]],
    fields: ["name", "account_name", "is_group", "parent_account", "lft", "rgt", "disabled"],
  });
  const children = under.filter((a) => a.parent_account === root.name).sort((a, b) => a.lft - b.lft);
  const rows = under.length
    ? await list<{ account: string; d: number | null; c: number | null }>({
        doctype: "GL Entry",
        filters: [["account", "in", under.filter((a) => !a.is_group).map((a) => a.name)], ...glBase],
        fields: ["account", "sum(debit) as d", "sum(credit) as c"],
        group_by: "account",
      })
    : [];
  const lft = new Map(under.map((a) => [a.name, a.lft]));
  const items = children.map((child) => ({
    name: child.account_name,
    balance: money(
      rows
        .filter((r) => {
          const at = lft.get(r.account);
          return at !== undefined && at >= child.lft && at < child.rgt;
        })
        .reduce((s, r) => s + (r.d ?? 0) - (r.c ?? 0), 0)
    ),
  }));
  const total = money(items.reduce((s, x) => s + x.balance, 0));
  return { account: root.name, mode: "accounts", total, items, asOf: today, updatedAt: new Date().toISOString() };
}

let memo: { at: number; value: DebtorsData } | null = null;
let loading: Promise<DebtorsData> | null = null;
// بعد أي عملية من شاشة التفاصيل: الدواير تتقرا جديدة - after an action from the details screen: the circles are read fresh
export const forgetDebtors = () => void (memo = null);
export async function debtors(): Promise<DebtorsData> {
  if (memo && !noCache(memo.at) && Date.now() - memo.at < cfg.cacheSeconds * 1000) return memo.value;
  loading ??= load()
    .then((value) => ((memo = { at: Date.now(), value }), value))
    .finally(() => (loading = null));
  return loading;
}
