// 💳 طريقة دفع فاتورة بيع: كل سطر دفع (نقدي / فودافون كاش + المحفظة ورقمها / انستاباي / تحويل آجل)، المبلغ، الوقت،
// الـ Payment Entry والحساب اللي دخلته، والخصم، والآجل. من ERPNext (Payment Entries على الفاتورة + دفعات الفاتورة نفسها)
// و Neon (التحويل الآجل وتغييرات الإدارة).
// ✏️ تغيير طريقة الدفع (الدخول الرئيسي بس): Payment Entry واحد "Internal Transfer" من الحساب اللي فيه الفلوس دلوقتي لحساب
// الطريقة الجديدة، ومتسجل في Neon (invoice_payment_changes) عشان كل الشاشات تعرض الطريقة الجديدة من ساعتها. عمره ما بيلغي /
// يعدّل / يمسح. مدفوع ← آجل وآجل ← مدفوع مش هنا
// How a sales invoice was paid: each payment line (cash / Vodafone Cash + which wallet / InstaPay / later transfer), amount,
// time, the Payment Entry and the account it went to, plus the discount and the credit part. From ERPNext (Payment Entries
// against the invoice + the invoice's own payments) and Neon (later transfers and the admin's changes).
// Changing the method (main login only): ONE "Internal Transfer" Payment Entry from the account holding the money now to the
// new method's account, recorded in Neon so every screen shows the new method from then on. Never cancels / amends / deletes
import { neon, NeonQueryFunction } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpGet, erpOutcomeUnknown, erpPost, erpToday, ErpUnavailableError } from "./erp";
import { FACTORY, isFactory, repOfWarehouses, RepConfig } from "./rep-auth";
import { lockOn, walletPhones } from "./wallet-lock";
import { METHOD_LABEL, paymentSetup, payTargets, RepError, walletNumberOf } from "./rep-sales";
import { walletOfHolding } from "./wallet-holding";
import { postTransfer, treasuryAccounts } from "./rep-treasury";
import { transferByInvoice, transferLeft } from "./rep-transfers";
import { adjustments, applyToCredit, editsOfInvoices, publicEdit, remainingAfter, totalAfter, type EditRow, type InvoiceEdit } from "./invoice-edit-store";
import { addonOriginalOf } from "./invoice-addons";
import { lineKeyOf, round6, UNIT_LABEL, unitOfKey } from "./retail";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const shortAcc = (a: string | null) => (a ? a.replace(/\s*-\s*[^-]+$/, "").trim() : "—");

export type PayKind = "cash" | "vodafone" | "instapay" | "other";
export interface PayLine {
  id: string; // اسم الـ Payment Entry / "pos-<n>" / "chg-<id>" (سطر طلع من تغيير) - PE name / POS row / a line made by a change
  kind: PayKind;
  method: string; // نقدي / فودافون كاش / انستاباي / دفعة
  target: string | null; // اسم المحفظة / الخزنة - the wallet / box name
  numbers: string[]; // أرقام فودافون كاش - Vodafone Cash numbers
  account: string | null;
  accountLabel: string;
  amount: number;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (وقت التسجيل - when recorded)
  pe: string | null;
  peUrl: string | null;
  viaTransfer: boolean; // ✅ من تحويل آجل اتأكد - from a confirmed later transfer
  changed: { at: string; from: string } | null; // اتغيرت بواسطة الإدارة - changed by the admin
  settled: boolean; // نقدي في خزنة مندوب واتصفّت بعده: لازم تختار الحساب - rep cash settled since: pick the source account
  changeable: boolean;
}
export interface PayChange {
  id: number;
  invoice: string;
  source: string;
  amount: number;
  fromLabel: string;
  toLabel: string;
  fromAccount: string;
  toAccount: string;
  pe: string | null;
  peUrl: string | null;
  status: "posting" | "done" | "failed";
  error: string | null;
  by: string;
  at: string; // ISO
}
export interface PayTargetOption {
  kind: "cash" | "vodafone" | "instapay";
  id: string; // "cash" / رقم الحساب - "cash" / the account number
  label: string;
  numbers: string[];
  account: string;
  locked?: string; // 🔒 لسه ما بدأتش: بتبان ومش بتتختار - not started yet: shown, not selectable
}
export interface InvoiceItemLine {
  code: string;
  name: string;
  qty: number; // اتباع - sold
  returned: number; // اترجع - returned
  rate: number;
  uom: string;
}
export interface InvoicePayments {
  invoice: string;
  date: string; // YYYY-MM-DD
  customer: string;
  customerId: string;
  isReturn: boolean;
  cancelled: boolean;
  total: number;
  discount: number;
  discountPercent: number;
  paid: number;
  outstanding: number;
  rep: { id: string; name: string; factory: boolean } | null;
  lines: PayLine[];
  transfer: { status: string; expected: number; received: number; left: number; method: string | null } | null;
  credit: number; // 📒 آجل (من غير التحويل اللي مستني) - credit (excluding a pending transfer)
  changes: PayChange[];
  targets: PayTargetOption[];
  main: { account: string | null; label: string };
  // ✏️ بعد التعديلات (total / discount / paid فوق بعد التعديلات كمان) - after the edits (total / discount / paid above too)
  original: { total: number; discount: number };
  subtotal: number; // الأصناف قبل الخصم بعد المرتجع - items before discount, after returns
  remaining: number; // < 0 = رصيد للعميل - < 0 = a customer credit
  customerCredit: number;
  items: InvoiceItemLine[];
  returns: { name: string; url: string | null }[];
  edits: InvoiceEdit[];
  edited: boolean;
  isAddon: boolean;
  editable: { ok: boolean; reason: string | null; until: string | null };
}

// ✏️ المندوب بيعدّل فواتيره لحد editDays بعد تاريخها - a rep edits his own invoices up to editDays after their date
export const editDays = () => Math.max(0, Number((dashboardConfig.sales.repApp as { editDays?: number }).editDays ?? 3));
export const editUntil = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + editDays() * 86_400_000).toISOString().slice(0, 10);

// ===== Neon =====
// اسم الجدول (الاختبارات بس بتغيّره) - the table name (only tests change it)
const CHANGES_TABLE = /^[a-z_]{3,40}$/.test(process.env.PAYMENT_CHANGES_TABLE ?? "") ? process.env.PAYMENT_CHANGES_TABLE! : "invoice_payment_changes";
let sqlClient: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
export const paymentChangesAvailable = () => basketDatabaseUrl() !== null;
async function db(): Promise<NeonQueryFunction<false, false>> {
  const url = basketDatabaseUrl();
  if (!url) throw new RepError("قاعدة البيانات مش متظبطة", 503);
  if (!sqlClient) sqlClient = neon(url);
  if (!ready) {
    const sql = sqlClient;
    ready = (async () => {
      await sql.query(`CREATE TABLE IF NOT EXISTS ${CHANGES_TABLE} (
        id bigserial PRIMARY KEY,
        key text NOT NULL UNIQUE,
        invoice text NOT NULL,
        source text NOT NULL,
        amount numeric NOT NULL,
        from_label text NOT NULL,
        to_label text NOT NULL,
        from_account text NOT NULL,
        to_account text NOT NULL,
        to_kind text NOT NULL,
        to_id text NOT NULL,
        to_mode text,
        pe text,
        status text NOT NULL DEFAULT 'posting',
        error text,
        created_by text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now(),
        done_at timestamptz
      )`);
      // قفل 60 ثانية وقت التسجيل: طلبين بنفس المفتاح في نفس اللحظة عمرهم ما يعملوا تحويلين
      // a 60 s lease while posting: two requests with the same key at the same moment never post twice
      await sql.query(`ALTER TABLE ${CHANGES_TABLE} ADD COLUMN IF NOT EXISTS locked_until timestamptz`);
      await sql.query(`CREATE INDEX IF NOT EXISTS ${CHANGES_TABLE}_invoice ON ${CHANGES_TABLE} (invoice)`);
      // تغيير واحد بس بيتسجل في نفس الوقت لكل فاتورة - one change posting at a time per invoice
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS ${CHANGES_TABLE}_one_posting ON ${CHANGES_TABLE} (invoice) WHERE status = 'posting'`);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  await ready;
  return sqlClient;
}
type ChangeRow = PayChange & { toKind: PayKind; toId: string; toMode: string | null; key: string };
const toChange = (r: Record<string, unknown>): ChangeRow => ({
  id: Number(r.id),
  key: str(r.key),
  invoice: str(r.invoice),
  source: str(r.source),
  amount: r2(num(r.amount)),
  fromLabel: str(r.from_label),
  toLabel: str(r.to_label),
  fromAccount: str(r.from_account),
  toAccount: str(r.to_account),
  toKind: str(r.to_kind) as PayKind,
  toId: str(r.to_id),
  toMode: r.to_mode ? str(r.to_mode) : null,
  pe: r.pe ? str(r.pe) : null,
  peUrl: r.pe ? erpDocUrl("Payment Entry", str(r.pe)) : null,
  status: str(r.status) as PayChange["status"],
  error: r.error ? str(r.error) : null,
  by: str(r.created_by),
  at: new Date(str(r.done_at || r.created_at)).toISOString(),
});
// من غير الحاجات الداخلية (المفتاح والحساب الجديد بالتفصيل) - without the internal fields (the key and target details)
const publicChange = (r: ChangeRow): PayChange => {
  const c: Partial<ChangeRow> = { ...r };
  delete c.toKind;
  delete c.toId;
  delete c.toMode;
  delete c.key;
  return c as PayChange;
};

// تغييرات فواتير (للتقرير اليومي وتطبيق المناديب) - changes of many invoices (for the daily report and the rep app)
export async function changesOfInvoices(invoices: string[]): Promise<Map<string, ChangeRow[]>> {
  const out = new Map<string, ChangeRow[]>();
  if (!invoices.length || !paymentChangesAvailable()) return out;
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM ${CHANGES_TABLE} WHERE invoice = ANY($1::text[]) ORDER BY id`, [invoices])) as Record<string, unknown>[];
  const list = rows.map(toChange);
  // 🔎 التحويل الداخلي اتلغى / اتمسح في ERPNext = التغيير مبيتطبقش - the Internal Transfer gone in ERPNext = not applied
  const pes = list.filter((c) => c.status === "done" && c.pe).map((c) => c.pe as string);
  if (pes.length) {
    const { docStates, isGone } = await import("./erp-alive");
    const states = await docStates("Payment Entry", pes);
    for (const c of list) if (c.status === "done" && c.pe && isGone(states.get(c.pe))) Object.assign(c, { status: "failed", error: "🚫 اتلغت في ERPNext" });
  }
  for (const r of list) out.set(r.invoice, [...(out.get(r.invoice) ?? []), r]);
  return out;
}

// تطبيق التغييرات اللي اتعملت على سطور دفع (حساب جديد للجزء اللي اتنقل). أي شكل سطر فيه id ومبلغ وحساب
// Apply the done changes to payment lines (a new account for the moved part). Any line shape with an id, amount and account
export function applyChanges<T extends { id: string; amount: number; account: string | null; mode?: string | null }>(
  lines: T[],
  changes: ChangeRow[] | undefined,
  make: (base: T, c: ChangeRow) => T
): T[] {
  if (!changes?.length) return lines;
  const out = lines.map((l) => ({ ...l }));
  for (const c of changes) {
    if (c.status !== "done") continue;
    const src = out.find((l) => l.id === c.source);
    if (!src) continue;
    src.amount = r2(src.amount - c.amount);
    out.push(make({ ...src, id: `chg-${c.id}`, amount: c.amount, account: c.toAccount, mode: c.toMode ?? src.mode }, c));
  }
  return out.filter((l) => Math.abs(l.amount) > 0.004);
}

// ===== الحسابات - the accounts =====
type Labeler = (account: string | null, mode: string | null) => { kind: PayKind; method: string; target: string | null; numbers: string[] };
async function labeler(): Promise<{ label: Labeler; boxes: Map<string, string>; main: string | null }> {
  const [setup, { main, reps }] = await Promise.all([paymentSetup(), treasuryAccounts()]);
  const boxes = new Map(reps.filter((r) => r.account).map((r) => [r.account as string, `خزنة ${r.repName}`]));
  const label: Labeler = (account, mode) => {
    const number = walletNumberOf(setup, account);
    const w = number ? dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) : undefined;
    // ⏳ في «تحت التأكيد» لسه (الإدارة ما أكدتش) - still in the holding account (not confirmed yet)
    const wait = account && walletOfHolding(account) ? " ⏳ تحت التأكيد" : "";
    if (w?.kind === "bank") return { kind: "instapay", method: METHOD_LABEL.instapay, target: `${w.label}${wait}`, numbers: [] };
    if (w?.kind === "cash") return { kind: "vodafone", method: METHOD_LABEL.vodafone, target: `${w.label}${wait}`, numbers: walletPhones(w.accountNumber) };
    if (w) return { kind: "other", method: w.label, target: null, numbers: [] };
    if (account && boxes.has(account)) return { kind: "cash", method: METHOD_LABEL.cash, target: boxes.get(account)!, numbers: [] };
    if (account && account === main.account) return { kind: "cash", method: METHOD_LABEL.cash, target: "الخزينة الرئيسية", numbers: [] };
    return { kind: "other", method: mode || "دفعة", target: null, numbers: [] };
  };
  return { label, boxes, main: main.account };
}
export const lineText = (l: { method: string; target: string | null }) => (l.target ? `${l.method} — ${l.target}` : l.method);

// الطرق اللي ممكن نغيّر ليها (حساب المندوب النقدي + محافظ فودافون كاش + انستاباي) - the methods a payment can move to
async function targetOptions(rep: RepConfig): Promise<PayTargetOption[]> {
  const t = await payTargets(rep);
  const out: PayTargetOption[] = [];
  if (t.cash.account && !t.cash.problem) out.push({ kind: "cash", id: "cash", label: `${METHOD_LABEL.cash} — ${t.cash.label}`, numbers: [], account: t.cash.account });
  for (const w of t.vodafone) {
    const locked = lockOn(w.opensOn);
    if (w.account && (!w.problem || w.problem === locked)) out.push({ kind: "vodafone", id: w.id, label: `${METHOD_LABEL.vodafone} — ${w.label}`, numbers: w.numbers ?? [], account: w.account, ...(locked ? { locked } : {}) });
  }
  for (const w of t.instapay) if (w.account && !w.problem) out.push({ kind: "instapay", id: w.id, label: `${METHOD_LABEL.instapay} — ${w.label}`, numbers: [], account: w.account });
  return out;
}

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// ===== القراية - reading =====
export async function invoicePayments(name: string, opts: { rep?: RepConfig } = {}): Promise<InvoicePayments> {
  if (!/^[A-Za-z0-9-]{3,80}$/.test(name)) throw new RepError("رقم الفاتورة غلط");
  let doc: Record<string, unknown>;
  try {
    doc = (await erpGet<{ data: Record<string, unknown> }>(`/api/resource/Sales Invoice/${encodeURIComponent(name)}`)).data;
  } catch (e) {
    if (/HTTP (404|403)/.test(e instanceof Error ? e.message : "")) throw new RepError("الفاتورة مش موجودة", 404);
    throw e;
  }
  const whs = new Set(((doc.items as Record<string, unknown>[] | undefined) ?? []).map((i) => str(i.warehouse)));
  const rep = repOfWarehouses(whs);
  // تطبيق المناديب: فواتيره هو بس - the rep app: only his own invoices
  if (opts.rep && rep?.id !== opts.rep.id) throw new RepError("الفاتورة دي مش بتاعتك", 404);
  const PER = "`tabPayment Entry Reference`";
  const [pes, lab, transfer, changesMap, targets, editsMap] = await Promise.all([
    list<{ name: string; posting_date: string; creation: string; mode_of_payment: string | null; paid_to: string | null; amount: number }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["Payment Entry Reference", "reference_name", "=", name]],
      fields: ["name", "posting_date", "creation", "mode_of_payment", "paid_to", `sum(${PER}.allocated_amount) as amount`],
      group_by: "`tabPayment Entry`.name",
      order_by: "creation asc",
    }),
    labeler(),
    transferByInvoice(name).catch(() => null),
    changesOfInvoices([name]).catch(() => new Map<string, ChangeRow[]>()),
    rep ? targetOptions(rep).catch(() => []) : Promise.resolve([]),
    editsOfInvoices([name]).catch(() => new Map<string, EditRow[]>()),
  ]);
  const adj = (await adjustments([name], editsMap).catch(() => new Map())).get(name);
  const changes = changesMap.get(name) ?? [];
  const transferPes = new Set((transfer?.payments ?? []).map((p) => p.name));
  type Raw = { id: string; amount: number; account: string | null; mode: string | null; date: string; time: string; pe: string | null; viaTransfer: boolean; changed: PayLine["changed"] };
  const raw: Raw[] = pes.map((p) => ({
    id: p.name,
    amount: r2(num(p.amount)),
    account: p.paid_to,
    mode: p.mode_of_payment,
    date: str(p.posting_date).slice(0, 10),
    time: str(p.creation).slice(11, 16),
    pe: p.name,
    viaTransfer: transferPes.has(p.name),
    changed: null,
  }));
  // فاتورة POS (دفعات جوه الفاتورة نفسها) - a POS invoice (payments inside the invoice itself)
  if (Number(doc.is_pos) === 1)
    ((doc.payments as Record<string, unknown>[] | undefined) ?? []).forEach((p, i) => {
      if (num(p.amount) > 0)
        raw.push({ id: `pos-${i}`, amount: r2(num(p.amount)), account: str(p.account) || null, mode: str(p.mode_of_payment) || null, date: str(doc.posting_date), time: str(doc.creation).slice(11, 16), pe: null, viaTransfer: false, changed: null });
    });
  // تصحيح (fix-<PE>): النقدي اللي اتسجل في الخزينة الرئيسية بالغلط واتنقل لخزنة المندوب - a correction moved it to the rep's box
  const fixes = raw.some((r) => r.pe)
    ? await list<{ reference_no: string; paid_to: string; posting_date: string; creation: string; paid_amount: number }>({
        doctype: "Payment Entry",
        filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "in", raw.filter((r) => r.pe).map((r) => `fix-${r.pe}`)]],
        fields: ["reference_no", "paid_to", "posting_date", "creation", "paid_amount"],
      }).catch(() => [])
    : [];
  for (const f of fixes) {
    const line = raw.find((r) => `fix-${r.pe}` === f.reference_no);
    if (!line || Math.abs(num(f.paid_amount) - line.amount) > 0.004) continue;
    const was = lab.label(line.account, line.mode);
    line.account = f.paid_to;
    line.changed = { at: new Date(`${str(f.creation).replace(" ", "T")}+02:00`).toISOString(), from: `${lineText(was)} (تصحيح)` };
  }
  const applied0 = applyChanges(raw, changes, (base, c) => ({ ...base, pe: c.pe, date: c.at.slice(0, 10), time: new Date(c.at).toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit" }), viaTransfer: false, changed: { at: c.at, from: c.fromLabel } }));
  // مدفوع ← آجل (قيد): السطر بيقل - paid → credit (a JE): the line shrinks
  const applied = applyToCredit(applied0, adj);
  // 📥 دفعة محفظة اتأكدت: فلوسها في المحفظة مش في «تحت التأكيد» - a confirmed wallet payment: its money is in the wallet, not in holding
  if (applied.some((l) => l.pe && walletOfHolding(l.account))) {
    const now = await (await import("./wallet-receipts")).confirmedAccounts(applied);
    for (const l of applied) if (l.pe && now.has(l.pe)) l.account = now.get(l.pe)!;
  }
  // نقدي في خزنة مندوب: اتصفّت (تحويل للخزينة الرئيسية) من يوم الدفعة؟ - rep cash: settled to the main treasury since the payment?
  const boxLines = applied.filter((l) => l.account && lab.boxes.has(l.account));
  const settledSince = new Map<string, string>();
  for (const box of Array.from(new Set(boxLines.map((l) => l.account as string)))) {
    const last = await list<{ posting_date: string }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "=", box], ["paid_to", "=", lab.main ?? ""]],
      fields: ["posting_date"],
      order_by: "posting_date desc, creation desc",
      limit_page_length: 1,
    }).catch(() => []);
    if (last[0]) settledSince.set(box, str(last[0].posting_date).slice(0, 10));
  }
  const cancelled = Number(doc.docstatus) === 2;
  const lines: PayLine[] = applied.map((l) => {
    const m = lab.label(l.account, l.mode);
    const settled = !!(l.account && settledSince.has(l.account) && settledSince.get(l.account)! >= l.date);
    return {
      id: l.id,
      kind: m.kind,
      method: m.method,
      target: m.target,
      numbers: m.numbers,
      account: l.account,
      accountLabel: shortAcc(l.account),
      amount: l.amount,
      date: l.date,
      time: l.time,
      pe: l.pe,
      peUrl: l.pe ? erpDocUrl("Payment Entry", l.pe) : null,
      viaTransfer: l.viaTransfer,
      changed: l.changed,
      settled,
      changeable: !cancelled && !!rep && m.kind !== "other" && !!l.account && l.amount > 0 && !l.id.startsWith("pos-"),
    };
  });
  const origTotal = r2(num(doc.rounded_total) || num(doc.grand_total));
  const total = totalAfter(origTotal, adj);
  const outstanding = r2(num(doc.outstanding_amount));
  const remaining = remainingAfter(outstanding, adj);
  const t = transfer && transfer.status !== "void" && transfer.status !== "rejected" ? transfer : null;
  const left = t ? r2(transferLeft(t)) : 0;
  // الأصناف (متجمعة بالكود) واللي اترجع منها - the items (by code) and what was returned
  const items: InvoiceItemLine[] = [];
  for (const it of (doc.items as Record<string, unknown>[] | undefined) ?? []) {
    const code = lineKeyOf(it.item_code, it.uom); // 🏪 الكيس والباكت من نفس الصنف سطرين - a bag and a packet of one item are two lines
    const row = items.find((x) => x.code === code && Math.abs(x.rate - num(it.rate)) < 0.001);
    if (row) row.qty = round6(row.qty + num(it.qty)); // ⚖️ الوزن لحد الجرام - weights down to the gram
    else items.push({ code, name: `${str(it.item_name) || code}${unitOfKey(code) ? ` (${UNIT_LABEL[unitOfKey(code)!]})` : ""}`, qty: round6(num(it.qty)), returned: 0, rate: r2(num(it.rate)), uom: str(it.uom) });
  }
  for (const ri of adj?.returnItems ?? []) {
    let left_ = ri.qty;
    for (const row of items.filter((x) => x.code === lineKeyOf(ri.code, ri.uom))) {
      const take = Math.min(left_, row.qty - row.returned);
      row.returned = round6(row.returned + take);
      left_ -= take;
    }
  }
  const isReturn = Number(doc.is_return) === 1;
  const isPos = Number(doc.is_pos) === 1;
  const date = str(doc.posting_date).slice(0, 10);
  const until = editUntil(date);
  const today = erpToday();
  const editable = cancelled
    ? { ok: false, reason: "الفاتورة ملغية", until: null }
    : isReturn
      ? { ok: false, reason: "ده مرتجع", until: null }
      : isPos
        ? { ok: false, reason: "فاتورة POS — اتعدّل من ERPNext", until: null }
        : !rep
          ? { ok: false, reason: "الفاتورة مش من عربية مندوب ولا من المصنع", until: null }
          : opts.rep && today > until
            ? { ok: false, reason: `التعديل من التطبيق لحد ${until.split("-").reverse().join("/")} بس — اطلب من الإدارة`, until }
            : { ok: true, reason: null, until: opts.rep ? until : null };
  return {
    invoice: name,
    date,
    customer: str(doc.customer_name) || str(doc.customer),
    customerId: str(doc.customer),
    isReturn,
    cancelled,
    total,
    discount: r2(num(doc.discount_amount) + (adj?.returnsDiscount ?? 0) + (adj?.discountDelta ?? 0)),
    discountPercent: r2(num(doc.additional_discount_percentage)),
    paid: r2(lines.reduce((s, l) => s + l.amount, 0)),
    outstanding,
    rep: rep ? { id: rep.id, name: rep.name, factory: isFactory(rep) } : null,
    lines,
    transfer: t ? { status: t.status, expected: r2(t.expected), received: r2(t.received), left, method: t.expectedMethod } : null,
    credit: r2(Math.max(0, remaining - Math.min(left, Math.max(0, remaining)))),
    changes: changes.map(publicChange).reverse(),
    targets,
    main: { account: lab.main, label: "الخزينة الرئيسية" },
    original: { total: origTotal, discount: r2(num(doc.discount_amount)) },
    subtotal: r2(items.reduce((s, i) => s + (i.qty - i.returned) * i.rate, 0)),
    remaining,
    customerCredit: r2(Math.max(0, -remaining)),
    items,
    returns: (adj?.returnNames ?? []).map((n: string) => ({ name: n, url: erpDocUrl("Sales Invoice", n) })),
    edits: (editsMap.get(name) ?? []).map(publicEdit).reverse(),
    edited: !!adj?.edited || changes.some((c) => c.status === "done"),
    isAddon: !!addonOriginalOf(doc.remarks),
    editable,
  };
}

// ===== ✏️ التغيير - the change =====
const KEY = /^[A-Za-z0-9-]{8,80}$/;
async function changeByKey(key: string): Promise<ChangeRow | null> {
  const sql = await db();
  const rows = (await sql.query(`SELECT * FROM ${CHANGES_TABLE} WHERE key = $1`, [key])) as Record<string, unknown>[];
  return rows[0] ? toChange(rows[0]) : null;
}

// التحويل لصف متسجل (posting). مفيش رد = يفضل posting والإعادة بتدوّر بالمفتاح - post a recorded row; no answer = stays posting
async function run(row: ChangeRow, allowed: string[]): Promise<PayChange> {
  const sql = await db();
  try {
    // 📅 بتاريخ يوم الفاتورة (نفس الشهر) - on the invoice's day (same month)
    const { correctionDay, invoiceDates } = await import("./correction-days");
    const day = correctionDay((await invoiceDates([row.invoice])).get(row.invoice));
    const pe = await postTransfer({
      date: day,
      key: `paychg-${String(row.id).padStart(6, "0")}`,
      from: row.fromAccount,
      to: row.toAccount,
      mode: row.toMode ?? dashboardConfig.sales.repApp.modeOfPayment,
      amount: row.amount,
      remarks: `تغيير طريقة دفع فاتورة ${row.invoice}: ${row.fromLabel} -> ${row.toLabel}${row.by ? ` (${row.by})` : ""}`,
      allowed,
    });
    const rows = (await sql.query(`UPDATE ${CHANGES_TABLE} SET status = 'done', pe = $2, error = NULL, done_at = now(), locked_until = NULL WHERE id = $1 RETURNING *`, [row.id, pe])) as Record<string, unknown>[];
    return publicChange(toChange(rows[0]));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
    await sql.query(`UPDATE ${CHANGES_TABLE} SET status = $2, error = $3, locked_until = NULL WHERE id = $1`, [row.id, unknown ? "posting" : "failed", message.slice(0, 500)]);
    throw new RepError(unknown ? "ERPNext مردش — اضغط تأكيد تاني (مش هيتعمل مرتين)" : `التحويل ما اتعملش: ${message}`, unknown ? 503 : 502);
  }
}

// الحسابات اللي التحويل مسموح بينها: الخزينة الرئيسية + خزن المناديب + محافظ فودافون كاش + انستاباي
// The accounts a change may move between: the main treasury + the reps' boxes + Vodafone Cash wallets + InstaPay
export async function allowedAccounts(): Promise<string[]> {
  // 🔒 من غير الخزينة الرئيسية: خزن المناديب + «تحت التأكيد» + المحافظ نفسها (فلوس قديمة دخلت المحفظة على طول)
  // Without the main treasury: the reps' boxes + the holding accounts + the wallets themselves (older money went straight in)
  const [{ reps }, t, setup] = await Promise.all([treasuryAccounts(), payTargets(FACTORY), paymentSetup()]);
  const wallets = dashboardConfig.wallets.accounts.filter((a) => a.kind !== "fawry").map((a) => setup.accounts.get(a.accountNumber) ?? null);
  return Array.from(new Set([...reps.map((r) => r.account), ...t.vodafone.map((w) => w.account), ...t.instapay.map((w) => w.account), ...wallets].filter((a): a is string => !!a)));
}

export type ChangeRequest = { invoice?: unknown; line?: unknown; amount?: unknown; to?: unknown; target?: unknown; source?: unknown; key?: unknown };
// المعاينة والتنفيذ بنفس الحساب (preview = اللي هيتسجل بالظبط) - the preview and the run share one computation
export async function planChange(body: ChangeRequest, opts: { rep?: RepConfig } = {}): Promise<{ data: InvoicePayments; line: PayLine; amount: number; from: { account: string; label: string }; to: PayTargetOption; remarks: string }> {
  const invoice = str(body.invoice);
  const data = await invoicePayments(invoice, opts);
  if (opts.rep && !data.editable.ok) throw new RepError(data.editable.reason ?? "مينفعش تعدّل الفاتورة دي", 403);
  if (data.cancelled) throw new RepError("الفاتورة ملغية");
  if (data.isReturn) throw new RepError("ده مرتجع — مفيش تغيير طريقة دفع");
  if (body.to === "credit") throw new RepError("مدفوع ← آجل: ده محتاج يتعمل من ERPNext");
  const line = data.lines.find((l) => l.id === str(body.line));
  if (!line) throw new RepError("سطر الدفع ده مش موجود (يمكن اتغير) — افتح الفاتورة تاني", 409);
  if (!line.changeable || !line.account) throw new RepError("السطر ده مينفعش يتغير من هنا");
  const amount = r2(num(body.amount));
  if (!(amount > 0)) throw new RepError("اكتب مبلغ أكبر من صفر");
  if (amount > line.amount + 0.004) throw new RepError(`المبلغ أكبر من سطر الدفع (${line.amount.toLocaleString("en-US")} ج.م)`);
  const to = data.targets.find((t) => t.kind === body.to && t.id === str(body.target));
  if (!to) throw new RepError(body.to === "vodafone" ? "اختار المحفظة" : "اختار الطريقة الجديدة");
  if (to.locked) throw new RepError(`${to.label}: ${to.locked}`);
  // الفلوس فين دلوقتي: نفس الحساب، إلا لو نقدي المندوب اتصفّى (الخزينة الرئيسية افتراضي) - where the money is now
  let from = { account: line.account, label: line.target ?? line.accountLabel };
  // المندوب: النقدي اللي اتصفّى خلاص مبقاش معاه - the rep: settled cash is no longer with him
  if (opts.rep && line.settled) throw new RepError("النقدي ده اتصفّى للخزينة الرئيسية خلاص — التغيير من الإدارة", 409);
  if (line.settled) {
    if (body.source !== "line" && body.source !== "main") throw new RepError("نقدية المندوب اتصفّت للخزينة الرئيسية بعد الدفعة دي — اختار الفلوس هتتسحب منين", 409);
    if (body.source === "main") {
      if (!data.main.account) throw new RepError("حساب الخزينة الرئيسية مش متظبط");
      from = { account: data.main.account, label: data.main.label };
    }
  }
  if (from.account === to.account) throw new RepError("الفلوس في الحساب ده أصلاً — اختار طريقة تانية");
  // 🔒 نقدي مندوب (أو المصنع) عمره ما يدخل الخزينة الرئيسية على طول - a rep's (or the factory's) cash never goes straight into the main treasury
  if (to.account === data.main.account) throw new RepError("🔒 نقدي المندوب مينفعش يدخل الخزينة الرئيسية — خزنته بس");
  const oldLabel = lineText(line);
  return { data, line, amount, from, to, remarks: `تغيير طريقة دفع فاتورة ${invoice}: ${oldLabel} -> ${to.label}` };
}

export async function changePayment(body: ChangeRequest, by: string, opts: { rep?: RepConfig } = {}): Promise<{ change: PayChange; payments: InvoicePayments }> {
  const key = str(body.key);
  if (!KEY.test(key)) throw new RepError("مفتاح غلط — افتح الفاتورة تاني");
  const sql = await db();
  const allowed = await allowedAccounts();
  // نفس المفتاح = نفس التغيير (ضغطتين / إعادة) - the same key = the same change (double click / retry)
  const existing = await changeByKey(key);
  if (existing) {
    if (existing.status === "failed") throw new RepError(`التحويل ده ما اتعملش: ${existing.error ?? ""}`, 409);
    if (existing.status === "done") return { change: publicChange(existing), payments: await invoicePayments(existing.invoice, opts) };
    // posting من محاولة مردتش: نكمّلها لو محدش شغال عليها دلوقتي - posting from an unanswered try: finish it if nobody is on it now
    const claimed = (await sql.query(
      `UPDATE ${CHANGES_TABLE} SET locked_until = now() + interval '60 seconds' WHERE id = $1 AND status = 'posting' AND (locked_until IS NULL OR locked_until < now()) RETURNING *`,
      [existing.id]
    )) as Record<string, unknown>[];
    if (!claimed[0]) throw new RepError("بيتسجل دلوقتي — استنى ثواني وافتح الفاتورة تاني", 409);
    return { change: await run(toChange(claimed[0]), allowed), payments: await invoicePayments(existing.invoice, opts) };
  }
  const plan = await planChange(body, opts);
  // الـ Mode of Payment بتاع الحساب الجديد - the new account's Mode of Payment
  const [ft, { reps }] = await Promise.all([payTargets(FACTORY), treasuryAccounts()]);
  const modeOf =
    [ft.cash, ...ft.vodafone, ...ft.instapay].find((x) => x.account === plan.to.account)?.mode ??
    reps.find((r) => r.account === plan.to.account)?.mode ??
    dashboardConfig.sales.repApp.modeOfPayment;
  const fromLabel = lineText(plan.line) + (plan.from.account !== plan.line.account ? ` (من ${plan.from.label})` : "");
  let rows: Record<string, unknown>[];
  try {
    rows = (await sql.query(
      `INSERT INTO ${CHANGES_TABLE} (key, invoice, source, amount, from_label, to_label, from_account, to_account, to_kind, to_id, to_mode, created_by, locked_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() + interval '60 seconds') ON CONFLICT (key) DO NOTHING RETURNING *`,
      [key, plan.data.invoice, plan.line.id, plan.amount, fromLabel, plan.to.label, plan.from.account, plan.to.account, plan.to.kind, plan.to.id, modeOf, by]
    )) as Record<string, unknown>[];
  } catch (e) {
    if (/_one_posting/.test(e instanceof Error ? e.message : "")) throw new RepError("فيه تغيير على الفاتورة دي لسه بيتسجل — استنى ثانية وافتحها تاني", 409);
    throw e;
  }
  if (!rows[0]) return changePayment(body, by, opts); // ضغطة تانية سبقت - a second click won the insert
  const change = await run(toChange(rows[0]), allowed);
  return { change, payments: await invoicePayments(plan.data.invoice, opts) };
}
