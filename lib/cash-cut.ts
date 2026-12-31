// 💵 تعديل بيقلل فاتورة مدفوعة (خصم / مرتجع / تعديل / دمج): النقدي بيقل بنفس المبلغ في نفس الخطوة، فمفيش مدفوع زيادة ولا رصيد وهمي.
// الدفعة نفسها بتتلغى وترجع بالمبلغ الصح (نفس اليوم ونفس الخزنة). النقدي اللي لسه في خزنة المندوب بس: المحفظة، التحصيل، واللي
// اتورّد خلاص بيفضلوا رصيد للعميل مع تنبيه
// An edit that lowers a PAID invoice (discount / return / edit / merge): the cash goes down by the same amount in the same
// step, so there is no extra paid and no fake credit. The payment itself is cancelled and re-made with the right amount
// (same day, same box). Only cash still in the rep's box: wallet money, collections and cash already deposited stay as a
// customer credit, with a warning
import { erpGetRaw, erpPost } from "./erp";
import { amendSafely, beginChange, cancelSafely, endChange } from "./erp-amend-safe";
import { copyOf } from "./date-move";
import { isCollectionPayment } from "./leftover-money";
import { RepError } from "./rep-sales";
import { treasuryAccounts } from "./rep-treasury";

type Doc = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
async function list<T>(body: Doc): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// الدفعات اللي نقديتها لسه في خزنة مندوب: التوريد بياخد الأقدم الأول، فالدفعة لسه موجودة لو الرصيد يكفيها هي وكل اللي دخل بعدها
// The payments whose cash is still in a rep's box: a deposit takes the oldest money first, so a payment is still there when
// the balance covers it plus everything that came in after it
export async function heldCash(payments: { name: string; account: string | null; date: string }[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!payments.length) return out;
  const boxes = new Set((await treasuryAccounts()).reps.map((r) => r.account).filter(Boolean));
  for (const box of Array.from(new Set(payments.map((p) => p.account)))) {
    if (!box || !boxes.has(box)) continue;
    const mine = payments.filter((p) => p.account === box);
    const from = mine.map((p) => p.date).sort()[0];
    const base = [["account", "=", box], ["is_cancelled", "=", 0]];
    const [bal, ins] = await Promise.all([
      list<{ bal: number }>({ doctype: "GL Entry", filters: base, fields: ["sum(debit) - sum(credit) as bal"] }),
      list<{ voucher_no: string; debit: number }>({ doctype: "GL Entry", filters: [...base, ["posting_date", ">=", from], ["debit", ">", 0]], fields: ["voucher_no", "debit"], order_by: "posting_date desc, creation desc" }),
    ]);
    let left = num(bal[0]?.bal);
    for (const g of ins) {
      left = r2(left - num(g.debit));
      if (left < -0.009) break;
      if (mine.some((p) => p.name === g.voucher_no)) out.add(g.voucher_no);
    }
  }
  return out;
}

export interface CashCut {
  pe: string;
  before: number; // مبلغ الدفعة - the payment's amount
  after: number;
}
export const cutText = (c: CashCut) => `💵 الدفعة النقدي ${c.pe}: ${c.before.toLocaleString("en-US")} ← ${c.after.toLocaleString("en-US")} (${r2(c.before - c.after).toLocaleString("en-US")} رجعوا للعميل كاش وخرجوا من خزنة المندوب)`;

// قد إيه يتشال من نقدي الفاتورة (الأحدث الأول)؛ اللي ميتشالش بيفضل رصيد - how much comes off the invoice's cash (latest first); the rest stays a credit
export async function planCashCuts(invoice: string, lines: { id: string; pe: string | null; kind: string; amount: number; account: string | null; date: string; viaTransfer: boolean }[], excess: number): Promise<CashCut[]> {
  const cash = lines.filter((l) => l.kind === "cash" && l.pe && l.id === l.pe && !l.viaTransfer);
  if (!(excess > 0.009) || !cash.length) return [];
  const held = await heldCash(cash.map((l) => ({ name: l.pe!, account: l.account, date: l.date })));
  const cuts: CashCut[] = [];
  let left = excess;
  for (const l of [...cash].reverse()) {
    if (left <= 0.009 || !held.has(l.pe!)) continue;
    const pe = await erpGetRaw("Payment Entry", l.pe!);
    const refs = (pe.references as Doc[]) ?? [];
    // دفعة على الفاتورة دي بس ومبلغها كله عليها (من غير تغيير طريقة / آجل قبل كده) - this invoice's own payment, wholly on it
    if (isCollectionPayment(pe) || refs.length !== 1 || refs[0].reference_name !== invoice || Math.abs(num(pe.paid_amount) - l.amount) > 0.009) continue;
    const take = r2(Math.min(left, l.amount));
    cuts.push({ pe: l.pe!, before: l.amount, after: r2(l.amount - take) });
    left = r2(left - take);
  }
  return cuts;
}

// نسخة من الدفعة بمبلغ تاني (كله على الفاتورة) - a copy of the payment with another amount (all of it on the invoice)
export function resized(snap: Doc, amount: number, note: string, invoice?: string): Doc {
  const day = String(snap.posting_date).slice(0, 10);
  const copy = copyOf(snap, day, note, day, new Map());
  for (const k of ["paid_amount", "received_amount"]) copy[k] = amount;
  for (const k of ["base_paid_amount", "base_received_amount", "base_paid_amount_after_tax", "base_received_amount_after_tax", "paid_amount_after_tax", "received_amount_after_tax", "total_allocated_amount", "base_total_allocated_amount", "unallocated_amount", "difference_amount", "in_words", "base_in_words"]) delete copy[k];
  copy.references = ((copy.references as Doc[]) ?? []).map((r) => ({ ...r, reference_name: invoice ?? r.reference_name, allocated_amount: amount }));
  return copy;
}

// التنفيذ ثم post (قيد الخصم / المرتجع). فشل post من غير شك = الدفعات بترجع بمبلغها - run the cuts, then post (the discount JE / the
// return). If post definitely failed, the payments come back in full
export async function withCashCuts<T>(invoice: string, cuts: CashCut[], note: string, isUnknown: (e: unknown) => boolean, post: () => Promise<T>): Promise<T> {
  if (!cuts.length) return post();
  const key = `cut:${invoice}`;
  if (!(await beginChange(key, cuts.map((c) => ({ doctype: "Payment Entry", name: c.pe })), { what: `✏️ ${note}`.slice(0, 200) }))) throw new RepError("الفاتورة دي بتتغير دلوقتي — استنى شوية وجرّب تاني", 409);
  const done: { snap: Doc; from: string; made: string | null; full: number }[] = [];
  let posting = false;
  try {
    for (const c of cuts) {
      const snap = await erpGetRaw("Payment Entry", c.pe);
      await cancelSafely("Payment Entry", c.pe);
      const step = { snap, from: c.pe, made: null as string | null, full: c.before };
      done.push(step);
      if (c.after > 0.009) {
        step.made = (await amendSafely("Payment Entry", resized(snap, c.after, `✏️ النقدي قل من ${c.before} لـ ${c.after} - ${note}`))).name;
        await renamePayment(c.pe, step.made);
      }
    }
    posting = true;
    const out = await post();
    await endChange(key).catch(() => {});
    return out;
  } catch (e) {
    // مش عارفين اتسجل ولا لأ: الإعادة بنفس المفتاح بتكمّل - unknown outcome: a retry with the same key completes it
    if (posting && isUnknown(e)) {
      await endChange(key).catch(() => {});
      throw e;
    }
    for (const d of done) {
      if (d.made) await cancelSafely("Payment Entry", d.made);
      const back = await amendSafely("Payment Entry", { ...resized(d.snap, d.full, "↩️ رجعت بمبلغها بعد فشل التعديل"), amended_from: d.made ?? d.from });
      await renamePayment(d.made ?? d.from, back.name);
    }
    await endChange(key).catch(() => {});
    throw e;
  }
}

// 🗂️ سجلات Neon اللي بتشاور على الدفعة - the Neon records pointing at the payment
export async function renamePayment(old: string, now: string): Promise<void> {
  const { neon } = await import("./neon-db");
  const { basketDatabaseUrl } = await import("./customer-store");
  const { EDITS_TABLE } = await import("./invoice-edit-store");
  const url = basketDatabaseUrl();
  if (!url) return;
  const sql = neon(url);
  const has = async (t: string) => !!((await sql.query(`SELECT to_regclass($1) AS t`, [t])) as { t: string | null }[])[0]?.t;
  if (await has("wallet_confirmations")) await sql.query(`UPDATE wallet_confirmations SET pe = $2 WHERE pe = $1`, [old, now]);
  if (await has("invoice_payment_changes")) {
    await sql.query(`UPDATE invoice_payment_changes SET pe = $2 WHERE pe = $1`, [old, now]);
    await sql.query(`UPDATE invoice_payment_changes SET source = $2 WHERE source = $1`, [old, now]);
  }
  if (await has(EDITS_TABLE)) {
    const q = [JSON.stringify(old), JSON.stringify(now)];
    await sql.query(`UPDATE ${EDITS_TABLE} SET docs = replace(docs::text, $1, $2)::jsonb WHERE docs::text LIKE '%' || $1 || '%'`, q);
    // سطر «مدفوع ← آجل» بيشاور على الدفعة باسمها - a "paid → credit" line names its payment
    await sql.query(`UPDATE ${EDITS_TABLE} SET details = jsonb_set(details, '{line}', to_jsonb($2::text)) WHERE details->>'line' = $1`, [old, now]);
  }
}
