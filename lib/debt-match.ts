// 📋 مطابقة مديونيات العملاء على كشف المناديب الورق (sales.debtSheet): الفرق بين رصيد العميل في آخر يوم معين والمبلغ الصح بيتسجل
// قيد يومية بتاريخ اليوم ده (سطر للعميل / المقابل «فروقات مطابقة مديونيات العملاء»)، فأي فاتورة أو تحصيل بعده بيفضل زي ما هو فوقه.
//   مديونية زيادة ← دائن العميل على أقدم فواتيره المفتوحة · ناقصة ← مدين العميل على أحدث فواتيره (عشان تبان في مديونية المندوب)
// و«⚠️ مديونيات مش في الكشف»: عملاء المندوب اللي كان عليهم رصيد آخر يوم الكشف ومش مكتوبين فيه (Neon: debt_review — مش في الكود،
// الريبو عام)، لحد ما كل سطر يتعدل / يتصفر / يتقال عليه تمام
// Matching customer debts to the reps' paper sheet: the difference between a customer's balance at the end of a day and the
// right amount is a Journal Entry dated that day (a customer line / «فروقات مطابقة مديونيات العملاء»), so every later invoice
// or collection stays on top of it. Too high → credit the customer on his oldest open invoices; too low → debit him on his
// newest ones (so it shows in the rep's debt). And «⚠️ مديونيات مش في الكشف»: the rep's customers with a balance at the end of
// the sheet's day who are not on it (Neon: debt_review — never in the code, the repo is public), until every line is handled
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { cairoToday, isDay } from "./cairo-day";
import { DEBT_MATCH_ACCOUNT_NAME, erpDebtMatchJournal, erpDocUrl, erpOutcomeUnknown, erpPost, ErpUnavailableError } from "./erp";
import { neon, type NeonQueryFunction } from "./neon-db";
import { noCache } from "./no-cache";
import { RepError } from "./rep-sales";
import { repById } from "./rep-auth";
import type { DebtReviewLine, DebtReviewPreview } from "./debt-review-types";

const app = dashboardConfig.sales.repApp;
export const SHEET_DATE = dashboardConfig.sales.debtSheetDate;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const egp = (n: number) => r2(n).toLocaleString("en-US");

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// حساب العملاء الافتراضي للشركة (بيوزر الداشبورد) - the company's default receivable account (as the dashboard user)
let receivable: string | null = null;
export async function receivableAccount(): Promise<string> {
  if (receivable) return receivable;
  const rows = await list<{ default_receivable_account: string | null }>({ doctype: "Company", filters: [["name", "=", app.company]], fields: ["default_receivable_account"] });
  const found = rows[0]?.default_receivable_account;
  if (!found) throw new RepError(`الشركة ${app.company} ملهاش Default Receivable Account في ERPNext`);
  return (receivable = found);
}

// رصيد العملاء على حساب العملاء (لحد آخر يوم معين، أو دلوقتي) - customers' balances on the receivable account (at the end of a day, or now)
export async function debtsAt(customers: string[], date?: string): Promise<Map<string, number>> {
  const out = new Map(customers.map((c) => [c, 0]));
  if (!customers.length) return out;
  const rows = await list<{ party: string; d: number | null; c: number | null }>({
    doctype: "GL Entry",
    filters: [
      ["company", "=", app.company],
      ["account", "=", await receivableAccount()],
      ["party_type", "=", "Customer"],
      ["party", "in", customers],
      ["is_cancelled", "=", 0],
      ...(date ? [["posting_date", "<=", date]] : []),
    ],
    fields: ["party", "sum(debit) as d", "sum(credit) as c"],
    group_by: "party",
  });
  for (const r of rows) out.set(r.party, r2(num(r.d) - num(r.c)));
  return out;
}

export async function matchAccount(): Promise<string> {
  const rows = await list<{ name: string }>({ doctype: "Account", filters: [["company", "=", app.company], ["account_name", "=", DEBT_MATCH_ACCOUNT_NAME], ["is_group", "=", 0], ["disabled", "=", 0]], fields: ["name"], limit_page_length: 1 });
  if (!rows[0]) throw new RepError(`حساب «${DEBT_MATCH_ACCOUNT_NAME}» مش موجود في ERPNext`, 409);
  return rows[0].name;
}
export async function journalByKey(key: string): Promise<string | null> {
  const rows = await list<{ name: string }>({ doctype: "Journal Entry", filters: [["cheque_no", "=", key], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 });
  return rows[0]?.name ?? null;
}

type Line = { invoice: string | null; debit: number; credit: number };
// سطور عميل واحد لفرق (بالسالب = دائن على أقدم المفتوح، بالموجب = مدين على أحدث المدفوع). اللي ملوش فاتورة = سطر من غير ربط
// One customer's lines for a difference (negative = credit on the oldest open ones, positive = debit on the newest paid ones).
// What no invoice can take = an unlinked line. balance = رصيده في اليوم ده: اللي بالسالب بيتقفل من غير ربط الأول
export async function linesFor(customer: string, diff: number, date: string, balance: number): Promise<Line[]> {
  const receivable = await receivableAccount();
  const rows = await list<{ name: string; grand_total: number; rounded_total: number | null; outstanding_amount: number }>({
    doctype: "Sales Invoice",
    filters: [["customer", "=", customer], ["docstatus", "=", 1], ["is_return", "=", 0], ["debit_to", "=", receivable], ["company", "=", app.company], ["posting_date", "<=", date], ...(diff < 0 ? [["outstanding_amount", ">", 0]] : [])],
    fields: ["name", "grand_total", "rounded_total", "outstanding_amount"],
    order_by: diff < 0 ? "posting_date asc, creation asc" : "posting_date desc, creation desc",
  });
  const out: Line[] = [];
  const push = (invoice: string | null, amount: number) => amount > 0.004 && out.push({ invoice, debit: diff > 0 ? r2(amount) : 0, credit: diff < 0 ? r2(amount) : 0 });
  let left = r2(Math.abs(diff));
  if (diff > 0 && balance < 0) {
    const plain = Math.min(left, -balance);
    push(null, plain);
    left = r2(left - plain);
  }
  for (const r of rows) {
    if (left <= 0.004 || out.length >= 30) break;
    const open = num(r.outstanding_amount);
    const room = diff < 0 ? open : r2((num(r.rounded_total) || num(r.grand_total)) - open);
    const take = r2(Math.min(left, room));
    if (take <= 0.004) continue;
    push(r.name, take);
    left = r2(left - take);
  }
  push(null, left);
  return out;
}

// 📋 قيد واحد (عميل أو كذا عميل) بتاريخ اليوم ده. المفتاح في cheque_no: الإعادة بترجّع نفس القيد
// One JE (one or more customers) dated that day. The key is in cheque_no: a retry returns the same JE
export async function postDebtMatch(p: { key: string; date: string; items: { customer: string; diff: number; balance: number }[]; remark: string }): Promise<string> {
  const found = await journalByKey(p.key);
  if (found) return found;
  const items = p.items.filter((i) => Math.abs(i.diff) > 0.004);
  if (!items.length) throw new RepError("مفيش فرق يتسجل");
  const [receivable, diffAccount] = await Promise.all([receivableAccount(), matchAccount()]);
  const dims = { cost_center: app.costCenter, branch: app.branch };
  const accounts: Record<string, unknown>[] = [];
  for (const i of items) {
    for (const l of await linesFor(i.customer, r2(i.diff), p.date, i.balance)) {
      accounts.push({
        account: receivable,
        party_type: "Customer",
        party: i.customer,
        debit_in_account_currency: l.debit,
        credit_in_account_currency: l.credit,
        ...(l.invoice ? { reference_type: "Sales Invoice", reference_name: l.invoice } : {}),
        ...dims,
      });
    }
  }
  // المقابل: سطر مدين وسطر دائن (لو القيد فيه الاتنين) عشان كل اتجاه يبان - the other side: a line per direction, so both show
  const up = r2(items.reduce((s, i) => s + Math.max(0, i.diff), 0));
  const down = r2(items.reduce((s, i) => s + Math.max(0, -i.diff), 0));
  if (down > 0) accounts.push({ account: diffAccount, debit_in_account_currency: down, credit_in_account_currency: 0, ...dims });
  if (up > 0) accounts.push({ account: diffAccount, debit_in_account_currency: 0, credit_in_account_currency: up, ...dims });
  try {
    return await erpDebtMatchJournal(
      { receivable, diff: diffAccount, customers: items.map((i) => i.customer) },
      { doctype: "Journal Entry", voucher_type: "Journal Entry", company: app.company, posting_date: p.date, cheque_no: p.key, cheque_date: p.date, user_remark: p.remark, accounts, docstatus: 1 }
    );
  } catch (e) {
    // مردش؟ ممكن يكون اتسجل: بندوّر بالمفتاح - no answer? it may be there: look the key up
    if (erpOutcomeUnknown(e) || e instanceof ErpUnavailableError) {
      const there = await journalByKey(p.key).catch(() => null);
      if (there) return there;
    }
    throw e;
  }
}

// ===== ⚠️ مديونيات مش في الكشف (Neon) - debts not on the sheet =====
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<unknown> | null = null;
export async function reviewDb(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  client ??= neon(url);
  const sql = client;
  ready ??= sql
    .query(
      `CREATE TABLE IF NOT EXISTS debt_review (
        id serial PRIMARY KEY,
        rep_id text NOT NULL,
        customer text NOT NULL,
        sheet_date text NOT NULL,
        debt_at numeric NOT NULL,
        status text NOT NULL DEFAULT 'open',
        amount numeric,
        doc text,
        handled_by text,
        handled_at timestamptz,
        locked_until timestamptz,
        UNIQUE (rep_id, customer, sheet_date)
      )`
    )
    .catch((e) => {
      ready = null;
      throw e;
    });
  await ready;
  return sql;
}
type Row = { id: number; rep_id: string; customer: string; debt_at: string };
async function openRows(repId?: string): Promise<Row[]> {
  const sql = await reviewDb();
  const rows = (await sql.query(`SELECT id, rep_id, customer, debt_at FROM debt_review WHERE status = 'open' AND sheet_date = $1 ORDER BY id`, [SHEET_DATE])) as Row[];
  return repId ? rows.filter((r) => r.rep_id === repId) : rows;
}

// 🔢 عدد السطور اللي لسه لكل مندوب (كاش 60 ثانية) - the lines still open per rep (60 s cache)
let countsCache: { at: number; value: Record<string, number> } | null = null;
export async function debtReviewCounts(): Promise<Record<string, number>> {
  if (countsCache && !noCache(countsCache.at) && Date.now() - countsCache.at < 60_000) return countsCache.value;
  const rows = await openRows();
  const now = await debtsAt(Array.from(new Set(rows.map((r) => r.customer))));
  const value: Record<string, number> = {};
  // اللي رصيده بقى صفر لوحده (دفع / فاتورة) مش محتاج حاجة - one that reached zero by itself needs nothing
  for (const r of rows) if (Math.abs(now.get(r.customer) ?? 0) > 0.009) value[r.rep_id] = (value[r.rep_id] ?? 0) + 1;
  countsCache = { at: Date.now(), value };
  return value;
}

export async function debtReviewList(repId: string): Promise<DebtReviewLine[]> {
  const rows = await openRows(repId);
  const names = rows.map((r) => r.customer);
  if (!names.length) return [];
  const [now, invoices, payments] = await Promise.all([
    debtsAt(names),
    list<{ name: string; customer: string; posting_date: string; grand_total: number }>({
      doctype: "Sales Invoice",
      filters: [["customer", "in", names], ["docstatus", "=", 1], ["is_return", "=", 0]],
      fields: ["name", "customer", "posting_date", "grand_total"],
      order_by: "posting_date desc, creation desc",
    }),
    list<{ name: string; party: string; posting_date: string; paid_amount: number }>({
      doctype: "Payment Entry",
      filters: [["party_type", "=", "Customer"], ["party", "in", names], ["docstatus", "=", 1], ["payment_type", "=", "Receive"]],
      fields: ["name", "party", "posting_date", "paid_amount"],
      order_by: "posting_date desc, creation desc",
    }),
  ]);
  return rows
    .map((r): DebtReviewLine => {
      const inv = invoices.find((x) => x.customer === r.customer);
      const pay = payments.find((x) => x.party === r.customer);
      return {
        customer: r.customer,
        debt: now.get(r.customer) ?? 0,
        debtAtSheet: r2(num(r.debt_at)),
        lastInvoice: inv ? { name: inv.name, date: String(inv.posting_date).slice(0, 10), amount: r2(num(inv.grand_total)), url: erpDocUrl("Sales Invoice", inv.name) } : null,
        lastPayment: pay ? { name: pay.name, date: String(pay.posting_date).slice(0, 10), amount: r2(num(pay.paid_amount)), url: erpDocUrl("Payment Entry", pay.name) } : null,
      };
    })
    .filter((l) => Math.abs(l.debt) > 0.009)
    .sort((a, b) => Math.abs(b.debt) - Math.abs(a.debt));
}

type Request = { action?: unknown; mode?: unknown; rep?: unknown; customer?: unknown; amount?: unknown; date?: unknown; key?: unknown };
// set = المبلغ الصح في آخر اليوم المختار · zero = صفر النهارده - set = the right amount at the end of the picked day; zero = nothing owed today
async function planOf(body: Request) {
  const rep = repById(String(body.rep ?? ""));
  if (!rep) throw new RepError("المندوب مش موجود", 404);
  const customer = String(body.customer ?? "");
  const row = (await openRows(rep.id)).find((r) => r.customer === customer);
  if (!row) throw new RepError("السطر ده اتراجع خلاص — حدّث الصفحة", 409);
  const today = cairoToday();
  const zero = body.action === "zero" || body.mode === "zero";
  const date = zero ? today : String(body.date ?? "");
  if (!isDay(date) || date > today) throw new RepError("التاريخ غلط");
  const raw = zero ? 0 : typeof body.amount === "number" ? body.amount : Number(String(body.amount ?? "").trim() || NaN);
  if (!Number.isFinite(raw) || raw < 0 || raw > 10_000_000) throw new RepError("اكتب المديونية الصح (صفر أو أكتر)");
  const amount = r2(raw);
  const [then, now] = await Promise.all([debtsAt([customer], date), debtsAt([customer])]);
  const before = then.get(customer) ?? 0;
  const current = now.get(customer) ?? 0;
  const diff = r2(amount - before);
  const preview: DebtReviewPreview = { customer, date, before, amount, diff, now: current, after: r2(current + diff) };
  return { rep, row, preview };
}
export const previewDebtReview = async (body: Request) => (await planOf(body)).preview;

export async function applyDebtReview(body: Request, by: string): Promise<{ summary: string; doc: string | null; amount: number }> {
  const sql = await reviewDb();
  const finish = async (id: number, status: string, amount: number, doc: string | null) => {
    await sql.query(`UPDATE debt_review SET status = $2, amount = $3, doc = $4, handled_by = $5, handled_at = now(), locked_until = NULL WHERE id = $1`, [id, status, amount, doc, by]);
    countsCache = null;
  };
  if (body.action === "ok") {
    const rep = repById(String(body.rep ?? ""));
    const row = rep && (await openRows(rep.id)).find((r) => r.customer === String(body.customer ?? ""));
    if (!rep || !row) throw new RepError("السطر ده اتراجع خلاص — حدّث الصفحة", 409);
    const debt = (await debtsAt([row.customer])).get(row.customer) ?? 0;
    await finish(row.id, "ok", debt, null);
    return { summary: `✅ ${row.customer} (${rep.name}): المديونية ${egp(debt)} تمام زي ما هي`, doc: null, amount: debt };
  }
  if (body.action !== "set" && body.action !== "zero") throw new RepError("طلب غلط");
  const key = `debtfix-${String(body.key ?? "")}`;
  if (!/^debtfix-[A-Za-z0-9-]{8,60}$/.test(key)) throw new RepError("طلب ناقص (المفتاح)");
  const { rep, row, preview: first } = await planOf(body);
  // 🔒 عملية واحدة على السطر في المرة، والرصيد بيتقري تاني بعد القفل - one at a time per line; the balance is read again under the lock
  const locked = (await sql.query(`UPDATE debt_review SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'open' AND (locked_until IS NULL OR locked_until < now()) RETURNING id`, [row.id])) as unknown[];
  if (!locked.length) throw new RepError("السطر ده بيتعدل دلوقتي — استنى دقيقة", 409);
  try {
    let doc = await journalByKey(key);
    let p = first;
    if (!doc) {
      p = (await planOf(body)).preview;
      if (Math.abs(p.diff) > 0.004) {
        const what = p.date === SHEET_DATE ? `مطابقة مديونية على كشف ${dm(SHEET_DATE)}` : `${body.action === "zero" ? "تصفير" : "تعديل"} مديونية ${row.customer} يوم ${dm(p.date)}`;
        doc = await postDebtMatch({ key, date: p.date, items: [{ customer: row.customer, diff: p.diff, balance: p.before }], remark: `${what} - [${by}]` });
      }
    }
    await finish(row.id, body.action === "zero" ? "zeroed" : "fixed", p.amount, doc);
    return { summary: `📋 ${row.customer} (${rep.name}): المديونية آخر يوم ${dm(p.date)} بقت ${egp(p.amount)}${doc ? ` → ${doc}` : " (كانت مظبوطة)"}`, doc, amount: p.amount };
  } catch (e) {
    // ERPNext مردش؟ السطر بيفضل مقفول الدقيقة دي (القيد ممكن يظهر) - no answer: the line stays locked for the minute (the JE may show up)
    if (!erpOutcomeUnknown(e) && !(e instanceof ErpUnavailableError)) await sql.query(`UPDATE debt_review SET locked_until = NULL WHERE id = $1`, [row.id]).catch(() => undefined);
    throw e;
  }
}
