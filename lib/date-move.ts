// 📅 تغيير تاريخ عملية (الأدمن بس): تحصيل / صرف / فاتورة بتتنقل ليوم تاني بإلغاء + amend لنفس المستند في ERPNext بالتاريخ
// الجديد (نفس العميل والمبلغ والحساب والربط بالفواتير والملاحظة + "📅 اتنقل من … لـ … - السبب")، وبعدها Neon بالأرقام الجديدة.
// الفحوصات قبل أي حاجة: نفس الشهر (أو موافقة)، مفيش مستند تاني مربوط، رصيد العميل زي ما هو، وخزنة المندوب متبقاش بالسالب
// في أي يوم بعد النقل. أي فحص يفشل = مفيش ولا حاجة بتتعمل والسبب بيبان. المعاينة بتقرا بس
// A date move (admin only): a collection / expense / invoice moves to another day by cancel + amend of the same ERPNext
// document with the new date (same customer, amount, account, invoice allocation and remarks + the move note), then Neon
// gets the new numbers. Checks first: same month (or an explicit OK), no other linked document, the customer's balance
// unchanged, and the rep's box never negative on any day after the move. Any failed check = nothing is done and the reason
// shows. The preview only reads
import { neon } from "@neondatabase/serverless";
import { basketDatabaseUrl } from "./customer-store";
import { erpAdminCancel, erpAmendMoved, erpDocUrl, erpGetRaw, erpPost, erpToday } from "./erp";
import { markGone } from "./erp-alive";
import { getCollection, moveCollectionDay, setCollectionMoving, type RepCollection } from "./rep-collections";
import { expenseById, expenseByJe, moveExpenseDay, setExpenseMoving, type RepExpense } from "./rep-expenses";
import { treasuryAccounts } from "./rep-treasury";
import { mainTreasuryAccount } from "./wallet-holding";
import { correctionInvoice, invoiceDates } from "./correction-days";
import { stripActor } from "./actor-context";

export class MoveError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

type Doc = Record<string, unknown>;
// correction = ✏️ مستند تصحيح فاتورة (آجل ← مدفوع edit-…، قيد "تعديل فاتورة X"، تغيير طريقة paychg-…) بيتنقل ليوم فاتورته
// correction = an invoice correction document (to-paid edit-…, a "تعديل فاتورة X" JE, a method change paychg-…) moves to its invoice's day
export type MoveTarget = { kind: "collection"; id: number } | { kind: "expense"; id: number } | { kind: "invoice"; name: string } | { kind: "correction"; doctype: "Payment Entry" | "Journal Entry"; name: string };
export interface MoveDoc {
  doctype: string;
  name: string;
  date: string;
  amount: number;
  url: string | null;
}
export interface MoveTreasury {
  account: string;
  repName: string;
  delta: number; // حركة العملية على الخزنة (+ داخل / − طالع) - the operation's effect on the box
  worstDay: string | null; // أقل يوم بعد النقل - the lowest day after the move
  worstAfter: number | null;
  ok: boolean;
}
export interface MovePreview {
  target: MoveTarget;
  kind: MoveTarget["kind"];
  title: string; // "💵 تحصيل COL-00010 — ستوب سموكينج — 2,000"
  oldDate: string;
  newDate: string;
  crossMonth: boolean;
  docs: MoveDoc[]; // بترتيب الإلغاء - in cancel order
  customer: { id: string; name: string; balance: number } | null;
  treasury: MoveTreasury[];
  problems: string[]; // أي واحدة = مفيش نقل - any = no move
  notes: string[];
}
interface Plan extends MovePreview {
  snapshots: Map<string, Doc>; // name ← المستند كامل - the whole doc
  collection: RepCollection | null;
  expense: RepExpense | null;
  invoice: string | null; // الفاتورة اللي بتتنقل (والدفعات بعدها) - the moved invoice (its payments follow)
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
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
const sqlOf = () => {
  const url = basketDatabaseUrl();
  if (!url) throw new MoveError("مفيش قاعدة بيانات", 503);
  return neon(url);
};
// جدول ممكن ميكونش اتعمل لسه = مفيش صفوف - a table that may not exist yet = no rows
async function rowsIf(table: string, where: string, args: unknown[]): Promise<number> {
  if (!/^[a-z_]{3,40}$/.test(table)) return 0;
  const sql = sqlOf();
  const exists = (await sql.query(`SELECT to_regclass($1) AS t`, [table])) as { t: string | null }[];
  if (!exists[0]?.t) return 0;
  const rows = (await sql.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, args)) as { n: number }[];
  return Number(rows[0]?.n ?? 0);
}

// ===== 🎯 العملية - the operation =====
// من الشيت (kind + id / name) أو من سطر في كشف الخزنة / السجل (doctype + name) - from a sheet, or a ledger / log row
export async function resolveTarget(body: Record<string, unknown>): Promise<MoveTarget> {
  const kind = String(body.kind ?? "");
  if (kind === "collection" && Number.isInteger(Number(body.id)) && Number(body.id) > 0) return { kind, id: Number(body.id) };
  if (kind === "expense" && Number.isInteger(Number(body.id)) && Number(body.id) > 0) return { kind, id: Number(body.id) };
  if (kind === "invoice" && /^[A-Za-z0-9-]{3,60}$/.test(String(body.name ?? ""))) return { kind, name: String(body.name) };
  const doctype = String(body.doctype ?? "");
  const name = String(body.name ?? "");
  if (!/^[A-Za-z0-9-]{3,60}$/.test(name)) throw new MoveError("مستند غلط");
  if (kind === "correction" && (doctype === "Payment Entry" || doctype === "Journal Entry")) return { kind, doctype, name };
  if (doctype === "Sales Invoice") return { kind: "invoice", name };
  // ✏️ مستند تصحيح فاتورة: بيتنقل لوحده ليوم الفاتورة - an invoice correction document moves alone to the invoice's day
  if ((doctype === "Payment Entry" || doctype === "Journal Entry") && correctionOf(doctype, await erpGetRaw(doctype, name))) return { kind: "correction", doctype, name };
  if (doctype === "Payment Entry") {
    const sql = sqlOf();
    const rows = (await sql.query(`SELECT id FROM rep_collections WHERE parts @> $1::jsonb ORDER BY id DESC LIMIT 1`, [JSON.stringify([{ pe: name }])])) as { id: number }[];
    if (rows[0]) return { kind: "collection", id: Number(rows[0].id) };
    // دفعة على فاتورة واحدة = الفاتورة نفسها بتتنقل ومعاها دفعاتها - a payment on one invoice = that invoice moves with its payments
    const pe = await erpGetRaw("Payment Entry", name);
    const refs = ((pe.references as Doc[]) ?? []).filter((r) => r.reference_doctype === "Sales Invoice");
    const invoices = Array.from(new Set(refs.map((r) => String(r.reference_name))));
    if (invoices.length === 1) return { kind: "invoice", name: invoices[0] };
    throw new MoveError("الدفعة دي مش تحصيل من التطبيق ومش على فاتورة واحدة — مينفعش تتنقل من هنا");
  }
  if (doctype === "Journal Entry") {
    const e = await expenseByJe(name);
    if (e) return { kind: "expense", id: e.id };
    throw new MoveError("القيد ده مش صرف مندوب — مينفعش يتنقل من هنا");
  }
  throw new MoveError(`${doctype || "المستند"} مينفعش يتنقل`);
}

// الفاتورة اللي المستند ده تصحيح ليها (نفس قاعدة التقرير وكشف الخزنة) - the invoice this doc corrects (the report's rule)
function correctionOf(doctype: string, d: Doc): string | null {
  const refs = ((d.references as Doc[]) ?? []).filter((r) => r.reference_doctype === "Sales Invoice").map((r) => String(r.reference_name));
  return correctionInvoice({ voucherType: doctype, paymentType: d.payment_type ? String(d.payment_type) : null, referenceNo: d.reference_no ? String(d.reference_no) : d.cheque_no ? String(d.cheque_no) : null, remarks: String((doctype === "Journal Entry" ? d.user_remark : d.remarks) ?? ""), invoices: refs });
}

// ===== 🔎 المعاينة (قراية بس) - the preview (read only) =====
export async function movePreview(target: MoveTarget, newDate: string): Promise<MovePreview> {
  return publicOf(await buildPlan(target, newDate));
}

// اللي بيروح للمتصفح (من غير المستندات كاملة) - what goes to the browser (without the whole documents)
const publicOf = (p: Plan): MovePreview => ({ target: p.target, kind: p.kind, title: p.title, oldDate: p.oldDate, newDate: p.newDate, crossMonth: p.crossMonth, docs: p.docs, customer: p.customer, treasury: p.treasury, problems: p.problems, notes: p.notes });

async function linkedOutside(doctype: string, name: string, ours: Set<string>): Promise<string[] | null> {
  try {
    const r = await erpPost<{ message: { docs?: Record<string, { name: string }[]> } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype, name });
    const out: string[] = [];
    for (const [dt, rows] of Object.entries(r.message?.docs ?? {})) for (const x of rows ?? []) if (!(dt === doctype && x.name === name) && !ours.has(x.name)) out.push(`${dt} ${x.name}`);
    return out;
  } catch {
    return null;
  }
}

async function buildPlan(target: MoveTarget, newDate: string): Promise<Plan> {
  const today = erpToday();
  if (!DAY.test(newDate)) throw new MoveError("اختار اليوم الجديد");
  if (newDate > today) throw new MoveError("مينفعش تنقل لبكرة أو بعده");
  const problems: string[] = [];
  const notes: string[] = [];
  const snapshots = new Map<string, Doc>();
  const docs: MoveDoc[] = [];
  let title = "";
  let oldDate = "";
  let customer: string | null = null;
  let collection: RepCollection | null = null;
  let expense: RepExpense | null = null;
  let invoice: string | null = null;

  const take = async (doctype: string, name: string) => {
    const d = await erpGetRaw(doctype, name);
    snapshots.set(name, d);
    const amount = doctype === "Payment Entry" ? num(d.paid_amount) : doctype === "Journal Entry" ? num(d.total_debit) : num(d.grand_total);
    docs.push({ doctype, name, date: String(d.posting_date ?? "").slice(0, 10), amount: r2(amount), url: urlOf(doctype, name) });
    if (Number(d.docstatus) !== 1) problems.push(`${doctype} ${name} مش معتمد (docstatus ${d.docstatus}) — مينفعش يتنقل`);
    return d;
  };
  // 📥 دفعة اتأكدت في المحافظ (التأكيد مربوط برقم الدفعة): بتتنقل بس ليوم التأكيد أو قبله، والتأكيد بيتنقل على النسخة الجديدة
  // A payment confirmed in the wallets (keyed by the PE): it may move only to the confirmation day or before, and the
  // confirmation follows the new copy
  const walletCheck = async (pes: string[]) => {
    if (!pes.length) return;
    const sql = sqlOf();
    const exists = (await sql.query(`SELECT to_regclass('wallet_confirmations') AS t`)) as { t: string | null }[];
    if (!exists[0]?.t) return;
    const rows = (await sql.query(`SELECT pe, status, ((COALESCE(done_at, created_at)) AT TIME ZONE 'Africa/Cairo')::date::text AS day FROM wallet_confirmations WHERE pe = ANY($1::text[])`, [pes])) as { pe: string; status: string; day: string }[];
    for (const r of rows) {
      if (r.status !== "done") problems.push(`تأكيد المحفظة للدفعة ${r.pe} لسه مكملش — استنى أو صلّحه الأول`);
      else if (newDate > r.day) problems.push(`الدفعة ${r.pe} اتأكدت في المحافظ يوم ${dmy(r.day)} — مينفعش تتنقل لبعده`);
      else notes.push(`📥 الدفعة ${r.pe} متأكدة في المحافظ — التأكيد هيتنقل على النسخة الجديدة`);
    }
  };

  if (target.kind === "collection") {
    collection = await getCollection(target.id);
    if (!collection) throw new MoveError("التحصيل ده مش موجود", 404);
    const c = collection;
    title = `💵 تحصيل ${c.receiptNo} — ${c.customerName} — ${fmt(c.amount)}`;
    customer = c.customer;
    if (c.status === "cancelled") problems.push("التحصيل ده اتلغى");
    if (c.status === "posting") problems.push("التحصيل لسه بيتسجل — استنى شوية");
    if (c.parts.some((p) => p.state !== "posted")) problems.push("في جزء من التحصيل متسجلش (فشل / مستني) — صلّحه الأول");
    const pes = c.parts.filter((p) => p.state === "posted" && p.pe).map((p) => p.pe as string);
    if (!pes.length) problems.push("التحصيل ملوش دفعة في ERPNext");
    for (const pe of pes) await take("Payment Entry", pe);
    const { collectionEditsOf } = await import("./collection-edits");
    const edits = (await collectionEditsOf([c.receiptNo])).get(c.receiptNo) ?? [];
    if (edits.some((e) => e.status !== "failed")) problems.push("التحصيل ده عليه تعديلات (طريقة / مبلغ / خصم تسوية) — مينفعش يتنقل");
    await walletCheck(pes);
    // الفواتير اللي التحصيل نازل عليها لازم تكون قبل اليوم الجديد - the invoices it pays must be on or before the new day
    const refs = Array.from(new Set(Array.from(snapshots.values()).flatMap((d) => ((d.references as Doc[]) ?? []).filter((r) => r.reference_doctype === "Sales Invoice").map((r) => String(r.reference_name)))));
    if (refs.length) {
      const sis = await list<{ name: string; posting_date: string }>({ doctype: "Sales Invoice", filters: [["name", "in", refs]], fields: ["name", "posting_date"] });
      const late = sis.filter((s) => String(s.posting_date).slice(0, 10) > newDate);
      if (late.length) problems.push(`التحصيل نازل على فواتير بعد اليوم الجديد (${late.map((s) => `${s.name} ${dmy(String(s.posting_date).slice(0, 10))}`).join("، ")})`);
    }
  } else if (target.kind === "correction") {
    const d = await take(target.doctype, target.name);
    const inv = correctionOf(target.doctype, d);
    if (!inv) problems.push(`${target.name} مش مستند تصحيح فاتورة`);
    const invDay = inv ? ((await invoiceDates([inv])).get(inv) ?? null) : null;
    title = `✏️ تصحيح ${inv ? `فاتورة ${inv}` : ""} — ${target.doctype} ${target.name} — ${fmt(target.doctype === "Payment Entry" ? num(d.paid_amount) : num(d.total_debit))}`;
    if (inv && !invDay) problems.push(`الفاتورة ${inv} مش موجودة`);
    else if (invDay && newDate !== invDay) problems.push(`التصحيح بيتنقل ليوم الفاتورة بس (${dmy(invDay)})`);
    const party = target.doctype === "Payment Entry" ? String(d.party ?? "") : String(((d.accounts as Doc[]) ?? []).find((a) => a.party_type === "Customer")?.party ?? "");
    customer = party || null;
    if (target.doctype === "Payment Entry") await walletCheck([target.name]);
  } else if (target.kind === "expense") {
    expense = await expenseById(target.id);
    if (!expense) throw new MoveError("الصرف ده مش موجود", 404);
    const e = expense;
    title = `💸 صرف ${e.receiptNo} — ${e.typeLabel} — ${fmt(e.amount)} (${e.repName})`;
    // ⏳ صرف لسه ما اتنزلش (مفيش قيد): التاريخ بيتغير في السجل بس - a pending expense (no JE): only its record's date changes
    if (e.status === "pending") oldDate = e.date;
    else if (e.status !== "posted" || !e.je) problems.push("الصرف ده مش متسجل في ERPNext");
    if (e.fixes.length) problems.push("الصرف ده عليه تصحيحات — مينفعش يتنقل");
    if (e.je) await take("Journal Entry", e.je);
  } else {
    invoice = target.name;
    const si = await take("Sales Invoice", target.name);
    customer = String(si.customer ?? "");
    title = `🧾 فاتورة ${target.name} — ${String(si.customer_name ?? si.customer ?? "")} — ${fmt(num(si.grand_total))}`;
    if (Number(si.is_return) === 1) problems.push("دي فاتورة مرتجع — مينفعش تتنقل لوحدها");
    // الدفعات المربوطة: دفعات يوم الفاتورة على الفاتورة دي بس بتتنقل معاها، أي حاجة تانية = وقف
    // The linked payments: same-day payments on this invoice only move with it; anything else = stop
    let linked: Record<string, { name: string }[]> | null = null;
    try {
      linked = (await erpPost<{ message: { docs?: Record<string, { name: string }[]> } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype: "Sales Invoice", name: target.name })).message?.docs ?? {};
    } catch {
      problems.push("مش قادر أقرا المستندات المربوطة بالفاتورة من ERPNext — جرّب تاني");
    }
    const day = String(si.posting_date ?? "").slice(0, 10);
    for (const [dt, rows] of Object.entries(linked ?? {})) {
      for (const r of rows ?? []) {
        if (dt === "Sales Invoice" && r.name === target.name) continue;
        if (dt !== "Payment Entry") {
          problems.push(`الفاتورة مربوط بيها ${dt} ${r.name} (تعديل / مرتجع / قيد) — مينفعش تتنقل`);
          continue;
        }
        const pe = await erpGetRaw("Payment Entry", r.name);
        const refs = ((pe.references as Doc[]) ?? []);
        const onlyThis = refs.length > 0 && refs.every((x) => x.reference_doctype === "Sales Invoice" && x.reference_name === target.name);
        const isCollection = /^COL-/.test(String(pe.reference_no ?? "")) || /\[rep-collection:|^تحصيل - /.test(stripActor(String(pe.remarks ?? "")));
        if (!onlyThis || isCollection) problems.push(`الدفعة ${r.name} نازلة على فواتير تانية / تحصيل — مينفعش تتنقل مع الفاتورة`);
        else if (String(pe.posting_date ?? "").slice(0, 10) !== day) problems.push(`الدفعة ${r.name} اتسجلت يوم ${dmy(String(pe.posting_date).slice(0, 10))} (مش يوم الفاتورة) — مينفعش تتنقل مع الفاتورة`);
        else {
          snapshots.set(r.name, pe);
          docs.unshift({ doctype: "Payment Entry", name: r.name, date: day, amount: r2(num(pe.paid_amount)), url: urlOf("Payment Entry", r.name) });
        }
      }
    }
    // سجلات الأبلكيشن على الفاتورة (إضافة / إلغاء / تحويل / تعديل / تغيير دفع) - app records on the invoice
    const checks: [string, string, string][] = [
      ["rep_invoice_addons", "addon = $1 OR original = $1", "إضافة على فاتورة"],
      ["rep_cancel_requests", "invoice = $1", "طلب إلغاء"],
      ["rep_transfers", "invoice = $1", "تحويل آجل"],
      [process.env.INVOICE_EDITS_TABLE && /^[a-z_]{3,40}$/.test(process.env.INVOICE_EDITS_TABLE) ? process.env.INVOICE_EDITS_TABLE : "invoice_edits", "invoice = $1", "تعديل فاتورة"],
      [process.env.PAYMENT_CHANGES_TABLE && /^[a-z_]{3,40}$/.test(process.env.PAYMENT_CHANGES_TABLE) ? process.env.PAYMENT_CHANGES_TABLE : "invoice_payment_changes", "invoice = $1", "تغيير طريقة الدفع"],
    ];
    for (const [table, where, label] of checks) if (await rowsIf(table, where, [target.name])) problems.push(`الفاتورة عليها ${label} في الأبلكيشن — مينفعش تتنقل`);
    await walletCheck(docs.filter((d) => d.doctype === "Payment Entry").map((d) => d.name));
  }

  // كل المستندات من يوم واحد - all the documents from one day
  const days = Array.from(new Set(docs.map((d) => d.date)));
  oldDate = days[0] ?? oldDate;
  if (days.length > 1) problems.push(`مستندات العملية بتواريخ مختلفة (${days.map(dmy).join("، ")}) — مينفعش تتنقل مرة واحدة`);
  if (oldDate === newDate) problems.push("العملية أصلا في اليوم ده");
  const crossMonth = !!oldDate && oldDate.slice(0, 7) !== newDate.slice(0, 7);
  if (crossMonth) notes.push(`⚠️ النقل بين شهرين (${oldDate.slice(0, 7)} ← ${newDate.slice(0, 7)}): العمولة وإجماليات الشهرين هيتغيروا`);

  // 🔒 الخزينة الرئيسية مقفولة على التطبيقات (القفل الصلب هيرفض النسخة بعد الإلغاء): وقف من الأول
  // The main treasury is locked to the apps (the hard lock would refuse the copy after the cancel): stop up front
  const main = mainTreasuryAccount();
  for (const d of docs) {
    if (d.doctype === "Sales Invoice") continue;
    const snap = snapshots.get(d.name) as Doc;
    const lines = Array.isArray(snap.accounts) ? (snap.accounts as Doc[]).map((a) => String(a.account ?? "")) : [];
    if ([String(snap.paid_from ?? ""), String(snap.paid_to ?? ""), ...lines].includes(main)) problems.push(`${d.name} على الخزينة الرئيسية (${main}) — مقفولة، مينفعش يتنقل من هنا`);
  }

  // مستند تاني مربوط بالدفعات / القيد (برّه العملية) = وقف - another submitted doc linked to them = stop
  const ours = new Set(docs.map((d) => d.name));
  for (const d of docs.filter((x) => x.doctype !== "Sales Invoice")) {
    const extra = await linkedOutside(d.doctype, d.name, ours);
    if (extra === null) problems.push(`مش قادر أقرا المستندات المربوطة بـ ${d.name} — جرّب تاني`);
    else if (extra.length) problems.push(`${d.name} مربوط بيه: ${extra.join("، ")} — مينفعش يتنقل`);
  }

  // 👤 رصيد العميل دلوقتي (لازم يفضل زي ما هو بعد النقل) - the customer's balance now (must stay the same)
  let cust: MovePreview["customer"] = null;
  if (customer) cust = { id: customer, name: String((await list<{ customer_name: string }>({ doctype: "Customer", filters: [["name", "=", customer]], fields: ["customer_name"] }))[0]?.customer_name ?? customer), balance: await partyBalance(customer) };

  const treasury = oldDate && oldDate !== newDate ? await treasuryImpact(docs.map((d) => d.name), oldDate, newDate) : [];
  for (const t of treasury.filter((x) => !x.ok)) problems.push(`💼 خزنة ${t.repName} هتبقى بالسالب يوم ${dmy(t.worstDay ?? "")}: ${fmt(t.worstAfter ?? 0)} ج.م`);

  return { target, kind: target.kind, title, oldDate, newDate, crossMonth, docs, customer: cust, treasury, problems, notes, snapshots, collection, expense, invoice };
}

async function partyBalance(customer: string): Promise<number> {
  const rows = await list<{ bal: number }>({
    doctype: "GL Entry",
    filters: [["party_type", "=", "Customer"], ["party", "=", customer], ["is_cancelled", "=", 0]],
    fields: ["sum(debit) - sum(credit) as bal"],
  });
  return r2(num(rows[0]?.bal));
}

// 💼 الخزن: الرصيد آخر كل يوم من أول يوم في النقل لحد النهارده، قبل وبعد. يفشل لو يوم بقى بالسالب (وكان أحسن قبل النقل)
// The boxes: the end-of-day balance from the move's first day to today, before and after. Fails if a day goes negative
// (and was better before the move)
async function treasuryImpact(names: string[], oldDate: string, newDate: string): Promise<MoveTreasury[]> {
  const { reps } = await treasuryAccounts();
  const boxes = new Map(reps.filter((r) => r.account).map((r) => [r.account as string, r.repName]));
  const gl = await list<{ account: string; debit: number; credit: number }>({ doctype: "GL Entry", filters: [["voucher_no", "in", names], ["is_cancelled", "=", 0]], fields: ["account", "debit", "credit"] });
  const delta = new Map<string, number>();
  for (const g of gl) if (boxes.has(g.account)) delta.set(g.account, r2((delta.get(g.account) ?? 0) + num(g.debit) - num(g.credit)));
  const start = oldDate < newDate ? oldDate : newDate;
  const today = erpToday();
  const out: MoveTreasury[] = [];
  for (const [account, d] of Array.from(delta.entries())) {
    if (Math.abs(d) < 0.005) continue;
    const [opening, byDay] = await Promise.all([
      list<{ bal: number }>({ doctype: "GL Entry", filters: [["account", "=", account], ["is_cancelled", "=", 0], ["posting_date", "<", start]], fields: ["sum(debit) - sum(credit) as bal"] }),
      list<{ posting_date: string; net: number }>({ doctype: "GL Entry", filters: [["account", "=", account], ["is_cancelled", "=", 0], ["posting_date", ">=", start], ["posting_date", "<=", today]], fields: ["posting_date", "sum(debit) - sum(credit) as net"], group_by: "posting_date" }),
    ]);
    const net = new Map(byDay.map((r) => [String(r.posting_date).slice(0, 10), num(r.net)]));
    let before = num(opening[0]?.bal);
    let worst: { day: string; after: number } | null = null;
    let ok = true;
    for (let day = start; day <= today; day = nextDay(day)) {
      before = r2(before + (net.get(day) ?? 0));
      const after = r2(before + (day >= newDate ? d : 0) - (day >= oldDate ? d : 0));
      if (!worst || after < worst.after) worst = { day, after };
      if (after < -0.005 && after < before - 0.005) ok = false;
    }
    out.push({ account, repName: boxes.get(account) ?? account, delta: d, worstDay: worst?.day ?? null, worstAfter: worst?.after ?? null, ok });
  }
  return out;
}
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// ===== ✍️ النسخة الجديدة - the new copy =====
const SYSTEM = new Set(["name", "owner", "creation", "modified", "modified_by", "docstatus", "amended_from", "_user_tags", "_comments", "_assign", "_liked_by", "_seen", "status", "clearance_date"]);
const CHILD_SYSTEM = new Set(["name", "owner", "creation", "modified", "modified_by", "docstatus", "parent", "parenttype"]);
export function copyOf(snapshot: Doc, date: string, note: string, oldDate: string, refMap: Map<string, string>): Doc {
  const out: Doc = {};
  for (const [k, v] of Object.entries(snapshot)) {
    if (SYSTEM.has(k) || k === "idx" || k.startsWith("__")) continue;
    if (Array.isArray(v)) out[k] = v.map((row) => (row && typeof row === "object" ? Object.fromEntries(Object.entries(row as Doc).filter(([ck]) => !CHILD_SYSTEM.has(ck) && !ck.startsWith("__"))) : row));
    else out[k] = v;
  }
  const doctype = String(snapshot.doctype);
  out.doctype = doctype;
  out.amended_from = snapshot.name;
  out.docstatus = 1;
  out.posting_date = date;
  // تاريخ المرجع / الشيك بيمشي مع التاريخ (لو كان نفس اليوم القديم) - the reference / cheque date follows (when it was the old day)
  if (doctype === "Journal Entry" && String(snapshot.cheque_date ?? "").slice(0, 10) === oldDate) out.cheque_date = date;
  if (doctype === "Payment Entry" && String(snapshot.reference_date ?? "").slice(0, 10) === oldDate) out.reference_date = date;
  if (doctype === "Journal Entry") out.user_remark = `${String(snapshot.user_remark ?? "").trimEnd()}\n${note}`.trim();
  else out.remarks = `${/^no remarks$/i.test(String(snapshot.remarks ?? "").trim()) ? "" : String(snapshot.remarks ?? "").trimEnd()}\n${note}`.trim();
  if (doctype === "Sales Invoice") {
    out.set_posting_time = 1; // من غيرها ERPNext بيرجع التاريخ للنهارده - without it ERPNext resets the date to today
    // الاستحقاق: لو كان يوم الفاتورة يفضل يوم الفاتورة، ومش قبلها أبدا - the due date: on the invoice day stays so, never before it
    const due = (d: unknown) => {
      const x = String(d ?? "").slice(0, 10);
      return !x || x === oldDate || x < date ? date : x;
    };
    out.due_date = due(snapshot.due_date);
    // النهارده بوقت لسه مجاش = دلوقتي (ERPNext بيرفض حركة مخزن في المستقبل) - today at a time still ahead = now (no future stock moves)
    if (date === erpToday()) {
      const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date());
      if (String(out.posting_time ?? "") > now) out.posting_time = now;
    }
    if (Array.isArray(out.payment_schedule)) out.payment_schedule = (out.payment_schedule as Doc[]).map((r) => ({ ...r, due_date: due(r.due_date) }));
  }
  if (doctype === "Payment Entry" && Array.isArray(out.references))
    out.references = (out.references as Doc[]).map((r) => {
      // المتبقي / الإجمالي / الاستحقاق بيتقروا من تاني من الفاتورة (القديم ممكن يكون اتغير) - re-read from the invoice (may be stale)
      const row: Doc = { ...r };
      delete row.outstanding_amount;
      delete row.total_amount;
      delete row.due_date;
      return row.reference_doctype === "Sales Invoice" && refMap.has(String(row.reference_name)) ? { ...row, reference_name: refMap.get(String(row.reference_name)) } : row;
    });
  return out;
}

// ===== ✅ التنفيذ - the move =====
export interface MoveResult {
  ok: boolean;
  moved: { doctype: string; old: string; new: string; date: string }[];
  recovered: { doctype: string; old: string; new: string; date: string }[]; // رجع ليومه بعد فشل - back on its day after a failure
  error: string | null;
  customer: { before: number; after: number } | null;
  preview: MovePreview;
}
export async function moveOperation(target: MoveTarget, newDate: string, reason: string, crossMonthOk: boolean): Promise<MoveResult> {
  const plan = await buildPlan(target, newDate);
  if (plan.problems.length) throw new MoveError(plan.problems.join(" · "), 409);
  if (plan.crossMonth && !crossMonthOk) throw new MoveError("النقل بين شهرين محتاج موافقة (العمولة وإجماليات الشهر)", 409);
  const preview = publicOf(plan);
  // ⏳ صرف لسه ما اتنزلش: مفيش ERPNext، التاريخ في السجل بس - a pending expense: no ERPNext, the record's date only
  if (plan.expense && plan.expense.status === "pending") {
    await moveExpenseDay(plan.expense.id, null, newDate);
    return { ok: true, moved: [], recovered: [], error: null, customer: null, preview };
  }
  const note = `📅 اتنقل من ${dmy(plan.oldDate)} لـ ${dmy(newDate)} - ${reason}`;
  const back = `📅 رجع ليومه بعد فشل النقل لـ ${dmy(newDate)} - ${reason}`;
  const moved: MoveResult["moved"] = [];
  const recovered: MoveResult["recovered"] = [];
  const refMap = new Map<string, string>();
  let error: string | null = null;

  if (plan.collection) await setCollectionMoving(plan.collection.id, true);
  if (plan.expense) await setExpenseMoving(plan.expense.id, true);
  try {
    // 1) الإلغاء بالترتيب (الدفعات قبل الفاتورة) - cancel in order (payments before the invoice)
    const cancelled: MoveDoc[] = [];
    for (const d of plan.docs) {
      await erpAdminCancel(d.doctype, d.name);
      markGone(d.doctype, d.name);
      cancelled.push(d);
    }
    // 2) الـ amend بالعكس (الفاتورة الأول وبعدها الدفعات مربوطة بالنسخة الجديدة). فشل = الباقي يرجع ليومه
    // Amend in reverse (the invoice first, then the payments linked to its new copy). A failure = the rest go back to their day
    let failed = false;
    for (const d of [...cancelled].reverse()) {
      const snap = plan.snapshots.get(d.name) as Doc;
      if (!failed) {
        try {
          const made = await erpAmendMoved(d.doctype, copyOf(snap, newDate, note, plan.oldDate, refMap));
          refMap.set(d.name, made.name);
          moved.push({ doctype: d.doctype, old: d.name, new: made.name, date: newDate });
          continue;
        } catch (e) {
          failed = true;
          error = e instanceof Error ? e.message : String(e);
        }
      }
      try {
        const made = await erpAmendMoved(d.doctype, copyOf(snap, plan.oldDate, back, plan.oldDate, refMap));
        refMap.set(d.name, made.name);
        recovered.push({ doctype: d.doctype, old: d.name, new: made.name, date: plan.oldDate });
      } catch (e) {
        error = `${error ?? ""} · ⚠️ ${d.name} اتلغى ومرجعش (افتحه في ERPNext ودوس Amend وبعدها Submit): ${e instanceof Error ? e.message : String(e)}`.replace(/^ · /, "");
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  } finally {
    // 3) Neon بالأرقام الجديدة (أو القديمة لو مفيش حاجة اتعملت) - Neon gets the new numbers (or keeps the old ones)
    const all = [...moved, ...recovered];
    const nameOf = (old: string) => all.find((m) => m.old === old)?.new ?? old;
    try {
      if (plan.collection) {
        const c = plan.collection;
        const parts = c.parts.map((p) => (p.pe ? { ...p, pe: nameOf(p.pe) } : p));
        if (all.length) await moveCollectionDay(c.id, parts, moved.length ? newDate : c.movedDay ?? plan.oldDate);
        else await setCollectionMoving(c.id, false);
      }
      // 📥 تأكيد المحفظة على النسخة الجديدة - the wallet confirmation follows the new copy
      for (const m of all.filter((x) => x.doctype === "Payment Entry")) {
        const sql = sqlOf();
        const exists = (await sql.query(`SELECT to_regclass('wallet_confirmations') AS t`)) as { t: string | null }[];
        if (exists[0]?.t) await sql.query(`UPDATE wallet_confirmations SET pe = $2 WHERE pe = $1`, [m.old, m.new]);
      }
      // ✏️ سجلات التعديل في Neon بتشاور على المستند الجديد (من غيرها التعديل يبان "اتلغى") - the edit records point at the new doc
      if (plan.target.kind === "correction" && all.length) {
        const sql = sqlOf();
        for (const m of all) {
          for (const table of ["invoice_edits", "invoice_payment_changes"]) {
            const exists = (await sql.query(`SELECT to_regclass($1) AS t`, [table])) as { t: string | null }[];
            if (!exists[0]?.t) continue;
            if (table === "invoice_edits") await sql.query(`UPDATE invoice_edits SET docs = replace(docs::text, $1, $2)::jsonb WHERE docs::text LIKE '%' || $1 || '%'`, [JSON.stringify(m.old), JSON.stringify(m.new)]);
            else await sql.query(`UPDATE invoice_payment_changes SET pe = $2 WHERE pe = $1`, [m.old, m.new]);
          }
        }
      }
      if (plan.expense) {
        const e = plan.expense;
        if (all.length && e.je) await moveExpenseDay(e.id, nameOf(e.je), moved.length ? newDate : e.date);
        else await setExpenseMoving(e.id, false);
      }
    } catch (dbError) {
      error = `${error ? `${error} · ` : ""}Neon: ${dbError instanceof Error ? dbError.message : String(dbError)}`;
    }
  }

  // 4) رصيد العميل لازم يفضل زي ما هو - the customer's balance must stay the same
  let customer: MoveResult["customer"] = null;
  if (plan.customer) {
    const after = await partyBalance(plan.customer.id).catch(() => NaN);
    customer = { before: plan.customer.balance, after };
    if (Number.isFinite(after) && Math.abs(after - plan.customer.balance) > 0.009) error = `${error ? `${error} · ` : ""}⚠️ رصيد العميل اتغير من ${fmt(plan.customer.balance)} لـ ${fmt(after)} — راجع ERPNext`;
  }
  return { ok: !error && moved.length === plan.docs.length, moved, recovered, error, customer, preview };
}
