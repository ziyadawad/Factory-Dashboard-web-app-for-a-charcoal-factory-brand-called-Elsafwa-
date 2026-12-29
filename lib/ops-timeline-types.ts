// 🛡️ سجل العمليات (صفحة 9): كل حاجة حصلت من أي حد في خط زمني واحد — الداشبورد، أبلكيشن الفواتير، والشغل اليدوي في ERPNext.
// الشكل والتصنيف والإجماليات والفلتر هنا بس (السيرفر والصفحة وتقرير اليوم بيستخدموا نفسهم). من غير imports سيرفر
// The operations log (page 9): everything that happened, by anyone, in one timeline — the dashboard, the invoices app and the
// manual work in ERPNext. The shape, the categories, the totals and the filter live here only (the server, the page and the
// daily report share them). No server imports
import type { OpRow } from "./ops-log";
import { withOldCasuarina } from "./casuarina";

export type TlSource = "dashboard" | "rep" | "erp" | "operator" | "other";
export const SOURCE_BADGE: Record<TlSource, { icon: string; label: string; short: string }> = {
  dashboard: { icon: "🖥️", label: "الداشبورد", short: "الداشبورد" },
  rep: { icon: "📱", label: "أبلكيشن الفواتير", short: "الأبلكيشن" },
  erp: { icon: "🗂️", label: "ERPNext يدوي", short: "ERPNext" },
  operator: { icon: "🔥", label: "الأوبريتر", short: "الأوبريتر" },
  other: { icon: "🌐", label: "الموقع / لينك مشاركة", short: "الموقع" },
};

export type TlCategory = "invoices" | "collections" | "deposits" | "wallets" | "edits" | "cancels" | "vouchers" | "stock" | "customers" | "production" | "logins" | "other";
// بترتيب تقرير اليوم - in the daily report's order
export const TL_CATEGORIES: [TlCategory, string][] = [
  ["invoices", "🧾 فواتير"],
  ["collections", "💵 تحصيلات"],
  ["deposits", "⬆️ توريد"],
  ["wallets", "📥 تأكيد محافظ"],
  ["edits", "✏️ تعديلات"],
  ["cancels", "🗑️ إلغاء"],
  ["vouchers", "🏦 سندات وقيود"],
  ["stock", "🚚 تحميل ومخازن"],
  ["customers", "👥 عملاء"],
  ["production", "🔥 إنتاج"],
  ["other", "⚙️ تاني"],
  ["logins", "🔑 دخول"],
];
export const TL_CATEGORY_LABEL = Object.fromEntries(TL_CATEGORIES) as Record<TlCategory, string>;
// اللي ليه إجمالي فلوس - the categories with a money total
export const MONEY_CATEGORIES: TlCategory[] = ["invoices", "collections", "deposits", "wallets"];

// ok = ✅ موجود ومعتمد، done = اتعمل ومالوش مستند في ERPNext، replaced = اتلغى وليه نسخة / بديل ساري، cancelled = اتلغى، draft = مسودة
// ok = the document exists and is submitted, done = done, with no ERPNext document of its own, replaced = cancelled, with a
// live copy / substitute, cancelled = cancelled, draft = not submitted
export type TlStatus = "ok" | "done" | "replaced" | "cancelled" | "draft" | "failed";
export const STATUS_LABEL: Record<TlStatus, string> = {
  ok: "✅ موجود ومعتمد",
  done: "✅ اتعمل",
  replaced: "⚠️ اتلغى وليه بديل",
  cancelled: "⚠️ اتلغى",
  draft: "📝 مسودة",
  failed: "❌ فشل",
};
export interface TlDoc {
  doctype: string;
  name: string;
  url: string | null;
  docstatus: number | null; // null = مش موجود / مش معروف - missing / unknown
  replacedBy?: string | null; // النسخة / البديل الساري - the live copy / substitute
}
export interface TlChange {
  key: string;
  before: string;
  after: string;
}
export interface TlRow {
  key: string;
  at: string; // ISO
  source: TlSource;
  who: string;
  action: string;
  label: string;
  category: TlCategory;
  rep: string | null;
  say?: string; // حركة مخزن: اتعمل إيه وفي إيه - a stock movement: what was done, to what
  where?: string | null; // فين: المخزن / العربية / الخزنة - where: the warehouse / van / cash box
  customer: string | null;
  amount: number | null;
  qty: number | null;
  details: string[];
  changes: TlChange[];
  docs: TlDoc[];
  status: TlStatus;
  statusNote?: string; // "بدله …" / مين لغاه - the substitute / who cancelled it
  flags: string[];
  system: boolean; // نبض الميزان / دخول الأوبريتر: مستخبي افتراضيًا - the scale, the operator's logins: hidden by default
  counts: boolean; // المبلغ بيدخل في الإجمالي (مش نسخة معدلة ولا متكرر) - the amount counts in the totals (not an amended copy / a repeat)
  op: OpRow | null; // سطر السجل الأصلي (زراير التعديل / التاريخ / الإلغاء) - the original log row (the action buttons)
}
export type TlCheckKind = "failed" | "cancelled" | "half" | "missing" | "duplicate" | "manual" | "unlogged";
export const CHECK_LABEL: Record<TlCheckKind, string> = {
  failed: "❌ عملية فشلت",
  cancelled: "🗑️ اتلغى ومالوش بديل",
  half: "🧩 نص عملية",
  missing: "❓ مش موجود في ERPNext",
  duplicate: "👯 شكله متكرر",
  manual: "✋ حد غيّر مستند التطبيق بإيده في ERPNext",
  unlogged: "🕳️ مستند من التطبيق من غير سطر في السجل",
};
export interface TlCheck {
  kind: TlCheckKind;
  level: "red" | "amber"; // red = محتاج مراجعة، amber = للعلم - needs a look / for information
  at: string;
  who: string;
  title: string;
  detail: string;
  amount: number | null;
  docs: TlDoc[];
  row: string | null; // مفتاح السطر - the row's key
}
export interface Timeline {
  from: string;
  to: string;
  generatedAt: string;
  rows: TlRow[]; // الأحدث الأول - newest first
  checks: TlCheck[];
  checked: { writes: number; docs: number; ok: number }; // اللي اتراجع - what was reconciled
  people?: Record<string, { name: string; photo: string | null }>; // 👤 اسم اللي بيظهر وصورته لكل «مين» - the shown name and photo of each "who"
  notes: string[]; // حاجة ما اتقرتش (الأرقام ناقصة) - something that couldn't be read
}

// «ziyad بالنيابة عن كريم» = اتنين - two people
export const peopleIn = (who: string) => who.split(" بالنيابة عن ");

// ===== السطر بالكلام - the row in words =====
const egp = (n: number) => `${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })} ج`;
export const plainLabel = (label: string) => label.replace(/^[^\u0621-\u064AA-Za-z]+/, "");
const KIND_ICON: Partial<Record<TlCategory, string>> = { invoices: "🧾", collections: "💵", deposits: "⬆️", stock: "📦", vouchers: "🏛️" };
export const iconOf = ({ label, action, category, docs }: TlRow) => (action === "erp_create" || action === "app_doc" ? (docs[0]?.doctype.startsWith("Stock ") ? "📦" : KIND_ICON[category]) : null) ?? (label.slice(0, label.length - plainLabel(label).length).trim() || "⚙️");
export function sentenceOf(r: TlRow): string {
  const to = r.customer ? ` لـ «${r.customer}»` : "";
  const from = r.customer ? ` من «${r.customer}»` : "";
  const by = r.amount !== null ? ` بـ ${egp(r.amount)}` : "";
  const type = r.docs[0]?.doctype ?? "";
  const doc = type === "Sales Invoice" ? "فاتورة" : type === "Payment Entry" ? "سند" : type === "Journal Entry" ? "قيد" : type === "Stock Reconciliation" ? "جرد" : "حركة مخزن";
  if (r.action === "erp_cancel") return `إلغاء ${doc}${to}${by}`;
  if (r.action === "erp_edit") return `تعديل على ${doc}${to}${by}`;
  if (r.action === "erp_submit") return `اعتماد ${doc}${to}${by}`;
  if (r.say && r.category !== "deposits") return `${r.category === "edits" ? "نسخة معدّلة — " : ""}${r.say}`;
  if (r.action === "erp_create" || r.action === "app_doc") {
    if (type === "Sales Invoice") return (r.amount ?? 0) < 0 ? `مرتجع${from}${by}` : r.category === "edits" ? `نسخة معدّلة من فاتورة${to}${by}` : `فاتورة بيع${to}${by}`;
    if (r.category === "collections") return `تحصيل ${egp(r.amount ?? 0)}${from}`;
    if (r.category === "deposits") return `توريد ${egp(r.amount ?? 0)} للخزنة الرئيسية${r.rep ? ` من ${r.rep}` : ""}`;
    return `${plainLabel(r.label).replace(/^نسخة معدلة — /, "نسخة معدّلة: ")}${to}${by}`;
  }
  if (r.action === "invoice") return `فاتورة بيع${to}${by}`;
  if (r.action === "add_on") return `إضافة على فاتورة${to}${by}`;
  if (r.action === "collection") return `تحصيل${r.amount !== null ? ` ${egp(r.amount)}` : ""}${from}`;
  if (r.action === "settlement") return `توريد${r.amount !== null ? ` ${egp(r.amount)}` : ""} للخزنة الرئيسية${r.rep ? ` من ${r.rep}` : ""}`;
  return `${plainLabel(r.label)}${to}${by}`;
}

// ===== الفلتر - the filter =====
export interface TlFilter {
  source: TlSource | "";
  who: string;
  rep: string;
  action: string;
  category: TlCategory | "failed" | "";
  customer: string;
  q: string;
  system: boolean;
}
export const NO_FILTER: TlFilter = { source: "", who: "", rep: "", action: "", category: "", customer: "", q: "", system: false };
const AR = /[\u064B-\u065F\u0640]/g;
export const fold = (s: string) => s.toLowerCase().replace(AR, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
export const isBad = (r: TlRow) => r.status === "failed" || r.status === "cancelled" || r.flags.length > 0;
export function matches(r: TlRow, f: TlFilter): boolean {
  if (r.system && !f.system && !f.action) return false;
  if (f.source && r.source !== f.source) return false;
  if (f.who && !peopleIn(r.who).includes(f.who)) return false;
  if (f.rep && r.rep !== f.rep) return false;
  if (f.action && r.label !== f.action) return false;
  if (f.category === "failed" ? r.status !== "failed" : f.category && r.category !== f.category) return false;
  if (f.customer && !fold(r.customer ?? "").includes(fold(f.customer))) return false;
  if (f.q) {
    const text = fold(withOldCasuarina([r.who, r.label, r.rep, r.customer, r.amount, ...r.details, ...r.docs.flatMap((d) => [d.name, d.replacedBy]), r.statusNote, r.op?.path].filter(Boolean).join(" ")));
    if (!fold(f.q).split(/\s+/).filter(Boolean).every((w) => text.includes(w) || text.includes(w.replace(/,/g, "")))) return false;
  }
  return true;
}

// ===== إجماليات اليوم / الفترة - the day's / period's totals =====
export type TlTotals = Record<TlCategory | "failed", { n: number; sum: number }>;
export function totalsOf(rows: TlRow[]): TlTotals {
  const t = Object.fromEntries([...TL_CATEGORIES.map(([c]) => c), "failed"].map((c) => [c, { n: 0, sum: 0 }])) as TlTotals;
  for (const r of rows) {
    if (r.status === "failed") {
      t.failed.n++;
      continue; // الفاشل مش فاتورة ولا تحصيل - a failed one is no invoice / collection
    }
    t[r.category].n++;
    if (r.counts && r.amount !== null && r.status !== "cancelled" && MONEY_CATEGORIES.includes(r.category)) t[r.category].sum = Math.round((t[r.category].sum + r.amount) * 100) / 100;
  }
  return t;
}
