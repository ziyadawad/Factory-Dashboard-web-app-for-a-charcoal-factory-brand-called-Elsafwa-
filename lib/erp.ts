import { AsyncLocalStorage } from "node:async_hooks";
import { dashboardConfig } from "@/config/dashboard.config";
import { stampDoc } from "./actor-context";
import { VIEW_AS_BLOCKED } from "./view-as";
import { viewAsNow } from "./view-as-server";
import { cairoToday } from "./cairo-day";
import { mainTreasuryAccount } from "./wallet-holding";
import { fixCasuarina } from "./casuarina";
import { buildItemMaps, EMPTY_MAPS, translateBody, translateResponse, translateUrl, type ItemMaps } from "./item-identity";
// اتصال ERPNext - ERPNext connection
// السيرفر بس: المفاتيح بتتقري من process.env (من غير NEXT_PUBLIC_) فعمرها ما بتوصل للمتصفح
// Server only: keys are read from process.env (no NEXT_PUBLIC_ prefix) so they never reach the browser
// Only import this file from server code (lib/data-source.ts -> app/api/dashboard/route.ts)

const TIMEOUT_MS = 8000;
// مهلة أقصر لطلبات معينة (تطبيق المناديب = 6 ثواني ومعاها إعادة) من غير ما نلمس باقي الداشبورد
// A shorter timeout for some requests (the rep app = 6 s, with retries) without touching the rest of the dashboard
const timeoutScope = new AsyncLocalStorage<number>();
export const withErpTimeout = <T>(ms: number, run: () => Promise<T>): Promise<T> => timeoutScope.run(ms, run);

export class ErpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErpError";
  }
}

function erpSettings() {
  const url = process.env.FACTORY_API_URL;
  const key = process.env.FACTORY_API_KEY;
  const secret = process.env.FACTORY_API_SECRET;
  if (!url || !key || !secret) {
    throw new ErpError("FACTORY_API_URL / FACTORY_API_KEY / FACTORY_API_SECRET are not all set");
  }
  return { baseUrl: url.replace(/\/+$/, ""), auth: `token ${key}:${secret}` };
}

// رابط مستند في ERPNext (للزرار "افتح في ERPNext") - a document's ERPNext desk link
export function erpDocUrl(doctype: string, name: string): string {
  const slug = doctype.toLowerCase().replace(/ /g, "-");
  if (doctype === "Item") name = itemMaps?.maps.toActual.get(name) ?? name; // اللينك بالكود اللي في ERPNext - the link uses ERPNext's own code
  return `${erpSettings().baseUrl}/app/${slug}/${encodeURIComponent(name)}`;
}

// GET على ERPNext ويرجع الـ JSON - GET from ERPNext and return the parsed JSON
// path مثلا "/api/method/frappe.auth.get_logged_user" - params بتتحط في الـ query string
export async function erpGet<T = unknown>(
  path: string,
  params: Record<string, string | number> = {}
): Promise<T> {
  const { baseUrl } = erpSettings();
  const url = new URL(baseUrl + path);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  return erpRequest<T>(path, url, {});
}

// POST على ERPNext بـ JSON body - للطلبات الطويلة اللي مش هتيجي في الـ URL
// POST a JSON body to ERPNext - for requests too long to fit in a URL
export async function erpPost<T = unknown>(path: string, body: Record<string, unknown>): Promise<T> {
  const { baseUrl } = erpSettings();
  return erpRequest<T>(path, new URL(baseUrl + path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// إنشاء مستند في ERPNext - محاولة واحدة بس (الإعادة بعد timeout ممكن تعمل نسختين من نفس الطرحة)
// Create a document in ERPNext - one attempt only (retrying after a timeout could create the same exit twice)
export async function erpInsert<T = Record<string, unknown>>(doctype: string, doc: Record<string, unknown>): Promise<T> {
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent(doctype)}`;
  try {
    const body = await erpAttempt<{ data: T }>(path, new URL(baseUrl + path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(doc),
    });
    return body.data;
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  }
}

// مسح مستند من ERPNext (DELETE /api/resource/<doctype>/<name>) - محاولة واحدة - delete a document (one attempt)
// عميل عليه أي حركة (حتى الملغية) = مينفعش يتمسح، بيرجع خطأ قبل ما يوصل ERPNext - a customer with any transaction (even
// cancelled) cannot be deleted: refused before reaching ERPNext
export async function customerTransactions(name: string): Promise<Record<string, number>> {
  const party: Record<string, unknown[]> = {
    "Sales Invoice": [["customer", "=", name]],
    "Payment Entry": [["party_type", "=", "Customer"], ["party", "=", name]],
    "Journal Entry": [["Journal Entry Account", "party_type", "=", "Customer"], ["Journal Entry Account", "party", "=", name]],
    "Delivery Note": [["customer", "=", name]],
    "Sales Order": [["customer", "=", name]],
  };
  const out: Record<string, number> = {};
  for (const [doctype, filters] of Object.entries(party)) {
    const { message } = await erpPost<{ message: { n: number }[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields: ["count(distinct `tab" + doctype + "`.name) as n"], limit_page_length: 0 });
    const n = Number(message?.[0]?.n ?? 0);
    if (n) out[doctype] = n;
  }
  return out;
}
export async function erpDelete(doctype: string, name: string): Promise<void> {
  if (TRANSACTION_DOCTYPES.includes(doctype)) throw new ErpWriteBlocked(`🔒 الداشبورد عمره ما يمسح ${doctype}`);
  if (doctype === "Customer") {
    const linked = await customerTransactions(name);
    if (Object.keys(linked).length) throw new ErpWriteBlocked(`🔒 مينفعش يتمسح — عليه ${Object.entries(linked).map(([d, n]) => `${n} ${d}`).join("، ")}`);
  }
  if (doctype === "Employee" && (await erpGetRaw("Employee", name)).status !== "Left") throw new ErpWriteBlocked("🔒 الموظف لازم يكون ساب الشغل الأول");
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`;
  const key = `${doctype}/${name}`;
  deleteChecked.add(key);
  try {
    await erpAttempt(path, new URL(baseUrl + path), { method: "DELETE" });
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  } finally {
    deleteChecked.delete(key);
  }
}

// 🗑️ سجل HR لموظف ساب الشغل: إلغاء (لو معتمد) وبعدين مسح. الأنواع دي بس، ومتسجل على الموظف ده بالظبط. المستندات المحاسبية مش هنا خالص
// An HR record of an employee who left: cancel (when submitted), then delete. These types only, and really theirs. Never an accounting document
// بند المرتب وهيكله: إعدادات HR من غير قيود، وبيتمسحوا بس لو مفيش عليه حاجة محاسبية - salary items / structure: HR settings with no ledger entries
// قسيمة المرتب: اللي مش مترحّلة على الحسابات بس (بتتفحص تحت) - a salary slip: only one not posted to the accounts (checked below)
const HR_RECORDS = new Set(["Salary Slip", "Additional Salary", "Salary Structure Assignment", "Attendance", "Employee Checkin", "Attendance Request", "Leave Application", "Compensatory Leave Request", "Leave Allocation", "Shift Request", "Shift Assignment", "File"]);
const leftSeen = new Map<string, number>(); // اتأكدنا إنه ساب الشغل من أقل من 20 ثانية - seen as Left under 20 s ago
export async function erpDeleteHrRecord(employee: string, doctype: string, name: string): Promise<void> {
  if (!HR_RECORDS.has(doctype)) throw new ErpWriteBlocked(`🔒 مسح ${doctype} مش مسموح`);
  if (Date.now() - (leftSeen.get(employee) ?? 0) > 20_000) {
    if ((await erpGetRaw("Employee", employee)).status !== "Left") throw new ErpWriteBlocked("🔒 الموظف لازم يكون ساب الشغل الأول");
    leftSeen.set(employee, Date.now());
  }
  const doc = await erpGetRaw(doctype, name);
  if (doctype === "File" ? doc.attached_to_doctype !== "Employee" || doc.attached_to_name !== employee : doc.employee !== employee) throw new ErpWriteBlocked(`🔒 ${doctype} ${name} مش بتاع الموظف ده`);
  if (doctype === "Salary Slip" && (doc.journal_entry || Number((await erpPost<{ message: number }>("/api/method/frappe.client.get_count", { doctype: "Journal Entry", filters: [["docstatus", "=", 1], ["Journal Entry Account", "reference_name", "in", [name, String(doc.payroll_entry || name)]]] })).message) > 0))
    throw new ErpWriteBlocked(`🔒 القسيمة ${name} مترحّلة على الحسابات`);
  const { baseUrl } = erpSettings();
  const key = `${doctype}/${name}`;
  hrDeleteChecked.add(key);
  try {
    const cancel = "/api/method/frappe.client.cancel";
    if (Number(doc.docstatus) === 1) await erpAttempt(cancel, new URL(baseUrl + cancel), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doctype, name }) });
    const path = `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`;
    await erpAttempt(path, new URL(baseUrl + path), { method: "DELETE" });
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  } finally {
    hrDeleteChecked.delete(key);
  }
}

// الأخطاء اللي تستاهل إعادة: مفيش رد / timeout / 429 / 5xx. الـ 401 و403 مش بيتعادوا (المفتاح أو الصلاحية غلط)
// Worth a retry: no answer / timeout / 429 / 5xx. 401 and 403 are never retried (bad key or missing permission)
const RETRY_DELAYS_MS = [400, 1200];

class RetryableError extends ErpError {}

async function erpRequest<T>(path: string, url: URL, init: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await erpAttempt<T>(path, url, init);
    } catch (error) {
      if (!(error instanceof RetryableError) || attempt >= RETRY_DELAYS_MS.length) {
        throw error instanceof RetryableError ? new ErpError(error.message) : error;
      }
      console.warn(`[erp] ${error.message} - retry ${attempt + 1} in ${RETRY_DELAYS_MS[attempt]}ms`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

// ===== 🔒 قفل الكتابة بيوزر الداشبورد (FACTORY_API_*) =====
// الداشبورد عمره ما يلغي / يعمل submit / amend / يمسح أي حركة (فواتير، دفعات، قيود، أذون تسليم، حركات مخزن، أوامر بيع)، ولا يغيّر
// Customer Group (ERPNext بينسخه على كل فواتير العميل). المسموح:
//  - تعديل خانات Customer / Address / Contact (من غير docstatus / name / customer_group)، وقفل عميل (Customer.disabled)
//  - عمل Address / Contact / Territory جديد، وسجلات الإنتاج (Kiln Exit / Trolley)
//  - دمج عميل في عميل (rename_doc + merge على Customer بس، ومن erpMergeCustomer بس: لو عليه حركات ممنوع)
//  - مسح Customer (بس لو مفيش عليه ولا حركة — erpDelete بيتأكد الأول) أو Address / Contact
// أي حاجة تانية بترجع خطأ قبل ما توصل ERPNext
// 🔒 The dashboard user's write lock: the dashboard never cancels / submits / amends / deletes any transaction, and never
// changes a Customer Group (ERPNext copies it onto all the customer's invoices). Allowed: Customer / Address / Contact field
// updates (never docstatus / name / customer_group) incl. disabling a customer; new Address / Contact / Territory and the
// production records; merging a customer into another (rename_doc + merge on Customer, through erpMergeCustomer only:
// refused when it has transactions); deleting a Customer (only with no transactions — erpDelete checks first) or an Address /
// Contact. Anything else fails before reaching ERPNext
export const TRANSACTION_DOCTYPES = ["Sales Invoice", "Payment Entry", "Journal Entry", "Delivery Note", "Stock Entry", "Sales Order", "Stock Reconciliation"];
const SET_VALUE_DOCTYPES = new Set(["Customer", "Address", "Contact"]);
// customer_group: لما بيتغير ERPNext بينسخه على كل فواتير العميل (حتى الملغية) - ERPNext copies it onto all of the customer's invoices
const FORBIDDEN_FIELDS = new Set(["docstatus", "name", "amended_from", "is_cancelled", "customer_group"]);
// Customer جديد (من «➕ عميل جديد»: عميل جديد مفيش عليه حركات) - a new Customer (from «➕ عميل جديد»: no transactions yet)
const INSERT_DOCTYPES = new Set(["Address", "Contact", "Territory", "Kiln Exit", "Trolley", "Customer"]);
// Employee: اللي ساب الشغل بس (erpDelete بيتأكد) - only one who left (erpDelete checks)
const DELETE_DOCTYPES = new Set(["Customer", "Address", "Contact", "Employee"]);
// الطرق اللي بتقرا بس (POST عشان الطلب طويل) - read-only methods (POST because the request is long)
// get_submitted_linked_docs: قراية بس (المستندات المعتمدة المربوطة، لمعاينة الإلغاء) - read only (linked submitted docs, for the cancel preview)
const READ_METHODS = /^\/api\/method\/(frappe\.client\.(get_list|get|get_count|get_value|has_permission)|frappe\.desk\.form\.load\.getdoctype|frappe\.auth\.get_logged_user|frappe\.desk\.reportview\.get|frappe\.desk\.form\.linked_with\.get_submitted_linked_docs)$/;
export class ErpWriteBlocked extends Error {}
// 🧮 حساب تكلفة خامات التعبئة (erpMaterialsCost): دالة ERPNext بتحسب في الذاكرة على مستند مش محفوظ ومبتكتبش حاجة - the packing
// materials' cost: an ERPNext method that computes in memory on an unsaved document and writes nothing
const costChecked = new Set<string>();
const costAsked = (path: string, init: RequestInit) => path === "/api/method/run_doc_method" && typeof init.body === "string" && costChecked.has(init.body);
function guardWrite(path: string, init: RequestInit) {
  const method = (init.method ?? "GET").toUpperCase();
  if (method === "GET") return;
  const plain = decodeURIComponent(path.split("?")[0]);
  if (READ_METHODS.test(plain) || costAsked(plain, init)) return;
  // 📁 رفع ملف على موظف: من erpUploadEmployeeFile بس - a file on an employee: through erpUploadEmployeeFile only
  if (method === "POST" && plain === "/api/method/upload_file" && init.body instanceof FormData && uploadChecked.has(init.body)) return;
  let body: Record<string, unknown> = {};
  try {
    body = typeof init.body === "string" ? JSON.parse(init.body) : {};
  } catch {}
  // 🚚 تحميل / تفريغ عربية مندوب: Stock Entry جديد (Material Transfer) بيتعمل ويتعمله submit في نفس الطلب، من
  // erpCreateVanTransfer بس، وبين عربية مندوب ومخزن مسموح بس - a NEW van load / unload Stock Entry (created and submitted
  // in one insert), through erpCreateVanTransfer only, between a rep's van and an allowed warehouse only
  const resource = /^\/api\/resource\/([^/]+)(\/[^/]+)?$/.exec(plain);
  if (method === "POST" && resource && !resource[2] && resource[1] === "Stock Entry" && vanTransferChecked.has(vanMarkerOf(body)) && vanTransferProblem(body) === null) return;
  // 💼 تحويل داخلي بين خزنة مندوب والخزينة الرئيسية (تصفير / تصحيح): Payment Entry جديد Internal Transfer بس، من
  // erpInternalTransfer بس - a NEW Internal Transfer between a rep's cash box and the main treasury, through erpInternalTransfer only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Payment Entry" && internalChecked.has(String(body.reference_no ?? "")) && internalProblem(body) === null) return;
  // ✏️ تعديل فاتورة (خصم / مدفوع ← آجل): Journal Entry جديد بس، من erpEditJournal بس - a NEW Journal Entry, through erpEditJournal only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && jeChecked.has(String(body.cheque_no ?? "")) && editJeProblem(body) === null) return;
  // 🧾 التسوية: قيد بين خزنة مندوب وحساب التسوية بتاعه بس (سطرين)، من erpTasweyaJournal بس - a JE between a rep's box and
  // HIS تسوية account only (two lines), through erpTasweyaJournal only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && tasweyaChecked.has(String(body.cheque_no ?? "")) && tasweyaJeProblem(body) === null) return;
  // 🧾 حساب "تسوية خزنة - <المندوب>" جديد تحت نفس مجموعة خزن المناديب، من erpCreateTasweyaAccount بس - a NEW
  // "تسوية خزنة - <rep>" account under the reps' boxes group, through erpCreateTasweyaAccount only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Account" && accountChecked.has(String(body.account_name ?? "")) && tasweyaAccountProblem(body) === null) return;
  // 🔎 "فروقات خزن المناديب - تحت المراجعة" + قيد بينه وبين خزنة مندوب واحدة بس، من erpCreateBoxDiffAccount / erpBoxDiffJournal بس
  // The box-differences holding account + a JE between it and ONE rep box only, through those two functions only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Account" && diffAccountChecked && boxDiffAccountProblem(body) === null) return;
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && boxDiffChecked.has(String(body.cheque_no ?? "")) && boxDiffJeProblem(body) === null) return;
  // 📋 مطابقة مديونيات العملاء + حساب «تحت التأكيد» لمحفظة: من erpCreateSetupAccount / erpDebtMatchJournal بس
  // Matching customer debts + a wallet's holding account: through erpCreateSetupAccount / erpDebtMatchJournal only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Account" && setupAccountChecked && setupAccountProblem(body) === null) return;
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && debtMatchProblem(body) === null) return;
  if (method === "POST" && resource && !resource[2] && resource[1] === "Mode of Payment" && walletModeProblem(body) === null) return;
  // ➕ «رصيد افتتاحي» على محفظة / خزنة: من erpOpeningJournal بس (الخزينة الرئيسية ممنوعة فيه) - an opening balance on a wallet / box:
  // through erpOpeningJournal only (never the main treasury)
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && openingProblem(body) === null) return;
  // 💳 المدينون المتنوعون (دفع / صرف / تسوية): قيد جديد بسطرين، من erpDebtorJournal بس - sundry debtors (repay / give / settle): a
  // NEW two-line JE, through erpDebtorJournal only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && debtorProblem(body) === null) return;
  // ➕ «تدخيل خزنة»: قيد جديد من erpTreasuryJournal بس - a treasury entry: a NEW JE through erpTreasuryJournal only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Journal Entry" && treasuryProblem(body) === null) return;
  // 🛡️ إلغاء من صفحة الأدمن بس (سجل العمليات، بعد المعاينة وكتابة "تأكيد"): من erpAdminCancel بس
  // A cancel from the admin page only (the operations log, after the preview and typing "تأكيد"): through erpAdminCancel only
  if (method === "POST" && plain === "/api/method/frappe.client.cancel" && cancelChecked.has(`${body.doctype}/${body.name}`)) return;
  if (method === "POST" && plain === "/api/method/frappe.client.cancel" && hrDeleteChecked.has(`${body.doctype}/${body.name}`)) return;
  if (method === "DELETE" && resource?.[2] && hrDeleteChecked.has(`${resource[1]}/${resource[2].slice(1)}`)) return;
  // 📅 تغيير تاريخ عملية (الأدمن بس): نسخة amend من مستند اتلغى، بنفس الجسم بالظبط اللي erpAmendMoved جهّزه - a date move
  // (admin only): the amend copy of a cancelled doc, exactly the body erpAmendMoved prepared
  if (method === "POST" && resource && !resource[2] && amendOk(resource[1], body, init)) return;
  // 💲 سعر بيع من صفحة «إدارة المصنع»: Item Price جديد بس (قايمة البيع بس)، من erpAddSellingPrice بس - a selling price from the
  // control page: a NEW Item Price only (the selling list only), through erpAddSellingPrice only
  if (method === "POST" && resource && !resource[2] && resource[1] === "Item Price" && priceChecked.has(priceKeyOf(body)) && sellingPriceProblem(body) === null) return;
  // 📦 تاب «المخزن والإنتاج» (الأدمن بس): مستند مخزن / صنف جديد، بنفس الجسم بالظبط اللي erpStockDoc / erpCreateItem فحصوه
  // The "stock and production" tab (admin only): a NEW stock document / item, exactly the body erpStockDoc / erpCreateItem checked
  if (method === "POST" && resource && !resource[2] && typeof init.body === "string" && newDocChecked.has(`${resource[1]}|${init.body}`)) return;
  // ⚖️ وحدات البيع بالوزن: الطلب بالظبط من erpSellUnit بس - the by-weight selling units: that exact request, through erpSellUnit only
  if (sellUnitChecked.has(`${plain}|${init.body}`)) return;
  // أي حاجة على حركة (إلغاء / submit / amend / مسح / تعديل) ممنوعة - anything on a transaction is refused
  const doctype = String(body.doctype ?? /^\/api\/resource\/([^/]+)/.exec(plain)?.[1] ?? "");
  if (TRANSACTION_DOCTYPES.includes(doctype)) throw new ErpWriteBlocked(`🔒 الداشبورد عمره ما يلمس ${doctype} (${method} ${plain})`);
  if (plain === "/api/method/frappe.client.set_value") {
    const fields = typeof body.fieldname === "string" ? [body.fieldname] : Object.keys((body.fieldname as Record<string, unknown>) ?? {});
    if (SET_VALUE_DOCTYPES.has(doctype) && fields.length && fields.every((f) => !FORBIDDEN_FIELDS.has(f)) && (doctype === "Customer" || !fields.includes("disabled")))
      return;
    // 👤 موظف: خاناته المسموحة بس، ومن erpUpdateEmployee بس - an employee: the allowed fields only, through erpUpdateEmployee only
    if (doctype === "Employee" && employeeChecked.has(String(body.name)) && fields.length && fields.every((f) => EMPLOYEE_FIELDS.has(f))) return;
    if (doctype === "Item" && itemOffChecked.has(String(body.name)) && fields.length === 1 && fields[0] === "disabled") return;
    if (doctype === "Item Price" && priceEditChecked.has(String(body.name)) && fields.length === 1 && fields[0] === "price_list_rate") return;
    // 🌲 اسم ووصف صنف «جازوارينا»: من erpFixCasuarinaItemText بس - a «جازوارينا» item's name and description: through erpFixCasuarinaItemText only
    if (doctype === "Item" && itemRenameChecked.has(`text:${body.name}`) && fields.length && fields.every((f) => f === "item_name" || f === "description")) return;
    // حالة الفرن (لوحة الإنتاج): Workstation.status بس - a kiln's status (production page): Workstation.status only
    if (doctype === "Workstation" && fields.length === 1 && fields[0] === "status") return;
    // تعديل طرحة (شاشة الأوبريتر): Kiln Exit مسودة بس، ومن erpEditKilnExit بس - a batch edit: a draft Kiln Exit, through erpEditKilnExit only
    if (doctype === "Kiln Exit" && kilnExitChecked.has(String(body.name)) && fields.length && fields.every((f) => KILN_EXIT_EDIT_FIELDS.has(f))) return;
    throw new ErpWriteBlocked(`🔒 الداشبورد مش مسموحله يعدّل ${doctype} (${fields.join(", ")})`);
  }
  // الدمج: Customer في Customer بس - merging: Customer into Customer only
  if (plain === "/api/method/frappe.client.rename_doc" && doctype === "Customer" && (body.merge === 1 || body.merge === true) && mergeChecked.has(`${body.old_name}→${body.new_name}`)) return;
  // 🌲 تصحيح «جازوارينا» في كود صنف: من erpRenameCasuarinaItem بس - the «جازوارينا» fix of an item code: through erpRenameCasuarinaItem only
  if (plain === "/api/method/frappe.client.rename_doc" && doctype === "Item" && !body.merge && itemRenameChecked.has(`${body.old_name}→${body.new_name}`)) return;
  const res = /^\/api\/resource\/([^/]+)(\/[^/]+)?$/.exec(plain);
  if (method === "POST" && res && !res[2] && INSERT_DOCTYPES.has(res[1])) return;
  if (method === "DELETE" && res && res[1] === "Item" && res[2] && itemOffChecked.has(res[2].slice(1))) return;
  if (method === "DELETE" && res && res[2] && DELETE_DOCTYPES.has(res[1]) && deleteChecked.has(`${res[1]}/${res[2].slice(1)}`)) return;
  throw new ErpWriteBlocked(`🔒 الداشبورد مش مسموحله: ${method} ${plain}`);
}
// 🛡️ الإلغاء بيعدّي من erpAdminCancel بس - cancels go through erpAdminCancel only
const cancelChecked = new Set<string>();
// المسح بيعدّي من erpDelete بس (اللي بيتأكد إن العميل مفيش عليه حركات) - deletes go through erpDelete only (which checks first)
const deleteChecked = new Set<string>();
const hrDeleteChecked = new Set<string>(); // من erpDeleteHrRecord بس - through erpDeleteHrRecord only
// الدمج بيعدّي من erpMergeCustomer بس - merges go through erpMergeCustomer only (which checks first)
const mergeChecked = new Set<string>();
// تعديل Kiln Exit بيعدّي من erpEditKilnExit بس (اللي بيتأكد إنه مسودة) - Kiln Exit edits go through erpEditKilnExit only
const kilnExitChecked = new Set<string>();
const KILN_EXIT_EDIT_FIELDS = new Set([
  "kiln", "exit_time", "charcoal_type", "room", "trolley", "weight_kg", "gross_kg", "وزن_الترول_الفاضي_كجم", "batch_id", "batch_size", "manual_entry",
]);
const itemRenameChecked = new Set<string>();
const itemOffChecked = new Set<string>(); // 🗑️ تعطيل صنف (أو مسح صنف عمره ما اتحرك) من «الأسعار» - disabling an item (or deleting a never-used one) from the prices tab
const priceEditChecked = new Set<string>(); // ✏️ سعر النهارده أو جاي متسجل خلاص: الرقم بس - an existing price from today on: the number only

// ⚖️ وحدة وزن (كيلو / طن) على صنف: سطر جديد، أو تصحيح معامل سطر موجود. الوحدات دي بس، وعمره ما بيمسح. item = كود ERPNext نفسه (scripts/setup-sack-units.ts)
// A weight unit (kilo / ton) of an item: a new row, or the factor of an existing one. These units only, never a delete. item = ERPNext's own code
const sellUnitChecked = new Set<string>();
export async function erpSellUnit(step: { kind: "add"; item: string; uom: string; factor: number } | { kind: "set"; item: string; row: string; uom: string; factor: number }): Promise<void> {
  const units = dashboardConfig.sales.factory.retail.units;
  if (!Object.values(units).includes(step.uom) || !(step.factor > 0 && step.factor <= 1000) || !step.item) throw new ErpWriteBlocked("🔒 وحدة البيع دي مش مسموحة");
  const [path, body]: [string, Record<string, unknown>] =
    step.kind === "add" ? ["/api/method/frappe.client.insert", { doc: { doctype: "UOM Conversion Detail", parenttype: "Item", parentfield: "uoms", parent: step.item, uom: step.uom, conversion_factor: step.factor } }]
    : ["/api/method/frappe.client.set_value", { doctype: "UOM Conversion Detail", name: step.row, fieldname: { conversion_factor: step.factor } }];
  const key = `${path}|${JSON.stringify(body)}`;
  sellUnitChecked.add(key);
  try {
    await erpPost(path, body);
  } finally {
    sellUnitChecked.delete(key);
  }
}

// ===== 💲 سعر بيع جديد (Item Price) - a new selling price =====
// صف جديد بـ «يبدأ من» (القديم بيفضل = تاريخ السعر). عمره ما بيعدّل ولا يمسح سعر موجود. محاولة واحدة
// A new row with its start date (the old one stays = the history). It never edits or deletes an existing price. One attempt
const priceChecked = new Set<string>();
const priceKeyOf = (b: Record<string, unknown>) => `${b.price_list}|${b.uom}|${b.item_code}|${b.valid_from}|${b.price_list_rate}`;
function sellingPriceProblem(b: Record<string, unknown>): string | null {
  if (b.name || b.docstatus || b.customer || b.supplier) return "صف جديد عام بس";
  if (b.price_list !== dashboardConfig.sales.priceList || Number(b.selling) !== 1 || b.buying) return "قايمة البيع بس";
  const rate = Number(b.price_list_rate);
  if (!(rate > 0) || rate > 100_000) return "السعر غلط";
  return b.item_code && b.uom && /^\d{4}-\d{2}-\d{2}$/.test(String(b.valid_from ?? "")) ? null : "بيانات ناقصة";
}
export async function erpAddSellingPrice(p: { itemCode: string; uom: string; rate: number; from: string }): Promise<{ name: string }> {
  const doc = { item_code: p.itemCode, uom: p.uom, price_list: dashboardConfig.sales.priceList, selling: 1, price_list_rate: p.rate, valid_from: p.from };
  const problem = sellingPriceProblem(doc);
  if (problem) throw new ErpWriteBlocked(`🔒 السعر ده مش مسموح: ${problem}`);
  priceChecked.add(priceKeyOf(doc));
  try {
    return await erpInsert<{ name: string }>("Item Price", doc);
  } finally {
    priceChecked.delete(priceKeyOf(doc));
  }
}

// ===== 📦 تاب «المخزن والإنتاج»: مستند مخزن جديد معتمد / صنف جديد - a NEW submitted stock document / a new item =====
// عمره ما بيلمس مستند موجود: الإلغاء من erpAdminCancel والتعديل من erpAmendMoved. محاولة واحدة (اللي بينادي بيدوّر بالـ marker الأول)
// Never touches an existing document: cancels go through erpAdminCancel and edits through erpAmendMoved. One attempt (the
// caller looks the marker up first)
const newDocChecked = new Set<string>(); // `${doctype}|${الجسم بالظبط - the exact body}`
export const STOCK_MARKER = /\[stock:[a-z0-9-]{8,40}\]/;
const STOCK_PURPOSES = ["Material Receipt", "Material Issue", "Material Transfer", "Manufacture", "Repack"];
export function stockDocProblem(doctype: string, body: Record<string, unknown>, warehouses: string[]): string | null {
  if (body.name || body.amended_from || body.work_order || body.additional_costs) return "مستند جديد عادي بس";
  if (Number(body.docstatus) !== 1 || body.doctype !== doctype) return "لازم docstatus 1";
  if (body.company !== dashboardConfig.sales.repApp.company) return "الشركة غلط";
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  if (!items.length || items.length > 100) return "الأصناف غلط";
  const known = (w: unknown) => typeof w === "string" && warehouses.includes(w);
  if (doctype === "Stock Reconciliation")
    return body.purpose === "Stock Reconciliation" && items.every((i) => i.item_code && known(i.warehouse) && Number.isFinite(Number(i.qty)) && Number(i.qty) >= 0) ? null : "سطر غلط";
  if (doctype !== "Stock Entry") return "نوع المستند مش مسموح";
  const purpose = String(body.purpose ?? "");
  if (!STOCK_PURPOSES.includes(purpose) || body.stock_entry_type !== purpose) return "نوع الحركة مش مسموح";
  if (!STOCK_MARKER.test(String(body.remarks ?? ""))) return "من غير marker";
  for (const i of items) {
    if (!i.item_code || !(Number(i.qty) > 0) || !Number.isFinite(Number(i.qty))) return "سطر غلط";
    const [s, t] = [i.s_warehouse ?? null, i.t_warehouse ?? null];
    if ((s !== null && !known(s)) || (t !== null && !known(t))) return "المخزن غلط";
    const ok = purpose === "Material Receipt" ? !s && !!t : purpose === "Material Issue" ? !!s && !t : purpose === "Material Transfer" ? !!s && !!t && s !== t : !!s !== !!t && !!t === (Number(i.is_finished_item) === 1);
    if (!ok) return "اتجاه الحركة غلط";
  }
  return purpose === "Manufacture" && items.filter((i) => i.t_warehouse).length !== 1 ? "منتج واحد في كل تعبئة" : null;
}
async function insertChecked(doctype: string, doc: Record<string, unknown>): Promise<{ name: string }> {
  const key = `${doctype}|${JSON.stringify(doc)}`;
  newDocChecked.add(key);
  try {
    return await erpInsert<{ name: string }>(doctype, doc);
  } finally {
    newDocChecked.delete(key);
  }
}
// ✏️ سجل حضور معتمد (Attendance) من صفحة الحضور: الخانات دي بس، وamend لسجل اتلغى بس. ومن الدالتين دول بس
// A submitted Attendance from the attendance page: these fields only, amending only a cancelled record. Through these two only
const ATTENDANCE_FIELDS = new Set(["employee", "company", "attendance_date", "department", "shift", "in_time", "out_time", "working_hours", "late_entry", "early_exit", "naming_series", "status", "leave_type", "half_day_status", "docstatus", "amended_from"]);
export async function erpAttendance(doc: Record<string, unknown>): Promise<{ name: string }> {
  if (!doc.employee || !/^\d{4}-\d{2}-\d{2}$/.test(String(doc.attendance_date)) || doc.docstatus !== 1 || !["Present", "Absent", "On Leave", "Half Day", "Work From Home"].includes(String(doc.status)) || Object.keys(doc).some((f) => !ATTENDANCE_FIELDS.has(f)))
    throw new ErpWriteBlocked("🔒 سجل الحضور ده مش مسموح");
  return insertChecked("Attendance", doc);
}
export async function erpAttendanceCancel(name: string): Promise<void> {
  if (!/^HR-ATT-[A-Za-z0-9-]{3,50}$/.test(name)) throw new ErpWriteBlocked("🔒 اسم سجل الحضور غلط");
  await cancelHr("Attendance", name);
}
// ⏱️ إضافي / خصم معتمد جديد (Salary Adjustment): الخانات دي بس - a new submitted overtime / deduction: these fields only
const ADJUST_FIELDS = new Set(["employee", "adjustment_type", "date", "hours", "hour_rate", "deduction_type", "days", "amount", "paid", "docstatus"]);
export async function erpAdjustment(doc: Record<string, unknown>): Promise<{ name: string }> {
  const amount = Number(doc.amount);
  if (!doc.employee || !/^\d{4}-\d{2}-\d{2}$/.test(String(doc.date)) || doc.docstatus !== 1 || !["إضافي", "خصم"].includes(String(doc.adjustment_type)) || !(amount >= 0 && amount <= 100_000) || Object.keys(doc).some((f) => !ADJUST_FIELDS.has(f)))
    throw new ErpWriteBlocked("🔒 الإضافي / الخصم ده مش مسموح");
  return insertChecked("Salary Adjustment", doc);
}
export async function erpAdjustmentCancel(name: string): Promise<void> {
  if (!/^[\w-]{6,60}$/.test(name) || !["إضافي", "خصم"].includes(String((await erpGetRaw("Salary Adjustment", name)).adjustment_type))) throw new ErpWriteBlocked("🔒 السجل ده مش إضافي ولا خصم");
  await cancelHr("Salary Adjustment", name);
}
// 💰 مرتب جديد: Salary Structure Assignment معتمد. القديم بيفضل زي ما هو - a new salary: a submitted assignment; the old one stays
const SSA_FIELDS = new Set(["employee", "salary_structure", "from_date", "company", "payroll_payable_account", "currency", "base", "custom_allowance", "docstatus"]);
export async function erpSalaryAssignment(doc: Record<string, unknown>): Promise<{ name: string }> {
  const [base, extra] = [Number(doc.base), Number(doc.custom_allowance ?? 0)];
  if (!doc.employee || !doc.salary_structure || !/^\d{4}-\d{2}-\d{2}$/.test(String(doc.from_date)) || doc.docstatus !== 1 || !(base > 0 && base <= 1_000_000) || !(extra >= 0 && extra <= 1_000_000) || Object.keys(doc).some((f) => !SSA_FIELDS.has(f)))
    throw new ErpWriteBlocked("🔒 المرتب ده مش مسموح");
  return insertChecked("Salary Structure Assignment", doc);
}
async function cancelHr(doctype: string, name: string): Promise<void> {
  const { baseUrl } = erpSettings();
  const path = "/api/method/frappe.client.cancel";
  const key = `${doctype}/${name}`;
  cancelChecked.add(key);
  try {
    await erpAttempt(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doctype, name }) });
  } finally {
    cancelChecked.delete(key);
  }
}
export async function erpStockDoc(doctype: "Stock Entry" | "Stock Reconciliation", doc: Record<string, unknown>, warehouses: string[]): Promise<{ name: string }> {
  const problem = stockDocProblem(doctype, doc, warehouses);
  if (problem) throw new ErpWriteBlocked(`🔒 حركة المخزن دي مش مسموحة: ${problem}`);
  return insertChecked(doctype, doc);
}
// 🏭 تكلفة الخامات الفعلية (FIFO) زي ما ERPNext هيصرفها دلوقتي: نسخة ERPNext دي مش بتسعّر المنتج اللي طلع من نفسها (من غيرها
// إجمالي المستند بيطلع صفر) - the materials' actual (FIFO) cost as ERPNext would issue them now: this ERPNext version does not
// price the finished item itself (its amount comes out zero otherwise). translate = app item codes
export async function erpMaterialsCost(doc: Record<string, unknown>, translate: boolean): Promise<number> {
  const { baseUrl } = erpSettings();
  const items = ((doc.items as Record<string, unknown>[]) ?? []).map((r, i) => ({ conversion_factor: 1, ...r, doctype: "Stock Entry Detail", idx: i + 1 }));
  const draft: Record<string, unknown> = { posting_date: erpToday(), posting_time: new Date().toLocaleTimeString("sv-SE", { timeZone: "Africa/Cairo" }), ...doc, amended_from: undefined, items, doctype: "Stock Entry", name: "new-stock-entry-1", __islocal: 1, docstatus: 0 };
  const at = "/api/resource/Stock Entry";
  const docs = translate ? translateBody(at, new URL(baseUrl + at), draft, await itemMapsFor(at, { method: "POST", body: JSON.stringify(draft) })) : draft;
  const path = "/api/method/run_doc_method";
  const body = JSON.stringify({ docs: JSON.stringify(docs), method: "get_stock_and_rate" });
  costChecked.add(body);
  try {
    const out = await erpAttempt<{ docs?: { total_outgoing_value?: number }[] }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body }, undefined, true);
    const cost = Number(out.docs?.[0]?.total_outgoing_value);
    if (!(cost > 0)) throw new ErpError("تكلفة الخامات مطلعتش من ERPNext");
    return cost;
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  } finally {
    costChecked.delete(body);
  }
}
export async function erpCreateItem(doc: Record<string, unknown>): Promise<{ name: string }> {
  if (doc.name || doc.doctype !== "Item" || !doc.item_code || doc.item_code !== doc.item_name || !doc.item_group || !doc.stock_uom || Number(doc.is_stock_item) !== 1) throw new ErpWriteBlocked("🔒 بيانات الصنف ناقصة");
  return insertChecked("Item", doc);
}

// 🚚 مخزن عربية جديد جنب مخازن العربيات (نفس الأب والنوع). بيرجع اسمه الكامل - a new van warehouse next to the others (same parent and type)
export async function erpCreateVan(title: string, like: string): Promise<string> {
  if (title.length < 6 || title.length > 80) throw new ErpWriteBlocked("🔒 اسم المخزن غلط");
  const same = await erpGetRaw("Warehouse", like);
  const doc = { warehouse_name: title, company: dashboardConfig.sales.repApp.company, is_group: 0, parent_warehouse: same.parent_warehouse, ...(same.warehouse_type ? { warehouse_type: same.warehouse_type } : {}) };
  return (await insertChecked("Warehouse", doc)).name;
}

// 🏬 مخزن جديد من «المخزن والإنتاج»: تحت نفس أب المخزن الرئيسي ومن غير نوع - a new warehouse from the stock page: under the main one's parent, with no type
export async function erpCreateWarehouse(title: string, parent: string): Promise<string> {
  if (title.length < 3 || title.length > 80 || !parent) throw new ErpWriteBlocked("🔒 اسم المخزن غلط");
  return (await insertChecked("Warehouse", { doctype: "Warehouse", warehouse_name: title, company: dashboardConfig.sales.repApp.company, is_group: 0, parent_warehouse: parent })).name;
}

// ===== 👤 ملفات الموظفين (صفحة الحضور) - employee profiles (the attendance page) =====
// الخانات دي بس. الإيقاف = status Left، والمسح لللي ساب الشغل ومفيش عليه سجلات (lib/employees.ts) - these fields only. Deactivating =
// status Left; deleting is for one who left and has no records (lib/employees.ts)
const EMPLOYEE_FIELDS = new Set(["first_name", "middle_name", "last_name", "designation", "branch", "attendance_device_id", "date_of_joining", "date_of_birth", "gender", "cell_number", "passport_number", "ctc", dashboardConfig.salaries.dailyRateField, "bio", "image", "status", "relieving_date"]);
const employeeChecked = new Set<string>();
const uploadChecked = new WeakSet<object>();
export async function erpCreateEmployee(values: Record<string, unknown>): Promise<{ name: string }> {
  const bad = Object.keys(values).find((f) => !EMPLOYEE_FIELDS.has(f));
  if (bad || !values.first_name || values.status !== "Active") throw new ErpWriteBlocked(`🔒 بيانات الموظف مش مسموحة (${bad ?? "ناقصة"})`);
  return insertChecked("Employee", { ...values, naming_series: "HR-EMP-", company: dashboardConfig.sales.repApp.company });
}
export async function erpUpdateEmployee(name: string, values: Record<string, unknown>): Promise<void> {
  const fields = Object.keys(values);
  if (!name || !fields.length || fields.some((f) => !EMPLOYEE_FIELDS.has(f)) || ("status" in values && !["Active", "Left"].includes(String(values.status)))) throw new ErpWriteBlocked("🔒 تعديل الموظف ده مش مسموح");
  employeeChecked.add(name);
  try {
    await erpPost("/api/method/frappe.client.set_value", { doctype: "Employee", name, fieldname: values });
  } finally {
    employeeChecked.delete(name);
  }
}
// 📁 ملف خاص (is_private) على الموظف - a PRIVATE file attached to the employee. محاولة واحدة - one attempt
export async function erpUploadEmployeeFile(employee: string, file: { name: string; type: string; bytes: ArrayBuffer }, field?: "image"): Promise<{ name: string; file_url: string; file_name: string }> {
  const form = new FormData();
  form.set("file", new Blob([file.bytes], { type: file.type }), file.name);
  form.set("is_private", "1");
  form.set("doctype", "Employee");
  form.set("docname", employee);
  if (field) form.set("fieldname", field);
  const { baseUrl } = erpSettings();
  const path = "/api/method/upload_file";
  uploadChecked.add(form);
  try {
    const { message } = await erpAttempt<{ message: { name: string; file_url: string; file_name: string; is_private: number } }>(path, new URL(baseUrl + path), { method: "POST", body: form }, undefined, true);
    if (!message?.file_url?.startsWith("/private/files/")) throw new ErpError("الملف اترفع مش خاص — راجعه في ERPNext");
    return message;
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  }
}
// محتوى ملف من ERPNext بمفتاح السيرفر (عمر اللينك ما بيوصل للمتصفح) - a file's bytes through the server's key (its URL never reaches the browser)
export async function erpFileContent(fileUrl: string): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!/^\/(private\/)?files\/[^?#]+$/.test(fileUrl) || fileUrl.includes("..")) throw new ErpError("لينك الملف غلط");
  const { baseUrl, auth } = erpSettings();
  const res = await fetch(baseUrl + fileUrl.split("/").map((p) => encodeURIComponent(p)).join("/"), { headers: { Authorization: auth }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new ErpError(`الملف مش بيفتح من ERPNext (HTTP ${res.status})`);
  return { bytes: await res.arrayBuffer(), type: res.headers.get("content-type") ?? "application/octet-stream" };
}

// ===== 🚚 تحميل / تفريغ العربيات (Stock Entry جديد بس) - van loading (new Stock Entries only) =====
const vanTransferChecked = new Set<string>(); // من erpCreateVanTransfer بس - through erpCreateVanTransfer only
const VAN_MARKER = /\[van-load:\d+\]/;
const vanMarkerOf = (body: Record<string, unknown>) => VAN_MARKER.exec(String(body.remarks ?? ""))?.[0] ?? "";
export type VanTransferRules = { vans: string[]; sources: string[]; stockEntryType: string; company: string };
let vanRules: VanTransferRules | null = null;
// null = سليم، وإلا السبب. نوع Material Transfer، submit (docstatus 1)، مش amend، وكل سطر من / لـ نفس المخزنين: عربية
// مندوب ومخزن مسموح (اتجاه واحد بس) - null = fine, else the reason
function vanTransferProblem(body: Record<string, unknown>): string | null {
  const rules = vanRules;
  if (!rules) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.purpose !== "Material Transfer" || body.stock_entry_type !== rules.stockEntryType) return "النوع لازم Material Transfer";
  if (body.company !== rules.company) return "الشركة غلط";
  const from = String(body.from_warehouse ?? "");
  const to = String(body.to_warehouse ?? "");
  const load = rules.sources.includes(from) && rules.vans.includes(to);
  const unload = rules.vans.includes(from) && rules.sources.includes(to);
  if (!load && !unload) return "المخازن مش مسموحة";
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  if (!items.length || items.length > 60) return "الأصناف غلط";
  for (const it of items) {
    const qty = Number(it.qty);
    if (!(qty > 0) || !Number.isFinite(qty) || it.s_warehouse !== from || it.t_warehouse !== to || !it.item_code) return "سطر غلط";
  }
  return null;
}

// 🚚 Stock Entry جديد (Material Transfer) بيتعمل ويتعمله submit في نفس الطلب (docstatus 1)، محاولة واحدة (الإعادة ممكن تعمل
// اتنين؛ اللي بينادي بيدوّر على الـ marker قبل أي إعادة). عمره ما بيلمس Stock Entry موجود
// A NEW Stock Entry (Material Transfer) created and submitted in one insert (docstatus 1), one attempt (a retry could make
// two; the caller looks for the marker before any retry). Never touches an existing Stock Entry
export async function erpCreateVanTransfer(rules: VanTransferRules, doc: Record<string, unknown>): Promise<{ name: string }> {
  vanRules = rules;
  const problem = vanTransferProblem(doc);
  const marker = vanMarkerOf(doc);
  if (problem || !marker) throw new ErpWriteBlocked(`🔒 حركة المخزن دي مش مسموحة: ${problem ?? "من غير marker"}`);
  vanTransferChecked.add(marker);
  try {
    return await erpInsert<{ name: string }>("Stock Entry", doc);
  } finally {
    vanTransferChecked.delete(marker);
  }
}
// ===== 💼 تحويل داخلي (خزنة مندوب ↔ الخزينة الرئيسية) - an Internal Transfer (a rep's cash box ↔ the main treasury) =====
// نوع كتابة جديد مسموح: Payment Entry جديد بس (docstatus 1، مش amend، من غير اسم)، Internal Transfer من غير عميل، بين
// حسابين نقدية من القايمة المسموحة بس (خزن المناديب + الخزينة الرئيسية)، المبلغ > 0، والمفتاح في reference_no (عشان الإعادة
// تتشاف قبل ما تتكرر). عمره ما بيلغي / يعدّل / يمسح حاجة
// A new allowed write type: a NEW Payment Entry only (docstatus 1, no amend, no name), an Internal Transfer with no party,
// between two cash accounts from the allowed list only (the reps' boxes + the main treasury), amount > 0, the key in
// reference_no (so a retry is found before it repeats). It never cancels / edits / deletes anything
const internalChecked = new Set<string>(); // من erpInternalTransfer بس - through erpInternalTransfer only
let internalAccounts: string[] = [];
// settle = ⬆️ توريد للخزنة الرئيسية، paychg = تغيير طريقة دفع، wconf = 📥 تأكيد فلوس محفظة (تحت التأكيد ← المحفظة)
// settle = a deposit into the main treasury, paychg = a payment-method change, wconf = a wallet receipt confirmed (holding → wallet)
export const INTERNAL_KEY = /^(settle|paychg|wconf|tsw)-[A-Za-z0-9-]{4,80}$/;
function internalProblem(body: Record<string, unknown>): string | null {
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.payment_type !== "Internal Transfer" || body.party || body.party_type) return "لازم Internal Transfer من غير عميل";
  if (!INTERNAL_KEY.test(String(body.reference_no ?? ""))) return "المفتاح غلط";
  const from = String(body.paid_from ?? "");
  const to = String(body.paid_to ?? "");
  if (!internalAccounts.includes(from) || !internalAccounts.includes(to) || from === to) return "الحسابات مش مسموحة";
  const paid = Number(body.paid_amount);
  if (!(paid > 0) || !Number.isFinite(paid) || paid > 10_000_000 || Math.abs(Number(body.received_amount) - paid) > 0.001) return "المبلغ غلط";
  if (Array.isArray(body.references) && body.references.length) return "مفيش توزيع على فواتير";
  return null;
}
// محاولة واحدة بيوزر الداشبورد (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
export async function erpInternalTransfer(accounts: string[], doc: Record<string, unknown>): Promise<string> {
  internalAccounts = accounts;
  const problem = internalProblem(doc);
  const key = String(doc.reference_no ?? "");
  if (problem) throw new ErpWriteBlocked(`🔒 التحويل ده مش مسموح: ${problem}`);
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent("Payment Entry")}`;
  internalChecked.add(key);
  try {
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    internalChecked.delete(key);
  }
}

// الطلب ممكن يكون وصل ERPNext (مفيش رد / timeout / 5xx): لازم ندوّر قبل ما نعيد - the request may have reached ERPNext
export const erpOutcomeUnknown = (error: unknown) => error instanceof RetryableError;

// ===== 🔒🔒 القفل الصلب: على كل الطلبات بأي يوزر (الداشبورد والمناديب) =====
// عمره ما يلغي / يمسح / يعمل amend / يعمل submit لمستند موجود (فاتورة، دفعة، قيد، إذن تسليم، حركة مخزن، أمر بيع)، ولا يغيّر اسم عميل
// أو يدمجه من غير ما يعدّي على erpMergeCustomer. تطبيق المناديب بيعمل فواتير ودفعات جديدة بس (POST من غير اسم).
// 🔒🔒 The hard lock, on every request whatever the user (dashboard and reps): never cancel / delete / amend / submit an
// existing transaction, never rename or merge a customer except through erpMergeCustomer. The reps' app only creates NEW
// invoices / payments (POST without a name)
const BLOCKED_METHODS =
  /^\/api\/method\/(frappe\.client\.(cancel|submit|delete|save|bulk_update|insert_many|set_value)|run_doc_method|frappe\.desk\.form\.save\.|frappe\.desk\.form\.linked_with\.|frappe\.desk\.reportview\.delete_items|frappe\.model\.|frappe\.client\.rename_doc|.*\.(cancel|amend|delete_doc|merge|make_return|reconcile|submit)\b)/;
const SALES_INSERT_DOCTYPES = new Set(["Sales Invoice", "Payment Entry", "Customer", "Address", "Comment"]);
// get_payment_entry / make_sales_return: بيرجعوا مستند متجهز من غير ما يحفظوه - they return a mapped doc without saving it
const SALES_READ_METHODS = /^\/api\/method\/erpnext\.accounts\.doctype\.(payment_entry\.payment_entry\.get_payment_entry|sales_invoice\.sales_invoice\.make_sales_return)$/;
function hardGuard(path: string, init: RequestInit, salesUser: boolean) {
  const method = (init.method ?? "GET").toUpperCase();
  if (method === "GET") return;
  const plain = decodeURIComponent(path.split("?")[0]);
  if (READ_METHODS.test(plain) || costAsked(plain, init)) return;
  if (viewAsNow()) throw new ErpWriteBlocked(VIEW_AS_BLOCKED); // 👁️ آخر خط: المعاينة عمرها ما تكتب في ERPNext - last line: a preview never writes to ERPNext
  let body: Record<string, unknown> = {};
  try {
    body = typeof init.body === "string" ? JSON.parse(init.body) : {};
  } catch {}
  const res = /^\/api\/resource\/([^/]+)(\/[^/]+)?$/.exec(plain);
  const doctype = String(body.doctype ?? res?.[1] ?? "");
  const isTxn = TRANSACTION_DOCTYPES.includes(doctype) || TRANSACTION_DOCTYPES.includes(res?.[1] ?? "");
  const attendance = !salesUser && method === "POST" && !!res && !res[2] && res[1] === "Attendance" && newDocChecked.has(`Attendance|${init.body}`); // ✏️ erpAttendance بس - through erpAttendance only
  if (body.amended_from && !attendance && !(!salesUser && method === "POST" && res && !res[2] && amendOk(res[1], body, init))) throw new ErpWriteBlocked(`🔒 amend ممنوع (${plain})`);
  // 🔒 الخزينة الرئيسية: مفيش أي مستند من التطبيقات يلمسها، غير «⬆️ توريد» (Internal Transfer من خزنة مندوب ليها، مفتاحه
  // settle-…، من erpInternalTransfer بيوزر الداشبورد بس — والـ API بيسمح بيه لـ users.treasurers بس)
  // The main treasury: no app document may touch it, except a deposit (an Internal Transfer from a rep's box into it, key
  // settle-…, through erpInternalTransfer as the dashboard user only — and the API allows it to users.treasurers only)
  if (method === "POST" && (doctype === "Payment Entry" || doctype === "Journal Entry" || res?.[1] === "Payment Entry" || res?.[1] === "Journal Entry")) {
    const main = mainTreasuryAccount();
    const lines = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]).map((a) => String(a.account ?? "")) : [];
    const touches = [String(body.paid_from ?? ""), String(body.paid_to ?? ""), ...lines].includes(main);
    const deposit = !salesUser && body.payment_type === "Internal Transfer" && body.paid_to === main && body.paid_from !== main && /^settle-/.test(String(body.reference_no ?? "")) && internalChecked.has(String(body.reference_no ?? ""));
    // 💳 قيود المدينين المتنوعين: جديدة من erpDebtorJournal بس، أو نسخة amend لمستند على حساب المدينين (تعديل من شاشتهم)
    // Sundry-debtor entries: new ones through erpDebtorJournal only, or the amend copy of a document on the debtors account
    const onDebtors = [String(body.paid_from ?? ""), String(body.paid_to ?? ""), ...lines].includes(dashboardConfig.home.debtors.account);
    const debtor = !salesUser && onDebtors && !!res && !res[2] && ((res[1] === "Journal Entry" && debtorProblem(body) === null) || (!!body.amended_from && amendOk(res[1], body, init)));
    // ➕ «تدخيل خزنة»: قيد جديد من erpTreasuryJournal بس (الشاشة دي بصلاحية treasury_entry) - a new entry through erpTreasuryJournal only
    const manual = !salesUser && !!res && !res[2] && res[1] === "Journal Entry" && treasuryProblem(body) === null;
    if (touches && !deposit && !debtor && !manual) throw new ErpWriteBlocked(`🔒 الخزينة الرئيسية (${main}) مقفولة على التطبيقات — الدخول ليها بـ «⬆️ توريد» بس`);
  }
  if (method === "DELETE" && isTxn) throw new ErpWriteBlocked(`🔒 مسح ${doctype} ممنوع`);
  if ((method === "PUT" || method === "PATCH") && isTxn) throw new ErpWriteBlocked(`🔒 تعديل / إلغاء / submit لـ ${doctype} موجود ممنوع`);
  if (method === "POST" && res?.[2] && isTxn) throw new ErpWriteBlocked(`🔒 ${doctype} موجود ممنوع يتلمس`);
  // 🛡️ إلغاء الأدمن (erpAdminCancel) بيوزر الداشبورد بس - the admin cancel, as the dashboard user only
  if (!salesUser && method === "POST" && plain === "/api/method/frappe.client.cancel" && (cancelChecked.has(`${body.doctype}/${body.name}`) || hrDeleteChecked.has(`${body.doctype}/${body.name}`))) return;
  if (Number(body.docstatus) === 2) throw new ErpWriteBlocked("🔒 الإلغاء (docstatus 2) ممنوع");
  const pair = `${body.old_name}→${body.new_name}`;
  const rename =
    plain === "/api/method/frappe.client.rename_doc" && !salesUser &&
    ((doctype === "Customer" && mergeChecked.has(pair)) || (doctype === "Item" && !body.merge && itemRenameChecked.has(pair)));
  if (!rename && BLOCKED_METHODS.test(plain) && !(plain === "/api/method/frappe.client.set_value" && !salesUser && !isTxn))
    throw new ErpWriteBlocked(`🔒 ممنوع: ${plain}`);
  if (!salesUser) return;
  // يوزر المناديب: قايمة مسموحة بس - the reps' user: an allowlist only
  if (SALES_READ_METHODS.test(plain)) return;
  // 💵 Payment Entry بيوزر المناديب: استلام من عميل بس (Receive). الدفعة اللي مش على فاتورة واحدة (تحصيل) بتعدّي من
  // erpCollectionPayment بس (اللي بيتأكد منها الأول) - a reps'-user Payment Entry: Receive from a Customer only; one that
  // isn't against exactly one invoice (a collection) goes through erpCollectionPayment only (which checks it first)
  if (method === "POST" && res && !res[2] && res[1] === "Payment Entry") {
    if (body.payment_type !== "Receive" || body.party_type !== "Customer") throw new ErpWriteBlocked("🔒 يوزر المناديب: Payment Entry استلام من عميل بس");
    const refs = Array.isArray(body.references) ? body.references : [];
    const remarks = String(body.remarks ?? "");
    const collection = refs.length !== 1 || /\[rep-collection:/.test(remarks) || /^تحصيل - /.test(remarks);
    if (collection && !(collectionChecked.has(collectionMarkerOf(body)) && collectionProblem(body) === null)) throw new ErpWriteBlocked("🔒 التحصيل بيتسجل من erpCollectionPayment بس");
  }
  // ↩️ مرتجع (Credit Note) بيعدّي من erpReturnInvoice بس - a return goes through erpReturnInvoice only
  if (method === "POST" && res && !res[2] && res[1] === "Sales Invoice" && (Number(body.is_return) === 1 || body.return_against)) {
    if (!(returnChecked.has(editMarkerOf(body)) && returnProblem(body) === null)) throw new ErpWriteBlocked("🔒 المرتجع بيتسجل من erpReturnInvoice بس");
  }
  if (method === "POST" && res && !res[2] && SALES_INSERT_DOCTYPES.has(res[1]) && [undefined, 0, 1].includes(body.docstatus as number)) return;
  throw new ErpWriteBlocked(`🔒 يوزر المناديب مش مسموحله: ${method} ${plain}`);
}

// ===== ✏️ تعديل فاتورة من غير إلغاء: مستند تصحيح جنب الفاتورة - editing an invoice without cancelling: a correcting document =====
// (1) قيد يومية جديد (Journal Entry، معتمد) بيوزر الداشبورد: سطر للعميل على حساب المدينين مربوط بالفاتورة دي بس (أو من غير
// ربط = رصيد للعميل)، وسطر على حساب واحد من المسموح (الخصم المسموح به / الخزنة / المحفظة اللي استلمت). المفتاح في cheque_no
// (1) A NEW Journal Entry (submitted) as the dashboard user: the customer's line on the receivable account, linked to this
// invoice only (or unlinked = a credit for the customer), and lines on allowed accounts only (discount allowed / the box /
// wallet that received). The key in cheque_no
export const EDIT_KEY = /^edit-\d{6}$/;
// invoices = 💵 تعديل تحصيل / خصم تسوية: سطور العميل ممكن تتربط بأكتر من فاتورة (أقدم الفواتير / فواتير الدفعة) — كلها للعميل ده
// invoices = a collection edit / settlement discount: the customer's lines may link several invoices (all this customer's)
export type EditJeRules = { invoice: string; invoices?: string[]; customer: string; receivable: string; accounts: string[] };
const jeChecked = new Set<string>(); // من erpEditJournal بس - through erpEditJournal only
let jeRules: EditJeRules | null = null;
function editJeProblem(body: Record<string, unknown>): string | null {
  const rules = jeRules;
  if (!rules) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  if (!EDIT_KEY.test(String(body.cheque_no ?? ""))) return "المفتاح غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (rows.length < 2 || rows.length > (rules.invoices?.length ? 16 : 3)) return "عدد السطور غلط";
  let dr = 0;
  let cr = 0;
  for (const r of rows) {
    const d = Number(r.debit_in_account_currency ?? 0);
    const c = Number(r.credit_in_account_currency ?? 0);
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) return "مبلغ سطر غلط";
    dr += d;
    cr += c;
    if (r.party_type || r.party) {
      if (r.party_type !== "Customer" || r.party !== rules.customer || r.account !== rules.receivable) return "سطر العميل غلط";
      if (r.reference_type || r.reference_name) {
        if (r.reference_type !== "Sales Invoice" || (r.reference_name !== rules.invoice && !(rules.invoices ?? []).includes(String(r.reference_name)))) return "الربط على فاتورة تانية";
      }
    } else {
      if (!rules.accounts.includes(String(r.account ?? ""))) return "الحساب مش مسموح";
      if (r.reference_type || r.reference_name) return "ربط على سطر مش للعميل";
    }
  }
  if (Math.abs(dr - cr) > 0.005 || dr <= 0 || dr > 10_000_000) return "القيد مش متوازن";
  if (!rows.some((r) => r.party === rules.customer)) return "لازم سطر للعميل";
  return null;
}
// محاولة واحدة (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
export async function erpEditJournal(rules: EditJeRules, doc: Record<string, unknown>): Promise<string> {
  jeRules = rules;
  const problem = editJeProblem(doc);
  const key = String(doc.cheque_no ?? "");
  if (problem) throw new ErpWriteBlocked(`🔒 القيد ده مش مسموح: ${problem}`);
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent("Journal Entry")}`;
  jeChecked.add(key);
  try {
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    jeChecked.delete(key);
  }
}

// ===== 🧾 التسوية: قيد جديد (معتمد) بين خزنة مندوب وحساب التسوية بتاعه - a NEW submitted JE between a rep's box and his تسوية =====
// سطرين بالظبط: واحد على الخزنة وواحد على التسوية بتاعة نفس المندوب، متوازن، من غير عميل ولا ربط. المفتاح في cheque_no: tsw-…
// Exactly two lines: one on the box, one on the same rep's تسوية; balanced; no party, no reference. The key in cheque_no: tsw-…
export const TASWEYA_KEY = /^tsw-[A-Za-z0-9-]{4,80}$/;
export type TasweyaJeRules = { treasury: string; tasweya: string };
const tasweyaChecked = new Set<string>(); // من erpTasweyaJournal بس - through erpTasweyaJournal only
let tasweyaRules: TasweyaJeRules | null = null;
function tasweyaJeProblem(body: Record<string, unknown>): string | null {
  const rules = tasweyaRules;
  if (!rules || !rules.treasury || !rules.tasweya || rules.treasury === rules.tasweya) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  if (!TASWEYA_KEY.test(String(body.cheque_no ?? ""))) return "المفتاح غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (rows.length !== 2) return "لازم سطرين";
  const accs = rows.map((r) => String(r.account ?? "")).sort();
  if (accs.join("|") !== [rules.treasury, rules.tasweya].sort().join("|")) return "الحسابات مش مسموحة";
  let dr = 0;
  let cr = 0;
  for (const r of rows) {
    const d = Number(r.debit_in_account_currency ?? 0);
    const c = Number(r.credit_in_account_currency ?? 0);
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) return "مبلغ سطر غلط";
    if (r.party_type || r.party || r.reference_type || r.reference_name) return "سطر فيه عميل / ربط";
    dr += d;
    cr += c;
  }
  if (Math.abs(dr - cr) > 0.005 || dr <= 0 || dr > 10_000_000) return "القيد مش متوازن";
  return null;
}
// محاولة واحدة (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
export async function erpTasweyaJournal(rules: TasweyaJeRules, doc: Record<string, unknown>): Promise<string> {
  tasweyaRules = rules;
  const problem = tasweyaJeProblem(doc);
  const key = String(doc.cheque_no ?? "");
  if (problem) throw new ErpWriteBlocked(`🔒 قيد التسوية ده مش مسموح: ${problem}`);
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent("Journal Entry")}`;
  tasweyaChecked.add(key);
  try {
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    tasweyaChecked.delete(key);
  }
}
// حساب تسوية جديد: "تسوية خزنة - …"، مش مجموعة، Cash (عشان التوريد بـ Internal Transfer)، تحت مجموعة خزن المناديب بس
// A new تسوية account: "تسوية خزنة - …", not a group, Cash (so a deposit can be an Internal Transfer), under the reps' boxes group only
const accountChecked = new Set<string>(); // من erpCreateTasweyaAccount بس - through erpCreateTasweyaAccount only
let tasweyaParent = "";
function tasweyaAccountProblem(body: Record<string, unknown>): string | null {
  if (!tasweyaParent || body.parent_account !== tasweyaParent) return "المجموعة غلط";
  if (!/^تسوية خزنة - .{2,60}$/.test(String(body.account_name ?? ""))) return "الاسم غلط";
  if (Number(body.is_group ?? 0) !== 0 || body.account_type !== "Cash" || body.root_type && body.root_type !== "Asset") return "النوع غلط";
  if (body.name || body.disabled || body.freeze_account === "Yes") return "حقول ممنوعة";
  return null;
}
export async function erpCreateTasweyaAccount(parent: string, doc: Record<string, unknown>): Promise<string> {
  tasweyaParent = parent;
  const problem = tasweyaAccountProblem(doc);
  if (problem) throw new ErpWriteBlocked(`🔒 الحساب ده مش مسموح: ${problem}`);
  const name = String(doc.account_name);
  accountChecked.add(name);
  try {
    const made = await erpInsert<{ name: string }>("Account", doc);
    return String(made.name);
  } finally {
    accountChecked.delete(name);
  }
}

// ===== 🔎 فروقات خزن المناديب (تحت المراجعة) - the reps' box differences (under review) =====
// حساب واحد بالاسم ده بالظبط (Asset، مش Cash ولا مجموعة، تحت مجموعة النقدية)، وقيود بينه وبين خزنة مندوب واحدة بس: كل سطر على
// الخزنة أو الحساب ده، متوازن، من غير عميل ولا ربط، والخزينة الرئيسية ممنوعة. المفتاح في cheque_no: boxdiff-…
// ONE account with exactly this name (Asset, not Cash nor a group, under the cash group) and JEs between it and ONE rep box
// only: every line on the box or on it, balanced, no party nor link, never the main treasury. The key in cheque_no: boxdiff-…
export const BOX_DIFF_ACCOUNT_NAME = "فروقات خزن المناديب - تحت المراجعة";
export const BOX_DIFF_KEY = /^boxdiff-[A-Za-z0-9-]{4,80}$/;
let diffAccountChecked = false;
let diffParent = "";
function boxDiffAccountProblem(body: Record<string, unknown>): string | null {
  if (!diffParent || body.parent_account !== diffParent) return "المجموعة غلط";
  if (body.account_name !== BOX_DIFF_ACCOUNT_NAME) return "الاسم غلط";
  if (Number(body.is_group ?? 0) !== 0 || body.root_type !== "Asset" || (body.account_type && body.account_type !== "Temporary")) return "النوع غلط";
  if (body.name || body.disabled || body.freeze_account === "Yes") return "حقول ممنوعة";
  return null;
}
export async function erpCreateBoxDiffAccount(parent: string, doc: Record<string, unknown>): Promise<string> {
  diffParent = parent;
  const problem = boxDiffAccountProblem(doc);
  if (problem) throw new ErpWriteBlocked(`🔒 الحساب ده مش مسموح: ${problem}`);
  diffAccountChecked = true;
  try {
    const made = await erpInsert<{ name: string }>("Account", doc);
    return String(made.name);
  } finally {
    diffAccountChecked = false;
  }
}
export type BoxDiffRules = { box: string; diff: string };
const boxDiffChecked = new Set<string>();
let boxDiffRules: BoxDiffRules | null = null;
function boxDiffJeProblem(body: Record<string, unknown>): string | null {
  const rules = boxDiffRules;
  if (!rules || !rules.box || !rules.diff || rules.box === rules.diff) return "مفيش قواعد";
  if (rules.box === mainTreasuryAccount() || rules.diff === mainTreasuryAccount()) return "الخزينة الرئيسية ممنوعة";
  if (!rules.diff.startsWith(BOX_DIFF_ACCOUNT_NAME)) return "حساب الفروقات غلط";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  if (!BOX_DIFF_KEY.test(String(body.cheque_no ?? ""))) return "المفتاح غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (rows.length < 2 || rows.length > 20) return "عدد السطور غلط";
  let dr = 0;
  let cr = 0;
  for (const r of rows) {
    if (r.account !== rules.box && r.account !== rules.diff) return "الحسابات مش مسموحة";
    const d = Number(r.debit_in_account_currency ?? 0);
    const c = Number(r.credit_in_account_currency ?? 0);
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) return "مبلغ سطر غلط";
    if (r.party_type || r.party || r.reference_type || r.reference_name) return "سطر فيه عميل / ربط";
    dr += d;
    cr += c;
  }
  if (Math.abs(dr - cr) > 0.005 || dr <= 0 || dr > 10_000_000) return "القيد مش متوازن";
  return null;
}
export async function erpBoxDiffJournal(rules: BoxDiffRules, doc: Record<string, unknown>): Promise<string> {
  boxDiffRules = rules;
  const problem = boxDiffJeProblem(doc);
  if (problem) throw new ErpWriteBlocked(`🔒 القيد ده مش مسموح: ${problem}`);
  const key = String(doc.cheque_no);
  boxDiffChecked.add(key);
  try {
    const made = await erpInsert<{ name: string }>("Journal Entry", doc);
    return String(made.name);
  } finally {
    boxDiffChecked.delete(key);
  }
}

// ===== 📋 مطابقة مديونيات العملاء على الكشف - matching customer debts to the paper sheet =====
// حسابين بس مسموح يتعملوا: «فروقات مطابقة مديونيات العملاء» (Asset، من غير نوع، تحت مجموعة العملاء) و«تحت التأكيد - …» لمحفظة
// (نفس أب ونوع حساب المحفظة نفسها) - only two accounts may be created: the debt-match differences (Asset, no type, under the
// customers group) and a wallet's «تحت التأكيد - …» holding account (the wallet account's own parent and type)
export const DEBT_MATCH_ACCOUNT_NAME = "فروقات مطابقة مديونيات العملاء";
// 🏭 و«خزنة المصنع» (رقم ثابت، نفس أب ونوع خزن المناديب) - and the factory's cash box (fixed number, the reps' boxes' parent and type)
export const FACTORY_BOX_ACCOUNT = { name: "خزنة المصنع", number: "1121" };
// 📱 والمحافظ الجديدة: الاسم والرقم من wallets.accounts (اللي عليها opensOn) بس - and the new wallets: name and number from wallets.accounts (those with opensOn) only
const newWalletNumber = (name: string) => dashboardConfig.wallets.accounts.find((a) => a.opensOn && a.label === name)?.accountNumber ?? null;
export type SetupAccountRules = { parent: string; type: "" | "Cash" | "Bank" };
let setupAccountChecked = false; // من erpCreateSetupAccount بس - through erpCreateSetupAccount only
let setupAccountRules: SetupAccountRules | null = null;
function setupAccountProblem(body: Record<string, unknown>): string | null {
  const rules = setupAccountRules;
  if (!rules || !rules.parent || body.parent_account !== rules.parent) return "المجموعة غلط";
  const name = String(body.account_name ?? "");
  const box = name === FACTORY_BOX_ACCOUNT.name;
  if (box && (body.account_number !== FACTORY_BOX_ACCOUNT.number || rules.type !== "Cash")) return "رقم / نوع الخزنة غلط";
  const wallet = newWalletNumber(name);
  if (wallet && (body.account_number !== wallet || rules.type !== "Cash")) return "رقم / نوع المحفظة غلط";
  const holding = box || !!wallet || /^تحت التأكيد - .{3,80}$/.test(name);
  if (!holding && name !== DEBT_MATCH_ACCOUNT_NAME) return "الاسم غلط";
  if (String(body.account_type ?? "") !== rules.type || holding !== (rules.type !== "")) return "النوع غلط";
  if (Number(body.is_group ?? 0) !== 0 || body.root_type !== "Asset") return "النوع غلط";
  if (body.name || body.disabled || body.freeze_account === "Yes") return "حقول ممنوعة";
  return null;
}
export async function erpCreateSetupAccount(rules: SetupAccountRules, doc: Record<string, unknown>): Promise<string> {
  setupAccountRules = rules;
  const problem = setupAccountProblem(doc);
  if (problem) throw new ErpWriteBlocked(`🔒 الحساب ده مش مسموح: ${problem}`);
  setupAccountChecked = true;
  try {
    const made = await erpInsert<{ name: string }>("Account", doc);
    return String(made.name);
  } finally {
    setupAccountChecked = false;
  }
}
// 📱 طريقة الدفع بتاعة محفظة جديدة: الاسم = المحفظة، Cash، وحسابها الافتراضي = حساب المحفظة بس - a new wallet's Mode of Payment: its name, Cash, its own account only
let modeChecked = "";
function walletModeProblem(body: Record<string, unknown>): string | null {
  const name = String(body.mode_of_payment ?? "");
  const number = newWalletNumber(name);
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (!modeChecked || modeChecked !== name || !number || body.name || body.type !== "Cash") return "الاسم / النوع غلط";
  if (rows.length !== 1 || rows[0].company !== dashboardConfig.wallets.company || !String(rows[0].default_account ?? "").startsWith(`${number} - ${name} - `)) return "الحساب غلط";
  return null;
}
export async function erpCreateWalletMode(doc: Record<string, unknown>): Promise<string> {
  modeChecked = String(doc.mode_of_payment ?? "");
  try {
    const problem = walletModeProblem(doc);
    if (problem) throw new ErpWriteBlocked(`🔒 طريقة الدفع دي مش مسموحة: ${problem}`);
    return String((await erpInsert<{ name: string }>("Mode of Payment", doc)).name);
  } finally {
    modeChecked = "";
  }
}
// القيد: سطور عملاء على حساب العملاء بس (ممكن تتربط بفاتورة)، والمقابل على حساب الفروقات بس. متوازن، والمفتاح في cheque_no.
// عمره ما يلمس خزنة / محفظة / تسوية / 1110 لأن الحسابين دول بس المسموحين - the JE: customer lines on the receivable account only
// (may link an invoice), the other side on the differences account only; balanced, the key in cheque_no. It can't touch a
// box / wallet / تسوية / 1110, since only those two accounts are allowed
export const DEBT_MATCH_KEY = /^debtfix-[A-Za-z0-9-]{4,80}$/;
export type DebtMatchRules = { receivable: string; diff: string; customers: string[] };
const debtMatchRules = new Map<string, DebtMatchRules>(); // المفتاح ← قواعده، من erpDebtMatchJournal بس - key → rules, through erpDebtMatchJournal only
function debtMatchProblem(body: Record<string, unknown>): string | null {
  const key = String(body.cheque_no ?? "");
  const rules = debtMatchRules.get(key);
  if (!rules || !rules.receivable || rules.receivable === rules.diff || !rules.diff.startsWith(DEBT_MATCH_ACCOUNT_NAME)) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  if (!DEBT_MATCH_KEY.test(key)) return "المفتاح غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (rows.length < 2 || rows.length > 150) return "عدد السطور غلط";
  let dr = 0;
  let cr = 0;
  for (const r of rows) {
    const d = Number(r.debit_in_account_currency ?? 0);
    const c = Number(r.credit_in_account_currency ?? 0);
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) return "مبلغ سطر غلط";
    if (r.account === rules.receivable) {
      if (r.party_type !== "Customer" || !rules.customers.includes(String(r.party ?? ""))) return "سطر العميل غلط";
      if ((r.reference_type || r.reference_name) && (r.reference_type !== "Sales Invoice" || !r.reference_name)) return "الربط غلط";
    } else if (r.account === rules.diff) {
      if (r.party_type || r.party || r.reference_type || r.reference_name) return "سطر الفروقات فيه عميل / ربط";
    } else return "الحسابات مش مسموحة";
    dr += d;
    cr += c;
  }
  if (Math.abs(dr - cr) > 0.005 || dr <= 0 || dr > 10_000_000) return "القيد مش متوازن";
  return null;
}
// محاولة واحدة (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
export async function erpDebtMatchJournal(rules: DebtMatchRules, doc: Record<string, unknown>): Promise<string> {
  const key = String(doc.cheque_no ?? "");
  debtMatchRules.set(key, rules);
  try {
    const problem = debtMatchProblem(doc);
    if (problem) throw new ErpWriteBlocked(`🔒 القيد ده مش مسموح: ${problem}`);
    const { baseUrl } = erpSettings();
    const path = `/api/resource/${encodeURIComponent("Journal Entry")}`;
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    debtMatchRules.delete(key);
  }
}

// ===== 💳 المدينون المتنوعون: قيد جديد (معتمد) بسطرين - sundry debtors: a NEW submitted two-line JE =====
// سطر الطرف على حساب المدينين (config) + سطر المقابل (خزنة / بنك / حساب تسوية) من غير طرف. نفس شكل القيود اللي بتتعمل يدوي،
// والمفتاح في cheque_no: debtor-… (الإعادة بترجّع نفس القيد)
// The party's line on the debtors account (config) + the other side (a treasury / bank / settlement account) with no party.
// The same shape as the entries made by hand; the key in cheque_no: debtor-… (a retry returns the same JE)
export const DEBTOR_KEY = /^debtor-[A-Za-z0-9-]{8,60}$/;
export type DebtorRules = { party: string; other: string };
const debtorRules = new Map<string, DebtorRules>(); // من erpDebtorJournal بس - through erpDebtorJournal only
function debtorProblem(body: Record<string, unknown>): string | null {
  const key = String(body.cheque_no ?? "");
  const rules = debtorRules.get(key);
  const debtors = dashboardConfig.home.debtors.account;
  if (!rules || !rules.party || !rules.other || rules.other === debtors || !DEBTOR_KEY.test(key)) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  if (rows.length !== 2) return "لازم سطرين";
  const [mine, other] = [rows.find((r) => r.account === debtors), rows.find((r) => r.account === rules.other)];
  if (!mine || !other) return "الحسابات مش مسموحة";
  if (mine.party !== rules.party || !mine.party_type || other.party || other.party_type) return "الطرف غلط";
  if (rows.some((r) => r.reference_type || r.reference_name)) return "سطر فيه ربط";
  const v = (r: Record<string, unknown>, k: string) => Number(r[`${k}_in_account_currency`] ?? 0);
  const [d, c] = [v(mine, "debit"), v(mine, "credit")];
  if (!(d >= 0) || !(c >= 0) || d > 0 === c > 0 || d + c > 50_000_000) return "المبلغ غلط";
  if (Math.abs(v(other, "credit") - d) > 0.001 || Math.abs(v(other, "debit") - c) > 0.001) return "القيد مش متوازن";
  return null;
}
// محاولة واحدة (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
export async function erpDebtorJournal(rules: DebtorRules, doc: Record<string, unknown>): Promise<string> {
  const key = String(doc.cheque_no ?? "");
  debtorRules.set(key, rules);
  try {
    const problem = debtorProblem(doc);
    if (problem) throw new ErpWriteBlocked(`🔒 القيد ده مش مسموح: ${problem}`);
    const { baseUrl } = erpSettings();
    const path = `/api/resource/${encodeURIComponent("Journal Entry")}`;
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    debtorRules.delete(key);
  }
}

// ===== ➕ تدخيل خزنة: الباب الوحيد لقيد جديد على الخزينة الرئيسية غير المدينين - the only way to a new entry on the main treasury besides the debtors =====
// سطرين بالظبط: الخزينة الرئيسية + حساب واحد متفق عليه، متوازن، من غير ربط، ومفتاحه tent-… - exactly two lines: the main treasury + one agreed account,
// balanced, no links, keyed tent-…
export const TREASURY_KEY = /^tent-[A-Za-z0-9-]{8,60}$/;
export type TreasuryRules = { other: string; party: string | null };
const treasuryRules = new Map<string, TreasuryRules>();
function treasuryProblem(body: Record<string, unknown>): string | null {
  return pairProblem(body, treasuryRules.get(String(body.cheque_no ?? "")), mainTreasuryAccount());
}
// سطرين متوازنين: main (من غير طرف) + rules.other - two balanced lines: main (no party) + rules.other
function pairProblem(body: Record<string, unknown>, rules: TreasuryRules | undefined, main: string): string | null {
  if (!rules || !rules.other || rules.other === main || !TREASURY_KEY.test(String(body.cheque_no ?? ""))) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.voucher_type !== "Journal Entry" || body.multi_currency) return "النوع غلط";
  const rows = Array.isArray(body.accounts) ? (body.accounts as Record<string, unknown>[]) : [];
  const [box, other] = [rows.find((r) => r.account === main), rows.find((r) => r.account === rules.other)];
  if (rows.length !== 2 || !box || !other) return "الحسابات مش مسموحة";
  if (box.party || box.party_type || String(other.party ?? "") !== (rules.party ?? "") || !!other.party !== !!other.party_type) return "الطرف غلط";
  if (rows.some((r) => r.reference_type || r.reference_name)) return "سطر فيه ربط";
  const v = (r: Record<string, unknown>, k: string) => Number(r[`${k}_in_account_currency`] ?? 0);
  const [d, c] = [v(other, "debit"), v(other, "credit")];
  if (!(d >= 0) || !(c >= 0) || d > 0 === c > 0 || d + c > 50_000_000) return "المبلغ غلط";
  if (Math.abs(v(box, "credit") - d) > 0.001 || Math.abs(v(box, "debit") - c) > 0.001) return "القيد مش متوازن";
  return null;
}
// ===== ➕ رصيد افتتاحي: المحفظة / الخزنة مدين، و«من حساب» دائن. الخزينة الرئيسية ممنوعة على الناحيتين =====
// An opening balance: the wallet / box is debited, the chosen account credited. The main treasury is refused on both sides
export type OpeningRules = TreasuryRules & { target: string };
const openingRules = new Map<string, OpeningRules>();
function openingProblem(body: Record<string, unknown>): string | null {
  const rules = openingRules.get(String(body.cheque_no ?? ""));
  if (!rules || !rules.target || [rules.target, rules.other].includes(mainTreasuryAccount())) return "الحساب مش مسموح";
  const row = ((body.accounts ?? []) as Record<string, unknown>[]).find((r) => r.account === rules.target);
  return Number(row?.debit_in_account_currency ?? 0) > 0 ? pairProblem(body, rules, rules.target) : "المحفظة لازم تبقى مدين";
}
export const erpOpeningJournal = (rules: OpeningRules, doc: Record<string, unknown>): Promise<string> => postPair(openingRules, rules, openingProblem, doc);
export const erpTreasuryJournal = (rules: TreasuryRules, doc: Record<string, unknown>): Promise<string> => postPair(treasuryRules, rules, treasuryProblem, doc);
// محاولة واحدة (اللي بينادي بيدوّر بالمفتاح قبل أي إعادة) - one attempt (the caller looks the key up before any retry)
async function postPair<R>(checked: Map<string, R>, rules: R, problemOf: (doc: Record<string, unknown>) => string | null, doc: Record<string, unknown>): Promise<string> {
  const key = String(doc.cheque_no ?? "");
  checked.set(key, rules);
  try {
    const problem = problemOf(doc);
    if (problem) throw new ErpWriteBlocked(`🔒 القيد ده مش مسموح: ${problem}`);
    const path = `/api/resource/${encodeURIComponent("Journal Entry")}`;
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(erpSettings().baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    checked.delete(key);
  }
}

// (2) مرتجع (Sales Invoice is_return، Credit Note) بيوزر المناديب: على الفاتورة الأصلية بس، كل السطور بالسالب ومن نفس
// مخزن العربية، update_stock، معتمد. الـ marker في remarks
// (2) A return (Sales Invoice is_return, Credit Note) as the reps' user: against the original only, every line negative and
// from the same van warehouse, update_stock, submitted. The marker in remarks
const EDIT_MARKER = /\[inv-edit:\d{6}\]/;
export const editMarkerOf = (body: Record<string, unknown>) => EDIT_MARKER.exec(String(body.remarks ?? ""))?.[0] ?? "";
export type ReturnRules = { against: string; warehouse: string; customer: string };
const returnChecked = new Set<string>(); // من erpReturnInvoice بس - through erpReturnInvoice only
let returnRules: ReturnRules | null = null;
function returnProblem(body: Record<string, unknown>): string | null {
  const rules = returnRules;
  if (!rules) return "مفيش قواعد";
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (Number(body.is_return) !== 1 || body.return_against !== rules.against) return "لازم مرتجع على الفاتورة الأصلية";
  if (body.customer !== rules.customer) return "العميل غلط";
  if (Number(body.update_stock) !== 1 || Number(body.is_pos)) return "لازم update_stock ومن غير POS";
  const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  if (!items.length || items.length > 60) return "الأصناف غلط";
  for (const it of items) if (!(Number(it.qty) < 0) || it.warehouse !== rules.warehouse || !it.item_code) return "سطر غلط";
  return null;
}
export async function erpReturnInvoice(auth: string, rules: ReturnRules, doc: Record<string, unknown>): Promise<string> {
  returnRules = rules;
  const problem = returnProblem(doc);
  const marker = editMarkerOf(doc);
  if (problem || !marker) throw new ErpWriteBlocked(`🔒 المرتجع ده مش مسموح: ${problem ?? "من غير marker"}`);
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent("Sales Invoice")}`;
  returnChecked.add(marker);
  try {
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) }, auth);
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    returnChecked.delete(marker);
  }
}

// ===== 💵 تحصيل (Payment Entry جديد Receive من عميل، موزع على أقدم فواتيره) - a collection (a NEW Receive Payment Entry) =====
// نوع كتابة جديد مسموح: Payment Entry جديدة بس (docstatus 1، مش amend، من غير اسم)، Receive من Customer، المبلغ > 0،
// والتوزيع على فواتير بيع بس ومجموعه ≤ المبلغ. عمره ما بيلغي / يعدّل / يمسح حاجة
// A new allowed write type: a NEW Payment Entry only (docstatus 1, no amend, no name), Receive from a Customer, amount > 0,
// allocated to Sales Invoices only, never more than the amount. It never cancels / edits / deletes anything
const collectionChecked = new Set<string>(); // من erpCollectionPayment بس - through erpCollectionPayment only
const COLLECTION_MARKER = /\[rep-collection:[^\]]+\]/;
const collectionMarkerOf = (body: Record<string, unknown>) => COLLECTION_MARKER.exec(String(body.remarks ?? ""))?.[0] ?? "";
function collectionProblem(body: Record<string, unknown>): string | null {
  if (body.amended_from || body.name) return "amend / اسم ممنوع";
  if (Number(body.docstatus) !== 1) return "لازم docstatus 1";
  if (body.payment_type !== "Receive" || body.party_type !== "Customer" || !body.party) return "لازم Receive من عميل";
  const paid = Number(body.paid_amount);
  if (!(paid > 0) || !Number.isFinite(paid) || Math.abs(Number(body.received_amount) - paid) > 0.001) return "المبلغ غلط";
  if (!body.paid_to || !body.paid_from) return "الحسابات ناقصة";
  const refs = Array.isArray(body.references) ? (body.references as Record<string, unknown>[]) : [];
  let sum = 0;
  for (const r of refs) {
    const a = Number(r.allocated_amount);
    if (r.reference_doctype !== "Sales Invoice" || !r.reference_name || !(a > 0)) return "توزيع غلط";
    sum += a;
  }
  if (sum > paid + 0.01) return "التوزيع أكبر من المبلغ";
  return null;
}
// محاولة واحدة (الإعادة ممكن تعمل اتنين؛ اللي بينادي بيدوّر على الـ marker قبل أي إعادة) - one attempt (the caller
// looks for the marker before any retry)
export async function erpCollectionPayment(auth: string, doc: Record<string, unknown>): Promise<string> {
  const problem = collectionProblem(doc);
  const marker = collectionMarkerOf(doc);
  if (problem || !marker) throw new ErpWriteBlocked(`🔒 التحصيل ده مش مسموح: ${problem ?? "من غير marker"}`);
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent("Payment Entry")}`;
  collectionChecked.add(marker);
  try {
    const body = await erpAttempt<{ data: { name: string } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) }, auth);
    return String(body.data?.name ?? "");
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    collectionChecked.delete(marker);
  }
}

// 👥 دمج عميل في عميل: ممنوع لو drop عليه أي حركة (فاتورة / دفعة / قيد / إذن / أمر بيع، حتى الملغية) - ERPNext بيعدّل مستنداته
// Merging a customer into another: refused when drop has any transaction (even cancelled) - ERPNext would rewrite its documents
export async function erpMergeCustomer(drop: string, keep: string): Promise<void> {
  const linked = await customerTransactions(drop);
  if (Object.keys(linked).length)
    throw new ErpWriteBlocked(`🔒 مينفعش يتدمج — عليه ${Object.entries(linked).map(([d, n]) => `${n} ${d}`).join("، ")}. ادمجه من ERPNext بنفسك`);
  const key = `${drop}→${keep}`;
  mergeChecked.add(key);
  try {
    await erpPost("/api/method/frappe.client.rename_doc", { doctype: "Customer", old_name: drop, new_name: keep, merge: 1 });
  } finally {
    mergeChecked.delete(key);
  }
}

// ✏️ تعديل ترول (Kiln Exit) من شاشة الأوبريتر: خانات الطرحة بس، وعلى مسودة بس (docstatus 0). معتمد أو ملغي = مرفوض
// قبل ما يوصل ERPNext (عمره ما بيلغي / يعمل amend / يمسح). Kiln Exit مش submittable، فده حماية زيادة
// Edit a trolley (Kiln Exit) from the operator screen: batch fields only, on a draft only (docstatus 0). Submitted or
// cancelled = refused before reaching ERPNext (never cancels / amends / deletes). Kiln Exit is not submittable; this is a safety net
export async function erpEditKilnExit(name: string, values: Record<string, unknown>): Promise<void> {
  const fields = Object.keys(values);
  if (!fields.length) return;
  const bad = fields.filter((f) => !KILN_EXIT_EDIT_FIELDS.has(f));
  if (bad.length) throw new ErpWriteBlocked(`🔒 الخانات دي مش بتتعدل: ${bad.join(", ")}`);
  const { message } = await erpPost<{ message: { name: string; docstatus: number }[] }>("/api/method/frappe.client.get_list", {
    doctype: "Kiln Exit",
    filters: [["name", "=", name]],
    fields: ["name", "docstatus"],
    limit_page_length: 1,
  });
  if (!message?.length) throw new ErpError(`الترول ${name} مش موجود في ERPNext`);
  if (Number(message[0].docstatus) !== 0) throw new ErpWriteBlocked(`🔒 ${name} معتمد أو ملغي في ERPNext — مش بيتعدل من هنا`);
  kilnExitChecked.add(name);
  try {
    await erpPost("/api/method/frappe.client.set_value", { doctype: "Kiln Exit", name, fieldname: values });
  } finally {
    kilnExitChecked.delete(name);
  }
}

// 🌲 كود صنف فيه كتابة قديمة لـ «جازوارينا» ← نفس الكود بالكتابة الجديدة بس (من غير دمج). scripts/rename-casuarina.ts
// An item code with an old «جازوارينا» spelling → the same code in the new spelling only (never a merge)
export async function erpRenameCasuarinaItem(oldName: string): Promise<string> {
  const newName = fixCasuarina(oldName);
  if (newName === oldName) throw new ErpWriteBlocked("🔒 الكود ده مفيهوش كتابة قديمة");
  const key = `${oldName}→${newName}`;
  itemRenameChecked.add(key);
  try {
    const { message } = await erpPost<{ message: string }>("/api/method/frappe.client.rename_doc", { doctype: "Item", old_name: oldName, new_name: newName, merge: 0 });
    return message || newName;
  } finally {
    itemRenameChecked.delete(key);
  }
}
// 🖤 «ضرس» ← «درس» في اسم الصنف بس (الكود زي ما هو). scripts/rename-dars.ts - «ضرس» → «درس» in the item's name only (the code stays)
export async function erpFixDarsName(name: string, itemName: string): Promise<void> {
  if (!/ضرس/.test(itemName)) return;
  itemRenameChecked.add(`text:${name}`);
  try {
    await erpPost("/api/method/frappe.client.set_value", { doctype: "Item", name, fieldname: { item_name: itemName.replace(/ضرس/g, "درس") } });
  } finally {
    itemRenameChecked.delete(`text:${name}`);
  }
}
// 🗑️ تعطيل صنف / مسح صنف مالوش ولا حركة (اللي بينادي بيتأكد، وERPNext نفسه بيرفض لو عليه حاجة) - disable an item / delete one with no transactions
// (the caller checks, and ERPNext itself refuses a linked one)
export async function erpRetireItem(name: string, how: "disable" | "delete"): Promise<void> {
  itemOffChecked.add(name);
  try {
    if (how === "disable") await erpPost("/api/method/frappe.client.set_value", { doctype: "Item", name, fieldname: { disabled: 1 } });
    else {
      const path = `/api/resource/Item/${encodeURIComponent(name)}`;
      await erpAttempt(path, new URL(erpSettings().baseUrl + path), { method: "DELETE" });
    }
  } finally {
    itemOffChecked.delete(name);
  }
}
// ✏️ تصحيح سعر متسجل من النهارده أو بعده - correcting a price that starts today or later
export async function erpEditSellingPrice(p: { name: string; rate: number; from: string }): Promise<void> {
  if (p.from < erpToday() || !(p.rate > 0) || p.rate > 100_000) throw new ErpWriteBlocked("🔒 السعر القديم مش بيتعدل");
  priceEditChecked.add(p.name);
  try {
    await erpPost("/api/method/frappe.client.set_value", { doctype: "Item Price", name: p.name, fieldname: { price_list_rate: p.rate } });
  } finally {
    priceEditChecked.delete(p.name);
  }
}
export async function erpFixCasuarinaItemText(name: string, now: { item_name: string; description: string }): Promise<void> {
  const values = { item_name: fixCasuarina(now.item_name), description: fixCasuarina(now.description) };
  const key = `text:${name}`;
  itemRenameChecked.add(key);
  try {
    await erpPost("/api/method/frappe.client.set_value", { doctype: "Item", name, fieldname: values });
  } finally {
    itemRenameChecked.delete(key);
  }
}

// ===== 🏷️ أكواد الأصناف = أسمائها (lib/item-identity.ts) - item codes = their names =====
// قايمة الأصناف (name + item_name) كل 30 ثانية؛ الكتابة اللي فيها item_code (فاتورة المندوب) بتقراها جديدة الأول ولو القراية
// فشلت الكتابة بتقف (عمرها ما تبعت صنف غلط)
// The item list (name + item_name) every 30 s; a write carrying item_code (a rep invoice) reads it fresh first and stops
// when that read fails (it never sends a wrong item)
const ITEM_MAPS_MS = 30_000;
let itemMaps: { at: number; maps: ItemMaps } | null = null;
let itemMapsLoading: Promise<ItemMaps> | null = null;
function loadItemMaps(): Promise<ItemMaps> {
  itemMapsLoading ??= (async () => {
    const { baseUrl } = erpSettings();
    const url = new URL(baseUrl + "/api/resource/Item");
    url.searchParams.set("fields", JSON.stringify(["name", "item_name"]));
    url.searchParams.set("limit_page_length", "0");
    const { data } = await erpAttempt<{ data: { name: string; item_name: string | null }[] }>("/api/resource/Item", url, {}, undefined, true);
    const maps = buildItemMaps(data ?? []);
    itemMaps = { at: Date.now(), maps };
    return maps;
  })().finally(() => (itemMapsLoading = null));
  return itemMapsLoading;
}
const READ_PATH = /^\/api\/method\/(frappe\.client\.(get_list|get|get_count|get_value)|frappe\.desk\.reportview\.get|frappe\.desk\.form\.load\.getdoctype)$/;
async function itemMapsFor(path: string, init: RequestInit): Promise<ItemMaps> {
  const write = !!init.method && init.method !== "GET" && !READ_PATH.test(path);
  if (write && typeof init.body === "string" && init.body.includes("item_code")) return loadItemMaps(); // جديدة، والفشل بيوقف - fresh; failure stops
  if (itemMaps && Date.now() - itemMaps.at < ITEM_MAPS_MS) return itemMaps.maps;
  try {
    return await loadItemMaps();
  } catch (error) {
    console.warn(`[items] item list failed (${error instanceof Error ? error.message : error}) - using the last one`);
    return itemMaps?.maps ?? EMPTY_MAPS;
  }
}

async function erpAttempt<T>(path: string, url: URL, init: RequestInit, authOverride?: string, raw = false): Promise<T> {
  // القفل الصلب على الكل، وبعده قفل يوزر الداشبورد - the hard lock on everyone, then the dashboard user's lock
  hardGuard(path, init, !!authOverride);
  if (!authOverride) guardWrite(path, init);
  const auth = authOverride ?? erpSettings().auth;
  // الأكواد الجديدة ← اللي ERPNext شايلها دلوقتي (نسخة جديدة كل محاولة، الأصل مش بيتغير) - new codes → ERPNext's current ones
  const maps = raw ? EMPTY_MAPS : await itemMapsFor(path, init);
  const translate = maps.toActual.size > 0 || maps.toCanon.size > 0;
  let sentBody: Record<string, unknown> | null = null;
  if (typeof init.body === "string") {
    try {
      sentBody = JSON.parse(init.body);
    } catch {
      sentBody = null;
    }
  }
  // 👤 مستند جديد: بيتختم باللي عمله (بعد الأقفال، فالأقفال بتفحص الجسم الأصلي) - a NEW document is stamped with who made it
  // (after the locks, so they check the original body)
  const create = (init.method ?? "GET").toUpperCase() === "POST" ? /^\/api\/resource\/([^/]+)$/.exec(path.split("?")[0]) : null;
  if (create && sentBody && !Array.isArray(sentBody)) {
    const stamped = stampDoc(decodeURIComponent(create[1]), sentBody);
    if (stamped !== sentBody) {
      sentBody = stamped;
      init = { ...init, body: JSON.stringify(stamped) };
    }
  }
  if (translate) {
    url = translateUrl(path, url, maps);
    if (sentBody) init = { ...init, body: JSON.stringify(translateBody(path, url, sentBody, maps)) };
  }
  const started = Date.now();
  const timeoutMs = timeoutScope.getStore() ?? TIMEOUT_MS;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: auth, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.name === "TimeoutError"
        ? `no answer after ${timeoutMs / 1000}s`
        : String(error);
    throw new RetryableError(`ERPNext ${path}: request failed (${reason})`);
  }

  const retryable = response.status === 429 || response.status >= 500;
  const Failure = retryable ? RetryableError : ErpError;
  // المهلة بتشمل قراية الرد: قايمة كبيرة بتتحمل ببطء = timeout (كانت بتطلع خطأ خام من غير إعادة → options 502)
  // The timeout covers reading the body too: a big list downloading slowly = a timeout (it used to escape raw, with
  // no retry → options 502)
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? `body not received within ${timeoutMs / 1000}s` : String(error);
    throw new RetryableError(`ERPNext ${path}: request failed (${reason})`);
  }
  let body: { exc_type?: string; exception?: string; message?: unknown } | undefined;
  try {
    body = JSON.parse(text);
  } catch {
    // مش JSON غالبا يبقى Cloudflare مش ERPNext - not JSON usually means Cloudflare, not ERPNext
    throw new Failure(
      `ERPNext ${path}: HTTP ${response.status}, response is not JSON (Cloudflare or wrong FACTORY_API_URL?)`
    );
  }

  if (!response.ok) {
    const detail = serverMessage(body) || body?.exc_type || body?.exception || response.statusText;
    const hint =
      response.status === 401
        ? " - FACTORY_API_KEY / FACTORY_API_SECRET rejected (keys regenerated or API user disabled?)"
        : response.status === 403
          ? " - the API user has no read permission on this DocType"
          : "";
    throw new Failure(`ERPNext ${path}: HTTP ${response.status} (${detail})${hint}`);
  }

  console.log(`[erp] ${path} OK in ${Date.now() - started}ms at ${new Date().toISOString()}`);
  // الرد: أكواد ERPNext ← الأكواد الجديدة (أسماء الأصناف) - the response: ERPNext's codes → the new codes (the item names)
  return (raw ? body : translateResponse(path, url, sentBody, body, maps)) as T;
}

// رسالة الخطأ اللي ERPNext كتبها (frappe.throw) - the error text ERPNext wrote (frappe.throw)
function serverMessage(body: { _server_messages?: unknown; exception?: unknown } | undefined): string {
  try {
    const raw = (body as { _server_messages?: string } | undefined)?._server_messages;
    if (!raw) return "";
    const list = (JSON.parse(raw) as string[]).map((m) => {
      try {
        return String((JSON.parse(m) as { message?: unknown }).message ?? m);
      } catch {
        return m;
      }
    });
    return list.join(" · ").replace(/<[^>]+>/g, "").slice(0, 400);
  } catch {
    return "";
  }
}

// ===== الكتابة بيوزر المبيعات (تطبيق المناديب): SALES_API_KEY / SALES_API_SECRET =====
// Writing as the sales user (the rep app): SALES_API_KEY / SALES_API_SECRET
export function salesErpAuth(): string {
  const key = (process.env.SALES_API_KEY ?? "").trim();
  const secret = (process.env.SALES_API_SECRET ?? "").trim();
  if (!key || !secret) throw new ErpError("SALES_API_KEY / SALES_API_SECRET are not set");
  return `token ${key}:${secret}`;
}

// POST بيوزر معين. retry = false للكتابة (الإعادة بعد timeout ممكن تعمل نسختين) - POST as a given user; no retry for writes
export async function erpPostAs<T = unknown>(auth: string, path: string, body: Record<string, unknown>, retry = false): Promise<T> {
  const { baseUrl } = erpSettings();
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  for (let attempt = 0; ; attempt++) {
    try {
      return await erpAttempt<T>(path, new URL(baseUrl + path), init, auth);
    } catch (error) {
      if (!retry || !(error instanceof RetryableError) || attempt >= RETRY_DELAYS_MS.length) {
        throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

// ERPNext مش بيرد (timeout / 5xx / 429): الكتابة ممكن تستنى في الطابور - ERPNext not answering: a write may be queued
export class ErpUnavailableError extends ErpError {}

// نداء لـ whitelisted method وبيرجع الـ message - call a whitelisted method and return its message
export async function erpCall<T = unknown>(
  method: string,
  params: Record<string, string | number> = {}
): Promise<T> {
  const body = await erpGet<{ message: T }>(`/api/method/${method}`, params);
  return body.message;
}

// تاريخ النهارده بتوقيت مصر (YYYY-MM-DD) - today's date in Egypt time (the server may run in UTC)
// ERP_TODAY=2026-08-31 للتجربة بس (يعرض يوم قديم) - for testing only: show an older day
export function erpToday(): string {
  const override = process.env.ERP_TODAY;
  if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
  return cairoToday();
}

// رصيد حساب لحد تاريخ = مجموع المدين - مجموع الدائن من GL Entry (غير الملغي)
// ERPNext بقى يرفض erpnext.accounts.utils.get_balance_on (403 "is not whitelisted") فبنحسبه بنفس الطريقة بنفسنا
// Account balance up to a date = sum(debit) - sum(credit) of non-cancelled GL Entries. ERPNext now rejects
// get_balance_on (403 "not whitelisted"), so we compute it the same way (same result for balance-sheet accounts)
export async function erpBalanceOn(account: string, date: string): Promise<number> {
  const { message } = await erpPost<{ message: { debit: number | null; credit: number | null }[] }>(
    "/api/method/frappe.client.get_list",
    {
      doctype: "GL Entry",
      filters: [
        ["account", "=", account],
        ["posting_date", "<=", date],
        ["is_cancelled", "=", 0],
      ],
      fields: ["sum(debit) as debit", "sum(credit) as credit"],
      limit_page_length: 0,
    }
  );
  const row = message?.[0];
  const balance = (row?.debit ?? 0) - (row?.credit ?? 0);
  if (!Number.isFinite(balance)) throw new ErpError(`${account}: balance is not a number`);
  return Math.round(balance * 100) / 100;
}

// ===== 📅 تغيير تاريخ عملية (الأدمن بس): إلغاء + amend لنفس المستند بتاريخ جديد - a date move (admin only) =====
// الـ amend الوحيد في أبلكيشناتنا: المستند اللي اتلغى بـ erpAdminCancel بيرجع نسخة -1 بنفس كل حاجة غير التاريخ والملاحظة
// (والربط بالنسخة الجديدة من الفاتورة). الجسم بيتحفظ هنا والقفلين بيقارنوه حرف بحرف، فأي تغيير تاني بيترفض
// The only amend in our apps: a doc cancelled through erpAdminCancel comes back as its -1 copy with everything the same
// except the date and the note (and links to the invoice's new copy). The body is stored here and both locks compare it
// character for character, so any other change is refused
const MOVE_DOCTYPES = new Set(["Sales Invoice", "Payment Entry", "Journal Entry", "Stock Entry", "Stock Reconciliation"]); // المخزن: تعديل من تاب المخزن بس - stock: edits from the stock tab only
const amendChecked = new Map<string, string>(); // `${doctype}/${amended_from}` ← الجسم بالظبط - the exact body
function amendOk(doctype: string, body: Record<string, unknown>, init: RequestInit): boolean {
  const from = String(body.amended_from ?? "");
  if (!MOVE_DOCTYPES.has(doctype) || !from || body.name || Number(body.docstatus) !== 1 || body.doctype !== doctype) return false;
  const want = amendChecked.get(`${doctype}/${from}`);
  return want !== undefined && typeof init.body === "string" && init.body === want;
}
// قراية مستند كامل بأكواد ERPNext نفسها (من غير ترجمة الأصناف) عشان النسخة تتبعت زي ما هي - read a whole doc with
// ERPNext's own codes (no item translation) so the copy is sent exactly as it was
export async function erpGetRaw<T = Record<string, unknown>>(doctype: string, name: string): Promise<T> {
  const { baseUrl } = erpSettings();
  if (doctype === "Item") name = (await loadItemMaps()).toActual.get(name) ?? name;
  const path = "/api/method/frappe.client.get";
  const body = await erpAttempt<{ message: T }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doctype, name }) }, undefined, true);
  return body.message;
}
// translate = الأصناف بأكواد الأبلكيشن وبتتترجم لأكواد ERPNext (تعديل الفاتورة) - translate = app item codes, mapped to ERPNext's (an invoice edit)
export async function erpAmendMoved(doctype: string, doc: Record<string, unknown>, translate = false): Promise<{ name: string; docstatus: number }> {
  if (!MOVE_DOCTYPES.has(doctype)) throw new ErpWriteBlocked(`🔒 تغيير تاريخ ${doctype} مش مسموح`);
  const from = String(doc.amended_from ?? "");
  if (!/^[A-Za-z0-9-]{3,60}$/.test(from)) throw new ErpWriteBlocked("🔒 amend من غير المستند الأصلي");
  if (doc.name || Number(doc.docstatus) !== 1 || doc.doctype !== doctype) throw new ErpWriteBlocked("🔒 النسخة لازم جديدة ومعتمدة");
  const { baseUrl } = erpSettings();
  const path = `/api/resource/${encodeURIComponent(doctype)}`;
  const json = JSON.stringify(doc);
  const key = `${doctype}/${from}`;
  amendChecked.set(key, json);
  try {
    const out = await erpAttempt<{ data: { name: string; docstatus: number } }>(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: json }, undefined, !translate);
    return out.data;
  } catch (error) {
    throw error instanceof ErpError || error instanceof ErpWriteBlocked ? error : new ErpError(String(error));
  } finally {
    amendChecked.delete(key);
  }
}

// ===== 🛡️ إلغاء مستند معتمد (صفحة الأدمن بس: سجل العمليات) - cancelling a submitted document (the admin page only) =====
// المكان الوحيد في أبلكيشناتنا اللي بيلغي في ERPNext. حركات بس (مش مسح ولا amend)، بيوزر الداشبورد، والمعاينة قبله
// The only place in our apps that cancels in ERPNext. Transactions only (never delete or amend), as the dashboard user,
// after the preview
export async function erpAdminCancel(doctype: string, name: string): Promise<void> {
  if (!TRANSACTION_DOCTYPES.includes(doctype)) throw new ErpWriteBlocked(`🔒 إلغاء ${doctype} مش مسموح`);
  if (!/^[A-Za-z0-9-]{3,60}$/.test(name)) throw new ErpWriteBlocked("🔒 اسم مستند غلط");
  const { baseUrl } = erpSettings();
  const path = "/api/method/frappe.client.cancel";
  const key = `${doctype}/${name}`;
  cancelChecked.add(key);
  try {
    await erpAttempt(path, new URL(baseUrl + path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doctype, name }) });
  } catch (error) {
    throw error instanceof RetryableError ? new ErpUnavailableError(error.message) : error;
  } finally {
    cancelChecked.delete(key);
  }
}
