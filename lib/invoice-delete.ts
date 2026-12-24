// 🗑️ حذف فاتورة بيمشي ورا ERPNext (سؤال على طول، من غير كاش): اتلغت (docstatus 2) أو مش موجودة = بتتشال من الأبلكيشن
// على طول (طلب الإلغاء بيتقفل "اتلغت"، التحويلات بتتقفل، الكاش بيتمسح، والعملية في سجل الإدارة). لسه موجودة = معاينة
// الأثر وبعدين الإلغاء من الداشبورد: الدفعات الأول، بعدها المرتجع / الإضافة، بعدها الفاتورة (واحدة ورا التانية).
// + مزامنة في الخلفية كل كام دقيقة: طلبات الإلغاء والتحويلات اللي فواتيرها اتلغت / اتمسحت في ERPNext بتتقفل.
// Deleting an invoice follows ERPNext (asked live, no cache): cancelled (docstatus 2) or not found = removed from the app at
// once (the cancel request is closed "cancelled", transfers closed, caches dropped, the admin log keeps it). Still there =
// the impact preview, then cancelled from the dashboard: payments first, then the return / add-on, then the invoice (one by
// one). + a background sync every few minutes closes cancel requests and transfers whose invoice is gone in ERPNext.
import { dashboardConfig } from "@/config/dashboard.config";
import { erpAdminCancel, erpDocUrl, erpGetRaw, erpPost } from "./erp";
import { docStates, isGone, markGone, type DocState } from "./erp-alive";
import { FACTORY, type RepConfig } from "./rep-auth";
import { forgetRepLists, RepError, voidCancelledTransfers } from "./rep-sales";
import { listTransfers } from "./rep-transfers";
import { basketDatabaseUrl } from "./customer-store";
import { neon } from "./neon-db";
import { mainTreasuryAccount } from "./wallet-holding";
import { stripActor } from "./actor-context";

type Doc = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const NAME = /^[A-Za-z0-9-]{3,60}$/;
const urlOf = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};
async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}
const repOfWarehouse = (wh: string): RepConfig | null => [...dashboardConfig.sales.reps, FACTORY].find((r) => r.warehouse === wh) ?? null;

export interface DeletePreview {
  invoice: string;
  state: DocState;
  customer: string | null;
  rep: string | null;
  date: string | null;
  total: number;
  // بترتيب الإلغاء - in cancel order
  cancel: { doctype: string; name: string; label: string; amount: number; url: string | null }[];
  problems: string[];
  notes: string[];
}

// 🔎 حالة الفاتورة دلوقتي في ERPNext وأثر الإلغاء - the invoice's state in ERPNext now and the cancel's impact
export async function deletePreview(invoice: string): Promise<DeletePreview> {
  if (!NAME.test(invoice)) throw new RepError("رقم الفاتورة غلط");
  const state = (await docStates("Sales Invoice", [invoice], { fresh: true })).get(invoice) ?? "unknown";
  const out: DeletePreview = { invoice, state, customer: null, rep: null, date: null, total: 0, cancel: [], problems: [], notes: [] };
  if (state === "unknown") {
    out.problems.push("ERPNext مش بيرد — جرّب تاني بعد شوية");
    return out;
  }
  if (isGone(state)) {
    out.notes.push(state === "cancelled" ? "✅ الفاتورة متلغية في ERPNext — هتتشال من الأبلكيشن على طول" : "✅ الفاتورة مش موجودة في ERPNext (اتمسحت) — هتتشال من الأبلكيشن على طول");
    return out;
  }
  if (state === "draft") {
    out.problems.push("الفاتورة مسودة في ERPNext (مش معتمدة) — امسحها من هناك");
    return out;
  }
  const si = await erpGetRaw("Sales Invoice", invoice);
  out.customer = String(si.customer_name ?? si.customer ?? "");
  out.date = String(si.posting_date ?? "").slice(0, 10);
  out.total = r2(num(si.rounded_total) || num(si.grand_total));
  out.rep = repOfWarehouse(String(((si.items as Doc[]) ?? [])[0]?.warehouse ?? si.set_warehouse ?? ""))?.name ?? null;
  if (Number(si.is_return) === 1) out.notes.push("↩️ دي فاتورة مرتجع: الإلغاء بيرجّع الأصناف المرتجعة على الفاتورة الأصلية");
  const [rets, addons, pes, jes] = await Promise.all([
    list<{ name: string; grand_total: number }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "=", invoice]], fields: ["name", "grand_total"] }),
    list<{ name: string; grand_total: number }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 0], ["remarks", "like", `%إضافة على فاتورة ${invoice}%`]], fields: ["name", "grand_total"] }),
    list<{ name: string }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "=", invoice]], fields: ["name"], group_by: "`tabPayment Entry`.name" }),
    list<{ name: string }>({ doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["Journal Entry Account", "reference_name", "=", invoice]], fields: ["name"], group_by: "`tabJournal Entry`.name" }),
  ]);
  for (const name of pes.map((p) => p.name)) {
    const pe = await erpGetRaw("Payment Entry", name);
    const refs = (pe.references as Doc[]) ?? [];
    const others = refs.filter((x) => String(x.reference_name) !== invoice).map((x) => String(x.reference_name));
    const isCollection = /^COL-/.test(String(pe.reference_no ?? "")) || /\[rep-collection:|^تحصيل - /.test(stripActor(String(pe.remarks ?? "")));
    if (isCollection || others.length) out.problems.push(`الدفعة ${name} تحصيل / نازلة كمان على ${others.join("، ") || "فواتير تانية"} — الغيها أو عدّلها الأول`);
    else if ([String(pe.paid_to ?? ""), String(pe.paid_from ?? "")].includes(mainTreasuryAccount())) out.problems.push(`الدفعة ${name} على الخزينة الرئيسية — مقفولة`);
    out.cancel.push({ doctype: "Payment Entry", name, label: `💳 ${pe.mode_of_payment ?? "دفعة"} ← ${pe.paid_to}`, amount: r2(num(pe.paid_amount)), url: urlOf("Payment Entry", name) });
  }
  for (const j of jes) out.problems.push(`الفاتورة عليها قيد ${j.name} (تعديل قديم) — الغيه من ERPNext الأول`);
  for (const r of rets) out.cancel.push({ doctype: "Sales Invoice", name: r.name, label: "↩️ مرتجع عليها", amount: r2(num(r.grand_total)), url: urlOf("Sales Invoice", r.name) });
  for (const a of addons) out.problems.push(`عليها إضافة ${a.name} — احذف الإضافة الأول (أو 🔗 ادمجها)`);
  out.cancel.push({ doctype: "Sales Invoice", name: invoice, label: "🧾 الفاتورة", amount: out.total, url: urlOf("Sales Invoice", invoice) });
  out.notes.push("📦 الأصناف بترجع مخزن العربية، والفلوس بتخرج من الخزنة / المحفظة اللي اتقبضت فيها");
  return out;
}

export interface DeleteResult {
  ok: boolean;
  cancelled: string[];
  removed: boolean; // اتشالت من الأبلكيشن - removed from the app
  error: string | null;
  preview: DeletePreview;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
// ✅ الحذف: لو لسه موجودة بتتلغي (بالترتيب) وبعدين بتتشال من الأبلكيشن - the delete: cancelled in order if still there, then removed
export async function applyDelete(invoice: string, by: string, reason = ""): Promise<DeleteResult> {
  const preview = await deletePreview(invoice);
  if (preview.problems.length) throw new RepError(preview.problems.join(" · "), 409);
  const cancelled: string[] = [];
  let error: string | null = null;
  if (!isGone(preview.state)) {
    for (const d of preview.cancel) {
      try {
        await erpAdminCancel(d.doctype, d.name);
        markGone(d.doctype, d.name);
        cancelled.push(d.name);
      } catch (e) {
        error = `${d.name} ما اتلغاش: ${e instanceof Error ? e.message.slice(0, 200) : e}${cancelled.length ? ` (اتلغى قبلها: ${cancelled.join("، ")})` : ""}`;
        break;
      }
      await pause(250);
    }
  }
  const removed = !error;
  if (removed) await removeFromApp(invoice);
  void by;
  void reason;
  return { ok: removed, cancelled, removed, error, preview };
}

// 🧹 فاتورة اتلغت / اتمسحت في ERPNext: الأبلكيشن بيقفل كل حاجة مربوطة بيها - the app closes everything tied to it
async function removeFromApp(invoice: string) {
  markGone("Sales Invoice", invoice);
  const url = basketDatabaseUrl();
  if (url) {
    const sql = neon(url);
    const has = async (t: string) => !!((await sql.query(`SELECT to_regclass($1) AS t`, [t])) as { t: string | null }[])[0]?.t;
    if (await has("rep_cancel_requests")) await sql.query(`UPDATE rep_cancel_requests SET status = 'approved', decided_at = now() WHERE invoice = $1 AND status = 'pending'`, [invoice]);
  }
  const transfers = await listTransfers(null, 30).catch(() => null);
  if (transfers) await voidCancelledTransfers(transfers.filter((t) => t.invoice === invoice)).catch(() => undefined);
  for (const r of [...dashboardConfig.sales.reps, FACTORY]) forgetRepLists(r.id);
}

// 🔄 المزامنة في الخلفية (كل 5 دقايق بالكتير، طلب واحد في نفس الوقت) - the background sync (every 5 min at most, single-flight)
let lastSync = 0;
let syncing: Promise<number> | null = null;
export function syncGoneInvoices(): Promise<number> {
  if (syncing) return syncing;
  if (Date.now() - lastSync < 5 * 60_000) return Promise.resolve(0);
  lastSync = Date.now();
  syncing = (async () => {
    let closed = 0;
    const url = basketDatabaseUrl();
    if (url) {
      const sql = neon(url);
      const ok = ((await sql.query(`SELECT to_regclass('rep_cancel_requests') AS t`)) as { t: string | null }[])[0]?.t;
      if (ok) {
        const rows = (await sql.query(`SELECT invoice FROM rep_cancel_requests WHERE status = 'pending'`)) as { invoice: string }[];
        const names = Array.from(new Set(rows.map((r) => r.invoice)));
        if (names.length) {
          const states = await docStates("Sales Invoice", names, { fresh: true });
          for (const n of names) {
            if (!isGone(states.get(n))) continue;
            await removeFromApp(n);
            closed++;
          }
        }
      }
    }
    // التحويلات المفتوحة على فواتير اتلغت - open transfers on gone invoices
    const transfers = await listTransfers(null, 30).catch(() => null);
    if (transfers) closed += (await voidCancelledTransfers(transfers).catch(() => new Set<number>())).size;
    if (closed) console.log(`[delete-sync] closed ${closed} item(s) whose invoice is gone in ERPNext`);
    return closed;
  })()
    .catch((e) => {
      console.error("[delete-sync] failed:", e instanceof Error ? e.message : e);
      return 0;
    })
    .finally(() => {
      syncing = null;
    });
  return syncing;
}
