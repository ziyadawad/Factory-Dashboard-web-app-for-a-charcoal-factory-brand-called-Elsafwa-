// 🛡️ تفاصيل سطر سجل العمليات بالعربي من الطلب نفسه (العميل، الأصناف، المبالغ، طريقة الدفع، الوزن…) + تصنيفه
// (فواتير / تحصيل / تعديلات / إلغاء / دخول) + هل هو عملية نظام (الميزان، دخول الأوبريتر…)
// An operations-log row's details in Arabic, from the request itself (customer, items, amounts, payment method,
// weight…) + its category (invoices / collections / edits / cancels / logins) + whether it is a system event
// (the scale, the operator's logins…)
import { fixCasuarina } from "./casuarina";
import type { OpRow } from "./ops-log";
import { OP_LABELS } from "./ops-labels";

export type OpCategory = "invoices" | "collections" | "edits" | "cancels" | "logins";
export const CATEGORY_LABELS: Record<OpCategory, string> = {
  invoices: "🧾 فواتير",
  collections: "💵 تحصيل",
  edits: "✏️ تعديلات",
  cancels: "🗑️ إلغاء",
  logins: "🔑 دخول",
};
const CATEGORY_OF: Record<string, OpCategory> = {
  invoice: "invoices",
  add_on: "invoices",
  collection: "collections",
  collection_method: "edits",
  collection_amount: "edits",
  collection_restore: "edits",
  settlement_discount: "edits",
  debt_match: "edits",
  debt_zero: "edits",
  invoice_amend: "edits",
  invoice_payment_fix: "edits",
  invoice_delete: "cancels",
  leftover_payment: "cancels",
  edit_request: "edits",
  discount_edit: "edits",
  return: "edits",
  payment_change: "edits",
  to_credit: "edits",
  to_paid: "edits",
  batch_edit: "edits",
  cancel_request: "cancels",
  cancel_request_decision: "cancels",
  collection_delete: "cancels",
  collection_gone: "cancels",
  transfer_delete: "cancels",
  order_cancel: "cancels",
  admin_cancel: "cancels",
  admin_delete: "cancels",
  date_move: "edits",
  load_move: "edits",
  customer_delete: "cancels",
  login: "logins",
  login_fail: "logins",
  logout: "logins",
};
export const categoryOf = (row: Pick<OpRow, "action">): OpCategory | null => CATEGORY_OF[row.action] ?? null;

// ⚙️ عمليات النظام (نبض الميزان، دخول / خروج الأوبريتر): مستخبية افتراضيًا - system events (the scale's heartbeat,
// the operator's login / logout): hidden by default
export function isSystem(row: Pick<OpRow, "action" | "actorKind">): boolean {
  if (row.action === "scale") return true;
  return row.actorKind === "operator" && (row.action === "login" || row.action === "logout");
}
// اللي بيتجمع لو اتكرر (نفس الشخص + نفس النوع في نفس اليوم): النظام، والأوبريتر، والدخول / الخروج
// What collapses when repeated (same person + same type on the same day): system, the operator, logins / logouts
export function isGroupable(row: Pick<OpRow, "action" | "actorKind">): boolean {
  return isSystem(row) || row.actorKind === "operator" || row.action === "login" || row.action === "logout" || row.action === "addons_seen";
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const KILN_STATUS: Record<string, string> = { working: "شغال", maintenance: "صيانة", stopped: "متوقف" };
const METHODS: Record<string, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي", credit: "آجل", transfer: "تحويل" };
const method = (m: string) => METHODS[m] ?? m;
// "name:باكت وسط" ← "وسط" - "name:باكت وسط" → "وسط"
const item = (code: string) => fixCasuarina(code).replace(/^name:/, "").replace(/^باكت\s+/, "").trim();
function itemsOf(v: unknown): string {
  return arr(v)
    .map((it) => {
      const o = obj(it);
      const q = num(o?.qty);
      const c = item(str(o?.code) || str(o?.item) || str(o?.name));
      return q !== null && c ? `${fmt(q)} ${c}` : "";
    })
    .filter(Boolean)
    .join("، ");
}
function paymentsOf(v: unknown): string {
  return arr(v)
    .map((p) => {
      const o = obj(p);
      const a = num(o?.amount);
      return a ? `${method(str(o?.method))} ${fmt(a)}` : "";
    })
    .filter(Boolean)
    .join(" + ");
}

// السطور اللي بتتعرض في عمود التفاصيل (فاضية = مفيش حاجة مفيدة) - the lines shown in the details column (empty = nothing useful)
export function detailsOf(row: OpRow): string[] {
  const r = obj(row.request) ?? {};
  const label = OP_LABELS[row.action] ?? row.action;
  // الملخص لو فيه معلومة (مش مجرد اسم النوع) - the summary when it says something (not just the type's name)
  // «kiln: فرن 1 · note: » = سطر آلي قديم من الطلب نفسه، التفاصيل تحت بتقوله بالعربي - an old machine-made line of the request; said in Arabic below
  const machine = row.status === "ok" && /^(approve|reject|days|apply|direct)?( · )?([a-zA-Z]+: ?[^·]*( · )?)+$/.test(row.summary);
  const summary = row.summary && !machine && row.summary !== label && !/^(kiln|note|name|rep): ?\S*\s*$/.test(row.summary) && row.summary !== "approve" && row.summary !== "reject" ? row.summary : "";
  const out: string[] = [];
  const push = (s: string) => s && !out.includes(s) && out.push(s);
  switch (row.action) {
    case "invoice":
    case "add_on": {
      push([str(r.customer) && `👤 ${str(r.customer)}`, itemsOf(r.items)].filter(Boolean).join(" — "));
      const total = num(r.total);
      const disc = num(r.discount);
      const pay = paymentsOf(r.payments);
      push([total !== null && `الإجمالي ${fmt(total)}`, disc ? `خصم ${fmt(disc)}` : "", pay && `الدفع: ${pay}`, r.addOnTo ? `على ${str(r.addOnTo)}` : ""].filter(Boolean).join(" · "));
      if (r.queued) push("📶 اتبعتت بعد ما النت رجع");
      break;
    }
    case "collection": {
      push([str(r.customer) && `👤 ${str(r.customer)}`, paymentsOf(r.payments) || (num(r.amount) !== null ? fmt(num(r.amount)!) : "")].filter(Boolean).join(" — "));
      if (str(r.note)) push(`📝 ${str(r.note)}`);
      break;
    }
    case "scale": {
      const kg = num(r.gross_kg) ?? num(r.grossKg);
      push(kg !== null ? `⚖️ وزنة ${fmt(kg)} كجم` : "");
      break;
    }
    case "operator_exit": {
      const kg = num(r.grossKg);
      push([str(r.kiln), str(r.room) && `غرفة ${str(r.room)}`, str(r.type), num(r.trolley) !== null ? `ترولي ${num(r.trolley)}` : "", kg !== null ? `${fmt(kg)} كجم` : "", r.fromScale ? "من الميزان" : ""].filter(Boolean).join(" · "));
      break;
    }
    case "batch_edit": {
      const trolleys = arr(r.trolleys);
      const net = trolleys.reduce<number>((s, t) => s + (num(obj(t)?.netKg) ?? 0), 0);
      push([str(r.kiln), str(r.room) && `غرفة ${str(r.room)}`, str(r.type), trolleys.length ? `${trolleys.length} ترولي` : "", net ? `صافي ${fmt(net)} كجم` : "", str(r.date) && `${str(r.date)} ${str(r.time)}`.trim(), str(r.by) && `👷 ${str(r.by)}`].filter(Boolean).join(" · "));
      break;
    }
    case "kiln_status": {
      push([str(r.kiln), str(r.status) && `الحالة: ${KILN_STATUS[str(r.status)] ?? str(r.status)}`, str(r.note) && `📝 ${str(r.note)}`, str(r.by) && `👷 ${str(r.by)}`].filter(Boolean).join(" · "));
      break;
    }
    case "van_load": {
      push(itemsOf(r.items));
      if (str(r.note)) push(`📝 ${str(r.note)}`);
      break;
    }
    case "van_load_decision": {
      push([r.action === "direct" ? `🚚 ${r.kind === "unload" ? "تفريغ" : "تحميل"} من لوحة المتابعة` : r.action === "approve" ? "✅ موافقة" : r.action === "reject" ? "❌ رفض" : r.action === "edit_entry" ? "✏️ تعديل تحميل متسجل" : r.action === "cancel_entry" ? "🗑️ إلغاء تحميل متسجل" : str(r.action), num(r.id) !== null ? `طلب #${num(r.id)}` : "", (str(r.note) || str(r.reason)) && `📝 ${str(r.note)}`].filter(Boolean).join(" · "));
      break;
    }
    case "customer_location": {
      const g = (r.gps && typeof r.gps === "object" ? r.gps : {}) as Record<string, unknown>;
      push([str(r.id) && `👤 ${str(r.id)}`, num(g.lat) !== null && num(g.lng) !== null ? `📍 ${num(g.lat)}, ${num(g.lng)}` : "", num(g.accuracy) !== null ? `دقة ${num(g.accuracy)} م` : ""].filter(Boolean).join(" · "));
      break;
    }
    case "rep_customer": {
      push([str(r.name) && `👤 ${str(r.name)}`, str(r.type), str(r.area), str(r.address), str(r.phone)].filter(Boolean).join(" · "));
      break;
    }
    // ➖ شال / رجّع عميل من قايمته (السجل القديم كان بيكتب «reason: » فاضية) - hid / restored a customer in his list (old rows only said "reason: ")
    case "customer_hide":
    case "customer_unhide": {
      // السطور الجديدة ملخصها كامل (اتنقل لعملاء المصنع / مستني الأدمن / رجع) - new rows carry the full summary
      if (["🚫", "⏳", "↶"].some((x) => row.summary.startsWith(x))) {
        push(row.summary);
        return out;
      }
      push(`👤 ${str(r.id) || "عميل"} — ${row.action === "customer_hide" ? "اتشال من قايمة المندوب بس (ERPNext زي ما هو)" : "رجع لقايمة المندوب"}`);
      push(row.action === "customer_hide" ? `السبب: ${str(r.reason) || "من غير سبب مكتوب"}` : "");
      return out;
    }
    case "cancel_request": {
      push(`طلب إلغاء ${str(r.name) || str(r.invoice) || row.invoice || "فاتورة"}`);
      push(`السبب: ${str(r.reason) || "من غير سبب مكتوب"}`);
      if (row.status === "failed") break;
      return out;
    }
    case "transfer_submit": {
      push(["المندوب بعت إن الآجل اتحول", method(str(r.method)), str(r.ref) && `المرجع: ${str(r.ref)}`, str(r.time) && `الساعة ${str(r.time)}`, r.photo ? "📷 صورة" : ""].filter(Boolean).join(" · "));
      break;
    }
    case "cancel_request_decision":
    case "transfer_decision": {
      push([r.action === "approve" ? "✅ موافقة" : r.action === "reject" ? "❌ رفض" : str(r.action), num(r.id) !== null ? `طلب #${num(r.id)}` : "", str(r.reason) && `السبب: ${str(r.reason)}`].filter(Boolean).join(" · "));
      break;
    }
    case "invoice_delete":
    case "leftover_payment": {
      push(`${str(r.invoice) || row.invoice || ""} — السبب: ${str(r.reason) || "من غير سبب مكتوب"}`);
      if (row.status === "failed") break;
      return out;
    }
    case "settlement": {
      const days = [...arr(r.days), ...arr(r.returns)].map((d) => (num(obj(d)?.amount) !== null ? `${str(obj(d)?.date) || str(obj(d)?.je)}: ${fmt(num(obj(d)?.amount)!)}` : "")).filter(Boolean);
      push(days.length ? `⬆️ ${days.join(" · ")}` : "⬆️ توريد لخزنة المصنع الرئيسية");
      if (r.rep === "factory") push("💼 من خزنة المصنع للخزينة الرئيسية");
      if (str(r.note)) push(`📝 ${str(r.note)}`);
      if (row.status === "failed") break;
      return out;
    }
    case "wallet_confirm": {
      const pes = arr(r.pes).map(str).filter(Boolean);
      push(pes.length ? `${pes.length} دفعة اتأكدت: ${pes.join("، ")}` : "");
      break;
    }
    case "addons_seen": {
      const ids = arr(r.editIds);
      push(ids.length ? `${ids.length} تعديل اتشاف` : "");
      break;
    }
    case "login":
    case "login_fail":
    case "logout":
      // الدخول: الطريقة / السبب بس - logins: the way / the reason only
      push(summary.replace(/^rep: \S+$/, ""));
      return out;
  }
  push(summary);
  // عام: العميل / المبلغ / الملاحظة لو مفيش حاجة من فوق - generic: customer / amount / note when nothing above
  if (out.length === 0) {
    push([str(r.customer) && `👤 ${str(r.customer)}`, str(r.name) && !/^ACC-/.test(str(r.name)) ? str(r.name) : "", str(r.reason) && `السبب: ${str(r.reason)}`, str(r.note) && `📝 ${str(r.note)}`].filter(Boolean).join(" · "));
  }
  return out;
}

// قبل ← بعد: المتغير بس - before → after: the changed keys only
export function changesOf(row: Pick<OpRow, "before" | "after">): { key: string; before: unknown; after: unknown }[] {
  if (!row.before && !row.after) return [];
  const keys = Object.keys({ ...(row.before ?? {}), ...(row.after ?? {}) });
  const all = keys.map((key) => ({ key, before: row.before?.[key], after: row.after?.[key] }));
  const changed = all.filter((c) => String(c.before ?? "") !== String(c.after ?? ""));
  return changed;
}

// المبلغ اللي يتعرض: الفاتورة = إجماليها (مش الخصم) - the amount shown: an invoice = its total (not the discount)
export function amountOf(row: OpRow): number | null {
  const r = obj(row.request);
  if ((row.action === "invoice" || row.action === "add_on") && num(r?.total) !== null) return num(r?.total);
  return row.amount;
}
