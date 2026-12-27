// 💳 تفاصيل مدين واحد (قراية بس): كل حركاته على حساب المدينين من GL Entry — نفس مصدر الدايرة بالظبط — والملغي لوحده من غير ما
// يدخل في الرصيد. الرصيد بيتقرا مرتين (مجموع مستقل زي الدايرة، والرصيد الجاري) وأي فرق بيبان
// One debtor's details (read only): every move on the debtors account from GL Entry — exactly the circle's source — with the
// cancelled ones apart, never in the balance. The balance is read twice (a separate sum like the circle's, and the running
// one) and any difference shows
import { dashboardConfig } from "@/config/dashboard.config";
import { stripActor } from "./actor-context";
import { docActors } from "./doc-actor";
import { erpDocUrl, erpPost, erpToday } from "./erp";
import { DEBTOR_KIND, type DebtorDetails, type DebtorKind, type DebtorMove } from "./debtor-types";
import type { Statement, StatementKind } from "./statement-types";

export const DEBTORS_ACCOUNT = dashboardConfig.home.debtors.account;
export const NO_PARTY = "من غير طرف"; // نفس اسم الدايرة - the circle's own name
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export async function erpList<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
const partyFilter = (party: string) => (party === NO_PARTY ? ["party", "is", "not set"] : ["party", "=", party]);

// الرصيد لحد يوم (نفس فلتر الدايرة) - the balance up to a day (the circle's own filter)
export async function debtorBalance(party: string, to = erpToday()): Promise<number> {
  const [row] = await erpList<{ d: number | null; c: number | null }>({
    doctype: "GL Entry",
    filters: [["account", "=", DEBTORS_ACCOUNT], partyFilter(party), ["posting_date", "<=", to], ["is_cancelled", "=", 0]],
    fields: ["sum(debit) as d", "sum(credit) as c"],
  });
  return r2(num(row?.d) - num(row?.c));
}

type Gl = { posting_date: string; creation: string; voucher_type: string; voucher_no: string; debit: number; credit: number; is_cancelled: number; against: string | null; remarks: string | null; is_opening: string | null; owner: string };
type Doc = { name: string; owner: string; creation: string; note?: string | null; amended_from?: string | null };
const REMARK: Record<string, string> = { "Journal Entry": "user_remark", "Payment Entry": "remarks", "Sales Invoice": "remarks" };

async function documents(rows: Gl[]): Promise<Map<string, Doc>> {
  const out = new Map<string, Doc>();
  const byType = new Map<string, Set<string>>();
  for (const g of rows) byType.set(g.voucher_type, (byType.get(g.voucher_type) ?? new Set()).add(g.voucher_no));
  await Promise.all(
    Array.from(byType).flatMap(([doctype, set]) => {
      const names = Array.from(set);
      const field = REMARK[doctype];
      if (!field) return [];
      return Array.from({ length: Math.ceil(names.length / 200) }, async (_, i) => {
        for (const d of await erpList<Doc>({ doctype, filters: [["name", "in", names.slice(i * 200, i * 200 + 200)]], fields: ["name", "owner", "creation", `${field} as note`, "amended_from"] })) out.set(d.name, d);
      });
    })
  );
  return out;
}

let cash: { at: number; names: Set<string> } | null = null;
async function cashAccounts(): Promise<Set<string>> {
  if (cash && Date.now() - cash.at < 10 * 60_000) return cash.names;
  const rows = await erpList<{ name: string }>({ doctype: "Account", filters: [["account_type", "in", ["Cash", "Bank"]], ["is_group", "=", 0]], fields: ["name"] });
  cash = { at: Date.now(), names: new Set(rows.map((r) => r.name)) };
  return cash.names;
}

function kindOf(g: Gl, debit: number, credit: number, money: Set<string>): DebtorKind {
  if (g.is_opening === "Yes" || /Temporary Opening/i.test(g.against ?? "")) return "opening";
  if (g.voucher_type === "Sales Invoice") return "invoice";
  // المقابل خزنة / بنك = فلوس، غير كده تسوية (مورد، حساب، طرف تاني) - the other side a treasury / bank = money, else a settlement
  const sides = (g.against ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (g.voucher_type !== "Payment Entry" && !sides.some((s) => money.has(s))) return "settlement";
  return debit >= credit ? "given" : "repaid";
}

// null = الطرف ده ملوش أي حركة على الحساب - null = this party has no entry on the account
export async function debtorDetails(party: string): Promise<DebtorDetails | null> {
  const today = erpToday();
  const [all, balance, money] = await Promise.all([
    erpList<Gl>({
      doctype: "GL Entry",
      filters: [["account", "=", DEBTORS_ACCOUNT], partyFilter(party)],
      fields: ["posting_date", "creation", "voucher_type", "voucher_no", "debit", "credit", "is_cancelled", "against", "remarks", "is_opening", "owner"],
      order_by: "posting_date asc, creation asc",
    }),
    debtorBalance(party, today),
    cashAccounts(),
  ]);
  if (!all.length) return null;
  const future = new Set(all.filter((g) => g.posting_date > today && !g.is_cancelled).map((g) => g.voucher_no)).size;
  // الملغي: ERPNext بيسيب السطر الأصلي وسطر عكسي — الأصلي بس بيتعرض - cancelled: ERPNext keeps the original line and a reversal; only the original shows
  const groups = new Map<string, Gl[]>();
  for (const g of all) {
    if (g.posting_date > today || (g.is_cancelled && /^On cancellation of/i.test(g.remarks ?? ""))) continue;
    const key = `${g.voucher_no}|${g.is_cancelled ? 1 : 0}`;
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  const rows = Array.from(groups.values());
  // قيد من غير «المقابل» (اتعمل من API): من سطوره التانية - an entry with no "against" (made through the API): from its other lines
  const bare = rows.filter(([g]) => !g.against).map(([g]) => g.voucher_no);
  if (bare.length) {
    const lines = await erpList<{ voucher_no: string; account: string; party: string | null }>({ doctype: "GL Entry", filters: [["voucher_no", "in", bare]], fields: ["voucher_no", "account", "party"] });
    for (const [g] of rows) if (!g.against) g.against = Array.from(new Set(lines.filter((l) => l.voucher_no === g.voucher_no && !(l.account === DEBTORS_ACCOUNT && (l.party ?? NO_PARTY) === party)).map((l) => l.party || l.account))).join(", ");
  }
  const docs = await documents(rows.map((r) => r[0]));
  const actors = await docActors(rows.map(([g]) => ({ name: g.voucher_no, owner: docs.get(g.voucher_no)?.owner ?? g.owner, remarks: docs.get(g.voucher_no)?.note ?? g.remarks }))).catch(() => new Map<string, string>());
  const copies = new Map(Array.from(docs.values()).filter((d) => d.amended_from).map((d) => [d.amended_from as string, d.name]));
  let running = 0;
  const moves = rows.map((lines): DebtorMove => {
    const g = lines[0];
    const doc = docs.get(g.voucher_no);
    const owner = doc?.owner ?? g.owner;
    const debit = r2(lines.reduce((s, l) => s + num(l.debit), 0));
    const credit = r2(lines.reduce((s, l) => s + num(l.credit), 0));
    if (!g.is_cancelled) running = r2(running + debit - credit);
    const note = stripActor(doc?.note ?? g.remarks ?? "").replace(/^Note:\s*/i, "").replace(/^no remarks$/i, "").trim();
    return {
      doctype: g.voucher_type,
      name: g.voucher_no,
      date: g.posting_date.slice(0, 10),
      kind: kindOf(g, debit, credit, money),
      cancelled: !!g.is_cancelled,
      replacedBy: g.is_cancelled ? copies.get(g.voucher_no) ?? null : null,
      note,
      against: g.against ?? "",
      debit,
      credit,
      balance: g.is_cancelled ? null : running,
      by: actors.get(g.voucher_no) ?? owner.replace(/@.*/, ""),
      manual: !/^(dashboard|sales)@/i.test(owner),
      created: (doc?.creation ?? g.creation).slice(0, 16),
      url: erpDocUrl(g.voucher_type, g.voucher_no),
    };
  });
  const live = moves.filter((m) => !m.cancelled);
  return {
    party,
    account: DEBTORS_ACCOUNT,
    balance,
    diff: r2(running - balance),
    first: live[0]?.date ?? null,
    last: live[live.length - 1]?.date ?? null,
    given: r2(live.reduce((s, m) => s + m.debit, 0)),
    repaid: r2(live.reduce((s, m) => s + m.credit, 0)),
    future,
    moves,
  };
}

// 📄 كشف حساب المدين: نفس شكل كشف حساب العميل - the debtor's statement, in the customer statement's shape
const STATEMENT_KIND: Record<DebtorKind, StatementKind> = { opening: "opening", given: "invoice", invoice: "invoice", repaid: "payment", settlement: "settlement" };
export async function debtorStatement(party: string, fromDay: string | null, toDay: string | null): Promise<Statement | null> {
  const today = erpToday();
  const to = toDay && toDay < today ? toDay : today;
  const [d, erp] = await Promise.all([debtorDetails(party), debtorBalance(party, to)]);
  if (!d) return null;
  const live = d.moves.filter((m) => !m.cancelled);
  const from = fromDay ?? live[0]?.date ?? to;
  const opening = r2(live.filter((m) => m.date < from).reduce((s, m) => s + m.debit - m.credit, 0));
  const rows = live.filter((m) => m.date >= from && m.date <= to);
  const sum = (pick: (m: DebtorMove) => number) => r2(rows.reduce((s, m) => s + pick(m), 0));
  const debit = sum((m) => m.debit);
  const credit = sum((m) => m.credit);
  const closing = r2(opening + debit - credit);
  const ok = Math.abs(closing - erp) < 0.01;
  return {
    debtor: true,
    customer: { id: party, name: party, phone: null, address: null, area: null, rep: null },
    from,
    to,
    today,
    generatedAt: new Date().toISOString(),
    opening,
    closing,
    rows: rows.map((m) => ({ key: m.name, date: m.date, kind: STATEMENT_KIND[m.kind], label: DEBTOR_KIND[m.kind], doc: m.name, text: m.note || m.against, debit: m.debit, credit: m.credit, balance: m.balance ?? 0, packets: 0, items: [], itemsDiscount: 0 })),
    totals: {
      debit,
      credit,
      sales: sum((m) => (m.kind === "given" || m.kind === "invoice" ? m.debit : 0)),
      invoices: rows.filter((m) => m.kind === "given" || m.kind === "invoice").length,
      packets: 0,
      returnedPackets: 0,
      otherUnits: [],
      paid: sum((m) => (m.kind === "repaid" ? m.credit : 0)),
      methods: [],
      returns: 0,
      discounts: 0,
      invoiceDiscounts: 0,
      settlements: sum((m) => (m.kind === "settlement" ? m.debit - m.credit : 0)),
    },
    check: { erp, ok, problem: ok ? null : `الرصيد في ERPNext ${erp.toLocaleString("en-US")} والكشف ${closing.toLocaleString("en-US")}` },
    otherAccounts: [],
  };
}
