// 📅 أنهي يوم اتغير بالعملية دي؟ (نقل / إلغاء / تعديل حاجة قديمة) عشان لقطات التقارير الجاهزة تتحسب من جديد. بيشتغل بعد الرد
// Which day did this action change? (moving / cancelling / editing something older) so the ready reports' snapshots are recomputed.
// Runs after the reply
import { waitUntil } from "@vercel/functions";
import { isDay } from "./cairo-day";
import type { OpInput } from "./ops-log";

// تسجيل جديد بتاريخ النهارده - new entries, dated today
const NEW = new Set(["invoice", "add_on", "collection", "van_load", "transfer_submit", "order_request", "order_status", "order_cancel", "kiln_status", "operator_exit", "batch_edit", "rep_customer", "cancel_request", "edit_request"]);
const DATED = ["Sales Invoice", "Payment Entry", "Journal Entry", "Stock Entry"];
const dayIn = (v: unknown) => {
  const d = v && typeof v === "object" ? (v as Record<string, unknown>).date : null;
  return typeof d === "string" && isDay(d.slice(0, 10)) ? [d.slice(0, 10)] : [];
};
async function mark(op: OpInput) {
  const days = [...dayIn(op.before), ...dayIn(op.after)];
  if (!days.length) {
    const { erpPost } = await import("./erp");
    for (const doctype of DATED) {
      const names = (op.docs ?? []).filter((d) => d.doctype === doctype).map((d) => d.name);
      if (!names.length) continue;
      const { message } = await erpPost<{ message: { posting_date: string }[] }>("/api/method/frappe.client.get_list", { doctype, filters: [["name", "in", names.slice(0, 20)]], fields: ["posting_date"], limit_page_length: 0 });
      days.push(...message.map((r) => String(r.posting_date).slice(0, 10)));
    }
  }
  if (!days.length) return;
  const { markChanged } = await import("./ready-reports-store");
  await markChanged(days.sort()[0]);
}
export function noteChangedDays(op: OpInput): void {
  if (NEW.has(op.action)) return;
  const work = mark(op).catch((e) => console.error("[ready-reports] mark failed:", e instanceof Error ? e.message : e));
  try {
    waitUntil(work);
  } catch {}
}
