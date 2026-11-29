// بيانات العملاء الناقصة من شيتات مبيعات المناديب (مايو–أكتوبر 2026) → مسودات في "🛠️ مراجعة وتصحيح" لكل خط
// Missing customer data from the reps' sales sheets (May–Oct 2026) → drafts in each route's "🛠️ مراجعة وتصحيح"
//
// التشغيل - run:  npm run customers:import-sheets [-- --dry-run] [-- --dir reports/input/customers-sheets]
//   --dry-run: بيطبع الملخص بس، من غير ما يكتب في قاعدة البيانات - prints the summary only, writes nothing
//   --records-only: بيحدّث "📊 مطابقة الشيت" بس (كل عميل في الشيت ومين هو في ERPNext دلوقتي) من غير ما يلمس المسودات والقرارات
//     refreshes the "📊 مطابقة الشيت" records only (every sheet customer and who he is in ERPNext now), drafts / decisions untouched
//
// - ERPNext قراية بس (Customer / Address / Sales Invoice). مفيش أي كتابة في ERPNext خالص - ERPNext is read-only
// - بيكتب في Postgres بتاعنا (DATABASE_URL في .env.local، زي vercel env pull): مسودات "من الشيت" + "مختلف عن الشيت"
//   + "مش لاقيهم في السيستم". التعديلات اللي انت عملتها بالإيد عمرها ما بتتمسح، واللي شلته مش بيرجع
//   Writes to our Postgres (DATABASE_URL): "from the sheet" drafts + conflicts + not-found. Your own edits are never
//   replaced, and what you removed doesn't come back
// - من غير DATABASE_URL: بيبعت النتيجة لـ POST {DASHBOARD_URL}/api/customers/import-drafts (x-it-secret = IT_AGENT_SECRET
//   في .env.local) والسيرفر بيكتبها. DASHBOARD_URL الافتراضي https://elsafwadashboard.vercel.app
//   Without DATABASE_URL: posts the result to {DASHBOARD_URL}/api/customers/import-drafts (x-it-secret = IT_AGENT_SECRET
//   from .env.local) and the server writes it. DASHBOARD_URL defaults to https://elsafwadashboard.vercel.app
// - بيحط الحاجة الناقصة بس (عمره ما بيغيّر قيمة موجودة في ERPNext): الموبايل، المنطقة، العنوان، المحافظة، والمندوب للي ملوش
//   Fills only what is missing (never changes an ERPNext value): mobile, area, address, governorate, and the rep if none
// - تقرير محلي: reports/customer-sheets-import.json (reports/ مش في git) - a local report (reports/ is not committed)
//
// الشيت: الصف 1 إجماليات (بيتعدّى)، الصف 2 العناوين (الأعمدة بتتقري بالاسم، لأن مكانها بيتغير من شهر لشهر)
// The sheet: row 1 totals (skipped), row 2 headers (columns are found by name: their position moves between months)

import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { dashboardConfig } from "../config/dashboard.config.ts";
import { normalizeArabic } from "../lib/arabic.ts";
import { applySheetImport, basketDatabaseUrl, customerStore, type SheetItem } from "../lib/customer-store.ts";
import { aliasRepId } from "../lib/rep-alias.ts";

const cfg = dashboardConfig.customers;
const sales = dashboardConfig.sales;
const SOURCE = "من الشيت"; // edited_by للمسودات اللي جاية من هنا - edited_by of the drafts made here
const TIMEOUT_MS = 60000;
const DASHBOARD_URL = (process.env.DASHBOARD_URL || "https://elsafwadashboard.vercel.app").trim().replace(/\/+$/, "");
const REMOTE_TIMEOUT_MS = 300000;
const GENERIC_TERRITORY = new Set(["All Territories", "Egypt", "Rest Of The World", "مصر"]);
// المحافظة مش منطقة (زي lib/customer-insights.ts: isGovernorate) - a governorate is not an area (as isGovernorate)
const govKey = (v: string) => normalizeArabic(v).replace(/^محافظه/, "").replace(/^ال/, "");
const GOVS = new Set(cfg_governorates().map(govKey));
function cfg_governorates(): string[] {
  return (dashboardConfig.customers as { governorates?: string[] }).governorates ?? [];
}
const isGovernorate = (v: string) => !!v && GOVS.has(govKey(v));

// ===== أسامي المناديب في الشيت ← id في sales.reps (المصنع = من غير مندوب) - sheet rep names → sales.reps id =====
const FACTORY = "factory";
// "مصطفى الصافوري" (بأي كتابة) = اسلام عوض: lib/rep-alias.ts - the old name of اسلام عوض (any spelling)
const REP_ALIASES: Record<string, string> = {
  "مصنع": FACTORY,
  "المصنع": FACTORY,
};
const repByName = new Map<string, string>();
for (const r of sales.reps) for (const n of [r.name, r.employee ?? ""]) if (n) repByName.set(normalizeArabic(n), r.id);
for (const [n, id] of Object.entries(REP_ALIASES)) repByName.set(normalizeArabic(n), id);
const routeName = (rep: string) => (rep === "" ? "عملاء المصنع / من غير خط" : `${cfg.routes.find((r) => r.repId === rep)?.name ?? rep} (${sales.reps.find((r) => r.id === rep)?.name ?? rep})`);

// ===== أدوات - helpers =====
function args() {
  const a = process.argv.slice(2);
  const value = (flag: string) => {
    const i = a.indexOf(flag);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { dryRun: a.includes("--dry-run"), recordsOnly: a.includes("--records-only"), dir: value("--dir") ?? "reports/input/customers-sheets" };
}
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

// قيمة الخانة كنص (معادلة → نتيجتها، نص منسق → النص) - a cell as text (formula → its result, rich text → the text)
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if ("result" in v) return cellText((v as { result?: ExcelJS.CellValue }).result ?? null);
    if ("richText" in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join("");
    if ("text" in v) return String((v as { text: unknown }).text ?? "");
    return "";
  }
  return String(v);
}
function cellDate(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const t = latin(cellText(v)).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

// موبايل مصري 01xxxxxxxxx (الصفر اللي إكسيل بيشيله بيرجع، و+20 بيتشال). خانة فيها رقمين بتتقسم
// An Egyptian mobile 01xxxxxxxxx (the zero Excel drops is restored, +20 removed). A cell with two numbers is split
const MOBILE = /^01[0125]\d{8}$/;
function mobilesOf(raw: string): { ok: string[]; bad: number } {
  const text = latin(raw).replace(/[\s‎‏]/g, "");
  if (!text) return { ok: [], bad: 0 };
  const parts = text.split(/[/\\,،;|و+-]+|\n/).flatMap((p) => {
    const d = p.replace(/\D/g, "");
    return d.length === 22 ? [d.slice(0, 11), d.slice(11)] : d.length === 20 ? [d.slice(0, 10), d.slice(10)] : [d];
  });
  const ok: string[] = [];
  let bad = 0;
  for (let d of parts) {
    if (!d) continue;
    if (d.startsWith("0020")) d = d.slice(4);
    else if (d.startsWith("20") && d.length === 12) d = d.slice(2);
    if (d.length === 10 && d.startsWith("1")) d = `0${d}`;
    if (MOBILE.test(d)) ok.push(d);
    else bad += 1;
  }
  return { ok, bad };
}
const top = (m: Map<string, number>): string => Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
const bump = (m: Map<string, number>, k: string, n = 1) => k && m.set(k, (m.get(k) ?? 0) + n);
const mergeInto = (a: Map<string, number>, b: Map<string, number>) => b.forEach((n, k) => bump(a, k, n));

// ===== قراية الشيتات - reading the sheets =====
type SheetRecord = {
  key: string;
  nameKey: string;
  names: Map<string, number>;
  mobiles: Map<string, number>;
  reps: Map<string, number>; // id المندوب أو factory أو "?<الاسم>" - rep id, factory, or "?<name>" (unknown)
  repNames: Map<string, number>;
  governorates: Map<string, number>;
  areas: Map<string, number>;
  addresses: Map<string, number>;
  first: string;
  last: string;
  rows: number;
};
const HEADERS = {
  date: "التاريخ",
  name: "اسم العميل",
  mobile: "رقم العميل الجديد",
  status: "الحالة",
  rep: "المندوب",
  governorate: "المحافظة",
  area: "المنطقة",
  address: "العنوان",
} as const;
const SKIP_STATUS = new Set(["غلط", "ملغي", "ملغى", "الغاء", "إلغاء"].map(normalizeArabic));

async function readSheets(dir: string) {
  const files = fs.readdirSync(dir).filter((f) => /\.xlsx$/i.test(f) && !f.startsWith("~$")).sort();
  if (files.length === 0) throw new Error(`مفيش ملفات .xlsx في ${dir}`);
  const records = new Map<string, SheetRecord>();
  const stats = { files: files.length, rows: 0, skippedStatus: 0, noName: 0, badMobiles: 0, carried: 0, unknownReps: new Map<string, number>() };
  for (const file of files) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(dir, file));
    const ws = wb.worksheets[0];
    const header = ws.getRow(2).values as ExcelJS.CellValue[];
    const col: Partial<Record<keyof typeof HEADERS, number>> = {};
    header.forEach((v, i) => {
      const h = normalizeArabic(cellText(v));
      for (const [k, label] of Object.entries(HEADERS) as [keyof typeof HEADERS, string][]) if (h === normalizeArabic(label) && col[k] === undefined) col[k] = i;
    });
    for (const k of ["date", "name", "rep"] as const) if (col[k] === undefined) throw new Error(`${file}: مفيش عمود "${HEADERS[k]}" في الصف 2`);
    // الموبايل بييجي في أول صف للعميل في اليوم بس: بيتنقل للصفوف اللي بعده (نفس العميل ونفس اليوم)
    // The mobile is only on the customer's first row of the day: carried to the following rows (same customer, same day)
    const dayMobile = new Map<string, string>();
    let fileRows = 0;
    ws.eachRow((row, n) => {
      if (n < 3) return;
      const v = row.values as ExcelJS.CellValue[];
      const get = (k: keyof typeof HEADERS) => (col[k] === undefined ? "" : clean(cellText(v[col[k]!])));
      const name = get("name");
      if (!name) return void (get("rep") || get("mobile") ? (stats.noName += 1) : 0);
      const status = normalizeArabic(get("status"));
      if (status && SKIP_STATUS.has(status)) return void (stats.skippedStatus += 1);
      const date = cellDate(v[col.date!]);
      const nameKey = normalizeArabic(name);
      if (!nameKey) return;
      fileRows += 1;
      const dayKey = `${nameKey}|${date ?? ""}`;
      let mobileRaw = get("mobile");
      if (mobileRaw) dayMobile.set(dayKey, mobileRaw);
      else if (dayMobile.has(dayKey)) {
        mobileRaw = dayMobile.get(dayKey)!;
        stats.carried += 1;
      }
      const { ok: mobiles, bad } = mobilesOf(mobileRaw);
      if (get("mobile")) stats.badMobiles += bad;
      const repName = get("rep");
      const repKey = repName ? aliasRepId(repName) ?? repByName.get(normalizeArabic(repName)) ?? `?${repName}` : "";
      if (repKey.startsWith("?")) bump(stats.unknownReps, repName);
      const area = get("area");
      const key = `${nameKey}|${repKey}|${normalizeArabic(area)}`;
      const rec =
        records.get(key) ??
        ({
          key, nameKey, names: new Map(), mobiles: new Map(), reps: new Map(), repNames: new Map(), governorates: new Map(), areas: new Map(),
          addresses: new Map(), first: "", last: "", rows: 0,
        } as SheetRecord);
      bump(rec.names, name);
      for (const m of mobiles) bump(rec.mobiles, m);
      bump(rec.reps, repKey);
      bump(rec.repNames, repName);
      bump(rec.governorates, get("governorate"));
      bump(rec.areas, area);
      const address = get("address");
      // العنوان اللي هو نفس اسم المنطقة مش بيزوّد معلومة - an address that is just the area name adds nothing
      if (address && normalizeArabic(address) !== normalizeArabic(area)) bump(rec.addresses, address);
      if (date) {
        if (!rec.first || date < rec.first) rec.first = date;
        if (!rec.last || date > rec.last) rec.last = date;
      }
      rec.rows += 1;
      records.set(key, rec);
    });
    stats.rows += fileRows;
    console.log(`  ${file}: ${fileRows} صف`);
  }
  return { records: Array.from(records.values()), stats };
}

// ===== ERPNext (قراية بس) - ERPNext (read-only) =====
function erp() {
  const url = process.env.FACTORY_API_URL;
  const key = process.env.FACTORY_API_KEY;
  const secret = process.env.FACTORY_API_SECRET;
  if (!url || !key || !secret) throw new Error("FACTORY_API_URL / FACTORY_API_KEY / FACTORY_API_SECRET مش موجودين في .env.local");
  return { base: url.replace(/\/+$/, ""), auth: `token ${key}:${secret}` };
}
async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const { base, auth } = erp();
  const res = await fetch(`${base}/api/method/${method}`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ERPNext ${method} ${String(body.doctype ?? "")}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return (JSON.parse(text) as { message: T }).message;
}
const getList = <T>(body: Record<string, unknown>) => call<T[]>("frappe.client.get_list", { limit_page_length: 0, ...body });

type ErpCustomer = {
  id: string;
  name: string;
  nameKey: string;
  mobile: string; // Customer.mobile_no أو تليفون العنوان - Customer.mobile_no or the address phone
  mobiles: Set<string>; // كل الأرقام (العميل + كل عناوينه) - every number (customer + all addresses)
  area: string;
  areaKey: string;
  address: string; // Address Line 1
  governorate: string; // Address → State
  repId: string | null;
};

async function loadErp(pins: Map<string, string>): Promise<{ customers: ErpCustomer[]; namedByName: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const lookback = new Date(Date.now() - cfg.repLookbackDays * 86400000).toISOString().slice(0, 10);
  const child = "`tabSales Invoice Item`";
  const [customers, addresses, lines] = await Promise.all([
    getList<{ name: string; customer_name: string | null; mobile_no: string | null; territory: string | null; customer_primary_address: string | null }>({
      doctype: "Customer",
      filters: [["disabled", "=", 0]],
      fields: ["name", "customer_name", "mobile_no", "territory", "customer_primary_address"],
    }),
    getList<{ name: string; address_line1: string | null; city: string | null; state: string | null; phone: string | null; customer: string }>({
      doctype: "Address",
      fields: ["name", "address_line1", "city", "state", "phone", "`tabDynamic Link`.link_name as customer"],
      filters: [["Dynamic Link", "link_doctype", "=", "Customer"], ["disabled", "=", 0]],
      order_by: "`tabAddress`.is_primary_address desc, `tabAddress`.modified desc",
    }),
    // فاتورة × مخزن (عربية المندوب) - invoice × warehouse (the rep's van)
    getList<{ name: string; customer: string; posting_date: string; is_return: number; warehouse: string | null }>({
      doctype: "Sales Invoice",
      filters: [["docstatus", "=", 1]],
      fields: ["name", "customer", "posting_date", "is_return", `${child}.warehouse as warehouse`],
      group_by: `name, ${child}.warehouse`,
      order_by: "posting_date asc, name asc",
    }),
  ]);
  // مندوب العميل زي الداشبورد: أكتر واحد فواتير آخر repLookbackDays يوم، وإلا آخر واحد باعله، والتثبيت بيغلب
  // The customer's rep as on the dashboard: most invoices in repLookbackDays, else the last one; pins win
  const vanToRep = new Map(sales.reps.map((r) => [r.warehouse, r.id]));
  const counts = new Map<string, Map<string, number>>();
  const lastRep = new Map<string, string>();
  const seen = new Set<string>();
  for (const l of lines) {
    if (l.is_return || !l.warehouse) continue;
    const rep = vanToRep.get(l.warehouse);
    if (!rep || seen.has(`${l.name}|${rep}`)) continue;
    seen.add(`${l.name}|${rep}`);
    lastRep.set(l.customer, rep);
    if (String(l.posting_date).slice(0, 10) >= lookback && String(l.posting_date).slice(0, 10) <= today) {
      const m = counts.get(l.customer) ?? new Map<string, number>();
      bump(m, rep);
      counts.set(l.customer, m);
    }
  }
  const repIds = new Set(sales.reps.map((r) => r.id));
  const addrByName = new Map(addresses.map((a) => [a.name, a]));
  const addrsOf = new Map<string, typeof addresses>();
  for (const a of addresses) addrsOf.set(a.customer, [...(addrsOf.get(a.customer) ?? []), a]);
  const out = customers.map((c): ErpCustomer => {
    const all = addrsOf.get(c.name) ?? [];
    const a = (c.customer_primary_address && addrByName.get(c.customer_primary_address)) || all[0];
    // المنطقة زي الداشبورد: Territory مش محافظة، وإلا مدينة العنوان مش محافظة - the area as on the dashboard
    const territory = c.territory && !GENERIC_TERRITORY.has(c.territory) && !isGovernorate(c.territory) ? c.territory.trim() : "";
    const city = (a?.city ?? "").trim();
    const area = territory || (city && !isGovernorate(city) && city !== "غير محدد" ? city : "");
    const mobiles = new Set<string>();
    for (const raw of [c.mobile_no ?? "", ...all.map((x) => x.phone ?? "")]) for (const m of mobilesOf(raw).ok) mobiles.add(m);
    const override = cfg.repOverrides[c.name] ?? pins.get(c.name);
    const ranked = Array.from(counts.get(c.name)?.entries() ?? []).sort((x, y) => y[1] - x[1]);
    const name = (c.customer_name || c.name).trim();
    return {
      id: c.name,
      name,
      nameKey: normalizeArabic(name),
      mobile: (c.mobile_no || a?.phone || "").trim(),
      mobiles,
      area,
      areaKey: normalizeArabic(area),
      address: (a?.address_line1 ?? "").trim(),
      governorate: (a?.state ?? "").trim(),
      repId: override && repIds.has(override) ? override : ranked[0]?.[0] ?? lastRep.get(c.name) ?? null,
    };
  });
  // Selling Settings مقفولة على يوزر الـ API: نسبة العملاء اللي الـ ID بتاعهم = اسمهم بتقول التسمية
  // Selling Settings is not readable by the API user: the share of customers whose ID = name tells the naming
  const byName = customers.filter((c) => c.name === (c.customer_name ?? "").trim()).length;
  return { customers: out, namedByName: customers.length ? byName / customers.length : 0 };
}

// ===== المطابقة - matching =====
// العميل = الاسم + المنطقة (والموبايل لو موجود). "ماركت المدينة — العبور" و"ماركت المدينة — الوراق" اتنين مختلفين.
// 1) الموبايل بيغلب دايمًا (لو كذا عميل بنفس الرقم: اللي اسمه زيه، وإلا اللي منطقته زيه، وإلا الأول)
// 2) نفس الاسم + نفس المنطقة (أو "<الاسم> - <المنطقة>" اللي اتعمل قبل كده)
// 3) نفس الاسم وERPNext ملوش منطقة ومفيش غيره ومفيش تعارض في المندوب = هو (منطقته ناقصة بس)
// غير كده = عميل جديد (نفس الاسم في منطقة تانية = محل تاني)
// A customer = name + area (+ mobile when present). 1) the mobile always wins; 2) the same name + the same area (or an
// earlier "<name> - <area>"); 3) the same name, ERPNext has no area, no other candidate and no rep clash = him.
// Otherwise a new customer (the same name in another area = another shop)
type Match =
  | { kind: "matched"; id: string; how: "mobile" | "mobile+name" | "name+area" | "name" }
  | { kind: "ambiguous"; candidates: string[] }
  | { kind: "notFound"; candidates: string[] };

const sameArea = (a: string, b: string) => {
  const x = normalizeArabic(a);
  const y = normalizeArabic(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};

function matcher(customers: ErpCustomer[]) {
  const byMobile = new Map<string, Set<string>>();
  const byName = new Map<string, string[]>();
  const byId = new Map(customers.map((c) => [c.id, c]));
  for (const c of customers) {
    for (const m of Array.from(c.mobiles)) byMobile.set(m, (byMobile.get(m) ?? new Set()).add(c.id));
    if (c.nameKey) byName.set(c.nameKey, [...(byName.get(c.nameKey) ?? []), c.id]);
    // "<الاسم> - <المنطقة>": بيتعد كمان على الاسم الأصلي - also indexed under the base name
    const m = /^(.*\S)\s+-\s+(\S.*)$/.exec(c.name);
    if (m && !/^\d+$/.test(m[2])) {
      const base = normalizeArabic(m[1]);
      if (base && base !== c.nameKey) byName.set(base, [...(byName.get(base) ?? []), c.id]);
    }
  }
  const areaOf = (c: ErpCustomer) => {
    const m = /^(.*\S)\s+-\s+(\S.*)$/.exec(c.name);
    return c.area || (m && !/^\d+$/.test(m[2]) ? m[2] : "");
  };
  return (rec: SheetRecord): Match => {
    const sheetRep = top(new Map(Array.from(rec.reps.entries()).filter(([k]) => k && k !== FACTORY && !k.startsWith("?"))));
    const sheetArea = top(rec.areas);
    const nameHits = byName.get(rec.nameKey) ?? [];
    // 1) الموبايل - the mobile
    const mobileHits = new Set<string>();
    for (const m of Array.from(rec.mobiles.keys())) for (const id of Array.from(byMobile.get(m) ?? [])) mobileHits.add(id);
    if (mobileHits.size === 1) return { kind: "matched", id: Array.from(mobileHits)[0], how: "mobile" };
    if (mobileHits.size > 1) {
      const hits = Array.from(mobileHits);
      const named = hits.filter((id) => nameHits.includes(id));
      const placed = (named.length ? named : hits).filter((id) => sameArea(areaOf(byId.get(id)!), sheetArea));
      return { kind: "matched", id: placed[0] ?? named[0] ?? hits[0], how: "mobile+name" };
    }
    if (nameHits.length === 0) return { kind: "notFound", candidates: [] };
    // 2) نفس الاسم + نفس المنطقة - the same name + the same area
    const sameAreaHits = nameHits.filter((id) => sameArea(areaOf(byId.get(id)!), sheetArea));
    if (sameAreaHits.length >= 1) return { kind: "matched", id: sameAreaHits[0], how: "name+area" };
    // 3) نفس الاسم وERPNext ملوش منطقة (أو الشيت ملوش) ومفيش غيره - the same name with no area to compare, and no one else
    if (nameHits.length === 1) {
      const c = byId.get(nameHits[0])!;
      const noArea = !areaOf(c) || !sheetArea;
      const repClash = !!sheetRep && !!c.repId && c.repId !== sheetRep;
      if (noArea && !repClash) return { kind: "matched", id: c.id, how: "name" };
    }
    // نفس الاسم في منطقة تانية = محل تاني - the same name in another area = another shop
    return { kind: "notFound", candidates: nameHits };
  };
}

// ===== الحقول - the fields =====
type Field = "mobile" | "area" | "address" | "governorate" | "rep";
const FIELDS: Field[] = ["mobile", "area", "address", "governorate", "rep"];
const FIELD_AR: Record<Field, string> = { mobile: "موبايل", area: "منطقة", address: "عنوان", governorate: "محافظة", rep: "مندوب" };
const sameText = (a: string, b: string) => {
  const x = normalizeArabic(a);
  const y = normalizeArabic(b);
  return x === y || (!!x && !!y && (x.includes(y) || y.includes(x)));
};

// ===== من غير DATABASE_URL: عن طريق الداشبورد - without DATABASE_URL: through the dashboard =====
function remote() {
  const secret = (process.env.IT_AGENT_SECRET ?? "").trim();
  if (!secret) return null;
  const call = async (method: "GET" | "POST", body?: unknown) => {
    const res = await fetch(`${DASHBOARD_URL}/api/customers/import-drafts`, {
      method,
      headers: { "x-it-secret": secret, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {}
    if (!res.ok) throw new Error(`${method} ${DASHBOARD_URL}/api/customers/import-drafts → ${res.status}: ${String(json.error ?? text.slice(0, 200))}`);
    return json;
  };
  return {
    pins: async () => new Map(((await call("GET")).pins ?? []) as [string, string][]),
    apply: async (items: unknown[], fills: unknown[], by: string) => ((await call("POST", { items, fills, by })).written ?? []) as { id: string; keys: string[] }[],
  };
}

async function main() {
  const { dryRun, recordsOnly, dir } = args();
  const dbUrl = basketDatabaseUrl();
  const store = dbUrl ? customerStore() : null;
  const via = store ? null : remote();
  const write = (!!store || !!via) && !dryRun;
  console.log(store ? "قاعدة البيانات: DATABASE_URL" : via ? `قاعدة البيانات: عن طريق ${DASHBOARD_URL}/api/customers/import-drafts` : "قاعدة البيانات: مفيش (DATABASE_URL / IT_AGENT_SECRET)");
  console.log(`شيتات المناديب: ${dir}`);
  const { records, stats } = await readSheets(dir);
  console.log(
    `  ${stats.rows} صف من ${stats.files} ملف → ${records.length} عميل في الشيتات · موبايل اتنقل لـ ${stats.carried} صف · ` +
      `${stats.badMobiles} رقم غلط اتشال · ${stats.skippedStatus} صف "غلط" اتعدّى`
  );
  if (stats.unknownReps.size) console.log(`  مناديب مش في sales.reps (من غير خط): ${Array.from(stats.unknownReps.entries()).map(([n, c]) => `${n} (${c})`).join("، ")}`);

  const pins = store
    ? await store.pins().catch(() => new Map<string, string>())
    : via
      ? await via.pins() // لو فشل يقف هنا (السر غلط مثلا) قبل ERPNext - fails here (e.g. a bad secret) before ERPNext
      : new Map<string, string>();
  console.log("ERPNext (قراية بس)...");
  const { customers, namedByName } = await loadErp(pins);
  const byId = new Map(customers.map((c) => [c.id, c]));
  console.log(`  ${customers.length} عميل شغال · ${Math.round(namedByName * 100)}% منهم الـ ID = الاسم`);

  // ===== المطابقة، والسجلات اللي طلعت نفس العميل بتتجمع - matching; records of the same customer are merged =====
  const match = matcher(customers);
  const merged = new Map<string, SheetRecord>();
  const how = new Map<string, number>();
  const unmatched: { rec: SheetRecord; m: Extract<Match, { kind: "ambiguous" | "notFound" }> }[] = [];
  for (const rec of records) {
    const m = match(rec);
    if (m.kind !== "matched") {
      unmatched.push({ rec, m });
      continue;
    }
    bump(how, m.how);
    const was = merged.get(m.id);
    if (!was) merged.set(m.id, { ...rec, names: new Map(rec.names), mobiles: new Map(rec.mobiles), reps: new Map(rec.reps), repNames: new Map(rec.repNames), governorates: new Map(rec.governorates), areas: new Map(rec.areas), addresses: new Map(rec.addresses) });
    else {
      for (const k of ["names", "mobiles", "reps", "repNames", "governorates", "areas", "addresses"] as const) mergeInto(was[k], rec[k]);
      was.first = [was.first, rec.first].filter(Boolean).sort()[0] ?? "";
      was.last = [was.last, rec.last].filter(Boolean).sort().reverse()[0] ?? "";
      was.rows += rec.rows;
    }
  }
  // ===== 📊 سجلات المطابقة: كل سجل شيت ومين هو في ERPNext (بتتكتب في كل تشغيل) - the coverage records (every run) =====
  const recordRows = records.map((rec) => {
    const m = match(rec);
    const repKey = top(new Map(Array.from(rec.reps.entries()).filter(([k]) => k && k !== FACTORY && !k.startsWith("?"))));
    return {
      key: rec.key,
      route: repKey ?? "",
      customerId: m.kind === "matched" ? m.id : null,
      how: m.kind === "matched" ? m.how : m.kind,
      name: top(rec.names),
      mobiles: Array.from(rec.mobiles.entries()).sort((a, b) => b[1] - a[1]).map(([x]) => x),
      area: top(rec.areas),
      address: top(rec.addresses),
      governorate: top(rec.governorates),
      first: rec.first,
      last: rec.last,
      rows: rec.rows,
    };
  });
  if (store && !dryRun) {
    await store.replaceSheetRecords(recordRows);
    console.log(`📊 مطابقة الشيت: ${recordRows.length} سجل اتحدّث (${recordRows.filter((r) => r.customerId).length} متطابق مع ERPNext)`);
  }
  if (recordsOnly) {
    if (!store) console.log("⚠ --records-only محتاج DATABASE_URL");
    return;
  }

  const ambiguous = unmatched.filter((u) => u.m.kind === "ambiguous").length;
  console.log(
    `\nالمطابقة: ✓ ${merged.size} عميل اتلاقوا (${records.length - unmatched.length} سجل: ${Array.from(how.entries()).map(([k, n]) => `${k} ${n}`).join("، ")}) · ` +
      `⚠ ${ambiguous} أكتر من احتمال · ✗ ${unmatched.length - ambiguous} مش موجودين`
  );

  // ===== الحاجات الناقصة والمختلفة - fills and conflicts =====
  type Fill = { id: string; route: string; fields: Partial<Record<Field, string>> };
  const fills: Fill[] = [];
  const items: Omit<SheetItem, "status" | "by" | "at">[] = [];
  const perRoute = new Map<string, { fill: Record<Field, number>; conflicts: number; missing: number; ambiguous: number; newRep: number }>();
  const routeStats = (r: string) => {
    const s = perRoute.get(r) ?? { fill: { mobile: 0, area: 0, address: 0, governorate: 0, rep: 0 }, conflicts: 0, missing: 0, ambiguous: 0, newRep: 0 };
    perRoute.set(r, s);
    return s;
  };
  // المحافظات اللي في الشيتات (عشان "ERPNext فيه المحافظة بس") - the governorates in the sheets
  const governorates = new Set(records.flatMap((r) => Array.from(r.governorates.keys()).map(normalizeArabic)).filter(Boolean));
  for (const g of ["القاهرة", "الجيزة", "القليوبية", "الشرقية"]) governorates.add(normalizeArabic(g));
  const isGov = (v: string) => governorates.has(normalizeArabic(v));
  for (const [id, rec] of Array.from(merged.entries())) {
    const c = byId.get(id)!;
    const sheetRep = top(new Map(Array.from(rec.reps.entries()).filter(([k]) => k && k !== FACTORY && !k.startsWith("?"))));
    const route = c.repId ?? sheetRep ?? "";
    const sheet: Record<Field, string> = {
      mobile: top(rec.mobiles),
      area: top(rec.areas),
      address: top(rec.addresses),
      governorate: top(rec.governorates),
      rep: c.repId ? "" : sheetRep,
    };
    const erpValue: Record<Field, string> = { mobile: c.mobile, area: c.area, address: c.address, governorate: c.governorate, rep: c.repId ?? "" };
    const f: Fill = { id, route, fields: {} };
    for (const k of FIELDS) {
      const v = sheet[k];
      if (!v) continue;
      if (!erpValue[k]) {
        f.fields[k] = v;
        items.push({ key: `fill:${id}:${k}`, kind: "fill", route, customerId: id, field: k, sheetValue: v, erpValue: "", data: {} });
        continue;
      }
      // مختلف: الموبايل = الرقم اللي في ERPNext مش من أرقام الشيت؛ الباقي = الكتابة مختلفة (مش جزء من بعض)
      // Different: mobile = the ERPNext number is none of the sheet's; the rest = a different text (neither contains the other)
      const differs =
        k === "mobile" ? !Array.from(c.mobiles).some((m) => rec.mobiles.has(m)) && rec.mobiles.size > 0 : k === "rep" ? false : !sameText(erpValue[k], v);
      if (differs) {
        // تلميح: ليه غالبًا الشيت أحسن - a hint: why the sheet is probably better
        const hint =
          k === "mobile" && mobilesOf(erpValue[k]).ok.length === 0
            ? "رقم ERPNext مش 11 رقم"
            : k === "area" && isGov(erpValue[k])
              ? "ERPNext فيه المحافظة بس"
              : k === "address" && (isGov(erpValue[k]) || sameText(erpValue[k], c.area) || sameText(erpValue[k], sheet.area))
                ? "عنوان ERPNext اسم مكان بس"
                : "";
        items.push({ key: `conflict:${id}:${k}`, kind: "conflict", route, customerId: id, field: k, sheetValue: v, erpValue: erpValue[k], data: { name: c.name, hint } });
        routeStats(route).conflicts += 1;
      }
    }
    if (Object.keys(f.fields).length) fills.push(f);
  }
  for (const { rec, m } of unmatched) {
    const repKey = top(rec.reps);
    const route = repKey && repKey !== FACTORY && !repKey.startsWith("?") ? repKey : "";
    const s = routeStats(route);
    if (m.kind === "ambiguous") s.ambiguous += 1;
    else s.missing += 1;
    items.push({
      key: `missing:${rec.key}`,
      kind: "missing",
      route,
      customerId: null,
      field: null,
      sheetValue: top(rec.names),
      erpValue: "",
      data: {
        name: top(rec.names),
        mobiles: Array.from(rec.mobiles.entries()).sort((a, b) => b[1] - a[1]).map(([x]) => x),
        area: top(rec.areas),
        address: top(rec.addresses),
        governorate: top(rec.governorates),
        // اسم المندوب زي الداشبورد (مش زي الشيت: "مصطفى الصافوري" = اسلام عوض) - the rep name as in the dashboard
        rep: sales.reps.find((r) => r.id === repKey)?.name ?? (repKey === FACTORY ? "المصنع" : top(rec.repNames)),
        first: rec.first,
        last: rec.last,
        rows: rec.rows,
        reason: m.kind,
        candidates: m.candidates.slice(0, 6).map((id) => ({ id, name: byId.get(id)?.name ?? id })),
      },
    });
  }

  // ===== الكتابة في Postgres بتاعنا (مش ERPNext) - writing to our Postgres (not ERPNext) =====
  let written = 0;
  if (write) {
    const payload = fills.map((f) => ({ id: f.id, fields: f.fields }));
    const done = store ? await applySheetImport(store, items, payload, SOURCE) : await via!.apply(items, payload, SOURCE);
    const routeOf = new Map(fills.map((f) => [f.id, f.route]));
    for (const { id, keys } of done) {
      written += keys.length;
      for (const k of keys) {
        const s = routeStats(routeOf.get(id) ?? "");
        s.fill[k as Field] += 1;
        if (k === "rep") s.newRep += 1;
      }
    }
  } else {
    for (const f of fills) for (const k of Object.keys(f.fields) as Field[]) routeStats(f.route).fill[k] += 1;
  }

  // ===== الملخص لكل خط - the summary per route =====
  console.log(`\n${write ? "اتكتب" : "هيتكتب (من غير كتابة"}${write ? "" : dryRun ? ": --dry-run)" : ": DATABASE_URL أو IT_AGENT_SECRET مش موجودين في .env.local)"}`);
  const order = [...cfg.routes.map((r) => r.repId), ""].filter((r) => perRoute.has(r));
  for (const r of order) {
    const s = perRoute.get(r)!;
    const filled = FIELDS.map((k) => `${FIELD_AR[k]} ${s.fill[k]}`).join(" · ");
    console.log(`  ${routeName(r)}: اتملا ${filled} | ⚠ مختلف ${s.conflicts} | 🔎 مش لاقيهم ${s.missing} + أكتر من احتمال ${s.ambiguous}`);
  }
  const totalFill = FIELDS.map((k) => `${FIELD_AR[k]} ${order.reduce((t, r) => t + perRoute.get(r)!.fill[k], 0)}`).join(" · ");
  console.log(`  الإجمالي: ${totalFill} | مختلف ${items.filter((i) => i.kind === "conflict").length} | مش لاقيهم ${unmatched.length}`);
  if (write) console.log(`\n✓ ${written} حقل اتحط مسودة "${SOURCE}" — افتح "🛠️ مراجعة وتصحيح" في كل خط`);
  if (namedByName < 0.9 && items.some((i) => i.kind === "missing"))
    console.log(`⚠ ${Math.round(namedByName * 100)}% بس من العملاء الـ ID = الاسم: "عميل جديد" محتاج ID = الاسم عشان العنوان يتربط (Selling Settings → Customer Naming By)`);

  // تقرير محلي (reports/ مش في git) - a local report (reports/ is not committed)
  const out = path.join("reports", "customer-sheets-import.json");
  fs.mkdirSync("reports", { recursive: true });
  fs.writeFileSync(
    out,
    JSON.stringify({ at: new Date().toISOString(), written: write, stats: { ...stats, unknownReps: Object.fromEntries(stats.unknownReps) }, fills, items }, null, 1)
  );
  console.log(`التقرير: ${out}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
