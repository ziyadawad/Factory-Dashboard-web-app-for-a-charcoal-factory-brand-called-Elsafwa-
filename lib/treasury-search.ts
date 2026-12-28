// بحث الخزنة: بند / جهة / نوع مصروف في المستندات الحقيقية ورا حركات الخزن والمحافظ (قراية بس من ERPNext)
// Treasury search: a line / party / expense type across the real documents behind the money-account movements
// (read-only from ERPNext)
//
// - المصدر: GL Entry على حسابات الفلوس (home.monthSummary.moneyAccounts + حساب اللوحة)، المعتمد بس (is_cancelled = 0)
// - كل مستند بيتفك لسطور: مطالبة المصروفات = كل سطر لوحده (نوعه ووصفه وعربيته)، القيد = كل حساب مقابل، فاتورة الشراء
//   = كل صنف، الدفعة = سطر واحد (الطرف + أصناف الفواتير اللي اتدفعت)، السلفة = سطر واحد (الموظف)
// - مبلغ السطر = نصيبه من حركة الفلوس في المستند (على الخزنة دي بس أو على كل الخزن والمحافظ): تحويل داخلي بين خزنتين
//   في "كل الخزن" صافيه صفر فمش بيظهر
// - فهرس آخر 13 شهر بيتبني مرة ويتكاش 10 دقايق (ولو قدم بيترد القديم ويتجدد في الخلفية)؛ مدى أقدم = فهرس لوحده بكاش
// Source: GL Entries on the money accounts, submitted only. Each voucher is split into lines (an expense claim line each,
// a journal entry's counter accounts, a purchase invoice's items, one line per payment / loan). A line's amount = its
// share of the voucher's cash movement in the chosen scope (this account only, or every money account: an internal
// transfer then nets to zero and is dropped). A 13-month index is built once and cached for 10 minutes (served stale
// while it refreshes in the background); an older range gets its own cached index
import { withOldCasuarina } from "./casuarina";
import { docActors } from "./doc-actor";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost, erpToday } from "./erp";
import { accountName, shortAccount } from "./account-details";
import { vehicleOf } from "./month-breakdown";
import { aliasText } from "./rep-alias";
import {
  matchesTokens,
  normalizeAr,
  queryTokens,
  SearchAnalysis,
  SearchEntry,
  SearchKind,
  SearchScope,
  SearchSuggestion,
  SearchSuggestions,
} from "./treasury-search-types";

const MONEY_ACCOUNTS: string[] = dashboardConfig.home.monthSummary.moneyAccounts;
const INDEX_MONTHS = 13;
const FRESH_MS = 10 * 60_000;
const MAX_ENTRIES = 6000;

// ===== ERPNext =====
async function getList<T>(doctype: string, body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, limit_page_length: 0, ...body });
  return message;
}
// لو مفيش صلاحية على doctype بنكمل من غيره - carry on without a doctype the API user may not read
async function listOrEmpty<T>(doctype: string, body: Record<string, unknown>): Promise<T[]> {
  try {
    return await getList<T>(doctype, body);
  } catch (error) {
    console.warn(`[erp] treasury search: ${doctype} not readable:`, error instanceof Error ? error.message.slice(0, 120) : "error");
    return [];
  }
}
async function inChunks<T>(names: string[], run: (chunk: string[]) => Promise<T[]>, size = 400): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < names.length; i += size) chunks.push(names.slice(i, i + size));
  return (await Promise.all(chunks.map(run))).flat();
}

const num = (v: unknown) => Number(v) || 0;
const round = (v: number) => Math.round(v * 100) / 100;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
// نص من غير HTML (وصف المطالبة متسجل كـ HTML) ومن غير "No Remarks" - text without HTML (claim descriptions are HTML)
const clean = (v: unknown) =>
  str(v)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\bNo Remarks\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
const dropSuffix = (v: string) => v.replace(/\s*-\s*AC\s*$/i, "").trim();

// العربية / المعدة: حقل vehicle، وإلا من الوصف (سوزوكي 1، الدبابة، المتسوبيشي، اللودر، الكلارك ...)
// The vehicle / equipment: the vehicle field, else from the description
const EQUIPMENT: [RegExp, string][] = [
  [/لودر/, "اللودر"],
  [/كلارك|كلرك/, "الكلارك"],
  [/مولد/, "المولد"],
  [/جرار/, "الجرار"],
  [/تريلا|تريله/, "التريلا"],
  [/كساره/, "الكسارة"],
];
function equipmentOf(text: string): string {
  const t = normalizeAr(text);
  const found = new Set<string>();
  const vehicle = vehicleOf(text);
  if (vehicle) found.add(vehicle);
  for (const [re, name] of EQUIPMENT) if (re.test(t)) found.add(name);
  if (found.size === 0) return "";
  return found.size === 1 ? Array.from(found)[0] : "أكتر من معدة";
}

// ===== الفهرس - the index =====
type Voucher = { type: string; no: string; date: string; owner: string; cash: Map<string, number> }; // حساب ← صافي الخارج - account → net out
type Line = {
  id: string;
  v: Voucher;
  w: number; // نصيب السطر من حركة الفلوس - the line's share of the cash movement
  desc: string;
  detail: string;
  type: string;
  vehicle: string;
  party: string;
  partyKind: "supplier" | "customer" | "employee" | "";
  account: string;
  hay: string; // النص المتوحد للبحث - the normalized search text
  partyN: string;
  typeN: string;
  accountN: string;
};
type Agg = { label: string; note: string; count: number; total: number };
type Index = {
  from: string;
  to: string;
  builtAt: number;
  lines: Line[];
  parties: Map<string, Agg>;
  types: Map<string, Agg>;
  accounts: Map<string, Agg>;
  descs: Map<string, Agg>;
};

type GlRow = {
  account: string;
  posting_date: string;
  debit: number | null;
  credit: number | null;
  party: string | null;
  against: string | null;
  remarks: string | null;
  voucher_type: string;
  voucher_no: string;
  owner: string;
};
type ClaimLine = {
  name: string;
  employee_name: string | null;
  remark: string | null;
  vehicle: string | null;
  idx: number;
  expense_type: string | null;
  description: string | null;
  sanctioned_amount: number | null;
  amount: number | null;
  default_account: string | null;
  line_vehicle: string | null;
};
type JeLine = {
  name: string;
  user_remark: string | null;
  title: string | null;
  cheque_no: string | null;
  account: string;
  party_type: string | null;
  party: string | null;
  debit: number | null;
  credit: number | null;
  line_remark: string | null;
};
type PeInfo = {
  name: string;
  payment_type: string;
  party_type: string | null;
  party: string | null;
  party_name: string | null;
  paid_from: string | null;
  paid_to: string | null;
  reference_no: string | null;
  mode_of_payment: string | null;
};
type PeRef = { name: string; dt: string; rn: string; aa: number | null };
type PiItem = { name: string; supplier: string; item_name: string | null; description: string | null; amount: number | null; expense_account: string | null };
type SideRow = { voucher_no: string; account: string; party_type: string | null; party: string | null };

const PARTY_KIND: Record<string, Line["partyKind"]> = { Supplier: "supplier", Customer: "customer", Employee: "employee" };
const PARTY_NOTE: Record<string, string> = { supplier: "مورد", customer: "عميل", employee: "موظف", "": "جهة" };
const isAuto = (remarks: string) => /^(Amount|القيمة)\s+EGP/i.test(remarks) || /^Disbursement against loan/i.test(remarks);

async function buildIndex(from: string, to: string): Promise<Index> {
  const money = new Set(MONEY_ACCOUNTS);
  const rows = await getList<GlRow>("GL Entry", {
    filters: [
      ["account", "in", MONEY_ACCOUNTS],
      ["posting_date", "between", [from, to]],
      ["is_cancelled", "=", 0],
      ["is_opening", "!=", "Yes"],
      ["voucher_type", "!=", "Period Closing Voucher"],
    ],
    fields: ["account", "posting_date", "debit", "credit", "party", "against", "remarks", "voucher_type", "voucher_no", "owner"],
  });

  // المستندات وحركة الفلوس في كل حساب - the vouchers and their cash movement per account
  const vouchers = new Map<string, Voucher & { gl: GlRow }>();
  for (const r of rows) {
    const key = `${r.voucher_type}|${r.voucher_no}`;
    const v = vouchers.get(key) ?? { type: r.voucher_type, no: r.voucher_no, date: String(r.posting_date).slice(0, 10), owner: r.owner, cash: new Map(), gl: r };
    v.cash.set(r.account, (v.cash.get(r.account) ?? 0) + num(r.credit) - num(r.debit));
    vouchers.set(key, v);
  }
  const list = Array.from(vouchers.values()).filter((v) => Array.from(v.cash.values()).some((x) => Math.abs(x) > 0.004));
  const namesOf = (type: string) => list.filter((v) => v.type === type).map((v) => v.no);

  const claimFields = (child: string) => [
    "name",
    "employee_name",
    "remark",
    "vehicle",
    `${child}.idx as idx`,
    `${child}.expense_type as expense_type`,
    `${child}.description as description`,
    `${child}.sanctioned_amount as sanctioned_amount`,
    `${child}.amount as amount`,
    `${child}.default_account as default_account`,
    `${child}.vehicle as line_vehicle`,
  ];
  const ECD = "`tabExpense Claim Detail`";
  const JEA = "`tabJournal Entry Account`";
  const PER = "`tabPayment Entry Reference`";
  const PII = "`tabPurchase Invoice Item`";
  const claimLines = (names: string[]) =>
    inChunks(names, (chunk) => listOrEmpty<ClaimLine>("Expense Claim", { filters: [["name", "in", chunk]], fields: claimFields(ECD), order_by: "idx asc" }));
  const piItems = (names: string[]) =>
    inChunks(names, (chunk) =>
      listOrEmpty<PiItem>("Purchase Invoice", {
        filters: [["name", "in", chunk]],
        fields: ["name", "supplier", `${PII}.item_name as item_name`, `${PII}.description as description`, `${PII}.amount as amount`, `${PII}.expense_account as expense_account`],
      })
    );

  const [claims, jes, pes, refs, sides, employees] = await Promise.all([
    claimLines(namesOf("Expense Claim")),
    inChunks(namesOf("Journal Entry"), (chunk) =>
      listOrEmpty<JeLine>("Journal Entry", {
        filters: [["name", "in", chunk]],
        fields: [
          "name",
          "user_remark",
          "title",
          "cheque_no",
          `${JEA}.account as account`,
          `${JEA}.party_type as party_type`,
          `${JEA}.party as party`,
          `${JEA}.debit as debit`,
          `${JEA}.credit as credit`,
          `${JEA}.user_remark as line_remark`,
        ],
      })
    ),
    listOrEmpty<PeInfo>("Payment Entry", {
      filters: [["docstatus", "=", 1], ["posting_date", "between", [from, to]]],
      fields: ["name", "payment_type", "party_type", "party", "party_name", "paid_from", "paid_to", "reference_no", "mode_of_payment"],
    }),
    listOrEmpty<PeRef>("Payment Entry", {
      filters: [
        ["docstatus", "=", 1],
        ["posting_date", "between", [from, to]],
        ["Payment Entry Reference", "reference_doctype", "in", ["Purchase Invoice", "Expense Claim"]],
      ],
      fields: ["name", `${PER}.reference_doctype as dt`, `${PER}.reference_name as rn`, `${PER}.allocated_amount as aa`],
    }),
    // السلف وأي مستند تاني: الطرف التاني من GL (Loan Disbursement نفسه مش متاح للقراية) - loans and the rest: the other
    // side from the GL (Loan Disbursement itself is not readable)
    inChunks(
      list.filter((v) => !["Expense Claim", "Journal Entry", "Payment Entry", "Purchase Invoice"].includes(v.type)).map((v) => v.no),
      (chunk) =>
        listOrEmpty<SideRow>("GL Entry", {
          filters: [["voucher_no", "in", chunk], ["is_cancelled", "=", 0], ["account", "not in", MONEY_ACCOUNTS]],
          fields: ["voucher_no", "account", "party_type", "party"],
        })
    ),
    listOrEmpty<{ name: string; employee_name: string | null }>("Employee", { fields: ["name", "employee_name"] }),
  ]);
  const pesWithRefs = new Set(list.filter((v) => v.type === "Payment Entry").map((v) => v.no));
  const refsOf = new Map<string, PeRef[]>();
  for (const r of refs) if (pesWithRefs.has(r.name)) refsOf.set(r.name, [...(refsOf.get(r.name) ?? []), r]);
  const loadedClaims = new Set(claims.map((c) => c.name));
  const refClaims = Array.from(new Set(refs.filter((r) => r.dt === "Expense Claim" && pesWithRefs.has(r.name) && !loadedClaims.has(r.rn)).map((r) => r.rn)));
  const refPis = Array.from(new Set(refs.filter((r) => r.dt === "Purchase Invoice" && pesWithRefs.has(r.name)).map((r) => r.rn)));
  const [moreClaims, items] = await Promise.all([
    claimLines(refClaims),
    piItems(Array.from(new Set([...refPis, ...namesOf("Purchase Invoice")]))),
  ]);

  const group = <T, K>(arr: T[], key: (x: T) => K) => {
    const m = new Map<K, T[]>();
    for (const x of arr) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
    return m;
  };
  const claimsOf = group([...claims, ...moreClaims], (c) => c.name);
  const jeOf = group(jes, (j) => j.name);
  const itemsOf = group(items, (i) => i.name);
  const sidesOf = group(sides, (s) => s.voucher_no);
  const peOf = new Map(pes.map((p) => [p.name, p]));
  const empName = new Map(employees.map((e) => [e.name, aliasText(clean(e.employee_name) || e.name)]));
  const partyName = (type: string | null, party: string | null) => (type === "Employee" && party ? empName.get(party) ?? party : aliasText(clean(party)));

  const lines: Line[] = [];
  const push = (v: Voucher, w: number, l: Omit<Line, "id" | "v" | "w" | "hay" | "partyN" | "typeN" | "accountN">, extra = "") => {
    const id = `${v.type}|${v.no}|${lines.length}`;
    const hay = normalizeAr(withOldCasuarina([l.desc, l.detail, l.type, l.vehicle, l.party, l.account, v.no, extra].join(" | ")));
    lines.push({ ...l, id, v, w, hay, partyN: normalizeAr(l.party), typeN: normalizeAr(l.type), accountN: normalizeAr(l.account) });
  };
  const claimLinesFor = (v: Voucher, claim: string, share: number, extra: string) => {
    const ls = claimsOf.get(claim) ?? [];
    const amount = (c: ClaimLine) => num(c.sanctioned_amount) || num(c.amount);
    const total = ls.reduce((s, c) => s + amount(c), 0);
    if (!ls.length || total <= 0) return false;
    for (const c of ls) {
      const desc = clean(c.description) || clean(c.remark);
      const claimant = clean(c.employee_name);
      push(
        v,
        (share * amount(c)) / total,
        {
          desc,
          detail: v.no === claim ? clean(c.remark) : `مطالبة ${claim}${clean(c.remark) ? ` — ${clean(c.remark)}` : ""}`,
          type: clean(c.expense_type),
          vehicle: (clean(c.line_vehicle) && (vehicleOf(clean(c.line_vehicle)) ?? dropSuffix(clean(c.line_vehicle)))) || equipmentOf(desc) || (clean(c.vehicle) ? dropSuffix(clean(c.vehicle)) : ""),
          // "Expens" = موظف وهمي للمصروفات - "Expens" is a placeholder employee for expenses
          party: /^expens/i.test(claimant) ? "" : aliasText(claimant),
          partyKind: /^expens/i.test(claimant) ? "" : "employee",
          account: shortAccount(str(c.default_account)),
        },
        `${claim} ${extra}`
      );
    }
    return true;
  };

  for (const v of list) {
    const gl = v.gl;
    const remarks = clean(gl.remarks);
    const netOut = Array.from(v.cash.values()).reduce((s, x) => s + x, 0);
    const outward = netOut >= 0;
    if (v.type === "Expense Claim") {
      if (claimLinesFor(v, v.no, 1, "")) continue;
    } else if (v.type === "Journal Entry") {
      const je = jeOf.get(v.no) ?? [];
      const head = je[0];
      const counter = je.filter((l) => !money.has(l.account) && (outward ? num(l.debit) : num(l.credit)) > 0);
      const total = counter.reduce((s, l) => s + (outward ? num(l.debit) : num(l.credit)), 0);
      const noteOf = (l?: JeLine) => clean(l?.line_remark) || clean(head?.user_remark) || remarks.replace(/^Note:\s*/i, "");
      if (counter.length && total > 0) {
        for (const l of counter) {
          push(
            v,
            (outward ? num(l.debit) : num(l.credit)) / total,
            {
              desc: noteOf(l) || clean(head?.title) || shortAccount(l.account),
              detail: clean(head?.title),
              type: "",
              vehicle: equipmentOf(`${noteOf(l)} ${clean(head?.title)}`),
              party: partyName(l.party_type, l.party),
              partyKind: PARTY_KIND[str(l.party_type)] ?? "",
              account: shortAccount(l.account),
            },
            clean(head?.cheque_no)
          );
        }
        continue;
      }
      if (head) {
        push(v, 1, {
          desc: noteOf(head) || clean(head.title) || "تحويل بين الخزن",
          detail: clean(head.title),
          type: "",
          vehicle: "",
          party: aliasText(clean(gl.against)),
          partyKind: "",
          account: "تحويل بين الخزن",
        });
        continue;
      }
    } else if (v.type === "Payment Entry") {
      const pe = peOf.get(v.no);
      const peRefs = refsOf.get(v.no) ?? [];
      const ecRefs = peRefs.filter((r) => r.dt === "Expense Claim");
      if (ecRefs.length) {
        const alloc = ecRefs.reduce((s, r) => s + num(r.aa), 0);
        let done = false;
        for (const r of ecRefs) done = claimLinesFor(v, r.rn, alloc > 0 ? num(r.aa) / alloc : 1 / ecRefs.length, v.no) || done;
        if (done) continue;
      }
      const piRefs = peRefs.filter((r) => r.dt === "Purchase Invoice");
      const piText = piRefs
        .map((r) => {
          const its = itemsOf.get(r.rn) ?? [];
          const names = Array.from(new Set(its.map((i) => clean(i.item_name) || clean(i.description)).filter(Boolean)));
          return `${r.rn}${names.length ? ` (${names.join("، ")})` : ""}`;
        })
        .join(" · ");
      const counterAccount = pe ? [pe.paid_from, pe.paid_to].find((a) => a && !money.has(a)) : null;
      const party = pe ? partyName(pe.party_type, pe.party_name || pe.party) : aliasText(clean(gl.against));
      const label = pe?.payment_type === "Receive" ? "تحصيل" : pe?.payment_type === "Internal Transfer" ? "تحويل" : "دفعة";
      const own = isAuto(remarks) ? "" : remarks;
      push(
        v,
        1,
        {
          desc: own || `${label}${party ? ` ${pe?.payment_type === "Receive" ? "من" : "لـ"} ${party}` : ""}${piRefs.length ? ` — فواتير شراء ${piRefs.map((r) => r.rn).join("، ")}` : ""}`,
          detail: piText ? `أصناف: ${piText}` : own ? "" : remarks.split("\n")[0] ?? "",
          type: "",
          vehicle: equipmentOf(own),
          party,
          partyKind: PARTY_KIND[str(pe?.party_type)] ?? "",
          account: counterAccount ? shortAccount(counterAccount) : pe?.payment_type === "Internal Transfer" ? "تحويل بين الخزن" : "",
        },
        `${remarks} ${clean(pe?.reference_no)} ${clean(pe?.mode_of_payment)} ${piRefs.map((r) => itemsOf.get(r.rn)?.[0]?.supplier ?? "").join(" ")}`
      );
      continue;
    } else if (v.type === "Purchase Invoice") {
      const its = itemsOf.get(v.no) ?? [];
      const total = its.reduce((s, i) => s + num(i.amount), 0);
      if (its.length && total > 0) {
        for (const i of its) {
          push(v, num(i.amount) / total, {
            desc: clean(i.item_name) || clean(i.description),
            detail: clean(i.description) !== clean(i.item_name) ? clean(i.description) : "",
            type: "",
            vehicle: equipmentOf(clean(i.description)),
            party: aliasText(clean(i.supplier)),
            partyKind: "supplier",
            account: shortAccount(str(i.expense_account)),
          });
        }
        continue;
      }
    }
    // أي حاجة تانية (سلفة، فاتورة بيع نقدي ...): سطر واحد من GL - anything else (a loan, a cash sale ...): one line from the GL
    const side = (sidesOf.get(v.no) ?? []).find((s) => s.party) ?? sidesOf.get(v.no)?.[0];
    const isLoan = v.type === "Loan Disbursement" || v.type === "Loan Repayment";
    const party = side?.party ? partyName(side.party_type, side.party) : aliasText(clean(gl.party || gl.against));
    const loan = /loan:\s*(\S+)/i.exec(remarks)?.[1];
    push(
      v,
      1,
      {
        desc: isLoan ? `${v.type === "Loan Repayment" ? "سداد سلفة" : "صرف سلفة"}${party ? ` لـ ${party}` : ""}${loan ? ` (${loan})` : ""}` : remarks || v.type,
        detail: "",
        type: "",
        vehicle: "",
        party,
        partyKind: PARTY_KIND[str(side?.party_type)] ?? (isLoan ? "employee" : ""),
        account: side ? shortAccount(side.account) : shortAccount(clean(gl.against)),
      },
      remarks
    );
  }

  // ملخص الاقتراحات (المبالغ على كل الخزن) - the suggestion summaries (amounts over every money account)
  const parties = new Map<string, Agg>();
  const types = new Map<string, Agg>();
  const accounts = new Map<string, Agg>();
  const descs = new Map<string, Agg>();
  const add = (m: Map<string, Agg>, key: string, label: string, note: string, amount: number) => {
    if (!key) return;
    const a = m.get(key) ?? { label, note, count: 0, total: 0 };
    a.count += 1;
    a.total += Math.abs(amount);
    m.set(key, a);
  };
  for (const l of lines) {
    const amount = l.w * Array.from(l.v.cash.values()).reduce((s, x) => s + x, 0);
    add(parties, l.partyN, l.party, PARTY_NOTE[l.partyKind], amount);
    add(types, l.typeN, l.type, "نوع مصروف", amount);
    add(accounts, l.accountN, l.account, "حساب", amount);
    if (l.desc.length >= 3 && l.desc.length <= 90) add(descs, normalizeAr(l.desc), l.desc, "بند", amount);
  }
  return { from, to, builtAt: Date.now(), lines, parties, types, accounts, descs };
}

// ===== الكاش - the cache =====
const indexes = new Map<string, { at: number; index: Index }>();
const building = new Map<string, Promise<Index>>();

function monthsBack(today: string, n: number): string {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return d.toISOString().slice(0, 10);
}

async function getIndex(from: string, to: string): Promise<Index> {
  const key = `${from}|${to}`;
  const hit = indexes.get(key);
  const refresh = () => {
    let job = building.get(key);
    if (!job) {
      job = buildIndex(from, to)
        .then((index) => {
          for (const [k, v] of Array.from(indexes)) if (Date.now() - v.at > 3 * FRESH_MS) indexes.delete(k);
          indexes.set(key, { at: Date.now(), index });
          return index;
        })
        .finally(() => building.delete(key));
      building.set(key, job);
    }
    return job;
  };
  if (hit) {
    // قديم؟ يترد على طول ويتجدد في الخلفية - stale? served at once and refreshed in the background
    if (Date.now() - hit.at > FRESH_MS) refresh().catch((e) => console.warn("[erp] treasury search refresh failed:", e instanceof Error ? e.message.slice(0, 120) : e));
    return hit.index;
  }
  return refresh();
}

// فهرس آخر 13 شهر (من أول الشهر) لحد النهارده - the 13-month index (from a month start) up to today
function mainIndex(): Promise<Index> {
  const today = erpToday();
  return getIndex(monthsBack(today, INDEX_MONTHS - 1), today);
}

export async function warmSearch(): Promise<void> {
  await mainIndex();
}

// ===== الاقتراحات - suggestions =====
const GROUP_TITLE: Record<SearchKind, string> = { party: "جهات", type: "أنواع مصروفات", account: "حسابات", text: "بنود ونص حر" };

export async function suggest(q: string): Promise<SearchSuggestions> {
  const tokens = queryTokens(q);
  if (!tokens.length) return { q, groups: [] };
  const index = await mainIndex();
  const pick = (m: Map<string, Agg>, kind: SearchKind, limit: number): SearchSuggestion[] =>
    Array.from(m.entries())
      .filter(([key]) => matchesTokens(normalizeAr(withOldCasuarina(key)), tokens))
      // آخر حاجة الاسم الموحد: نفس الترتيب دايما مهما اتكتب البحث - the folded name last: the same order however the search is spelled
      .sort((a, b) => b[1].count - a[1].count || round(b[1].total) - round(a[1].total) || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([, a]) => ({ kind, value: a.label, label: a.label, note: a.note, count: a.count, total: round(a.total) }));
  // كل السطور اللي فيها الكلام ده في أي مكان - every line holding the words anywhere
  let count = 0;
  let total = 0;
  for (const l of index.lines) {
    if (!matchesTokens(l.hay, tokens)) continue;
    count += 1;
    total += Math.abs(l.w * Array.from(l.v.cash.values()).reduce((s, x) => s + x, 0));
  }
  const typed = q.trim().replace(/\s+/g, " ");
  const free: SearchSuggestion[] = count
    ? [{ kind: "text", value: typed, label: `كل اللي فيه «${typed}»`, note: "نص حر", count, total: round(total) }]
    : [];
  const descs = pick(index.descs, "text", 5).map((s) => ({ ...s, note: "بند" }));
  const groups = [
    { kind: "party" as const, title: GROUP_TITLE.party, items: pick(index.parties, "party", 6) },
    { kind: "type" as const, title: GROUP_TITLE.type, items: pick(index.types, "type", 6) },
    { kind: "account" as const, title: GROUP_TITLE.account, items: pick(index.accounts, "account", 5) },
    { kind: "text" as const, title: GROUP_TITLE.text, items: [...free, ...descs] },
  ].filter((g) => g.items.length);
  return { q, groups };
}

// ===== التحليل - the analysis =====
export class BadSearchError extends Error {}

function monthList(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > end) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const analysisCache = new Map<string, { at: number; data: SearchAnalysis }>();

export async function analyze(params: {
  kind: SearchKind;
  value: string;
  from: string;
  to: string;
  scope: SearchScope;
  accountNumber: string;
}): Promise<SearchAnalysis> {
  const { kind, value, scope, accountNumber } = params;
  const today = erpToday();
  const to = params.to > today ? today : params.to;
  const from = params.from;
  if (from > to) throw new BadSearchError("from after to");
  const account = await accountName(accountNumber);
  const mainFrom = monthsBack(today, INDEX_MONTHS - 1);
  const index = from >= mainFrom ? await mainIndex() : await getIndex(from, to);
  const key = `${kind}|${normalizeAr(value)}|${from}|${to}|${scope}|${account}|${index.builtAt}`;
  const hit = analysisCache.get(key);
  if (hit) return { ...hit.data, value, label: value };

  const valueN = normalizeAr(value);
  const tokens = queryTokens(value);
  const match = (l: Line) =>
    kind === "party" ? l.partyN === valueN : kind === "type" ? l.typeN === valueN : kind === "account" ? l.accountN === valueN : matchesTokens(l.hay, tokens);
  const cashOf = (v: Voucher) => (scope === "this" ? v.cash.get(account) ?? 0 : Array.from(v.cash.values()).reduce((s, x) => s + x, 0));

  const entries: SearchEntry[] = [];
  for (const l of index.lines) {
    if (l.v.date < from || l.v.date > to || !match(l)) continue;
    const amount = round(l.w * cashOf(l.v));
    if (Math.abs(amount) < 0.005) continue;
    entries.push({
      id: l.id,
      date: l.v.date,
      voucherType: l.v.type,
      voucherNo: l.v.no,
      desc: l.desc,
      detail: l.detail,
      type: l.type,
      vehicle: l.vehicle,
      party: l.party,
      account: l.account,
      amount,
      owner: l.v.owner,
    });
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo) || a.id.localeCompare(b.id));
  const truncated = entries.length > MAX_ENTRIES;
  const shown = entries.slice(0, MAX_ENTRIES);
  // 👤 سجّلها: «Dashboard · aya» / «Sales App · المندوب» / اسم يوزر ERPNext - recorded by
  const names = await docActors(shown.map((e) => ({ name: e.voucherNo, owner: e.owner, remarks: `${e.desc ?? ""}` })));
  for (const e of shown) e.owner = names.get(e.voucherNo) ?? e.owner;

  const data: SearchAnalysis = {
    kind,
    value,
    label: value,
    from,
    to,
    today,
    scope,
    account: shortAccount(account),
    erpUrl: (process.env.FACTORY_API_URL ?? "").replace(/\/+$/, ""),
    months: monthList(from, to),
    entries: shown,
    truncated,
  };
  for (const [k, v] of Array.from(analysisCache)) if (Date.now() - v.at > FRESH_MS) analysisCache.delete(k);
  analysisCache.set(key, { at: Date.now(), data });
  return data;
}
