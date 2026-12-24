// 📒 كشف خزنة المندوب (النقدي بس) متقسم بالأيام: رصيد أول اليوم، كل نقدي دخل (الوقت، العميل، الفاتورة / التحصيل، المبلغ)،
// التصحيحات اللي دخلت، التصفير اللي طلع، تغيير طريقة الدفع، وأي حركة تانية، ورصيد آخر اليوم. فوق: "رصيد سابق قبل النظام"
// (اللي كان في الخزنة قبل repApp.treasuryStart). الفترة: النهارده / امبارح / الأسبوع / الشهر / من آخر تصفير. قراية بس من GL
// A rep's cash ledger grouped by day: the day's opening balance, every cash in (time, customer, invoice / collection no.,
// amount), corrections in, settlements out, payment-method changes and any other move, and the day's closing balance. On top:
// "رصيد سابق قبل النظام" (what was in the box before repApp.treasuryStart). Range: today / yesterday / week / month / since
// the last settlement. Read-only from the GL
import { docActors } from "./doc-actor";
import { dashboardConfig } from "@/config/dashboard.config";
import { erpBalanceOn, erpDocUrl, erpPost, erpToday } from "./erp";
import { RepConfig } from "./rep-auth";
import { addDays, dayRange } from "./cairo-day";
import { RepError } from "./rep-sales";
import { accountBalances, expenseRemark, splitNote, treasuryAccounts } from "./rep-treasury";
import { collectionDates, correctedCollection, correctionInvoice, dm, fixedPayment, invoiceDates, paymentDates } from "./correction-days";
import { foldMap, tasweyaNote } from "./rep-tasweya";

export type LedgerRange = "today" | "yesterday" | "week" | "month" | "settle";
export type LedgerKind = "sale" | "collection" | "fix" | "settlement" | "change" | "edit" | "expense" | "in" | "out";
export interface LedgerEntry {
  time: string; // HH:MM
  kind: LedgerKind;
  party: string; // العميل / الحساب التاني - the customer / the other account
  ref: string; // الفاتورة / التحصيل / المستند - invoice / collection / document no.
  pe: string;
  peUrl: string | null;
  amount: number; // + داخل / − خارج - + in / − out
  note: string;
  date: string; // تاريخ ERPNext (posting date) - the ERPNext posting date
  enteredAt: string; // وقت التسجيل الحقيقي "YYYY-MM-DD HH:mm" - the real entry time
  late: boolean; // 📅 متأخر: اتسجلت بتاريخ قبل يوم تسجيلها - backdated
  correction: boolean; // ✏️ تصحيح من التطبيق (مخفي في الشاشة إلا لو اتطلب) - an app correction (hidden unless asked)
  by: string; // المندوب / سجّلها - who recorded it
  balanceAfter: number; // الرصيد بعدها - the balance after it
  docs: { doctype: string; name: string; url: string | null }[]; // مستندات ERPNext (الفاتورة + الدفعة) - the ERPNext documents
  open: { doctype: string; name: string } | { expense: number } | null; // تفاصيلنا لما تدوس على السطر - our details on a click
  // 🧾 جزء من المستند اتحسب على التسوية (+ فلوس قديمة في توريد، − اتنقل) — المبلغ فوق من غيره - the part counted against the
  // تسوية (+ old money in a deposit, − moved); amount above is without it
  tasweya?: number;
  // ↩️ فلوس راجعة من التسوية للخزنة (قيد tsw-ret) - money returned from the تسوية to the box
  tasweyaReturn?: boolean;
  // ملاحظة التوريد في ERPNext (مش بتظهر) — بتربطه باليوم / بالمبلغ الراجع - the deposit's ERPNext remark (hidden): links it
  remark?: string;
}
export interface LedgerDay {
  date: string;
  opening: number;
  entries: LedgerEntry[];
  in: number;
  out: number;
  closing: number;
}
export interface RepLedger {
  rep: { id: string; name: string };
  account: string;
  range: LedgerRange;
  from: string;
  to: string;
  start: string; // بداية النظام - the system's start
  preSystem: number; // رصيد سابق قبل النظام - the balance before the system
  sinceStart: number; // حركة من بداية النظام لحد دلوقتي - net movement since the start
  balance: number; // الرصيد دلوقتي (كل الـ GL، زي الكارت) - the balance now (the whole GL, like the card)
  future: number; // حركات بتاريخ بعد النهارده (جوه الرصيد) - entries dated after today (inside the balance)
  opening: number; // رصيد أول الفترة (أو بعد آخر تصفير) - the period's opening (or right after the last settlement)
  closing: number;
  totals: Record<LedgerKind, number>;
  days: LedgerDay[];
  lastSettlement: { date: string; amount: number; pe: string } | null;
  erpClosing: number; // رصيد ERPNext (GL) في آخر يوم الفترة - the ERPNext (GL) balance at the period's end
  forRep: boolean; // تطبيق المناديب: من غير لينكات ERPNext - the reps' app: no ERPNext links
  generatedAt: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const shortAcc = (a: string) => a.replace(/^\d+\s*-\s*/, "").replace(/\s*-\s*[^-]+$/, "").trim();
export const treasuryStart = () => (dashboardConfig.sales.repApp as { treasuryStart?: string }).treasuryStart ?? "2026-12-07";

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

type Gl = { voucher_type: string; voucher_no: string; debit: number; credit: number; party: string | null; against: string | null; posting_date: string; creation: string; remarks: string | null; owner: string };
type Pe = { name: string; payment_type: string; reference_no: string | null; party_name: string | null; paid_from: string; paid_to: string; remarks: string | null; amended_from: string | null };

export const LEDGER_RANGES: LedgerRange[] = ["today", "yesterday", "week", "month", "settle"];

// custom: يوم معيّن أو شهر معيّن (💰 المعاملات النقدية) - a given day or month (the cash panel)
// forRep: تطبيق المناديب (خزنتي) — من غير لينكات ERPNext ولا تفاصيلنا - the reps' app: no ERPNext links, no details
export async function repLedger(rep: RepConfig, rangeRaw: unknown, custom?: { from: string; to: string } | null, forRep = false): Promise<RepLedger> {
  const range: LedgerRange = LEDGER_RANGES.includes(rangeRaw as LedgerRange) ? (rangeRaw as LedgerRange) : "today";
  const { main, reps } = await treasuryAccounts();
  const box = reps.find((r) => r.repId === rep.id);
  if (!box?.account) throw new RepError(box?.problem ?? "المندوب ملوش خزنة", 404);
  const account = box.account;
  const today = erpToday();
  const start = treasuryStart();

  // آخر تصفير (تحويل من خزنته للخزينة الرئيسية) - the last settlement (a transfer from his box to the main treasury)
  const [last] = await list<{ name: string; posting_date: string; paid_amount: number }>({
    doctype: "Payment Entry",
    filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "=", account], ["paid_to", "=", main.account ?? ""]],
    fields: ["name", "posting_date", "paid_amount"],
    order_by: "posting_date desc, creation desc",
    limit_page_length: 1,
  });
  const lastSettlement = last ? { date: String(last.posting_date).slice(0, 10), amount: r2(num(last.paid_amount)), pe: last.name } : null;
  // أيام القاهرة من نفس الـ helper بتاع كل الفلاتر (lib/cairo-day) - Cairo days from the shared helper
  const period = custom ? { from: custom.from, to: custom.to > today ? today : custom.to } : range === "settle" ? { from: lastSettlement?.date ?? start, to: today } : dayRange(range, { today });
  const { from, to } = period;

  // ✏️ تصحيحات الفواتير بتتحسب على يوم الفاتورة: بنجيب لحد النهارده عشان تصحيح اتسجل بعد الفترة على فاتورة جواها يبان
  // Invoice corrections count on the invoice's day: read up to today so a later correction of an invoice inside the range shows
  const [rowsRaw, openingRaw, preSystem, upToToday, all, erpClosingRaw] = await Promise.all([
    list<Gl>({
      doctype: "GL Entry",
      filters: [["account", "=", account], ["is_cancelled", "=", 0], ["posting_date", ">=", from], ["posting_date", "<=", today > to ? today : to]],
      fields: ["voucher_type", "voucher_no", "debit", "credit", "party", "against", "posting_date", "creation", "remarks", "owner"],
      order_by: "posting_date asc, creation asc",
    }),
    erpBalanceOn(account, addDays(from, -1)),
    erpBalanceOn(account, addDays(start, -1)),
    erpBalanceOn(account, today),
    accountBalances([account]).then((m) => m.get(account) ?? 0),
    erpBalanceOn(account, to),
  ]);
  const balance = r2(num(all));
  // 🧾 التسوية: قيد "اتنقل للتسوية" بيتطوى جوه سطر المستند بتاعه (نفس اليوم): اللي اتنقل كله بيختفي من الخزنة (بيبان في
  // التسوية بس)، وتوريد منه جزء قديم بيبان بالجزء الجديد بس. الأرصدة زي ما هي (القيد والمستند في نفس اليوم)
  // The تسوية: a "moved" JE folds into its document's row (same day): fully moved items vanish from the box (shown under
  // the تسوية only), a deposit with an old part shows its new part only. Balances unchanged (JE and doc share the day)
  const fold = foldMap(rowsRaw);
  const folded = new Map<string, number>(); // المستند ← اللي اتطوى (للملاحظة) - doc → the folded amount (for the note)
  const rowsAll: Gl[] = [];
  for (const g of rowsRaw) {
    const n = g.voucher_type === "Journal Entry" ? tasweyaNote(g.remarks) : null;
    if (n && (n.kind === "moved" || n.kind === "oldOut") && rowsRaw.some((x) => x.voucher_no === n.doc)) continue;
    const f = fold.get(g.voucher_no);
    if (f && !folded.has(g.voucher_no)) {
      const net = r2(num(g.debit) - num(g.credit) + f.amount);
      folded.set(g.voucher_no, f.amount);
      if (Math.abs(net) < 0.005) continue;
      rowsAll.push({ ...g, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 });
      continue;
    }
    rowsAll.push(g);
  }
  const peNames = Array.from(new Set(rowsAll.filter((r) => r.voucher_type === "Payment Entry").map((r) => r.voucher_no)));
  const PER = "`tabPayment Entry Reference`";
  const [pes, refs] = peNames.length
    ? await Promise.all([
        list<Pe>({ doctype: "Payment Entry", filters: [["name", "in", peNames]], fields: ["name", "payment_type", "reference_no", "party_name", "paid_from", "paid_to", "remarks", "amended_from"] }),
        list<{ name: string; inv: string }>({ doctype: "Payment Entry", filters: [["name", "in", peNames], ["Payment Entry Reference", "reference_doctype", "=", "Sales Invoice"]], fields: ["name", `${PER}.reference_name as inv`] }),
      ])
    : [[], []];
  const peOf = new Map(pes.map((p) => [p.name, p]));
  // ✏️ دفعة اتعملها amend (تصحيح خزنة / تعديل): وقت التسجيل ومين سجّلها = بتوع الدفعة الأصلية (أول واحدة في السلسلة)
  // An amended payment (a treasury fix / an edit): the entry time and who = the ORIGINAL payment's (first in the chain)
  const origin = new Map<string, { owner: string; creation: string }>();
  {
    let want = pes.filter((p) => p.amended_from).map((p) => [p.name, p.amended_from as string] as [string, string]);
    for (let hop = 0; hop < 4 && want.length; hop++) {
      const olds = await list<{ name: string; owner: string; creation: string; amended_from: string | null }>({ doctype: "Payment Entry", filters: [["name", "in", want.map(([, o]) => o)]], fields: ["name", "owner", "creation", "amended_from"] }).catch(() => []);
      const byName = new Map(olds.map((o) => [o.name, o]));
      const next: [string, string][] = [];
      for (const [pe, old] of want) {
        const o = byName.get(old);
        if (!o) continue;
        origin.set(pe, { owner: o.owner, creation: o.creation });
        if (o.amended_from) next.push([pe, o.amended_from]);
      }
      want = next;
    }
  }
  // 👤 مين سجّلها: يوزر المناديب = المندوب، الداشبورد = اللي في الملاحظة، غير كده الاسم الكامل
  // Who recorded it: the reps' user = the rep, the dashboard = the name in the remark, else the full name
  for (const g of rowsAll) {
    const o = origin.get(g.voucher_no);
    if (o) Object.assign(g, { owner: o.owner, creation: o.creation });
  }
  const owners = Array.from(new Set(rowsAll.map((g) => g.owner).filter(Boolean)));
  // 👤 سجّلها: «Sales App · المندوب» / «Dashboard · aya» / اسم يوزر ERPNext - recorded by
  const actors = await docActors(
    rowsAll.map((g) => ({ name: g.voucher_no, owner: g.owner, remarks: peOf.get(g.voucher_no)?.remarks ?? g.remarks, rep: rep.name }))
  ).catch(() => new Map<string, string>());
  const byOf = (g: Gl) => actors.get(g.voucher_no) ?? (owners.includes(g.owner) ? g.owner.replace(/@.*/, "") : "");
  const url = (doctype: string, name: string) => (forRep ? null : erpDocUrl(doctype, name));
  const invOf = new Map<string, string[]>();
  for (const r of refs) if (r.inv) invOf.set(r.name, [...(invOf.get(r.name) ?? []), r.inv]);

  // يوم الحركة الفعلي: تصحيح فاتورة = يوم الفاتورة - each row's effective day: an invoice correction = the invoice's day
  const corrOf = new Map<string, string>();
  const fixOf = new Map<string, string>();
  const colOf = new Map<string, string>();
  for (const g of rowsAll) {
    const p = peOf.get(g.voucher_no);
    const inv = correctionInvoice({ voucherType: g.voucher_type, paymentType: p?.payment_type, referenceNo: p?.reference_no, remarks: p?.remarks ?? g.remarks, invoices: invOf.get(g.voucher_no) });
    if (inv) corrOf.set(g.voucher_no, inv);
    const fixed = fixedPayment({ voucherType: g.voucher_type, paymentType: p?.payment_type, referenceNo: p?.reference_no });
    if (fixed) fixOf.set(g.voucher_no, fixed);
    const col = correctedCollection({ voucherType: g.voucher_type, paymentType: p?.payment_type, referenceNo: p?.reference_no, remarks: p?.remarks ?? g.remarks });
    if (col) colOf.set(g.voucher_no, col);
  }
  const [invDay, peDay, colDay] = await Promise.all([
    invoiceDates(Array.from(new Set(corrOf.values()))).catch(() => new Map<string, string>()),
    paymentDates(Array.from(new Set(fixOf.values()))).catch(() => new Map<string, string>()),
    collectionDates(Array.from(new Set(colOf.values()))).catch(() => new Map<string, string>()),
  ]);
  const posted = (g: Gl) => String(g.posting_date).slice(0, 10);
  // يوم الفاتورة / الدفعة / التحصيل اللي التصحيح عليه (للملاحظة بس) - the day the correction is for (the note only)
  const forDay = (g: Gl) => {
    const d = invDay.get(corrOf.get(g.voucher_no) ?? "") ?? peDay.get(fixOf.get(g.voucher_no) ?? "") ?? colDay.get(colOf.get(g.voucher_no) ?? "");
    return d && d < posted(g) ? d : posted(g);
  };
  // الكشف ماشي بتاريخ ERPNext (posting date) عشان الرصيد النهائي لأي يوم = رصيد GL في اليوم ده بالظبط
  // The statement follows ERPNext's posting date so any day's closing = the GL balance on that day exactly
  const dayOf = posted;
  const net = (g: Gl) => num(g.debit) - num(g.credit);
  const rows = rowsAll.filter((g) => dayOf(g) >= from && dayOf(g) <= to);

  const entry = (g: Gl): LedgerEntry => {
    const amount = r2(num(g.debit) - num(g.credit));
    const p = peOf.get(g.voucher_no);
    const raw = String(p?.reference_no ?? "").trim();
    const key = /^\d{0,2}$/.test(raw) ? "" : raw; // "00" / "0" = مرجع فاضي - an empty reference
    const enteredAt = String(g.creation).slice(0, 16);
    const fixed = corrOf.has(g.voucher_no) || fixOf.has(g.voucher_no) || colOf.has(g.voucher_no);
    const base = {
      time: String(g.creation).slice(11, 16),
      pe: g.voucher_no,
      peUrl: url(g.voucher_type, g.voucher_no),
      amount,
      note: "",
      date: dayOf(g),
      enteredAt,
      late: false,
      correction: fixed,
      by: byOf(g),
      balanceAfter: 0,
      docs: [{ doctype: g.voucher_type, name: g.voucher_no, url: url(g.voucher_type, g.voucher_no) }],
      open: forRep ? null : ({ doctype: g.voucher_type, name: g.voucher_no } as LedgerEntry["open"]),
    };
    const moved = forDay(g) !== posted(g) ? ` · ✏️ تصحيح على ${fixOf.has(g.voucher_no) ? "دفعة" : colOf.has(g.voucher_no) ? "تحصيل" : "فاتورة"} يوم ${dm(forDay(g))}` : "";
    const e = entryOf(g, p, key, base, amount);
    // الفاتورة (أو فواتير التحصيل) جنب الدفعة - the invoice(s) beside the payment
    const invs = p ? invOf.get(p.name) ?? [] : [];
    const docs = [...invs.map((name) => ({ doctype: "Sales Invoice", name, url: url("Sales Invoice", name) })), ...e.docs];
    const correction = e.correction || ["fix", "change", "edit"].includes(e.kind);
    // 📅 متأخر: بيع / تحصيل اتسجل بتاريخ قبل يوم تسجيله، أو صرف عليه علامة المتأخر - backdated
    const late = !correction && (((e.kind === "sale" || e.kind === "collection") && posted(g) < enteredAt.slice(0, 10)) || (e.kind === "expense" && /📅 متأخر/.test(g.remarks ?? "")));
    const open: LedgerEntry["open"] = forRep ? null : e.kind === "sale" && invs[0] ? { doctype: "Sales Invoice", name: invs[0] } : e.kind === "expense" && /^EXP-\d+$/.test(e.ref) ? { expense: Number(e.ref.slice(4)) } : e.open;
    // ⚠️ استلام في الخزنة من غير فاتورة ولا تحصيل (الفاتورة مش موجودة) - received with no invoice and no collection
    const orphan = e.kind === "sale" && invs.length === 0 && Math.abs(amount) > 0;
    // 🧾 جزء اتحسب على التسوية (فلوس قديمة في توريد / جزء من غير فاتورة) - a part counted against the تسوية
    const fPart = folded.get(g.voucher_no);
    const tswNote = fPart ? `🧾 ${Math.abs(fPart).toLocaleString("en-US")} منه ${fPart > 0 ? "فلوس قديمة اتحسبت على التسوية" : "اتنقل للتسوية"}` : "";
    const baseNote = orphan ? `⚠️ دفعة من غير فاتورة${e.note ? ` · ${e.note}` : ""}` : e.note;
    const out = { ...e, docs, correction, late, open, note: [baseNote, tswNote].filter(Boolean).join(" · "), ...(fPart ? { tasweya: fPart } : {}) };
    return moved ? { ...out, note: `${out.note}${moved}`.replace(/^ · /, "") } : out;
  };
  const entryOf = (g: Gl, p: Pe | undefined, key: string, base: Omit<LedgerEntry, "kind" | "party" | "ref">, amount: number): LedgerEntry => {
    if (p?.payment_type === "Receive") {
      if (/^COL-/.test(key)) return { ...base, kind: "collection", party: p.party_name ?? "", ref: key, note: splitNote(p.remarks ?? "") ?? "" };
      return { ...base, kind: "sale", party: p.party_name ?? "", ref: (invOf.get(p.name) ?? []).join("، ") || key };
    }
    if (p?.payment_type === "Internal Transfer") {
      if (/^fix-/.test(key)) return { ...base, kind: "fix", party: "تصحيح من الخزينة الرئيسية", ref: key.slice(4), note: "نقدي اتسجل في الخزينة الرئيسية بالغلط" };
      if (/^paychg-/.test(key)) return { ...base, kind: "change", party: shortAcc(amount > 0 ? p.paid_from : p.paid_to), ref: /فاتورة (\S+)/.exec(p.remarks ?? "")?.[1] ?? key, note: "تغيير طريقة دفع (الإدارة)" };
      if (amount < 0 && p.paid_to === main.account) return { ...base, kind: "settlement", party: "الخزينة الرئيسية", ref: key, note: "", remark: (p.remarks ?? "").split("\n")[0].slice(0, 200) };
      return { ...base, kind: amount > 0 ? "in" : "out", party: shortAcc(amount > 0 ? p.paid_from : p.paid_to), ref: key, note: (p.remarks ?? "").split("\n")[0].slice(0, 120) };
    }
    // ✏️ قيد تعديل فاتورة (مدفوع ← آجل): الفلوس طلعت من الخزنة - an invoice-edit JE (paid → credit): money out of the box
    const tn = g.voucher_type === "Journal Entry" ? tasweyaNote(g.remarks) : null;
    if (tn?.kind === "opening") return { ...base, kind: "out", party: "🧾 التسوية", ref: g.voucher_no, note: "📦 اللي كان في الخزنة قبل البداية اتنقل للتسوية" };
    if (tn?.kind === "return") return { ...base, kind: "in", tasweyaReturn: true, party: "🧾 التسوية", ref: g.voucher_no, note: (g.remarks ?? "").split("\n")[0].replace(/^Note:\s*/, "").slice(0, 120) };
    const editInv = /تعديل فاتورة (\S+)/.exec(g.remarks ?? "")?.[1];
    const exp = g.voucher_type === "Journal Entry" ? expenseRemark(g.remarks) : null;
    if (exp) return { ...base, kind: "expense", party: exp.type, ref: exp.no || g.voucher_no, note: exp.late ? `${exp.reason} · ${exp.late}` : exp.reason };
    if (g.voucher_type === "Journal Entry" && editInv) return { ...base, kind: "edit", party: g.party || "", ref: editInv, note: "مدفوع ← آجل (الفلوس ما وصلتش)" };
    return { ...base, kind: amount > 0 ? "in" : "out", party: g.party || shortAcc(g.against ?? ""), ref: g.voucher_no, note: (g.remarks ?? "").split("\n")[0].slice(0, 120) };
  };

  let list_ = rows;
  // رصيد أول الفترة = رصيد GL قبل أول يوم - the opening = the GL balance before the first day
  let opening = r2(num(openingRaw) + rowsAll.filter((g) => dayOf(g) < from).reduce((s, g) => s + net(g), 0));
  // من آخر تصفير: اللي قبله (وهو نفسه) جوه الرصيد الافتتاحي - since the last settlement: it and what came before are the opening
  if (range === "settle" && lastSettlement) {
    const cut = rows.findIndex((g) => g.voucher_no === lastSettlement.pe);
    if (cut >= 0) {
      opening = r2(rows.slice(0, cut + 1).reduce((s, g) => s + num(g.debit) - num(g.credit), opening));
      list_ = rows.slice(cut + 1);
    }
  }
  if (range !== "settle") list_ = [...list_].sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || String(a.creation).localeCompare(String(b.creation)));
  const totals: Record<LedgerKind, number> = { sale: 0, collection: 0, fix: 0, settlement: 0, change: 0, edit: 0, expense: 0, in: 0, out: 0 };
  const days: LedgerDay[] = [];
  let running = opening;
  for (const g of list_) {
    const date = dayOf(g);
    let day = days[days.length - 1];
    if (!day || day.date !== date) {
      day = { date, opening: running, entries: [], in: 0, out: 0, closing: running };
      days.push(day);
    }
    const e = entry(g);
    e.balanceAfter = r2(running + e.amount);
    day.entries.push(e);
    if (e.amount >= 0) day.in = r2(day.in + e.amount);
    else day.out = r2(day.out - e.amount);
    running = r2(running + e.amount);
    day.closing = running;
    totals[e.kind] = r2(totals[e.kind] + e.amount);
  }
  return {
    rep: { id: rep.id, name: rep.name },
    account,
    range,
    from,
    to,
    start,
    preSystem: r2(num(preSystem)),
    sinceStart: r2(balance - num(preSystem)),
    balance,
    future: r2(balance - num(upToToday)),
    opening,
    closing: running,
    totals,
    days,
    lastSettlement,
    erpClosing: r2(num(erpClosingRaw)),
    forRep,
    generatedAt: new Date().toISOString(),
  };
}
