// ↩️ التصحيحات: نقدي مندوب اتسجل في حساب غلط (الخزينة الرئيسية) واتنقل لخزنته بـ Internal Transfer مفتاحه fix-<PE الغلط>.
// الحركة الغلط وتصحيحها = زوج واحد: بيتعرض سطر باهت واحد (مستخبي افتراضيًا) ومش بيتحسب في وارد / منصرف اليوم.
// الرصيد بيفضل رصيد ERPNext الحقيقي
// Corrections: rep cash posted to the wrong account (the main treasury) and moved to his box by an Internal Transfer keyed
// fix-<the wrong PE>. The wrong entry and its correction = one pair: shown as one faded line (hidden by default) and left out
// of today's in / out. The balance stays the real ERPNext balance
import { dashboardConfig } from "@/config/dashboard.config";
import { erpPost } from "./erp";
import { noCache } from "./no-cache";

export type CorrectionTag = { pair: string; role: "wrong" | "fix"; rep: string; amount: number; date: string; other: string };

type FixRow = { name: string; reference_no: string; paid_to: string; paid_amount: number; posting_date: string };
const cache = new Map<string, { at: number; value: Promise<Map<string, CorrectionTag>> }>();

async function list<T>(body: Record<string, unknown>): Promise<T[]> {
  const { message } = await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body });
  return message ?? [];
}

// اسم المندوب من حساب خزنته (طريقة الدفع بتاعته = نفس اسم الحساب غالبًا) - the rep's name from his box account
async function repOfAccount(account: string): Promise<string> {
  const { treasuryAccounts } = await import("./rep-treasury");
  const { reps } = await treasuryAccounts().catch(() => ({ reps: [] as { account: string | null; repName: string }[] }));
  return reps.find((r) => r.account === account)?.repName ?? account.replace(/^\d+\s*-\s*/, "").replace(/\s*-\s*[^-]+$/, "");
}

// كل أزواج التصحيح على الحساب ده: voucher_no ← العلامة (كاش 60 ثانية) - every correction pair on this account (60 s cache)
export function correctionsOf(account: string): Promise<Map<string, CorrectionTag>> {
  const hit = cache.get(account);
  if (hit && !noCache(hit.at) && Date.now() - hit.at < 60_000) return hit.value;
  const value = (async () => {
    const fixes = await list<FixRow>({
      doctype: "Payment Entry",
      filters: [["docstatus", "=", 1], ["payment_type", "=", "Internal Transfer"], ["paid_from", "=", account], ["reference_no", "like", "fix-%"]],
      fields: ["name", "reference_no", "paid_to", "paid_amount", "posting_date"],
    });
    const out = new Map<string, CorrectionTag>();
    for (const f of fixes) {
      const original = f.reference_no.slice(4);
      const rep = await repOfAccount(f.paid_to);
      const amount = Number(f.paid_amount) || 0;
      out.set(original, { pair: original, role: "wrong", rep, amount, date: String(f.posting_date).slice(0, 10), other: f.name });
      out.set(f.name, { pair: original, role: "fix", rep, amount, date: String(f.posting_date).slice(0, 10), other: original });
    }
    return out;
  })();
  cache.set(account, { at: Date.now(), value });
  value.catch(() => cache.delete(account));
  return value;
}

// الحساب اللي فيه تصحيحات (الخزينة الرئيسية) - the account that gets corrections (the main treasury)
export const correctionAccount = () => {
  const t = dashboardConfig.erp.treasury.balance;
  return t.source === "erp" ? t.account : null;
};
