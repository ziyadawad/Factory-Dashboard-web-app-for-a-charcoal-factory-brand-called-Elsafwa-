// 🧾 سجل حركة العربية: كل حركة على مخزن العربية من Stock Ledger في ERPNext (قراية بس، مفيش كتابة خالص هنا)
// - تحميل / تفريغ / جرد / تظبيط / مبيعات (متجمعة لكل يوم) / مرتجع، والملغي لوحده. مش اللي اتعمل من الداشبورد بس
// - الرصيد بعد كل حركة بيتحسب من الرصيد الحالي (Bin) ورايح لورا، فآخر رصيد = "حمولة العربية دلوقتي" دايما
// - اللي اتعمل من الداشبورد بيفضل بكارت الطلب بتاعه (Neon) وبيتربط بالـ Stock Entry
// The van's movement history: every movement of the van warehouse from ERPNext's Stock Ledger (read-only, nothing is
// written here). The balance after each movement is walked back from the current one (Bin), so the last balance always
// equals the current load. Dashboard loads keep their request card (Neon), matched by the Stock Entry
import { dashboardConfig } from "@/config/dashboard.config";
import { fixCasuarina } from "./casuarina";
import { erpDocUrl, erpGet, erpPost, erpPostAs, erpToday, salesErpAuth } from "./erp";
import type { RepConfig } from "./rep-auth";
import { catalog, RepError } from "./rep-sales";
import { historyLoads, vanNowOf, type VanLoad, type VanLoadItem, type VanNow } from "./van-loads";

const DAYS = dashboardConfig.sales.vanLoading.historyDays;
export const MAX_SPAN = 92; // أطول فترة في الطلب الواحد - the longest range per request

export type VanMoveType = "load" | "unload" | "count" | "adjust" | "sale" | "return";
export type VanMoveSource = { kind: "dashboard" | "rep" | "manual"; by: string | null; n?: number };
export interface VanMove {
  key: string;
  type: VanMoveType;
  docs: { no: string; url: string | null }[]; // المستند (فاضي لصف اليوم) - the document (empty on a day row)
  sources: VanMoveSource[];
  at: string; // "YYYY-MM-DD HH:MM:SS" بتوقيت القاهرة - Cairo time
  since?: string; // أول فاتورة في اليوم - the day's first invoice
  items: VanLoadItem[]; // بإشارة: + دخل العربية، − خرج منها - signed: + into the van, − out of it
  total: number;
  from: string | null;
  to: string | null;
  customer?: string | null;
  cancelled: boolean;
  balance: VanLoadItem[] | null; // رصيد العربية بعدها (الملغي: مفيش) - the van's balance after it (none when cancelled)
  loadId?: number;
  invoices?: VanMove[]; // صف مبيعات اليوم - the day's sales row
}
export interface VanMoves {
  from: string;
  to: string;
  today: string;
  moves: VanMove[]; // الأحدث الأول - newest first
  loads: VanLoad[]; // كروت الداشبورد: المربوطة بحركة، والمرفوض / الملغي في نفس الفترة - the dashboard cards
  names: Record<string, string>;
  vanNow: VanNow;
}

type Sle = { voucher_type: string; voucher_no: string; item_code: string; actual_qty: number; qty_after_transaction: number; posting_date: string; posting_time: string; creation: string; is_cancelled: number; owner: string };
type Doc = { name: string; owner: string; remarks: string | null; purpose?: string; is_return?: number; customer_name?: string | null };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: unknown) => Number(v) || 0;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const list = async <T>(doctype: string, filters: unknown[], fields: string[], extra: Record<string, unknown> = {}): Promise<T[]> =>
  (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, ...extra })).message ?? [];
// ERPNext بيرجع "15:59:5.43" - ERPNext returns "15:59:5.43"
const clock = (t: string) => String(t ?? "").split(":").map((p) => String(Math.floor(num(p))).padStart(2, "0")).join(":");
const url = (doctype: string, name: string) => {
  try {
    return erpDocUrl(doctype, name);
  } catch {
    return null;
  }
};

// ===== مين عمل الحركة - who made it =====
// يوزرات التطبيق في ERPNext (الداشبورد / تطبيق المناديب) بتتعرف من المفاتيح نفسها - the apps' ERPNext users, from the keys themselves
let dashUser: string | null = null;
let salesUser: string | null = null;
async function appUsersInErp() {
  const [d, s] = await Promise.all([
    dashUser ?? erpGet<{ message: string }>("/api/method/frappe.auth.get_logged_user").then((r) => r.message).catch(() => null),
    salesUser ?? (async () => (await erpPostAs<{ message: string }>(salesErpAuth(), "/api/method/frappe.auth.get_logged_user", {}, true)).message)().catch(() => null),
  ]);
  dashUser = d;
  salesUser = s && s !== d ? s : null;
  return { dash: dashUser, sales: salesUser };
}
const people = new Map<string, string>();
async function loadPeople(owners: string[]) {
  const missing = owners.filter((o) => o && !people.has(o));
  if (!missing.length) return;
  const rows = await list<{ name: string; full_name: string | null }>("User", [["name", "in", missing]], ["name", "full_name"]).catch(() => null);
  for (const r of rows ?? []) if (r.full_name?.trim()) people.set(r.name, r.full_name.trim());
}
const personOf = (owner: string) => people.get(owner) ?? owner.split("@")[0]; // من غير الإيميل - never the e-mail
function sourceOf(owner: string, remarks: string, users: { dash: string | null; sales: string | null }): VanMoveSource {
  const fromApp = remarks.includes("من تطبيق المناديب");
  if (users.sales && owner === users.sales) return { kind: "rep", by: null };
  // تعديل المندوب لفاتورته بيتسجل بيوزر الداشبورد من غير [اسم] في الأول - a rep's own amend is saved by the dashboard user, without a leading [name]
  if (owner === users.dash) return fromApp && !/^\s*\[[^\]]+\]/.test(remarks) ? { kind: "rep", by: null } : { kind: "dashboard", by: null };
  if (!users.sales && fromApp) return { kind: "rep", by: null };
  return { kind: "manual", by: personOf(owner) };
}

// ===== القراية: الحركات + الرصيد الحالي من نفس اللحظة - the read: movements + the current balance from the same moment =====
async function readLedger(warehouse: string, from: string) {
  let out: { rows: Sle[]; bins: Map<string, number> } | null = null;
  for (let i = 0; i < 2; i++) {
    const [raw, bin] = await Promise.all([
      list<Sle>("Stock Ledger Entry", [["warehouse", "=", warehouse], ["posting_date", ">=", from]], ["voucher_type", "voucher_no", "item_code", "actual_qty", "qty_after_transaction", "posting_date", "posting_time", "creation", "is_cancelled", "owner"], {
        order_by: "posting_date asc, posting_time asc, creation asc",
      }),
      list<{ item_code: string; actual_qty: number }>("Bin", [["warehouse", "=", warehouse], ["actual_qty", "!=", 0]], ["item_code", "actual_qty"]),
    ]);
    const rows = raw.map((e) => ({ ...e, item_code: fixCasuarina(e.item_code) }));
    const bins = new Map<string, number>();
    for (const b of bin) bins.set(fixCasuarina(b.item_code), (bins.get(fixCasuarina(b.item_code)) ?? 0) + num(b.actual_qty));
    out = { rows, bins };
    // فاتورة نزلت بين القرايتين؟ نقرا تاني مرة واحدة - a sale landed between the two reads? read once more
    const last = new Map<string, number>();
    for (const e of rows) if (!num(e.is_cancelled)) last.set(e.item_code, num(e.qty_after_transaction));
    if (Array.from(last).every(([code, qty]) => Math.abs(qty - (bins.get(code) ?? 0)) < 0.001)) break;
  }
  return out!;
}

// الجرد: ERPNext ممكن يسجل actual_qty = 0، فالفرق = الرصيد بعده − الرصيد اللي قبله
// A reconciliation may carry actual_qty = 0, so its change = the balance after it − the balance before it
async function countDeltas(warehouse: string, live: Sle[]): Promise<Map<Sle, number>> {
  const out = new Map<Sle, number>();
  const prev = new Map<string, number>();
  for (const e of live) {
    if (e.voucher_type === "Stock Reconciliation") {
      let before = prev.get(e.item_code);
      if (before === undefined) {
        const rows = await list<{ qty_after_transaction: number }>(
          "Stock Ledger Entry",
          [["warehouse", "=", warehouse], ["item_code", "=", e.item_code], ["is_cancelled", "=", 0], ["posting_date", "<", e.posting_date]],
          ["qty_after_transaction"],
          { order_by: "posting_date desc, posting_time desc, creation desc", limit_page_length: 1 }
        );
        before = num(rows[0]?.qty_after_transaction);
      }
      out.set(e, num(e.qty_after_transaction) - before);
    }
    prev.set(e.item_code, num(e.qty_after_transaction));
  }
  return out;
}

const sumItems = (rows: VanLoadItem[]): VanLoadItem[] => {
  const m = new Map<string, number>();
  for (const i of rows) m.set(i.code, (m.get(i.code) ?? 0) + i.qty);
  return Array.from(m, ([code, qty]) => ({ code, qty: r3(qty) })).filter((i) => i.qty !== 0);
};
const totalOf = (items: VanLoadItem[]) => r3(items.reduce((t, i) => t + i.qty, 0));

export async function vanMoves(rep: RepConfig, fromRaw?: unknown, toRaw?: unknown): Promise<VanMoves> {
  const van = rep.warehouse;
  const today = erpToday();
  if ((fromRaw && !isDay(fromRaw)) || (toRaw && !isDay(toRaw))) throw new RepError("التاريخ غلط");
  const to = isDay(toRaw) && toRaw < today ? toRaw : today;
  let from = isDay(fromRaw) ? fromRaw : addDays(to, 1 - DAYS);
  if (from > to) from = to;
  if (from < addDays(to, 1 - MAX_SPAN)) from = addDays(to, 1 - MAX_SPAN);

  // كل الحركات من "from" لحد دلوقتي (عشان الرصيد يتمشى لورا)، والعرض لحد "to" - everything up to now (to walk the balance back); shown up to "to"
  const { rows, bins } = await readLedger(van, from);
  const vanNow = vanNowOf(van, bins, rep.warehouse === dashboardConfig.sales.factory.retail.warehouse ? [] : rows.filter((e) => !num(e.is_cancelled)));
  const shown = (e: Sle) => to === today || e.posting_date <= to;

  // الصفوف ← مستندات (بترتيب آخر صف في كل واحد) - rows → documents (ordered by each one's last row)
  type Group = { type: string; no: string; cancelled: boolean; rows: Sle[] };
  const groups = new Map<string, Group>();
  for (const e of rows) {
    const key = `${e.voucher_type}|${e.voucher_no}|${num(e.is_cancelled)}`;
    const g = groups.get(key);
    groups.delete(key);
    groups.set(key, g ? { ...g, rows: [...g.rows, e] } : { type: e.voucher_type, no: e.voucher_no, cancelled: num(e.is_cancelled) === 1, rows: [e] });
  }
  const all = Array.from(groups.values());
  const visible = all.filter((g) => shown(g.rows[0]));
  const nos = (type: string) => Array.from(new Set(visible.filter((g) => g.type === type).map((g) => g.no)));
  const entries = nos("Stock Entry");
  const invoices = nos("Sales Invoice");
  const [deltas, seDocs, siDocs, others, users, loads] = await Promise.all([
    countDeltas(van, rows.filter((e) => !num(e.is_cancelled))),
    entries.length ? list<Doc>("Stock Entry", [["name", "in", entries]], ["name", "owner", "remarks", "purpose"]) : [],
    invoices.length ? list<Doc>("Sales Invoice", [["name", "in", invoices]], ["name", "owner", "remarks", "is_return", "customer_name"]) : [],
    // المخزن التاني في نفس المستند - the other warehouse of the same document
    entries.length ? list<{ voucher_no: string; warehouse: string }>("Stock Ledger Entry", [["voucher_no", "in", entries], ["warehouse", "!=", van]], ["voucher_no", "warehouse"]) : [],
    appUsersInErp(),
    historyLoads(rep.id, entries, from, to).catch((e) => {
      console.error("[van-moves] dashboard requests failed:", e instanceof Error ? e.message : e);
      return [] as VanLoad[];
    }),
  ]);
  const docs = new Map([...seDocs, ...siDocs].map((d) => [d.name, d]));
  const otherWh = new Map<string, Set<string>>();
  for (const o of others) otherWh.set(o.voucher_no, (otherWh.get(o.voucher_no) ?? new Set<string>()).add(o.warehouse));
  const loadOf = new Map(loads.flatMap((l) => (l.stockEntry ? [[l.stockEntry, l.id] as const] : [])));
  const ownerOf = (g: Group) => docs.get(g.no)?.owner ?? g.rows[0].owner;
  await loadPeople(Array.from(new Set(visible.map(ownerOf))).filter((o) => o !== users.dash && o !== users.sales));

  const order = new Map(catalog().map((c, i) => [c.code, i]));
  const sorted = (items: VanLoadItem[]) => items.sort((a, b) => (order.get(a.code) ?? 999) - (order.get(b.code) ?? 999) || a.code.localeCompare(b.code, "ar"));
  const state = new Map(bins);
  const balanceNow = () => sorted(Array.from(state, ([code, qty]) => ({ code, qty: r3(qty) })).filter((i) => i.qty > 0));
  const out: VanMove[] = [];
  for (const g of all.reverse()) {
    // الملغي عليه الحركة وعكسها: بنعرض الأصل بس (أول نص) - a cancelled document holds the movement and its reversal: only the original half shows
    const own = g.cancelled ? [...g.rows].sort((a, b) => a.creation.localeCompare(b.creation)).slice(0, Math.ceil(g.rows.length / 2)) : g.rows;
    const items = sorted(sumItems(own.map((e) => ({ code: e.item_code, qty: deltas.get(e) ?? num(e.actual_qty) }))));
    const balance = g.cancelled ? null : balanceNow();
    if (!g.cancelled) for (const i of items) state.set(i.code, (state.get(i.code) ?? 0) + -i.qty);
    if (!shown(g.rows[0])) continue;
    const doc = docs.get(g.no);
    const total = totalOf(items);
    const into = total >= 0;
    const transfer = g.type === "Stock Entry" && (otherWh.has(g.no) || doc?.purpose === "Material Transfer");
    const type: VanMoveType =
      g.type === "Stock Reconciliation" ? "count"
      : g.type === "Sales Invoice" || g.type === "Delivery Note" ? (num(doc?.is_return) || into ? "return" : "sale")
      : transfer ? (into ? "load" : "unload")
      : "adjust";
    const other = transfer ? Array.from(otherWh.get(g.no) ?? []).join(" + ") || null : type === "sale" || type === "return" ? doc?.customer_name ?? null : null;
    const last = g.rows[g.rows.length - 1];
    out.push({
      key: `${g.type}|${g.no}|${g.cancelled ? 1 : 0}`,
      type,
      docs: [{ no: g.no, url: url(g.type, g.no) }],
      sources: [sourceOf(ownerOf(g), String(doc?.remarks ?? ""), users)],
      at: `${last.posting_date} ${clock(last.posting_time)}`,
      items,
      total,
      from: type === "count" ? null : into ? other : van,
      to: type === "count" ? van : into ? van : other,
      ...(type === "sale" || type === "return" ? { customer: doc?.customer_name ?? null } : {}),
      cancelled: g.cancelled,
      balance,
      ...(loadOf.has(g.no) ? { loadId: loadOf.get(g.no) } : {}),
    });
  }
  const moves = groupSales(out, sorted);
  const names: Record<string, string> = Object.fromEntries(catalog().map((c) => [c.code, c.name]));
  return { from, to, today, moves, loads, names, vanNow };
}

// 🧾 المبيعات صف واحد لكل يوم في مكان آخر فاتورة (رصيده = الرصيد بعد آخر فاتورة)، والفواتير جواه
// Sales are one row per day at the last invoice's place (its balance = after that invoice), with the invoices inside
function groupSales(moves: VanMove[], sorted: (i: VanLoadItem[]) => VanLoadItem[]): VanMove[] {
  const out: VanMove[] = [];
  const days = new Map<string, VanMove>();
  for (const m of moves) {
    if (m.type !== "sale" || m.cancelled) {
      out.push(m);
      continue;
    }
    const day = m.at.slice(0, 10);
    const row = days.get(day);
    if (row) row.invoices!.push(m);
    else {
      const first: VanMove = { ...m, key: `sales|${day}`, docs: [], customer: undefined, to: null, invoices: [m] };
      days.set(day, first);
      out.push(first);
    }
  }
  for (const row of Array.from(days.values())) {
    const list = row.invoices!;
    row.items = sorted(sumItems(list.flatMap((i) => i.items)));
    row.total = totalOf(row.items);
    row.since = list[list.length - 1].at;
    const by = new Map<string, VanMoveSource>();
    for (const s of list.flatMap((i) => i.sources)) {
      const k = `${s.kind}|${s.by ?? ""}`;
      by.set(k, { ...s, n: (by.get(k)?.n ?? 0) + 1 });
    }
    row.sources = Array.from(by.values()).sort((a, b) => (b.n ?? 0) - (a.n ?? 0));
  }
  return out;
}
