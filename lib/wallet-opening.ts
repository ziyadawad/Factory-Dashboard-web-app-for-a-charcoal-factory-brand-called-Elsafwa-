// ➕ رصيد افتتاحي على محفظة / بنك / خزنة (الأدمن بس): قيد يومية معتمد بسطرين — المحفظة مدين، و«من حساب» اللي الأدمن اختاره دائن. المفتاح في
// cheque_no، فالضغطتين / الإعادة عمرها ما تعمل قيدين. 🔒 الخزينة الرئيسية: للمحافظ بس ومن نفس باب «تدخيل خزنة» (erpTreasuryJournal)، ولخزن
// المناديب والمصنع ممنوعة (ليها «⬆️ توريد»)
// An opening balance on a wallet / bank / box (the admins only): a submitted two-line Journal Entry — the wallet debited, the account the
// admin picked credited. The key sits in cheque_no, so a double click / a retry never posts twice. The main treasury: for wallets only,
// through the existing treasury-entry door (erpTreasuryJournal); refused for the reps' and factory's boxes
import { dashboardConfig } from "@/config/dashboard.config";
import { isDay } from "./cairo-day";
import { patchControl } from "./control-store";
import { erpBalanceOn, erpDocUrl, erpOpeningJournal, erpOutcomeUnknown, erpPost, erpToday, erpTreasuryJournal, ErpUnavailableError, TREASURY_KEY } from "./erp";
import { treasuryStart } from "./rep-ledger";
import { paymentSetup } from "./rep-sales";
import { treasuryAccounts } from "./rep-treasury";
import { byKey, EntryError, findParties, known } from "./treasury-entry";
import { shortName, type EntryAccount } from "./treasury-entry-types";
import { mainTreasuryAccount } from "./wallet-holding";
import type { OpeningOptions, OpeningPreview, OpeningResult, OpeningTarget } from "./wallet-opening-types";

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

async function targetOf(raw: unknown): Promise<OpeningTarget & { account: string; label: string }> {
  const { kind, id } = (raw ?? {}) as Partial<OpeningTarget>;
  if (kind === "wallet") {
    const w = dashboardConfig.wallets.accounts.find((a) => a.accountNumber === id);
    const account = w && (await paymentSetup()).accounts.get(w.accountNumber);
    if (!w) throw new EntryError("المحفظة مش موجودة", 404);
    if (!account) throw new EntryError(`الحساب ${w.accountNumber} (${w.label}) مش موجود في ERPNext`, 404);
    return { kind, id: w.accountNumber, account, label: w.label };
  }
  const box = kind === "box" ? (await treasuryAccounts()).reps.find((r) => r.repId === id) : undefined;
  if (!box) throw new EntryError("الخزنة مش موجودة", 404);
  if (!box.account) throw new EntryError(box.problem ?? "الخزنة ملهاش حساب", 409);
  return { kind: "box", id: box.repId, account: box.account, label: `خزنة ${box.repName}` };
}
async function accountsFor(t: { kind: string; account: string }): Promise<{ company: string; accounts: EntryAccount[] }> {
  const k = await known();
  const main: EntryAccount = { name: k.treasury, used: 0, party: null, parties: [], costCenter: k.accounts[0]?.costCenter ?? k.costCenters[0] ?? "" };
  return { company: k.company, accounts: [...(t.kind === "wallet" ? [main] : []), ...k.accounts.filter((a) => a.name !== t.account)] };
}

export async function openingOptions(target: OpeningTarget): Promise<OpeningOptions> {
  const today = erpToday();
  const t = await targetOf(target);
  const [{ accounts }, balance] = await Promise.all([accountsFor(t), erpBalanceOn(t.account, today)]);
  return { today, min: t.kind === "box" ? treasuryStart() : null, account: t.account, balance: r2(balance), accounts };
}

async function plan(raw: Record<string, unknown>) {
  const today = erpToday();
  const t = await targetOf(raw.target);
  const date = String(raw.date ?? "");
  if (!isDay(date)) throw new EntryError("اختار التاريخ");
  if (date > today) throw new EntryError("مينفعش تاريخ بعد النهارده");
  if (t.kind === "box" && date < treasuryStart()) throw new EntryError(`الخزنة بدأت يوم ${treasuryStart()} — مينفعش تاريخ قبله`);
  const amount = r2(Number(raw.amount));
  if (!(amount > 0) || amount > 50_000_000) throw new EntryError("اكتب المبلغ");
  const key = String(raw.key ?? "");
  if (!TREASURY_KEY.test(key)) throw new EntryError("طلب غلط");
  const { company, accounts } = await accountsFor(t);
  if (t.kind === "box" && raw.from === mainTreasuryAccount()) throw new EntryError("🔒 الخزينة الرئيسية مقفولة على خزن المناديب والمصنع — اختار حساب تاني");
  const from = accounts.find((a) => a.name === raw.from);
  if (!from) throw new EntryError("اختار «من حساب»");
  const partyId = from.party ? String(raw.party ?? "").slice(0, 140) : "";
  if (from.party && !partyId) throw new EntryError("اختار الطرف");
  const [person] = from.party ? await findParties(from.party, null, [partyId]) : [];
  if (from.party && !person) throw new EntryError("الطرف مش موجود أو متعطل");
  const typed = String(raw.note ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const note = `➕ رصيد افتتاحي — ${t.label}${typed ? ` — ${typed}` : ""}`;
  const [toBal, fromBal, before] = await Promise.all([
    erpBalanceOn(t.account, today), erpBalanceOn(from.name, today),
    erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", {
      doctype: "Journal Entry", fields: ["name"], limit_page_length: 3,
      filters: [["docstatus", "=", 1], ["user_remark", "like", "%➕ رصيد افتتاحي%"], ["cheque_no", "!=", key], ["Journal Entry Account", "account", "=", t.account], ["Journal Entry Account", "debit", ">", 0]],
    }).then((r) => r.message ?? []),
  ]);
  const warnings: string[] = [];
  if (before.length) warnings.push(`فيه رصيد افتتاحي متسجل قبل كده على ${t.label} (${before.map((b) => b.name).join("، ")})`);
  if (from.name === mainTreasuryAccount() && fromBal < amount) warnings.push(`الخزينة الرئيسية هتبقى بالسالب: ${r2(fromBal - amount).toLocaleString("en-US")} ج.م`);
  const preview: OpeningPreview = {
    date, amount, debit: t.account, credit: from.name, party: person?.name ?? null, note, warnings,
    target: { before: r2(toBal), after: r2(toBal + amount) }, from: { before: r2(fromBal), after: r2(fromBal - amount) },
  };
  return { t, from, partyId: partyId || null, key, company, preview };
}
export const previewOpening = async (raw: Record<string, unknown>): Promise<OpeningPreview> => (await plan(raw)).preview;

export async function saveOpening(raw: Record<string, unknown>): Promise<OpeningResult & { again: boolean; label: string; preview: OpeningPreview }> {
  const { t, from, partyId, key, company, preview } = await plan(raw);
  const done = (name: string, again: boolean) => ({ name, url: erpDocUrl("Journal Entry", name), again, label: t.label, preview });
  const made = await byKey(key); // نفس الطلب تاني = نفس القيد - the same request again = the same entry
  if (made) return done(made, true);
  const side = (dr: boolean) => ({ debit_in_account_currency: dr ? preview.amount : 0, credit_in_account_currency: dr ? 0 : preview.amount, cost_center: from.costCenter });
  const doc = {
    doctype: "Journal Entry", voucher_type: "Journal Entry", company, posting_date: preview.date, docstatus: 1, cheque_no: key, cheque_date: preview.date, user_remark: preview.note,
    accounts: [
      { account: t.account, against_account: partyId ?? from.name, ...side(true) },
      { account: from.name, ...(from.party ? { party_type: from.party, party: partyId } : {}), against_account: t.account, ...side(false) },
    ],
  };
  try {
    return done(from.name === mainTreasuryAccount() ? await erpTreasuryJournal({ other: t.account, party: null }, doc) : await erpOpeningJournal({ target: t.account, other: from.name, party: partyId }, doc), false);
  } catch (e) {
    if (!(e instanceof ErpUnavailableError) && !erpOutcomeUnknown(e)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    const name = await byKey(key);
    if (!name) throw new EntryError("ERPNext مردش — اضغط حفظ تاني (مش هتتسجل مرتين)", 502);
    return done(name, false);
  }
}

// 📱 رقم المحفظة (فاضي = امسحه) - the wallet's phone number (empty = remove it)
export async function saveWalletPhone(raw: Record<string, unknown>, by: string): Promise<{ label: string; phone: string }> {
  const w = dashboardConfig.wallets.accounts.find((a) => a.accountNumber === raw.wallet && a.phoneEditable);
  if (!w) throw new EntryError("المحفظة دي رقمها مش بيتعدّل من هنا");
  const phone = String(raw.phone ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[\s-]/g, "");
  if (phone && !/^01[0125]\d{8}$/.test(phone)) throw new EntryError("الرقم لازم 11 رقم ويبدأ بـ 010 / 011 / 012 / 015");
  await patchControl("wallet_phones", { [w.accountNumber]: phone ? [phone] : null }, by);
  return { label: w.label, phone };
}
export { shortName };
