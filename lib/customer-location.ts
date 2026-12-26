// 📍 لوكيشن العميل: فحص نقطة الـ GPS، العملاء القريبين جداً، والسطر اللي بيتكتب على العميل نفسه في ERPNext (Customer Details)
// — يوزر الـ API مش مسموحله يعمل Custom Fields، فالإحداثيات والدقة والوقت والمندوب ولينك الخريطة في سطر واحد معروف الشكل
// The customer's location: checking the GPS point, very close customers, and the line written on the ERPNext Customer itself
// (Customer Details) — the API user may not create Custom Fields, so coordinates, accuracy, time, rep and the map link are one line
import { cairoDateOf, cairoTimeOf } from "./cairo-day";
import { mapsLink, metersBetween, NEW_CUSTOMERS, STATUS_TEXT, type GeoPoint, type NearCustomer, type NewCustomerStatus } from "./new-customers-types";

export type CheckedGps = GeoPoint & { accuracy: number; at: string };
export function checkGps(raw: unknown): { gps: CheckedGps } | { error: string } {
  const g = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const [lat, lng, accuracy] = [g.lat, g.lng, g.accuracy];
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0))
    return { error: "📍 لازم ترفع لوكيشن العميل الأول — اضغط «ارفع لوكيشن العميل» وانت عند المحل" };
  if (typeof accuracy !== "number" || !(accuracy >= 0) || accuracy > NEW_CUSTOMERS.maxAccuracyM) return { error: "📍 اللوكيشن مش دقيق كفاية — قرّب من المحل وحاول تاني" };
  // العمر مش الساعة: ساعة الموبايل ممكن تكون غلط - an age, not a clock time: the phone's clock may be wrong
  const age = typeof g.ageMs === "number" && Number.isFinite(g.ageMs) ? Math.max(0, g.ageMs) : 0;
  if (age > NEW_CUSTOMERS.maxAgeMinutes * 60_000) return { error: "📍 اللوكيشن ده بقاله كتير — ارفعه تاني وانت عند المحل" };
  return { gps: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), accuracy: Math.round(accuracy), at: new Date(Date.now() - age).toISOString() } };
}

// العملاء اللي في حدود nearMeters، الأقرب الأول - customers within nearMeters, closest first
export function nearOf(point: GeoPoint, customers: { id: string; name: string; gps: GeoPoint | null }[], except?: string): NearCustomer[] {
  const out = new Map<string, NearCustomer>();
  for (const c of customers) {
    if (!c.gps || c.id === except || out.has(c.id)) continue;
    const meters = metersBetween(point, c.gps);
    if (meters <= NEW_CUSTOMERS.nearMeters) out.set(c.id, { id: c.id, name: c.name, meters: Math.round(meters) });
  }
  return Array.from(out.values()).sort((a, b) => a.meters - b.meters).slice(0, 5);
}

const LINE = /^📍 اللوكيشن:.*$/m;
const STATUS_LINE = /^🆕 الحالة:.*$/m;
export const locationLine = (g: CheckedGps, by: string) =>
  `📍 اللوكيشن: ${g.lat.toFixed(6)},${g.lng.toFixed(6)} · دقة ${g.accuracy} م · ${cairoDateOf(g.at)} ${cairoTimeOf(g.at)} · سجّله ${by} · ${mapsLink(g)}`;
export const statusLine = (s: NewCustomerStatus) => `🆕 الحالة: ${STATUS_TEXT[s]}`;
export const locationOfDetails = (details: string | null | undefined) => LINE.exec(details ?? "")?.[0] ?? null;
const put = (details: string, at: RegExp, line: string) => (at.test(details) ? details.replace(at, () => line) : [details.trimEnd(), line].filter(Boolean).join("\n"));
export const withLocation = (details: string, g: CheckedGps, by: string) => put(details, LINE, locationLine(g, by));
export const withStatus = (details: string, s: NewCustomerStatus) => put(details, STATUS_LINE, statusLine(s));
