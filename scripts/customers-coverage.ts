// 📊 مطابقة الشيت لكل خط (نفس الحسبة اللي في الصفحة: lib/sheet-coverage.ts) - قراية بس
// Sheet coverage per route (the same rule as the page) - read-only
//   npm run customers:coverage   (حدّث السجلات الأول: npm run customers:import-sheets -- --records-only)
import { dashboardConfig } from "../config/dashboard.config";
import { sheetCoverage } from "../lib/sheet-coverage";

export async function main() {
  const cov = await sheetCoverage();
  const name = (id: string) => (id ? dashboardConfig.customers.routes.find((r) => r.repId === id)?.name ?? id : "من غير خط");
  const pad = (v: unknown, n: number) => String(v).padStart(n);
  console.log(`\n📊 مطابقة الشيت — ${cov.records} سجل من الشيتات`);
  console.log(`${"الخط".padEnd(10)} ${pad("عملاء الشيت", 11)} ${pad("مربوطين ✓", 9)} ${pad("كاملين", 7)} ${pad("مش مربوطين", 10)} ${pad("خانات ناقصة", 11)}  (موبايل / منطقة / عنوان / محافظة) · قرارك`);
  const t = { s: 0, l: 0, c: 0, u: 0, g: 0 };
  for (const r of cov.routes) {
    const by = (f: string) => r.gaps.filter((g) => g.field === f).length;
    const open = r.unlinked.filter((u) => u.status !== "dismissed").length;
    console.log(
      `${name(r.route).padEnd(10)} ${pad(r.sheetCustomers, 11)} ${pad(r.linked, 9)} ${pad(r.complete, 7)} ${pad(`${r.unlinked.length}${open !== r.unlinked.length ? ` (${open} مفتوح)` : ""}`, 10)} ${pad(r.gaps.length, 11)}  (${by("mobile")} / ${by("area")} / ${by("address")} / ${by("governorate")}) · ${r.decided}`
    );
    t.s += r.sheetCustomers; t.l += r.linked; t.c += r.complete; t.u += r.unlinked.length; t.g += r.gaps.length;
  }
  console.log(`${"الإجمالي".padEnd(10)} ${pad(t.s, 11)} ${pad(t.l, 9)} ${pad(t.c, 7)} ${pad(t.u, 10)} ${pad(t.g, 11)}`);
  const st = cov.routes.flatMap((r) => r.unlinked).reduce((a, u) => ((a[u.status] = (a[u.status] ?? 0) + 1), a), {} as Record<string, number>);
  console.log(`\n${cov.complete ? "✓ المطابقة 100%: كل عملاء الشيت مربوطين ومفيش خانة ناقصة (زرار «📊 مطابقة الشيت» مستخبي)" : "⚠ لسه فيه حاجة — زرار «📊 مطابقة الشيت» ظاهر"}`);
  console.log(`مختلف عن ERPNext (ERPNext فيه قيمة تانية، مش بيتكتب فوقها): ${cov.routes.reduce((t, r) => t + r.diffs.length, 0)}`);
  console.log(`\nمش مربوطين: ➕ عميل جديد (متعملش) ${st.new ?? 0} · ✓ سيبه ${st.dismissed ?? 0} · لسه محتاجين قرار ${st.open ?? 0}`);
}
