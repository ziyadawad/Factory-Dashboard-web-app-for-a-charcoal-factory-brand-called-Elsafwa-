// 🧷 فلوس سابتها فاتورة وراها: الفاتورة اتلغت / اتمسحت من ERPNext مباشرة، وERPNext بيفك الدفعة منها بس مبيلغيهاش، فبتفضل دفعة
// معتمدة من غير فاتورة (رصيد للعميل + زيادة في خزنة المندوب)، ومعاها قيد الخصم «edit-…» لو كان مش مربوط. (ACC-PAY-2026-12577)
// هنا قراية بس: بنلاقيهم من رقم الفاتورة المكتوب في الدفعة / القيد. الإلغاء نفسه من lib/invoice-delete.ts بعد المعاينة
// Money an invoice left behind: cancelled / deleted straight in ERPNext, which only unlinks the payment, so a submitted
// payment stays with no invoice (a customer credit + extra cash in the rep's box), with its unlinked "edit-…" discount JE.
// Read only: found by the invoice number written in the payment / JE. The cancel is in lib/invoice-delete.ts, after a preview
import { erpPost } from "./erp";
import { stripActor } from "./actor-context";

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

const INVOICE = /ACC-SINV-\d{4}-\d+(?:-\d+)*/;
// الفاتورة اللي الدفعة اتعملت عليها أصلاً. بعد «تعديل الفاتورة» الدفعة بتترجع على الرقم الجديد (مكتوب "اترجعت على X بعد")
// The invoice a payment was made for. After an invoice edit it is put back on the new number ("اترجعت على X بعد")
export function originInvoice(p: { reference_no?: string | null; remarks?: string | null }): string | null {
  const text = stripActor(String(p.remarks ?? ""));
  const moved = Array.from(text.matchAll(/اترجعت على (\S+) بعد/g)).pop()?.[1];
  return moved ?? INVOICE.exec(String(p.reference_no ?? ""))?.[0] ?? INVOICE.exec(text)?.[0] ?? null;
}
export const isCollectionPayment = (p: { reference_no?: string | null; remarks?: string | null }) =>
  /^COL-/i.test(String(p.reference_no ?? "").trim()) || /\[rep-collection:|^تحصيل - /.test(stripActor(String(p.remarks ?? "")));

// ✏️ قيود التعديل المعتمدة على فاتورة (خصم / مدفوع ← آجل)، المربوط منها واللي مش مربوط (خصم فاتورة مدفوعة = رصيد للعميل)
// The submitted edit JEs of an invoice (discount / paid → credit), linked or not (a paid invoice's discount is unlinked)
export async function editJournals(invoice: string): Promise<{ name: string; amount: number }[]> {
  const rows = await list<{ name: string; user_remark: string | null; total_debit: number }>({
    doctype: "Journal Entry",
    filters: [["docstatus", "=", 1], ["cheque_no", "like", "edit-%"], ["user_remark", "like", `%تعديل فاتورة ${invoice} (%`]],
    fields: ["name", "user_remark", "total_debit"],
  });
  return rows.filter((r) => String(r.user_remark ?? "").includes(`تعديل فاتورة ${invoice} (`)).map((r) => ({ name: r.name, amount: num(r.total_debit) }));
}

export interface LeftoverPayment {
  name: string;
  customer: string;
  customerName: string;
  amount: number;
  account: string;
  mode: string;
  date: string;
  creation: string;
}
export interface Leftovers {
  payments: LeftoverPayment[];
  journals: { name: string; amount: number }[];
}
// ⚠️ بيتنادى لفاتورة اتأكدنا إنها اتلغت / اتمسحت بس. فيه نسخة amend سليمة منها = مش متسابة (الفلوس تبع النسخة الجديدة)
// Only for an invoice already known to be cancelled / deleted. A valid amended copy = nothing left behind (it owns the money)
export async function leftoversOf(invoice: string): Promise<Leftovers> {
  const [amended, rows, journals] = await Promise.all([
    list<{ name: string }>({ doctype: "Sales Invoice", filters: [["amended_from", "=", invoice], ["docstatus", "=", 1]], fields: ["name"], limit_page_length: 1 }),
    list<{ name: string; party: string; party_name: string | null; paid_amount: number; unallocated_amount: number; paid_to: string; mode_of_payment: string | null; reference_no: string | null; remarks: string | null; posting_date: string; creation: string }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["party_type", "=", "Customer"], ["unallocated_amount", ">", 0]],
      or_filters: [["reference_no", "=", invoice], ["remarks", "like", `%${invoice}%`]],
      fields: ["name", "party", "party_name", "paid_amount", "unallocated_amount", "paid_to", "mode_of_payment", "reference_no", "remarks", "posting_date", "creation"],
      order_by: "creation asc",
    }),
    editJournals(invoice),
  ]);
  if (amended.length) return { payments: [], journals: [] };
  return {
    payments: rows
      .filter((p) => !isCollectionPayment(p) && Math.abs(num(p.unallocated_amount) - num(p.paid_amount)) < 0.01 && originInvoice(p) === invoice)
      .map((p) => ({ name: p.name, customer: p.party, customerName: p.party_name || p.party, amount: num(p.paid_amount), account: p.paid_to, mode: p.mode_of_payment ?? "دفعة", date: String(p.posting_date).slice(0, 10), creation: String(p.creation) })),
    journals,
  };
}
export const leftoverText = (l: Leftovers) => [...l.payments.map((p) => `الدفعة ${p.name} (${p.amount.toLocaleString("en-US")})`), ...l.journals.map((j) => `قيد التعديل ${j.name} (${j.amount.toLocaleString("en-US")})`)].join(" و");
export const hasLeftovers = (l: Leftovers) => l.payments.length + l.journals.length > 0;
