// صدقات الخزنة اللي بتتسجل لوحدها (Server Scripts في ERPNext) + الصدقات المتسجلة مرتين — قراية بس
// Treasury charity recorded automatically by ERPNext Server Scripts + charity recorded twice — read-only
// نفس قواعد السكربتات بالظبط (reports/erpnext-scripts/charity-auto.md) - the exact same rules as the scripts
import { dashboardConfig } from "@/config/dashboard.config";
import { erpDocUrl, erpGet, erpPost } from "./erp";
import { BoxMatch, matchBox, normalizeArabic } from "./charity-match";
import { CharityDuplicatePair, CharitySource, UnfundedCharity } from "./types";
import { noCache } from "./no-cache";

// ===== الصندوق من كلام المستند: lib/charity-match.ts - the box from the voucher text =====

// توحيد الكلام لكلمات الاستبعاد (من غير مسافة قبل الرقم) - normalized text for the exclude keywords
function fundText(text: unknown): string {
  return normalizeArabic(text).replace(/\s+/g, " ").trim().replace(/ (?=\d)/g, "");
}

// ===== مش صدقة للصناديق (charity.excludeKeywords) - not charity for the funds =====

// الكلام من غير "ال" / "لل" / "بال" في أول الكلمة ومن غير مسافات - the text without a leading article and without spaces
const bare = (word: string) => word.replace(/^(?:وال|بال|فال|كال|لل|ال)(?=\S{2,})/, "");
const squash = (text: string) => fundText(text).split(" ").map(bare).join("");

// كل كلمة استبعاد: الكلمات الطويلة (4 حروف أو أكتر) لازم كلها تكون موجودة - each keyword: its long words must all appear
const EXCLUDE = (dashboardConfig.erp.charity.excludeKeywords ?? []).map((k) => {
  const words = fundText(k).split(" ").map(bare).filter(Boolean);
  const long = words.filter((w) => w.length >= 4);
  return { keyword: k, parts: long.length ? long : words };
}).filter((k) => k.parts.length > 0);

// الكلمة اللي خلت الكلام ده مش صدقة (أو null) - the keyword that makes this text not charity (or null)
export function excludedBy(...texts: unknown[]): string | null {
  if (EXCLUDE.length === 0) return null;
  const t = squash(texts.map(plain).join(" "));
  if (!t) return null;
  return EXCLUDE.find((k) => k.parts.every((p) => t.includes(p)))?.keyword ?? null;
}

// السطور اللي اتشالت بتتكتب في اللوج مرة واحدة - excluded rows are logged once each
const loggedExcluded = new Set<string>();
function logExcluded(kind: string, id: string, date: string, amount: number, keyword: string, text: string) {
  const key = `${kind}|${id}`;
  if (loggedExcluded.has(key)) return;
  loggedExcluded.add(key);
  console.log(`[charity] excluded (${keyword}): ${kind} ${id} · ${date} · ${amount} · ${text.slice(0, 120)}`);
}

// ===== Charity Transaction: الحقول المخصوصة (source_voucher أو custom_source_voucher) =====

type SourceFields = { type: string | null; voucher: string | null };
let sourceFieldsCache: { at: number; value: SourceFields } | null = null;

// أسامي الحقلين في ERPNext (لو اتعملوا) - the two custom fields' real names, if they exist (10 min cache)
async function sourceFields(): Promise<SourceFields> {
  if (sourceFieldsCache && Date.now() - sourceFieldsCache.at < 10 * 60_000) return sourceFieldsCache.value;
  const { doctype } = dashboardConfig.erp.charity;
  let names = new Set<string>();
  try {
    const meta = await erpGet<{ docs: { fields: { fieldname: string }[] }[] }>("/api/method/frappe.desk.form.load.getdoctype", { doctype });
    names = new Set(meta.docs[0].fields.map((f) => f.fieldname));
  } catch (error) {
    console.error("[erp] charity meta failed:", error instanceof Error ? error.message : error);
  }
  const pick = (base: string) => (names.has(base) ? base : names.has(`custom_${base}`) ? `custom_${base}` : null);
  const value = { type: pick("source_voucher_type"), voucher: pick("source_voucher") };
  sourceFieldsCache = { at: Date.now(), value };
  return value;
}

export type CharityRaw = {
  name: string | number;
  fund: string | null;
  txn_type: string | null;
  amount: number | null;
  txn_date: string | null;
  beneficiary: string | null;
  details: string | null;
  owner: string | null;
  creation: string;
  source_voucher_type: string | null;
  source_voucher: string | null;
  // سطر صدقات من Expense Claim (مش سجل Charity Transaction) - an Expense Claim charity row (not a Charity Transaction)
  claim?: ClaimCharity;
  // مستند خزنة / كاش كلامه فيه اسم الصندوق (مش سجل Charity Transaction) - a cash voucher naming the box
  voucher?: VoucherCharity;
};

// من إمتى مستندات الكاش بتتحسب في كل صندوق: تاريخ الرصيد الافتتاحي بتاعه (اللي قبله جواه)، أو vouchersSince
// From when cash vouchers count in each box: its opening-balance date (earlier ones are inside it), else vouchersSince
export function voucherStartByFund(records: Pick<CharityRaw, "fund" | "txn_type" | "txn_date">[]): Map<string, string> {
  const { funds, vouchersSince } = dashboardConfig.erp.charity;
  const start = new Map(funds.map((f) => [f, vouchersSince]));
  const opened = new Set<string>();
  for (const r of records) {
    const fund = (r.fund ?? "").trim();
    const date = String(r.txn_date ?? "").slice(0, 10);
    if ((r.txn_type ?? "").trim() !== "رصيد افتتاحي" || !date || !start.has(fund)) continue;
    // أقدم رصيد افتتاحي للصندوق - the box's earliest opening balance
    if (!opened.has(fund) || date < String(start.get(fund))) start.set(fund, date);
    opened.add(fund);
  }
  return start;
}

// كل عمليات الصدقات بمستند الخزنة بتاعها (لو فيه) + سطور صدقات مصروفات الموظفين اللي ليها صندوق
// Every charity operation with its treasury voucher (if any) + the funded Expense Claim charity rows
export async function loadCharityRaw(order: "asc" | "desc"): Promise<CharityRaw[]> {
  const { doctype, expenseClaimSince } = dashboardConfig.erp.charity;
  const src = await sourceFields();
  const fields = ["name", "fund", "txn_type", "amount", "txn_date", "beneficiary", "details", "owner", "creation"];
  if (src.type) fields.push(`${src.type} as source_voucher_type`);
  if (src.voucher) fields.push(`${src.voucher} as source_voucher`);
  const [{ message }, claims, vouchers] = await Promise.all([
    erpPost<{ message: CharityRaw[] }>("/api/method/frappe.client.get_list", {
      doctype,
      fields,
      order_by: `txn_date ${order}, creation ${order}`,
      limit_page_length: 0,
    }),
    claimCharity(),
    voucherCharity(VOUCHER_SCAN_FROM()),
  ]);
  const records = message
    .map((r) => ({ ...r, source_voucher_type: r.source_voucher_type ?? null, source_voucher: r.source_voucher ?? null }))
    .filter((r) => {
      // مش صدقة للصناديق (charity.excludeKeywords) - not charity for the funds
      const keyword = excludedBy(r.details, r.beneficiary);
      if (keyword) logExcluded("Charity Transaction", String(r.name), String(r.txn_date ?? ""), Number(r.amount) || 0, keyword, plain(r.details) || plain(r.beneficiary));
      return !keyword;
    });
  // السكربت عمل سجل للمصروف ده خلاص (نفس المستند والمبلغ) = نفس العملية، مش بنعدها تاني
  // A Server Script already made a record for this claim (same voucher and amount) = the same operation, not added again
  const fromScript = new Set(records.filter((r) => r.source_voucher).map((r) => `${String(r.source_voucher).trim()}|${cents(r.amount)}`));
  const extra = claims
    .filter((c) => c.fund && c.date >= expenseClaimSince && !fromScript.has(`${c.claim}|${cents(c.amount)}`))
    .map(claimRow);
  // مستندات الكاش اللي فيها اسم صندوق واحد (من تاريخ الرصيد الافتتاحي بتاعه)، ومش متسجلة من سكربت
  // Cash vouchers naming exactly one box (from its opening-balance date), not already recorded by a Server Script
  const start = voucherStartByFund(records);
  const scripted = new Set(records.map((r) => String(r.source_voucher ?? "").trim()).filter(Boolean));
  const fromVouchers = vouchers
    .filter((v) => v.fund && start.has(v.fund) && v.date >= String(start.get(v.fund)))
    .filter((v) => !scripted.has(v.voucherNo) && !(v.amendedFrom && scripted.has(v.amendedFrom)))
    .map(voucherRow);
  const sign = order === "asc" ? 1 : -1;
  return [...records, ...extra, ...fromVouchers].sort(
    (a, b) => sign * (String(a.txn_date).localeCompare(String(b.txn_date)) || String(a.creation).localeCompare(String(b.creation)))
  );
}

// ===== صدقات مصروفات الموظفين (Expense Claim، جدول expenses) - Expense Claim charity rows =====

export type ClaimCharity = {
  id: string; // "HR-EXP-2026-00803-1 #7"
  claim: string;
  row: number;
  employee: string;
  employeeName: string;
  date: string;
  amount: number;
  text: string;
  funds: string[];
  fund: string | null;
  status: BoxMatch["status"];
  isCharity: boolean; // نوع المصروف صدقات - the expense type is a charity type
  creation: string;
  owner: string;
};

const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);

type ClaimRowRaw = {
  name: string; employee: string | null; employee_name: string | null; posting_date: string | null; owner: string | null; creation: string;
  row_idx: number; expense_date: string | null; description: string | null; amount: number | null; sanctioned_amount: number | null;
  expense_type: string | null;
};

// كاش دقيقة، ولو فشل آخر نتيجة نجحت (ولو مفيش بيرمي) - 1 min cache; on failure the last good result (else throws)
let claimCache: { at: number; value: ClaimCharity[] } | null = null;
let claimInFlight: Promise<ClaimCharity[]> | null = null;
export async function claimCharity(): Promise<ClaimCharity[]> {
  const { expenseClaimTypes, vouchersSince } = dashboardConfig.erp.charity;
  if (claimCache && !noCache(claimCache.at) && Date.now() - claimCache.at < 60_000) return claimCache.value;
  if (claimInFlight) return claimInFlight;
  const child = "`tabExpense Claim Detail`";
  claimInFlight = (async () => {
    try {
      // المعتمد بس (docstatus 1): الملغي (2) مش بيتحسب، والمعدّل (-1) هو اللي معتمد - submitted only (an amendment replaces
      // its cancelled original, so they are never both counted)
      const fields = [
        "name", "employee", "employee_name", "posting_date", "owner", "creation",
        `${child}.idx as row_idx`, `${child}.expense_date as expense_date`, `${child}.description as description`,
        `${child}.amount as amount`, `${child}.sanctioned_amount as sanctioned_amount`, `${child}.expense_type as expense_type`,
      ];
      const get = async (filters: unknown[]) =>
        (await erpPost<{ message: ClaimRowRaw[] }>("/api/method/frappe.client.get_list", { doctype: "Expense Claim", filters, fields, limit_page_length: 0 })).message;
      // 1) سطور أنواع الصدقات (من الأول) 2) سطور الأنواع التانية من vouchersSince (بتتحسب لو فيها اسم صندوق بس)
      // 1) charity-type rows (all time) 2) other rows since vouchersSince (count only when they name a box)
      const [charityRows, otherRows] = await Promise.all([
        expenseClaimTypes.length ? get([["docstatus", "=", 1], ["Expense Claim Detail", "expense_type", "in", expenseClaimTypes]]) : Promise.resolve([]),
        get([
          ["docstatus", "=", 1], ["posting_date", ">=", vouchersSince],
          ...(expenseClaimTypes.length ? [["Expense Claim Detail", "expense_type", "not in", expenseClaimTypes]] : []),
        ]),
      ]);
      const value = [...charityRows, ...otherRows]
        .map((r): ClaimCharity => {
          const text = plain(r.description);
          const isCharity = expenseClaimTypes.includes(str(r.expense_type));
          const match = matchBox([text], isCharity);
          return {
            id: `${r.name} #${r.row_idx}`,
            claim: r.name,
            row: Number(r.row_idx) || 0,
            employee: str(r.employee),
            employeeName: plain(r.employee_name) || str(r.employee),
            date: str(r.expense_date || r.posting_date).slice(0, 10),
            amount: round(Number(r.sanctioned_amount) || Number(r.amount) || 0),
            text,
            funds: match.funds,
            fund: match.fund,
            status: match.status,
            isCharity,
            creation: str(r.creation),
            owner: str(r.owner),
          };
        })
        // سطر مش من نوع صدقات ومفيهوش اسم صندوق = مش صدقة - a non-charity row naming no box is not charity
        .filter((c) => c.amount > 0 && c.date && (c.isCharity || c.status !== "none"))
        .filter((c) => {
          // مش صدقة للصناديق (charity.excludeKeywords) - not charity for the funds
          const keyword = excludedBy(c.text);
          if (keyword) logExcluded("Expense Claim", c.id, c.date, c.amount, keyword, c.text);
          return !keyword;
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.claim.localeCompare(b.claim) || a.row - b.row);
      claimCache = { at: Date.now(), value };
      return value;
    } catch (error) {
      console.error("[erp] expense claim charity failed:", error instanceof Error ? error.message : error);
      if (claimCache) return claimCache.value;
      throw error;
    }
  })();
  try {
    return await claimInFlight;
  } finally {
    claimInFlight = null;
  }
}

function claimSource(c: ClaimCharity): CharitySource {
  return { type: "Expense Claim", name: c.claim, url: erpDocUrl("Expense Claim", c.claim), label: `مصروف موظف ${c.claim} · ${c.employeeName}` };
}

// سطر مصروف موظف كعملية صرف في صندوقه - an Expense Claim row as a صرف in its fund
function claimRow(c: ClaimCharity): CharityRaw {
  return {
    name: c.id,
    fund: c.fund,
    txn_type: "صرف",
    amount: c.amount,
    txn_date: c.date,
    beneficiary: "",
    details: c.text,
    owner: c.owner,
    creation: c.creation,
    source_voucher_type: "Expense Claim",
    source_voucher: c.claim,
    claim: c,
  };
}

// رابط العملية في ERPNext - the operation's ERPNext link
export function charityRowUrl(row: CharityRaw): string {
  if (row.voucher) return row.voucher.url;
  return row.claim ? erpDocUrl("Expense Claim", row.claim.claim) : erpDocUrl(dashboardConfig.erp.charity.doctype, String(row.name));
}

// مستند الخزنة بتاع عملية (null = اتسجلت بإيدها) - the operation's treasury voucher (null = entered by hand)
export function sourceOf(row: CharityRaw): CharitySource | null {
  if (row.claim) return claimSource(row.claim);
  if (row.voucher) return { type: row.voucher.voucherType, name: row.voucher.voucherNo, url: row.voucher.url, label: `${VOUCHER_LABEL[row.voucher.voucherType] ?? row.voucher.voucherType} ${row.voucher.voucherNo}` };
  const name = String(row.source_voucher ?? "").trim();
  if (!name) return null;
  const type = String(row.source_voucher_type ?? "").trim() || guessDoctype(name);
  return { type, name, url: erpDocUrl(type, name) };
}

function guessDoctype(name: string) {
  return name.startsWith("ACC-PAY") ? "Payment Entry" : name.startsWith("HR-EXP") ? "Expense Claim" : "Journal Entry";
}

// ===== متسجلة مرتين = نفس المصدر اتسجل مرتين (الصندوق والنوع والمبلغ والتاريخ ±1 يوم) =====
// Recorded twice = the SAME source entered twice (fund, type, amount, date ±1 day), counted once:
//  - يدوي + تلقائي (سجلين Charity Transaction): بتتحسب التلقائية - a manual + an automatic record: the automatic counts
//  - سجلين Charity Transaction بنفس المستند أو الاتنين يدوي: بيتحسب الأقدم - two records with the same voucher (or both manual)
//  - سطرين مصروف موظف: بيتحسب الأول - two Expense Claim rows: the first counts
// سطر مصروف موظف = سجل صدقات (أي نوع) مش غلط: ده المسار العادي (الفلوس طلعت من الخزنة كمصروف واتسجلت في الصندوق)،
// بيتحسب السجل بس والسطر بيستخبى، والسجل عليه "🔗 مربوطة بمصروف ..."
// An Expense Claim row matching a Charity Transaction is NOT an error — it's the normal flow (the money left the treasury
// as an Expense Claim and was also recorded in the fund): the record counts, the claim row is hidden, the record gets a link

const TYPE_OF: Record<string, "out" | "in"> = { صرف: "out", إيداع: "in" };
const dayNum = (date: string) => Math.round(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export type CharityPartner = { id: string; url: string };
export type CharityClaimLink = { name: string; url: string };

export function charityDuplicates(rows: CharityRaw[]): {
  pairs: CharityDuplicatePair[];
  skip: Set<string>; // مش بتتحسب (المكررة + سطور المصروفات المربوطة) - not counted (the extra copy + linked claim rows)
  hidden: Set<string>; // سطور مصروفات مربوطة بسجل: مش بتظهر - claim rows linked to a record: not listed
  partner: Map<string, CharityPartner>;
  linked: Map<string, CharityClaimLink>; // سجل الصدقات ← المصروف المربوط بيه - record id → its linked Expense Claim
} {
  const typeOf = (r: CharityRaw) => TYPE_OF[(r.txn_type ?? "").trim()];
  const fundOf = (r: CharityRaw) => (r.fund ?? "").trim();
  const idOf = (r: CharityRaw) => String(r.name);
  const byDate = (a: CharityRaw, b: CharityRaw) =>
    String(a.txn_date).localeCompare(String(b.txn_date)) || String(a.creation).localeCompare(String(b.creation));
  const records = rows.filter((r) => !r.claim && typeOf(r)).sort(byDate);
  const autos = records.filter((r) => sourceOf(r));
  const manuals = records.filter((r) => !sourceOf(r));
  const claims = rows.filter((r) => r.claim && typeOf(r)).sort(byDate);
  const used = new Set<string>();
  const skip = new Set<string>();
  const hidden = new Set<string>();
  const pairs: CharityDuplicatePair[] = [];
  const linked = new Map<string, CharityClaimLink>();
  const info = (r: CharityRaw) => ({ id: idOf(r), date: String(r.txn_date).slice(0, 10), url: charityRowUrl(r) });
  const same = (a: CharityRaw, b: CharityRaw) =>
    fundOf(a) === fundOf(b) && typeOf(a) === typeOf(b) && cents(a.amount) === cents(b.amount);
  const gapOf = (a: CharityRaw, b: CharityRaw) => Math.abs(dayNum(String(a.txn_date)) - dayNum(String(b.txn_date)));

  // أقرب واحد (±1 يوم) بنفس الصندوق والنوع والمبلغ ومش مستخدم - the nearest free match within ±1 day
  const nearest = (target: CharityRaw, pool: CharityRaw[], free: (m: CharityRaw) => boolean) => {
    let best: CharityRaw | null = null;
    let bestGap = 2;
    for (const m of pool) {
      if (m === target || !free(m) || !same(m, target)) continue;
      const gap = gapOf(m, target);
      if (gap <= 1 && gap < bestGap) {
        best = m;
        bestGap = gap;
      }
    }
    return best;
  };
  const unused = (m: CharityRaw) => !used.has(idOf(m));
  const pair = (kept: CharityRaw, extra: CharityRaw, kind?: CharityDuplicatePair["kind"]) => {
    used.add(idOf(kept));
    used.add(idOf(extra));
    skip.add(idOf(extra));
    pairs.push({
      fund: fundOf(kept), type: typeOf(kept), amount: cents(kept.amount) / 100, kind,
      manual: info(extra), auto: { ...info(kept), source: sourceOf(kept) },
    });
  };

  // 1) يدوي + تلقائي - a manual + an automatic record
  for (const auto of autos) {
    const best = nearest(auto, manuals, unused);
    if (best) pair(auto, best);
  }
  // 2) سجلين بنفس المستند، أو الاتنين يدوي: الأقدم بيتحسب - two records with the same voucher (or both manual): the older counts
  const voucher = (r: CharityRaw) => sourceOf(r)?.name ?? "";
  records.forEach((r, i) => {
    if (used.has(idOf(r))) return;
    const best = nearest(r, records.slice(0, i), (m) => unused(m) && voucher(m) === voucher(r));
    if (best) pair(best, r, "records");
  });
  // 3) سطرين مصروف موظف: الأول بيتحسب - two Expense Claim rows: the first counts
  claims.forEach((c, i) => {
    if (used.has(idOf(c))) return;
    const best = nearest(c, claims.slice(0, i), unused);
    if (best) pair(best, c, "claims");
  });
  // 4) سطر مصروف موظف + سجل صدقات = نفس العملية (مش غلط): السجل بيتحسب، والسطر بيستخبى
  // An Expense Claim row + a record = one operation (not an error): the record counts, the row is hidden
  for (const c of claims) {
    if (skip.has(idOf(c))) continue;
    const best = nearest(c, records, (r) => !skip.has(idOf(r)) && !linked.has(idOf(r)));
    if (!best || !c.claim) continue;
    skip.add(idOf(c));
    hidden.add(idOf(c));
    linked.set(idOf(best), { name: c.claim.claim, url: erpDocUrl("Expense Claim", c.claim.claim) });
  }
  const partner = new Map<string, CharityPartner>();
  for (const p of pairs) {
    partner.set(p.manual.id, { id: p.auto.id, url: p.auto.url });
    partner.set(p.auto.id, { id: p.manual.id, url: p.manual.url });
  }
  return { pairs, skip, hidden, partner, linked };
}

// ===== مستندات الخزنة والكاش اللي فيها اسم صندوق - cash vouchers naming a box =====
// أي مستند (قيد يومية / سند صرف وقبض / سلفة / ...) دخّل أو طلّع فلوس من الخزنة أو أي حساب كاش، وكلامه فيه اسم صندوق
// = عملية في الصندوق ده: الكاش مدين = إيداع (وارد)، الكاش دائن = صرف (منصرف).
// لو فيه سطر على حساب الصدقات (5222) المبلغ والاتجاه منه (مدين = صرف)، وكلمات charityKeywords بتتحسب كمان.
// مصروفات الموظفين (Expense Claim) سطر سطر في claimCharity، مش هنا.
// المعتمد بس: سطور GL الملغية (is_cancelled) مش بتتقري، والمستند لازم docstatus = 1، ولو مستند اتعدّل
// (amended_from) الأصل الملغي مش بيتحسب، فعمر الأصل والتعديل ما بيتحسبوا مع بعض.
// Any voucher moving money in/out of the treasury or any cash account whose text names a box is an operation in that
// box (cash debit = إيداع, credit = صرف). A line on the charity account gives the amount and direction (debit = صرف)
// and lets charityKeywords count. Expense Claims are row by row in claimCharity. Submitted only; never an original
// and its amendment together.

type Gl = {
  voucher_type: string; voucher_no: string; posting_date: string; account: string; debit: number; credit: number;
  remarks: string | null; owner: string | null; creation: string;
};
type Parent = { name: string; docstatus: number; amended_from: string | null; texts: unknown[]; shown: string };

export type VoucherCharity = UnfundedCharity & {
  fund: string | null;
  status: BoxMatch["status"];
  isCharity: boolean; // فيه سطر على حساب الصدقات - has a line on the charity account
  amendedFrom: string | null;
  owner: string;
  creation: string;
};

const VOUCHER_LABEL: Record<string, string> = {
  "Journal Entry": "قيد يومية",
  "Payment Entry": "سند",
  "Loan Disbursement": "صرف سلفة",
  "Loan Repayment": "سداد سلفة",
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const plain = (v: unknown) => str(v).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const round = (v: number) => Math.round(v * 100) / 100;
const minDate = (...dates: string[]) => dates.filter(Boolean).sort()[0] ?? "";

// أول تاريخ محتاجينه: أقدم من vouchersSince و auto.since - the earliest date the dashboard needs
export const VOUCHER_SCAN_FROM = () => minDate(dashboardConfig.erp.charity.vouchersSince, dashboardConfig.erp.charity.auto.since);

async function getList<T>(doctype: string, filters: unknown[], fields: string[]): Promise<T[]> {
  return (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0 })).message;
}

// قايمة كبيرة على دفعات (الـ URL / الـ SQL مش بيستحمل آلاف الأسامي مرة واحدة) - a long "in" list in chunks
async function inChunks<T>(names: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 400) out.push(...(await load(names.slice(i, i + 400))));
  return out;
}

// حسابات الكاش (كاش 30 دقيقة) - the cash accounts (30 min cache)
let cashCache: { at: number; value: string[] } | null = null;
export async function cashAccounts(): Promise<string[]> {
  if (cashCache && !noCache() && Date.now() - cashCache.at < 30 * 60_000) return cashCache.value;
  const { treasuryAccounts, cashAccountTypes } = dashboardConfig.erp.charity.auto;
  const typed = cashAccountTypes.length
    ? (await getList<{ name: string }>("Account", [["account_type", "in", cashAccountTypes], ["is_group", "=", 0]], ["name"])).map((a) => a.name)
    : [];
  const value = Array.from(new Set([...treasuryAccounts, ...typed]));
  cashCache = { at: Date.now(), value };
  return value;
}

// كلام قيود اليومية والسندات (العنوان / الملاحظات / المرجع / ملاحظة كل سطر / الطرف) - JE and PE texts
async function parents(voucherType: string, names: string[]): Promise<Map<string, Parent>> {
  const map = new Map<string, Parent>();
  if (names.length === 0) return map;
  if (voucherType === "Journal Entry") {
    const child = "`tabJournal Entry Account`";
    type Row = { name: string; docstatus: number; amended_from: string | null; title: string | null; user_remark: string | null; cheque_no: string | null; row_remark: string | null; row_party: string | null };
    const rows = await inChunks(names, (chunk) =>
      getList<Row>("Journal Entry", [["name", "in", chunk]], [
        "name", "docstatus", "amended_from", "title", "user_remark", "cheque_no", `${child}.user_remark as row_remark`, `${child}.party as row_party`,
      ])
    );
    for (const r of rows) {
      const p = map.get(r.name) ?? { name: r.name, docstatus: Number(r.docstatus), amended_from: r.amended_from, texts: [r.user_remark, r.cheque_no, r.title], shown: plain(r.user_remark) };
      p.texts.push(r.row_remark, r.row_party);
      if (!p.shown && plain(r.row_remark)) p.shown = plain(r.row_remark);
      map.set(r.name, p);
    }
  } else if (voucherType === "Payment Entry") {
    type Row = { name: string; docstatus: number; amended_from: string | null; remarks: string | null; reference_no: string | null; party_name: string | null; title: string | null };
    const rows = await inChunks(names, (chunk) =>
      getList<Row>("Payment Entry", [["name", "in", chunk]], ["name", "docstatus", "amended_from", "remarks", "reference_no", "party_name", "title"])
    );
    for (const r of rows) {
      map.set(r.name, { name: r.name, docstatus: Number(r.docstatus), amended_from: r.amended_from, texts: [r.remarks, r.reference_no, r.party_name, r.title], shown: plain(r.remarks) || plain(r.party_name) });
    }
  }
  return map;
}

async function scanVouchers(since: string): Promise<VoucherCharity[]> {
  const { charityAccounts } = dashboardConfig.accounts;
  const { treasuryAccounts } = dashboardConfig.erp.charity.auto;
  const cash = await cashAccounts();
  const glFields = ["voucher_type", "voucher_no", "posting_date", "account", "debit", "credit", "remarks", "owner", "creation"];
  const cashGl = await getList<Gl>("GL Entry", [
    ["account", "in", cash], ["is_cancelled", "=", 0], ...(since ? [["posting_date", ">=", since]] : []),
  ], glFields);
  const byVoucher = new Map<string, Gl[]>();
  for (const g of cashGl) {
    // مصروفات الموظفين سطر سطر في claimCharity - Expense Claims are handled row by row
    if (g.voucher_type === "Expense Claim") continue;
    const key = `${g.voucher_type}|${g.voucher_no}`;
    byVoucher.set(key, [...(byVoucher.get(key) ?? []), g]);
  }
  const names = Array.from(new Set(Array.from(byVoucher.values()).map((l) => l[0].voucher_no)));
  const charityGl = await inChunks(names, (chunk) =>
    getList<Gl>("GL Entry", [["voucher_no", "in", chunk], ["account", "in", charityAccounts], ["is_cancelled", "=", 0]], glFields)
  );
  const charityNet = new Map<string, number>();
  for (const g of charityGl) {
    const key = `${g.voucher_type}|${g.voucher_no}`;
    charityNet.set(key, (charityNet.get(key) ?? 0) + (Number(g.debit) || 0) - (Number(g.credit) || 0));
  }
  const ofType = (t: string) => Array.from(byVoucher.values()).filter((l) => l[0].voucher_type === t).map((l) => l[0].voucher_no);
  const [je, pe] = await Promise.all([parents("Journal Entry", ofType("Journal Entry")), parents("Payment Entry", ofType("Payment Entry"))]);
  // الأصل اللي اتعدّل (لو لسه ظاهر) مش بيتحسب، التعديل بس - an amended original (if still around) never counts
  const replaced = new Set(Array.from(je.values()).concat(Array.from(pe.values())).map((p) => p.amended_from).filter(Boolean) as string[]);

  const out: VoucherCharity[] = [];
  for (const [key, lines] of Array.from(byVoucher.entries())) {
    const { voucher_type: vt, voucher_no: vn } = lines[0];
    const parent = vt === "Journal Entry" ? je.get(vn) : vt === "Payment Entry" ? pe.get(vn) : undefined;
    if (parent && parent.docstatus !== 1) continue;
    if ((vt === "Journal Entry" || vt === "Payment Entry") && !parent) continue;
    if (replaced.has(vn)) continue;
    const date = lines.map((g) => String(g.posting_date).slice(0, 10)).sort()[0];
    const cashNet = round(lines.reduce((s, g) => s + (Number(g.debit) || 0) - (Number(g.credit) || 0), 0));
    // تحويل بين حسابات كاش (الصافي صفر): الاتجاه من الخزنة الرئيسية - a transfer between cash accounts: by the main treasury
    const treasuryNet = round(lines.filter((g) => treasuryAccounts.includes(g.account)).reduce((s, g) => s + (Number(g.debit) || 0) - (Number(g.credit) || 0), 0));
    const charity = round(charityNet.get(key) ?? 0);
    const isCharity = charity !== 0;
    const net = isCharity ? -charity : cashNet || treasuryNet;
    if (!net) continue;
    const remarks = Array.from(new Set(lines.map((g) => plain(g.remarks)).filter(Boolean)));
    const texts = parent ? parent.texts : remarks;
    const shown = (parent?.shown || remarks[0] || "").replace(/^Note:\s*/i, "");
    const amount = Math.abs(net);
    const keyword = excludedBy(...texts);
    if (keyword) {
      if (isCharity) logExcluded(vt, vn, date, amount, keyword, shown);
      continue;
    }
    const match = matchBox(texts, isCharity);
    if (!isCharity && match.status === "none") continue;
    const first = lines.reduce((a, b) => (String(b.creation) < String(a.creation) ? b : a));
    out.push({
      voucherType: vt,
      voucherNo: vn,
      url: erpDocUrl(vt, vn),
      date,
      type: net > 0 ? "in" : "out",
      amount: round(amount),
      text: shown,
      funds: match.funds,
      reason: match.status === "one" ? "none" : match.status,
      fund: match.fund,
      status: match.status,
      isCharity,
      amendedFrom: parent?.amended_from ?? null,
      owner: str(first.owner),
      creation: str(first.creation),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo));
}

// كاش دقيقة لكل تاريخ، ولو فشل آخر نتيجة نجحت (ولو مفيش بيرمي) - 1 min cache per date; on failure the last good result
const voucherCache = new Map<string, { at: number; value: VoucherCharity[] }>();
const voucherInFlight = new Map<string, Promise<VoucherCharity[]>>();
export async function voucherCharity(since: string): Promise<VoucherCharity[]> {
  const hit = voucherCache.get(since);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 60_000) return hit.value;
  const running = voucherInFlight.get(since);
  if (running) return running;
  const job = (async () => {
    try {
      const value = await scanVouchers(since);
      voucherCache.set(since, { at: Date.now(), value });
      return value;
    } catch (error) {
      console.error("[erp] charity vouchers failed:", error instanceof Error ? error.message : error);
      if (hit) return hit.value;
      throw error;
    } finally {
      voucherInFlight.delete(since);
    }
  })();
  voucherInFlight.set(since, job);
  return job;
}

// مستند كاش كعملية في صندوقه - a cash voucher as an operation in its box
function voucherRow(v: VoucherCharity): CharityRaw {
  return {
    name: v.voucherNo,
    fund: v.fund,
    txn_type: v.type === "in" ? "إيداع" : "صرف",
    amount: v.amount,
    txn_date: v.date,
    beneficiary: "",
    details: v.text,
    owner: v.owner,
    creation: v.creation,
    source_voucher_type: v.voucherType,
    source_voucher: v.voucherNo,
    voucher: v,
  };
}

// "⚠ صدقة من غير صندوق" (reason none): صدقة (حساب الصدقات / نوع مصروف صدقات) من غير اسم صندوق، من auto.since
// "⚠ صدقة مش واضحة" (reason many / unclear): الكلام فيه صندوقين أو "خارجية" من غير رقم، من vouchersSince
// اللي اتسجلت بإيدها في سجل الصدقات (نفس النوع والمبلغ والتاريخ ±1 يوم) مش بتظهر. كاش 5 دقايق (null = مقدرناش نقرا)
// "no box" (none): charity with no box name, since auto.since. "unclear" (many / unclear): two boxes or no box number,
// since vouchersSince. Rows already entered by hand (same type, amount, date ±1 day) are not listed. 5 min cache
let unfundedCache: { at: number; value: UnfundedCharity[] | null } | null = null;
let unfundedInFlight: Promise<UnfundedCharity[] | null> | null = null;
export async function unfundedCharity(): Promise<UnfundedCharity[] | null> {
  if (unfundedCache && !noCache(unfundedCache.at) && Date.now() - unfundedCache.at < 5 * 60_000) return unfundedCache.value;
  if (unfundedInFlight) return unfundedInFlight;
  unfundedInFlight = (async () => {
    let value: UnfundedCharity[] | null = null;
    try {
      const { vouchersSince } = dashboardConfig.erp.charity;
      const { since } = dashboardConfig.erp.charity.auto;
      const [vouchers, claims, rows] = await Promise.all([voucherCharity(VOUCHER_SCAN_FROM()), claimCharity(), loadCharityRaw("asc")]);
      const manual = rows.filter((r) => !r.claim && !r.voucher);
      const recorded = (type: "in" | "out", amount: number, date: string) =>
        manual.some((r) => TYPE_OF[(r.txn_type ?? "").trim()] === type && cents(r.amount) === cents(amount) && Math.abs(dayNum(String(r.txn_date)) - dayNum(date)) <= 1);
      // من غير صندوق = من auto.since، مش واضحة = من vouchersSince - no box from auto.since, unclear from vouchersSince
      const wanted = (status: BoxMatch["status"], isCharity: boolean, date: string) =>
        status === "none" ? isCharity && date >= since : status !== "one" && date >= vouchersSince;
      const fromVouchers = vouchers
        .filter((v) => wanted(v.status, v.isCharity, v.date) && !recorded(v.type, v.amount, v.date))
        .map((v): UnfundedCharity => ({ voucherType: v.voucherType, voucherNo: v.voucherNo, url: v.url, date: v.date, type: v.type, amount: v.amount, text: v.text, funds: v.funds, reason: v.reason }));
      const fromClaims = claims
        .filter((c) => wanted(c.status, c.isCharity, c.date) && !recorded("out", c.amount, c.date))
        .map((c): UnfundedCharity => ({
          voucherType: "Expense Claim",
          voucherNo: c.claim,
          url: erpDocUrl("Expense Claim", c.claim),
          date: c.date,
          type: "out",
          amount: c.amount,
          text: `${c.text || "مفيش بيان"} (مصروف موظف · ${c.employeeName} · سطر ${c.row})`,
          funds: c.funds,
          reason: c.status === "one" ? "none" : c.status,
        }));
      value = [...fromVouchers, ...fromClaims].sort((a, b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo));
    } catch (error) {
      console.error("[erp] unfunded charity failed:", error instanceof Error ? error.message : error);
      value = unfundedCache?.value ?? null;
    }
    unfundedCache = { at: Date.now(), value };
    return value;
  })();
  try {
    return await unfundedInFlight;
  } finally {
    unfundedInFlight = null;
  }
}
