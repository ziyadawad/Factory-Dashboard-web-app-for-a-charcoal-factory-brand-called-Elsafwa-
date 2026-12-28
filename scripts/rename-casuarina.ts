// 🌲 تصحيح «جازوارينا» في أصناف ERPNext: الكود (rename من غير دمج) + الاسم + الوصف، صنف صنف وبينهم وقفة
// من غير --apply: قايمة قبل/بعد بس، من غير أي كتابة. محتاج دور Item Manager لحساب الـ API
// The «جازوارينا» fix of the ERPNext items: the code (a rename, never a merge) + the name + the description, one by one with a pause
// Without --apply: a before/after list only, nothing written. The API user needs the Item Manager role
// node --env-file=.env.local scripts/run-ts.cjs scripts/rename-casuarina.ts [--apply] [--only "<code>"]
import { fixCasuarina } from "@/lib/casuarina";
import { erpFixCasuarinaItemText, erpGetRaw, erpPost, erpRenameCasuarinaItem } from "@/lib/erp";

type Item = { name: string; item_name: string; description: string };
const PAUSE_MS = 5000;
const LINKS = ["Stock Ledger Entry", "Bin", "Item Price"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const list = <T>(body: Record<string, unknown>) => erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body }).then((r) => r.message ?? []);
// "like" من غير % = مطابقة بالظبط ومبتتترجمش (lib/item-identity.ts) - "like" without % is an exact match that is not translated
const count = async (doctype: string, code: string) => Number((await list<{ n: number }>({ doctype, fields: ["count(name) as n"], filters: [["item_code", "like", code]] }))[0]?.n ?? 0);
const stock = async (code: string) => (await list<{ q: number }>({ doctype: "Bin", fields: ["sum(actual_qty) as q"], filters: [["item_code", "like", code]] }))[0]?.q ?? 0;
const facts = async (code: string) => JSON.stringify([...(await Promise.all(LINKS.map((d) => count(d, code)))), await stock(code)]);

export async function main() {
  const apply = process.argv.includes("--apply");
  const at = process.argv.indexOf("--only");
  const only = at > 0 ? process.argv[at + 1] : null;
  // الاسم في العمود اسم مستعار عشان ييجي زي ما ERPNext كاتبه - aliased, so it comes exactly as ERPNext stores it
  const all = (await list<{ code: string }>({ doctype: "Item", fields: ["name as code"] })).map((r) => r.code);
  const old = all.filter((c) => fixCasuarina(c) !== c && (!only || c === only)).sort();
  console.log(`${old.length} صنف`);
  for (const code of old) {
    const to = fixCasuarina(code);
    if (all.includes(to)) {
      console.log(`⛔ ${code}: «${to}» موجود خلاص — اتساب`);
      continue;
    }
    const before = await facts(code);
    console.log(`${code}  ←→  ${to}   [${LINKS.join(", ")}, رصيد] = ${before}`);
    if (!apply) continue;
    await erpRenameCasuarinaItem(code);
    const doc = await erpGetRaw<Item>("Item", to);
    if (fixCasuarina(doc.item_name) !== doc.item_name || fixCasuarina(doc.description ?? "") !== doc.description)
      await erpFixCasuarinaItemText(to, { item_name: doc.item_name, description: doc.description ?? "" });
    const after = await facts(to);
    if (after !== before) throw new Error(`🛑 ${to}: ${after} مش زي قبل التغيير ${before} — وقفت`);
    console.log(`✅ ${to}`);
    await wait(PAUSE_MS);
  }
}
