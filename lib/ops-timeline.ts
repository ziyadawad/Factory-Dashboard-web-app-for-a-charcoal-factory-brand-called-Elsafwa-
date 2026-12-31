// 🛡️ سجل العمليات (صفحة 9) على السيرفر: سطور السجل عندنا (Neon: ops_log) + الشغل اليدوي في ERPNext **لايف** = خط زمني واحد،
// وكل سطر بيتراجع على مستنده الفعلي في ERPNext (موجود ومعتمد؟ اتلغى؟ بدله إيه؟)، وفي الآخر مراجعة: فشل / اتلغى / نص عملية /
// ناقص / متكرر. قراية بس: مفيش أي كتابة في ERPNext، ومفيش نسخة من شغل ERPNext بتتخزن في Neon (كاش في الذاكرة / Vercel بس)
// The operations log (page 9), server side: our own log rows (Neon: ops_log) + the manual work in ERPNext read LIVE = one
// timeline; every row is checked against its actual ERPNext document (exists and submitted? cancelled? replaced by what?),
// ending with a reconciliation: failed / cancelled / half done / missing / duplicated. Read only: nothing is written to
// ERPNext and no copy of ERPNext's work is stored in Neon (memory / Vercel cache only)
import { lastWrite } from "./last-write";
import { getCache } from "@vercel/functions";
import { dashboardConfig } from "@/config/dashboard.config";
import { fullNames } from "./account-details";
import { actorInRemark, stripActor } from "./actor-context";
import { currentName } from "./user-names";
import { cairoBounds, cairoDateOf, cairoMidnightUtc, cairoTimeOf, addDays } from "./cairo-day";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpGet, erpPost } from "./erp";
import { arabicErpError } from "./erp-amend-safe";
import { neon } from "./neon-db";
import { amountOf, categoryOf, changesOf, detailsOf, isSystem } from "./ops-details";
import { OP_LABELS } from "./ops-labels";
import { listOperations, ON_BEHALF, OPS_LIMIT, type OpRow } from "./ops-log";
import type { Timeline, TlCategory, TlChange, TlCheck, TlDoc, TlRow, TlSource, TlStatus } from "./ops-timeline-types";

const DOCTYPES = ["Sales Invoice", "Payment Entry", "Journal Entry", "Stock Entry", "Stock Reconciliation"] as const;
type Doctype = (typeof DOCTYPES)[number];
const AR_DOC: Record<string, string> = { "Sales Invoice": "فاتورة", "Payment Entry": "سند دفع / قبض", "Journal Entry": "قيد يومية", "Stock Entry": "إذن مخزن", "Stock Reconciliation": "جرد مخزن", "Kiln Exit": "طرحة" };
const FIELDS: Record<Doctype, string[]> = {
  "Sales Invoice": ["customer", "customer_name", "grand_total", "is_return", "set_warehouse", "posting_date", "remarks"],
  "Payment Entry": ["party", "party_name", "paid_amount", "payment_type", "paid_from", "paid_to", "reference_no", "remarks", "posting_date"],
  "Journal Entry": ["total_debit", "user_remark", "cheque_no", "posting_date", "`tabJournal Entry Account`.account as account", "`tabJournal Entry Account`.party as party", "`tabJournal Entry Account`.debit as debit", "`tabJournal Entry Account`.credit as credit"],
  "Stock Entry": ["stock_entry_type", "remarks", "posting_date", "`tabStock Entry Detail`.item_code as item", "`tabStock Entry Detail`.qty as qty", "`tabStock Entry Detail`.s_warehouse as s_wh", "`tabStock Entry Detail`.t_warehouse as t_wh"],
  "Stock Reconciliation": ["posting_date", "purpose", "`tabStock Reconciliation Item`.item_code as item", "`tabStock Reconciliation Item`.qty as qty", "`tabStock Reconciliation Item`.warehouse as t_wh"],
};
const BASE = ["name", "owner", "modified_by", "creation", "modified", "docstatus", "amended_from"];
interface Doc {
  doctype: Doctype;
  name: string;
  owner: string;
  modifiedBy: string;
  creation: string; // "YYYY-MM-DD HH:mm:ss" بالقاهرة - Cairo
  modified: string;
  docstatus: number;
  amendedFrom: string | null;
  h: Record<string, unknown>; // الحقول - the fields
  lines: Record<string, unknown>[]; // حسابات القيد / أصناف الإذن - the JE's accounts / the SE's items
}
const s = (v: unknown) => String(v ?? "").trim();
const n2 = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const base = (name: string) => name.replace(/^((?:ACC-SINV(?:-RET)?|ACC-PAY|ACC-JV|JV|MAT-STE|MAT-RECO)-\d{4}-\d+)-\d{1,2}$/, "$1");
// يوزر التطبيقات (مش بني آدم في ERPNext) - the apps' own users (no person working inside ERPNext)
const isApp = (user: string) => /^(dashboard|sales)@/i.test(user) || user === "Administrator" || user === "Guest" || !user;
const shortAcc = (a: string) => a.replace(/ - AC$/, "").replace(/^\d+\s*-\s*/, "");
// وقت ERPNext (بالقاهرة) ← ISO - an ERPNext time (Cairo local) → ISO
function isoOf(t: string): string {
  const [day, time = "00:00:00"] = t.split(" ");
  const [h, m, sec] = time.split(":").map(Number);
  const at = Date.parse(cairoMidnightUtc(day)) + (h * 3600 + m * 60 + (sec || 0)) * 1000;
  return Number.isFinite(at) ? new Date(at).toISOString() : new Date(0).toISOString();
}

// ===== قراية ERPNext - reading ERPNext =====
function fold(doctype: Doctype, rows: Record<string, unknown>[]): Doc[] {
  const out = new Map<string, Doc>();
  for (const r of rows) {
    const name = s(r.name);
    const d = out.get(name) ?? { doctype, name, owner: s(r.owner), modifiedBy: s(r.modified_by), creation: s(r.creation).slice(0, 19), modified: s(r.modified).slice(0, 19), docstatus: Number(r.docstatus), amendedFrom: s(r.amended_from) || null, h: r, lines: [] };
    if (doctype === "Journal Entry" || doctype.startsWith("Stock ")) d.lines.push(r);
    out.set(name, d);
  }
  return Array.from(out.values());
}
async function read(doctype: Doctype, filters: unknown[]): Promise<Doc[]> {
  const { message } = await erpPost<{ message: Record<string, unknown>[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields: [...BASE, ...FIELDS[doctype]], limit_page_length: 0 });
  return fold(doctype, message ?? []);
}
const doctypeOf = (name: string): Doctype | null => (/^ACC-SINV/.test(name) ? "Sales Invoice" : /^ACC-PAY/.test(name) ? "Payment Entry" : /^(ACC-)?JV/.test(name) ? "Journal Entry" : /^MAT-STE/.test(name) ? "Stock Entry" : /^MAT-RECO/.test(name) ? "Stock Reconciliation" : null);

// ===== سجل التعديلات على مستند (Version) — من صفحة المستند نفسها، قراية بس =====
// a document's own change history (Version), as its page shows it; read only
interface Version {
  by: string;
  at: string;
  changed: [string, unknown, unknown][];
  rows: number; // سطور الأصناف / الحسابات اللي اتغيرت - item / account rows changed
}
const HISTORY_KEY = (day: string) => `ops-timeline:versions:v1:${day}`;
const memory = new Map<string, Version[]>(); // "name|modified" ← النسخة دي من المستند عمرها ما تتغير - this state of the document never changes
const shared = () => !!process.env.VERCEL && process.env.NEON_CACHE !== "off";
const names = new Map<string, string>(); // user ← الاسم الكامل - full names
async function readVersions(docs: Doc[], day: string, budgetMs: number): Promise<{ get: (d: Doc) => Version[] | null; missed: number }> {
  const key = (d: Doc) => `${d.name}|${d.modified}`;
  if (shared() && docs.some((d) => !memory.has(key(d)))) {
    const raw = (await getCache().get(HISTORY_KEY(day)).catch(() => null)) as Record<string, Version[]> | null;
    if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw)) if (!memory.has(k)) memory.set(k, v);
  }
  const todo = docs.filter((d) => !memory.has(key(d)));
  const until = Date.now() + budgetMs;
  let i = 0;
  let missed = 0;
  // 4 مع بعض بس (ERPNext بيبطأ مع الضغط) - 4 at a time only (ERPNext slows under load)
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (i < todo.length) {
        const d = todo[i++];
        if (Date.now() > until) {
          missed++;
          continue;
        }
        try {
          const out = await erpGet<{ docinfo?: { versions?: { owner: string; creation: string; data: string }[] } }>("/api/method/frappe.desk.form.load.get_docinfo", { doctype: d.doctype, name: d.name });
          memory.set(
            key(d),
            (out.docinfo?.versions ?? []).map((v) => {
              const data = JSON.parse(v.data || "{}") as { changed?: [string, unknown, unknown][]; row_changed?: unknown[]; added?: unknown[]; removed?: unknown[] };
              return { by: v.owner, at: s(v.creation).slice(0, 19), changed: (data.changed ?? []).filter((c) => c[0] in FIELD_LABEL || c[0] === "docstatus"), rows: (data.row_changed?.length ?? 0) + (data.added?.length ?? 0) + (data.removed?.length ?? 0) };
            })
          );
        } catch {
          missed++;
        }
      }
    })
  );
  if (shared() && todo.length > missed) {
    const all = Object.fromEntries(docs.filter((d) => memory.has(key(d))).map((d) => [key(d), memory.get(key(d))]));
    await getCache().set(HISTORY_KEY(day), all, { ttl: 3 * 24 * 3600, name: "" }).catch(() => undefined);
  }
  if (memory.size > 4000) for (const k of Array.from(memory.keys()).slice(0, 2000)) memory.delete(k);
  return { get: (d) => memory.get(key(d)) ?? null, missed };
}
// الحقول اللي تهم في «قبل ← بعد» - the fields worth showing in before → after
const FIELD_LABEL: Record<string, string> = {
  posting_date: "التاريخ",
  customer: "العميل",
  party: "الطرف",
  grand_total: "الإجمالي",
  discount_amount: "الخصم",
  additional_discount_percentage: "نسبة الخصم",
  paid_amount: "المبلغ",
  paid_from: "من حساب",
  paid_to: "لحساب",
  mode_of_payment: "طريقة الدفع",
  reference_no: "المرجع",
  total_debit: "إجمالي القيد",
  user_remark: "البيان",
  remarks: "الملاحظات",
  set_warehouse: "المخزن",
  from_warehouse: "من مخزن",
  to_warehouse: "لمخزن",
  stock_entry_type: "نوع الإذن",
  due_date: "الاستحقاق",
  total_qty: "الكمية",
};
const KEY_LABEL: Record<string, string> = { total: "الإجمالي", paid: "المدفوع", remaining: "الباقي", discount: "الخصم", date: "التاريخ", amount: "المبلغ", customerBalance: "رصيد العميل", balance: "الرصيد", status: "الحالة" };
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") return fmt(v);
  const t = Array.isArray(v) ? v.join("، ") : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^(£|ج\.م|EGP)/.test(t.trim()) && /\d/.test(t)) return fmt(Number(t.replace(/[^\d.-]/g, "").replace(/^\.+/, "")) || 0); // "£ or ج.م 1,150.00"
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(t) ? t.split("-").reverse().join("/") : /^\d{2}-\d{2}-\d{4}$/.test(t) ? t.replace(/-/g, "/") : shortAcc(t.split("\n")[0]);
  return clean.length > 90 ? `${clean.slice(0, 90)}…` : clean;
};
function versionChanges(vs: Version[]): TlChange[] {
  const out = new Map<string, TlChange>();
  let rows = 0;
  for (const v of [...vs].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    rows += v.changed.some((c) => c[0] === "docstatus") ? 0 : v.rows;
    for (const [f, before, after] of v.changed) {
      if (!FIELD_LABEL[f]) continue;
      const key = FIELD_LABEL[f];
      // نص ERPNext التلقائي مش تعديل - ERPNext's own automatic text is no edit
      if ((f === "remarks" || f === "due_date") && (show(before) === "—" || /^(No Remarks|لا ملاحظات|Amount EGP)/.test(s(after)))) continue;
      const b = out.get(key)?.before ?? show(before);
      if (b === show(after)) out.delete(key);
      else out.set(key, { key, before: b, after: show(after) });
    }
  }
  if (rows) out.set("السطور", { key: "السطور", before: "—", after: `${rows} سطر اتغير` });
  return Array.from(out.values());
}

// ===== المندوب من المستند - a document's rep =====
const reps = dashboardConfig.sales.reps;
const repByWarehouse = new Map<string, string>(reps.map((r) => [r.warehouse as string, r.name]));
const repName = (id: unknown) => reps.find((r) => r.id === id)?.name ?? null;
const repInText = (t: string) => reps.find((r) => t.includes(r.name))?.name ?? null;
type Boxes = { main: string | null; rep: Map<string, string> };
async function boxesOf(): Promise<Boxes> {
  const { treasuryAccounts } = await import("./rep-treasury");
  const { main, reps: list } = await treasuryAccounts();
  return { main: main.account, rep: new Map(list.filter((r) => r.account).map((r) => [r.account!, r.repName])) };
}
function repOfDoc(d: Doc, boxes: Boxes): string | null {
  const text = `${s(d.h.remarks)} ${s(d.h.user_remark)}`;
  if (d.doctype === "Sales Invoice") return repByWarehouse.get(s(d.h.set_warehouse)) ?? repInText(text);
  if (d.doctype === "Payment Entry") return boxes.rep.get(s(d.h.paid_from)) ?? boxes.rep.get(s(d.h.paid_to)) ?? repInText(text);
  if (d.doctype.startsWith("Stock ")) for (const l of d.lines) { const r = repByWarehouse.get(s(l.s_wh)) ?? repByWarehouse.get(s(l.t_wh)); if (r) return r; }
  if (d.doctype === "Journal Entry") for (const l of d.lines) { const r = boxes.rep.get(s(l.account)); if (r) return r; }
  return repInText(text);
}
const STOCK_TYPE: Record<string, string> = { "Material Transfer": "تحويل", "Material Receipt": "استلام", "Material Issue": "صرف من المخزن", Manufacture: "تصنيع", Repack: "إعادة تعبئة", "Material Transfer for Manufacture": "صرف للتصنيع", "Material Consumption for Manufacture": "استهلاك في التصنيع" };
// 📍 فين: المخزن (العربية باسم مندوبها) أو الخزنة / المحفظة - where: the warehouse (a van by its rep) or the cash box / wallet
const { factory } = dashboardConfig.sales;
const PLACES = new Map<string, string>([[factory.retail.warehouse, "🏪 القطاعي"], [factory.warehouse, "🏭 الرئيسي — تعبئة"], ...factory.sacks.warehouses.map((w): [string, string] => [w.id, "🏭 الرئيسي — إنتاج"])]);
const placeOf = (w: string) => (w ? PLACES.get(w) ?? (repByWarehouse.has(w) ? `🚚 عربية ${repByWarehouse.get(w)}` : shortAcc(w)) : "");
function whereOfDoc(d: Doc): string | null {
  if (d.doctype === "Sales Invoice") return placeOf(s(d.h.set_warehouse)) || null;
  if (d.doctype === "Payment Entry") return `💰 ${shortAcc(s(d.h.payment_type) === "Pay" ? s(d.h.paid_from) : s(d.h.paid_to))}`;
  if (d.doctype === "Journal Entry") return null;
  const all = (k: "s_wh" | "t_wh") => Array.from(new Set(d.lines.map((l) => placeOf(s(l[k]))).filter(Boolean))).slice(0, 2).join("، ");
  return Array.from(new Set([all("s_wh"), all("t_wh")].filter(Boolean))).join(" ← ") || null;
}
const itemsOf = (d: Doc) => d.lines.slice(0, 4).map((l) => `${fmt(n2(l.qty))} ${s(l.item)}`).join("، ") + (d.lines.length > 4 ? ` +${d.lines.length - 4}` : "");
const sayOf = (d: Doc): string | undefined => (d.doctype === "Stock Entry" ? `${STOCK_TYPE[s(d.h.stock_entry_type)] ?? s(d.h.stock_entry_type)}: ${itemsOf(d)}` : d.doctype === "Stock Reconciliation" ? `جرد — الرصيد بقى: ${itemsOf(d)}` : d.doctype === "Payment Entry" && s(d.h.payment_type) === "Pay" ? `صرف ${fmt(n2(d.h.paid_amount))} ج${s(d.h.party) ? ` لـ «${s(d.h.party_name) || s(d.h.party)}»` : ""}` : d.doctype === "Payment Entry" && s(d.h.payment_type) === "Internal Transfer" ? `تحويل فلوس ${fmt(n2(d.h.paid_amount))} ج من ${shortAcc(s(d.h.paid_from))} لـ ${shortAcc(s(d.h.paid_to))}` : undefined);
const customerOfDoc = (d: Doc): string | null => {
  if (d.doctype === "Sales Invoice") return s(d.h.customer_name) || s(d.h.customer) || null;
  if (d.doctype === "Payment Entry") return s(d.h.party_name) || s(d.h.party) || null;
  const parties = Array.from(new Set(d.lines.map((l) => s(l.party)).filter(Boolean)));
  return parties.length ? parties.slice(0, 2).join("، ") + (parties.length > 2 ? ` +${parties.length - 2}` : "") : null;
};
const amountOfDoc = (d: Doc): number | null => (d.doctype === "Sales Invoice" ? n2(d.h.grand_total) : d.doctype === "Payment Entry" ? n2(d.h.paid_amount) : d.doctype === "Journal Entry" ? n2(d.h.total_debit) : null);
// المفيد من المستند في سطر أو اتنين - what the document says, in a line or two
function detailsOfDoc(d: Doc): string[] {
  const out: string[] = [];
  const auto = /^(No Remarks|لا ملاحظات|Amount EGP|Transaction reference)/;
  const note = (t: string) => {
    t = t.replace(/\s*\[(stock|source|van-load|kind):[^\]]*\]/g, ""); // العلامات الداخلية مش للعرض - internal markers aren't shown
    const line = stripActor(t).split("\n").map((x) => x.trim()).find((x) => x && !auto.test(x));
    if (line) out.push(`📝 ${line.slice(0, 160)}`);
  };
  if (d.doctype === "Sales Invoice") {
    if (s(d.h.set_warehouse)) out.push(`المخزن: ${shortAcc(s(d.h.set_warehouse))}`);
    note(s(d.h.remarks));
  } else if (d.doctype === "Payment Entry") {
    out.push(`${shortAcc(s(d.h.paid_from))} ← ${shortAcc(s(d.h.paid_to))}`);
    if (s(d.h.reference_no).length > 2 && s(d.h.reference_no).length < 40) out.push(`المرجع: ${s(d.h.reference_no)}`);
    note(s(d.h.remarks));
  } else if (d.doctype === "Journal Entry") {
    const side = (k: "debit" | "credit") => d.lines.filter((l) => n2(l[k]) > 0).slice(0, 3).map((l) => `${shortAcc(s(l.account))}${s(l.party) ? ` (${s(l.party)})` : ""}`).join("، ");
    out.push(`مدين: ${side("debit")} · دائن: ${side("credit")}`);
    note(s(d.h.user_remark));
  } else if (d.doctype === "Stock Reconciliation") {
    out.push(`المخزن: ${Array.from(new Set(d.lines.map((l) => shortAcc(s(l.t_wh))))).join("، ")}`);
    out.push(d.lines.slice(0, 6).map((l) => `${s(l.item)} = ${fmt(n2(l.qty))}`).join("، ") + (d.lines.length > 6 ? ` +${d.lines.length - 6}` : ""));
  } else {
    const from = Array.from(new Set(d.lines.map((l) => shortAcc(s(l.s_wh))).filter(Boolean)));
    const to = Array.from(new Set(d.lines.map((l) => shortAcc(s(l.t_wh))).filter(Boolean)));
    out.push([STOCK_TYPE[s(d.h.stock_entry_type)] ?? s(d.h.stock_entry_type), [from.slice(0, 2).join("، "), to.slice(0, 2).join("، ")].filter(Boolean).join(" ← ")].filter(Boolean).join(": "));
    out.push(d.lines.slice(0, 6).map((l) => `${fmt(n2(l.qty))} ${s(l.item)}`).join("، ") + (d.lines.length > 6 ? ` +${d.lines.length - 6}` : ""));
    note(s(d.h.remarks));
  }
  // التاريخ لو غير يوم التسجيل - the document's date when it isn't the day it was recorded
  if (s(d.h.posting_date) && s(d.h.posting_date) !== d.creation.slice(0, 10)) out.push(`📅 بتاريخ ${show(s(d.h.posting_date))}`);
  return out.filter(Boolean);
}
function categoryOfDoc(d: Doc, boxes: Boxes): TlCategory {
  if (d.doctype === "Sales Invoice") return Number(d.h.is_return) ? "edits" : "invoices";
  if (d.doctype.startsWith("Stock ")) return "stock";
  if (d.doctype === "Payment Entry") {
    if (s(d.h.payment_type) === "Receive" && s(d.h.party)) return "collections";
    if (s(d.h.paid_to) === boxes.main && boxes.rep.has(s(d.h.paid_from))) return "deposits";
  }
  return "vouchers";
}

// ===== التصنيف لعمليات السجل - the log's categories =====
const CATEGORY: Record<string, TlCategory> = {
  settlement: "deposits", settle_link_day: "deposits", tasweya_deposit: "deposits", wallet_confirm: "wallets", transfer_decision: "collections", pending_payment: "collections",
  tasweya_open: "vouchers", tasweya_move: "vouchers", tasweya_return: "vouchers", treasury_cleanup: "vouchers",
  van_load: "stock", van_load_decision: "stock", change_restore: "edits", transfer_submit: "other",
  operator_exit: "production", kiln_status: "production", scale: "production", batch_edit: "production",
  customer: "customers", customer_note: "customers", customer_link: "customers", rep_customer: "customers", new_customer_decision: "customers", customer_location: "customers", customer_edit: "customers", customer_hide: "customers", customer_move: "customers", customer_removal_decision: "customers", customer_unhide: "customers", customer_export: "customers", customer_delete: "customers", debt_ok: "customers",
};
const catOf = (r: OpRow): TlCategory => CATEGORY[r.action] ?? categoryOf(r) ?? "other";
// المبلغ بيدخل في الإجمالي: العملية اللي بتعمل الفلوس نفسها - the amount counts: the action that made the money itself
const COUNTS = new Set(["invoice", "add_on", "collection", "settlement", "tasweya_deposit", "wallet_confirm", "transfer_decision", "pending_payment"]);
// لازم يبقى ليها مستند ساري - must have a live document
const CREATES: Record<string, Doctype> = { invoice: "Sales Invoice", add_on: "Sales Invoice", collection: "Payment Entry", settlement: "Payment Entry", tasweya_deposit: "Payment Entry", wallet_confirm: "Payment Entry", pending_payment: "Payment Entry", tasweya_return: "Journal Entry" };
// المقصود منها الإلغاء: المستند الملغي = نجحت - cancelling is their purpose: a cancelled document = success
const CANCELS = new Set(["admin_cancel", "invoice_delete", "leftover_payment", "collection_delete", "collection_gone", "treasury_cleanup", "transfer_delete"]);
const HIDDEN = new Set(["addons_seen"]); // مشاهدة بس، مش كتابة - view only, no write

const sourceOf = (r: OpRow): TlSource => (r.source === "dashboard" ? "dashboard" : r.source === "rep" ? "rep" : r.source === "operator" ? "operator" : "other");
const whoOf = (r: OpRow) => (r.actor === "script" ? "سكريبت (تصليح)" : r.source === "rep" && repName(r.actor.replace(/^مندوب\s+/, "")) ? repName(r.actor.replace(/^مندوب\s+/, ""))! : r.actor.replace(/^مندوب\s+/, "").replace(/^share:/, "لينك ").trim() || "؟");

// 🔑 «ziyad بالنيابة عن كريم»: الأبلكيشن اتفتح من الداشبورد من غير رقم (والسطور القديمة: «من حساب ziyad»)
// The app was opened from the dashboard with no PIN (older rows say "من حساب ziyad")
const openerOf = (r: OpRow): string | null => (r.source === "rep" ? / · (\S+) بالنيابة عن [^·]+$/.exec(r.summary)?.[1] ?? / · من حساب (\S+)$/.exec(r.summary)?.[1] ?? null : null);
const whoLine = (r: OpRow) => (openerOf(r) ? `${openerOf(r)}${ON_BEHALF}${whoOf(r)}` : whoOf(r));

export async function buildTimeline(from: string, to: string): Promise<Timeline> {
  const notes: string[] = [];
  const started = Date.now();
  const { start, end } = cairoBounds(from, to);
  const inRange = (t: string) => t.slice(0, 10) >= from && t.slice(0, 10) <= to;
  const swallow = <T,>(what: string, fallback: T) => (e: unknown) => {
    console.error(`[ops-timeline] ${what}:`, e instanceof Error ? e.message : e);
    notes.push(`⚠️ ${what} ما اتقراش دلوقتي — الصورة ناقصة`);
    return fallback;
  };
  const [ops, boxes, kilnExits, ...lists] = await Promise.all([
    listOperations(from, to),
    boxesOf().catch(swallow("خزن المناديب", { main: null, rep: new Map() } as Boxes)),
    erpPost<{ message: Record<string, unknown>[] }>("/api/method/frappe.client.get_list", { doctype: "Kiln Exit", filters: [["creation", ">=", `${from} 00:00:00`], ["creation", "<", `${addDays(to, 1)} 00:00:00`]], fields: ["name", "creation", "trolley", "gross_kg"], limit_page_length: 0 })
      .then((r) => r.message ?? [])
      .catch(() => null),
    // كل مستند اتعمل أو اتغير من أول يوم - every document created or changed since the first day
    ...DOCTYPES.map((dt) => read(dt, [["modified", ">=", `${from} 00:00:00`], ["creation", "<", `${addDays(to, 1)} 00:00:00`]]).catch(swallow(`${AR_DOC[dt]} في ERPNext`, null))),
  ]);
  if (ops.length >= OPS_LIMIT) notes.push(`⚠️ الفترة كبيرة: ظاهر أحدث ${fmt(OPS_LIMIT)} عملية بس — اختار فترة أقصر`);
  const unread = new Set(DOCTYPES.filter((_, i) => lists[i] === null));
  const docs = new Map<string, Doc>();
  for (const l of lists) for (const d of l ?? []) docs.set(d.name, d);

  // مستندات متسمية في السجل ومش في اللي اتقرا - documents named by the log and not read yet
  const load = async (wanted: string[], field: "name" | "amended_from") => {
    for (const dt of DOCTYPES) {
      if (unread.has(dt)) continue; // ERPNext مش بيرد: مانسألوش تاني - ERPNext isn't answering: don't ask again
      const list = Array.from(new Set(wanted.filter((x) => doctypeOf(x) === dt)));
      for (let i = 0; i < list.length; i += 150)
        for (const d of await read(dt, [[field, "in", list.slice(i, i + 150)]]).catch((e) => (unread.add(dt), swallow(`${AR_DOC[dt]} في ERPNext`, [] as Doc[])(e)))) docs.set(d.name, d);
    }
  };
  const named = (r: OpRow) => Array.from(new Set([...r.docs.map((d) => d.name), ...(r.invoice ? [r.invoice] : [])])).filter((x) => doctypeOf(x));
  await load(ops.flatMap(named).filter((x) => !docs.has(x)), "name");
  // 🔁 النسخة المعدلة من أي مستند ملغي - the amended copy of any cancelled document
  const childOf = new Map<string, Doc>();
  const link = () => docs.forEach((d) => d.amendedFrom && (!childOf.has(d.amendedFrom) || d.docstatus === 1) && childOf.set(d.amendedFrom, d));
  link();
  for (let round = 0, asked = new Set<string>(); round < 3; round++) {
    const open = Array.from(docs.values()).filter((d) => d.docstatus === 2 && !childOf.has(d.name) && !asked.has(d.name) && d.modified.slice(0, 10) < from).map((d) => d.name);
    if (!open.length) break;
    open.forEach((x) => asked.add(x));
    await load(open, "amended_from");
    link();
  }
  // بديل من غير amend: نفس المرجع والمبلغ والحسابات - a substitute without an amend: same reference, amount and accounts
  const twinKey = (d: Doc) => (d.doctype === "Payment Entry" && s(d.h.reference_no).length > 3 ? [s(d.h.reference_no), n2(d.h.paid_amount), s(d.h.paid_from), s(d.h.paid_to), s(d.h.party)].join("|") : null);
  const twins = new Map<string, Doc>();
  docs.forEach((d) => { const k = d.docstatus === 1 ? twinKey(d) : null; if (k) twins.set(k, d); });
  const liveOf = (name: string): Doc | null => {
    let d = docs.get(name) ?? null;
    for (let i = 0; d && d.docstatus === 2 && i < 20; i++) {
      const next: Doc | undefined = childOf.get(d.name) ?? twins.get(twinKey(d) ?? "");
      if (!next || next === d) return null;
      d = next;
    }
    return d;
  };
  const tlDoc = (name: string, doctype = doctypeOf(name) ?? ""): TlDoc => {
    const d = docs.get(name);
    const live = d?.docstatus === 2 ? liveOf(name) : null;
    return { doctype, name, url: erpDocUrl(doctype, name), docstatus: d ? d.docstatus : null, replacedBy: live && live.docstatus === 1 ? live.name : null };
  };

  // 👤 الأسامي + سجل التعديلات للشغل اليدوي - people's names + the change history of the manual work
  const touched = Array.from(docs.values()).filter((d) => inRange(d.creation) || inRange(d.modified));
  const manual = touched.filter((d) => !isApp(d.owner) || !isApp(d.modifiedBy));
  // السجل بيتقرا للي ممكن يكون فيه حاجة بس: مستند اتعمل واتعتمد في 15 ثانية من نفس الشخص مفيش بينهم تعديل. والأهم الأول
  // the history is read only where it can say something: a document created and submitted within 15 s by the same person has
  // no edit in between. The most telling ones first
  const settled = (d: Doc) => d.docstatus < 2 && d.owner === d.modifiedBy && inRange(d.creation) && Date.parse(isoOf(d.modified)) - Date.parse(isoOf(d.creation)) < 15_000;
  const telling = manual.filter((d) => !settled(d)).sort((a, b) => Number(inRange(a.creation) && !isApp(a.owner)) - Number(inRange(b.creation) && !isApp(b.owner)));
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const people = Array.from(new Set(manual.flatMap((d) => [d.owner, d.modifiedBy]).filter((u) => !isApp(u) && !names.has(u))));
  const [, history] = await Promise.all([
    people.length ? fullNames(people).then((m) => m.forEach((v, k) => names.set(k, v))) : null,
    days <= 2 ? readVersions(telling, `${from}_${to}`, Math.max(2_000, 24_000 - (Date.now() - started))) : null,
  ]);
  if (history?.missed) notes.push(`⚠️ سجل تعديلات ${history.missed} مستند في ERPNext لسه ما اتقراش — حدّث كمان شوية`);
  if (!history && manual.length) notes.push("ℹ️ الفترة أطول من يومين: شغل ERPNext اليدوي بيظهر (اتعمل / اتلغى) من غير «قبل ← بعد» — افتح اليوم لوحده للتفاصيل");
  const person = (u: string) => names.get(u) ?? u.replace(/@.*/, "");

  // ===== سطور الداشبورد والأبلكيشن - the dashboard's and the app's rows =====
  const rows: TlRow[] = [];
  const known = new Set<string>(); // مستندات ليها سطر في السجل (بأصلها) - documents with a log row (by base name)
  const seenMoney = new Set<string>();
  const exits = [...(kilnExits ?? [])];
  const sortedOps = ops.filter((r) => !HIDDEN.has(r.action)).sort((a, b) => (a.at < b.at ? -1 : 1));
  // دفعات فاتورة الأبلكيشن (المرجع = الفاتورة) - an app invoice's payments (their reference = the invoice)
  const paysOf = new Map<string, Doc[]>();
  docs.forEach((d) => {
    if (d.doctype !== "Payment Entry" || !/^sales@/i.test(d.owner)) return;
    const inv = /\[rep-pay:(ACC-SINV-\d{4}-\d+)/.exec(s(d.h.remarks))?.[1] ?? /^(ACC-SINV-\d{4}-\d+)/.exec(s(d.h.reference_no))?.[1];
    if (inv) paysOf.set(inv, [...(paysOf.get(inv) ?? []), d]);
  });
  for (const r of sortedOps) {
    const list = named(r);
    if ((r.action === "invoice" || r.action === "add_on") && r.status === "ok") {
      const inv = list.find((x) => doctypeOf(x) === "Sales Invoice");
      for (const p of inv ? paysOf.get(base(inv)) ?? [] : []) if (!list.includes(p.name) && !p.amendedFrom && Math.abs(Date.parse(isoOf(p.creation)) - Date.parse(r.at)) < 10 * 60_000) list.push(p.name);
    }
    const tl: TlDoc[] = list.map((x) => tlDoc(x));
    list.forEach((x) => r.status === "ok" && known.add(base(x)));
    const req = (r.request ?? {}) as Record<string, unknown>;
    if (r.action === "operator_exit" && r.status === "ok") {
      const i = exits.findIndex((e) => Number(e.trolley) === Number(req.trolley) && Math.abs(Date.parse(isoOf(s(e.creation).slice(0, 19))) - Date.parse(r.at)) < 60_000);
      if (i >= 0) tl.push({ doctype: "Kiln Exit", name: s(exits.splice(i, 1)[0].name), url: null, docstatus: 1 });
      const last = tl[tl.length - 1];
      if (last) last.url = erpDocUrl("Kiln Exit", last.name);
    }
    const want = CREATES[r.action];
    const primary = want ? list.filter((x) => doctypeOf(x) === want) : list;
    const first = docs.get(primary[0] ?? "") ?? docs.get(list[0] ?? "") ?? null;
    let status: TlStatus = "done";
    let statusNote: string | undefined;
    if (r.status === "failed") status = "failed";
    else if (CANCELS.has(r.action) || r.action === "cancel_request" || r.action === "cancel_request_decision") statusNote = tl.some((d) => d.docstatus === 2 && !d.replacedBy) ? "المستند ملغي فعلًا" : r.action.startsWith("cancel_request") && tl.length ? "الفاتورة لسه سارية" : undefined;
    else {
      const checkable = (want ? primary : list.filter((x) => doctypeOf(x) === "Sales Invoice").length ? list.filter((x) => doctypeOf(x) === "Sales Invoice") : list).map((x) => tlDoc(x)).filter((d) => d.docstatus !== null);
      if (tl.some((d) => d.doctype === "Kiln Exit")) status = "ok";
      else if (checkable.length) {
        const dead = checkable.filter((d) => d.docstatus === 2 && !d.replacedBy);
        // سطر تعديل: القديم ملغي والجديد ساري = تمام - an edit row: the old one cancelled, the new one live = fine
        if (want ? dead.length > 0 : dead.length === checkable.length) status = "cancelled";
        else if (checkable.some((d) => d.docstatus === 0)) status = "draft";
        else if (checkable.some((d) => d.docstatus === 1)) status = "ok";
        else status = "replaced";
        const by = dead[0] && docs.get(dead[0].name);
        if (status === "cancelled" && by) statusNote = isApp(by.modifiedBy) ? undefined : `لغاه ${person(by.modifiedBy)} ${cairoTimeOf(isoOf(by.modified))}`;
        if (status === "replaced") statusNote = `بدله ${Array.from(new Set(checkable.map((d) => d.replacedBy).filter(Boolean))).join("، ")}`;
      }
    }
    // المستند مش في ERPNext خالص، أو ERPNext ما ردش - the document isn't in ERPNext at all, or ERPNext didn't answer
    if (status === "done" && want && primary.length) {
      if (unread.has(want)) statusNote = "ERPNext ما ردش — المستند ما اتراجعش";
      else {
        status = "cancelled";
        statusNote = "مش موجود في ERPNext";
      }
    }
    // 💰 المبلغ: من الطلب، أو من المستندات نفسها (تأكيد محفظة) - the amount: the request's, or the documents' own (wallets)
    let amount = amountOf(r);
    let customer = s(req.customer) || (first && customerOfDoc(first)) || null;
    const extra: string[] = [];
    if (r.action === "wallet_confirm") {
      // الدفعات المتأكدة نفسها (مش التحويل اللي اتعمل من «تحت التأكيد») - the confirmed payments (not the transfer out of the holding account)
      const asked = new Set((Array.isArray(req.pes) ? req.pes : []).map((x) => base(s(x))));
      const pes = list.map((x) => docs.get(x)).filter((d): d is Doc => !!d && asked.has(base(d.name)));
      if (amount === null && pes.length) amount = n2(pes.reduce((t, d) => t + n2(d.h.paid_amount), 0));
      customer = Array.from(new Set(pes.map(customerOfDoc).filter(Boolean))).join("، ") || null;
      const move = list.map((x) => docs.get(x)).find((d) => d && !asked.has(base(d.name)));
      if (move) extra.push(`📥 ${shortAcc(s(move.h.paid_from))} ← ${shortAcc(s(move.h.paid_to))}`);
    }
    if (!customer && /^customer_(un)?hide$/.test(r.action)) customer = s(req.id) || null;
    if (/^customer_/.test(r.action)) customer = /👤 (.+?) (?:— |من الخط)/.exec(r.summary)?.[1] ?? customer;
    if (!customer && r.action === "date_move") customer = / — ([^—]+?) — [\d,]+/.exec(r.summary)?.[1] ?? null;
    if (r.action === "rep_customer" || r.action === "customer_edit") customer = s(req.name) || customer;
    const money = COUNTS.has(r.action) && amount !== null;
    const mKey = `${r.action}|${primary[0] ?? r.id}`;
    const repeat = money && r.status === "ok" && seenMoney.has(mKey);
    if (money && r.status === "ok") seenMoney.add(mKey);
    if (repeat) extra.push("🔁 نفس المستند اتبعت تاني (بيتحسب مرة واحدة)");
    // قبل ← بعد: من الأرقام المتسجلة، أو من الملخص «الخصم: 280 ← 360» - before → after: the recorded figures, or the summary's
    const changes: TlChange[] = changesOf(r).filter((c) => c.key !== "docs").map((c) => ({ key: KEY_LABEL[c.key] ?? c.key, before: show(c.before), after: show(c.after) }));
    let said = false; // الملخص كله اتقال في «قبل ← بعد» - before → after already says the whole summary
    const arrow = /^\S*\s*([^:←]{2,30}):\s*(.+?) ← (.+)$/.exec(r.summary);
    if (arrow && ["discount_edit", "payment_change", "collection_method", "collection_amount"].includes(r.action) && !changes.some((c) => c.key === arrow[1].trim())) {
      changes.unshift({ key: arrow[1].trim(), before: arrow[2], after: arrow[3] });
      said = true;
    }
    if (r.action === "to_credit") changes.unshift({ key: "الدفع", before: "مدفوع", after: "آجل" });
    if (r.action === "to_paid") changes.unshift({ key: "الدفع", before: "آجل", after: "مدفوع" });
    const label = OP_LABELS[r.action] ?? r.action;
    // ⚠️ خطأ ERPNext بالعربي - ERPNext's error in Arabic
    const details = [...(said ? [r.invoice ? `على ${r.invoice}` : ""].filter(Boolean) : detailsOf(r)), ...extra].map((t) => (r.status === "failed" && /⚠️? .*ERPNext/.test(t) ? t.replace(/(⚠️? )([\s\S]*)$/, (_m, a: string, b: string) => a + arabicErpError(new Error(b))) : t));
    rows.push({
      key: `op:${r.id}`, at: r.at, source: sourceOf(r), who: whoLine(r), action: r.action, label, category: catOf(r),
      rep: r.source === "rep" ? whoOf(r) : repName(req.rep) ?? (first && repOfDoc(first, boxes)) ?? repInText(r.summary),
      where: (first && whereOfDoc(first)) ?? null, customer, amount, qty: r.qty,
      details: details.length ? details : [`${label} — ${sourceOf(r) === "rep" ? "أبلكيشن الفواتير" : sourceOf(r) === "operator" ? "شاشة الأوبريتر" : sourceOf(r) === "dashboard" ? "الداشبورد" : r.path || "الموقع"}`], // عمر ما سطر يبقى فاضي - a row is never empty
      changes, docs: tl, status, statusNote, flags: r.flags, system: isSystem(r), counts: money && !repeat, op: r,
    });
  }
  // المستند ليه سطر لو هو أو أصله متسمي، أو اتعمل كدفعة لفاتورة متسمية - named, or the payment of a named invoice
  paysOf.forEach((list, inv) => known.has(inv) && list.forEach((d) => known.add(base(d.name))));

  // العميل / المندوب من سطر تاني لنفس المستند (تأكيد محفظة ← التحصيل نفسه) - the customer / rep from another row of the same document
  const context = new Map<string, TlRow>();
  for (const r of rows) if (r.source === "rep" && r.status !== "failed") r.docs.forEach((d) => !context.has(base(d.name)) && context.set(base(d.name), r));
  const fill = (r: TlRow) => {
    const from = r.docs.map((d) => context.get(base(d.name))).filter((x): x is TlRow => !!x);
    const one = (k: "rep" | "customer") => (new Set(from.map((x) => x[k]).filter(Boolean)).size === 1 ? from.find((x) => x[k])![k] : null);
    r.rep ??= one("rep");
    r.customer ??= one("customer");
  };
  rows.forEach(fill);

  // ===== 🗂️ الشغل اليدوي في ERPNext - the manual work in ERPNext =====
  const checks: TlCheck[] = [];
  const erpRow = (d: Doc, kind: "create" | "submit" | "edit" | "cancel", at: string, who: string, changes: TlChange[], extra: string[] = []) => {
    const doc = tlDoc(d.name, d.doctype);
    const prev = d.amendedFrom && kind === "create" ? docs.get(d.amendedFrom) ?? null : null;
    const what = AR_DOC[d.doctype];
    const label = kind === "create" ? (d.amendedFrom ? `✏️ نسخة معدلة — ${what}` : `➕ ${what} ${d.docstatus === 0 ? "(مسودة)" : "جديدة"}`.replace(/(سند دفع \/ قبض|قيد يومية|إذن مخزن) جديدة/, "$1 جديد")) : kind === "submit" ? `✅ اعتماد — ${what}` : kind === "edit" ? `✏️ تعديل — ${what}` : `🗑️ إلغاء — ${what}`;
    // نسخة معدلة: الفرق عن الأصل - an amended copy: what differs from the original
    const diff: TlChange[] = prev
      ? (["posting_date", "customer", "party", "grand_total", "paid_amount", "paid_from", "paid_to", "reference_no", "total_debit", "user_remark", "set_warehouse"] as const).filter((f) => f in d.h && s(d.h[f]) !== s(prev.h[f])).map((f) => ({ key: FIELD_LABEL[f], before: show(prev.h[f]), after: show(d.h[f]) }))
      : [];
    const status: TlStatus = kind === "cancel" ? (doc.replacedBy ? "replaced" : "cancelled") : d.docstatus === 0 ? "draft" : d.docstatus === 1 ? "ok" : doc.replacedBy ? "replaced" : "cancelled";
    const category: TlCategory = kind === "cancel" ? "cancels" : kind === "create" && !d.amendedFrom ? categoryOfDoc(d, boxes) : kind === "submit" ? categoryOfDoc(d, boxes) : "edits";
    rows.push({
      key: `erp:${d.name}:${kind}:${at}`, at: isoOf(at), source: "erp", who: person(who), action: `erp_${kind}`, label, category,
      rep: repOfDoc(d, boxes), where: whereOfDoc(d), say: sayOf(d), customer: customerOfDoc(d), amount: amountOfDoc(d), qty: null,
      details: [...(d.amendedFrom && kind === "create" ? [`بدل ${d.amendedFrom}`] : []), ...extra, ...detailsOfDoc(d)],
      changes: [...diff, ...changes.filter((c) => !diff.some((x) => x.key === c.key))],
      docs: [doc], status, statusNote: doc.replacedBy ? `بدله ${doc.replacedBy}` : undefined, flags: [], system: false,
      counts: kind === "create" && !d.amendedFrom && d.docstatus !== 0, op: null,
    });
  };
  const cancelledBy = new Map<string, { who: string; at: string; manual: boolean }>();
  for (const d of manual) {
    const human = !isApp(d.owner);
    const vs = history?.get(d) ?? null;
    const mine = (vs ?? []).filter((v) => !isApp(v.by) && inRange(v.at));
    const flip = (to: number) => mine.find((v) => v.changed.some((c) => c[0] === "docstatus" && Number(c[2]) === to)) ?? null;
    const submitted = flip(1);
    const createdNow = human && inRange(d.creation);
    const edits = mine.filter((v) => !v.changed.some((c) => c[0] === "docstatus"));
    if (createdNow) {
      const early = edits.filter((v) => !submitted || v.at <= submitted.at);
      const other = submitted && submitted.by !== d.owner ? [`اعتمده ${person(submitted.by)}`] : [];
      erpRow(d, "create", d.creation, d.owner, versionChanges(early.length && !d.amendedFrom ? early : []), other);
    } else if (submitted) erpRow(d, "submit", submitted.at, submitted.by, versionChanges(edits.filter((v) => v.at <= submitted.at)));
    // تعديل على مستند قديم أو بعد الاعتماد - an edit of an older document, or after submission
    const later = edits.filter((v) => (createdNow || submitted ? !!submitted && v.at > submitted.at : true));
    const byWho = new Map<string, Version[]>();
    later.forEach((v) => byWho.set(v.by, [...(byWho.get(v.by) ?? []), v]));
    byWho.forEach((list, who) => {
      const ch = versionChanges(list);
      if (ch.length) erpRow(d, "edit", list[0].at, who, ch);
    });
    const gone = flip(2) ?? (d.docstatus === 2 && !isApp(d.modifiedBy) && inRange(d.modified) ? { by: d.modifiedBy, at: d.modified } : null);
    if (gone) {
      cancelledBy.set(d.name, { who: person(gone.by), at: isoOf(gone.at), manual: true });
      erpRow(d, "cancel", gone.at, gone.by, [], human ? [] : ["✋ المستند ده كان من التطبيق"]);
    }
  }
  // 🕳️ مستند من التطبيق اتعمل في الفترة ومفيش سطر بيقول عليه (سكريبت): سطر من المستند نفسه - an app document created in the
  // range that no row names (a script's): a row from the document itself
  for (const d of touched) {
    if (!inRange(d.creation) || !/^(dashboard|sales)@/i.test(d.owner) || known.has(base(d.name))) continue;
    const note = s(d.h.remarks) || s(d.h.user_remark);
    const stamp = actorInRemark(note) || currentName(/ - \[([A-Za-z][\w.]{1,30})\]/.exec(note)?.[1] ?? "") || null;
    const doc = tlDoc(d.name, d.doctype);
    const status: TlStatus = d.docstatus === 0 ? "draft" : d.docstatus === 1 ? "ok" : doc.replacedBy ? "replaced" : "cancelled";
    const row: TlRow = {
      key: `app:${d.name}`, at: isoOf(d.creation), source: /^sales@/i.test(d.owner) ? "rep" : "dashboard", who: stamp && stamp !== "script" ? stamp : "سكريبت (تصليح)",
      action: "app_doc", label: /مطابقة مديونية/.test(note) ? "📋 مطابقة مديونيات" : d.amendedFrom ? `✏️ نسخة معدلة — ${AR_DOC[d.doctype]}` : `🧾 ${AR_DOC[d.doctype]} من التطبيق`,
      category: d.amendedFrom || /مطابقة مديونية/.test(note) ? "edits" : categoryOfDoc(d, boxes), rep: repOfDoc(d, boxes), where: whereOfDoc(d), say: sayOf(d), customer: customerOfDoc(d), amount: amountOfDoc(d), qty: null,
      details: detailsOfDoc(d), changes: [], docs: [doc], status, statusNote: doc.replacedBy ? `بدله ${doc.replacedBy}` : undefined, flags: [], system: false, counts: !d.amendedFrom && d.docstatus !== 0, op: null,
    };
    if (!row.details.length) row.details = [note.split("\n")[0] || row.label];
    fill(row);
    rows.push(row);
    checks.push({ kind: "unlogged", level: "amber", at: row.at, who: row.who, title: [`${AR_DOC[d.doctype]} ${d.name}`, row.customer && `👤 ${row.customer}`].filter(Boolean).join(" — "), detail: row.details.join(" · ").slice(0, 260), amount: row.amount, docs: [doc], row: row.key });
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  // ===== 🔴 المراجعة - the reconciliation =====
  const add = (c: TlCheck) => checks.push(c);
  const live = rows.filter((r) => r.op);
  // رقم الطلب (طلب إلغاء #3) - the request's number (cancel request #3)
  const idOf = (r: TlRow) => { const id = (r.op?.request as Record<string, unknown> | null)?.id; return id === undefined || id === null || id === "" ? null : s(id); };
  const describe = (r: Pick<TlRow, "label" | "customer" | "rep">) => [r.label, r.customer && `👤 ${r.customer}`, r.rep && `🚚 ${r.rep}`].filter(Boolean).join(" — ");
  const explained = new Set<string>(); // إلغاء اتعمل من جوه عملية معروفة - cancelled inside a known action
  for (const r of live) if (r.status !== "failed") r.docs.forEach((d) => (CANCELS.has(r.action) || !CREATES[r.action]) && explained.add(d.name));
  for (const r of live) {
    const key = s((r.op!.request as Record<string, unknown> | null)?.uuid) || s((r.op!.request as Record<string, unknown> | null)?.key);
    // ❌ فشل: اتعملت بعدها؟ - failed: was it done later?
    if (r.status === "failed" && r.category !== "logins") {
      const later = live.find((x) => x.status !== "failed" && x.at > r.at && x.action === r.action && ((idOf(r) !== null && idOf(r) === idOf(x)) || x.docs.some((d) => r.docs.some((o) => base(o.name) === base(d.name))) || (x.who !== r.who ? false : (key && JSON.stringify(x.op!.request ?? "").includes(key)) || (!!r.customer && x.customer === r.customer) || (r.amount !== null && x.amount === r.amount && x.rep === r.rep))));
      add({ kind: "failed", level: later ? "amber" : "red", at: r.at, who: r.who, title: describe(r), detail: [r.details.join(" · "), later ? `✅ اتعملت بعدها ${cairoTimeOf(later.at)}${later.who !== r.who ? ` (${later.who})` : ""}` : "ما اتعملتش بعدها"].join(" — "), amount: r.amount, docs: r.docs, row: r.key });
      continue;
    }
    if (r.status === "failed") {
      if (r.flags.length) add({ kind: "failed", level: "red", at: r.at, who: r.who, title: "⛔ دخول غلط كتير", detail: r.details.join(" · "), amount: null, docs: [], row: r.key });
      continue;
    }
    const want = CREATES[r.action] as Doctype | undefined;
    if (want && !unread.has(want)) {
      const mine = r.docs.filter((d) => d.doctype === want);
      const missing = mine.filter((d) => d.docstatus === null);
      if ((!mine.length && r.op!.actor !== "script") || missing.length) add({ kind: "missing", level: "red", at: r.at, who: r.who, title: describe(r), detail: missing.length ? `${missing.map((d) => d.name).join("، ")} مش موجود في ERPNext (اتمسح؟)` : `اتسجلت «تمت» من غير ${AR_DOC[want]}`, amount: r.amount, docs: r.docs, row: r.key });
      if (r.status === "draft") add({ kind: "half", level: "red", at: r.at, who: r.who, title: describe(r), detail: "المستند لسه مسودة (مش معتمد)", amount: r.amount, docs: r.docs, row: r.key });
    }
    // 🗑️ عملية إلغاء ومستندها لسه ساري - a cancel whose document is still live
    if (["invoice_delete", "leftover_payment", "collection_delete", "admin_cancel"].includes(r.action)) {
      const main = r.docs[0];
      if (main && main.docstatus === 1) add({ kind: "half", level: "red", at: r.at, who: r.who, title: describe(r), detail: `${main.name} لسه معتمد في ERPNext`, amount: r.amount, docs: r.docs, row: r.key });
      else add({ kind: "cancelled", level: "red", at: r.at, who: r.who, title: describe(r), detail: r.details.join(" · "), amount: r.amount, docs: r.docs, row: r.key });
    }
    // 💵 فاتورة مدفوعة من غير أي دفعة - an invoice recorded as paid with no payment at all
    if (r.action === "invoice" && r.status === "ok" && !unread.has("Payment Entry")) {
      const req = r.op!.request as { payments?: { method?: string; amount?: number }[] } | null;
      const paid = n2((req?.payments ?? []).filter((p) => p.method !== "credit" && p.method !== "transfer").reduce((t, p) => t + n2(p.amount), 0));
      const inv = r.docs.find((d) => d.doctype === "Sales Invoice")?.name;
      const edited = inv && live.some((x) => x !== r && x.category === "edits" && x.docs.some((d) => base(d.name) === base(inv)));
      if (inv && paid > 0 && !edited && !(paysOf.get(base(inv)) ?? []).some((d) => d.docstatus === 1)) add({ kind: "half", level: "red", at: r.at, who: r.who, title: describe(r), detail: `مدفوع ${fmt(paid)} في الطلب ومفيش دفعة سارية في ERPNext`, amount: paid, docs: r.docs, row: r.key });
    }
  }
  // 🗑️ / ✋ مستندات اتلغت في الفترة - documents cancelled in the range
  for (const d of touched) {
    if (d.docstatus !== 2 || !inRange(d.modified)) continue;
    const by = cancelledBy.get(d.name);
    const now = liveOf(d.name);
    const ok = now?.docstatus === 1;
    const at = by?.at ?? isoOf(d.modified);
    const row = rows.find((r) => r.action === "erp_cancel" && r.docs[0].name === d.name)?.key ?? null;
    const title = [`${AR_DOC[d.doctype]} ${d.name}`, customerOfDoc(d) && `👤 ${customerOfDoc(d)}`, repOfDoc(d, boxes) && `🚚 ${repOfDoc(d, boxes)}`].filter(Boolean).join(" — ");
    const common = { at, who: by?.who ?? "التطبيق", title, amount: amountOfDoc(d), docs: [tlDoc(d.name, d.doctype)], row };
    if (by && isApp(d.owner)) add({ ...common, kind: "manual", level: ok ? "amber" : "red", detail: ok ? `كان من التطبيق، ${by.who} لغاه بإيده وبدله ${now!.name}` : `كان من التطبيق، ${by.who} لغاه بإيده ومالوش بديل` });
    else if (!ok && !explained.has(d.name) && !(known.has(base(d.name)) && live.some((r) => explained.has(d.name) && r.docs.some((x) => x.name === d.name)))) add({ ...common, kind: "cancelled", level: "red", detail: `اتلغى ومالوش نسخة سارية${by ? "" : " — مفيش سطر في السجل بيقول مين"}` });
  }
  // 📝 مسودة اتعملت بإيد حد ولسه متعتمدتش - someone's draft, not submitted yet
  for (const r of rows) if (r.source === "erp" && r.action === "erp_create" && r.status === "draft") add({ kind: "half", level: "amber", at: r.at, who: r.who, title: describe(r), detail: "لسه مسودة — متعتمدتش، فمش محسوبة في الإجماليات", amount: r.amount, docs: r.docs, row: r.key });
  // 👯 متكرر: مستندين ساريين (كل واحد بأصله، مش نسخة من التاني) اتعملوا في الفترة لنفس العميل بنفس المبلغ — حتى لو التاريخ
  // اتغير بعدين. الفواتير والقيود: نفس اليوم كمان - two live documents (by origin, not copies of each other) made in the range
  // for the same customer and amount, even if a date was moved later. Invoices and entries: the same day too
  const rootOf = (d: Doc): Doc => {
    let x = d;
    for (let i = 0; x.amendedFrom && docs.has(x.amendedFrom) && i < 20; i++) x = docs.get(x.amendedFrom)!;
    return x;
  };
  const groups = new Map<string, Doc[]>();
  docs.forEach((d) => {
    if (d.docstatus !== 1 || !amountOfDoc(d) || !inRange(rootOf(d).creation) || (d.amendedFrom && !docs.has(d.amendedFrom))) return;
    const day = s(d.h.posting_date);
    const k = d.doctype === "Sales Invoice" && !Number(d.h.is_return) ? `si|${s(d.h.customer)}|${amountOfDoc(d)}|${day}`
      : d.doctype === "Payment Entry" && s(d.h.party) ? `pe|${s(d.h.payment_type)}|${s(d.h.party)}|${amountOfDoc(d)}|${days > 1 ? cairoDateOf(isoOf(rootOf(d).creation)) : ""}`
      : d.doctype === "Payment Entry" && s(d.h.reference_no).length > 3 ? `tr|${twinKey(d)}`
      : d.doctype === "Journal Entry" && s(d.h.user_remark) ? `je|${s(d.h.user_remark)}|${amountOfDoc(d)}|${day}` : null;
    if (k) groups.set(k, [...(groups.get(k) ?? []), d]);
  });
  groups.forEach((g) => {
    if (g.length < 2) return;
    const d = g[0];
    const at = g.map((x) => rootOf(x).creation).sort().pop()!;
    const who = Array.from(new Set(g.map((x) => context.get(base(x.name))?.who ?? (isApp(x.owner) ? "التطبيق" : person(x.owner))))).join("، ");
    add({ kind: "duplicate", level: "red", at: isoOf(at), who, title: `${AR_DOC[d.doctype]} ×${g.length}${customerOfDoc(d) ? ` — 👤 ${customerOfDoc(d)}` : ""}`, detail: `نفس ${customerOfDoc(d) ? "العميل و" : ""}المبلغ: ${g.map((x) => `${x.name} (${show(s(x.h.posting_date))})`).join("، ")} — واحد منهم ممكن يكون زيادة`, amount: amountOfDoc(d), docs: g.map((x) => tlDoc(x.name, x.doctype)), row: null });
  });
  // 🧩 نص عملية متسابة في جداولنا - work left half done in our own tables
  for (const h of await halfDone(start, end).catch(swallow("جداول التطبيق (نص عملية)", [] as TlCheck[]))) add(h);

  // 🔁 نفس الفشل اتكرر = سطر واحد بعدد المرات - the same failure repeated = one line with its count
  const once = new Map<string, { c: TlCheck; n: number }>();
  for (const c of checks.splice(0)) {
    const k = c.kind === "failed" ? `${c.who}|${c.title}|${cairoDateOf(c.at)}|${c.level}|${c.detail.replace(/ — (✅|ما اتعملتش)[\s\S]*$/, "")}` : `#${once.size}`;
    const hit = once.get(k);
    if (hit) hit.n++;
    else once.set(k, { c, n: 1 });
  }
  once.forEach(({ c, n }) => checks.push(n > 1 ? { ...c, title: `${c.title} (×${n})` } : c));
  const order = (c: TlCheck) => (c.level === "red" ? 0 : 1);
  checks.sort((a, b) => order(a) - order(b) || (a.at < b.at ? -1 : 1));
  const writes = live.filter((r) => r.category !== "logins" && !r.system);
  const all = new Map(writes.filter((r) => r.status !== "failed").flatMap((r) => r.docs.map((d) => [d.name, d] as const)));
  const fine = Array.from(all.values()).filter((d) => d.docstatus === 1 || (d.docstatus === 2 && (!!d.replacedBy || explained.has(d.name)))).length;
  return { from, to, generatedAt: new Date().toISOString(), rows, checks, checked: { writes: writes.length, docs: all.size, ok: fine }, notes: Array.from(new Set(notes)) };
}

async function halfDone(start: string, end: string): Promise<TlCheck[]> {
  const url = basketDatabaseUrl();
  if (!url) return [];
  const sql = neon(url);
  // جدول لسه متعملش = مفيش حاجة متسابة فيه - a table not created yet = nothing left in it
  const q = async (text: string): Promise<Record<string, unknown>[]> => {
    try {
      return (await sql.query(text, [start, end])) as Record<string, unknown>[];
    } catch (e) {
      if (/does not exist/i.test(String(e))) return [];
      throw e;
    }
  };
  const lists = await Promise.all([
    q(`SELECT 'تغيير وقف في النص: ' || COALESCE(what || ' · ', '') || key AS title, NULL::numeric AS amount, at, COALESCE(by_who, '') AS who, '' AS error FROM erp_half_done WHERE first_at >= $1::timestamptz AND first_at < $2::timestamptz`),
    q(`SELECT 'تأكيد محفظة ' || pe AS title, amount, created_at AS at, confirmed_by AS who, error FROM wallet_confirmations WHERE status <> 'done' AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
    q(`SELECT 'توريد — ' || rep_name AS title, amount, created_at AS at, created_by AS who, error FROM rep_treasury_settlements WHERE status IN ('approving', 'failed') AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
    q(`SELECT 'تحميل / تفريغ — ' || rep_name AS title, NULL::numeric AS amount, created_at AS at, created_by AS who, error FROM van_load_requests WHERE status IN ('approving', 'failed') AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
    q(`SELECT 'تحصيل — ' || rep_name || ' — 👤 ' || COALESCE(NULLIF(customer_name, ''), customer) AS title, amount, created_at AS at, rep_name AS who, error FROM rep_collections WHERE status IN ('posting', 'failed', 'partial') AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
    q(`SELECT 'تعديل ' || invoice || ': ' || summary AS title, amount, created_at AS at, created_by AS who, error FROM invoice_edits WHERE status = 'posting' AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
    q(`SELECT 'تحويل آجل ' || invoice || ' — 👤 ' || customer AS title, expected AS amount, created_at AS at, rep_name AS who, '' AS error FROM rep_transfers WHERE status = 'approving' AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`),
  ]);
  return lists.flat().map((r) => ({ kind: "half" as const, level: "red" as const, at: new Date(r.at as string).toISOString(), who: currentName(s(r.who)) || "التطبيق", title: s(r.title), detail: s(r.error) || "بدأت وما خلصتش", amount: r.amount === null ? null : Number(r.amount), docs: [], row: null }));
}

// ⏱️ كاش قصير في الذاكرة (الصفحة بتسأل كل دقيقة) + طلب واحد في نفس الوقت - a short memory cache (the page asks every minute) + one build at a time
const CACHE_MS = 45_000;
const cache = new Map<string, { at: number; value: Promise<Timeline> }>();
export function timeline(from: string, to: string, fresh = false): Promise<Timeline> {
  const key = `${from}_${to}`;
  const hit = cache.get(key);
  // عملية اتسجلت بعد النسخة دي: تتقرا من جديد - an operation was written after this copy: read again
  if (hit && Date.now() - hit.at < (fresh || lastWrite() > hit.at ? 3_000 : CACHE_MS)) return hit.value;
  const value = buildTimeline(from, to);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.get(key)?.value === value && cache.delete(key));
  if (cache.size > 12) cache.delete(cache.keys().next().value as string);
  return value;
}
export const timelineFile = (from: string, to: string) => (from === to ? from : `${from}_${to}`) || cairoDateOf();
