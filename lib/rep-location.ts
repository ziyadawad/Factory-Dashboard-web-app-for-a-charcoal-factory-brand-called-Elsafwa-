// 📍 لوكيشن العميل من تطبيق المندوب: العملاء القريبين من نقطة، وتحديث لوكيشن عميل موجود على خطه
// The customer's location from the rep app: customers near a point, and updating an existing route customer's location
import { checkGps, locationOfDetails, nearOf, withLocation, type CheckedGps } from "./customer-location";
import { customerRows, invalidateCustomers } from "./customers";
import { erpPost } from "./erp";
import { allNewCustomers, movePending } from "./new-customers";
import { mapsLink, type GeoPoint, type NearCustomer } from "./new-customers-types";
import { isFactory, type RepConfig } from "./rep-auth";
import { forgetRoutes, RepError, routeCustomers } from "./rep-sales";

export function gpsOrThrow(raw: unknown): CheckedGps {
  const r = checkGps(raw);
  if ("error" in r) throw new RepError(r.error, 422);
  return r.gps;
}
// كل العملاء اللي ليهم لوكيشن + الجداد اللي لسه مش في الكاش - every customer with a location + new ones not cached yet
export async function nearCustomers(point: GeoPoint, except?: string): Promise<NearCustomer[]> {
  const [{ rows }, fresh] = await Promise.all([customerRows(), allNewCustomers().catch(() => [])]);
  return nearOf(point, [...rows, ...fresh.map((c) => ({ id: c.customerId, name: c.name, gps: c.gps }))], except);
}

export type SavedLocation = { gps: CheckedGps; near: NearCustomer[]; name: string; from: string; to: string };
export async function updateLocation(rep: RepConfig, id: string, raw: unknown): Promise<SavedLocation> {
  gpsOrThrow(raw);
  const route = await routeCustomers(rep);
  const mine = route.list.find((c) => c.id === id);
  if (!mine || (isFactory(rep) && !mine.own)) throw new RepError("العميل ده مش على خطك", 403);
  return saveLocation(id, mine.name, raw, rep.name);
}
// الحفظ نفسه (المندوب لعملاء خطه، والأدمن لأي عميل): نفس فحص الـ GPS - the save itself (a rep for his route, an admin for anyone): the same GPS check
export async function saveLocation(id: string, name: string, raw: unknown, by: string): Promise<SavedLocation> {
  const gps = gpsOrThrow(raw);
  const near = await nearCustomers(gps, id);
  const get = async <T>(body: Record<string, unknown>) => (await erpPost<{ message: T }>("/api/method/frappe.client.get_list", body)).message;
  const [doc] = await get<{ customer_details: string | null; customer_primary_address: string | null }[]>({
    doctype: "Customer", filters: [["name", "=", id]], fields: ["customer_details", "customer_primary_address"], limit_page_length: 1,
  });
  if (!doc) throw new RepError("العميل ده مش موجود في ERPNext", 404);
  await erpPost("/api/method/frappe.client.set_value", { doctype: "Customer", name: id, fieldname: { customer_details: withLocation(doc.customer_details ?? "", gps, by) } });
  // لينك الـ GPS في عنوانه كمان، بس لو السطر التاني فاضي أو فيه لينك قديم (عمره ما يمسح عنوان مكتوب)
  // The GPS link in his address too, only when line 2 is empty or an old link (a written address is never overwritten)
  try {
    const [a] = await get<{ name: string; address_line2: string | null }[]>({
      doctype: "Address", fields: ["name", "address_line2"], limit_page_length: 1, order_by: "`tabAddress`.is_primary_address desc, `tabAddress`.creation desc",
      filters: doc.customer_primary_address ? [["name", "=", doc.customer_primary_address]] : [["Dynamic Link", "link_doctype", "=", "Customer"], ["Dynamic Link", "link_name", "=", id], ["disabled", "=", 0]],
    });
    if (a && (!a.address_line2?.trim() || /^GPS:/.test(a.address_line2))) await erpPost("/api/method/frappe.client.set_value", { doctype: "Address", name: a.name, fieldname: { address_line2: `GPS: ${mapsLink(gps)}` } });
  } catch (e) {
    console.error("[rep] address gps failed:", e instanceof Error ? e.message : e);
  }
  await movePending(id, gps, near).catch((e) => console.error("[rep] pending location failed:", e instanceof Error ? e.message : e));
  invalidateCustomers();
  forgetRoutes();
  const was = /(-?\d+\.\d+),(-?\d+\.\d+)/.exec(locationOfDetails(doc.customer_details) ?? "")?.[0] ?? "";
  return { gps, near, name, from: was, to: `${gps.lat.toFixed(6)},${gps.lng.toFixed(6)} (دقة ${gps.accuracy} م)` };
}
