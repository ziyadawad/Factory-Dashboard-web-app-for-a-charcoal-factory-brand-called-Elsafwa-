// 🔎 المستند لسه سليم في ERPNext؟ (قراية بس) docstatus 1 = سليم، 2 = اتلغى، مش موجود = اتمسح. السليم بيتعاد فحصه بعد
// دقيقة (منضربش ERPNext كل طلب)، والملغي / الممسوح بيفضل كده (الإلغاء مبيرجعش). لو ERPNext مردش = "unknown" (مبنشيلش حاجة)
// Is a document still valid in ERPNext? (read only) docstatus 1 = valid, 2 = cancelled, not found = deleted. Valid ones
// are re-checked after a minute (ERPNext isn't hit on every request); cancelled / deleted stay so (a cancel never comes
// back). If ERPNext doesn't answer = "unknown" (nothing is dropped)
import { waitUntil } from "@vercel/functions";
import { erpPost } from "./erp";

export type DocState = "valid" | "draft" | "cancelled" | "deleted" | "unknown";
const OK_FOR = 60_000;
const okAt = new Map<string, number>(); // `${doctype}|${name}` ← آخر مرة اتشاف سليم - last seen valid
const gone = new Map<string, "cancelled" | "deleted">();
export const isGone = (s: DocState | undefined) => s === "cancelled" || s === "deleted";

// ⚠️ "مش موجود" عمره ما بيتحفظ: رد ناقص من ERPNext مرة واحدة كان بيخلي الدفعة "ممسوحة" للأبد في السيرفر ده (التحصيل يختفي
// من النهارده / الكارت لحد deploy جديد) — دلوقتي بيتسأل تاني على طول، ولو لسه مش موجود = "deleted" للطلب ده بس. الملغي (docstatus 2)
// بس هو اللي بيتحفظ. fresh = من غير أي كاش (قبل ما نعلّم حاجة اتلغت)
// "Not found" is never cached: one short answer from ERPNext used to make a payment "deleted" forever on that server (the
// collection vanished from today / the card until the next deploy). Now it is asked again at once, and if still missing =
// "deleted" for this request only. Only a real cancel (docstatus 2) is cached. fresh = no cache at all (before marking
// anything cancelled)
export async function docStates(doctype: string, names: string[], opts: { fresh?: boolean } = {}): Promise<Map<string, DocState>> {
  const out = new Map<string, DocState>();
  const now = Date.now();
  const toCheck: string[] = [];
  for (const name of Array.from(new Set(names.filter(Boolean)))) {
    const key = `${doctype}|${name}`;
    const g = opts.fresh ? undefined : gone.get(key);
    if (g) out.set(name, g);
    else if (!opts.fresh && now - (okAt.get(key) ?? 0) < OK_FOR) out.set(name, "valid");
    else toCheck.push(name);
  }
  const read = async (chunk: string[]) =>
    (
      await erpPost<{ message: { name: string; docstatus: number }[] }>("/api/method/frappe.client.get_list", {
        doctype,
        filters: [["name", "in", chunk]],
        fields: ["name", "docstatus"],
        limit_page_length: 0,
      })
    ).message ?? [];
  for (let i = 0; i < toCheck.length; i += 200) {
    const chunk = toCheck.slice(i, i + 200);
    let rows: { name: string; docstatus: number }[];
    try {
      rows = await read(chunk);
      // اللي مرجعش: سؤال تاني على طول (رد ناقص مرة = مش دليل) - the missing ones: asked again at once (one short answer is no proof)
      const missing = chunk.filter((n) => !rows.some((r) => r.name === n));
      if (missing.length) rows = [...rows, ...(await read(missing))];
    } catch (error) {
      console.error(`[erp-alive] ${doctype} check failed:`, error instanceof Error ? error.message : error);
      for (const n of chunk) out.set(n, "unknown");
      continue;
    }
    // ولا واحد رجع من قايمة كبيرة = غالبا صلاحيات مش مسح: منشيلش حاجة - none back from many = likely permissions: drop nothing
    if (rows.length === 0 && chunk.length > 3) {
      for (const n of chunk) out.set(n, "unknown");
      continue;
    }
    const state = new Map(rows.map((r) => [r.name, Number(r.docstatus)]));
    for (const n of chunk) {
      const ds = state.get(n);
      const key = `${doctype}|${n}`;
      if (ds === 2) {
        gone.set(key, "cancelled");
        okAt.delete(key);
        out.set(n, "cancelled");
      } else if (ds === undefined) {
        okAt.delete(key);
        out.set(n, "deleted"); // مش متحفظ: الطلب الجاي بيسأل تاني - not cached: the next request asks again
      } else if (ds === 1) {
        okAt.set(key, now);
        out.set(n, "valid");
      } else out.set(n, "draft");
    }
  }
  return out;
}

// بعد إلغاء من عندنا: متستناش الدقيقة - after our own cancel: don't wait for the minute
export function markGone(doctype: string, name: string) {
  gone.set(`${doctype}|${name}`, "cancelled");
  okAt.delete(`${doctype}|${name}`);
  // 📲 فاتورة مصنع اتبعتت على الواتساب ← رسالة إلغاء لنفس الجروب - a factory invoice sent on WhatsApp → a cancel message to the same group
  if (doctype === "Sales Invoice") waitUntil(import("./factory-wa").then((m) => m.invoiceGone(name)).catch((e) => console.error(`[factory-wa] cancel ${name}:`, e instanceof Error ? e.message : e)));
}
