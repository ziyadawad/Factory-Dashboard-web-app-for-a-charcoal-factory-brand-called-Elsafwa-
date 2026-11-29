// 📊 مطابقة الشيت: هل كل حاجة في شيتات المناديب موجودة في ERPNext؟ (السيرفر بس)
// - كل سجل شيت (customer_sheet_records، من npm run customers:import-sheets) مربوط بعميل ERPNext ✓ (مطابقة الشيت وقت القراية،
//   أو «🔗 هو ده» / «➕ عميل جديد» اتعمل)، أو لسه مش مربوط (القايمة)
// - للمربوطين: أي خانة في الشيت (موبايل / منطقة / عنوان / محافظة) مش في ERPNext لسه = "ناقص" ومعاها «📄 خد الشيت»
//   (اللي اخترت فيه «سيب السيستم» أو شلته بالإيد بيتعد "قرارك" مش ناقص)
// Sheet coverage (server only): is everything in the reps' sheets in ERPNext? Every sheet record is linked to an ERPNext
// customer (matched at read time, or «هو ده» / a created new customer) or not yet (the list). For linked ones, any sheet field
// not in ERPNext yet is "missing" with a take-the-sheet button (a "keep the system" / removed one counts as your decision)
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "./arabic";
import { customerStore } from "./customer-store";
import { customerRows } from "./customers";
import { isGovernorate } from "./customer-insights";
import type { CustomerRow } from "./customer-types";

export type CoverageField = "mobile" | "area" | "address" | "governorate";
// erp فاضي = ناقص في ERPNext، غير كده = مختلف (عمره ما بيتكتب فوقه لوحده) - empty erp = missing, else different (never overwritten by itself)
export type CoverageGap = { customerId: string; name: string; field: CoverageField; sheet: string; erp: string; pending: boolean };
export type CoverageUnlinked = { key: string; name: string; mobiles: string[]; area: string; governorate: string; last: string; status: "new" | "dismissed" | "open" };
export type RouteCoverage = {
  route: string; // id المندوب، "" = من غير خط (مندوب مش معروف / المصنع) - the rep id, "" = no route
  sheetCustomers: number; // عملاء الشيت (المربوطين مرة واحدة + السجلات المش مربوطة) - linked once + unlinked records
  linked: number;
  complete: number; // مربوطين ومفيش ولا خانة ناقصة - linked with nothing missing
  decided: number; // خانات اخترت فيها «سيب السيستم» / شلتها - fields you decided to keep / removed
  unlinked: CoverageUnlinked[];
  gaps: CoverageGap[]; // ناقص: ERPNext فاضي - missing: ERPNext is empty
  diffs: CoverageGap[]; // مختلف: ERPNext فيه قيمة تانية - different: ERPNext has another value
};
// complete = كل عملاء الشيت مربوطين ومفيش خانة ناقصة (زرار «📊 مطابقة الشيت» بيستخبى) - everything linked, nothing missing (the button hides)
export type Coverage = { at: string; records: number; routes: RouteCoverage[]; complete: boolean };

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const same = (a: string, b: string) => {
  const x = normalizeArabic(a);
  const y = normalizeArabic(b);
  return x === y || (!!x && !!y && (x.includes(y) || y.includes(x)));
};

export async function sheetCoverage(): Promise<Coverage> {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const [records, links, items, drafts] = await Promise.all([store.sheetRecords(), store.sheetLinks(), store.sheetItems(), store.drafts()]);
  const { rows } = await customerRows();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const itemByKey = new Map(items.map((i) => [i.key, i]));
  const draftOf = new Map(drafts.map((d) => [d.id, d]));
  const routes = new Map<string, RouteCoverage>();
  const routeIds = new Set(dashboardConfig.customers.routes.map((r) => r.repId));
  const at = (route: string) => {
    const k = routeIds.has(route) ? route : "";
    let c = routes.get(k);
    if (!c) routes.set(k, (c = { route: k, sheetCustomers: 0, linked: 0, complete: 0, decided: 0, unlinked: [], gaps: [], diffs: [] }));
    return c;
  };
  for (const id of [...Array.from(routeIds), ""]) at(id);

  // السجلات لكل عميل مربوط (العميل ممكن يبقى في كذا سجل: شهور / كتابة مختلفة) - records per linked customer
  const perCustomer = new Map<string, { route: string; recs: typeof records }>();
  for (const rec of records) {
    const linkedId = (rec.customerId && byId.has(rec.customerId) ? rec.customerId : null) ?? links.get(`missing:${rec.key}`) ?? null;
    if (linkedId && byId.has(linkedId)) {
      const e = perCustomer.get(linkedId) ?? { route: rec.route, recs: [] };
      e.recs.push(rec);
      perCustomer.set(linkedId, e);
      continue;
    }
    const item = itemByKey.get(`missing:${rec.key}`);
    const c = at(rec.route);
    c.sheetCustomers += 1;
    c.unlinked.push({
      key: rec.key, name: rec.name, mobiles: rec.mobiles, area: rec.area, governorate: rec.governorate, last: rec.last,
      status: item?.status === "new" ? "new" : item?.status === "dismissed" ? "dismissed" : "open",
    });
  }

  for (const [id, { route, recs }] of Array.from(perCustomer.entries())) {
    const r = byId.get(id) as CustomerRow;
    const c = at(route);
    c.sheetCustomers += 1;
    c.linked += 1;
    // كل خانة من أحدث سجل فيه قيمة ليها - each field from the latest record that has it
    const latest = recs.slice().sort((a, b) => b.last.localeCompare(a.last));
    const pick = (f: (x: (typeof records)[number]) => string) => latest.map(f).find((v) => v.trim()) ?? "";
    const sheetMobiles = Array.from(new Set(latest.flatMap((x) => x.mobiles)));
    const draft = draftOf.get(id);
    const decidedKeep = (k: CoverageField) =>
      itemByKey.get(`conflict:${id}:${k}`)?.status === "kept" || itemByKey.get(`fill:${id}:${k}`)?.status === "dismissed";
    const gaps: CoverageGap[] = [];
    const check = (k: CoverageField, sheet: string, erp: string, ok: boolean) => {
      if (!sheet || ok) return;
      if (decidedKeep(k)) return void (c.decided += 1);
      gaps.push({ customerId: id, name: r.name, field: k, sheet, erp, pending: !!draft?.fields[k] });
    };
    check("mobile", sheetMobiles[0] ?? "", r.mobile ?? "", !!r.mobile && sheetMobiles.some((m) => digits(m) === digits(r.mobile)));
    const area = pick((x) => (isGovernorate(x.area) ? "" : x.area));
    check("area", area, r.territory ?? r.area ?? "", same(r.territory ?? "", area) || same(r.area ?? "", area));
    const address = pick((x) => x.address);
    check("address", address, r.addr?.line1 ?? r.address ?? "", same(r.addr?.line1 ?? "", address) || same(r.address ?? "", address));
    const gov = pick((x) => x.governorate);
    check("governorate", gov, r.addr?.state ?? "", normalizeArabic(r.addr?.state ?? "") === normalizeArabic(gov));
    if (gaps.length === 0) c.complete += 1;
    c.gaps.push(...gaps.filter((g) => !g.erp.trim()));
    c.diffs.push(...gaps.filter((g) => g.erp.trim()));
  }
  const order = [...dashboardConfig.customers.routes.map((r) => r.repId), ""];
  const list = order.map((k) => routes.get(k)!).filter(Boolean);
  return { at: new Date().toISOString(), records: records.length, routes: list, complete: list.every((r) => r.unlinked.length === 0 && r.gaps.length === 0) };
}
