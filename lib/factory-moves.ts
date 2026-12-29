// 🏪 كل اللي حصل على مخزن القطاعي في يوم غير فواتير البيع: تعبئة / تحويل / جرد (من التطبيق أو يدوي من ERPNext)، والتحصيلات اللي اتعملت في
// ERPNext على فواتيره. بتواريخها الفعلية وصاحبها. قراية بس
// Everything that happened on the retail warehouse on a day besides its sales: filling / transfer / count (app or by hand in ERPNext), and the
// payments made in ERPNext on its invoices. With their real dates and owners. Read only
import { stripActor } from "./actor-context";
import { erpDocUrl, erpPost } from "./erp";
import { isAppUser, peopleOf } from "./erp-people";
import type { FactoryMove } from "./rep-types";
import { RETAIL, retailItem } from "./retail";
import { sackText } from "./sack-text";

type Row = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => Number(v) || 0;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const list = async (doctype: string, filters: unknown[], fields: string[], order?: string): Promise<Row[]> =>
  (await erpPost<{ message: Row[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, ...(order ? { order_by: order } : {}) })).message ?? [];
const short = (w: unknown) => s(w).replace(/ - AC$/, "");
const nameOf = (r: Row) => retailItem(s(r.code))?.label ?? sackText(s(r.title) || s(r.code));
const clock = (t: unknown) => s(t).split(":").slice(0, 2).map((x) => x.padStart(2, "0")).join(":");
const HEAD = ["name", "owner", "docstatus", "posting_date"];

export async function retailMovesOf(day: string): Promise<FactoryMove[]> {
  const D = "`tabStock Entry Detail`.";
  const C = "`tabStock Reconciliation Item`.";
  const P = "`tabPayment Entry Reference`.";
  const when = [["posting_date", "=", day], ["docstatus", ">", 0]];
  const [entries, counts, pays] = await Promise.all([
    list("Stock Entry", when, [...HEAD, "posting_time", "remarks", `${D}item_code as code`, `${D}item_name as title`, `${D}qty as qty`, `${D}uom as uom`, `${D}s_warehouse as src`, `${D}t_warehouse as dst`], "`tabStock Entry Detail`.idx asc"),
    list("Stock Reconciliation", [...when, ["Stock Reconciliation Item", "warehouse", "=", RETAIL.warehouse]], [...HEAD, "posting_time", `${C}item_code as code`, `${C}item_name as title`, `${C}qty as qty`, `${C}warehouse as dst`], "`tabStock Reconciliation Item`.idx asc"),
    list("Payment Entry", [...when, ["payment_type", "=", "Receive"], ["Payment Entry Reference", "reference_doctype", "=", "Sales Invoice"]], [...HEAD, "creation", "remarks", "party_name", "mode_of_payment", `${P}reference_name as ref`, `${P}allocated_amount as amount`]),
  ]);
  const byHand = pays.filter((p) => !isAppUser(s(p.owner))); // اللي من التطبيق بيبان مع فاتورته / تحصيله - the app's own show with their invoice / collection
  const refs = Array.from(new Set(byHand.map((p) => s(p.ref))));
  const ours = new Set(refs.length ? (await list("Sales Invoice", [["name", "in", refs], ["Sales Invoice Item", "warehouse", "=", RETAIL.warehouse]], ["name"])).map((r) => s(r.name)) : []);
  const moved = entries.filter((r) => s(r.src) === RETAIL.warehouse || s(r.dst) === RETAIL.warehouse);
  const paid = byHand.filter((p) => ours.has(s(p.ref)));
  const by = await peopleOf([...moved, ...counts, ...paid].map((r) => s(r.owner)));

  const out = new Map<string, FactoryMove>();
  const add = (doctype: FactoryMove["doctype"], r: Row, first: () => Pick<FactoryMove, "time" | "title" | "dir" | "detail">) => {
    const name = s(r.name);
    if (!out.has(name)) out.set(name, { doctype, name, url: erpDocUrl(doctype, name), lines: [], amount: null, cancelled: num(r.docstatus) === 2, by: by(s(r.owner), s(r.remarks)), ...first() });
    return out.get(name)!;
  };
  const note = (r: Row) => stripActor(s(r.remarks)).replace(/\s*\[(stock|van-load):[^\]]*\]/g, "").trim();
  for (const r of moved) {
    const into = s(r.dst) === RETAIL.warehouse;
    const other = short(into ? r.src : r.dst);
    add("Stock Entry", r, () => ({
      time: clock(r.posting_time), dir: into ? "in" : "out", title: into ? "🔁 تعبئة القطاعي" : other ? "↩️ خرج من القطاعي" : "➖ صرف من القطاعي",
      detail: [other && (into ? `من ${other}` : `لـ ${other}`), note(r)].filter(Boolean).join(" · "),
    })).lines.push({ name: nameOf(r), qty: r3(num(r.qty)), uom: s(r.uom) });
  }
  for (const r of counts) add("Stock Reconciliation", r, () => ({ time: clock(r.posting_time), dir: "count", title: "⚖️ جرد القطاعي", detail: "الرصيد بقى" })).lines.push({ name: nameOf(r), qty: r3(num(r.qty)), uom: "" });
  for (const r of paid) {
    const m = add("Payment Entry", r, () => ({ time: clock(s(r.creation).slice(11)), dir: "money", title: s(r.party_name) || "تحصيل", detail: s(r.mode_of_payment) }));
    m.amount = Math.round(((m.amount ?? 0) + num(r.amount)) * 100) / 100;
    m.lines.push({ name: s(r.ref), qty: num(r.amount), uom: "ج.م" });
  }
  return Array.from(out.values());
}
