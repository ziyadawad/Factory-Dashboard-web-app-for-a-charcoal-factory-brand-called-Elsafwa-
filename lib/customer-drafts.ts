// عملاء كل خط في المراجعة (زي صفحة المراجعة بالظبط) - each route's customers in the review (exactly as its page)
// الكتابة في ERPNext نفسها في lib/customer-sync.ts (على طول، من غير ملفات رفع) - the ERPNext write itself is lib/customer-sync.ts
import type { DraftEntry } from "./customer-store";
import { customerRows } from "./customers";
import { inRoute, isMisfit, routeKeyOf } from "./customer-insights";
import { MOVE_DIST, MOVE_FACTORY } from "./customer-types";

// عملاء خط (زي صفحة المراجعة: عملاء الخط + اللي اشتروا من مندوبه ومن مندوب تاني + اللي مندوبهم من الشيت هو ده)
// + 🔀 اللي اتنقلوا للخط ده، واللي اتنقلوا منه لعملاء المصنع / موزع (ملهمش خط تاني)
// A route's customers (as on its review page: the route + multi-rep ones + those whose sheet rep is this one)
// + those moved into this route, and those moved out of it to the factory / a distributor (no other route has them)
export async function routeCustomerIds(route: string, drafts: DraftEntry[] = []): Promise<Set<string>> {
  const { rows } = await customerRows();
  const moved = new Map(drafts.filter((d) => d.fields.rep && !d.sheet?.includes("rep")).map((d) => [d.id, d.fields.rep!]));
  const ids = new Set(
    rows.filter((r) => !moved.has(r.id) && (inRoute(r, route) || (isMisfit(r) && r.reps.length > 1 && r.reps.includes(route)))).map((r) => r.id)
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const d of drafts) {
    const r = byId.get(d.id);
    const rep = d.fields.rep;
    if (!r || !rep) continue;
    if (rep === route && (moved.has(d.id) || !r.repId)) ids.add(d.id);
    else if ((rep === MOVE_FACTORY || rep === MOVE_DIST) && moved.has(d.id) && (r.repId === route || r.reps.includes(route)) && routeKeyOf(r) !== rep) ids.add(d.id);
  }
  return ids;
}
