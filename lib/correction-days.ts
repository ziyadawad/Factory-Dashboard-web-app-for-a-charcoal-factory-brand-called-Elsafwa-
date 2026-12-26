// ✏️ تصحيحات الفواتير (أدوات التعديل بتاعتنا) بتتحسب على يوم الفاتورة نفسها، مش يوم ما اتسجلت:
// آجل ← مدفوع (Payment Entry مرجعه edit-000123)، مدفوع ← آجل / الخصم (قيد "تعديل فاتورة X")، تغيير طريقة الدفع
// (تحويل داخلي paychg-…، "فاتورة X")، المرتجع من الأداة (فاتورة مرتجع فيها [inv-edit:000123])، وتصحيح الخزنة fix-<PE>
// (على يوم الدفعة الأصلية).
// التحصيل العادي (تبويب 💵 تحصيل) بيفضل على يومه. مكان واحد للقاعدة: التقرير اليومي، خزنتي، كشف الخزنة، تفاصيل المندوب.
// Invoice corrections made with our tools count on the invoice's own day, not the day they were posted: to-paid PEs
// (reference edit-000123), paid → credit / discount JEs ("تعديل فاتورة X"), method changes (Internal Transfer paychg-…),
// tool returns (a return invoice carrying [inv-edit:000123]). Normal collections keep their own day. One rule for the daily
// report, خزنتي, the treasury ledger and the rep details
import { erpPost, erpToday } from "./erp";

// 📅 تاريخ مستند التصحيح في ERPNext = يوم الفاتورة (أو التحصيل) نفسه لو في نفس الشهر ومش بعد النهارده، وإلا النهارده.
// كده الـ GL وكشف الخزنة والكارت والتقرير اليومي بيقولوا نفس الرقم لكل يوم
// A correction document's ERPNext date = the invoice's (or collection's) own day when it is in the current month and not
// after today, else today. So the GL, the treasury ledger, the card and the daily report agree for every day
export function correctionDay(docDay: string | null | undefined, today = erpToday()): string {
  const d = String(docDay ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today && d.slice(0, 7) === today.slice(0, 7) ? d : today;
}

// 👤 المستند ده اتعمل من عندنا (تطبيق المناديب / الداشبورد) مش من حد في ERPNext - made by us (the rep app / the dashboard), not by
// someone inside ERPNext
export const appMade = (owner: string | null | undefined) => /^(sales|dashboard)@/i.test(String(owner ?? ""));

export const CORRECTION_REF = /^edit-\d{6}$/;
export const EDIT_MARK = /\[inv-edit:\d{6}\]/;

const INVOICE_NAME = /^[A-Za-z0-9-]{3,80}$/;
const pick = (re: RegExp, text: string | null | undefined) => {
  const m = re.exec(text ?? "")?.[1] ?? null;
  return m && INVOICE_NAME.test(m) ? m : null;
};

// الفاتورة اللي الحركة دي تصحيح ليها (أو null) - the invoice this voucher corrects (or null)
export function correctionInvoice(v: { voucherType: string; paymentType?: string | null; referenceNo?: string | null; remarks?: string | null; invoices?: string[] }): string | null {
  const ref = String(v.referenceNo ?? "").trim();
  if (v.voucherType === "Payment Entry") {
    if (v.paymentType === "Receive" && CORRECTION_REF.test(ref)) return v.invoices?.[0] ?? pick(/against Sales Invoice (\S+)/, v.remarks) ?? pick(/تعديل فاتورة (\S+)/, v.remarks);
    if (v.paymentType === "Internal Transfer" && /^paychg-/.test(ref)) return pick(/فاتورة (\S+?):/, v.remarks) ?? pick(/فاتورة (\S+)/, v.remarks);
    return null;
  }
  if (v.voucherType === "Journal Entry") return pick(/تعديل فاتورة (\S+)/, v.remarks);
  return null;
}

// 🛠️ تصحيح خزنة (fix-<PE>): نقدي اتسجل في الخزينة الرئيسية بالغلط واتنقل لخزنة المندوب ← يوم الدفعة الأصلية
// A treasury fix (fix-<PE>): cash recorded in the main treasury by mistake, moved to the rep's box → the original payment's day
export function fixedPayment(v: { voucherType: string; paymentType?: string | null; referenceNo?: string | null }): string | null {
  if (v.voucherType !== "Payment Entry" || v.paymentType !== "Internal Transfer") return null;
  const m = /^fix-([A-Za-z0-9-]{3,80})$/.exec(String(v.referenceNo ?? "").trim());
  return m ? m[1] : null;
}
export async function paymentDates(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(names.filter((n) => INVOICE_NAME.test(n))));
  if (!unique.length) return out;
  const { message } = await erpPost<{ message: { name: string; posting_date: string }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Payment Entry",
    filters: [["name", "in", unique]],
    fields: ["name", "posting_date"],
    limit_page_length: 0,
  });
  for (const r of message ?? []) out.set(r.name, String(r.posting_date).slice(0, 10));
  return out;
}

// ✏️ تصحيح تحصيل (تغيير طريقة paychg-col-… / تعديل المبلغ بقيد "تعديل تحصيل COL-…" أو بدفعة زيادة) ← يوم التحصيل نفسه
// A collection correction (method change paychg-col-… / an amount JE "تعديل تحصيل COL-…") → the collection's own day
export function correctedCollection(v: { voucherType: string; paymentType?: string | null; referenceNo?: string | null; remarks?: string | null }): string | null {
  const ref = String(v.referenceNo ?? "").trim();
  if (v.voucherType === "Payment Entry" && v.paymentType === "Internal Transfer" && /^paychg-col-/.test(ref)) return /تحصيل (COL-\d+)/.exec(v.remarks ?? "")?.[1] ?? null;
  // زيادة مبلغ تحصيل: دفعة جديدة بنفس رقم الإيصال - a collection amount increase: a new payment with the same receipt no.
  if (v.voucherType === "Payment Entry" && v.paymentType === "Receive" && /^COL-\d+$/.test(ref) && /\(تعديل المبلغ \+/.test(v.remarks ?? "")) return ref;
  if (v.voucherType === "Journal Entry") return /تعديل تحصيل (COL-\d+)/.exec(v.remarks ?? "")?.[1] ?? null;
  return null;
}
// يوم كل تحصيل = يوم الـ Payment Entry بتاعه (المرجع رقم الإيصال) - each collection's day = its Payment Entry's (referenced by the receipt no.)
export async function collectionDates(receipts: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(receipts.filter((n) => /^COL-\d+$/.test(n))));
  if (!unique.length) return out;
  const { message } = await erpPost<{ message: { reference_no: string; posting_date: string }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Payment Entry",
    filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["reference_no", "in", unique]],
    fields: ["reference_no", "posting_date"],
    limit_page_length: 0,
  });
  for (const r of message ?? []) {
    const d = String(r.posting_date).slice(0, 10);
    const cur = out.get(r.reference_no);
    if (!cur || d < cur) out.set(r.reference_no, d);
  }
  return out;
}

// تاريخ كل فاتورة (طلب واحد) - each invoice's posting date (one request)
export async function invoiceDates(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(names.filter((n) => INVOICE_NAME.test(n))));
  if (!unique.length) return out;
  const { message } = await erpPost<{ message: { name: string; posting_date: string }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Sales Invoice",
    filters: [["name", "in", unique]],
    fields: ["name", "posting_date"],
    limit_page_length: 0,
  });
  for (const r of message ?? []) out.set(r.name, String(r.posting_date).slice(0, 10));
  return out;
}

// "2026-12-23" ← "23/12" - a short day label
export const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
