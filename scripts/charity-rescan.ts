// إعادة فحص الصدقات من أول التاريخ (قراية بس من ERPNext) - re-scan all charity history (read-only)
//
// التشغيل - run:
//   npm run audit:charity                          الأرصدة + كل مستندات الكاش اللي فيها اسم صندوق (من الأول خالص)
//   npm run audit:charity -- --save snap.json      احفظ الحالة دلوقتي (عشان تقارن بعد أي تعديل)
//   npm run audit:charity -- --before snap.json    قارن بحالة محفوظة: الرصيد القديم ← الجديد + المستندات اللي اتغير تصنيفها
// Balances + every cash voucher naming a box (all history); --save writes the current state, --before compares with one
import fs from "node:fs";
import { dashboardConfig } from "@/config/dashboard.config";
import { charityDuplicates, loadCharityRaw, unfundedCharity, voucherCharity, voucherStartByFund } from "@/lib/charity-auto";

type Row = { id: string; fund: string; type: string; amount: number; date: string; counted: boolean; text: string };
type Snap = { rows: Row[] };

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const fmt = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US");
const SIGN: Record<string, number> = { صرف: -1, إيداع: 1, "رصيد افتتاحي": 1 };
const dir = (type: string) => (type === "إيداع" ? "وارد" : type === "صرف" ? "منصرف" : type);

function balances(rows: Row[]) {
  const map = new Map<string, number>(dashboardConfig.erp.charity.funds.map((f) => [f, 0]));
  for (const r of rows) if (r.counted && map.has(r.fund)) map.set(r.fund, (map.get(r.fund) ?? 0) + (SIGN[r.type] ?? 0) * r.amount);
  return map;
}

export async function main() {
  const raw = await loadCharityRaw("asc");
  const dups = charityDuplicates(raw);
  const now: Row[] = raw
    .filter((r) => !dups.hidden.has(String(r.name)))
    .map((r) => ({
      id: String(r.name), fund: (r.fund ?? "").trim(), type: (r.txn_type ?? "").trim(), amount: Number(r.amount) || 0,
      date: String(r.txn_date ?? "").slice(0, 10), counted: !dups.skip.has(String(r.name)), text: (r.details || r.beneficiary || "").trim(),
    }));
  const save = arg("--save");
  if (save) {
    fs.writeFileSync(save, JSON.stringify({ rows: now } satisfies Snap, null, 1));
    console.log(`saved ${now.length} rows → ${save}`);
  }

  // 1) الأرصدة - the balances
  const after = balances(now);
  const beforeFile = arg("--before");
  const before: Snap | null = beforeFile ? JSON.parse(fs.readFileSync(beforeFile, "utf8")) : null;
  const old = before ? balances(before.rows) : null;
  console.log("\n=== الأرصدة - balances ===");
  console.table(
    Array.from(after.entries()).map(([fund, value]) => ({
      box: fund,
      ...(old ? { old: fmt(old.get(fund) ?? 0) } : {}),
      new: fmt(value),
      ...(old ? { diff: fmt(value - (old.get(fund) ?? 0)) } : {}),
    }))
  );

  // 2) اللي اتغير تصنيفه - documents whose classification changed
  if (before) {
    const key = (r: Row) => `${r.id}|${r.fund}|${r.type}|${r.counted ? 1 : 0}`;
    const oldById = new Map(before.rows.map((r) => [r.id, r]));
    const newById = new Map(now.map((r) => [r.id, r]));
    const changed: Record<string, string>[] = [];
    for (const r of now) {
      const o = oldById.get(r.id);
      if (o && key(o) === key(r)) continue;
      changed.push({
        doc: r.id, date: r.date, amount: fmt(r.amount), dir: dir(r.type), box: r.fund,
        was: o ? `${o.fund} ${dir(o.type)}${o.counted ? "" : " (مش محسوبة)"}` : "مش موجودة",
        now: r.counted ? "محسوبة" : "مكررة (مش محسوبة)", text: r.text.slice(0, 60),
      });
    }
    for (const o of before.rows) {
      // كانت مش محسوبة ودلوقتي مستخبية (سطر مصروف مربوط بسجل) = مفيش تغيير - uncounted before and hidden now = no change
      if (newById.has(o.id) || !o.counted) continue;
      changed.push({ doc: o.id, date: o.date, amount: fmt(o.amount), dir: dir(o.type), box: o.fund, was: "محسوبة", now: "اتشالت", text: o.text.slice(0, 60) });
    }
    console.log("\n=== اتغير تصنيفها - changed classification ===");
    if (changed.length) console.table(changed);
    else console.log("ولا حاجة - none");
  }

  // 3) كل مستندات الكاش اللي فيها اسم صندوق من أول التاريخ - every cash voucher naming a box, all history
  const all = await voucherCharity("");
  const start = voucherStartByFund(raw);
  const counted = new Set(now.filter((r) => r.counted).map((r) => r.id));
  const listed = new Set(now.map((r) => r.id));
  console.log("\n=== مستندات الكاش اللي فيها صندوق (كل التاريخ) - cash vouchers naming a box (all history) ===");
  console.table(
    all
      .filter((v) => v.status !== "none")
      .map((v) => ({
        doc: v.voucherNo, date: v.date, amount: fmt(v.amount), dir: v.type === "in" ? "وارد" : "منصرف",
        box: v.fund ?? (v.status === "many" ? v.funds.join(" + ") : "؟"),
        result: !v.fund
          ? "⚠ صدقة مش واضحة"
          : v.date < String(start.get(v.fund) ?? "")
            ? `قبل الرصيد الافتتاحي (${start.get(v.fund)}) - جواه`
            : counted.has(v.voucherNo)
              ? "محسوبة"
              : listed.has(v.voucherNo)
                ? "متسجلة بإيدها كمان (مرة واحدة)"
                : "مش محسوبة",
        text: v.text.slice(0, 60),
      }))
  );

  // 4) التحذيرات - the warnings
  const un = (await unfundedCharity()) ?? [];
  console.log(`\n⚠ صدقات مكررة: ${dups.pairs.length} · ⚠ صدقة من غير صندوق: ${un.filter((u) => u.reason === "none").length} · ⚠ صدقة مش واضحة: ${un.filter((u) => u.reason !== "none").length}`);
  for (const u of un) console.log(`  ${u.reason === "none" ? "من غير صندوق" : "مش واضحة"} · ${u.voucherNo} · ${u.date} · ${u.type === "in" ? "وارد" : "منصرف"} ${fmt(u.amount)} · ${u.text.slice(0, 70)}`);
}
