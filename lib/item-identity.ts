// 🏷️ هوية الأصناف = اسم الصنف (item_name)، مش الكود
// الأكواد في ERPNext بتتغير عشان تبقى زي الاسم، وأكواد قديمة بترجع لأصناف تانية (مثلا "باكت ربع" كان صغير وهيبقى ربع).
// الكونفج والكود كله بيستخدم الكود الجديد (= الاسم). هنا بنترجم عند ERPNext بس (lib/erp.ts → erpAttempt):
//  - الرد: كل item_code (وname في Item) ← اسم الصنف لو الاسم ده كود في الكونفج
//  - الطلب: قيم فلاتر item_code (وname في Item) وسطور الفاتورة ← الكود اللي ERPNext شايله دلوقتي
// قبل تغيير الأكواد وبعده الكود شايف نفس الأكواد. بعد ما كل كود يبقى زي اسمه الترجمة بتبقى فاضية (من غير أي شغل)
// 🏷️ Item identity = the item_name, not the code. ERPNext codes are being renamed to equal the names, and some old codes
// get reused for other products ("باكت ربع" was صغير and becomes ربع). Config and code use the new codes (= the names);
// the translation happens only at the ERPNext boundary (lib/erp.ts → erpAttempt):
//  - responses: every item_code (and name on Item) → the item's name when that name is a configured code
//  - requests: item_code (and Item name) filter values and invoice lines → the code ERPNext uses right now
// The app sees the same codes before and after the rename; once every code equals its name the maps are empty (no work)
import { dashboardConfig } from "@/config/dashboard.config";
import { CASUARINA, fixCasuarina } from "./casuarina";

// تطبيع عربي للمقارنة (أ/إ/آ، ة/ه، ى/ي، المسافات والتشكيل) - Arabic normalizing for the comparison
export const normItem = (s: string) =>
  fixCasuarina(s)
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();

// الأكواد اللي الكونفج بيستخدمها للمنتجات (المخازن المعبأة + /prices) - the product codes the config uses
export function configuredItemCodes(): string[] {
  const codes = new Set<string>();
  for (const variants of Object.values(dashboardConfig.erp.stock.packaged))
    for (const field of Object.values(variants)) if (field.source === "erp") field.itemCodes.forEach((c) => codes.add(c));
  for (const p of dashboardConfig.prices.products) codes.add(p.itemCode);
  return Array.from(codes);
}

// الاسم القصير للصنف بكوده من prices.products ("باكت صغير" ← "صغير") - an item's short name by its code, from prices.products
const shortNames = new Map(dashboardConfig.prices.products.map((p) => [p.itemCode, p.name]));
export const itemShortName = (code: string | undefined): string | undefined => (code ? shortNames.get(code) : undefined);

export type ItemMaps = { toCanon: Map<string, string>; toActual: Map<string, string> };
export const EMPTY_MAPS: ItemMaps = { toCanon: new Map(), toActual: new Map() };

// من قايمة الأصناف (name + item_name): الصنف اللي اسمه = كود في الكونفج بياخد الكود ده. اسم متكرر في أكتر من صنف = منترجمش
// (إلا لو واحد منهم كوده هو نفسه الاسم) — من غير تخمين
// From the item list: an item whose name equals a configured code takes that code. A name on several items is not
// translated (unless one of them already has that code) — no guessing
export function buildItemMaps(items: { name: string; item_name: string | null }[]): ItemMaps {
  const canonByNorm = new Map(configuredItemCodes().map((c) => [normItem(c), c]));
  const byCanon = new Map<string, string[]>();
  for (const it of items) {
    // 🌲 أي صنف فيه جازوارينا (حتى اللي مش في الكونفج) كوده عندنا بالكتابة الجديدة - any casuarina item, configured or not, gets the new spelling
    const fixed = fixCasuarina(it.name);
    const canon = canonByNorm.get(normItem(it.item_name ?? "")) ?? (fixed.includes(CASUARINA) ? fixed : undefined);
    if (canon) byCanon.set(canon, [...(byCanon.get(canon) ?? []), it.name]);
  }
  const maps: ItemMaps = { toCanon: new Map(), toActual: new Map() };
  for (const [canon, names] of Array.from(byCanon.entries())) {
    if (names.length > 1) {
      console.warn(`[items] "${canon}" is the name of ${names.length} items (${names.join(", ")}) - not translated`);
      continue;
    }
    const actual = names[0];
    if (actual === canon) continue;
    maps.toCanon.set(actual, canon);
    maps.toActual.set(canon, actual);
  }
  return maps;
}

const toActualValue = (v: unknown, m: ItemMaps): unknown =>
  typeof v === "string" ? m.toActual.get(v) ?? v : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? m.toActual.get(x) ?? x : x)) : v;

// الفلتر: [field, op, value] أو [doctype, field, op, value] أو { field: value | [op, value] }
// A filter: [field, op, value], [doctype, field, op, value] or { field: value | [op, value] }
function translateFilters(filters: unknown, doctype: string, m: ItemMaps): unknown {
  const isItemField = (dt: string, field: unknown) => field === "item_code" || (dt === "Item" && (field === "name" || field === "item_code"));
  if (Array.isArray(filters)) {
    return filters.map((f) => {
      if (!Array.isArray(f)) return f;
      if (f.length >= 4 && typeof f[0] === "string" && isItemField(f[0], f[1]) && f[2] !== "like" && f[2] !== "not like") return [f[0], f[1], f[2], toActualValue(f[3], m), ...f.slice(4)];
      if (f.length === 3 && isItemField(doctype, f[0]) && f[1] !== "like" && f[1] !== "not like") return [f[0], f[1], toActualValue(f[2], m)];
      return f;
    });
  }
  if (filters && typeof filters === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(filters as Record<string, unknown>))
      out[k] = isItemField(doctype, k) ? (Array.isArray(v) && v.length === 2 && typeof v[0] === "string" ? [v[0], toActualValue(v[1], m)] : toActualValue(v, m)) : v;
    return out;
  }
  return filters;
}

// الطلب: الفلاتر (JSON في الـ URL أو في الـ body) + أي item_code في الـ body (سطور الفاتورة) + /api/resource/Item/<code>
// The request: filters (JSON in the URL or the body) + every item_code in the body (invoice lines) + /api/resource/Item/<code>
export function doctypeOf(path: string, url: URL, body: Record<string, unknown> | null): string {
  const res = /^\/api\/resource\/([^/]+)/.exec(path);
  if (res) return decodeURIComponent(res[1]);
  return String(body?.doctype ?? url.searchParams.get("doctype") ?? "");
}

export function translateUrl(path: string, url: URL, m: ItemMaps): URL {
  const out = new URL(url.toString());
  const doctype = doctypeOf(path, url, null);
  const item = /^(\/api\/resource\/Item\/)([^/?]+)$/.exec(out.pathname);
  if (item) {
    const code = decodeURIComponent(item[2]);
    const actual = m.toActual.get(code);
    if (actual) out.pathname = item[1] + encodeURIComponent(actual);
  }
  // has_permission وأمثالها: docname - has_permission and the like
  const docname = doctype === "Item" ? m.toActual.get(out.searchParams.get("docname") ?? "") : undefined;
  if (docname) out.searchParams.set("docname", docname);
  for (const key of ["filters", "or_filters"]) {
    const raw = out.searchParams.get(key);
    if (!raw) continue;
    try {
      out.searchParams.set(key, JSON.stringify(translateFilters(JSON.parse(raw), doctype, m)));
    } catch {
      // مش JSON - not JSON
    }
  }
  return out;
}

// نصوص الأصناف في الرد: مستند قديم سطره متسجل بالكتابة القديمة بيتعرض بالجديدة - item texts in responses: an old document's stored line shows the new spelling
const TEXT_FIELDS = ["item_name", "description", "item_description", "charcoal_type"];
// الأسماء المستعارة من الطلب نفسه: "item_code as code" و"item_name as title" - the aliases, from the request itself
type Keys = { codes: Set<string>; texts: Set<string> };
function responseKeys(url: URL, body: Record<string, unknown> | null): Keys {
  const keys: Keys = { codes: new Set(), texts: new Set(TEXT_FIELDS) };
  let fields: unknown = body?.fields ?? url.searchParams.get("fields");
  if (typeof fields === "string") {
    try {
      fields = JSON.parse(fields);
    } catch {
      fields = null;
    }
  }
  if (Array.isArray(fields))
    for (const f of fields) {
      const alias = typeof f === "string" ? /(?:^|[`.])(item_code|item_name|description)`? as `?(\w+)`?$/i.exec(f.trim()) : null;
      if (alias) (alias[1] === "item_code" ? keys.codes : keys.texts).add(alias[2]);
    }
  return keys;
}
function mapItemCodes(value: unknown, map: Map<string, string>, nameToo: boolean, response?: Keys): unknown {
  if (Array.isArray(value)) return value.map((v) => mapItemCodes(v, map, nameToo, response));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if ((k === "item_code" || (nameToo && k === "name")) && typeof v === "string") out[k] = map.get(v) ?? v;
    else if (typeof v === "string" && response?.codes.has(k)) out[k] = map.get(v) ?? v;
    else if (typeof v === "string" && response?.texts.has(k)) out[k] = fixCasuarina(v);
    else if (v && typeof v === "object") out[k] = mapItemCodes(v, map, nameToo && k !== "uoms" && k !== "item_defaults", response);
    else out[k] = v;
  }
  return out;
}

export function translateBody(path: string, url: URL, body: Record<string, unknown>, m: ItemMaps): Record<string, unknown> {
  const doctype = doctypeOf(path, url, body);
  const out = mapItemCodes(body, m.toActual, false) as Record<string, unknown>;
  for (const key of ["filters", "or_filters"]) if (key in out) out[key] = translateFilters(out[key], doctype, m);
  return out;
}

// الرد: item_code ← الكود الجديد، وname كمان لو الطلب على Item - the response: item_code → the new code, name too on Item
export function translateResponse<T>(path: string, url: URL, body: Record<string, unknown> | null, response: T, m: ItemMaps): T {
  const onItem = doctypeOf(path, url, body) === "Item";
  return mapItemCodes(response, m.toCanon, onItem, responseKeys(url, body)) as T;
}

export const hasItemCode = (s: string) => s.includes("item_code") || /\/api\/resource\/Item\//.test(s);
