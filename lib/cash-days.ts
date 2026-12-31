// 📅 أيام النقدية: كل مندوب، كل يوم من بداية النظام (repApp.treasuryStart) = «يوم نقدي» لوحده. نقدي اليوم = نقدي البيع +
// التحصيل النقدي (نفس "تحصيل نقدي" في تقرير اليوم، بالتصحيحات على يوم الفاتورة) من كشف الخزنة. اليوم بيفضل مفتوح لحد ما
// يتورّد: كل توريد (Internal Transfer من الخزنة للخزينة الرئيسية) تبع اليوم / الأيام اللي اتعمل ليها — لينك في Neon (for_day)
// أو ملاحظة «توريد نقدية يوم YYYY-MM-DD»، وإلا بيتوزع على أقدم يوم مفتوح. اللي قبل البداية (وتوريدات فلوس قديمة) في التسوية.
// Cash days: per rep, every day since the system's start is its own cash day. Its cash = cash sales + cash collections
// (the daily report's "تحصيل نقدي", corrections on the invoice's day) from the box ledger. A day stays open until it is
// transferred: each transfer (box → main treasury) belongs to the day(s) it was made for — a Neon link (for_day) or the
// remark «توريد نقدية يوم YYYY-MM-DD», else the oldest open day. Anything before the start (and old-money deposits) is in the
// تسوية. Read only (ERPNext GL + Neon)
import { erpToday } from "./erp";
import { addDays } from "./cairo-day";
import { isFactory, type RepConfig } from "./rep-auth";
import { repLedger, treasuryStart } from "./rep-ledger";
import { settlementDays } from "./rep-treasury";
import { failureOf } from "./api-error";
import { noCache } from "./no-cache";

export interface CashDayTransfer {
  pe: string;
  amount: number;
  date: string; // تاريخ التحويل في ERPNext - the transfer's posting date
  linked: boolean; // متربط باليوم صراحة (مش بالترتيب) - linked explicitly (not by order)
}
export interface CashDay {
  date: string;
  cashIn: number; // نقدي اليوم (بيع + تحصيل نقدي) - the day's cash (sales + cash collections)
  sales: number;
  collections: number;
  transferred: number;
  remaining: number;
  done: boolean; // ✅ اتورّد - fully transferred
  transfers: CashDayTransfer[];
  // 🧮 حركات تانية على الخزنة في اليوم ده مش نقدي يوم (قيود تسوية / يدوي) — مبتتحسبش - other box moves that are not day cash
  other: number;
  // 🛡️ «تحصيل نقدي» في تقرير اليوم (لايف) — لو مختلف عن نقدي اليوم: اليوم مقفول للتوريد - the daily report's cash (live); different = blocked
  report: number | null;
  mismatch: boolean;
}
// ↩️ مبلغ راجع من التسوية للخزنة: بند مفتوح لوحده (مش يوم) لحد ما يتورّد - money returned from the تسوية: its own open item
export interface TasweyaReturnItem {
  je: string; // قيد الرجوع - the return JE
  date: string;
  amount: number;
  transferred: number;
  remaining: number;
  done: boolean;
  transfers: CashDayTransfer[];
  opening?: true; // ➕ رصيد افتتاحي من الداشبورد، مش راجع من التسوية - an opening balance, not a return
}
export interface RepCashDays {
  rep: { id: string; name: string };
  start: string;
  days: CashDay[]; // كل الأيام من البداية (الأقدم الأول) - every day since the start (oldest first)
  open: CashDay[]; // الأيام المفتوحة بس - open days only
  returns: TasweyaReturnItem[]; // ↩️ الراجع من التسوية (كله) - returns from the تسوية (all)
  openReturns: TasweyaReturnItem[]; // اللي لسه ماتورّدش - not deposited yet
  openTotal: number; // = رصيد الخزنة (الأيام + الراجع من التسوية) - the box balance (days + returns)
  glBalance: number; // رصيد ERPNext (للمقارنة) - the ERPNext balance (to compare)
  extra: number; // توريد زيادة عن الأيام (مش متوزع) - transferred beyond all days (not assigned)
  // ⚠️ لينكات الأيام (Neon) مش متاحة: التوريدات اتوزعت بالملاحظة / على أقدم يوم - the day links (Neon) are unavailable
  warning: { error: string; code: string } | null;
  // 🛡️ رصيد الخزنة ≠ مجموع المتبقي في الأيام المفتوحة = التوريد مقفول كله لحد ما يتصلّح - box ≠ open days = deposits blocked
  balanceOk: boolean;
  blocked: string | null;
  generatedAt: string;
}

// 💵 نقدي اليوم = نقدي البيع + التحصيل النقدي بس (وتصحيحاتهم على يوم الفاتورة) — زي «تحصيل نقدي» في تقرير اليوم بالظبط. قيود
// التسوية، النقل الافتتاحي وأي قيد يدوي عمرهم ما بيتحسبوا نقدي يوم. The day's cash = sales cash + cash collections only
// (and their corrections on the invoice day) — exactly the report's «تحصيل نقدي». تسوية JEs, opening moves and any
// manual entry never count as day cash
const DAY_CASH_KINDS = new Set(["sale", "collection", "change", "edit", "fix"]);

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
export const DAY_REMARK = /توريد نقدية يوم (\d{4}-\d{2}-\d{2})/;
export const dayRemark = (date: string, repName: string) => `توريد نقدية يوم ${date} - ${repName}`;
// ↩️ «توريد مبلغ راجع من التسوية <YYYY-MM-DD> - <المندوب> - [<اليوزر>]»؛ اللينك في Neon: for_day = ret:<القيد>@<التاريخ>
// The deposit of a return; the Neon link: for_day = ret:<JE>@<date>
export const RETURN_REMARK = /توريد (?:مبلغ راجع من التسوية|رصيد افتتاحي) (\d{4}-\d{2}-\d{2})/;
export const returnLink = (je: string, date: string) => `ret:${je}@${date}`;
const RETURN_LINK = /^ret:([^@]+)@(\d{4}-\d{2}-\d{2})$/;

// كاش قصير عشان الكارت بيتحدّث كل شوية - a short cache: the card refreshes often
const cache = new Map<string, { at: number; value: Promise<RepCashDays> }>();
export function repCashDaysCached(rep: RepConfig, maxAgeMs = 20_000): Promise<RepCashDays> {
  const hit = cache.get(rep.id);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < maxAgeMs) return hit.value;
  const value = repCashDays(rep);
  cache.set(rep.id, { at: Date.now(), value });
  value.catch(() => cache.delete(rep.id));
  return value;
}
export const forgetCashDays = (repId: string) => cache.delete(repId);

export async function repCashDays(rep: RepConfig): Promise<RepCashDays> {
  const start = treasuryStart();
  const today = erpToday();
  let warning: RepCashDays["warning"] = null;
  const [ledger, links] = await Promise.all([
    repLedger(rep, null, { from: start, to: today }),
    // Neon واقف؟ الأيام بتتحسب برضه من ERPNext (اللينكات بالملاحظة / الترتيب) - Neon down? the days still come from ERPNext
    settlementDays(rep.id).catch((e) => {
      const f = failureOf(e);
      warning = { error: `لينكات التوريد في Neon مش متاحة (${f.error}) — الأيام من ملاحظة التوريد في ERPNext («توريد نقدية يوم …»)`, code: f.code };
      return new Map<string, string>();
    }),
  ]);
  // كل يوم من البداية لحد النهارده (حتى اللي مفيهوش حركة) - every day from the start to today (even with no movement)
  const byDate = new Map(ledger.days.map((d) => [d.date, d]));
  const days: CashDay[] = [];
  const transfers: (CashDayTransfer & { day: string | null; order: string })[] = [];
  const returns: TasweyaReturnItem[] = [];
  const retTransfers: (CashDayTransfer & { je: string | null; retDate: string; order: string })[] = [];
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const ld = byDate.get(d);
    let sales = 0;
    let collections = 0;
    let cash = 0;
    let other = 0;
    for (const e of ld?.entries ?? []) {
      if (e.kind === "settlement") {
        if (e.amount < 0) {
          // ↩️ توريد مبلغ راجع من التسوية: تبع البند ده مش أي يوم - a return's deposit: belongs to that item, never a day
          const link = links.get(e.pe);
          const ret = link ? RETURN_LINK.exec(link) : null;
          const retDate = ret?.[2] ?? (link ? null : RETURN_REMARK.exec(e.remark ?? "")?.[1] ?? null);
          if (retDate) {
            retTransfers.push({ pe: e.pe, amount: r2(-e.amount), date: e.date, linked: !!ret, je: ret?.[1] ?? null, retDate, order: e.enteredAt });
            continue;
          }
          // التوريد تبع أنهي يوم: اللينك، وإلا الملاحظة، وإلا بالترتيب - which day: the link, else the remark, else by order
          const day = link ?? DAY_REMARK.exec(e.remark ?? e.note)?.[1] ?? null;
          transfers.push({ pe: e.pe, amount: r2(-e.amount), date: e.date, linked: !!day, day, order: e.enteredAt });
        }
        continue;
      }
      if ((e.tasweyaReturn || e.boxOpening) && e.amount > 0) {
        returns.push({ je: e.ref, date: d, amount: r2(e.amount), transferred: 0, remaining: r2(e.amount), done: false, transfers: [], ...(e.boxOpening ? { opening: true as const } : {}) });
        continue;
      }
      if (!DAY_CASH_KINDS.has(e.kind)) {
        other += e.amount;
        continue;
      }
      cash += e.amount;
      if (e.kind === "sale") sales += e.amount;
      else if (e.kind === "collection") collections += e.amount;
    }
    days.push({ date: d, cashIn: r2(cash), sales: r2(sales), collections: r2(collections), transferred: 0, remaining: r2(cash), done: false, transfers: [], other: r2(other), report: null, mismatch: false });
  }
  const dayOf = new Map(days.map((d) => [d.date, d]));
  const put = (day: CashDay, t: CashDayTransfer, amount: number) => {
    day.transferred = r2(day.transferred + amount);
    day.remaining = r2(day.cashIn - day.transferred);
    day.transfers.push({ ...t, amount: r2(amount) });
  };
  let extra = 0;
  // الأول المتربطين، وبعدين الباقي بالترتيب على أقدم يوم مفتوح - linked ones first, then the rest in order on the oldest open day
  for (const t of transfers.filter((x) => x.day && dayOf.has(x.day))) put(dayOf.get(t.day!)!, t, t.amount);
  for (const t of transfers.filter((x) => !(x.day && dayOf.has(x.day))).sort((a, b) => a.order.localeCompare(b.order))) {
    let left = t.amount;
    for (const day of days) {
      if (left <= 0.009) break;
      if (day.remaining <= 0.009) continue;
      const take = Math.min(left, day.remaining);
      put(day, { ...t, linked: false }, take);
      left = r2(left - take);
    }
    if (left > 0.009) extra = r2(extra + left);
  }
  // ↩️ توريدات الراجع من التسوية: باللينك (القيد)، وإلا على أول راجع مفتوح بنفس التاريخ، والزيادة = extra
  // Returns' deposits: by the link (the JE), else the first open return of that date; beyond = extra
  for (const t of retTransfers.sort((a, b) => Number(!a.je) - Number(!b.je) || a.order.localeCompare(b.order))) {
    let left = t.amount;
    for (const r of returns.filter((x) => (t.je ? x.je === t.je : x.date === t.retDate))) {
      if (left <= 0.009) break;
      const take = Math.min(left, r.remaining);
      if (take <= 0.009) continue;
      r.transferred = r2(r.transferred + take);
      r.remaining = r2(r.amount - r.transferred);
      r.transfers.push({ pe: t.pe, amount: r2(take), date: t.date, linked: t.linked });
      left = r2(left - take);
    }
    if (left > 0.009) extra = r2(extra + left);
  }
  for (const r of returns) r.done = r.remaining < 0.01;
  const openReturns = returns.filter((r) => r.remaining >= 0.01);
  for (const d of days) d.done = Math.abs(d.remaining) < 0.01 && (d.cashIn !== 0 || d.transferred !== 0);
  const open = days.filter((d) => Math.abs(d.remaining) >= 0.01);
  // 🛡️ كل يوم مفتوح + آخر 3 أيام: نقدي اليوم لازم يساوي «تحصيل نقدي» في تقرير اليوم (نفس الحساب اللايف) - each open day + the last 3:
  // the day's cash must equal the report's «تحصيل نقدي» (the same live computation)
  const check = days.filter((d) => open.includes(d) || d.date >= addDays(today, -2));
  const { repDayReport } = await import("./day-report");
  const { factoryBoxCash } = await import("./factory-day");
  await Promise.all(
    check.map(async (d) => {
      try {
        // 🏭 المصنع: من فواتيره كلها (شكاير وباكتات) وتحصيلاته - the factory: from all its invoices (sacks and packets) and collections
        const r = isFactory(rep) ? null : await repDayReport(rep.name, d.date);
        d.report = r ? r2(num(r.money.salesCash) + num(r.money.collections?.cash)) : await factoryBoxCash(d.date);
        d.mismatch = Math.abs(d.report - d.cashIn) >= 0.01;
      } catch (e) {
        // التقرير مردش = اليوم مقفول برضه (منورّدش على تخمين) - no report = the day is blocked too (no deposit on a guess)
        console.error(`[cash-days] report ${rep.id} ${d.date} failed:`, e instanceof Error ? e.message : e);
        d.report = null;
        d.mismatch = true;
      }
    })
  );
  // 🛡️ الأيام المفتوحة + الراجع من التسوية اللي ماتورّدش = رصيد الخزنة - open days + open returns = the box balance
  const openTotal = r2(open.reduce((s, d) => s + d.remaining, 0) + openReturns.reduce((s, r) => s + r.remaining, 0) - extra);
  const balanceOk = Math.abs(openTotal - ledger.balance) < 0.01;
  const bad = check.filter((d) => d.mismatch);
  const blocked = !balanceOk
    ? `رصيد الخزنة في ERPNext (${ledger.balance.toLocaleString("en-US")}) مش زي مجموع الأيام المفتوحة${openReturns.length ? (openReturns.some((r) => r.opening) ? " والرصيد الافتتاحي / الراجع من التسوية" : " والراجع من التسوية") : ""} (${openTotal.toLocaleString("en-US")}) — فيه قيد مش نقدي يوم على الخزنة (${days.filter((d) => Math.abs(d.other) >= 0.01).map((d) => `${d.date}: ${d.other.toLocaleString("en-US")}`).join("، ") || "قبل البداية"})`
    : null;
  if (bad.length) console.error(`[cash-days] ${rep.id}: day cash ≠ report on ${bad.map((d) => `${d.date} (${d.cashIn} vs ${d.report})`).join(", ")}`);
  return {
    rep: { id: rep.id, name: rep.name },
    start,
    days,
    open,
    returns,
    openReturns,
    openTotal,
    glBalance: ledger.balance,
    extra,
    warning,
    balanceOk,
    blocked,
    generatedAt: new Date().toISOString(),
  };
}
