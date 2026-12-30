import type { DayReport } from "./day-report-types";
// 📑 تقارير جاهزة: شكل اللقطة (أرقام بس) اللي بتتحفظ لكل يوم، والحساب اللي فوقها (إجماليات / نسب) مع تعديلات الأدمن.
// كل خانة ليها id بالمسار ("r1.karim.packets")، فالورقة والإكسيل والفحص والتعديل بيقروا نفس الرقم. من غير أي استيراد من السيرفر
// Ready reports: the per-day snapshot (numbers only) and the totals / percentages on top of it with the admin's overrides.
// Every cell has a path id ("r1.karim.packets"), so the paper, Excel, checks and overrides read the same number. No server imports
export type ReportId = "r1" | "r2" | "r3" | "r4" | "r5";
export interface ReportDef {
  id: ReportId;
  icon: string;
  title: string; // في اللستة - in the list
  file: string; // اسم الملف - the file name
  landscape: boolean;
  sections: { id: string; title: string }[]; // اللي ممكن يستخبى لوحده - parts that can be hidden
}
// ➕ تقرير جديد = سطر هنا + شكله في ready-papers.tsx - a new report = a line here + its paper in ready-papers.tsx
export const REPORTS: ReportDef[] = [
  { id: "r1", icon: "🧾", title: "يومي مبيعات المناديب", file: "يومي-مناديب", landscape: false, sections: [{ id: "r1.charts", title: "الرسومات" }, { id: "r1.summary", title: "البيان التفصيلي" }] },
  { id: "r2", icon: "🚛", title: "يومي مبيعات الموزعين", file: "يومي-موزعين", landscape: false, sections: [{ id: "r2.charts", title: "الرسومات" }, { id: "r2.summary", title: "البيان التفصيلي" }] },
  { id: "r3", icon: "📒", title: "مديونية المناديب", file: "مديونية-المناديب", landscape: true, sections: [{ id: "r3.chart", title: "الرسمة" }] },
  { id: "r4", icon: "📕", title: "مديونية الموزعين", file: "مديونية-الموزعين", landscape: true, sections: [{ id: "r4.last", title: "آخر دفعة" }, { id: "r4.chart", title: "الرسمة" }] },
  { id: "r5", icon: "📊", title: "تفاصيل المبيعات (الشهر)", file: "تفاصيل-المبيعات", landscape: true, sections: [{ id: "r5.reps", title: "المناديب" }, { id: "r5.dists", title: "الموزعين" }, { id: "r5.bands", title: "الملخص" }, { id: "r5.split", title: "طرق الدفع" }] },
];

export interface DayRowData {
  packets: number; // من غير الأكياس - without the 3 kg bags
  value: number;
  paid: number; // على فواتير اليوم نفسه (من غير تحصيلات) - on the day's own invoices (no collections)
  credit: number;
  sacks: number; // أكياس 3 كيلو - 3 kg bags
}
export interface Named {
  key: string;
  name: string;
}
export interface ReadyCheck {
  report: ReportId;
  title: string;
  a: number;
  b: number;
  aLabel: string;
  bLabel: string;
  unit: string;
  note?: string;
  href?: string | null;
}
export interface ReadySnapshot {
  v: 1;
  day: string;
  generatedAt: string;
  by: string;
  names: { reps: Named[]; r2: Named[]; r4: Named[]; r5: Named[] };
  r1?: Record<string, DayRowData>;
  r2?: Record<string, DayRowData>;
  r3?: { months: string[]; rows: Record<string, { old: number; m: Record<string, number> }> };
  r4?: { months: string[]; rows: Record<string, { old: number; m: Record<string, number>; lastDate: string | null; lastAmount: number | null }> };
  r5?: {
    reps: Record<string, { dPackets: number; cPackets: number; wholesale: number; retail: number; dVisits: number; cVisits: number; dPressed: number; cPressed: number; sacks: number }>;
    dists: Record<string, { dVisits: number; cVisits: number; dPackets: number; cPackets: number; dPressed: number; cPressed: number; sacks: number }>;
    days: number;
    sacksValue: number;
    valueReps: number;
    valueDists: number;
    split: { cash: number; vodafone: number; debt: number; instapay: number; other: number };
    wholesaleMin: number;
  };
  coal?: { day: { count: number; value: number }; month: { count: number; value: number } }; // 🛍️ شكاير الفحم من المصنع (لوحدها، مش في إجمالي الباكت) - the factory's charcoal sacks (apart from the packets)
  sources?: DayReport["sources"]; // 🏪🏭 بيع المصنع في اليوم: قطاعي / رئيسي - the factory's day: retail / main
  checks: ReadyCheck[]; // الفروقات بس - differences only
  passed: string[]; // الفحوصات السليمة - the checks that passed
  notes: string[];
}
export interface ReadyOverride {
  cell: string;
  value: number | string;
  original: number | string | null;
  reason: string;
  by: string;
  at: string;
}
export interface ReadyPayload {
  snapshot: ReadySnapshot;
  overrides: ReadyOverride[];
  hidden: string[];
  saved: boolean;
  canEdit: boolean;
}
export interface ReadyListPayload {
  days: { day: string; generatedAt: string; by: string; diffs: number; overrides: number }[];
  hidden: string[];
  canEdit: boolean;
  today: string;
  startDay: string;
}

const WEEK = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const weekDay = (day: string) => WEEK[new Date(`${day}T12:00:00Z`).getUTCDay()];
export const dmyDash = (day: string) => `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;
export const monthNo = (month: string) => String(Number(month.slice(5, 7)));

// ===== الخانات - cells =====
export interface Cell {
  id: string;
  v: number;
  text?: string; // خانة كلام (تاريخ) - a text cell (a date)
  over?: ReadyOverride;
}
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function snapshotValue(s: ReadySnapshot, id: string): number | string | null {
  let at: unknown = s;
  for (const k of id.split(".")) at = at && typeof at === "object" ? (at as Record<string, unknown>)[k] : undefined;
  return typeof at === "number" || typeof at === "string" ? at : null;
}

// اللقطة + التعديلات. الإجماليات بتتحسب من الصفوف بعد التعديل، إلا لو الإجمالي نفسه متعدل
// The snapshot + the overrides. Totals are computed from the overridden rows, unless the total itself is overridden
export function reportModel(s: ReadySnapshot, overrides: ReadyOverride[]) {
  const map = new Map(overrides.map((o) => [o.cell, o]));
  const cell = (id: string, v: number): Cell => {
    const over = map.get(id);
    return over && Number.isFinite(Number(over.value)) ? { id, v: Number(over.value), over } : { id, v: r2(v) };
  };
  const at = (id: string) => cell(id, Number(snapshotValue(s, id) ?? 0));
  const text = (id: string, v: string): Cell => {
    const over = map.get(id);
    return { id, v: 0, text: over ? String(over.value) : v, ...(over ? { over } : {}) };
  };
  const sum = (list: Cell[]) => r2(list.reduce((t, c) => t + c.v, 0));

  const daily = (r: "r1" | "r2", people: Named[]) => {
    const rows = people.map((p) => ({ ...p, packets: at(`${r}.${p.key}.packets`), value: at(`${r}.${p.key}.value`), paid: at(`${r}.${p.key}.paid`), credit: at(`${r}.${p.key}.credit`), sacks: at(`${r}.${p.key}.sacks`) }));
    const packets = cell(`${r}.total.packets`, sum(rows.map((x) => x.packets)));
    const value = cell(`${r}.total.value`, sum(rows.map((x) => x.value)));
    return {
      rows,
      sacks: sum(rows.map((x) => x.sacks)),
      share: rows.map((x) => pct(x.value.v, value.v)),
      packets,
      value,
      avg: cell(`${r}.total.avg`, packets.v ? Math.round(value.v / packets.v) : 0),
      paid: cell(`${r}.total.paid`, sum(rows.map((x) => x.paid))),
      credit: cell(`${r}.total.credit`, sum(rows.map((x) => x.credit))),
    };
  };
  const debt = (r: "r3" | "r4", people: Named[], months: string[]) => {
    const rows = people.map((p) => {
      const base = `${r}.rows.${p.key}`;
      const old = at(`${base}.old`);
      const m = months.map((x) => at(`${base}.m.${x}`));
      return { ...p, old, m, total: cell(`${base}.total`, sum([old, ...m])) };
    });
    const total = cell(`${r}.total.all`, sum(rows.map((x) => x.total)));
    return {
      months,
      rows: rows.map((x) => ({ ...x, share: cell(`${r}.rows.${x.key}.share`, pct(x.total.v, total.v)) })),
      old: cell(`${r}.total.old`, sum(rows.map((x) => x.old))),
      m: months.map((x, i) => cell(`${r}.total.${x}`, sum(rows.map((y) => y.m[i])))),
      total,
    };
  };

  const r5 = () => {
    const d = s.r5!;
    const reps = s.names.reps.map((p) => {
      const c = (k: string) => at(`r5.reps.${p.key}.${k}`);
      const cPackets = c("cPackets");
      const wholesale = c("wholesale");
      const retail = c("retail");
      return { ...p, dPackets: c("dPackets"), cPackets, wholesale, wholesalePct: pct(wholesale.v, cPackets.v), retail, retailPct: pct(retail.v, cPackets.v), dVisits: c("dVisits"), cVisits: c("cVisits"), dPressed: c("dPressed"), cPressed: c("cPressed"), sacks: c("sacks") };
    });
    const dists = s.names.r5.map((p) => {
      const c = (k: string) => at(`r5.dists.${p.key}.${k}`);
      return { ...p, dVisits: c("dVisits"), cVisits: c("cVisits"), dPackets: c("dPackets"), cPackets: c("cPackets"), dPressed: c("dPressed"), cPressed: c("cPressed"), sacks: c("sacks") };
    });
    const T = <R,>(list: R[], id: string, f: (r: R) => Cell) => cell(id, sum(list.map(f)));
    const rt = { packets: T(reps, "r5.repTotal.packets", (x) => x.cPackets), wholesale: T(reps, "r5.repTotal.wholesale", (x) => x.wholesale), retail: T(reps, "r5.repTotal.retail", (x) => x.retail), visits: T(reps, "r5.repTotal.visits", (x) => x.cVisits), pressed: T(reps, "r5.repTotal.pressed", (x) => x.cPressed), sacks: T(reps, "r5.repTotal.sacks", (x) => x.sacks) };
    const dt = { packets: T(dists, "r5.distTotal.packets", (x) => x.cPackets), visits: T(dists, "r5.distTotal.visits", (x) => x.cVisits), pressed: T(dists, "r5.distTotal.pressed", (x) => x.cPressed), sacks: T(dists, "r5.distTotal.sacks", (x) => x.sacks) };
    const packets = cell("r5.total.packets", rt.packets.v + dt.packets.v);
    const sacks = cell("r5.total.sacks", rt.sacks.v + dt.sacks.v);
    const valueReps = at("r5.valueReps");
    const valueDists = at("r5.valueDists");
    const value = cell("r5.total.value", valueReps.v + valueDists.v);
    const days = at("r5.days");
    const sacksValue = d.sacksValue;
    const split = (["cash", "vodafone", "debt", "instapay", "other"] as const).map((k) => {
      const c = at(`r5.split.${k}`);
      return { key: k, cell: c, share: pct(c.v, value.v) };
    });
    return {
      reps, dists, rt: { ...rt, wholesalePct: pct(rt.wholesale.v, rt.packets.v), retailPct: pct(rt.retail.v, rt.packets.v) }, dt, packets, sacks, value, valueReps, valueDists, days,
      perDay: cell("r5.total.perDay", days.v ? Math.round(packets.v / days.v) : 0),
      // متوسط الباكت من غير فلوس الأكياس (ليها سطر لوحدها) - the packet average without the bags' money (they have their own line)
      avg: cell("r5.total.avg", packets.v ? Math.round((value.v - sacksValue) / packets.v) : 0),
      sackAvg: cell("r5.total.sackAvg", sacks.v ? Math.round(sacksValue / sacks.v) : 0),
      split: split.filter((x) => x.key !== "other" || Math.abs(x.cell.v) > 0.5),
    };
  };
  const pair = (id: string) => ({ count: at(`${id}.count`), value: at(`${id}.value`) });
  return {
    coal: s.coal ? { day: pair("coal.day"), month: pair("coal.month") } : null,
    r1: s.r1 ? daily("r1", [...s.names.reps].sort((a, b) => rank(a.key) - rank(b.key))) : null,
    r2: s.r2 ? daily("r2", s.names.r2) : null,
    r3: s.r3 ? (() => { const x = debt("r3", s.names.reps, s.r3!.months); return { ...x, rows: [...x.rows].sort((a, b) => b.total.v - a.total.v) }; })() : null,
    r4: s.r4 ? (() => { const x = debt("r4", s.names.r4, s.r4!.months); return { ...x, rows: x.rows.map((y) => { const raw = s.r4!.rows[y.key]; return { ...y, lastDate: text(`r4.rows.${y.key}.lastDate`, raw.lastDate ? dmyDash(raw.lastDate) : ""), lastAmount: raw.lastAmount === null && !map.has(`r4.rows.${y.key}.lastAmount`) ? null : at(`r4.rows.${y.key}.lastAmount`) }; }) }; })() : null,
    r5: s.r5 ? r5() : null,
  };
}
// ترتيب ورقة المناديب، والجديد في الآخر - the reps' order on the paper, new ones last
function rank(id: string): number {
  const i = ["karim", "islam", "mostafa", "ibrahim"].indexOf(id);
  return i < 0 ? 99 : i;
}
export type ReportModel = ReturnType<typeof reportModel>;

// ===== اسم الخانة بالعربي (للفروقات والسجل) - a cell's Arabic name (for differences and the log) =====
const FIELD: Record<string, string> = {
  packets: "عدد الباكت", value: "النقديه", paid: "المتحصل", credit: "الباقي", sacks: "الأكياس", count: "عدد الشكاير", old: "قديم", total: "إجمالي المديونية", share: "النسبة", lastDate: "تاريخ آخر دفعة", lastAmount: "مبلغ آخر دفعة",
  dPackets: "عدد الباكت (اليومي)", cPackets: "عدد الباكت (التراكمي)", wholesale: "الجملة", retail: "القطاعي", dVisits: "الزيارات (اليومي)", cVisits: "الزيارات (التراكمي)", dPressed: "المضغوط (اليومي)", cPressed: "المضغوط (التراكمي)",
  visits: "الزيارات", pressed: "المضغوط", avg: "متوسط السعر", all: "إجمالي المديونية", days: "أيام البيع", perDay: "متوسط الباكت في اليوم", sackAvg: "متوسط سعر الكيس", sacksValue: "قيمة الأكياس", valueReps: "قيمة مبيعات المناديب", valueDists: "قيمة مبيعات الموزعين",
  cash: "خزنة", vodafone: "فودافون كاش", debt: "مديونية", instapay: "انستا باي", other: "تسويات", wholesaleMin: "حد الجملة",
};
export function cellLabel(s: ReadySnapshot, id: string): string {
  const parts = id.split(".");
  const report = REPORTS.find((r) => r.id === parts[0]);
  const people = [...s.names.reps, ...s.names.r2, ...s.names.r4, ...s.names.r5];
  const words = parts.slice(1).flatMap((p, i) => {
    const person = people.find((x) => x.key === p);
    if (person) return [person.name];
    if (/^\d{4}-\d{2}$/.test(p)) return [`شهر ${monthNo(p)}`];
    if (["rows", "m", "reps", "dists", "split"].includes(p)) return [];
    if (["total", "repTotal", "distTotal"].includes(p) && i < parts.length - 2) return [p === "repTotal" ? "إجمالي المناديب" : p === "distTotal" ? "إجمالي الموزعين" : "الإجمالي"];
    if (p === "value" && report?.id === "r5") return ["قيمة المبيعات"];
    return [FIELD[p] ?? p];
  });
  return `${report?.title ?? ""}: ${words.join(" — ")}`;
}
// كل الأرقام اللي في اللقطة بالـ id بتاعها (للمقارنة باللايف) - every number in the snapshot by id (to compare with live)
export function flatCells(s: ReadySnapshot): Map<string, number | string> {
  const out = new Map<string, number | string>();
  const walk = (v: unknown, path: string) => {
    if (typeof v === "number" || (typeof v === "string" && path.endsWith("lastDate"))) out.set(path, v as number | string);
    else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  for (const r of REPORTS) walk(s[r.id], r.id);
  return out;
}
// id سليم ينفع يتعدل - an id that may be overridden
export const EDITABLE = /^r[1-5]\.[A-Za-z0-9_.-]{2,80}$/;

// ⚠️ فحص الورقة نفسها بعد التعديلات (الصفوف = الإجمالي، القيمة = مدفوع + باقي …) - checks on the paper itself after overrides
export function modelChecks(m: ReportModel): ReadyCheck[] {
  const out: ReadyCheck[] = [];
  const add = (report: ReportId, title: string, a: number, b: number, aLabel: string, bLabel: string, unit: string) => {
    if (Math.abs(a - b) > 0.51) out.push({ report, title, a: r2(a), b: r2(b), aLabel, bLabel, unit, note: "الفرق ده من تعديل يدوي في الخانات" });
  };
  const sum = (l: Cell[]) => l.reduce((t, c) => t + c.v, 0);
  for (const r of ["r1", "r2"] as const) {
    const x = m[r];
    if (!x) continue;
    for (const row of x.rows) add(r, `${row.name}: المتحصل + الباقي`, row.paid.v + row.credit.v, row.value.v, "المتحصل + الباقي", "النقديه", "ج.م");
    add(r, "إجمالي عدد الباكت", sum(x.rows.map((y) => y.packets)), x.packets.v, "مجموع الصفوف", "الإجمالي", "باكت");
    for (const [k, t] of [["value", "إجمالي القيمة"], ["paid", "إجمالي التحصيل"], ["credit", "إجمالي الباقي"]] as const) add(r, t, sum(x.rows.map((y) => y[k])), x[k].v, "مجموع الصفوف", "الإجمالي", "ج.م");
  }
  for (const r of ["r3", "r4"] as const) {
    const x = m[r];
    if (!x) continue;
    for (const row of x.rows) add(r, `${row.name}: الشهور`, sum([row.old, ...row.m]), row.total.v, "مجموع الشهور", "إجمالي المديونية", "ج.م");
    add(r, "إجمالي المديونية", sum(x.rows.map((y) => y.total)), x.total.v, "مجموع الصفوف", "الإجمالي", "ج.م");
  }
  if (m.r5) {
    for (const p of m.r5.reps) add("r5", `${p.name}: جملة + قطاعي`, p.wholesale.v + p.retail.v, p.cPackets.v, "جملة + قطاعي", "عدد الباكت", "باكت");
    add("r5", "باكت المناديب والموزعين", sum([...m.r5.reps, ...m.r5.dists].map((x) => x.cPackets)), m.r5.packets.v, "مجموع الصفوف", "الإجمالي", "باكت");
    add("r5", "طرق الدفع كلها", sum(m.r5.split.map((x) => x.cell)), m.r5.value.v, "مجموع الطرق", "إجمالي قيمة المبيعات", "ج.م");
  }
  return out;
}
