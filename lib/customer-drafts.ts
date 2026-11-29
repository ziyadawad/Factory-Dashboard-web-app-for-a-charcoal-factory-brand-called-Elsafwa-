// تعديلات العملاء المستنية (مراجعة وتصحيح): ملفات الرفع لـ ERPNext، المراجعة بعد الرفع، والرفع المباشر (لو customers.directWrite)
// Pending customer edits (review & fix): the ERPNext import files, the re-check after an import, and the optional direct
// write (when customers.directWrite)
import JSZip from "jszip";
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "./arabic";
import { buildImportFiles, type ImportRow, type NewCustomer } from "./customer-import";
import type { DraftEntry, DraftFields, SheetItem } from "./customer-store";
import { customerRows, reloadCustomers } from "./customers";
import { inRoute, isMisfit, routeKeyOf } from "./customer-insights";
import { MOVE_DIST, MOVE_FACTORY } from "./customer-types";
import { erpPostAs, salesErpAuth } from "./erp";

const cfg = dashboardConfig.customers;

// جملة / قطاعي ← Customer Group (عكس segmentRule.groups) - wholesale / retail → Customer Group (segmentRule.groups reversed)
function groupFor(): Partial<Record<"جملة" | "قطاعي", string>> {
  const out: Partial<Record<"جملة" | "قطاعي", string>> = {};
  for (const [group, seg] of Object.entries(cfg.segmentRule.groups)) if (!out[seg]) out[seg] = group;
  return out;
}

// عملاء خط (زي صفحة المراجعة: عملاء الخط + اللي اشتروا من مندوبه ومن مندوب تاني + اللي مندوبهم من الشيت هو ده)
// + 🔀 اللي اتنقلوا للخط ده، واللي اتنقلوا منه لعملاء المصنع / موزع (ملهمش خط تاني يترفعوا معاه)
// A route's customers (as on its review page: the route + multi-rep ones + those whose sheet rep is this one)
// + those moved into this route, and those moved out of it to the factory / a distributor (no other route uploads them)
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

// Sales Person في ERPNext لكل مندوب (sales.reps[].salesPerson، فاضي = مفيش) - each rep's ERPNext Sales Person (empty = none)
export function salesPersonOf(rep: string): string {
  return dashboardConfig.sales.reps.find((r) => r.id === rep)?.salesPerson?.trim() ?? "";
}
export const repLabel = (rep: string) =>
  rep === MOVE_FACTORY ? "عملاء المصنع" : rep === MOVE_DIST ? "موزع" : `${cfg.routes.find((r) => r.repId === rep)?.name ?? rep} (${dashboardConfig.sales.reps.find((r) => r.id === rep)?.name ?? rep})`;

// "عميل جديد" من "مش لاقيهم في السيستم" (لخط واحد أو كله) - the "new customer" ones (one route or all)
export function newCustomersOf(items: SheetItem[], route?: string): NewCustomer[] {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return items
    .filter((i) => i.kind === "missing" && i.status === "new" && (route === undefined || i.route === route))
    .map((i) => ({
      name: str(i.data.name),
      mobile: (Array.isArray(i.data.mobiles) ? (i.data.mobiles as string[]) : [])[0] ?? "",
      area: str(i.data.area),
      address: str(i.data.address),
      governorate: str(i.data.governorate),
    }));
}

export async function importZip(drafts: DraftEntry[], newCustomers: NewCustomer[] = []): Promise<{ buffer: ArrayBuffer; fileName: string; count: number }> {
  const { rows, data } = await customerRows();
  const map = new Map<string, ImportRow>(rows.map((r) => [r.id, { id: r.id, name: r.name, area: r.area, address: r.address, mobile: r.mobile, territory: r.territory, group: r.group, addr: r.addr }]));
  const { files } = buildImportFiles({
    drafts,
    rows: map,
    territories: data.territories,
    country: dashboardConfig.sales.repApp.country,
    groupFor: groupFor(),
    today: data.today,
    newCustomers,
    salesPersonOf,
    repLabel,
    distributorGroup: cfg.distributorGroups[0] ?? "",
  });
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.content);
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  return { buffer, fileName: `رفع-عملاء-ERPNext-${data.today}.zip`, count: drafts.length + newCustomers.length };
}

// ملف خط واحد: "رفع-خط-2-<تاريخ>.zip" - one route's zip
export async function routeImportZip(drafts: DraftEntry[], route: string, routeName: string, items: SheetItem[] = []) {
  const ids = await routeCustomerIds(route, drafts);
  const own = drafts.filter((d) => ids.has(d.id));
  const fresh = newCustomersOf(items, route);
  const out = await importZip(own, fresh);
  const { data } = await customerRows();
  return { ...out, count: own.length + fresh.length, fileName: `رفع-${routeName.trim().replace(/\s+/g, "-")}-${data.today}.zip` };
}

// مقارنة المسودة بـ ERPNext بعد تحميل جديد: اللي اتطابق بيتشال، والباقي بيفضل ومعاه قيمة ERPNext
// Compare the drafts with a fresh ERPNext load: matches are cleared, the rest stay with ERPNext's value
// المندوب (الداشبورد بس) بيتثبت هنا ويتشال من المسودة - the rep (dashboard-only) is pinned here and leaves the draft
export async function settleDrafts(
  drafts: DraftEntry[],
  settle: (id: string, fields: DraftFields, mismatch: Partial<Record<keyof DraftFields, string>>) => Promise<void>,
  pin?: (id: string, rep: string) => Promise<void>
): Promise<{ cleared: number; remaining: number }> {
  const data = await reloadCustomers();
  const byId = new Map(data.customers.map((r) => [r.id, r]));
  const digits = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");
  let cleared = 0;
  let remaining = 0;
  for (const d of drafts) {
    const r = byId.get(d.id);
    const left: DraftFields = {};
    const mismatch: Partial<Record<keyof DraftFields, string>> = {};
    for (const [k, v] of Object.entries(d.fields) as [keyof DraftFields, string][]) {
      if (!v) continue;
      if (k === "rep") {
        if (r && pin) {
          await pin(d.id, v);
          cleared += 1;
        } else (left as Record<string, string>)[k] = v;
        continue;
      }
      const erp = !r
        ? ""
        : k === "mobile" ? r.mobile ?? "" : k === "area" ? r.area ?? "" : k === "address" ? r.addr?.line1 ?? "" : k === "governorate" ? r.addr?.state ?? "" : r.segment;
      const same = k === "mobile" ? digits(erp) === digits(v) : k === "segment" ? erp === v : normalizeArabic(erp) === normalizeArabic(v);
      if (same) cleared += 1;
      else {
        (left as Record<string, string>)[k] = v;
        mismatch[k] = erp || "—";
        remaining += 1;
      }
    }
    await settle(d.id, left, mismatch);
  }
  return { cleared, remaining };
}

// الرفع المباشر (customers.directWrite = true بس): بيوزر المبيعات، المنطقة الجديدة الأول، وبعدين العميل والعنوان
// The direct write (only with customers.directWrite = true): as the sales user, new territories first, then customer and address
export async function pushDrafts(drafts: DraftEntry[]): Promise<{ done: number; errors: string[] }> {
  const auth = salesErpAuth();
  const { rows, data } = await customerRows();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const known = new Map(data.territories.map((t) => [normalizeArabic(t), t]));
  const groups = groupFor();
  const call = (method: string, body: Record<string, unknown>) => erpPostAs(auth, `/api/method/${method}`, body, false);
  let done = 0;
  const errors: string[] = [];
  for (const d of drafts) {
    const r = byId.get(d.id);
    if (!r) continue;
    try {
      const f = d.fields;
      const values: Record<string, unknown> = {};
      if (f.area?.trim()) {
        let t = known.get(normalizeArabic(f.area));
        if (!t) {
          t = f.area.trim();
          await call("frappe.client.insert", { doc: { doctype: "Territory", territory_name: t, parent_territory: "All Territories", is_group: 0 } });
          known.set(normalizeArabic(t), t);
        }
        values.territory = t;
      }
      if (f.segment && groups[f.segment]) values.customer_group = groups[f.segment];
      // 🔀 النقل: Sales Team = Sales Person بتاع المندوب الجديد (100%)، موزع = مجموعة الموزعين، عملاء المصنع = من غير Sales Team
      // A move: Sales Team = the new rep's Sales Person (100%), distributor = the distributors group, factory = no Sales Team
      if (f.rep) {
        if (f.rep === MOVE_DIST) {
          if (cfg.distributorGroups[0]) values.customer_group = cfg.distributorGroups[0];
        } else if (f.rep === MOVE_FACTORY) values.sales_team = [];
        else if (salesPersonOf(f.rep)) values.sales_team = [{ sales_person: salesPersonOf(f.rep), allocated_percentage: 100 }];
      }
      if (Object.keys(values).length) await call("frappe.client.set_value", { doctype: "Customer", name: r.id, fieldname: values });
      if (f.address?.trim() || f.area?.trim() || f.mobile?.trim() || f.governorate?.trim()) {
        const a: Record<string, unknown> = {};
        if (f.address?.trim()) a.address_line1 = f.address.trim();
        if (f.area?.trim()) a.city = f.area.trim();
        if (f.governorate?.trim()) a.state = f.governorate.trim();
        if (f.mobile?.trim()) a.phone = f.mobile.trim();
        if (r.addr) await call("frappe.client.set_value", { doctype: "Address", name: r.addr.id, fieldname: a });
        else {
          const city = (a.city as string) || r.area || "غير محدد";
          await call("frappe.client.insert", {
            doc: {
              doctype: "Address", address_title: r.name, address_type: "Billing", address_line1: (a.address_line1 as string) || city, city, state: (a.state as string) || "",
              country: dashboardConfig.sales.repApp.country, phone: (a.phone as string) || r.mobile || "", links: [{ link_doctype: "Customer", link_name: r.id }],
            },
          });
        }
      }
      done += 1;
    } catch (error) {
      errors.push(`${r.name}: ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`);
    }
  }
  return { done, errors };
}
