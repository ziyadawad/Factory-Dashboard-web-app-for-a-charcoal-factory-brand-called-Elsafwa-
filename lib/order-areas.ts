// 📍 مناطق فورم الطلب (/prices) وتوجيه الطلب لخط. السيرفر بس، قراية بس من ERPNext.
// القايمة = lib/egypt-areas.ts + مناطق عملائنا. التوجيه: أ) المنطقة في customers.areaRoutes (نفس خريطة صفحة العملاء) ← خطها.
// ب) وإلا المحافظة لو خط واحد عنده أغلبها (prices.orders.governorateRule). ج) وإلا "مناطق أخرى"
// The order form's areas and the order → line routing. Server only, reads ERPNext only.
// The list = lib/egypt-areas.ts + our customers' areas. Routing: a) the area is in customers.areaRoutes (the customers
// page's map) → its line. b) else the governorate, when one line clearly has most of it. c) else "other areas"
import { dashboardConfig } from "@/config/dashboard.config";
import { routeOfArea } from "./area-route";
import { normalizeArabic } from "./arabic";
import { isGovernorate } from "./customer-insights";
import { controlSnapshot } from "./control-store";
import { customerRows } from "./customers";
import { AREA_ALIASES, EGYPT_AREAS } from "./egypt-areas";
import { EGYPT_GOVERNORATES, exactGovernorate, type Governorate } from "./governorates";
import { lineOfRoute, OTHER_LINE } from "./order-catalog";
import { redis, redisSettings } from "./redis";

const orders = dashboardConfig.prices.orders;
const RULE = orders.governorateRule;
export type Routed = "area" | "governorate" | "other";
type Geo = {
  areas: Partial<Record<Governorate, string[]>>; // مناطق عملائنا اللي مش في القايمة الثابتة - our areas missing from the static list
  known: Partial<Record<Governorate, string[]>>; // مفاتيح مناطق عملائنا - our customers' area keys
  served: Governorate[]; // محافظات شغالين فيها فعلا - governorates we really work in
  lines: Partial<Record<Governorate, string>>; // المحافظة ← id المندوب، الواضحة بس - governorate → rep id, clear ones only
};
// لو ERPNext مش بيرد: من الداتا 2026-12-21 (الجيزة 98%، الشرقية 94%؛ القليوبية 73% والقاهرة متقسمة = مش واضحين)
// When ERPNext is down: from the data of 2026-12-21 (Giza 98%, Sharqia 94%; Qalyubia 73% and Cairo split = not clear)
const FALLBACK: Geo = {
  areas: {},
  known: { "البحر الأحمر": [normalizeArabic("الغردقة")], "المنوفية": [normalizeArabic("بركة السبع")] },
  served: ["القاهرة", "الجيزة", "القليوبية", "الشرقية"],
  lines: { "الجيزة": "islam", "الشرقية": "karim" },
};

// ===== الأسامي - names =====
const ALIAS = new Map(Object.entries(AREA_ALIASES).map(([from, to]) => [normalizeArabic(from), to]));
const VARIANTS = new Map<string, string[]>(); // مفتاح الاسم ← كتاباته التانية - a name's key → its other spellings
for (const [from, to] of Object.entries(AREA_ALIASES)) VARIANTS.set(normalizeArabic(to), [...(VARIANTS.get(normalizeArabic(to)) ?? []), from]);
const STATIC_KEYS = new Set(Object.values(EGYPT_AREAS).flat().map(normalizeArabic));
// الشوارع والعلامات المميزة والأسامي المش واضحة مش بتظهر (العميل مش هيعرف "ش السوق" بتاع مين)
// Streets, landmarks and unclear names are left out (ambiguous for a customer)
const HIDDEN = new Set(orders.hiddenAreas.map(normalizeArabic));
const STREET = /^(ش|شارع|الشارع|طريق|بجوار|يجوار|كوبر[ىي]|كورنيش|موقف|مجمع|مسجد|مول|نفق)(?=[\s.\d]|$)/;

// ===== الحساب من العملاء - worked out from the customers =====
async function compute(): Promise<Geo> {
  await controlSnapshot(); // 🗺️ المناطق المنقولة - the moved areas
  const { rows } = await customerRows();
  const total = new Map<Governorate, number>();
  const byRep = new Map<Governorate, Map<string, number>>();
  const areas = new Map<string, { name: string; gov: Map<Governorate, number> }>();
  for (const r of rows) {
    const gov = exactGovernorate(r.addr?.state) ?? exactGovernorate(r.territory) ?? exactGovernorate(r.addr?.city);
    if (!gov) continue;
    // الموزعين برّه الخطوط - distributors are outside the lines
    if (!r.isDistributor) {
      total.set(gov, (total.get(gov) ?? 0) + 1);
      const reps = byRep.get(gov) ?? new Map<string, number>();
      if (r.repId) reps.set(r.repId, (reps.get(r.repId) ?? 0) + 1);
      byRep.set(gov, reps);
    }
    if (!r.area || !r.areaKey || isGovernorate(r.area)) continue;
    const a = areas.get(r.areaKey) ?? { name: r.area, gov: new Map<Governorate, number>() };
    a.gov.set(gov, (a.gov.get(gov) ?? 0) + 1);
    areas.set(r.areaKey, a);
  }
  const geo: Geo = { areas: {}, known: {}, served: [], lines: {} };
  for (const [gov, n] of Array.from(total.entries())) {
    if (n < RULE.minCustomers) continue; // عميل أو اتنين مش دليل - one or two customers prove nothing
    geo.served.push(gov);
    const [top] = Array.from(byRep.get(gov)!.entries()).sort((x, y) => y[1] - x[1]);
    if (top && top[1] / n >= RULE.minShare) geo.lines[gov] = top[0];
  }
  for (const [key, a] of Array.from(areas.entries())) {
    for (const gov of Array.from(a.gov.keys())) (geo.known[gov] ??= []).push(key);
    if (STATIC_KEYS.has(key) || ALIAS.has(key) || HIDDEN.has(key) || STREET.test(a.name)) continue;
    const [home] = Array.from(a.gov.entries()).sort((x, y) => y[1] - x[1])[0]; // المحافظة اللي أغلب عملائها فيها - where most of its customers are
    (geo.areas[home] ??= []).push(a.name);
  }
  return geo;
}

// محفوظة في Redis عشان الطلب ميستناش تحميل كل الفواتير، والصفحة بتجددها - kept in Redis so an order never waits for every
// invoice to load; the page's own refresh renews it
const KEY = "order-geo:v1";
const TTL_S = 6 * 3600;
const MEMORY_MS = 10 * 60_000;
const WAIT_MS = 15_000;
let memory: { at: number; geo: Geo } | null = null;
let loading: Promise<Geo> | null = null;
async function load(): Promise<Geo> {
  if (redisSettings()) {
    const raw = await redis<string>(["GET", KEY]).catch(() => null);
    if (raw) return JSON.parse(raw) as Geo;
  }
  const geo = await compute();
  if (redisSettings()) await redis(["SET", KEY, JSON.stringify(geo), "EX", TTL_S]).catch(() => {});
  return geo;
}
async function orderGeo(): Promise<Geo> {
  if (memory && Date.now() - memory.at < MEMORY_MS) return memory.geo;
  loading ??= load()
    .then((geo) => {
      memory = { at: Date.now(), geo };
      return geo;
    })
    .finally(() => {
      loading = null;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), WAIT_MS);
  });
  try {
    return await Promise.race([loading, late]);
  } catch (error) {
    console.error("[order-areas] customers failed:", error instanceof Error ? error.message : error);
    return memory?.geo ?? FALLBACK;
  } finally {
    clearTimeout(timer);
  }
}

// ===== للصفحة - for the page =====
export type GovernorateAreas = { name: Governorate; areas: string[] };
const merged = (geo: Geo, gov: Governorate) => [...EGYPT_AREAS[gov], ...(geo.areas[gov] ?? [])].sort((a, b) => a.localeCompare(b, "ar"));
export async function orderAreas(): Promise<GovernorateAreas[]> {
  const geo = await orderGeo();
  return EGYPT_GOVERNORATES.map((name) => ({ name, areas: merged(geo, name) }));
}

// ===== للحفظ: المراجعة والتوجيه - for saving: the check and the routing =====
export const isOrderGovernorate = (v: unknown): v is Governorate => EGYPT_GOVERNORATES.includes(v as Governorate);
// null = المنطقة مش في قايمة المحافظة. free = العميل كتبها بإيده (لو طلعت من القايمة بتتحسب منها)
// null = the area is not on the governorate's list. free = typed by hand (when it turns out to be on the list, it counts as that)
export async function routeOrder(gov: Governorate, areaRaw: string, free: boolean): Promise<{ area: string; line: string; routed: Routed } | null> {
  const geo = await orderGeo();
  const key = normalizeArabic(areaRaw);
  const wanted = free ? normalizeArabic(ALIAS.get(key) ?? areaRaw) : key;
  const listed = wanted ? merged(geo, gov).find((a) => normalizeArabic(a) === wanted) : undefined;
  if (!listed && !free) return null;
  if (listed) {
    // نفس الاسم موجود في محافظات بعيدة ("المنشية" في إسكندرية): الخريطة بتاعة محافظاتنا، أو منطقة عندنا فيها عميل فعلا
    // The same name exists in far governorates ("المنشية" in Alexandria): the map holds where we work, or where we have a customer in that area
    const names = [listed, ...(VARIANTS.get(wanted) ?? [])];
    const ours = geo.served.includes(gov) || names.some((n) => geo.known[gov]?.includes(normalizeArabic(n)));
    const rep = ours ? names.map(routeOfArea).find(Boolean) : undefined;
    if (rep) return { area: listed, line: lineOfRoute(rep), routed: "area" };
  }
  const rep = geo.lines[gov];
  const line = rep ? lineOfRoute(rep) : OTHER_LINE;
  return { area: listed ?? areaRaw, line, routed: line === OTHER_LINE ? "other" : "governorate" };
}
