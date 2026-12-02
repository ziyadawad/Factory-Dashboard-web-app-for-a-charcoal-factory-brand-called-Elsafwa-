// 📜 سجل المراجعة + نقل علامات "✓ تمام" القديمة (قبل ✓ تمام لكل مجموعة) - the review log + migrating the old "✓ تمام" marks
// السيرفر بس (بيقرا العملاء من ERPNext عن طريق customerRows) - server only (reads the customers through customerRows)
import { dashboardConfig } from "@/config/dashboard.config";
import { customerRows } from "./customers";
import { isMisfit, moveRow } from "./customer-insights";
import { customerStore, type DraftEntry, type LogEntry, type SheetItem } from "./customer-store";
import { routeCustomerIds } from "./customer-drafts";
import { MOVE_DIST, MOVE_FACTORY, type CustomerRow } from "./customer-types";

const cfg = dashboardConfig.customers;
const DAY = 86_400_000;
type Store = NonNullable<ReturnType<typeof customerStore>>;

export const PROBLEM_AR: Record<string, string> = {
  sheet: "اتملا من الشيت",
  address: "من غير عنوان",
  mobile: "من غير موبايل",
  area: "من غير منطقة",
  inactive: "مش نشط",
  conflict: "أكتر من مندوب",
};
const FIELD_AR: Record<string, string> = { name: "الاسم", mobile: "الموبايل", area: "المنطقة", address: "العنوان", governorate: "المحافظة", segment: "النوع", rep: "المندوب" };
export const repLabelAr = (rep: string) =>
  rep === MOVE_FACTORY ? "عملاء المصنع" : rep === MOVE_DIST ? "موزع" : cfg.routes.find((r) => r.repId === rep)?.name ?? rep;
export const fieldsText = (fields: Record<string, unknown>) =>
  Object.entries(fields)
    .map(([k, v]) => (k === "rep" ? `${FIELD_AR.rep} ← ${v ? repLabelAr(String(v)) : "زي ما كان"}` : `${FIELD_AR[k] ?? k}: ${v === "" ? "اتشال" : String(v)}`))
    .join(" · ");

// العملاء زي ما الصفحة شايفاهم: + النقل (مسودة rep مش من الشيت) - customers as the page sees them: + moves
async function liveRows(drafts: DraftEntry[]) {
  const { rows } = await customerRows();
  const moveTo = new Map(drafts.filter((d) => d.fields.rep && !d.sheet?.includes("rep")).map((d) => [d.id, d.fields.rep!]));
  return new Map(rows.map((r) => [r.id, moveTo.has(r.id) ? moveRow(r, moveTo.get(r.id)!) : r]));
}
// الخط اللي العميل بيتسجل عليه في السجل - the route a log line is filed under
export async function routesOf(ids: string[]): Promise<Map<string, string>> {
  const store = customerStore();
  const drafts = store ? await store.drafts() : [];
  const rows = await liveRows(drafts);
  return new Map(ids.map((id) => [id, rows.get(id)?.repId ?? (rows.get(id)?.reps[0] ?? "")]));
}

// سطر في السجل لكل عميل (الخط بيتحسب لوحده لو مش متبعت) - a log line per customer (the route is found when not given)
export async function logAction(store: Store, ids: string[], action: string, detail: string, by: string, route?: string) {
  try {
    const routes = route === undefined ? await routesOf(ids) : null;
    await store.log(ids.map((id) => ({ route: route ?? routes?.get(id) ?? "", customerId: id, action, detail, by })));
  } catch (error) {
    // السجل عمره ما يوقّف الحفظ - the log never blocks a save
    console.error("[customers] review log failed:", error instanceof Error ? error.message : error);
  }
}

// ===== نقل العلامات القديمة - migrating the old marks =====
// كل عميل كان عليه "✓ تمام" القديم = ✓ تمام لكل مجموعة كانت مفتوحة له وقتها. الحاجات اللي ظهرت بعد كده (قيمة شيت جديدة،
// أو بقى مش نشط بعدها) بتفضل مفتوحة. التعديلات والنقل والسلة زي ما هم
// Every customer with the old "✓ تمام" = ✓ تمام for every group open for him then. Things that appeared later (a new sheet
// value, or he became inactive afterwards) stay open. Edits, moves and the basket are untouched
export async function migrateOldMarks(dry: boolean) {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const [{ basket, reviewed, acks }, drafts, items] = await Promise.all([store.list(), store.drafts(), store.sheetItems()]);
  const rows = await liveRows(drafts);
  const inBasket = new Set(basket.map((b) => b.id));
  const draftOf = new Map(drafts.map((d) => [d.id, d]));
  const acked = new Map<string, Set<string>>();
  for (const a of acks) acked.set(a.id, new Set([...Array.from(acked.get(a.id) ?? []), a.problem]));
  const now = Date.now();

  // مشاكل العميل (وقت معين: elapsed يوم فاتوا) - the customer's problems (at a moment: elapsed days ago)
  const problemsOf = (r: CustomerRow, at: number | null, fills: SheetItem[]) => {
    const out: string[] = [];
    if (!r.address && !r.gps) out.push("address");
    if (!r.mobile) out.push("mobile");
    if (!r.areaKey) out.push("area");
    const elapsed = at === null ? 0 : Math.max(0, Math.floor((now - at) / DAY));
    const days = r.daysSince === null ? null : r.daysSince - elapsed;
    if (days === null || days > cfg.status.activeDays) out.push("inactive");
    if (isMisfit(r) && r.reps.length > 1) out.push("conflict");
    if (at === null ? !!draftOf.get(r.id)?.sheet?.length : fills.some((f) => Date.parse(f.at) <= at)) out.push("sheet");
    return out;
  };
  const fillsOf = (id: string) => items.filter((i) => i.kind === "fill" && i.customerId === id && i.status === "");
  const solvedByEdit = (id: string, k: string) => (k === "address" || k === "mobile" || k === "area") && !!draftOf.get(id)?.fields[k as "mobile"]?.trim();

  const created = new Set<string>(); // ✓ تمام اتعملت هنا (متسجلة في السجل كـ "✓ تمام" قديم) - written here
  let acksWritten = 0;
  let conflictsKept = 0;
  let skippedBasket = 0;
  let notFound = 0;
  const migrated: { id: string; name: string; route: string; at: string }[] = [];
  for (const m of reviewed) {
    if (inBasket.has(m.id)) {
      skippedBasket += 1;
      continue;
    }
    const r = rows.get(m.id);
    if (!r) {
      notFound += 1;
      continue;
    }
    const at = Date.parse(m.at) || now;
    const then = problemsOf(r, at, fillsOf(m.id));
    for (const k of then) {
      if (acked.get(m.id)?.has(k)) continue;
      if (!dry) await store.ackAt(m.id, k, m.by || "✓ تمام قديم", m.at);
      created.add(`${m.id}|${k}`);
      acked.set(m.id, new Set([...Array.from(acked.get(m.id) ?? []), k]));
      acksWritten += 1;
    }
    // "مختلف عن الشيت" اللي كان موجود وقتها = سيب السيستم - sheet conflicts that existed then = keep the system value
    for (const c of items.filter((i) => i.kind === "conflict" && i.customerId === m.id && i.status === "" && Date.parse(i.at) <= at)) {
      if (!dry) await store.setSheetStatus(c.key, "kept", m.by || "✓ تمام قديم");
      c.status = "kept";
      conflictsKept += 1;
    }
    migrated.push({ id: m.id, name: r.name, route: r.repId ?? "", at: m.at });
  }

  // بعد النقل: مين خلص ومين لسه عنده مشكلة جديدة - after migrating: who is done and who still has a new problem
  const stillOpen: { name: string; route: string; problems: string[] }[] = [];
  let nowDone = 0;
  for (const m of migrated) {
    const r = rows.get(m.id)!;
    const open = problemsOf(r, null, []).filter((k) => !acked.get(m.id)?.has(k) && !solvedByEdit(m.id, k));
    if (items.some((i) => i.kind === "conflict" && i.customerId === m.id && i.status === "")) open.push("مختلف عن الشيت");
    if (open.length === 0) nowDone += 1;
    else stillOpen.push({ name: r.name, route: repLabelAr(m.route), problems: open.map((k) => PROBLEM_AR[k] ?? k) });
  }

  // 📜 أول مرة: السجل بيتملا من اللي اتعمل قبل كده (بأوقاته) - the first time: the log is filled from past actions (with their times)
  let backfilled = 0;
  if (!dry && (await store.logCount()) === 0) {
    const routeOf = (id: string) => rows.get(id)?.repId ?? "";
    const past: (Omit<LogEntry, "at"> & { at?: string })[] = [];
    for (const m of reviewed) past.push({ at: m.at, route: routeOf(m.id), customerId: m.id, action: "✓ تمام", detail: "قبل ✓ تمام لكل مجموعة", by: m.by });
    for (const a of await store.list().then((x) => x.acks)) {
      if (created.has(`${a.id}|${a.problem}`)) continue; // اللي اتنقلت فوق اتسجلت خلاص - migrated above, already logged
      past.push({ at: a.at, route: routeOf(a.id), customerId: a.id, action: "✓ تمام", detail: PROBLEM_AR[a.problem] ?? a.problem, by: a.by });
    }
    for (const b of basket) past.push({ at: b.at, route: b.route, customerId: b.id, action: "📦 سلة", detail: b.reason, by: b.by });
    for (const d of drafts) {
      const own = Object.fromEntries(Object.entries(d.fields).filter(([k]) => !d.sheet?.includes(k)));
      if (!Object.keys(own).length) continue;
      past.push({ at: d.at, route: own.rep && own.rep !== MOVE_FACTORY && own.rep !== MOVE_DIST ? String(own.rep) : routeOf(d.id), customerId: d.id, action: own.rep ? "🔀 نقل / ✏️ تعديل" : "✏️ تعديل", detail: fieldsText(own), by: d.by });
    }
    for (const i of items) {
      if (i.kind === "conflict" && i.status && i.customerId)
        past.push({ at: i.at, route: i.route, customerId: i.customerId, action: i.status === "taken" ? "📄 خد الشيت" : "🖥️ سيب السيستم", detail: FIELD_AR[i.field ?? ""] ?? "", by: i.by });
      if (i.kind === "missing" && (i.status === "new" || i.status === "dismissed"))
        past.push({ at: i.at, route: i.route, customerId: "", action: i.status === "new" ? "➕ عميل جديد" : "✓ سيبه (مش لاقيينه)", detail: String(i.data.name ?? ""), by: i.by });
    }
    await store.log(past);
    backfilled = past.length;
  }

  // ملفات الرفع: كل تعديل لازم يبقى في ملف خط (أو في "كل التعديلات") - every edit must be in a route file (or in "all edits")
  const covered = new Set<string>();
  for (const rt of cfg.routes) for (const id of Array.from(await routeCustomerIds(rt.repId, drafts))) covered.add(id);
  const uncovered = drafts.filter((d) => !covered.has(d.id)).map((d) => `${rows.get(d.id)?.name ?? d.id}: ${fieldsText(d.fields)}`);

  return {
    dry,
    oldMarks: reviewed.length,
    skippedBasket,
    notFound,
    migrated: migrated.length,
    acksWritten,
    conflictsKept,
    nowDone,
    stillOpen,
    backfilled,
    drafts: { total: drafts.length, inRouteFiles: drafts.length - uncovered.length, onlyInAllFile: uncovered },
  };
}
