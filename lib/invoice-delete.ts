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
import { editJournals, hasLeftovers, leftoversOf } from "./leftover-money";
import { accountBalances } from "./rep-treasury";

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
  leftovers: boolean; // 🧷 الفاتورة راحت وفلوسها لسه متسجلة - the invoice is gone, its money is still posted
}

const fmt = (n: number) => r2(n).toLocaleString("en-US");
const short = (a: string) => a.replace(/\s*-\s*[^-]+$/, "").trim();
type Step = DeletePreview["cancel"][number];

// 🔗 اللي لازم يتلغي قبل الدفعة: تحويل «تغيير طريقة الدفع» (الأحدث الأول) وقيد نقلها للتسوية. مأكدة في المحفظة = مشكلة
// What must be cancelled before a payment: its method-change transfers (newest first) and the JE that moved it to the
// تسوية. Already confirmed into the wallet = a problem
async function beforePayments(invoice: string, payments: string[]): Promise<{ steps: Step[]; problems: string[] }> {
  const { changesOfInvoices } = await import("./invoice-payments");
  const changes = ((await changesOfInvoices([invoice])).get(invoice) ?? []).filter((c) => c.status === "done" && c.pe && payments.length).reverse();
  const all = [...payments, ...changes.map((c) => c.pe as string)];
  if (!all.length) return { steps: [], problems: [] };
  const [moved, confirmed] = await Promise.all([
    list<{ name: string; cheque_no: string; total_debit: number }>({ doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["cheque_no", "in", all.map((n) => `tsw-mv-${n}`)]], fields: ["name", "cheque_no", "total_debit"] }),
    list<{ name: string; reference_no: string }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "in", all.map((n) => `wconf-${n}`)]], fields: ["name", "reference_no"] }),
  ]);
  const problems = confirmed.map((c) => `الدفعة ${c.reference_no.slice(6)} اتأكدت خلاص في المحفظة (${c.name}) — الغي التأكيد من سجل العمليات الأول`);
  for (const c of changes) if ([c.fromAccount, c.toAccount].includes(mainTreasuryAccount())) problems.push(`تغيير طريقة الدفع ${c.pe} على الخزينة الرئيسية — مقفول`);
  return {
    steps: [
      ...moved.map((m) => ({ doctype: "Journal Entry", name: m.name, label: "🧾 قيد النقل للتسوية (بيرجع الخزنة الأول)", amount: r2(num(m.total_debit)), url: urlOf("Journal Entry", m.name) })),
      ...changes.map((c) => ({ doctype: "Payment Entry", name: c.pe as string, label: `💳 تغيير طريقة الدفع: ${c.fromLabel} ← ${c.toLabel}`, amount: c.amount, url: c.peUrl })),
    ],
    problems,
  };
}

// 📊 أثر الإلغاء على رصيد العميل والحسابات (من الـ GL بتاع المستندات نفسها): قبل ← بعد - the cancel's effect from the documents' own GL
async function impactNotes(steps: Step[], customer: string, since: string): Promise<{ notes: string[]; problems: string[] }> {
  const gl = await list<{ account: string; party: string | null; debit: number; credit: number }>({ doctype: "GL Entry", filters: [["voucher_no", "in", steps.map((s) => s.name)], ["is_cancelled", "=", 0]], fields: ["account", "party", "debit", "credit"] });
  const delta = new Map<string, number>(); // الحساب ← اللي هيتغير بعد الإلغاء - account → the change after the cancel
  let party = 0;
  for (const g of gl) {
    const back = num(g.credit) - num(g.debit);
    if (g.party) party += back;
    else delta.set(g.account, r2((delta.get(g.account) ?? 0) + back));
  }
  // الحسابات اللي فيها فلوس بس (خزن / محافظ / تسوية)، مش حساب الخصم - money accounts only, not the discount account
  const cash = new Set((await list<{ name: string }>({ doctype: "Account", filters: [["name", "in", Array.from(delta.keys())], ["account_type", "in", ["Cash", "Bank"]]], fields: ["name"] })).map((a) => a.name));
  const accounts = Array.from(delta.keys()).filter((a) => cash.has(a) && Math.abs(delta.get(a)!) > 0.004);
  const [bal, due, deposits] = await Promise.all([
    accountBalances(accounts),
    list<{ bal: number }>({ doctype: "GL Entry", filters: [["party_type", "=", "Customer"], ["party", "=", customer], ["is_cancelled", "=", 0]], fields: ["sum(debit) - sum(credit) as bal"] }),
    accounts.length ? list<{ name: string; paid_from: string; paid_amount: number }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "in", accounts], ["paid_to", "=", mainTreasuryAccount()], ["creation", ">", since]], fields: ["name", "paid_from", "paid_amount"] }) : Promise.resolve([]),
  ]);
  const notes: string[] = [];
  const problems: string[] = [];
  const now = r2(num(due[0]?.bal));
  if (Math.abs(party) > 0.004) notes.push(`👤 رصيد العميل: ${fmt(now)} ← ${fmt(now + party)}`);
  for (const a of accounts) {
    const after = r2((bal.get(a) ?? 0) + delta.get(a)!);
    notes.push(`💼 ${short(a)}: ${fmt(bal.get(a) ?? 0)} ← ${fmt(after)}`);
    if (after < -0.004) problems.push(`«${short(a)}» هيبقى بالسالب (${fmt(after)}) — الفلوس دي اتورّدت خلاص، راجعها الأول`);
  }
  for (const d of deposits) notes.push(`⚠️ «${short(d.paid_from)}» اتورّد منها ${fmt(d.paid_amount)} بعد الدفعة دي (${d.name}) — لو كانت جوه التوريد هيبقى فيه فرق ${fmt(Math.abs(delta.get(d.paid_from) ?? 0))}`);
  return { notes, problems };
}

// 🧷 الفاتورة اتلغت في ERPNext بس سابت دفعة / قيد خصم: الاتنين بيتعرضوا ويتلغوا من هنا - gone, but it left a payment / discount JE behind
async function addLeftovers(out: DeletePreview): Promise<void> {
  const left = await leftoversOf(out.invoice);
  if (!hasLeftovers(left)) return;
  out.leftovers = true;
  const customers = Array.from(new Set(left.payments.map((p) => p.customer)));
  // رقم فاتورة ممسوحة ممكن يتاخد تاني لعميل تاني - a deleted invoice's number may be reused for another customer
  if (customers.length > 1) {
    out.problems.push(`فيه دفعات لأكتر من عميل على الرقم ده (${customers.join("، ")}) — راجعهم من ERPNext`);
    return;
  }
  const before = await beforePayments(out.invoice, left.payments.map((p) => p.name));
  out.problems.push(...before.problems);
  out.cancel.push(
    ...before.steps,
    ...left.journals.map((j) => ({ doctype: "Journal Entry", name: j.name, label: "🏷️ قيد تعديل الفاتورة (خصم / آجل)", amount: r2(j.amount), url: urlOf("Journal Entry", j.name) })),
    ...left.payments.map((p) => ({ doctype: "Payment Entry", name: p.name, label: `💳 ${p.mode} ← ${p.account}`, amount: r2(p.amount), url: urlOf("Payment Entry", p.name) }))
  );
  for (const p of left.payments) if (p.account === mainTreasuryAccount()) out.problems.push(`الدفعة ${p.name} على الخزينة الرئيسية — مقفولة`);
  await checkJournals(out, left.journals.map((j) => j.name));
  const first = left.payments[0];
  out.customer = first?.customerName ?? null;
  out.date = first?.date ?? null;
  out.total = r2(left.payments.reduce((t, p) => t + p.amount, 0));
  out.notes.push("⚠️ الفاتورة اتلغت في ERPNext بس فلوسها فضلت متسجلة. الغيها لو العميل ما دفعهاش (أو دفعها على فاتورة تانية)؛ لو دفعها فعلاً سيبها ووزّعها على فاتورته من ERPNext");
  if (customers[0]) {
    const impact = await impactNotes(out.cancel, customers[0], first.creation);
    out.notes.push(...impact.notes);
    out.problems.push(...impact.problems);
  }
}
// قيد على فواتير تانية أو على الخزينة الرئيسية = مينفعش من هنا - a JE on other invoices or the main treasury = not from here
async function checkJournals(out: DeletePreview, names: string[]) {
  for (const name of names) {
    const rows = ((await erpGetRaw("Journal Entry", name)).accounts as Doc[]) ?? [];
    const others = rows.map((x) => String(x.reference_name ?? "")).filter((n) => n && n !== out.invoice);
    if (others.length) out.problems.push(`القيد ${name} نازل كمان على ${others.join("، ")} — عدّله من ERPNext الأول`);
    if (rows.some((x) => String(x.account) === mainTreasuryAccount())) out.problems.push(`القيد ${name} على الخزينة الرئيسية — مقفول`);
  }
}

// 🔎 حالة الفاتورة دلوقتي في ERPNext وأثر الإلغاء - the invoice's state in ERPNext now and the cancel's impact
// onlyGone = زرار التصليح في التقرير: فلوس فاتورة ملغية بس، عمره ما يلغي فاتورة سليمة - the report's fix button: never a valid invoice
export async function deletePreview(invoice: string, opts: { onlyGone?: boolean } = {}): Promise<DeletePreview> {
  if (!NAME.test(invoice)) throw new RepError("رقم الفاتورة غلط");
  const state = (await docStates("Sales Invoice", [invoice], { fresh: true })).get(invoice) ?? "unknown";
  const out: DeletePreview = { invoice, state, customer: null, rep: null, date: null, total: 0, cancel: [], problems: [], notes: [], leftovers: false };
  if (state === "unknown") {
    out.problems.push("ERPNext مش بيرد — جرّب تاني بعد شوية");
    return out;
  }
  if (isGone(state)) {
    out.notes.push(state === "cancelled" ? "✅ الفاتورة متلغية في ERPNext — هتتشال من الأبلكيشن على طول" : "✅ الفاتورة مش موجودة في ERPNext (اتمسحت) — هتتشال من الأبلكيشن على طول");
    await addLeftovers(out);
    return out;
  }
  if (opts.onlyGone) throw new RepError("الفاتورة دي سليمة في ERPNext — مفيش فلوس متسابة عليها", 409);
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
  const [rets, addons, pes, jes, edits] = await Promise.all([
    list<{ name: string; grand_total: number }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 1], ["return_against", "=", invoice]], fields: ["name", "grand_total"] }),
    list<{ name: string; grand_total: number }>({ doctype: "Sales Invoice", filters: [["docstatus", "=", 1], ["is_return", "=", 0], ["remarks", "like", `%إضافة على فاتورة ${invoice}%`]], fields: ["name", "grand_total"] }),
    list<{ name: string }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "=", invoice]], fields: ["name"], group_by: "`tabPayment Entry`.name" }),
    list<{ name: string }>({ doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["Journal Entry Account", "reference_name", "=", invoice]], fields: ["name"], group_by: "`tabJournal Entry`.name" }),
    editJournals(invoice),
  ]);
  // ✏️ تغيير الطريقة وقيود الخصم / الآجل بتتلغي مع الفاتورة في نفس الخطوة (قبل كده كانت بتفضل) - method changes and edit JEs go with the invoice
  const before = await beforePayments(invoice, pes.map((p) => p.name));
  out.problems.push(...before.problems);
  out.cancel.push(...before.steps, ...edits.map((j) => ({ doctype: "Journal Entry", name: j.name, label: "🏷️ قيد تعديل الفاتورة (خصم / آجل)", amount: r2(j.amount), url: urlOf("Journal Entry", j.name) })));
  await checkJournals(out, edits.map((j) => j.name));
  for (const name of pes.map((p) => p.name)) {
    const pe = await erpGetRaw("Payment Entry", name);
    const refs = (pe.references as Doc[]) ?? [];
    const others = refs.filter((x) => String(x.reference_name) !== invoice).map((x) => String(x.reference_name));
    const isCollection = /^COL-/.test(String(pe.reference_no ?? "")) || /\[rep-collection:|^تحصيل - /.test(stripActor(String(pe.remarks ?? "")));
    if (isCollection || others.length) out.problems.push(`الدفعة ${name} تحصيل / نازلة كمان على ${others.join("، ") || "فواتير تانية"} — الغيها أو عدّلها الأول`);
    else if ([String(pe.paid_to ?? ""), String(pe.paid_from ?? "")].includes(mainTreasuryAccount())) out.problems.push(`الدفعة ${name} على الخزينة الرئيسية — مقفولة`);
    out.cancel.push({ doctype: "Payment Entry", name, label: `💳 ${pe.mode_of_payment ?? "دفعة"} ← ${pe.paid_to}`, amount: r2(num(pe.paid_amount)), url: urlOf("Payment Entry", name) });
  }
  for (const j of jes) if (!edits.some((e) => e.name === j.name)) out.problems.push(`الفاتورة عليها قيد ${j.name} (تعديل قديم) — الغيه من ERPNext الأول`);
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
export async function applyDelete(invoice: string, by: string, reason = "", opts: { onlyGone?: boolean } = {}): Promise<DeleteResult> {
  const preview = await deletePreview(invoice, opts);
  if (preview.problems.length) throw new RepError(preview.problems.join(" · "), 409);
  const cancelled: string[] = [];
  let error: string | null = null;
  // الفاتورة الملغية من ERPNext: القايمة = الفلوس اللي سابتها (فاضية لو مفيش) - gone in ERPNext: the list = what it left (empty if nothing)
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
            // 🧷 سابت فلوس وراها (أو مش قادرين نتأكد) = الطلب يفضل مفتوح لحد ما تتلغي - left money behind (or unknown) = stays open
            const left = await leftoversOf(n).catch(() => null);
            if (!left || hasLeftovers(left)) continue;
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
