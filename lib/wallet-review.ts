// 🔍 مراجعة محفظة مع الإكسل: حركات ERPNext (قراية بس) قصاد شيتات الإكسل. الملف بيتقري في الذاكرة ومبيتخزنش؛ في Neon بس النتيجة
// الصغيرة والشيتات المختارة واللي اتعمله تجاهل
// Reviewing a wallet against its Excel: ERPNext movements (read only) versus the workbook's sheets. The file is read in memory and
// never stored; Neon keeps only the small result, the chosen sheets and the ignored lines
import { dashboardConfig } from "@/config/dashboard.config";
import { addDays, cairoToday, isDay } from "./cairo-day";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpPost } from "./erp";
import { neon } from "./neon-db";
import { holdingOf, walletConfig } from "./wallet-holding";
import { matchLines, plain, WINDOW_DAYS } from "./wallet-review-match";
import type { ReviewResult, ReviewState, SheetInfo, SystemLine, Totals } from "./wallet-review-types";
import { parseWorkbook, type ParsedSheet } from "./wallet-review-xlsx";
import { paymentsInfo, waitingReceipts } from "./wallet-receipts";

export class ReviewError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const clean = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const MAX_FILE = 4_000_000; // حد Vercel للطلب - Vercel's request limit
const MAX_DAYS = 400;

async function list<T>(doctype: string, filters: unknown[], fields: string[], more: Record<string, unknown> = {}): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, ...more });
  return message ?? [];
}
async function byNames<T>(doctype: string, names: string[], fields: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 60) out.push(...(await list<T>(doctype, [["name", "in", names.slice(i, i + 60)]], fields)));
  return out;
}

export function reviewWallet(raw: unknown): { number: string; label: string } {
  const cfg = walletConfig(typeof raw === "string" ? raw : null);
  if (!cfg) throw new ReviewError("المحفظة مش موجودة", 404);
  return { number: cfg.accountNumber, label: cfg.label };
}

// ===== Neon =====
const TABLE = "wallet_reviews";
async function db(text: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) throw new ReviewError("مفيش قاعدة بيانات", 503);
  const sql = neon(url);
  await sql.query(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (wallet text PRIMARY KEY, sheets jsonb NOT NULL DEFAULT '[]'::jsonb, result jsonb, ignored jsonb NOT NULL DEFAULT '{}'::jsonb, updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
    []
  );
  return (await sql.query(text, params)) as Record<string, unknown>[];
}
export async function reviewState(wallet: string): Promise<ReviewState> {
  const [row] = await db(`SELECT sheets, result, ignored FROM ${TABLE} WHERE wallet = $1`, [wallet]);
  return { sheets: (row?.sheets as string[]) ?? [], result: (row?.result as ReviewResult) ?? null, ignored: (row?.ignored as ReviewState["ignored"]) ?? {} };
}
export async function saveReview(result: ReviewResult): Promise<void> {
  await db(
    `INSERT INTO ${TABLE} (wallet, sheets, result, updated_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)
     ON CONFLICT (wallet) DO UPDATE SET sheets = EXCLUDED.sheets, result = EXCLUDED.result, updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING wallet`,
    [result.wallet, JSON.stringify(result.sheets.map((s) => s.name)), JSON.stringify(result), result.by]
  );
}
// تجاهل / رجّعه: علامة على السطر بس، ومبتغيرش الفرق - ignore / undo: only a mark on the line; the difference stays as it is
export async function setIgnored(wallet: string, keyRaw: unknown, on: boolean, by: string): Promise<{ state: ReviewState; line: string }> {
  const state = await reviewState(wallet);
  const line = [...(state.result?.excelOnly ?? []), ...(state.result?.systemOnly ?? [])].find((l) => l.key === keyRaw);
  if (!line) throw new ReviewError("السطر ده مش في آخر مراجعة", 404);
  await db(
    on
      ? `UPDATE ${TABLE} SET ignored = ignored || jsonb_build_object($2::text, $3::jsonb) WHERE wallet = $1 RETURNING wallet`
      : `UPDATE ${TABLE} SET ignored = ignored - $2::text WHERE wallet = $1 AND $3::jsonb IS NOT NULL RETURNING wallet`,
    [wallet, line.key, JSON.stringify({ by, at: new Date().toISOString() })]
  );
  return { state: await reviewState(wallet), line: `${line.date} · ${line.amount.toLocaleString("en-US")} · ${line.text}` };
}

// ===== ملف الإكسل - the workbook =====
export async function readWorkbook(file: unknown): Promise<{ name: string; sheets: ParsedSheet[] }> {
  if (!(file instanceof Blob)) throw new ReviewError("ارفع ملف الإكسل");
  const name = str((file as File).name).slice(0, 120) || "ملف";
  if (file.size > MAX_FILE) throw new ReviewError("الملف أكبر من 4 ميجا");
  let sheets: ParsedSheet[];
  try {
    sheets = await parseWorkbook(await file.arrayBuffer(), cairoToday());
  } catch {
    throw new ReviewError("مش قادر أقرا الملف — لازم يكون ‎.xlsx");
  }
  if (!sheets.length) throw new ReviewError("مفيش ولا شيت فيه أعمدة «وارد / منصرف / التاريخ»");
  return { name, sheets };
}
export const sheetInfo = ({ name, lines, from, to, closing }: ParsedSheet): SheetInfo => ({ name, lines, from, to, closing });

function excelTotals(sheets: ParsedSheet[], from: string, to: string): Totals {
  const t: Totals = { opening: 0, in: 0, out: 0, closing: 0 };
  for (const s of sheets) {
    t.opening += s.opening;
    for (const l of s.list) {
      if (l.date < from) t.opening += l.dir === "in" ? l.amount : -l.amount;
      else if (l.date <= to) t[l.dir] += l.amount;
    }
  }
  return { opening: r2(t.opening), in: r2(t.in), out: r2(t.out), closing: r2(t.opening + t.in - t.out) };
}

// ===== حركات المحفظة من ERPNext - the wallet's movements from ERPNext =====
type Gl = { posting_date: string; creation: string; voucher_type: string; voucher_no: string; debit: number; credit: number; against: string | null; remarks: string | null };
type Pe = { name: string; payment_type: string; party_name: string | null; reference_no: string | null; remarks: string | null; paid_from: string; paid_to: string };
const short = (a: string) => a.replace(/ - AC$/, "").replace(/^\d+ - /, "");

async function accountOf(number: string): Promise<string> {
  const [row] = await list<{ name: string }>("Account", [["account_number", "=", number]], ["name"]);
  if (!row) throw new ReviewError("المحفظة دي مش مربوطة بحساب في ERPNext", 404);
  return row.name;
}
async function balanceTo(account: string, op: "<" | "<=", day: string): Promise<number> {
  const [row] = await list<{ d: number; c: number }>("GL Entry", [["account", "=", account], ["posting_date", op, day], ["is_cancelled", "=", 0]], ["sum(debit) as d", "sum(credit) as c"]);
  return r2(num(row?.d) - num(row?.c));
}

async function systemLines(account: string, from: string, to: string): Promise<SystemLine[]> {
  const gl = await list<Gl>("GL Entry", [["account", "=", account], ["posting_date", ">=", from], ["posting_date", "<=", to], ["is_cancelled", "=", 0]], ["posting_date", "creation", "voucher_type", "voucher_no", "debit", "credit", "against", "remarks"], { order_by: "posting_date asc, creation asc" });
  const of = (type: string) => Array.from(new Set(gl.filter((g) => g.voucher_type === type).map((g) => g.voucher_no)));
  const [pes, claims, loans] = await Promise.all([
    byNames<Pe>("Payment Entry", of("Payment Entry"), ["name", "payment_type", "party_name", "reference_no", "remarks", "paid_from", "paid_to"]),
    byNames<{ name: string; type: string; note: string }>("Expense Claim", of("Expense Claim"), ["name", "`tabExpense Claim Detail`.expense_type as type", "`tabExpense Claim Detail`.description as note"]).catch(() => []),
    byNames<{ name: string; applicant: string }>("Loan Disbursement", of("Loan Disbursement"), ["name", "applicant"]).catch(() => []),
  ]);
  const peOf = new Map(pes.map((p) => [p.name, p]));
  const confirms = (p: Pe | undefined) => (p?.payment_type === "Internal Transfer" && /^wconf-/.test(str(p.reference_no)) ? str(p.reference_no).slice(6) : null);
  const info = await paymentsInfo(Array.from(new Set(pes.flatMap((p) => confirms(p) ?? (p.payment_type === "Receive" ? p.name : [])))));
  const people = new Map((await byNames<{ name: string; employee_name: string }>("Employee", Array.from(new Set(loans.map((l) => l.applicant))), ["name", "employee_name"]).catch(() => [])).map((e) => [e.name, e.employee_name]));

  const seenReceipt = new Map<string, number>(); // دفعة ← اللي اتأكد منها - receipt → confirmed so far
  const rows = new Map<string, { g: Gl; net: number }>();
  for (const g of gl) {
    const id = `${g.voucher_type}|${g.voucher_no}|${g.posting_date}`;
    const had = rows.get(id);
    if (had) had.net += num(g.debit) - num(g.credit);
    else rows.set(id, { g, net: num(g.debit) - num(g.credit) });
  }
  const out: SystemLine[] = [];
  for (const { g, net } of Array.from(rows.values())) {
    if (Math.abs(net) < 0.005) continue; // دخل وخرج في نفس المستند - in and out in one document
    const line: SystemLine = {
      key: `s:${g.voucher_no}|${g.posting_date}`,
      voucher: g.voucher_no,
      url: erpDocUrl(g.voucher_type, g.voucher_no),
      date: str(g.posting_date).slice(0, 10),
      dir: net > 0 ? "in" : "out",
      amount: r2(Math.abs(net)),
      text: "",
      rep: null,
    };
    const pe = peOf.get(g.voucher_no);
    const receipt = confirms(pe);
    if (receipt) {
      const r = info.get(receipt);
      line.text = r?.customer || /: (.+?) [\d.]+ ج\.م/.exec(str(pe?.remarks))?.[1] || receipt;
      line.rep = r?.rep ?? null;
      const before = seenReceipt.get(receipt) ?? 0;
      seenReceipt.set(receipt, before + line.amount);
      if (r && before > 0 && before + line.amount > r.amount + 0.009) {
        line.spare = true;
        line.hint = `تأكيد زيادة لنفس الدفعة ${receipt} (الدفعة ${r.amount.toLocaleString("en-US")} بس، واتأكدت قبله)`;
      }
    } else if (pe) {
      line.text = str(pe.party_name) || (pe.payment_type === "Internal Transfer" ? `تحويل ${line.dir === "in" ? "من" : "إلى"} ${short(line.dir === "in" ? pe.paid_from : pe.paid_to)}` : clean(str(pe.remarks)).slice(0, 80));
      line.rep = info.get(pe.name)?.rep ?? null;
    } else if (g.voucher_type === "Expense Claim") {
      line.text = Array.from(new Set(claims.filter((c) => c.name === g.voucher_no).map((c) => clean(str(c.note)) || str(c.type)))).join(" + ").slice(0, 140) || "مصروف";
    } else if (g.voucher_type === "Loan Disbursement") {
      const who = loans.find((l) => l.name === g.voucher_no)?.applicant;
      line.text = `سلفة ${(who && people.get(who)) ?? ""}`.trim();
    } else {
      line.text = [short(str(g.against)), clean(str(g.remarks).replace(/^Note:\s*/, ""))].filter(Boolean).join(" — ").slice(0, 140);
    }
    out.push(line);
  }
  return out;
}

// ===== المراجعة - the review =====
export async function runReview(input: { wallet: unknown; file: unknown; sheets: unknown; from: unknown; to: unknown; by: string }): Promise<ReviewResult> {
  const wallet = reviewWallet(input.wallet);
  if (!isDay(input.from) || !isDay(input.to) || input.from > input.to || input.to > addDays(input.from, MAX_DAYS)) throw new ReviewError("الفترة غلط");
  const { from, to } = input as { from: string; to: string };
  const { name: file, sheets: all } = await readWorkbook(input.file);
  const wanted = Array.isArray(input.sheets) ? input.sheets : [];
  const sheets = all.filter((s) => wanted.includes(s.name));
  if (!sheets.length) throw new ReviewError("اختار شيت واحد على الأقل للمحفظة دي");

  const account = await accountOf(wallet.number);
  const holding = holdingOf(wallet.number);
  const lo = addDays(from, -WINDOW_DAYS);
  const hi = addDays(to, WINDOW_DAYS);
  const [opening, lines, waiting, holdingBalance] = await Promise.all([
    balanceTo(account, "<", from),
    systemLines(account, lo, hi),
    waitingReceipts(wallet.number),
    holding ? balanceTo(holding, "<=", to) : 0,
  ]);
  const pending = waiting.filter((w) => w.date >= from && w.date <= to);
  const system: SystemLine[] = [
    ...lines,
    ...pending.map((w): SystemLine => ({ key: `s:${w.pe}|${w.date}`, voucher: w.pe, url: w.peUrl, date: w.date, dir: "in", amount: w.amount, text: w.customer, rep: w.rep?.name ?? null, pending: true })),
  ];
  const excel = sheets.flatMap((s) => s.list).filter((l) => l.date >= lo && l.date <= hi);
  const found = matchLines(excel, system, dashboardConfig.sales.reps.map((r) => r.name), from, to);
  // 👯 نفس اليوم والمبلغ والبيان مرتين: غالبًا متسجل مرتين - same day, amount and note twice: probably entered twice
  for (const s of found.systemOnly) {
    if (s.hint) continue;
    const twin = system.find((x) => x.voucher !== s.voucher && x.dir === s.dir && x.date === s.date && x.amount === s.amount && plain(x.text) === plain(s.text));
    if (twin) s.hint = `زي ${twin.voucher} بالظبط (نفس اليوم والمبلغ والبيان) — غالبًا متسجل مرتين`;
  }
  const inPeriod = system.filter((s) => s.date >= from && s.date <= to);
  const sum = (dir: "in" | "out") => r2(inPeriod.filter((s) => s.dir === dir).reduce((t, s) => t + s.amount, 0));
  const sys: Totals = { opening, in: sum("in"), out: sum("out"), closing: 0 };
  sys.closing = r2(sys.opening + sys.in - sys.out);
  const xl = excelTotals(sheets, from, to);
  const waitingTotal = r2(waiting.filter((w) => w.date <= to).reduce((t, w) => t + w.amount, 0));
  return {
    wallet: wallet.number,
    label: wallet.label,
    account,
    erp: erpDocUrl("x", "x").replace(/\/app\/.*$/, ""),
    file,
    sheets: sheets.map((s) => ({ name: s.name, closing: s.closing })),
    from,
    to,
    at: new Date().toISOString(),
    by: input.by,
    excel: xl,
    system: sys,
    diff: r2(xl.closing - sys.closing),
    pending: { count: pending.length, amount: r2(pending.reduce((t, w) => t + w.amount, 0)) },
    holding: holding ? { account: holding, balance: holdingBalance, extra: r2(holdingBalance - waitingTotal) } : null,
    ...found,
    warnings: sheets.flatMap((s) => s.warnings),
  };
}
