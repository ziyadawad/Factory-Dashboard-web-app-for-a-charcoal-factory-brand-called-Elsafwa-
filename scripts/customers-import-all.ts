// 📥 كل عملاء شيتات المناديب ← ERPNext: اللي مش مربوط يتعمل (لو اسمه موجود: "<الاسم> - <المنطقة>")، والمربوط ياخد الخانات
// الناقصة بس (عمره ما بيكتب فوق قيمة موجودة؛ اللي اتحسم بيفضل زي ما هو). الخط من المنطقة (customers.areaRoutes)
// Every reps'-sheet customer → ERPNext: unlinked ones are created ("<name> - <area>" when the name exists), linked ones get
// only the missing fields (never overwriting; decided differences stay). The route comes from the area (customers.areaRoutes)
//
//   npm run customers:import-sheets -- --records-only   (المطابقة الأول بقاعدة الاسم + المنطقة - the matching first)
//   npm run customers:import-all                          تجربة بس (من غير كتابة) - a dry run
//   npm run customers:import-all -- --apply               اكتب في ERPNext - write to ERPNext
import fs from "node:fs";
import path from "node:path";
import { dashboardConfig } from "../config/dashboard.config";
import { importAllFromSheets, type ImportAllResult } from "../lib/customer-sync";

export async function main() {
  const apply = process.argv.includes("--apply");
  const name = (id: string) => (id ? dashboardConfig.customers.routes.find((r) => r.repId === id)?.name ?? id : "من غير خط");
  let n = 0;
  const results = await importAllFromSheets({
    by: "استيراد الشيتات",
    dry: !apply,
    onResult: (r: ImportAllResult) => {
      n += 1;
      if (r.kind === "failed" || n % 50 === 0) console.log(`  ${n} ${r.kind === "failed" ? "⚠" : "·"} ${name(r.route)} · ${r.name}${r.kind === "failed" ? ` — ${r.detail}` : ""}`);
    },
  });
  const pad = (v: unknown, w: number) => String(v).padStart(w);
  console.log(`\n${apply ? "اتكتب في ERPNext" : "تجربة (من غير كتابة) — للكتابة: -- --apply"}`);
  console.log(`${"الخط".padEnd(10)} ${pad("اتعمل", 6)} ${pad("اتحدّث", 6)} ${pad("كامل", 6)} ${pad("قرارك", 6)} ${pad("لسه", 5)}`);
  const order = [...dashboardConfig.customers.routes.map((r) => r.repId), ""];
  for (const id of order) {
    const mine = results.filter((r) => (order.includes(r.route) ? r.route : "") === id);
    const c = (k: ImportAllResult["kind"]) => mine.filter((r) => r.kind === k).length;
    console.log(`${name(id).padEnd(10)} ${pad(c("created"), 6)} ${pad(c("updated"), 6)} ${pad(c("same"), 6)} ${pad(c("skipped"), 6)} ${pad(c("failed"), 5)}`);
  }
  const fails = results.filter((r) => r.kind === "failed" || r.kind === "skipped");
  if (fails.length) {
    console.log("\nلسه / قرارك (بالسبب):");
    for (const f of fails) console.log(`  - ${name(f.route)} · ${f.name}: ${f.detail}`);
  }
  if (!apply) {
    const renamed = results.filter((r) => r.kind === "created" && / - /.test(r.name));
    console.log(`\nهيتعمل ${results.filter((r) => r.kind === "created").length} عميل، منهم ${renamed.length} باسم "<الاسم> - <المنطقة>" (اسمهم موجود): ${renamed.slice(0, 12).map((r) => r.name).join("، ")}${renamed.length > 12 ? "…" : ""}`);
  }
  const out = path.join(process.cwd(), "reports", `customers-import-all-${new Date().toISOString().slice(0, 10)}${apply ? "" : "-dry"}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(results, null, 1));
  console.log(`التقرير: ${out}`);
}
