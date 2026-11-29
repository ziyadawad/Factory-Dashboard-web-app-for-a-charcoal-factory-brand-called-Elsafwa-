// المراجعة ← ERPNext: كل القرارات المحفوظة عندنا (مسودات، خد الشيت، النقل، ✓ تمام، عملاء جداد) تتكتب في ERPNext
// Review → ERPNext: every decision saved on our side (drafts, take-the-sheet, moves, ✓ تمام, new customers) is written to ERPNext
//
// التشغيل - run:
//   npm run customers:sync              مراجعة بس (قراية، مفيش كتابة) - audit only (read-only, writes nothing)
//   npm run customers:sync -- --apply   اكتب كل اللي مستني في ERPNext (دفعات، وإعادة للي فشل) - write everything pending
//
// - بيوزر الداشبورد (FACTORY_API_* في .env.local)، ونفس الكود اللي الصفحة بتستخدمه (lib/customer-sync.ts)
// - "❌ هيتحذفوا" عمرهم ما بيتكتبوا. بيانات الشيت اللي لسه متأكدتش (من غير «✓ تمام») بتفضل مستنية
// - كل تغيير في 📜 السجل (قديم ← جديد)، والتقرير الكامل في reports/customers-sync-<التاريخ>.json (reports/ مش في git)
// As the dashboard user, with the same code as the page. The basket is never written; unconfirmed sheet values stay pending.
// Every change goes to the review log (old → new); the full report is reports/customers-sync-<date>.json
import fs from "node:fs";
import path from "node:path";
import { dashboardConfig } from "../config/dashboard.config";
import { auditDecisions, syncCustomers, type CustomerResult } from "../lib/customer-sync";
import { customerStore } from "../lib/customer-store";
import { customerRows } from "../lib/customers";
import { isMisfit } from "../lib/customer-insights";

const cfg = dashboardConfig.customers;
const routeName = (id: string) => (id ? cfg.routes.find((r) => r.repId === id)?.name ?? id : "من غير خط");
const pad = (v: unknown, n: number) => String(v).padStart(n);

export async function main() {
  const apply = process.argv.includes("--apply");
  const { routes, salesPersons } = await auditDecisions();

  console.log("\n===== 🔎 المراجعة (قراية بس) - the audit (read-only) =====");
  console.log(`Sales Person في ERPNext: ${dashboardConfig.sales.reps.map((r) => `${routeName(r.id)} = ${salesPersons.get(r.id) ?? "❌ مفيش"}`).join(" · ")}`);
  for (const a of routes) {
    if (!a.route && !a.drafts.customers && !a.missing.decidedNew && !a.basket) continue;
    console.log(`\n— ${routeName(a.route)}${a.route ? ` (${a.route})` : ""}: ${a.customers} عميل · ❌ هيتحذفوا ${a.basket}`);
    console.log(`  مسودات: ${a.drafts.customers} عميل — تعديلاتك ${a.drafts.own} · نقل ${a.drafts.moves} · من الشيت متأكد ${a.drafts.sheetConfirmed} · من الشيت مستني «✓ تمام» ${a.drafts.sheetWaiting}`);
    console.log(`  الحقول: ${Object.entries(a.drafts.fields).map(([k, v]) => `${k} ${v}`).join(" · ") || "—"}`);
    console.log(`  مختلف عن الشيت: خد الشيت ${a.conflicts.taken} · سيب السيستم ${a.conflicts.kept} · لسه ${a.conflicts.open}`);
    console.log(`  مش لاقيهم: ➕ عميل جديد ${a.missing.decidedNew} (متعملش) · اتعمل ${a.missing.created} · سيبه ${a.missing.dismissed} · لسه ${a.missing.open}`);
    console.log(`  ✓ تمام ${a.acks} · مندوب متثبت ${a.pins}`);
    console.log(`  ⇒ قرارات (حقول): ${a.decided.fields} — ERPNext مطابق ${a.decided.matching} · 🖥️ مستني الكتابة ${a.decided.pending} · في «هيتحذفوا» (مش هيتكتب) ${a.decided.inBasket}`);
  }
  const t = routes.reduce((s, a) => ({ p: s.p + a.decided.pending, m: s.m + a.decided.matching, n: s.n + a.missing.decidedNew, w: s.w + a.drafts.sheetWaiting }), { p: 0, m: 0, n: 0, w: 0 });
  console.log(`\nالإجمالي: ${t.p} حقل مستني الكتابة · ${t.m} مطابق خلاص · ${t.n} عميل جديد يتعمل · ${t.w} حقل من الشيت مستني «✓ تمام»`);
  if (!apply) {
    console.log("\n(مراجعة بس — للكتابة: npm run customers:sync -- --apply)");
    return;
  }

  console.log("\n===== 🖥️ الكتابة في ERPNext - writing to ERPNext =====");
  let n = 0;
  const onResult = (r: CustomerResult) => {
    n += 1;
    const mark = r.status === "written" ? "✅" : r.status === "matched" ? "＝" : r.status === "failed" ? "⚠" : "·";
    if (r.status === "failed" || n % 25 === 0) console.log(`  ${pad(n, 4)} ${mark} ${routeName(r.route)} · ${r.name}${r.errors.length ? ` — ${r.errors[0]}` : ""}`);
  };
  const first = await syncCustomers({ ids: null, newKeys: null, by: "المزامنة مع ERPNext", concurrency: 4, onResult });
  // إعادة للي فشل (بيتقري من ERPNext تاني، فآمنة) - a retry for the failed ones (read fresh again, so safe)
  const failedIds = first.results.filter((r) => r.status === "failed").map((r) => r.id);
  let second = null;
  if (failedIds.length || first.created.some((c) => c.status === "failed")) {
    console.log(`\n  🔁 إعادة: ${failedIds.length} عميل + عملاء جداد اللي فشلوا`);
    await new Promise((r) => setTimeout(r, 3000));
    second = await syncCustomers({ ids: failedIds.length ? failedIds : ["__none__"], newKeys: null, by: "المزامنة مع ERPNext", concurrency: 2, onResult });
  }
  // النتيجة النهائية لكل عميل (الإعادة بتغلب) - the final result per customer (the retry wins)
  const final = new Map<string, CustomerResult>();
  for (const r of [...first.results, ...first.created, ...(second?.results ?? []), ...(second?.created ?? [])]) final.set(r.id || `new:${r.name}`, r);
  // اللي اتكتب في الأولى وبعدين الإعادة لقته مطابق = اتكتب - written first, then matching on the retry = written
  for (const r of [...first.results, ...first.created]) if (r.status === "written" && final.get(r.id || `new:${r.name}`)?.status === "matched") final.set(r.id || `new:${r.name}`, r);

  // ===== الملخص لكل خط - the per-route summary =====
  const store = customerStore()!;
  const [{ states }, drafts] = await Promise.all([store.list(), store.drafts()]);
  const basket = states.filter((x) => x.state === "delete");
  const { rows } = await customerRows();
  const inBasket = new Set(basket.map((b) => b.id));
  console.log("\n===== الملخص - summary =====");
  console.log(`${"الخط".padEnd(10)} ${pad("عملاء", 6)} ${pad("للحذف", 6)} ${pad("اتكتب", 6)} ${pad("مطابق", 6)} ${pad("جديد", 5)} ${pad("فشل", 5)} ${pad("مستني", 6)}`);
  for (const id of [...cfg.routes.map((r) => r.repId), ""]) {
    const mine = Array.from(final.values()).filter((r) => (r.route || "") === id);
    const customers = rows.filter((r) => !r.isDistributor && !isMisfit(r) && (r.repId ?? "") === id && (id !== "" || r.repId === null)).length;
    const left = drafts.filter((d) => !inBasket.has(d.id) && (mine.some((m) => m.id === d.id) || false)).length;
    console.log(
      `${routeName(id).padEnd(10)} ${pad(customers, 6)} ${pad(basket.filter((b) => (rows.find((r) => r.id === b.id)?.repId ?? "") === id).length, 6)} ${pad(mine.filter((r) => r.status === "written" && r.changes[0]?.field !== "customer").length, 6)} ${pad(mine.filter((r) => r.status === "matched").length, 6)} ${pad(mine.filter((r) => r.changes.some((c) => c.field === "customer") || r.notes.includes("كان اتعمل من ملف الرفع")).length, 5)} ${pad(mine.filter((r) => r.status === "failed").length, 5)} ${pad(left, 6)}`
    );
  }
  const fails = Array.from(final.values()).filter((r) => r.status === "failed");
  if (fails.length) {
    console.log(`\n⚠ اللي فشل (${fails.length}) — فاضل مسودة ومعاه السبب، وبيتعاد بـ «🔁 جرّب تاني» في الصفحة:`);
    for (const f of fails.slice(0, 60)) console.log(`  - ${routeName(f.route)} · ${f.name}: ${f.errors.join(" · ")}`);
  }
  const notes = Array.from(final.values()).filter((r) => r.notes.length);
  const noteKinds = new Map<string, number>();
  for (const r of notes) for (const x of r.notes) noteKinds.set(x.replace(/"[^"]*"/g, '"…"'), (noteKinds.get(x.replace(/"[^"]*"/g, '"…"')) ?? 0) + 1);
  if (noteKinds.size) {
    console.log("\nℹ️ ملاحظات:");
    for (const [k, v] of Array.from(noteKinds.entries())) console.log(`  - ${k} × ${v}`);
  }
  const out = path.join(process.cwd(), "reports", `customers-sync-${new Date().toISOString().slice(0, 10)}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), results: Array.from(final.values()) }, null, 2));
  console.log(`\nالتقرير الكامل: ${out}`);
}
