// 🗑️ حذف تحصيل (الأدمن بس — السيرفر بيرفض أي حد تاني): معاينة الأثر (الـ Payment Entries اللي هتتلغي، الفواتير اللي
// هترجع مش مدفوعة، والخزنة / المحفظة اللي الفلوس هتطلع منها، وتحذير لو الخزنة اتصفّت بعد التحصيل) ← كتابة "تأكيد" ← إلغاء
// (CANCEL) في ERPNext بنفس أداة إلغاء سجل العمليات. التعديلات المربوطة (تحويل طريقة الدفع / قيد تقليل المبلغ) بتتلغي الأول.
// صف Neon بيتعلم "cancelled" ويفضل للسجل — مفيش مسح نهائي أبدا
// Deleting a collection (admin only — the server refuses everyone else): an impact preview (the PEs to cancel, invoices that
// become unpaid again, the box / wallet losing the money, a warning if the box was settled after it) → typing "تأكيد" →
// CANCEL in ERPNext with the admin log's own cancel tool. Linked edits (method transfer / amount-down JE) are cancelled
// first. The Neon row is marked "cancelled" and kept for the log — never a hard delete
import { erpPost } from "./erp";
import { adminCancel, AdminError, cancelPreview, type CancelPreview } from "./audit-admin";
import { getCollection, markCollectionCancelled } from "./rep-collections";
import { liveCollections } from "./rep-sales";
import { collectionEditsOf } from "./collection-edits";
import { accountBalances, treasuryAccounts } from "./rep-treasury";
import { markGone } from "./erp-alive";

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => r2(n).toLocaleString("en-US");
const short = (a: string) => a.replace(/\s*-\s*[^-]+$/, "").trim();

export interface DeleteDoc {
  doctype: string;
  name: string;
  url: string;
  role: string; // "تحصيل نقدي 600" / "✏️ تغيير طريقة الدفع" ...
  amount: number | null;
  canCancel: boolean;
  warnings: string[];
}
export interface DeletePreview {
  collection: number;
  receiptNo: string;
  customer: string;
  rep: string;
  date: string;
  amount: number;
  docs: DeleteDoc[]; // بالترتيب اللي هيتلغي بيه - in cancel order
  invoices: { name: string; amount: number; url: string }[]; // هترجع مش مدفوعة - become unpaid again
  accounts: { account: string; amount: number }[]; // هيطلع منها الفلوس - lose the money
  warnings: string[];
  canDelete: boolean;
}

type Step = { doctype: string; name: string; role: string };

async function stepsOf(id: number) {
  const c = await getCollection(id);
  if (!c) throw new AdminError("التحصيل ده مش موجود", 404);
  if (c.status === "cancelled") throw new AdminError(`التحصيل ${c.receiptNo} اتلغى خلاص`, 409);
  const [live] = await liveCollections([c]);
  if (!live) throw new AdminError(`التحصيل ${c.receiptNo} اتلغى خلاص في ERPNext`, 409);
  const edits = (await collectionEditsOf([c.receiptNo])).get(c.receiptNo) ?? [];
  const steps: Step[] = [];
  const seen = new Set<string>();
  const add = (s: Step) => {
    const k = `${s.doctype}|${s.name}`;
    if (seen.has(k)) return;
    seen.add(k);
    steps.push(s);
  };
  // التعديلات الأول (الأحدث الأول): من غير خصم التسوية (ده تنازل لوحده) - edits first (newest first), not the settlement discount
  const parts = new Set(live.parts.map((p) => p.pe).filter(Boolean));
  for (const e of [...edits].reverse()) {
    if (e.status !== "done" || (e.kind !== "col_method" && e.kind !== "col_amount")) continue;
    for (const d of e.docs) if (!parts.has(d.name)) add({ doctype: d.doctype, name: d.name, role: e.kind === "col_method" ? "✏️ تغيير طريقة الدفع" : "✏️ تعديل المبلغ (بالنقص)" });
  }
  const posted = live.parts.filter((p) => p.state === "posted" && p.pe && !p.gone);
  // الأجزاء اللي طلعت من تعديل (تحويل / زيادة) الأول، الأحدث الأول، وبعدها الأصلية - parts made by an edit first (newest first), then the originals
  const ordered = [...posted.filter((p) => p.edit !== undefined || p.via).reverse(), ...posted.filter((p) => p.edit === undefined && !p.via)];
  for (const p of ordered) add({ doctype: "Payment Entry", name: p.pe as string, role: `💵 ${p.targetLabel}${p.via ? ` (${p.via})` : ""}` });
  const discounts = edits.filter((e) => e.kind === "col_discount" && e.status === "done");
  return { c: live, steps, posted, discounts };
}

export async function deletePreview(id: number): Promise<DeletePreview & { steps: Step[] }> {
  const { c, steps, posted, discounts } = await stepsOf(id);
  const previews: (CancelPreview & { role: string })[] = [];
  for (const s of steps) previews.push({ ...(await cancelPreview(s.doctype, s.name)), role: s.role });
  const warnings: string[] = [];
  if (!steps.length) warnings.push(c.parts.some((p) => p.gone) ? "دفعته ملغية أصلا في ERPNext — الحذف هيشيله من القوايم بس" : "مفيش مستند سليم في ERPNext للتحصيل ده");

  // الفواتير اللي هترجع مش مدفوعة (من الـ Payment Entries) - invoices that become unpaid again (from the PEs)
  const inv = new Map<string, { name: string; amount: number; url: string }>();
  for (const p of previews)
    if (p.doctype === "Payment Entry")
      for (const i of p.invoices) {
        const cur = inv.get(i.name) ?? { ...i, amount: 0 };
        cur.amount = r2(cur.amount + i.amount);
        inv.set(i.name, cur);
      }
  // الحسابات اللي هتقل (الإلغاء بيعكس: المدين يبقى دائن) - accounts that go down (a cancel reverses: debit becomes credit)
  const acc = new Map<string, number>();
  for (const p of previews) for (const m of p.money) if (!m.party) acc.set(m.account, r2((acc.get(m.account) ?? 0) + m.credit - m.debit));
  const accounts = Array.from(acc, ([account, amount]) => ({ account, amount })).filter((a) => a.amount > 0.004);

  // ⚠️ اتصفّى؟ تصفير من خزنة المندوب للخزينة الرئيسية بعد التحصيل، أو الرصيد أقل من الفلوس - settled? a settlement after it, or a short balance
  try {
    const { main } = await treasuryAccounts();
    const cashAccounts = Array.from(new Set(posted.filter((p) => p.method === "cash" && p.account).map((p) => p.account as string)));
    if (cashAccounts.length && main.account) {
      const { message } = await erpPost<{ message: { name: string; paid_from: string; paid_amount: number; posting_date: string }[] }>("/api/method/frappe.client.get_list", {
        doctype: "Payment Entry",
        filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "in", cashAccounts], ["paid_to", "=", main.account], ["creation", ">", c.createdAt.replace("T", " ").slice(0, 19)]],
        fields: ["name", "paid_from", "paid_amount", "posting_date"],
        order_by: "creation asc",
        limit_page_length: 5,
      });
      for (const s of message ?? [])
        warnings.push(`⚠️ خزنة المندوب اتصفّت بعد التحصيل ده (${s.name} — ${fmt(s.paid_amount)} ج.م يوم ${s.posting_date}): الفلوس النقدي ممكن تكون اتنقلت للخزينة الرئيسية، والإلغاء هيطلّعها من خزنة المندوب`);
    }
    const all = accounts.map((a) => a.account);
    if (all.length) {
      const bal = await accountBalances(all);
      for (const a of accounts) {
        const b = bal.get(a.account);
        if (typeof b === "number" && b < a.amount - 0.004) warnings.push(`⚠️ رصيد «${short(a.account)}» دلوقتي ${fmt(b)} ج.م بس — أقل من ${fmt(a.amount)} اللي هيطلع منه (يمكن اتصفّى) فهيبقى بالسالب`);
      }
    }
  } catch (e) {
    warnings.push("⚠️ مش قادر أتأكد من التصفير دلوقتي — راجع خزنة المندوب قبل الحذف");
    console.error("[collection-delete] settle check failed:", e instanceof Error ? e.message : e);
  }
  for (const d of discounts) warnings.push(`🏷️ خصم التسوية (${fmt(d.amount)} ج.م — ${d.docs.map((x) => x.name).join("، ")}) مش هيتلغي معاه — ده لوحده: الغيه من سجل العمليات لو لازم`);
  for (const p of previews) for (const w of p.warnings) warnings.push(`${p.name}: ${w}`);

  const docs: DeleteDoc[] = previews.map((p) => ({ doctype: p.doctype, name: p.name, url: p.url, role: p.role, amount: p.amount, canCancel: p.canCancel, warnings: p.warnings }));
  return {
    collection: c.id,
    receiptNo: c.receiptNo,
    customer: c.customerName,
    rep: c.repName,
    date: c.createdAt,
    amount: c.amount,
    docs,
    invoices: Array.from(inv.values()),
    accounts: accounts.map((a) => ({ ...a, account: short(a.account) })),
    warnings,
    // ملغي أصلا في ERPNext: الحذف = يتشال من القوايم بس - already cancelled in ERPNext: deleting only takes it off the lists
    canDelete: docs.length > 0 ? docs.every((d) => d.canCancel) : c.parts.some((p) => p.gone),
    steps,
  };
}

// الحذف: معاينة جديدة على طول ← إلغاء بالترتيب. لو حاجة وقفت في النص: اللي اتلغى بيتقال (والتحصيل بيفضل باين «ملغي من غير
// بديل» لحد ما الحذف يكمل) - the delete: a fresh preview right before → cancel in order. If it stops midway, what was cancelled is
// reported (the collection stays listed as cancelled until the delete completes)
export async function deleteCollection(id: number, confirm: unknown, admin: string): Promise<{ preview: DeletePreview; cancelled: string[] }> {
  if (typeof confirm !== "string" || confirm.trim() !== "تأكيد") throw new AdminError('اكتب "تأكيد" عشان تحذف');
  const preview = await deletePreview(id);
  if (!preview.canDelete) throw new AdminError(preview.warnings.join(" — ") || "التحصيل ده مش بيتحذف", 409);
  const cancelled: string[] = [];
  for (const s of preview.steps) {
    try {
      await adminCancel(s.doctype, s.name, "تأكيد");
      markGone(s.doctype, s.name);
      cancelled.push(s.name);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new AdminError(`${cancelled.length ? `اتلغى: ${cancelled.join("، ")} — ` : ""}وقف عند ${s.name}: ${msg}`, e instanceof AdminError ? e.status : 502);
    }
  }
  await markCollectionCancelled(id, `🗑️ اتحذف بواسطة ${admin}`);
  const { steps: _steps, ...pub } = preview;
  void _steps;
  return { preview: pub, cancelled };
}
