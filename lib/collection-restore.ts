// ↩️ رجوع تحصيل دفعته ملغية في ERPNext من غير بديل: نفس الدفعة تاني (amend) بنفس العميل والمبلغ والحساب واليوم، وعلى نفس الفواتير
// (آخر نسخة منها، وعلى قد المتبقي عليها بس: الزيادة بتفضل رصيد للعميل). لو البديل موجود بيتربط بس — عمرها ما بتتعمل مرتين
// Restoring a collection whose payment is cancelled in ERPNext with no replacement: the same payment again (an amend) with the
// same customer, amount, account and day, on the same invoices (their latest copy, up to what they still owe: the rest stays as
// the customer's credit). An existing replacement is only linked — it is never made twice
import { erpGetRaw } from "./erp";
import { amendSafely, arabicErpError, beginChange, endChange, latestDoc } from "./erp-amend-safe";
import { renamePayment } from "./cash-cut";
import { copyOf } from "./date-move";
import { freshCollections, moveCollectionDay } from "./rep-collections";
import { forgetRepLists, RepError } from "./rep-sales";
import { cairoDateOf } from "./cairo-day";

type Doc = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export async function restoreCollection(id: number, by: string): Promise<{ receiptNo: string; docs: { doctype: string; name: string }[]; credit: number }> {
  const c = Number.isInteger(id) && id > 0 ? (await freshCollections([id])).get(id) : undefined;
  if (!c) throw new RepError("التحصيل ده مش موجود", 404);
  if (c.status === "cancelled") throw new RepError("التحصيل ده اتحذف", 409);
  if (c.status === "posting" || c.moving) throw new RepError("التحصيل ده بيتغير دلوقتي — استنى شوية", 409);
  const day = c.movedDay ?? cairoDateOf(c.createdAt);
  const todo: { pe: string; at: string; doc: Doc }[] = [];
  for (const p of c.parts) {
    if (p.state !== "posted" || !p.pe) continue;
    const read = (name: string) =>
      erpGetRaw<Doc>("Payment Entry", name).catch((e) => {
        if (/404|not found/i.test(String(e))) return null;
        throw new RepError("ERPNext مردش — جرّب تاني بعد دقيقة", 409);
      });
    let at = await latestDoc("Payment Entry", p.pe);
    let doc = await read(at);
    // 🗑️ البديل (‎-1) اتمسح: الأصلية الملغية لسه فيها كل البيانات، فالرجوع منها - the amended copy was deleted: the cancelled original
    // still holds everything, so it is restored from there
    const base = /^(ACC-PAY-\d{4}-\d+)-\d+$/.exec(p.pe)?.[1];
    if (!doc && base) {
      at = await latestDoc("Payment Entry", base);
      doc = await read(at);
      if (doc && Number(doc.docstatus) === 2) doc.restore_day = day;
    }
    if (!doc) throw new RepError(`الدفعة ${p.pe} اتمسحت من ERPNext ومفيش نسخة ترجع منها`, 409);
    todo.push({ pe: p.pe, at, doc });
  }
  const dead = todo.filter((t) => Number(t.doc.docstatus) === 2);
  // نفس قفل نقل التاريخ: مش هيتعملوا مع بعض - the date move's own lock: the two never run together
  const key = todo.length ? `move:${todo[0].at}` : "";
  if (dead.length && !(await beginChange(key, dead.map((t) => ({ doctype: "Payment Entry", name: t.at })), { what: "↩️ ترجيع تحصيل" }))) throw new RepError("التحصيل ده بيتغير دلوقتي — استنى شوية وجرّب تاني", 409);
  const names = new Map(todo.map((t) => [t.pe, t.at]));
  const made: { doctype: string; name: string }[] = [];
  let credit = 0;
  let error: string | null = null;
  try {
    for (const t of dead) {
      const refMap = new Map<string, string>();
      const left = new Map<string, number>();
      const references: Doc[] = [];
      for (const r of (t.doc.references as Doc[]) ?? []) {
        if (r.reference_doctype !== "Sales Invoice") {
          references.push(r);
          continue;
        }
        const old = String(r.reference_name);
        const now = await latestDoc("Sales Invoice", old);
        if (!left.has(now)) {
          const si = await erpGetRaw<Doc>("Sales Invoice", now);
          left.set(now, Number(si.docstatus) === 1 ? Math.max(0, num(si.outstanding_amount)) : 0);
        }
        const take = r2(Math.min(num(r.allocated_amount), left.get(now) as number));
        left.set(now, r2((left.get(now) as number) - take));
        refMap.set(old, now);
        if (take > 0) references.push({ ...r, allocated_amount: take });
      }
      const { restore_day, ...doc } = t.doc;
      const was = String(doc.posting_date ?? day).slice(0, 10);
      const own = String(restore_day ?? was); // يومها الأصلي، أو اليوم اللي اتنقلت له - its own day, or the day it was moved to
      const copy = copyOf({ ...doc, references }, own, `↩️ اترجعت بعد إلغاء من غير بديل - بواسطة ${by}`, was, refMap);
      const x = await amendSafely("Payment Entry", copy);
      names.set(t.pe, x.name);
      made.push({ doctype: "Payment Entry", name: x.name });
      credit = r2(credit + num(t.doc.paid_amount) - references.reduce((s, r) => s + num(r.allocated_amount), 0));
    }
  } catch (e) {
    error = arabicErpError(e);
  }
  // السجل بالأرقام الجديدة حتى لو جزء بس رجع - the record gets the new numbers even when only a part came back
  await moveCollectionDay(c.id, c.parts.map((p) => (p.pe && names.has(p.pe) ? { ...p, pe: names.get(p.pe) as string } : p)), day);
  for (const [old, now] of Array.from(names)) if (old !== now) await renamePayment(old, now);
  if (dead.length) await endChange(key).catch(() => {});
  forgetRepLists(c.repId);
  if (error) throw new RepError(error, 502);
  return { receiptNo: c.receiptNo, docs: made, credit };
}
