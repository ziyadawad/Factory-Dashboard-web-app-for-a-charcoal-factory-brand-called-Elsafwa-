// ➕ تدخيل خزنة: قيد يومية على «1110 - الخزينة» بنفس شكل القيود اليدوي بالظبط (سطرين، معتمد، البيان في User Remark). صارف = مدين الحساب /
// دائن الخزينة، ووارد = العكس. كل سطر في الشاشة = قيد لوحده زي ما بيتعمل يدوي. الحسابات والأطراف ومراكز التكلفة من آخر 300 قيد على الخزنة
// A main-treasury entry: a Journal Entry on 1110 shaped exactly like the hand-made ones (two lines, submitted, the text in User Remark).
// Out = debit the account / credit the treasury; in = the opposite. Every line on the screen = its own entry, as done by hand. The
// accounts, parties and cost centers come from the last 300 entries on the treasury
import { dashboardConfig } from "@/config/dashboard.config";
import { isDay } from "./cairo-day";
import { erpBalanceOn, erpDocUrl, erpOutcomeUnknown, erpPost, erpToday, erpTreasuryJournal, ErpUnavailableError, TREASURY_KEY } from "./erp";
import type { EntryAccount, EntryLine, EntryOptions, EntryPreview, PartyType } from "./treasury-entry-types";
import { mainTreasuryAccount } from "./wallet-holding";

export class EntryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
const SCAN = 300;
export const MAX_LINES = 15;
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const list = async <T,>(doctype: string, body: Record<string, unknown>): Promise<T[]> => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, limit_page_length: 0, ...body })).message ?? [];

// 🔒 مش من هنا: خزن المناديب والتسوية والفلوس اللي تحت التأكيد (ليهم شاشاتهم)، وحسابات المخزون والإهلاك (ERPNext بيكتبها لوحده)
// Not from here: the reps' boxes, their تسوية and money awaiting confirmation (own screens), and stock / depreciation accounts (ERPNext writes them)
const NOT_HERE = /^\d+ - خزنة |^تسوية خزنة|^تحت التأكيد|^فروقات |^Bank Account|^TDS /;
const NOT_TYPES = new Set(["Stock", "Stock Adjustment", "Stock Received But Not Billed", "Asset Received But Not Billed", "Expenses Included In Valuation", "Expenses Included In Asset Valuation", "Accumulated Depreciation", "Depreciation", "Cost of Goods Sold", "Temporary", "Tax"]);
const PARTIES: Record<PartyType, { field: string; off: unknown[] }> = {
  Customer: { field: "customer_name", off: ["disabled", "=", 0] },
  Supplier: { field: "supplier_name", off: ["disabled", "=", 0] },
  Employee: { field: "employee_name", off: ["status", "=", "Active"] },
};
const isParty = (v: unknown): v is PartyType => typeof v === "string" && v in PARTIES;

type Row = { name: string; account: string; party_type: string | null; party: string | null; cost_center: string | null };
type Known = Omit<EntryOptions, "today" | "balance"> & { company: string };
let memo: { at: number; value: Promise<Known> } | null = null;
const top = (m: Map<string, number>) => Array.from(m).sort((a, b) => b[1] - a[1]).map(([k]) => k);
const bump = (m: Map<string, number>, k: string | null) => void (k && m.set(k, (m.get(k) ?? 0) + 1));

async function scan(): Promise<Known> {
  const main = mainTreasuryAccount();
  const company = dashboardConfig.wallets.company;
  const [entries, accounts, centers] = await Promise.all([
    list<{ name: string }>("Journal Entry", { filters: [["docstatus", "=", 1], ["Journal Entry Account", "account", "=", main]], fields: ["name", "creation"], order_by: "`tabJournal Entry`.creation desc", limit_page_length: SCAN }),
    list<{ name: string; account_type: string | null }>("Account", { filters: [["is_group", "=", 0], ["disabled", "=", 0], ["company", "=", company]], fields: ["name", "account_type"], order_by: "lft asc" }),
    list<{ name: string }>("Cost Center", { filters: [["is_group", "=", 0], ["disabled", "=", 0], ["company", "=", company]], fields: ["name"], order_by: "lft asc" }),
  ]);
  const t = (f: string) => `\`tabJournal Entry Account\`.${f} as ${f}`;
  const rows = entries.length ? await list<Row>("Journal Entry", { filters: [["name", "in", entries.map((e) => e.name)]], fields: ["name", ...["account", "party_type", "party", "cost_center"].map(t)] }) : [];
  const [used, centerAll] = [new Map<string, number>(), new Map<string, number>()];
  const by = new Map<string, { parties: Map<string, number>; types: Map<string, number>; centers: Map<string, number> }>();
  for (const r of rows) {
    if (r.account === main) continue;
    bump(used, r.account);
    bump(centerAll, r.cost_center);
    if (!by.has(r.account)) by.set(r.account, { parties: new Map(), types: new Map(), centers: new Map() });
    const x = by.get(r.account)!;
    bump(x.parties, r.party);
    bump(x.types, r.party_type);
    bump(x.centers, r.cost_center);
  }
  const open = centers.map((c) => c.name);
  const common = top(centerAll).find((c) => open.includes(c)) ?? open[0] ?? "";
  const allowed = accounts.filter((a) => a.name !== main && !NOT_HERE.test(a.name) && !NOT_TYPES.has(a.account_type ?? ""));
  const usedParties = new Map<PartyType, Set<string>>();
  const typed = allowed.map((a) => {
    const x = by.get(a.name);
    const seen = x && top(x.types).find(isParty);
    // ERPNext نفسه بيطلب طرف للحسابات دي بس - ERPNext itself demands a party on these accounts only
    const party: PartyType | null = a.account_type === "Receivable" ? seen ?? "Customer" : a.account_type === "Payable" ? seen ?? "Supplier" : null;
    const ids = party && x ? top(x.parties).slice(0, 12) : [];
    if (party && ids.length) usedParties.set(party, new Set([...Array.from(usedParties.get(party) ?? []), ...ids]));
    return { name: a.name, used: used.get(a.name) ?? 0, party, ids, costCenter: (x && top(x.centers).find((c) => open.includes(c))) ?? common };
  });
  const names = new Map<string, string>();
  await Promise.all(Array.from(usedParties).map(async ([type, ids]) => {
    for (const p of await findParties(type, null, Array.from(ids))) names.set(`${type}|${p.id}`, p.name);
  }));
  const out: EntryAccount[] = typed.map(({ ids, ...a }) => ({ ...a, parties: ids.filter((i) => names.has(`${a.party}|${i}`)).map((id) => ({ id, name: names.get(`${a.party}|${id}`)! })) }));
  return { company, treasury: main, scanned: entries.length, costCenters: open, accounts: out.sort((a, b) => b.used - a.used) }; // الأكتر استخدام الأول - most used first
}
export const known = (): Promise<Known> => {
  if (!memo || Date.now() - memo.at > 10 * 60_000) {
    const value = scan();
    memo = { at: Date.now(), value };
    value.catch(() => (memo = null));
  }
  return memo.value;
};
export async function entryOptions(): Promise<EntryOptions> {
  const today = erpToday();
  const [k, balance] = await Promise.all([known(), erpBalanceOn(mainTreasuryAccount(), today)]);
  return { today, balance: r2(balance), treasury: k.treasury, scanned: k.scanned, costCenters: k.costCenters, accounts: k.accounts };
}

// 🔎 طرف بالاسم (الشغالين بس) - a party by name (live ones only)
export async function findParties(type: unknown, q: string | null, ids?: string[]): Promise<{ id: string; name: string }[]> {
  if (!isParty(type)) throw new EntryError("نوع الطرف غلط");
  const { field, off } = PARTIES[type];
  const words = (q ?? "").replace(/[%_]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4);
  const rows = await list<Record<string, string>>(type, {
    filters: [off, ...(ids ? [["name", "in", ids]] : words.map((w) => [field, "like", `%${w}%`]))],
    fields: ["name", field], order_by: `${field} asc`, limit_page_length: ids ? 0 : 25,
  });
  return rows.map((r) => ({ id: r.name, name: r[field] || r.name }));
}

interface Plan {
  preview: EntryPreview;
  company: string;
  lines: (EntryLine & { partyType: PartyType | null })[];
}
async function plan(raw: Record<string, unknown>): Promise<Plan> {
  const today = erpToday();
  const date = String(raw.date ?? "");
  if (!isDay(date)) throw new EntryError("اختار التاريخ");
  if (date > today) throw new EntryError("مينفعش تاريخ بعد النهارده");
  const typed = Array.isArray(raw.lines) ? (raw.lines as Record<string, unknown>[]) : [];
  if (!typed.length) throw new EntryError("اكتب حركة واحدة على الأقل");
  if (typed.length > MAX_LINES) throw new EntryError(`${MAX_LINES} حركة بالكتير في المرة`);
  const k = await known();
  const at = (i: number) => (typed.length > 1 ? `حركة ${i + 1}: ` : "");
  const lines = typed.map((l, i) => {
    const account = k.accounts.find((a) => a.name === l.account);
    if (!account) throw new EntryError(`${at(i)}اختار الحساب`);
    const amount = r2(Number(l.amount));
    if (!(amount > 0) || amount > 50_000_000) throw new EntryError(`${at(i)}اكتب المبلغ`);
    if (l.kind !== "in" && l.kind !== "out") throw new EntryError(`${at(i)}وارد ولا صارف؟`);
    const party = account.party ? String(l.party ?? "").slice(0, 140) : "";
    if (account.party && !party) throw new EntryError(`${at(i)}اختار الطرف`);
    const key = String(l.key ?? "");
    if (!TREASURY_KEY.test(key)) throw new EntryError("طلب غلط");
    const costCenter = k.costCenters.includes(String(l.costCenter ?? "")) ? String(l.costCenter) : account.costCenter;
    return { key, kind: l.kind as EntryLine["kind"], account: account.name, party: party || null, partyType: account.party, amount, note: String(l.note ?? "").replace(/\s+/g, " ").trim().slice(0, 300), costCenter };
  });
  if (new Set(lines.map((l) => l.key)).size !== lines.length) throw new EntryError("طلب غلط");
  const people = new Map<string, string>();
  await Promise.all((["Customer", "Supplier", "Employee"] as const).map(async (type) => {
    const ids = Array.from(new Set(lines.filter((l) => l.partyType === type).map((l) => l.party!)));
    if (ids.length) for (const p of await findParties(type, null, ids)) people.set(`${type}|${p.id}`, p.name);
  }));
  lines.forEach((l, i) => {
    if (l.party && !people.has(`${l.partyType}|${l.party}`)) throw new EntryError(`${at(i)}الطرف مش موجود أو متعطل`);
  });
  // ⚠️ نفس الحساب والمبلغ في نفس اليوم: ممكن يكون اتسجل يدوي خلاص - the same account and amount on the same day: maybe already entered by hand
  const [before, same] = await Promise.all([
    erpBalanceOn(k.treasury, today),
    list<{ voucher_no: string; account: string; debit: number; credit: number; party: string | null }>("GL Entry", {
      filters: [["posting_date", "=", date], ["account", "in", Array.from(new Set(lines.map((l) => l.account)))], ["is_cancelled", "=", 0]], fields: ["voucher_no", "account", "debit", "credit", "party"],
    }),
  ]);
  const after = r2(before + lines.reduce((s, l) => s + (l.kind === "in" ? l.amount : -l.amount), 0));
  const warnings: string[] = [];
  if (after < 0) warnings.push(`الخزنة هتبقى بالسالب: ${after.toLocaleString("en-US")} ج.م`);
  if (Date.parse(today) - Date.parse(date) > 7 * 86_400_000) warnings.push("التاريخ أقدم من أسبوع");
  return {
    company: k.company, lines,
    preview: {
      date, before: r2(before), after, warnings,
      lines: lines.map((l) => {
        const dup = same.find((g) => g.account === l.account && (g.party ?? "") === (l.party ?? "") && Math.abs((l.kind === "out" ? g.debit : g.credit) - l.amount) < 0.005);
        return {
          key: l.key, amount: l.amount, note: l.note, costCenter: l.costCenter, party: l.party && (people.get(`${l.partyType}|${l.party}`) ?? l.party),
          debit: l.kind === "out" ? l.account : k.treasury, credit: l.kind === "out" ? k.treasury : l.account,
          warning: dup ? `فيه حركة زيها بالظبط في نفس اليوم (${dup.voucher_no})` : null,
        };
      }),
    },
  };
}
export const previewEntries = async (raw: Record<string, unknown>): Promise<EntryPreview> => (await plan(raw)).preview;

export async function byKey(key: string): Promise<string | null> {
  const rows = await list<{ name: string }>("Journal Entry", { filters: [["cheque_no", "=", key], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
  return rows[0]?.name ?? null;
}
// واحد واحد بالترتيب، ولو واحد وقع اللي قبله بيفضل متسجل واللي بعده مش بيتبعت - one by one, in order; if one fails, the earlier ones stay and
// the later ones are not sent
export async function saveEntries(raw: Record<string, unknown>, onSaved: (line: Plan["preview"]["lines"][number], name: string, date: string) => Promise<void>) {
  const { preview, lines, company } = await plan(raw);
  const main = mainTreasuryAccount();
  const saved: { key: string; name: string; url: string }[] = [];
  const failed: { key: string; error: string }[] = [];
  for (const [i, l] of Array.from(lines.entries())) {
    if (failed.length) {
      failed.push({ key: l.key, error: "ما اتبعتتش (اللي قبلها وقعت)" });
      continue;
    }
    try {
      let name = await byKey(l.key); // إعادة نفس الطلب = نفس القيد - the same request again = the same entry
      const again = !!name;
      if (!name) {
        const side = (dr: boolean) => ({ debit_in_account_currency: dr ? l.amount : 0, credit_in_account_currency: dr ? 0 : l.amount, cost_center: l.costCenter });
        const doc = {
          doctype: "Journal Entry", voucher_type: "Journal Entry", company, posting_date: preview.date, docstatus: 1, cheque_no: l.key, cheque_date: preview.date,
          ...(l.note ? { user_remark: l.note } : {}),
          accounts: [
            { account: l.account, ...(l.partyType ? { party_type: l.partyType, party: l.party } : {}), against_account: main, ...side(l.kind === "out") },
            { account: main, against_account: l.party ?? l.account, ...side(l.kind === "in") },
          ],
        };
        try {
          name = await erpTreasuryJournal({ other: l.account, party: l.party }, doc);
        } catch (e) {
          if (!(e instanceof ErpUnavailableError) && !erpOutcomeUnknown(e)) throw e;
          await new Promise((r) => setTimeout(r, 1500));
          name = await byKey(l.key);
          if (!name) throw new EntryError("ERPNext مردش — اضغط حفظ تاني (مش هتتسجل مرتين)", 502);
        }
      }
      saved.push({ key: l.key, name, url: erpDocUrl("Journal Entry", name) });
      if (!again) await onSaved(preview.lines[i], name, preview.date);
    } catch (e) {
      failed.push({ key: l.key, error: e instanceof Error ? e.message.slice(0, 250) : "فشل" });
    }
  }
  return { saved, failed };
}
