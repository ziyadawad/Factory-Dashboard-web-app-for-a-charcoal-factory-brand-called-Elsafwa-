// ⏳ دفعة مستنية: الفاتورة اتسجلت والدفعة وقعت حتى بعد الإعادة (ERPNext مشغول / deadlock). بتتحفظ كتعليق على الفاتورة في
// ERPNext نفسه (مش Neon) وبتتعاد في الخلفية كل دقيقة لحد ما تتسجل. اتسجلت = فيه دفعة بالعلامة (أو نفس الحساب والمبلغ)
// A pending payment: the invoice saved and its payment failed even after the retries (ERPNext busy / a deadlock). Kept as a
// comment on the invoice in ERPNext itself (not Neon) and retried in the background every minute until it posts. Posted =
// a payment carries its marker (or the same account and amount)
import { erpPostAs, salesErpAuth } from "./erp";
import { correctionDay } from "./correction-days";
import { repById, type RepConfig } from "./rep-auth";
import { erpTransient, forgetRepLists, METHOD_LABEL, paymentAlreadyMade, paymentForInvoice, payMarker, payTargets } from "./rep-sales";
import type { RepPayMethod } from "./rep-types";

export const PENDING_TAG = "⏳ دفعة مستنية من تطبيق المناديب";
const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export type PendingPart = { invoice: string; part: number; marker: string; repId: string; amount: number; method: RepPayMethod; target: string; ref: string };
export type PendingPayment = PendingPart & {
  state: "pending" | "posted" | "void" | "covered"; // مستنية / اتسجلت / الفاتورة اتلغت / الفاتورة اتدفعت بطريقة تانية
  pe: string | null;
  customer: string;
  date: string;
  lastError: string | null;
  lastTry: string | null;
};

// التعليق: نص بسيط (مش JSON، ERPNext بيلف التعليق في HTML) - the comment: plain text (not JSON; ERPNext wraps it in HTML)
const contentOf = (p: PendingPart, text: string, error: string) =>
  `${PENDING_TAG} ${p.marker} amount=${p.amount} method=${p.method} target=${p.target || "-"} ref=${p.ref || "-"} rep=${p.repId} — ${text} — ${error.slice(0, 160)}`;
export function parsePending(raw: string, invoice: string): PendingPart | null {
  const t = raw.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
  if (!t.includes(PENDING_TAG)) return null;
  const m = /\[rep-pay:([^#\]]+)#(\d+)\] amount=([\d.]+) method=(\w+) target=(\S+) ref=(\S+) rep=(\w+)/.exec(t);
  if (!m || m[1] !== invoice) return null;
  const method = (["cash", "vodafone", "instapay"].includes(m[4]) ? m[4] : "cash") as RepPayMethod;
  return { invoice, part: Number(m[2]), marker: payMarker(invoice, Number(m[2])), amount: money(num(m[3])), method, target: m[5] === "-" ? "" : m[5], ref: m[6] === "-" ? "" : m[6], repId: m[7] };
}

async function listAs<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPostAs<{ message: T[] }>(salesErpAuth(), "/api/method/frappe.client.get_list", { limit_page_length: 0, ...body }, true);
  return message ?? [];
}

// 📝 تسجيل دفعة مستنية (بإعادة لو ERPNext مشغول) - record a pending payment (retried while ERPNext is busy)
export async function addPendingPayment(rep: RepConfig, p: Omit<PendingPart, "marker" | "repId">, text: string, error: string): Promise<boolean> {
  const part: PendingPart = { ...p, marker: payMarker(p.invoice, p.part), repId: rep.id };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await erpPostAs(salesErpAuth(), "/api/resource/Comment", { comment_type: "Comment", reference_doctype: "Sales Invoice", reference_name: p.invoice, content: contentOf(part, text, error) });
      lastError.set(part.marker, { error, at: new Date().toISOString() });
      return true;
    } catch (e) {
      if (!erpTransient(e) || attempt === 3) {
        console.error(`[pending-pay] comment for ${part.marker} failed:`, e instanceof Error ? e.message : e);
        return false;
      }
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1) + Math.floor(Math.random() * 400)));
    }
  }
  return false;
}

const lastError = new Map<string, { error: string; at: string }>();

// كل الدفعات المستنية (آخر 21 يوم، أو فواتير معينة) وحالتها دلوقتي - every pending payment (last 21 days, or given invoices) and its state now
export async function pendingPayments(opts: { invoices?: string[]; repId?: string; all?: boolean } = {}): Promise<PendingPayment[]> {
  const since = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
  const comments = await listAs<{ reference_name: string; content: string }>({
    doctype: "Comment",
    filters: [["reference_doctype", "=", "Sales Invoice"], ["content", "like", "%[rep-pay:%"], ...(opts.invoices?.length ? [["reference_name", "in", opts.invoices]] : [["creation", ">=", since]])],
    fields: ["reference_name", "content"],
  });
  const seen = new Set<string>();
  const parts = comments
    .map((c) => parsePending(String(c.content ?? ""), c.reference_name))
    .filter((p): p is PendingPart => !!p && (!opts.repId || p.repId === opts.repId) && !seen.has(p.marker) && !!seen.add(p.marker));
  if (!parts.length) return [];
  const names = Array.from(new Set(parts.map((p) => p.invoice)));
  const [invs, pes, accounts] = await Promise.all([
    listAs<{ name: string; docstatus: number; outstanding_amount: number; customer_name: string; posting_date: string }>({ doctype: "Sales Invoice", filters: [["name", "in", names]], fields: ["name", "docstatus", "outstanding_amount", "customer_name", "posting_date"] }),
    listAs<{ name: string; ref: string; remarks: string | null; paid_to: string; amount: number }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "in", names]],
      fields: ["name", "`tabPayment Entry Reference`.reference_name as ref", "remarks", "paid_to", "`tabPayment Entry Reference`.allocated_amount as amount"],
    }),
    targetAccounts(parts),
  ]);
  const inv = new Map(invs.map((i) => [i.name, i]));
  const used = new Set<string>();
  return parts.map((p) => {
    const i = inv.get(p.invoice);
    const account = accounts.get(`${p.repId}|${p.method}|${p.target}`) ?? null;
    const pe = pes.find((x) => x.ref === p.invoice && !used.has(x.name) && String(x.remarks ?? "").includes(p.marker)) ?? pes.find((x) => x.ref === p.invoice && !used.has(x.name) && x.paid_to === account && Math.abs(num(x.amount) - p.amount) < 0.01);
    if (pe) used.add(pe.name);
    const state: PendingPayment["state"] = pe ? "posted" : !i || Number(i.docstatus) !== 1 ? "void" : num(i.outstanding_amount) < p.amount - 0.01 ? "covered" : "pending";
    const err = lastError.get(p.marker);
    return { ...p, state, pe: pe?.name ?? null, customer: i?.customer_name ?? "", date: i?.posting_date ?? "", lastError: err?.error ?? null, lastTry: err?.at ?? null };
  });
}
// حساب كل جزء (عشان نعرف الدفعة اللي اتسجلت بنفس الحساب) - each part's account (to match a payment made to the same account)
async function targetAccounts(parts: PendingPart[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const repId of Array.from(new Set(parts.map((p) => p.repId)))) {
    const rep = repById(repId);
    if (!rep) continue;
    const t = await payTargets(rep).catch(() => null);
    if (!t) continue;
    for (const p of parts.filter((x) => x.repId === repId)) {
      const target = targetOf(t, p);
      if (target?.account) out.set(`${p.repId}|${p.method}|${p.target}`, target.account);
    }
  }
  return out;
}
const targetOf = (t: Awaited<ReturnType<typeof payTargets>>, p: PendingPart) =>
  p.method === "cash" ? t.cash : p.method === "instapay" ? t.instapay[0] : t.vodafone.find((w) => w.id === p.target);

// 🔄 إعادة تسجيل المستني: واحدة ورا التانية (عمرها ما تبقى بالتوازي)، بحد أقصى دقيقة بين كل لفة في الخلفية
// Retry the pending ones: one after another (never in parallel), at most once a minute in the background
let running: Promise<PendingPayment[]> | null = null;
let lastRun = 0;
export function retryPendingPayments(opts: { invoice?: string; force?: boolean } = {}): Promise<PendingPayment[]> {
  if (running) return running;
  if (!opts.force && Date.now() - lastRun < 55_000) return Promise.resolve([]);
  lastRun = Date.now();
  running = runRetry(opts.invoice).finally(() => (running = null));
  return running;
}
async function runRetry(invoice?: string): Promise<PendingPayment[]> {
  const all = await pendingPayments(invoice ? { invoices: [invoice] } : {});
  const auth = salesErpAuth();
  let tried = 0;
  for (const p of all) {
    if (p.state !== "pending" || tried >= 6) continue;
    const rep = repById(p.repId);
    if (!rep) continue;
    if (tried++) await new Promise((r) => setTimeout(r, 1000)); // استراحة بين كل دفعة - a pause between payments
    try {
      const t = await payTargets(rep);
      const target = targetOf(t, p);
      if (!target || target.problem || !target.account) throw new Error(target?.problem ?? "الحساب مش موجود");
      const already = await paymentAlreadyMade(auth, p.invoice, target.account, p.amount, p.marker);
      const name =
        already ??
        (await paymentForInvoice(auth, {
          invoice: p.invoice,
          amount: p.amount,
          target,
          ref: p.ref,
          marker: p.marker,
          date: correctionDay(p.date), // على يوم الفاتورة (نقدي اليوم ده) - on the invoice's day (that day's cash)
          deadlineMs: 20_000,
          remarks: `دفعة من تطبيق المناديب — ${rep.name} — ${p.invoice} — ${METHOD_LABEL[p.method]}${p.part > 1 ? ` (جزء ${p.part})` : ""} — ⏳ اتسجلت بعد إعادة`,
        }));
      Object.assign(p, { state: "posted", pe: name, lastError: null });
      lastError.delete(p.marker);
      forgetRepLists(rep.id);
      console.log(`[pending-pay] ${p.marker} posted → ${name}`);
      await logPosted(rep, p, name);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const at = new Date().toISOString();
      lastError.set(p.marker, { error: msg.slice(0, 200), at });
      Object.assign(p, { lastError: msg.slice(0, 200), lastTry: at });
      console.error(`[pending-pay] ${p.marker} still failing:`, msg);
    }
  }
  return all;
}
async function logPosted(rep: RepConfig, p: PendingPayment, pe: string) {
  const { logOperation } = await import("./ops-log");
  await logOperation({
    actor: rep.name, actorKind: "rep", source: "rep", action: "pending_payment", status: "ok", amount: p.amount, invoice: p.invoice,
    summary: `⏳→✅ الدفعة المستنية ${p.amount.toLocaleString("en-US")} (${METHOD_LABEL[p.method]}) على ${p.invoice} اتسجلت → ${pe}`,
    docs: [{ doctype: "Payment Entry", name: pe }],
  } as never).catch(() => null);
}
