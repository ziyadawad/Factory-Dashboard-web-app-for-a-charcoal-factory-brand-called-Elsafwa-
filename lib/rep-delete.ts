// 🗑️ المندوب بيحذف فاتورته لوحده لحد deleteHours من عملها (نفس إلغاء الداشبورد: الدفعات الأول وبعدين الفاتورة). بعد كده طلب للإدارة
// A rep deletes their own invoice up to deleteHours after making it (the dashboard's own cancel: payments first, then the invoice). Later = a request
import type { RepConfig } from "./rep-auth";
import { cairoEpoch } from "./cairo-day";
import { cancelStatuses, recordSelfDelete } from "./cancel-requests";
import { erpGetRaw } from "./erp";
import { applyDelete } from "./invoice-delete";
import { cancelDetails, DELETE_HOURS, RepError } from "./rep-sales";

export async function deleteOwnInvoice(rep: RepConfig, name: string, reasonRaw: unknown): Promise<{ invoice: string; cancelled: string[]; total: number; customer: string }> {
  const { receipt, details } = await cancelDetails(rep, name, reasonRaw); // بتاعته؟ - theirs?
  if (receipt.cancelled) throw new RepError("الفاتورة دي اتلغت خلاص");
  const doc = await erpGetRaw("Sales Invoice", name);
  // الأقدم: وقت الفاتورة نفسه أو وقت تسجيلها، عشان التعديل (نسخة جديدة) ميفتحش المهلة من الأول
  // The older of the invoice's own time and its entry time, so an edit (a new copy) never restarts the window
  const since = Math.min(cairoEpoch(`${receipt.date} ${receipt.time || "23:59"}:00`), cairoEpoch(String(doc.creation ?? "")) || Infinity);
  if (!(Date.now() - since < DELETE_HOURS * 3_600_000)) throw new RepError(`عدّى ${DELETE_HOURS} ساعة على الفاتورة — ابعت طلب حذف للإدارة`, 409);
  if ((await cancelStatuses([name])).get(name) === "rejected") throw new RepError("الإدارة رفضت حذف الفاتورة دي — كلّمهم", 409);
  const out = await applyDelete(name, rep.name, details.reason);
  if (!out.ok) throw new RepError(out.error ?? "الفاتورة ما اتحذفتش — جرب تاني", 502);
  // ℹ️ سطر المعلومة للإدارة (السلة والجرس). الفاتورة اتلغت خلاص، فلو مانزلش مش بيوقف حاجة - the office's info line; the delete is already done
  await recordSelfDelete(details).catch((e) => console.error("[rep-delete] info line failed:", e instanceof Error ? e.message : e));
  return { invoice: name, cancelled: out.cancelled, total: receipt.total, customer: receipt.customerName };
}
