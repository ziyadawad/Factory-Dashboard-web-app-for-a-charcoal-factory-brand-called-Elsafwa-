// 💳 عمليات المدينين المتنوعين: دفع / صرف / تعديل / إلغاء / تسوية. الجديد = قيد يومية بسطرين بنفس شكل القيود اليدوي (حساب المدينين
// باسم الطرف ← خزنة / بنك / حساب التسوية) ونفس مركز التكلفة والفرع من آخر قيد للطرف. التعديل = إلغاء + amend، ولو النسخة الجديدة
// فشلت الأصلي بيرجع. كل عملية ليها معاينة، والتنفيذ بيعيد نفس الفحوصات ويقف لو الرصيد اتغير بعد المعاينة
// Sundry-debtor actions: repay / give / edit / cancel / settle. A new one = a two-line Journal Entry shaped like the hand-made
// ones (the debtors account with the party ← a treasury / bank / settlement account), with the cost center and branch of the
// party's last entry. An edit = cancel + amend; if the new copy fails the original comes back. Every action has a preview, and
// doing it repeats the same checks and stops if the balance changed since the preview
import { dashboardConfig } from "@/config/dashboard.config";
import { actorInRemark, stripActor } from "./actor-context";
import { cancelPreview, type CancelPreview } from "./audit-admin";
import { isDay } from "./cairo-day";
import { copyOf, healMoves } from "./date-move";
import { forgetDebtors } from "./debtors";
import { debtorBalance, DEBTORS_ACCOUNT, erpList, num, r2 } from "./debtor-ledger";
import { DEBTOR_DOC, type DebtorAction, type DebtorOptions, type DebtorPreview, type DebtorRequest } from "./debtor-types";
import { docActors } from "./doc-actor";
import { DEBTOR_KEY, erpBalanceOn, erpDebtorJournal, erpDocUrl, erpGetRaw, erpOutcomeUnknown, erpToday, ErpUnavailableError } from "./erp";
import { amendSafely, arabicErpError, beginChange, cancelSafely, endChange } from "./erp-amend-safe";

export class DebtorError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}
type Doc = Record<string, unknown>;
type Line = { account: string; party: string | null; debit: number; credit: number };
const money = (n: number) => `${r2(n).toLocaleString("en-US")} ج.م`;
const dmy = (d: string) => d.split("-").reverse().join("/");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// «1110 - الخزينة - AC» ← «1110 - الخزينة»
const short = (account: string) => account.replace(/ - AC$/, "");

// ===== القوايم: الخزن والبنوك، وحسابات التسوية - the lists: treasuries / banks, and settlement accounts =====
// خزن المناديب والتسوية بتاعتهم ليهم شاشتهم، فمش هنا - the reps' boxes and their تسوية have their own screen, so not here
const NOT_HERE = /^\d+ - خزنة |^تسوية خزنة|^تحت التأكيد|^Bank Account/;
const NEEDS_PARTY = new Set(["Receivable", "Payable", "Cash", "Bank", "Stock", "Stock Adjustment", "Stock Received But Not Billed", "Fixed Asset", "Accumulated Depreciation"]);
let options: { at: number; value: DebtorOptions } | null = null;
export async function debtorOptions(): Promise<DebtorOptions> {
  if (options && Date.now() - options.at < 5 * 60_000) return options.value;
  const [accounts, companies] = await Promise.all([
    erpList<{ name: string; account_type: string | null; root_type: string }>({ doctype: "Account", filters: [["is_group", "=", 0], ["disabled", "=", 0]], fields: ["name", "account_type", "root_type"], order_by: "lft asc" }),
    erpList<{ write_off_account: string | null }>({ doctype: "Company", fields: ["write_off_account"] }),
  ]);
  const alive = new Set(accounts.map((a) => a.name));
  const treasuries = (dashboardConfig.home.monthSummary.moneyAccounts as string[]).filter((a) => alive.has(a) && !NOT_HERE.test(a));
  // المصروفات والإيرادات وحقوق الملكية + المسحوبات الشخصية (مستخدمة قبل كده) - expenses, income, equity + personal drawings (used before)
  const usable = accounts.filter((a) => !NEEDS_PARTY.has(a.account_type ?? "") && (["Expense", "Income", "Equity"].includes(a.root_type) || /مسحوبات شخصية/.test(a.name))).map((a) => a.name);
  const off = companies[0]?.write_off_account ?? null;
  const value = { treasuries, accounts: usable, writeOff: off && usable.includes(off) ? off : null };
  options = { at: Date.now(), value };
  return value;
}

// آخر قيد للطرف (وإلا آخر قيد على الحساب): الشركة ومركز التكلفة والفرع ونوع الطرف - the party's last entry (else the account's): company, cost center, branch, party type
async function patternOf(party: string): Promise<{ company: string; partyType: string; dims: Doc }> {
  const last = (mine: boolean) =>
    erpList<{ voucher_no: string; party_type: string }>({
      doctype: "GL Entry",
      filters: [["account", "=", DEBTORS_ACCOUNT], ["voucher_type", "=", "Journal Entry"], ["is_cancelled", "=", 0], ...(mine ? [["party", "=", party]] : [])],
      fields: ["voucher_no", "party_type"],
      order_by: "creation desc",
      limit_page_length: 1,
    });
  const known = await erpList<{ party_type: string }>({ doctype: "GL Entry", filters: [["account", "=", DEBTORS_ACCOUNT], ["party", "=", party]], fields: ["party_type"], limit_page_length: 1 });
  if (!party || !known.length) throw new DebtorError("المدين ده ملوش حركات على الحساب", 404);
  const row = (await last(true))[0] ?? (await last(false))[0];
  if (!row) throw new DebtorError("مفيش قيد قديم ننقل شكله", 409);
  const doc = await erpGetRaw<Doc>("Journal Entry", row.voucher_no);
  const line = ((doc.accounts as Doc[]) ?? []).find((l) => l.account === DEBTORS_ACCOUNT) ?? {};
  const dims = Object.fromEntries(["cost_center", "branch"].filter((k) => line[k]).map((k) => [k, line[k]]));
  return { company: String(doc.company), partyType: known[0].party_type, dims };
}

function amountOf(v: unknown): number {
  const n = r2(num(v));
  if (!(n > 0) || n > 50_000_000) throw new DebtorError("اكتب مبلغ صح");
  return n;
}
function dayOf(v: unknown): string {
  const d = String(v ?? "");
  if (!isDay(d)) throw new DebtorError("اختار التاريخ");
  if (d > erpToday()) throw new DebtorError("مينفعش تاريخ بعد النهارده");
  return d;
}

// ===== الخطة: المعاينة + طريقة التنفيذ - the plan: the preview + how to do it =====
interface Plan {
  preview: DebtorPreview;
  amount: number;
  reason: string;
  heal: { doctype: string; name: string }[]; // اللي لازم يرجع لو السيرفر وقع في النص - what must come back if the server dies half-way
  run: () => Promise<{ docs: string[]; done: string }>;
}
const accountMoves = async (deltas: Map<string, number>, warnings: string[]) => {
  const today = erpToday();
  const rows = await Promise.all(
    Array.from(deltas).filter(([, d]) => Math.abs(d) > 0.004).map(async ([account, d]) => {
      const before = await erpBalanceOn(account, today);
      return { account, before, after: r2(before + d), d };
    })
  );
  const treasuries = new Set((await debtorOptions()).treasuries);
  for (const r of rows) if (r.d < 0 && r.after < 0 && treasuries.has(r.account)) warnings.push(`⚠️ ${short(r.account)} هتبقى بالسالب: ${money(r.after)}`);
  return rows.map(({ account, before, after }) => ({ account, before, after }));
};

async function planNew(req: DebtorRequest, party: string, before: number): Promise<Plan> {
  const action = req.action as "pay" | "give" | "settle";
  const list = await debtorOptions();
  const account = String(req.account ?? "");
  if (!(action === "settle" ? list.accounts : list.treasuries).includes(account)) throw new DebtorError(action === "settle" ? "اختار حساب التسوية" : "اختار الخزنة / البنك");
  const date = dayOf(req.date);
  const reason = text(action === "settle" ? req.reason : req.note, 300);
  if (action === "settle" && reason.length < 3) throw new DebtorError("اكتب سبب التسوية");
  if (action === "settle" && Math.abs(before) < 0.01) throw new DebtorError("الرصيد صفر — مفيش حاجة تتقفل");
  const amount = action === "settle" ? Math.abs(before) : amountOf(req.amount);
  if (action === "pay" && amount > before + 0.004) throw new DebtorError(before > 0 ? `المبلغ أكبر من الرصيد (${money(before)})` : "مفيش مديونية عليه تتسدد");
  // صرف = مدين على الطرف؛ دفع = دائن؛ التسوية عكس الرصيد - give = debit the party; repay = credit; a settlement reverses the balance
  const debit = action === "give" || (action === "settle" && before < 0);
  const after = r2(before + (debit ? amount : -amount));
  const { company, partyType, dims } = await patternOf(party);
  const what = action === "pay" ? "سداد" : action === "give" ? "صرف جديد" : "تسوية وإقفال";
  const remark = action === "settle" ? `تسوية وإقفال حساب ${party} — ${reason}` : reason || (action === "pay" ? `وارد من ${party}` : `صرف لـ ${party}`);
  const side = (dr: boolean) => ({ debit_in_account_currency: dr ? amount : 0, credit_in_account_currency: dr ? 0 : amount });
  const warnings: string[] = [];
  const accounts = await accountMoves(new Map([[account, debit ? -amount : amount]]), warnings);
  return {
    amount,
    reason,
    heal: [],
    preview: {
      title: `${what} — ${party}`,
      balance: { before, after },
      changes: [],
      docs: [{ op: "create", doctype: "Journal Entry", name: null, url: null, text: `${dmy(date)} · مدين ${debit ? party : short(account)} · دائن ${debit ? short(account) : party} · ${money(amount)} · ${remark}` }],
      accounts,
      manualBy: null,
      warnings,
    },
    run: async () => {
      const key = String(req.key);
      const doc = {
        doctype: "Journal Entry",
        voucher_type: "Journal Entry",
        company,
        posting_date: date,
        docstatus: 1,
        user_remark: remark,
        cheque_no: key,
        cheque_date: date,
        accounts: [
          { account: DEBTORS_ACCOUNT, party_type: partyType, party, against_account: account, ...side(debit), ...dims }, // المقابل لازم يتكتب: الـ API مش بيملاه - the API does not fill it
          { account, against_account: party, ...side(!debit), ...dims },
        ],
      };
      let name: string;
      try {
        name = await erpDebtorJournal({ party, other: account }, doc);
      } catch (e) {
        // الرد ضاع: ممكن يكون اتسجل — بندوّر بالمفتاح - the answer got lost: it may be saved, so look the key up
        if (!(e instanceof ErpUnavailableError) && !erpOutcomeUnknown(e)) throw e;
        await new Promise((r) => setTimeout(r, 1500));
        const found = await byKey(key);
        if (!found) throw new DebtorError("ERPNext مردش — اضغط تأكيد تاني (مش هيتسجل مرتين)", 502);
        name = found;
      }
      return { docs: [name], done: `${what} ${money(amount)} ${action === "settle" ? "على" : debit ? "من" : "في"} ${short(account)} بتاريخ ${dmy(date)} → ${name}` };
    },
  };
}
async function byKey(key: string): Promise<string | null> {
  const rows = await erpList<{ name: string }>({ doctype: "Journal Entry", filters: [["cheque_no", "=", key]], fields: ["name"], order_by: "creation asc", limit_page_length: 1 });
  return rows[0]?.name ?? null;
}

// المستند لازم يكون معتمد وعلى حساب المدينين باسم الطرف ده — من غير كده الشاشة دي متلمسوش
// The document must be submitted and on the debtors account for this very party — otherwise this screen never touches it
async function target(req: DebtorRequest, party: string): Promise<{ doctype: string; name: string; doc: Doc; lines: Line[]; mine: number; cancel: CancelPreview; manualBy: string | null }> {
  const doctype = String(req.doctype ?? "");
  const name = String(req.name ?? "");
  if (doctype === "Sales Invoice") throw new DebtorError("دي فاتورة بيع — تتعدل أو تتلغي من صفحة العملاء / المناديب", 409);
  if (!["Journal Entry", "Payment Entry"].includes(doctype) || !/^[A-Za-z0-9-]{3,60}$/.test(name)) throw new DebtorError("المستند غلط");
  const [doc, lines, cancel] = await Promise.all([
    erpGetRaw<Doc>(doctype, name),
    erpList<Line>({ doctype: "GL Entry", filters: [["voucher_type", "=", doctype], ["voucher_no", "=", name], ["is_cancelled", "=", 0]], fields: ["account", "party", "debit", "credit"] }),
    cancelPreview(doctype, name),
  ]);
  if (num(doc.docstatus) !== 1) throw new DebtorError(num(doc.docstatus) === 2 ? "المستند ده ملغي خلاص — حدّث الصفحة" : "المستند ده مش معتمد", 409);
  const onDebtors = lines.filter((l) => l.account === DEBTORS_ACCOUNT);
  const own = onDebtors.filter((l) => (l.party ?? "") === party);
  if (!own.length) throw new DebtorError("المستند ده مش بتاع المدين ده", 404);
  // قيد واحد فيه مدينين كتير (الأرصدة الافتتاحية): غلطة هنا بتمسح أرصدة الكل - one entry for many debtors (opening balances): too wide for here
  if (new Set(onDebtors.map((l) => l.party)).size > 2) throw new DebtorError(`القيد ${name} فيه مدينين كتير مع بعض (أرصدة افتتاحية) — يتعدل من ERPNext نفسه`, 409);
  if (cancel.blockers.length) throw new DebtorError(`🔗 مربوط بيه مستندات معتمدة: ${cancel.blockers.map((b) => b.name).join("، ")} — لازم تتلغي الأول`, 409);
  const owner = String(doc.owner ?? "");
  const manual = !/^(dashboard|sales)@/i.test(owner);
  const manualBy = manual ? (await docActors([{ name, owner }]).catch(() => new Map<string, string>())).get(name) ?? owner.replace(/@.*/, "") : null;
  return { doctype, name, doc, lines, mine: r2(own.reduce((s, l) => s + num(l.debit) - num(l.credit), 0)), cancel, manualBy };
}
const isMine = (l: Line, party: string) => l.account === DEBTORS_ACCOUNT && (l.party ?? "") === party;
// الأطراف التانية اللي القيد بيلمسها (مدين تاني / مورد) - other parties the entry touches (another debtor / a supplier)
const othersOf = (lines: Line[], party: string) => Array.from(new Set(lines.filter((l) => l.party && !isMine(l, party)).map((l) => l.party as string)));
const plainAccounts = (lines: Line[], factor: number) => {
  const m = new Map<string, number>();
  for (const l of lines) if (!l.party) m.set(l.account, r2((m.get(l.account) ?? 0) + (num(l.debit) - num(l.credit)) * factor));
  return m;
};

async function planCancel(req: DebtorRequest, party: string, before: number): Promise<Plan> {
  const reason = text(req.reason, 300);
  if (reason.length < 3) throw new DebtorError("اكتب سبب الإلغاء");
  const t = await target(req, party);
  const warnings: string[] = [];
  const others = othersOf(t.lines, party);
  if (others.length) warnings.push(`⚠️ القيد ده بيغيّر حساب ${others.join("، ")} كمان`);
  if (t.cancel.invoices.length) warnings.push(`⚠️ هيتفك من: ${t.cancel.invoices.map((i) => i.name).join("، ")}`);
  const accounts = await accountMoves(plainAccounts(t.lines, -1), warnings);
  const amount = Math.abs(t.mine);
  return {
    amount,
    reason,
    heal: [], // إلغاء مقصود: مايرجعش لوحده - a wanted cancel: never put back by itself
    preview: {
      title: `إلغاء ${t.name} — ${party}`,
      balance: { before, after: r2(before - t.mine) },
      changes: [],
      docs: [{ op: "cancel", doctype: t.doctype, name: t.name, url: erpDocUrl(t.doctype, t.name), text: `${dmy(String(t.doc.posting_date))} · ${money(amount)}` }],
      accounts,
      manualBy: t.manualBy,
      warnings,
    },
    run: async () => {
      await cancelSafely(t.doctype, t.name);
      return { docs: [t.name], done: `إلغاء ${DEBTOR_DOC[t.doctype]} ${t.name} (${money(amount)}، ${dmy(String(t.doc.posting_date))})` };
    },
  };
}

async function planEdit(req: DebtorRequest, party: string, before: number): Promise<Plan> {
  const reason = text(req.reason, 300);
  if (reason.length < 3) throw new DebtorError("اكتب سبب التعديل");
  const t = await target(req, party);
  const field = t.doctype === "Journal Entry" ? "user_remark" : "remarks";
  const oldRemark = String(t.doc[field] ?? "");
  const oldNote = stripActor(oldRemark).trim();
  const oldDate = String(t.doc.posting_date).slice(0, 10);
  const oldAmount = Math.abs(t.mine);
  const date = dayOf(req.date);
  const amount = amountOf(req.amount);
  const note = typeof req.note === "string" ? req.note.trim().slice(0, 500) : oldNote;
  const changes: DebtorPreview["changes"] = [];
  if (date !== oldDate) changes.push({ label: "التاريخ", before: dmy(oldDate), after: dmy(date) });
  if (Math.abs(amount - oldAmount) > 0.004) changes.push({ label: "المبلغ", before: money(oldAmount), after: money(amount) });
  if (text(note, 500) !== text(oldNote, 500)) changes.push({ label: "الوصف", before: oldNote || "—", after: note || "—" });
  if (!changes.length) throw new DebtorError("مفيش حاجة اتغيرت");
  const amountChanged = changes.some((c) => c.label === "المبلغ");
  const rows = (t.doc.accounts as Doc[] | undefined) ?? [];
  if (amountChanged && t.doctype === "Journal Entry" && (rows.length !== 2 || rows.some((r) => r.reference_name))) throw new DebtorError("القيد ده فيه أكتر من سطرين أو مربوط بمستند — المبلغ يتعدل من ERPNext (التاريخ والوصف ينفعوا من هنا)", 409);
  if (amountChanged && t.doctype === "Payment Entry" && (((t.doc.references as Doc[] | undefined) ?? []).length || ((t.doc.deductions as Doc[] | undefined) ?? []).length)) throw new DebtorError("السند ده مربوط بفاتورة — المبلغ يتعدل من ERPNext (التاريخ والوصف ينفعوا من هنا)", 409);
  const factor = amount / oldAmount - 1;
  const warnings: string[] = [];
  const others = othersOf(t.lines, party);
  if (others.length && amountChanged) warnings.push(`⚠️ القيد ده بيغيّر حساب ${others.join("، ")} كمان`);
  const accounts = amountChanged ? await accountMoves(plainAccounts(t.lines, factor), warnings) : [];
  const copy = (): Doc => {
    const out = copyOf(t.doc, date, "", oldDate, new Map());
    // الختم «[اليوزر]» القديم بيفضل - the old «[user]» stamp stays
    const by = actorInRemark(oldRemark);
    if (changes.some((c) => c.label === "الوصف")) out[field] = by ? `[${by}] ${note}` : note;
    else out[field] = t.doc[field];
    if (t.doctype === "Payment Entry") {
      out.custom_remarks = 1;
      if (amountChanged) for (const k of ["paid_amount", "received_amount", "base_paid_amount", "base_received_amount"]) out[k] = amount;
    } else if (amountChanged) {
      out.accounts = (out.accounts as Doc[]).map((r) => {
        const dr = num(r.debit_in_account_currency) > 0;
        return { ...r, debit_in_account_currency: dr ? amount : 0, debit: dr ? amount : 0, credit_in_account_currency: dr ? 0 : amount, credit: dr ? 0 : amount };
      });
      out.total_debit = out.total_credit = out.total_amount = amount;
    }
    return out;
  };
  const summary = changes.map((c) => `${c.label}: ${c.before} ← ${c.after}`).join(" · ");
  return {
    amount,
    reason,
    heal: [{ doctype: t.doctype, name: t.name }],
    preview: {
      title: `تعديل ${t.name} — ${party}`,
      balance: { before, after: r2(before + (amountChanged ? t.mine * factor : 0)) },
      changes,
      docs: [
        { op: "cancel", doctype: t.doctype, name: t.name, url: erpDocUrl(t.doctype, t.name), text: `${dmy(oldDate)} · ${money(oldAmount)}` },
        { op: "amend", doctype: t.doctype, name: null, url: null, text: `نسخة معدلة من ${t.name} · ${dmy(date)} · ${money(amount)}` },
      ],
      accounts,
      manualBy: t.manualBy,
      warnings,
    },
    run: async () => {
      const next = copy(); // قبل الإلغاء: أي مشكلة في التجهيز = مفيش حاجة اتلغت - before the cancel: a problem here cancels nothing
      await cancelSafely(t.doctype, t.name);
      try {
        const made = await amendSafely(t.doctype, next);
        return { docs: [t.name, made.name], done: `تعديل ${t.name} ← ${made.name} (${summary})` };
      } catch (e) {
        const why = arabicErpError(e);
        let back: { name: string };
        try {
          back = await amendSafely(t.doctype, { ...copyOf(t.doc, oldDate, "", oldDate, new Map()), [field]: t.doc[field] });
        } catch (e2) {
          throw new HalfDone(`⚠️ ${t.name} اتلغى ولسه مرجعش — هيرجع لوحده مع أول عملية جاية (أو من ERPNext: Amend وبعدها Submit): ${arabicErpError(e2)}`);
        }
        throw new DebtorError(`${why} — المستند رجع زي ما كان برقم ${back.name}`, 502);
      }
    },
  };
}
// ملغي ومرجعش: سجل الرجوع بيفضل - cancelled and not back yet: the recovery record stays
class HalfDone extends DebtorError {
  constructor(message: string) {
    super(message, 502);
  }
}

async function planOf(req: DebtorRequest): Promise<Plan> {
  const party = String(req.party ?? "");
  if (!party || party.length > 140) throw new DebtorError("اختار المدين");
  const before = await debtorBalance(party);
  switch (req.action) {
    case "pay":
    case "give":
    case "settle":
      return planNew(req, party, before);
    case "edit":
      return planEdit(req, party, before);
    case "cancel":
      return planCancel(req, party, before);
    default:
      throw new DebtorError("عملية مش معروفة");
  }
}
export const debtorPreview = async (req: DebtorRequest): Promise<DebtorPreview> => (await planOf(req)).preview;

const LABEL: Record<DebtorAction, string> = { pay: "💵", give: "➕", edit: "✏️", cancel: "🗑️", settle: "🔁" };
export async function debtorDo(req: DebtorRequest): Promise<{ docs: string[]; balance: number; summary: string; amount: number; before: number }> {
  const fresh = req.action === "pay" || req.action === "give" || req.action === "settle";
  if (fresh) {
    if (!DEBTOR_KEY.test(String(req.key ?? ""))) throw new DebtorError("الطلب ناقص — افتح الشباك من تاني");
    const found = await byKey(String(req.key));
    if (found) {
      const balance = await debtorBalance(req.party);
      return { docs: [found], balance, before: balance, amount: num(req.amount), summary: `${LABEL[req.action]} ${req.party}: متسجل قبل كده → ${found}` };
    }
  }
  await healMoves(); // أي تغيير وقف في النص بيرجع الأول - anything left half-way is put back first
  const party = String(req.party ?? "");
  const lock = `debtor:${party}`;
  const plan = await planOf(req);
  if (typeof req.expect !== "number" || Math.abs(req.expect - plan.preview.balance.before) > 0.004) throw new DebtorError(`الرصيد اتغير وبقى ${money(plan.preview.balance.before)} — راجع تاني قبل ما تأكد`, 409);
  if (!(await beginChange(lock, plan.heal))) throw new DebtorError("فيه عملية تانية على المدين ده دلوقتي — استنى شوية وجرّب تاني", 409);
  let keep = false;
  try {
    // تاني قراية جوه القفل: عملية خلصت بين الفحص والقفل - read again inside the lock: an action may have finished in between
    if (Math.abs((await debtorBalance(party)) - plan.preview.balance.before) > 0.004) throw new DebtorError("الرصيد اتغير دلوقتي — راجع تاني قبل ما تأكد", 409);
    const { docs, done } = await plan.run();
    forgetDebtors();
    const balance = await debtorBalance(party).catch(() => plan.preview.balance.after);
    return {
      docs,
      balance,
      before: plan.preview.balance.before,
      amount: plan.amount,
      summary: `${LABEL[req.action]} ${party}: ${done}${plan.reason ? ` — ${req.action === "pay" || req.action === "give" ? "الوصف" : "السبب"}: ${plan.reason}` : ""} · الرصيد ${money(plan.preview.balance.before)} ← ${money(balance)}${plan.preview.manualBy ? ` · (كان يدوي بواسطة ${plan.preview.manualBy})` : ""}`,
    };
  } catch (e) {
    keep = e instanceof HalfDone;
    if (e instanceof DebtorError) throw e;
    throw new DebtorError(arabicErpError(e), 502);
  } finally {
    if (!keep) await endChange(lock).catch((e) => console.error("[debtors] lock not cleared:", e instanceof Error ? e.message : e));
  }
}
