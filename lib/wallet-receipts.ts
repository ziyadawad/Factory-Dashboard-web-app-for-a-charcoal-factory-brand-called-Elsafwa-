// 📥 فودافون كاش / انستاباي اللي المناديب استلموه: بيدخل «تحت التأكيد - <المحفظة>» الأول، والإدارة (users.treasurers بس)
// بتأكد كل دفعة (أو "تأكيد الكل") = Payment Entry جديد Internal Transfer من «تحت التأكيد» للمحفظة، مفتاحه wconf-<الدفعة>
// (مرة واحدة بس لكل دفعة، حتى لو اتضغط مرتين). مين أكد وإمتى في Neon (wallet_confirmations)، والحقيقة من ERPNext
// Vodafone Cash / InstaPay received by reps goes into «تحت التأكيد - <wallet>» first; the office (users.treasurers only)
// confirms each receipt (or "confirm all") = a NEW Internal Transfer holding → wallet, key wconf-<receipt> (once per
// receipt, even on a double click). Who / when in Neon (wallet_confirmations); the truth from ERPNext
import { isNeonError, neon, NeonQueryFunction, queueWrite, softWrite } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { basketDatabaseUrl } from "./customer-store";
import { cairoDateOf, cairoTimeOf } from "./cairo-day";
import { erpDocUrl, erpOutcomeUnknown, erpPost, ErpUnavailableError } from "./erp";
import { RepError, paymentSetup } from "./rep-sales";
import { postTransfer } from "./rep-treasury";
import { holdingAccounts, holdingOf, walletConfig, walletOfHolding } from "./wallet-holding";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export interface WalletReceipt {
  pe: string;
  peUrl: string;
  wallet: string; // رقم المحفظة - the wallet number
  walletLabel: string;
  rep: { id: string; name: string } | null;
  customer: string;
  amount: number;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm (القاهرة) - Cairo
  sender: string | null; // رقم المحوّل / رقم العملية اللي المندوب كتبه - the sender / reference the rep typed
  invoice: string | null;
  collection: string | null; // COL-…
  confirmed: { by: string; at: string; pe: string; peUrl: string } | null;
}
export interface WalletReceiptsDay {
  wallet: { number: string; label: string; holding: string | null };
  date: string;
  reps: { id: string; name: string; count: number; amount: number; pending: number; pendingAmount: number }[];
  receipts: WalletReceipt[];
  pending: { count: number; amount: number }; // كل اللي لسه ما اتأكدش (أي يوم) - everything not confirmed yet (any day)
  canConfirm: boolean;
}

// ===== Neon =====
let sqlClient: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!sqlClient) sqlClient = neon(url);
  const sql = sqlClient;
  ready ??= (async () => {
    await sql.query(`CREATE TABLE IF NOT EXISTS wallet_confirmations (
      pe text PRIMARY KEY,
      wallet text NOT NULL,
      holding text NOT NULL,
      amount numeric NOT NULL,
      status text NOT NULL DEFAULT 'posting',
      transfer_pe text,
      error text,
      confirmed_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      done_at timestamptz
    )`);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return sql;
}

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

type PeRow = { name: string; posting_date: string; creation: string; party_name: string | null; paid_amount: number; paid_to: string; reference_no: string | null; remarks: string | null; amended_from: string | null; inv: string | null };
const PER = "`tabPayment Entry Reference`";

// الدفعات اللي دخلت «تحت التأكيد» (كل الأيام أو فترة) - the receipts that went into the holding accounts (all days or a range)
async function holdingReceipts(accounts: string[], from?: string, to?: string): Promise<PeRow[]> {
  if (!accounts.length) return [];
  const rows = await list<PeRow>({
    doctype: "Payment Entry",
    filters: [
      ["docstatus", "=", 1],
      ["payment_type", "=", "Receive"],
      ["paid_to", "in", accounts],
      ...(from ? [["posting_date", ">=", from]] : []),
      ...(to ? [["posting_date", "<=", to]] : []),
    ],
    fields: ["name", "posting_date", "creation", "party_name", "paid_amount", "paid_to", "reference_no", "remarks", "amended_from", `${PER}.reference_name as inv`],
    order_by: "creation asc",
  });
  // سطر لكل فاتورة متوزع عليها: دفعة واحدة بس - one row per allocated invoice: keep one per payment
  const seen = new Map<string, PeRow>();
  for (const r of rows) if (!seen.has(r.name)) seen.set(r.name, r);
  return withChanges(Array.from(seen.values()), accounts, from, to);
}

// ✏️ تغيير طريقة الدفع (paychg-…) بينقل الفلوس من «تحت التأكيد» لمحفظة تانية أو لخزنة: الدفعة بتقل / تختفي من المحفظة القديمة
// وبتبان على الجديدة بمستند التغيير (وبيتأكد هو)، زي تقرير اليوم بالظبط. A method change (paychg-…) moves the money out of the
// holding account to another wallet or a box: the receipt shrinks / leaves the old wallet and shows under the new one by the
// change document (that is what gets confirmed), exactly like the daily report
const baseOf = (name: string) => name.replace(/^(.+-\d{4}-\d+)-\d+$/, "$1");
async function withChanges(rows: PeRow[], accounts: string[], from?: string, to?: string): Promise<PeRow[]> {
  type Move = { name: string; posting_date: string; creation: string; paid_amount: number; paid_from: string; paid_to: string; reference_no: string; remarks: string | null };
  const moves = (
    await list<Move>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "like", "paychg-%"], ...(from ? [["posting_date", ">=", from]] : [])],
      fields: ["name", "posting_date", "creation", "paid_amount", "paid_from", "paid_to", "reference_no", "remarks"],
      order_by: "creation asc",
    })
  ).filter((m) => accounts.includes(m.paid_from) || accounts.includes(m.paid_to));
  if (!moves.length) return rows;
  const out = rows.map((r) => ({ ...r }));
  const invOf = (m: Move) => /فاتورة (\S+?):/.exec(str(m.remarks))?.[1] ?? null;
  const colOf = (m: Move) => /تحصيل (COL-\d+)/.exec(str(m.remarks))?.[1] ?? null;
  // العميل لما الدفعة الأصلية مش في «تحت التأكيد» (نقدي بقى محفظة) - the customer when the original wasn't in holding (cash → wallet)
  const [invs, cols] = await Promise.all([
    list<{ name: string; customer_name: string }>({ doctype: "Sales Invoice", filters: [["name", "in", moves.map(invOf).filter(Boolean)]], fields: ["name", "customer_name"] }).catch(() => []),
    list<{ reference_no: string; party_name: string }>({ doctype: "Payment Entry", filters: [["docstatus", "=", 1], ["payment_type", "=", "Receive"], ["reference_no", "in", moves.map(colOf).filter(Boolean)]], fields: ["reference_no", "party_name"] }).catch(() => []),
  ]);
  for (const m of moves) {
    const inv = invOf(m);
    const col = colOf(m);
    const amount = r2(num(m.paid_amount));
    const mine = out.filter((r) => r.paid_to === m.paid_from && num(r.paid_amount) >= amount - 0.009 && (col ? str(r.reference_no) === col : !!inv && !!r.inv && baseOf(r.inv) === baseOf(inv)));
    const src = mine.find((r) => Math.abs(num(r.paid_amount) - amount) < 0.01) ?? mine[0];
    if (src && accounts.includes(m.paid_from)) src.paid_amount = r2(num(src.paid_amount) - amount);
    if (!accounts.includes(m.paid_to)) continue;
    out.push({
      name: m.name,
      posting_date: m.posting_date,
      creation: m.creation,
      party_name: src?.party_name ?? invs.find((i) => i.name === inv)?.customer_name ?? cols.find((c) => c.reference_no === col)?.party_name ?? null,
      paid_amount: amount,
      paid_to: m.paid_to,
      reference_no: col ?? src?.reference_no ?? null,
      remarks: m.remarks,
      amended_from: null,
      inv: src?.inv ?? inv,
    });
  }
  return out.filter((r) => num(r.paid_amount) > 0.009 && (!to || str(r.posting_date).slice(0, 10) <= to));
}

// التأكيدات المعتمدة في ERPNext (wconf-<الدفعة>). 🔗 الدفعة اللي اتأكدت وبعدها اتعدلت (إلغاء + amend = رقم ‎-1 / -2) فلوسها دخلت
// المحفظة خلاص: التأكيد على أي رقم قديم ليها بيتحسب ليها، وإلا كانت بتبان «مش متأكدة» وممكن تتأكد مرتين
// The submitted confirmations in ERPNext (wconf-<receipt>). A receipt confirmed and then amended (cancel + amend = -1 / -2) already
// reached the wallet: a confirmation of any earlier number counts for it, else it showed as unconfirmed and could be confirmed twice
export async function confirmationsOf(pes: string[]): Promise<Map<string, { pe: string; creation: string }>> {
  const out = new Map<string, { pe: string; creation: string }>();
  if (!pes.length) return out;
  const lineage = (name: string): string[] => {
    const m = /^(.+-\d{4}-\d+)-(\d+)$/.exec(name);
    if (!m) return [name];
    return [...Array.from({ length: Math.min(Number(m[2]), 30) }, (_, i) => `${m[1]}-${Number(m[2]) - i}`), m[1]];
  };
  const names = Array.from(new Set(pes.flatMap(lineage)));
  const found = new Map<string, { pe: string; creation: string }>();
  for (let i = 0; i < names.length; i += 200) {
    const rows = await list<{ name: string; reference_no: string; creation: string }>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["reference_no", "in", names.slice(i, i + 200).map((p) => `wconf-${p}`)]],
      fields: ["name", "reference_no", "creation"],
    });
    for (const r of rows) found.set(r.reference_no.slice(6), { pe: r.name, creation: r.creation });
  }
  for (const pe of pes) {
    const hit = lineage(pe).map((n) => found.get(n)).find(Boolean);
    if (hit) out.set(pe, hit);
  }
  return out;
}

// 💰 الفلوس فين دلوقتي: دفعة في «تحت التأكيد» اتأكدت = في المحفظة نفسها (أي تعديل بعدها يطلع منها، مش من «تحت التأكيد» الفاضي)
// Where the money is now: a confirmed holding receipt = in the wallet itself (a later edit takes it from there, not from the
// emptied holding account)
export async function confirmedAccounts(lines: { pe: string | null | undefined; account: string | null | undefined }[]): Promise<Map<string, string>> {
  const held = lines.filter((l): l is { pe: string; account: string } => !!l.pe && !!l.account && !!walletOfHolding(l.account));
  const out = new Map<string, string>();
  if (!held.length) return out;
  const conf = await confirmationsOf(held.map((l) => l.pe));
  if (!conf.size) return out;
  const { accounts } = await paymentSetup();
  for (const l of held) {
    const to = conf.has(l.pe) ? accounts.get(walletOfHolding(l.account)!) : null;
    if (to) out.set(l.pe, to);
  }
  return out;
}

// المندوب: من مخزن الفاتورة، أو من سجل التحصيل - the rep: from the invoice's warehouse, or from the collections log
async function repsOf(rows: PeRow[]): Promise<Map<string, { id: string; name: string }>> {
  const out = new Map<string, { id: string; name: string }>();
  const invoices = Array.from(new Set(rows.map((r) => r.inv).filter((x): x is string => !!x)));
  const byWarehouse = new Map(dashboardConfig.sales.reps.map((r) => [r.warehouse, { id: r.id, name: r.name }]));
  const invRep = new Map<string, { id: string; name: string }>();
  for (let i = 0; i < invoices.length; i += 200) {
    const items = await list<{ name: string; warehouse: string }>({
      doctype: "Sales Invoice",
      filters: [["name", "in", invoices.slice(i, i + 200)]],
      fields: ["name", "`tabSales Invoice Item`.warehouse as warehouse"],
    }).catch(() => []);
    for (const it of items) if (!invRep.has(it.name) && byWarehouse.has(it.warehouse)) invRep.set(it.name, byWarehouse.get(it.warehouse)!);
  }
  const sql = await db().catch(() => null);
  const colRep = new Map<string, { id: string; name: string }>();
  if (sql) {
    const cols = (await sql.query(`SELECT rep_id, parts FROM rep_collections WHERE status <> 'cancelled'`).catch(() => [])) as { rep_id: string; parts: { pe?: string | null }[] }[];
    for (const c of cols) {
      const rep = dashboardConfig.sales.reps.find((r) => r.id === c.rep_id);
      if (!rep) continue;
      for (const p of c.parts ?? []) if (p.pe) colRep.set(p.pe, { id: rep.id, name: rep.name });
    }
  }
  // آخر حل: اسم المندوب في ملاحظات الدفعة - last resort: the rep's name in the payment's remarks
  const byRemarks = (remarks: string | null) => {
    const rep = dashboardConfig.sales.reps.find((x) => (remarks ?? "").includes(x.name));
    return rep ? { id: rep.id, name: rep.name } : undefined;
  };
  for (const r of rows) {
    const rep = colRep.get(r.name) ?? (r.inv ? invRep.get(r.inv) : undefined) ?? byRemarks(r.remarks);
    if (rep) out.set(r.name, rep);
  }
  return out;
}

async function whoConfirmed(pes: string[]): Promise<Map<string, { by: string; at: string }>> {
  const out = new Map<string, { by: string; at: string }>();
  const sql = await db().catch(() => null);
  if (!sql || !pes.length) return out;
  const rows = (await sql.query(`SELECT pe, confirmed_by, done_at, created_at FROM wallet_confirmations WHERE pe = ANY($1::text[]) AND status = 'done'`, [pes])) as Record<string, unknown>[];
  for (const r of rows) out.set(str(r.pe), { by: str(r.confirmed_by), at: new Date(String(r.done_at ?? r.created_at)).toISOString() });
  return out;
}

// وقت الدفعة الأصلية للـ amend (تصحيح الخزنة) - the original receipt's time for an amend (the treasury fix)
async function originalTimes(rows: PeRow[]): Promise<Map<string, string>> {
  const olds = Array.from(new Set(rows.map((r) => r.amended_from).filter((x): x is string => !!x)));
  if (!olds.length) return new Map();
  const found = await list<{ name: string; creation: string }>({ doctype: "Payment Entry", filters: [["name", "in", olds]], fields: ["name", "creation"] }).catch(() => []);
  return new Map(found.map((f) => [f.name, f.creation]));
}

async function toReceipts(rows: PeRow[]): Promise<WalletReceipt[]> {
  const [reps, conf, who, orig] = await Promise.all([repsOf(rows), confirmationsOf(rows.map((r) => r.name)), whoConfirmed(rows.map((r) => r.name)), originalTimes(rows)]);
  return rows.map((r) => {
    const wallet = walletOfHolding(r.paid_to) ?? "";
    const ref = str(r.reference_no);
    const collection = /^COL-\d+$/.test(ref) ? ref : /COL-\d+/.exec(str(r.remarks))?.[0] ?? null;
    const sender = ref && ref !== r.inv && ref !== collection && !/^edit-\d+$/.test(ref) && !/^تحصيل$/.test(ref) && !/^ACC-SINV-/.test(ref) ? ref : null;
    const c = conf.get(r.name);
    const w = who.get(r.name);
    const created = (r.amended_from && orig.get(r.amended_from)) || r.creation;
    const at = new Date(`${str(created).replace(" ", "T").slice(0, 19)}+02:00`);
    return {
      pe: r.name,
      peUrl: erpDocUrl("Payment Entry", r.name),
      wallet,
      walletLabel: walletConfig(wallet)?.label ?? wallet,
      rep: reps.get(r.name) ?? null,
      customer: str(r.party_name),
      amount: r2(num(r.paid_amount)),
      date: str(r.posting_date).slice(0, 10),
      time: Number.isNaN(at.getTime()) ? str(created).slice(11, 16) : cairoTimeOf(at),
      sender,
      invoice: r.inv ?? null,
      collection,
      confirmed: c ? { by: w?.by ?? "ERPNext", at: w?.at ?? new Date(`${str(c.creation).replace(" ", "T").slice(0, 19)}+02:00`).toISOString(), pe: c.pe, peUrl: erpDocUrl("Payment Entry", c.pe) } : null,
    };
  });
}

// 🔍 لمراجعة الإكسل: العميل والمندوب ومبلغ كل دفعة (حتى الملغية: التأكيد بيشاور على رقمها القديم) - for the Excel review: the
// customer, rep and amount of each payment (cancelled ones too: a confirmation may point at an old number)
export async function paymentsInfo(names: string[]): Promise<Map<string, { customer: string; rep: string | null; amount: number }>> {
  const rows = new Map<string, PeRow>();
  for (let i = 0; i < names.length; i += 60)
    for (const r of await list<PeRow>({
      doctype: "Payment Entry",
      filters: [["name", "in", names.slice(i, i + 60)]],
      fields: ["name", "posting_date", "creation", "party_name", "paid_amount", "paid_to", "reference_no", "remarks", "amended_from", `${PER}.reference_name as inv`],
    }))
      if (!rows.has(r.name)) rows.set(r.name, r);
  const all = Array.from(rows.values());
  const reps = await repsOf(all);
  return new Map(all.map((r) => [r.name, { customer: str(r.party_name), rep: reps.get(r.name)?.name ?? null, amount: r2(num(r.paid_amount)) }]));
}
// المستني التأكيد في محفظة (كل الأيام) - a wallet's receipts still waiting (all days)
export async function waitingReceipts(walletNumber: string): Promise<WalletReceipt[]> {
  const holding = holdingOf(walletNumber);
  if (!holding) return [];
  const rows = await holdingReceipts([holding]);
  const conf = await confirmationsOf(rows.map((r) => r.name));
  return toReceipts(rows.filter((r) => !conf.has(r.name)));
}

// 🔢 لسه ما اتأكدش لكل محفظة (كل الأيام) - not confirmed yet, per wallet (all days)
export async function pendingByWallet(): Promise<Record<string, { count: number; amount: number }>> {
  const rows = await holdingReceipts(holdingAccounts());
  const conf = await confirmationsOf(rows.map((r) => r.name));
  const out: Record<string, { count: number; amount: number }> = {};
  for (const r of rows) {
    if (conf.has(r.name)) continue;
    const w = walletOfHolding(r.paid_to);
    if (!w) continue;
    const cur = (out[w] ??= { count: 0, amount: 0 });
    cur.count++;
    cur.amount = r2(cur.amount + num(r.paid_amount));
  }
  return out;
}

// 📥 محفظة × يوم: المناديب بمجاميعهم والدفعات - one wallet × one day: the reps with totals and the receipts
export async function walletReceiptsDay(walletNumber: string, date: string, canConfirm: boolean): Promise<WalletReceiptsDay> {
  const cfg = walletConfig(walletNumber);
  if (!cfg) throw new RepError("المحفظة مش موجودة", 404);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RepError("التاريخ غلط");
  const holding = holdingOf(walletNumber);
  const [day, all] = await Promise.all([holding ? holdingReceipts([holding], date, date) : Promise.resolve([]), holding ? holdingReceipts([holding]) : Promise.resolve([])]);
  const receipts = await toReceipts(day);
  const conf = await confirmationsOf(all.map((r) => r.name));
  const open = all.filter((r) => !conf.has(r.name));
  const reps = dashboardConfig.sales.reps.map((rep) => {
    const mine = receipts.filter((r) => r.rep?.id === rep.id);
    const wait = mine.filter((r) => !r.confirmed);
    return { id: rep.id, name: rep.name, count: mine.length, amount: r2(mine.reduce((s, r) => s + r.amount, 0)), pending: wait.length, pendingAmount: r2(wait.reduce((s, r) => s + r.amount, 0)) };
  });
  return {
    wallet: { number: walletNumber, label: cfg.label, holding },
    date,
    reps,
    receipts,
    pending: { count: open.length, amount: r2(open.reduce((s, r) => s + num(r.paid_amount), 0)) },
    canConfirm,
  };
}

// 💰 دفعات محافظ مندوب في فترة (لكل محفظة: مستني / اتأكد) - a rep's wallet receipts in a range (per wallet: pending / confirmed)
export async function repWalletReceipts(repId: string, from: string, to: string): Promise<WalletReceipt[]> {
  const rows = await holdingReceipts(holdingAccounts(), from, to);
  return (await toReceipts(rows)).filter((r) => r.rep?.id === repId);
}

// ✅ التأكيد (أي حد عنده صفحة الخزن والمحافظ): لكل دفعة تحويل داخلي من «تحت التأكيد» للمحفظة، مرة واحدة بس
// Confirming (anyone with the wallets page): per receipt an Internal Transfer holding → wallet, once only
export async function confirmWalletReceipts(pesRaw: unknown, by: string): Promise<{ done: { pe: string; transfer: string }[]; failed: { pe: string; error: string }[] }> {
  // الصلاحية (صفحة الخزن والمحافظ) بيفحصها الـ route + الـ middleware - the permission is checked by the route + middleware
  if (!by) throw new RepError("🔒 التأكيد من الدخول الرئيسي بس", 403);
  const pes = Array.isArray(pesRaw) ? Array.from(new Set(pesRaw.filter((p): p is string => typeof p === "string" && /^[A-Za-z0-9-]{4,60}$/.test(p)))).slice(0, 200) : [];
  if (!pes.length) throw new RepError("مفيش دفعات");
  // 🧯 Neon سجل بس: لو واقف التأكيد بيتعمل في ERPNext (المفتاح wconf-<الدفعة> بيمنع التكرار) والسجل بيستنى في الطابور
  // Neon is only the log: when it's down the confirmation goes to ERPNext (the wconf-<PE> key prevents doubles) and the log is queued
  const sql = await db().catch((e) => {
    if (isNeonError(e)) return null;
    throw e;
  });
  const url = basketDatabaseUrl();
  const soft = async (text: string, params: unknown[], label: string) => {
    if (sql) await softWrite(sql, text, params, label);
    else if (url) await queueWrite(url, text, params, label);
  };
  // نفس صفوف الشاشة بالظبط (بعد تغيير الطريقة)، ونفس فحص "اتأكدت قبل كده" - exactly the screen's rows (after method changes) and its
  // "already confirmed" rule
  const rows = await holdingReceipts(holdingAccounts());
  const before = await confirmationsOf(pes);
  const { accounts, modes } = await paymentSetup();
  const done: { pe: string; transfer: string }[] = [];
  const failed: { pe: string; error: string }[] = [];
  for (const pe of pes) {
    const r = rows.find((x) => x.name === pe);
    const wallet = r ? walletOfHolding(r.paid_to) : null;
    const walletAccount = wallet ? accounts.get(wallet) ?? null : null;
    const already = before.get(pe);
    if (already) {
      done.push({ pe, transfer: already.pe });
      continue;
    }
    if (!r || !wallet || !walletAccount) {
      failed.push({ pe, error: "الدفعة دي مش في «تحت التأكيد» (أو اتلغت)" });
      continue;
    }
    const amount = r2(num(r.paid_amount));
    const label = walletConfig(wallet)?.label ?? wallet;
    await soft(
      `INSERT INTO wallet_confirmations (pe, wallet, holding, amount, status, confirmed_by) VALUES ($1, $2, $3, $4, 'posting', $5)
       ON CONFLICT (pe) DO UPDATE SET confirmed_by = CASE WHEN wallet_confirmations.status = 'done' THEN wallet_confirmations.confirmed_by ELSE EXCLUDED.confirmed_by END`,
      [pe, wallet, r.paid_to, amount, by],
      `wallet confirm ${pe}`
    );
    try {
      const transfer = await postTransfer({
        key: `wconf-${pe}`,
        from: r.paid_to,
        to: walletAccount,
        mode: modes.find((m) => m.default_account === walletAccount)?.name ?? label,
        amount,
        remarks: `📥 تأكيد ${label}: ${str(r.party_name)} ${amount} ج.م (${pe}) — ${by}`,
        allowed: [r.paid_to, walletAccount],
      });
      await soft(`UPDATE wallet_confirmations SET status = 'done', transfer_pe = $2, error = NULL, done_at = COALESCE(done_at, now()) WHERE pe = $1`, [pe, transfer], `wallet confirm ${pe} done`);
      done.push({ pe, transfer });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const unknown = erpOutcomeUnknown(error) || error instanceof ErpUnavailableError;
      await soft(`UPDATE wallet_confirmations SET status = $2, error = $3 WHERE pe = $1 AND status <> 'done'`, [pe, unknown ? "posting" : "failed", message.slice(0, 500)], `wallet confirm ${pe} failed`).catch(() => undefined);
      failed.push({ pe, error: unknown ? "ERPNext مردش — جرب تاني (مش هيتعمل مرتين)" : message });
    }
  }
  return { done, failed };
}

export const walletReceiptDate = () => cairoDateOf();
