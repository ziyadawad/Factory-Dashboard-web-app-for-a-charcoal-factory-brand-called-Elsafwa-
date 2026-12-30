// ➕ مندوب جديد + 🗺️ مناطق المناديب (الأدمن بس، من «المستخدمين»). المندوب بيتحفظ عندنا وبيشتغل بعد الـ Redeploy (config/extra-reps.ts)
// A new rep + the reps' areas (admin only, from the users tab). The rep is saved with us and goes live after the redeploy
import { randomBytes } from "node:crypto";
import { dashboardConfig } from "@/config/dashboard.config";
import { EXTRA_REPS, type ExtraRep } from "@/config/extra-reps";
import { normalizeArabic } from "./arabic";
import { patchControl, readControl, saveControl } from "./control-store";
import { customerStore } from "./customer-store";
import { salesPersonsOf, syncCustomers } from "./customer-sync";
import { routeRepOf } from "./customer-moves";
import { customerRows } from "./customers";
import { erpCreateVan, erpPost } from "./erp";
import { arabicErpError } from "./erp-amend-safe";
import { imageOf } from "./photo-image";
import { FACTORY, repById, warehousesOf } from "./rep-auth";
import { forgetRoutes, RepError } from "./rep-sales";
import type { AreaRow, AreasPayload, NewRepOptions, SavedRep } from "./rep-admin-types";

const app = dashboardConfig.sales.repApp;
const KEY = "extra_reps";
const COLORS = ["#EF4444", "#14B8A6", "#EAB308", "#EC4899", "#6366F1", "#84CC16"];
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[<>`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = async <T>(doctype: string, filters: unknown[], fields: string[]) => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0, order_by: "name asc" })).message ?? [];
const saved = async () => (await readControl<ExtraRep[]>(KEY)) ?? [];
const lineOf = (id: string) => dashboardConfig.customers.routes.find((r) => r.repId === id)?.name ?? "";
const usedLines = () => dashboardConfig.customers.routes.map((r) => Number(/\d+/.exec(r.name)?.[0] ?? 0));
const live = (id: string) => EXTRA_REPS.some((r) => r.id === id);
const toSaved = (r: ExtraRep): SavedRep => ({ id: r.id, name: r.name, van: r.van, line: r.line, live: live(r.id) });

export async function newRepOptions(): Promise<NewRepOptions> {
  const [extra, warehouses, modes, employees] = await Promise.all([
    saved(),
    list<{ name: string }>("Warehouse", [["is_group", "=", 0], ["disabled", "=", 0], ["company", "=", app.company]], ["name"]),
    list<{ name: string }>("Mode of Payment", [["enabled", "=", 1]], ["name"]),
    list<{ name: string; employee_name: string }>("Employee", [["status", "=", "Active"]], ["name", "employee_name"]).catch(() => []),
  ]);
  const reps = dashboardConfig.sales.reps;
  const all = [...reps, ...extra];
  const taken = new Set([...all.map((r) => r.warehouse), ...warehousesOf(FACTORY)]);
  const boxes = new Set(all.map((r) => r.modeOfPayment ?? ""));
  const van = (n: string) => /سوزوك|عربي|سيار|van/i.test(n);
  return {
    // العربيات الفاضية الأول - free vans first
    warehouses: warehouses.map((w) => w.name).filter((n) => !taken.has(n)).sort((a, b) => Number(van(b)) - Number(van(a))),
    boxes: modes.map((m) => m.name).filter((n) => /خزن/.test(n) && !boxes.has(n) && n !== app.modeOfPayment),
    employees: employees.filter((e) => !reps.some((r) => r.employee === e.name)).map((e) => ({ id: e.name, name: e.employee_name })),
    nextLine: Math.max(0, ...usedLines(), ...extra.map((r) => r.line)) + 1,
    ids: [...reps.map((r) => r.id), FACTORY.id, ...extra.map((r) => r.id)],
    pending: extra.filter((r) => !live(r.id)).map(toSaved),
  };
}

export async function addRep(raw: Record<string, unknown>, by: string): Promise<{ rep: SavedRep; notes: string[] }> {
  const [id, name, employee, box, phone, job] = [clean(raw.id, 20).toLowerCase(), clean(raw.name, 60), clean(raw.employee, 140), clean(raw.box, 120), clean(raw.phone, 11), clean(raw.job, 40)];
  const line = Number(raw.line);
  const image = raw.photo ? imageOf(raw.photo) : null;
  const options = await newRepOptions();
  if (name.length < 3) throw new RepError("اكتب اسم المندوب");
  if (!/^[a-z][a-z0-9]{2,19}$/.test(id)) throw new RepError("مفتاح الدخول: حروف إنجليزي صغيرة وأرقام (3 على الأقل)");
  if (options.ids.includes(id)) throw new RepError(`المفتاح «${id}» متاخد — اختار غيره`);
  if (phone && !/^01\d{9}$/.test(phone)) throw new RepError("الموبايل 11 رقم ويبدأ بـ 01");
  const extra = await saved();
  if (!Number.isInteger(line) || line < 1 || line > 99) throw new RepError("رقم الخط غلط");
  if ([...usedLines(), ...extra.map((r) => r.line)].includes(line)) throw new RepError(`خط ${line} بتاع مندوب تاني`);
  if (raw.photo && !image) throw new RepError("الصورة مش مظبوطة أو كبيرة");
  if (box && !options.boxes.includes(box)) throw new RepError("الخزنة دي مش متاحة");
  if (employee && !options.employees.some((e) => e.id === employee)) throw new RepError("الموظف ده مش موجود");
  // 🚚 عربية موجودة، أو مخزن جديد في ERPNext (لو رفض: الخطوات بالإيد) - an existing van, or a new ERPNext warehouse (refused = the steps by hand)
  const fresh = clean(raw.newVan, 60);
  let warehouse = clean(raw.warehouse, 120);
  if (fresh) {
    const title = /^مخزن /.test(fresh) ? fresh : `مخزن ${fresh}`;
    warehouse = await erpCreateVan(title, dashboardConfig.sales.reps[0].warehouse).catch((e) => {
      throw new RepError(`ERPNext رفض يعمل المخزن (${arabicErpError(e)}). اعمله بإيدك: ERPNext ← Warehouse ← New، الاسم «${title}»، والـ Parent زي «${dashboardConfig.sales.reps[0].warehouse}»، وبعدين اختاره من القايمة`, 502);
    });
  } else if (!options.warehouses.includes(warehouse)) throw new RepError("اختار مخزن العربية");
  const van = warehouse.replace(/^مخزن\s+/, "").replace(/\s+-\s+[A-Z]+$/, "");
  const rep: ExtraRep = { id, name, van, warehouse, employee, modeOfPayment: box, line, color: COLORS[extra.length % COLORS.length] };
  await saveControl(KEY, [...extra, rep], by);
  if (image) await saveControl(`photo:rep:${id}`, image, by);
  await patchControl(`user:rep:${id}`, { phone: phone || null, job: job || null, photo: image ? randomBytes(4).toString("hex") : null }, by);
  const person = (await list<{ name: string }>("Sales Person", [["enabled", "=", 1], ["is_group", "=", 0]], ["name"]).catch(() => [])).some((p) => [name, employee].some((n) => n && normalizeArabic(p.name) === normalizeArabic(n)));
  const notes = [
    ...(box ? [] : [`الخزنة: ERPNext ← اعمل حساب «خزنة ${name}» جوه «1100 - النقدية»، وبعده Mode of Payment بنفس الاسم على الحساب ده. لحد ما تتعمل، مش هيقدر يسجل نقدي`]),
    ...(person ? [] : [`Sales Person: اعمل «${name}» في ERPNext عشان العملاء يتسجلوا عليه`]),
  ];
  return { rep: toSaved(rep), notes };
}
// 🗑️ قبل ما يشتغل بس (لسه مفيش redeploy). بعد كده: «وقف الحساب» - only before going live; later: stop the account
export async function dropRep(id: string, by: string): Promise<SavedRep> {
  const extra = await saved();
  const rep = extra.find((r) => r.id === id);
  if (!rep) throw new RepError("المندوب ده مش موجود", 404);
  if (live(id)) throw new RepError("المندوب شغال خلاص — وقّف حسابه من الكارت بتاعه", 409);
  await saveControl(KEY, extra.filter((r) => r.id !== id), by);
  await saveControl(`photo:rep:${id}`, null, by);
  await saveControl(`user:rep:${id}`, null, by);
  return toSaved(rep);
}

// ===== 🗺️ المناطق - areas =====
export async function repAreas(): Promise<AreasPayload> {
  const { rows } = await customerRows();
  const by = new Map<string, AreaRow>();
  for (const r of rows) {
    const repId = routeRepOf(r);
    if (!repId) continue;
    const k = `${repId}|${r.areaKey}`;
    const a = by.get(k) ?? { key: r.areaKey, area: r.area && r.areaKey ? r.area : "من غير منطقة", repId, debt: 0, debtors: 0, ids: [] };
    a.ids.push(r.id);
    a.debt += r.debt;
    if (r.debt > 0.5) a.debtors++;
    by.set(k, a);
  }
  const colors = dashboardConfig.customers.repColors as Record<string, string>;
  return {
    reps: dashboardConfig.sales.reps.map((r) => ({ id: r.id, name: r.name, line: lineOf(r.id), color: colors[r.id] ?? "#FF7A00" })),
    areas: Array.from(by.values(), (a) => ({ ...a, debt: Math.round(a.debt) })).sort((a, b) => b.ids.length - a.ids.length),
  };
}
const repOr404 = (id: string) => {
  const rep = dashboardConfig.sales.reps.find((r) => r.id === id);
  if (!rep || !repById(id)) throw new RepError("المندوب ده مش موجود", 404);
  return rep;
};
// الأول: المنطقة نفسها بقت بتاعته (العملاء الجدد فيها بيروحوا له)، والـ Sales Person لازم يكون موجود - first the area itself becomes theirs (new customers go there)
export async function assignAreas(from: string, to: string, keys: string[], by: string): Promise<{ count: number; debt: number; summary: string }> {
  const [a, b] = [repOr404(from), repOr404(to)];
  if (a.id === b.id) throw new RepError("اختار مندوب تاني");
  const rows = (await repAreas()).areas.filter((x) => x.repId === from && keys.includes(x.key));
  if (!rows.length) throw new RepError("اختار المناطق الأول");
  if (!(await salesPersonsOf()).get(to)) throw new RepError(`مفيش Sales Person باسم «${b.name}» في ERPNext — اعمله الأول عشان العملاء يتسجلوا عليه`, 409);
  const named = rows.filter((x) => x.key);
  if (named.length) await patchControl("area_routes", Object.fromEntries(named.map((x) => [x.key, to])), by);
  const [count, debt] = [rows.reduce((s, x) => s + x.ids.length, 0), rows.reduce((s, x) => s + x.debt, 0)];
  return { count, debt, summary: `🗺️ نقل مناطق من ${a.name} لـ ${b.name}: ${rows.map((x) => x.area).join("، ")} — ${count} عميل — مديونية ${debt.toLocaleString("en-US")} ج.م` };
}
// بعدها العملاء، شوية شوية وواحد ورا التاني (ERPNext بيقفل لو كتير مع بعض) - then the customers, a few at a time, one by one (ERPNext locks otherwise)
export const MOVE_CHUNK = 5;
export async function moveCustomers(from: string, to: string, raw: unknown, by: string): Promise<{ moved: number; errors: string[] }> {
  const [a, b] = [repOr404(from), repOr404(to)];
  const store = customerStore();
  if (!store) throw new RepError("قاعدة البيانات مش متوصلة", 503);
  const want = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(0, MOVE_CHUNK) : []);
  const ids = (await customerRows()).rows.filter((r) => want.has(r.id) && routeRepOf(r) === from).map((r) => r.id);
  if (!ids.length) return { moved: 0, errors: [] }; // اتنقلوا خلاص - already moved
  await store.log(ids.flatMap((id) => [from, to].map((route) => ({ route, customerId: id, action: "🔀 نقل", detail: `من ${a.name} لـ ${b.name} (مع المنطقة)`, by }))));
  for (const id of ids) await store.setDraft(id, { rep: to }, by);
  const run = await syncCustomers({ ids, by, limit: MOVE_CHUNK, concurrency: 1 });
  forgetRoutes();
  const errors = run.results.filter((r) => r.errors.length).map((r) => `${r.name}: ${r.errors.join(" · ")}`);
  return { moved: ids.length - errors.length, errors };
}
