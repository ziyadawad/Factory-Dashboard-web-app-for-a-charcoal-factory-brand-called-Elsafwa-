// 💵 فحص: تحصيل اتعمل دلوقتي (من ثواني) لازم يبان في النهارده والأسبوع والشهر وعلى الكارت بنفس الإجماليات، ورد ناقص من
// ERPNext مرة واحدة ميخفيهوش. من غير قاعدة بيانات ولا كتابة في ERPNext (fetch متزيّف): npm run check:collections
// A collection made seconds ago must appear in today, week and month and on the card with the same totals, and one short
// answer from ERPNext must not hide it. No database and no ERPNext writes (fetch is faked): npm run check:collections
import { cairoToday, dayRange } from "../lib/cairo-day";
import { collectionRow, liveCollections, summarizeCollections } from "../lib/rep-sales";
import type { RepCollection } from "../lib/rep-collections";

let bad = 0;
const check = (label: string, ok: boolean, info = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${info ? ` — ${info}` : ""}`);
};

export async function main() {
  // ERPNext متزيّف: أول مرة بيرجع فاضي (رد ناقص)، وبعدها الدفعة موجودة ومعتمدة - fake ERPNext: empty once, then the PE exists
  let calls = 0;
  let shortAnswers = 1;
  (globalThis as { fetch: unknown }).fetch = async (_url: unknown, init: RequestInit) => {
    let body: { doctype?: string; filters?: unknown[][] } = {};
    try {
      body = JSON.parse(String(init?.body ?? "{}"));
    } catch {}
    if (body.doctype !== "Payment Entry") return new Response(JSON.stringify({ message: [], data: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    calls++;
    const names = ((body.filters?.[0]?.[2] as string[]) ?? []).map((name) => ({ name, docstatus: 1 }));
    const message = shortAnswers-- > 0 ? [] : names;
    return new Response(JSON.stringify({ message }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  process.env.FACTORY_API_URL ||= "https://erp.invalid";
  process.env.FACTORY_API_KEY ||= "x";
  process.env.FACTORY_API_SECRET ||= "x";

  const now = new Date(Date.now() - 5_000).toISOString(); // من 5 ثواني - five seconds ago
  const today = cairoToday();
  const make = (id: number, repId: string, amount: number, pe: string): RepCollection => ({
    id, receiptNo: `COL-T${id}`, uuid: `t-${id}`, repId, repName: repId, van: "", customer: "c", customerName: "عميل تجربة", amount,
    parts: [{ method: "cash", amount, target: "box", targetLabel: "نقدي", ref: "", state: "posted", pe, error: null } as RepCollection["parts"][number]],
    note: "", balanceBefore: null, balanceAfter: null, status: "posted", error: null, area: "", discountWanted: 0, createdAt: now, updatedAt: now,
  });
  const cols = [make(1, "ibrahim", 8000, "ACC-PAY-TEST-1"), make(2, "ibrahim", 5000, "ACC-PAY-TEST-2")];

  // 1) رد ناقص مرة = منختفيش (بيتسأل تاني على طول) - one short answer = not hidden (asked again at once)
  const live1 = await liveCollections(cols);
  check("a short ERPNext answer does not hide new collections", live1.length === 2 && live1.every((c) => c.amount > 0), `live ${live1.length}, PE checks ${calls}`);
  // 2) وبعدها برضه (مفيش "ممسوح" محفوظ) - and still afterwards (no cached "deleted")
  const live2 = await liveCollections(cols);
  check("still there on the next request", live2.length === 2);

  // 3) النهارده / الأسبوع / الشهر والكارت بنفس الإجماليات - today / week / month and the card with the same totals
  const rows = live2.map((c) => collectionRow(c));
  check("row date = today (Cairo)", rows.every((r) => r.date === today), rows.map((r) => r.date).join(","));
  const sum = (from: string, to: string) => rows.filter((r) => r.date >= from && r.date <= to).reduce((a, r) => ({ n: a.n + 1, amount: a.amount + r.amount }), { n: 0, amount: 0 });
  const got = Object.fromEntries((["today", "week", "month"] as const).map((id) => {
    const r = dayRange(id, { today });
    return [id, sum(r.from, r.to)];
  }));
  for (const id of ["today", "week", "month"]) check(`${id} has both (13,000)`, got[id].n === 2 && got[id].amount === 13000, JSON.stringify(got[id]));
  const card = summarizeCollections(rows, today).byRep.ibrahim;
  check("card: month 13,000 (2) · today 13,000 (2)", card?.month === 13000 && card.monthCount === 2 && card.today === 13000 && card.todayCount === 2, JSON.stringify(card));

  // 4) تحصيل متنقل لامبارح: مش في النهارده، وفي الأسبوع والشهر - a collection moved to yesterday: not today, in week and month
  const yesterday = dayRange("yesterday", { today }).from;
  const moved = collectionRow({ ...cols[0], movedDay: yesterday });
  check("moved collection counts on its new day", moved.date === yesterday && summarizeCollections([moved], today).byRep.ibrahim.today === 0);

  console.log(bad ? `${bad} FAILED` : "ALL OK");
  if (bad) process.exitCode = 1;
}
