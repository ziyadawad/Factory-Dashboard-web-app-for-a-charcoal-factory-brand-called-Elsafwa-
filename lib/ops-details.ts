// 🛡️ تفاصيل سطر سجل العمليات بالعربي من الطلب نفسه (العميل، الأصناف، المبالغ، طريقة الدفع، الوزن…) + تصنيفه
// (فواتير / تحصيل / صرف / تعديلات / إلغاء / دخول) + هل هو عملية نظام (الميزان، دخول الأوبريتر…)
// An operations-log row's details in Arabic, from the request itself (customer, items, amounts, payment method,
// weight…) + its category (invoices / collections / expenses / edits / cancels / logins) + whether it is a system event
// (the scale, the operator's logins…)
import type { OpRow } from "./ops-log";
import { OP_LABELS } from "./ops-labels";

export type OpCategory = "invoices" | "collections" | "expenses" | "edits" | "cancels" | "logins";
export const CATEGORY_LABELS: Record<OpCategory, string> = {
  invoices: "🧾 فواتير",
  collections: "💵 تحصيل",
  expenses: "💸 صرف",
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
  expense: "expenses",
  expense_edit: "edits",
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
  expense_gone: "cancels",
  transfer_delete: "cancels",
  order_cancel: "cancels",
  admin_cancel: "cancels",
  admin_delete: "cancels",
  date_move: "edits",
  expense_down: "edits",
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
const METHODS: Record<string, string> = { cash: "نقدي", vodafone: "فودافون كاش", instapay: "انستاباي", credit: "آجل", transfer: "تحويل" };
const method = (m: string) => METHODS[m] ?? m;
// "name:باكت وسط" ← "وسط" - "name:باكت وسط" → "وسط"
const item = (code: string) => code.replace(/^name:/, "").replace(/^باكت\s+/, "").trim();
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
  const summary = row.summary && row.summary !== label && !/^(kiln|note|name|rep): ?\S*\s*$/.test(row.summary) && row.summary !== "approve" && row.summary !== "reject" ? row.summary : "";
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
    case "expense": {
      push([str(r.type) || str(r.kind), num(r.amount) !== null ? fmt(num(r.amount)!) : "", str(r.note) && `📝 ${str(r.note)}`].filter(Boolean).join(" — "));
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
      push([str(r.kiln), str(r.status) && `← ${str(r.status)}`, str(r.note) && `📝 ${str(r.note)}`, str(r.by) && `👷 ${str(r.by)}`].filter(Boolean).join(" · "));
      break;
    }
    case "van_load": {
      push(itemsOf(r.items));
      if (str(r.note)) push(`📝 ${str(r.note)}`);
      break;
    }
    case "van_load_decision": {
      push([r.action === "approve" ? "✅ موافقة" : r.action === "reject" ? "❌ رفض" : str(r.action), num(r.id) !== null ? `طلب #${num(r.id)}` : "", str(r.note) && `📝 ${str(r.note)}`].filter(Boolean).join(" · "));
      break;
    }
    case "rep_customer": {
      push([str(r.name) && `👤 ${str(r.name)}`, str(r.type), str(r.area), str(r.address), str(r.phone)].filter(Boolean).join(" · "));
      break;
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
