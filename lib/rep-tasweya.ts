// 🧾 التسوية: خزن المناديب بدأت من صفر يوم tasweya.start (22/12/2026). اللي كان في الخزنة قبلها، وأي فلوس بعدها مش من فاتورة
// تطبيق ولا تحصيل، بيتنقل لحساب "تسوية خزنة - <المندوب>" بقيد يومية (مفتاحه tsw-… في cheque_no، فالإعادة عمرها ما تعمل اتنين).
// هنا: القواعد (إيه اللي يفضل في الخزنة)، كشف التسوية، و«⬆️ توريد للخزنة الرئيسية» / «↩️ رجّعه لخزنة المندوب» (users.treasurers).
// الكتابة في ERPNext: قيود جديدة بس (erpTasweyaJournal) وتحويل داخلي جديد (erpInternalTransfer). عمره ما بيلغي / يعدّل / يمسح
// The تسوية: the reps' boxes start from zero on tasweya.start (22/12/2026). What was in a box before it, and any later money
// that is not from an app invoice or a collection, moves to "تسوية خزنة - <rep>" with a Journal Entry (key tsw-… in
// cheque_no, so a retry never posts twice). Here: the rules (what stays in a box), the تسوية statement, and the deposit /
// return actions (users.treasurers). ERPNext writes: NEW JEs only (erpTasweyaJournal) and a NEW Internal Transfer. Never
// cancels / edits / deletes
import { dashboardConfig } from "@/config/dashboard.config";
import { erpBalanceOn, erpDocUrl, erpPost, erpTasweyaJournal, erpToday } from "./erp";
import { repById, isFactory, RepConfig } from "./rep-auth";
import { RepError } from "./rep-sales";
import { accountBalances, postTransfer, treasuryAccounts } from "./rep-treasury";

const app = dashboardConfig.sales.repApp;
type TasweyaConfig = { start: string; parent: string; accounts: Record<string, string> };
export const tasweyaConfig = (): TasweyaConfig | null => (app as { tasweya?: TasweyaConfig }).tasweya ?? null;
export const tasweyaStart = () => tasweyaConfig()?.start ?? null;
export const tasweyaAccountOf = (repId: string): string | null => tasweyaConfig()?.accounts[repId] ?? null;
export const tasweyaAccounts = (): string[] => Object.values(tasweyaConfig()?.accounts ?? {});
export const isTasweyaAccount = (account: string) => tasweyaAccounts().includes(account);

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// ===== ملاحظات القيود (بتتقري من الـ GL) - the JE remarks (read back from the GL) =====
export const OPENING_REMARK = (start: string) => `رصيد افتتاحي قبل ${dm(start)} - اتنقل للتسوية`;
export const MOVED_REMARK = (doc: string) => `اتنقل للتسوية - ${doc}`;
export const OLD_OUT_REMARK = (doc: string) => `توريد من فلوس قديمة - اتحسب على التسوية - ${doc}`;
// ➕ «رصيد افتتاحي» اللي الأدمن سجّله على الخزنة (lib/wallet-opening.ts): بيفضل في الخزنة - an opening balance the admin posted on the box: it stays there
export const isBoxOpening = (remarks: string | null | undefined) => /➕ رصيد افتتاحي/.test(remarks ?? "");
export type TasweyaNote = { kind: "opening" } | { kind: "moved"; doc: string } | { kind: "oldOut"; doc: string } | { kind: "return" } | null;
export function tasweyaNote(remarks: string | null | undefined): TasweyaNote {
  const t = remarks ?? "";
  if (/رصيد افتتاحي قبل \S+ - اتنقل للتسوية/.test(t)) return { kind: "opening" };
  const old = /اتحسب على التسوية - (\S+)/.exec(t);
  if (old) return { kind: "oldOut", doc: old[1] };
  const moved = /اتنقل للتسوية - (\S+)/.exec(t);
  if (moved) return { kind: "moved", doc: moved[1] };
  if (/↩️ رجع من التسوية/.test(t)) return { kind: "return" };
  return null;
}
// 📒 قيود التسوية على خزنة: كل مستند اتنقل (أو جزء قديم من توريد) ← مبلغ القيد على الخزنة (عشان يتطوى جوه سطر المستند)
// The تسوية JEs on a box: each moved document (or old part of a deposit) → the JE's amount on the box (folded into its row)
export function foldMap(rows: { voucher_type: string; voucher_no: string; debit: number; credit: number; remarks: string | null }[]): Map<string, { je: string; amount: number; kind: "moved" | "oldOut" }> {
  const out = new Map<string, { je: string; amount: number; kind: "moved" | "oldOut" }>();
  for (const g of rows) {
    if (g.voucher_type !== "Journal Entry") continue;
    const n = tasweyaNote(g.remarks);
    if (!n || (n.kind !== "moved" && n.kind !== "oldOut")) continue;
    const prev = out.get(n.doc);
    out.set(n.doc, { je: g.voucher_no, amount: r2((prev?.amount ?? 0) + num(g.debit) - num(g.credit)), kind: n.kind });
  }
  return out;
}

// ===== القواعد: إيه اللي يفضل في الخزنة - the rules: what stays in a box =====
export type Gl = { voucher_type: string; voucher_no: string; debit: number; credit: number; posting_date: string; creation: string; remarks: string | null; owner: string };
export type Verdict =
  | { stay: true; kind: "sale" | "collection" | "withdrawal" | "correction" | "tasweya" }
  | { stay: false; move: number; why: string }; // move = اللي يتنقل (بإشارة الخزنة: + دخل، − خرج) - signed like the box
// بيرجع لكل سطر في الخزنة (من start) الحكم، ومعاه بيانات الدفعات - a verdict for each box row (from start) plus the payment data
export async function classify(rows: Gl[], mainAccount: string | null): Promise<Map<string, Verdict>> {
  const peNames = Array.from(new Set(rows.filter((r) => r.voucher_type === "Payment Entry").map((r) => r.voucher_no)));
  const jeNames = Array.from(new Set(rows.filter((r) => r.voucher_type === "Journal Entry").map((r) => r.voucher_no)));
  const PER = "`tabPayment Entry Reference`";
  type Pe = { name: string; payment_type: string; reference_no: string | null; paid_from: string; paid_to: string; paid_amount: number; unallocated_amount: number };
  const [pes, refs, jes] = await Promise.all([
    peNames.length ? list<Pe>({ doctype: "Payment Entry", filters: [["name", "in", peNames]], fields: ["name", "payment_type", "reference_no", "paid_from", "paid_to", "paid_amount", "unallocated_amount"] }) : Promise.resolve([] as Pe[]),
    peNames.length
      ? list<{ name: string; inv: string; alloc: number }>({ doctype: "Payment Entry", filters: [["name", "in", peNames], ["Payment Entry Reference", "reference_doctype", "=", "Sales Invoice"]], fields: ["name", `${PER}.reference_name as inv`, `${PER}.allocated_amount as alloc`] })
      : Promise.resolve([] as { name: string; inv: string; alloc: number }[]),
    jeNames.length ? list<{ name: string; cheque_no: string | null }>({ doctype: "Journal Entry", filters: [["name", "in", jeNames]], fields: ["name", "cheque_no"] }) : Promise.resolve([] as { name: string; cheque_no: string | null }[]),
  ]);
  const invNames = Array.from(new Set(refs.map((r) => r.inv).filter(Boolean)));
  // فاتورة من التطبيق: يوزر المناديب عملها، أو عليها علامة [rep-app:…] (اللي اتعملها amend بتفضل بالعلامة) - an app invoice
  const invs = invNames.length ? await list<{ name: string; owner: string; remarks: string | null }>({ doctype: "Sales Invoice", filters: [["name", "in", invNames]], fields: ["name", "owner", "remarks"] }) : [];
  const appInv = new Set(invs.filter((i) => /^sales@/.test(i.owner) || /\[rep-app:/.test(i.remarks ?? "")).map((i) => i.name));
  const peOf = new Map(pes.map((p) => [p.name, p]));
  const keyOf = new Map(jes.map((j) => [j.name, j.cheque_no ?? ""]));
  const out = new Map<string, Verdict>();
  for (const g of rows) {
    if (out.has(g.voucher_no)) continue;
    const net = r2(num(g.debit) - num(g.credit));
    if (g.voucher_type === "Payment Entry") {
      const p = peOf.get(g.voucher_no);
      const key = String(p?.reference_no ?? "").trim();
      if (!p) {
        out.set(g.voucher_no, { stay: false, move: net, why: "دفعة مش معروفة" });
        continue;
      }
      if (p.payment_type === "Receive") {
        const app = refs.filter((r) => r.name === p.name && appInv.has(r.inv)).reduce((s, r) => s + num(r.alloc), 0);
        const isCol = /^COL-/i.test(key);
        // تحصيل من التطبيق: متوزع على فواتير العميل (أي فاتورة) - an app collection: allocated to the customer's invoices (any)
        const kept = isCol ? num(p.paid_amount) - num(p.unallocated_amount) : app;
        const move = r2(net - Math.min(net, kept));
        if (move <= 0.009) out.set(g.voucher_no, { stay: true, kind: isCol ? "collection" : /^edit-/.test(key) ? "correction" : "sale" });
        else out.set(g.voucher_no, { stay: false, move, why: kept > 0 ? "جزء من غير فاتورة تطبيق" : refs.some((r) => r.name === p.name) ? "دفعة على فاتورة قديمة / مش من التطبيق" : "دفعة من غير فاتورة" });
        continue;
      }
      if (p.payment_type === "Internal Transfer") {
        if (/^(paychg|settle)-/.test(key)) out.set(g.voucher_no, { stay: true, kind: net < 0 && p.paid_to === mainAccount ? "withdrawal" : "correction" });
        else if (/^tsw-/.test(key) || isTasweyaAccount(p.paid_from) || isTasweyaAccount(p.paid_to)) out.set(g.voucher_no, { stay: true, kind: "tasweya" });
        else if (net < 0 && p.paid_to === mainAccount) out.set(g.voucher_no, { stay: true, kind: "withdrawal" });
        else out.set(g.voucher_no, { stay: false, move: net, why: net > 0 ? "تحويل داخل الخزنة مش من فاتورة" : "تحويل من الخزنة مش توريد" });
        continue;
      }
      out.set(g.voucher_no, { stay: false, move: net, why: "دفع من الخزنة" });
      continue;
    }
    if (g.voucher_type === "Journal Entry") {
      const key = keyOf.get(g.voucher_no) ?? "";
      if (/^tsw-/.test(key) || tasweyaNote(g.remarks)) out.set(g.voucher_no, { stay: true, kind: "tasweya" });
      else if (isBoxOpening(g.remarks)) out.set(g.voucher_no, { stay: true, kind: "correction" });
      else if (/^edit-/.test(key) || /تعديل فاتورة/.test(g.remarks ?? "")) out.set(g.voucher_no, { stay: true, kind: "correction" });
      else out.set(g.voucher_no, { stay: false, move: net, why: "قيد يدوي" });
      continue;
    }
    out.set(g.voucher_no, { stay: false, move: net, why: g.voucher_type });
  }
  return out;
}

// ===== القيد - the JE =====
async function jeByKey(key: string): Promise<string | null> {
  const rows = await list<{ name: string }>({ doctype: "Journal Entry", filters: [["cheque_no", "=", key], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
  return rows[0]?.name ?? null;
}
// toTasweya > 0: من الخزنة للتسوية (دائن الخزنة)، < 0: العكس - > 0: box → تسوية (credit the box), < 0: the reverse
export async function postTasweyaJe(p: { key: string; treasury: string; tasweya: string; date: string; toTasweya: number; remark: string }): Promise<{ name: string; created: boolean }> {
  const found = await jeByKey(p.key);
  if (found) return { name: found, created: false };
  const amount = r2(Math.abs(p.toTasweya));
  if (!(amount > 0)) throw new RepError("المبلغ صفر");
  // 🧾 التسوية عمرها ما تبقى بالسالب: الخارج منها ميزيدش عن اللي فيها - the تسوية never goes negative: what leaves ≤ what it holds
  if (p.toTasweya < 0) {
    const held = r2(num(await erpBalanceOn(p.tasweya, erpToday())));
    if (amount > held + 0.009) throw new RepError(`التسوية فيها ${held.toLocaleString("en-US")} بس — مينفعش يطلع منها ${amount.toLocaleString("en-US")}`);
  }
  const line = (account: string, debit: number, credit: number) => ({ account, debit_in_account_currency: debit, credit_in_account_currency: credit, cost_center: app.costCenter, branch: app.branch });
  const name = await erpTasweyaJournal(
    { treasury: p.treasury, tasweya: p.tasweya },
    {
      doctype: "Journal Entry",
      voucher_type: "Journal Entry",
      company: app.company,
      posting_date: p.date,
      cheque_no: p.key,
      cheque_date: p.date,
      user_remark: p.remark,
      accounts: p.toTasweya > 0 ? [line(p.tasweya, amount, 0), line(p.treasury, 0, amount)] : [line(p.treasury, amount, 0), line(p.tasweya, 0, amount)],
      docstatus: 1,
    }
  );
  return { name, created: true };
}

// ===== كشف التسوية - the تسوية statement =====
export interface TasweyaEntry {
  date: string;
  enteredAt: string;
  kind: "opening" | "moved" | "oldOut" | "deposit" | "return" | "other";
  amount: number; // + دخل التسوية، − خرج - + into the تسوية, − out
  balanceAfter: number;
  title: string;
  note: string;
  doc: { doctype: string; name: string; url: string | null } | null; // المستند الأصلي - the original document
  je: { doctype: string; name: string; url: string | null };
  by: string;
  // 📦 تفاصيل الرصيد الافتتاحي: الفواتير اللي فلوسها جوّه السطر ده - the opening's details: the invoices whose cash is in this line
  items?: { pe: string; peUrl: string | null; invoice: string | null; party: string; amount: number }[];
}
export interface TasweyaStatement {
  rep: { id: string; name: string };
  available: boolean;
  account: string | null;
  treasury: string | null;
  start: string | null;
  balance: number;
  totals: { opening: number; moved: number; oldOut: number; deposit: number; ret: number };
  entries: TasweyaEntry[];
  generatedAt: string;
}
const url = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};
export async function tasweyaBalances(): Promise<Map<string, number>> {
  const accounts = tasweyaAccounts();
  const bal = await accountBalances(accounts);
  return new Map(Object.entries(tasweyaConfig()?.accounts ?? {}).map(([repId, acc]) => [repId, bal.get(acc) ?? 0]));
}
export async function tasweyaStatement(rep: RepConfig): Promise<TasweyaStatement> {
  const account = tasweyaAccountOf(rep.id);
  const { reps } = await treasuryAccounts();
  const treasury = reps.find((r) => r.repId === rep.id)?.account ?? null;
  const base = { rep: { id: rep.id, name: rep.name }, account, treasury, start: tasweyaStart(), generatedAt: new Date().toISOString() };
  const empty = { opening: 0, moved: 0, oldOut: 0, deposit: 0, ret: 0 };
  if (!account) return { ...base, available: false, balance: 0, totals: empty, entries: [] };
  const rows = await list<Gl & { against: string | null }>({
    doctype: "GL Entry",
    filters: [["account", "=", account], ["is_cancelled", "=", 0]],
    fields: ["voucher_type", "voucher_no", "debit", "credit", "posting_date", "creation", "remarks", "owner", "against"],
    order_by: "posting_date asc, creation asc",
  }).catch((e) => {
    // الحساب لسه متعملش - the account isn't created yet
    if (/not found|does not exist|لا يوجد/i.test(String(e))) return [] as (Gl & { against: string | null })[];
    throw e;
  });
  // المستند الأصلي: نوعه (فاتورة / دفعة / قيد) - the original document's doctype
  const docs = Array.from(new Set(rows.map((g) => tasweyaNote(g.remarks)).flatMap((n) => (n && "doc" in n ? [n.doc] : []))));
  const peSet = new Set(docs.length ? (await list<{ name: string }>({ doctype: "Payment Entry", filters: [["name", "in", docs]], fields: ["name"] })).map((p) => p.name) : []);
  const peInfo = docs.length ? await list<{ name: string; party_name: string | null; paid_amount: number }>({ doctype: "Payment Entry", filters: [["name", "in", docs]], fields: ["name", "party_name", "paid_amount"] }) : [];
  const party = new Map(peInfo.map((p) => [p.name, p.party_name ?? ""]));
  const totals = { ...empty };
  let running = 0;
  const entries: TasweyaEntry[] = rows.map((g) => {
    const amount = r2(num(g.debit) - num(g.credit));
    running = r2(running + amount);
    const n = tasweyaNote(g.remarks);
    const by = /^dashboard@/.test(g.owner) ? "الداشبورد" : g.owner.replace(/@.*/, "");
    const je = { doctype: g.voucher_type, name: g.voucher_no, url: url(g.voucher_type, g.voucher_no) };
    const note = (g.remarks ?? "").split("\n").map((l) => l.replace(/^Note:\s*/, "")).filter((l) => !/^Reference #/.test(l))[0]?.slice(0, 160) ?? "";
    const docOf = (d: string) => ({ doctype: peSet.has(d) ? "Payment Entry" : d.startsWith("ACC-JV") ? "Journal Entry" : "Payment Entry", name: d, url: url(peSet.has(d) ? "Payment Entry" : d.startsWith("ACC-JV") ? "Journal Entry" : "Payment Entry", d) });
    let e: Omit<TasweyaEntry, "balanceAfter">;
    if (n?.kind === "opening") {
      totals.opening = r2(totals.opening + amount);
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "opening", amount, title: "📦 رصيد الخزنة قبل البداية", note, doc: null, je, by };
    } else if (n?.kind === "moved") {
      totals.moved = r2(totals.moved + amount);
      const who = party.get(n.doc);
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "moved", amount, title: `🔀 اتنقل من الخزنة${who ? ` — ${who}` : ""}`, note, doc: docOf(n.doc), je, by };
    } else if (n?.kind === "oldOut") {
      totals.oldOut = r2(totals.oldOut + amount);
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "oldOut", amount, title: "⬆️ اتورّد من الفلوس القديمة (قبل البداية)", note, doc: docOf(n.doc), je, by };
    } else if (g.voucher_type === "Payment Entry" && amount < 0) {
      totals.deposit = r2(totals.deposit + amount);
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "deposit", amount, title: "⬆️ توريد للخزنة الرئيسية", note, doc: null, je, by };
    } else if (n?.kind === "return") {
      totals.ret = r2(totals.ret + amount);
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "return", amount, title: "↩️ رجع لخزنة المندوب", note, doc: null, je, by };
    } else {
      e = { date: g.posting_date, enteredAt: String(g.creation).slice(0, 16), kind: "other", amount, title: amount > 0 ? "دخل" : "خرج", note, doc: null, je, by };
    }
    return { ...e, date: String(e.date).slice(0, 10), balanceAfter: running };
  });
  // 📦 الرصيد الافتتاحي متفصّل (لايف من GL الخزنة): رصيد قبل اليوم + توريدات اليوم + نقدي فواتير اليوم (كل فاتورة) + الباقي.
  // المجموع = نفس القيد بالظبط، فمفيش حاجة بتتحسب مرتين - the opening broken down (live from the box's GL); the parts add up
  // to the very same entry, so nothing is counted twice
  const remarksOf = new Map(rows.map((g) => [g.voucher_no, g.remarks]));
  const expanded: TasweyaEntry[] = [];
  let run2 = 0;
  for (const e of entries) {
    const parts = e.kind === "opening" && treasury ? await openingParts(treasury, e.date, e.amount, openingHints(remarksOf.get(e.je.name))).catch(() => null) : null;
    for (const part of parts ?? [{ title: e.title, amount: e.amount, items: undefined as TasweyaEntry["items"], note: e.note }]) {
      run2 = r2(run2 + part.amount);
      expanded.push({ ...e, title: part.title, note: part.note, amount: part.amount, items: part.items, balanceAfter: run2 });
    }
  }
  return { ...base, available: true, balance: running, totals, entries: groupMoved(expanded) };
}

// 💵 الدفعات اللي اتنقلت في نفس اليوم (2 أو أكتر) = سطر واحد "دفعات بدون فاتورة <اليوم>" بتفاصيلها - same-day moved payments = one line
function groupMoved(list: TasweyaEntry[]): TasweyaEntry[] {
  const out: TasweyaEntry[] = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    let j = i;
    while (j + 1 < list.length && list[j + 1].kind === "moved" && list[j + 1].date === e.date && list[j + 1].amount > 0) j++;
    if (e.kind !== "moved" || e.amount <= 0 || j === i) {
      out.push(e);
      continue;
    }
    const group = list.slice(i, j + 1);
    out.push({
      ...group[group.length - 1],
      title: `💵 دفعات بدون فاتورة ${dayAr(e.date)}`,
      note: `${group.length} دفعة`,
      amount: r2(group.reduce((t, x) => t + x.amount, 0)),
      doc: null,
      items: group.map((x) => ({ pe: x.doc?.name ?? x.je.name, peUrl: x.doc?.url ?? x.je.url, invoice: null, party: x.title.replace(/^🔀 اتنقل من الخزنة( — )?/, ""), amount: x.amount })),
    });
    i = j;
  }
  return out;
}
// 📌 سطور صريحة في ملاحظة الرصيد الافتتاحي: "• <العنوان> = <المبلغ>" - explicit lines in the opening's remark
export const HINT_LINE = (title: string, amount: number) => `• ${title} = ${r2(amount)}`;
function openingHints(remarks: string | null | undefined): { title: string; amount: number }[] {
  const out: { title: string; amount: number }[] = [];
  for (const l of String(remarks ?? "").split("\n")) {
    const m = /^(?:Note:\s*)?•\s*(.+?)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/.exec(l.trim());
    if (m) out.push({ title: m[1], amount: Number(m[2]) });
  }
  return out;
}

const WEEK_AR = ["الحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
const dayAr = (d: string) => `${WEEK_AR[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
// أجزاء الرصيد الافتتاحي ليوم day على الخزنة - the opening's parts for that day on the box
async function openingParts(treasury: string, day: string, total: number, hints: { title: string; amount: number }[] = []): Promise<{ title: string; amount: number; note: string; items?: TasweyaEntry["items"] }[] | null> {
  const [before, rows] = await Promise.all([
    list<{ d: number; c: number }>({ doctype: "GL Entry", filters: [["account", "=", treasury], ["is_cancelled", "=", 0], ["posting_date", "<", day]], fields: ["sum(debit) as d", "sum(credit) as c"] }),
    list<{ voucher_type: string; voucher_no: string; debit: number; credit: number; against: string | null }>({
      doctype: "GL Entry",
      filters: [["account", "=", treasury], ["is_cancelled", "=", 0], ["posting_date", "=", day], ["voucher_type", "=", "Payment Entry"]],
      fields: ["voucher_type", "voucher_no", "debit", "credit", "against"],
    }),
  ]);
  const pes = rows.length
    ? await list<{ name: string; party_name: string | null; ref: string | null }>({ doctype: "Payment Entry", filters: [["name", "in", rows.map((r) => r.voucher_no)]], fields: ["name", "party_name", "`tabPayment Entry Reference`.reference_name as ref"] })
    : [];
  const pe = new Map(pes.map((p) => [p.name, p]));
  const item = (r: (typeof rows)[number]) => ({ pe: r.voucher_no, peUrl: url("Payment Entry", r.voucher_no), invoice: pe.get(r.voucher_no)?.ref ?? null, party: pe.get(r.voucher_no)?.party_name ?? String(r.against ?? ""), amount: r2(num(r.debit) - num(r.credit)) });
  const invoiceIn = rows.filter((r) => num(r.debit) > 0 && pe.get(r.voucher_no)?.ref).map(item);
  const otherIn = rows.filter((r) => num(r.debit) > 0 && !pe.get(r.voucher_no)?.ref).map(item);
  const out = rows.filter((r) => num(r.credit) > 0).map(item);
  const sum = (l: { amount: number }[]) => r2(l.reduce((t, x) => t + x.amount, 0));
  const parts: { title: string; amount: number; note: string; items?: TasweyaEntry["items"] }[] = [];
  const prev = r2(num(before[0]?.d) - num(before[0]?.c));
  // سطور صريحة (اتكتبت في القيد): بتحل محل "رصيد قبل اليوم" و"اتورّد اليوم" - explicit lines replace "before" and "deposited"
  if (hints.length) {
    if (invoiceIn.length) parts.push({ title: `💵 نقدي فواتير ${dayAr(day)}`, amount: sum(invoiceIn), note: `${invoiceIn.length} فاتورة`, items: invoiceIn });
    if (otherIn.length) parts.push({ title: `💵 دخل من غير فاتورة يوم ${dayAr(day)}`, amount: sum(otherIn), note: "", items: otherIn });
    for (const h of hints) parts.push({ title: h.title, amount: r2(h.amount), note: "" });
    const rest = r2(total - sum(parts));
    if (Math.abs(rest) >= 0.01) parts.push({ title: "± فرق تاني على الخزنة", amount: rest, note: `رصيد قبل ${dayAr(day)} ${prev.toLocaleString("en-US")} · اتورّد ${sum(out).toLocaleString("en-US")}` });
    return parts;
  }
  if (Math.abs(prev) >= 0.01) parts.push({ title: `📦 رصيد الخزنة قبل ${dayAr(day)}`, amount: prev, note: prev < 0 ? "بالسالب: اتورّد للخزينة الرئيسية قبل كده أكتر من النقدي المتسجل" : "" });
  if (out.length) parts.push({ title: `⬆️ اتورّد / خرج يوم ${dayAr(day)}`, amount: sum(out), note: "", items: out });
  if (otherIn.length) parts.push({ title: `💵 دخل من غير فاتورة يوم ${dayAr(day)}`, amount: sum(otherIn), note: "", items: otherIn });
  if (invoiceIn.length) parts.push({ title: `💵 نقدي فواتير ${dayAr(day)}`, amount: sum(invoiceIn), note: `${invoiceIn.length} فاتورة`, items: invoiceIn });
  if (!parts.length) return null;
  const rest = r2(total - sum(parts));
  if (Math.abs(rest) >= 0.01) parts.push({ title: "± فرق تاني على الخزنة", amount: rest, note: "حركات تانية في اليوم ده (مش دفعات)" });
  return parts;
}

// ===== الإجراءات (users.treasurers) - the actions =====
const cleanAmount = (raw: unknown): number => {
  const v = r2(Number(raw));
  if (!Number.isFinite(v) || v <= 0) throw new RepError("اكتب مبلغ أكبر من صفر");
  return v;
};
export async function tasweyaAction(body: { rep?: unknown; action?: unknown; amount?: unknown; note?: unknown; key?: unknown; date?: unknown }, by: string): Promise<{ doc: string; doctype: string; amount: number; rep: RepConfig; created: boolean }> {
  const rep = typeof body.rep === "string" ? repById(body.rep) : null;
  if (!rep || isFactory(rep)) throw new RepError("المندوب مش موجود", 404);
  const action = body.action === "deposit" || body.action === "return" ? body.action : null;
  if (!action) throw new RepError("الإجراء مش معروف");
  const key = typeof body.key === "string" && /^[A-Za-z0-9-]{8,60}$/.test(body.key) ? body.key : null;
  if (!key) throw new RepError("الطلب ناقص — اعمل refresh وجرب تاني");
  const tasweya = tasweyaAccountOf(rep.id);
  const { main, reps } = await treasuryAccounts();
  const treasury = reps.find((r) => r.repId === rep.id)?.account ?? null;
  if (!tasweya || !treasury || !main.account) throw new RepError("حساب التسوية / الخزنة مش متظبط");
  const amount = cleanAmount(body.amount);
  const note = typeof body.note === "string" ? body.note.trim().replace(/\s+/g, " ").slice(0, 160) : "";
  const fullKey = `tsw-${action === "deposit" ? "dep" : "ret"}-${key}`;
  const balance = (await accountBalances([tasweya])).get(tasweya) ?? 0;
  // الإعادة بنفس المفتاح: بيرجع نفس المستند من غير ما يتأكد من الرصيد تاني - a retry returns the same doc
  if (amount > balance + 0.005) {
    const again = action === "return" ? await jeByKey(fullKey) : null;
    if (!again) throw new RepError(`المبلغ أكبر من رصيد التسوية (${balance.toLocaleString("en-US")} ج.م)`);
  }
  // 📅 التاريخ اللي اتختار (من بداية التسوية لحد النهارده)، والتسوية لازم يبقى فيها المبلغ يومها - the chosen date (start … today)
  const today = erpToday();
  const wanted = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : today;
  if (wanted > today) throw new RepError("مينفعش تاريخ بعد النهارده");
  const start = tasweyaStart();
  if (start && wanted < start) throw new RepError(`التسوية بتبدأ ${dm(start)} — اختار يوم من بعدها`);
  if (wanted !== today) {
    const heldThen = r2(num(await erpBalanceOn(tasweya, wanted)));
    const again = await jeByKey(fullKey);
    if (!again && amount > heldThen + 0.005) throw new RepError(`التسوية كان فيها ${heldThen.toLocaleString("en-US")} بس يوم ${dm(wanted)}`);
  }
  if (action === "deposit") {
    const pe = await postTransfer({
      key: fullKey,
      from: tasweya,
      to: main.account,
      mode: dashboardConfig.sales.repApp.modeOfPayment,
      amount,
      remarks: `⬆️ توريد من تسوية خزنة ${rep.name} للخزنة الرئيسية - ${wanted} (${by})${note ? ` — ${note}` : ""}`,
      allowed: [main.account, tasweya],
      date: wanted,
    });
    return { doc: pe, doctype: "Payment Entry", amount, rep, created: true };
  }
  const je = await postTasweyaJe({ key: fullKey, treasury, tasweya, date: wanted, toTasweya: -amount, remark: `↩️ رجع من التسوية لخزنة ${rep.name} (${by})${note ? ` — ${note}` : ""}` });
  return { doc: je.name, doctype: "Journal Entry", amount, rep, created: je.created };
}

// رصيد افتتاحي للخزنة يوم day (للتشيك) - the box's balance at the end of a day (a check helper)
export const boxBalanceOn = (account: string, day: string) => erpBalanceOn(account, day);
