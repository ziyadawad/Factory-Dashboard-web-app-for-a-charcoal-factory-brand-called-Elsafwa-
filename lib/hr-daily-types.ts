// 👥 تقارير الـ HR اليومية: شكل الداتا + حساب الورق الأربعة (نفس الحساب للشاشة والـ PDF). من غير أي import من السيرفر.
// مفيش أسامي موظفين هنا خالص: الأسامي في Neon (hr_people) وبتتعدل من الشاشة
// The daily HR reports: the data's shape + the four papers' computation (one for the screen and the PDF). No server imports.
// No employee names here at all: they live in Neon (hr_people) and are edited from the UI
export const HR_API = "/api/ready-reports/hr";
export type HrReportId = "h1" | "h2" | "h3" | "h4";
export const HR_REPORTS: { id: HrReportId; icon: string; title: string; file: string }[] = [
  { id: "h1", icon: "🏭", title: "حضور وغياب مصنع الانتاج", file: "حضور-الانتاج" },
  { id: "h2", icon: "📦", title: "حضور وغياب مصنع التعبئة", file: "حضور-التعبئة" },
  { id: "h3", icon: "🧾", title: "يومية عمال اليوميه", file: "عمال-اليوميه" },
  { id: "h4", icon: "⏱️", title: "اضافي العمال", file: "اضافي-العمال" },
];

// الأقسام بترتيب وألوان الورق. daily = صفوفه من «اليومية» واللي بصم من عمالها، pad = أقل عدد صفوف
// The sections in the paper's order and colours. daily = rows from the day's daily workers + those who punched, pad = minimum rows
export interface HrSection {
  id: string;
  report: "h1" | "h2";
  title: string; // في الشاشة - in the UI
  band: string; // على الورق - on the paper
  color: string;
  text?: string;
  job: string; // المسمى الافتراضي - the default job title
  yellow?: true; // الإجازة أصفر (الإدارة والمناديب)، وغيرهم أزرق - leave is yellow (management and reps), blue for the rest
  daily?: true;
  pad?: number;
}
export const HR_SECTIONS: HrSection[] = [
  { id: "p_mgmt", report: "h1", title: "الإدارة (فوق)", band: "", color: "#94907A", job: "محاسب", yellow: true },
  { id: "p_workshop", report: "h1", title: "الورشة", band: "الورشة", color: "#C9C9CD", job: "الورشه" },
  { id: "p_operators", report: "h1", title: "الاوبراتور", band: "الاوبراتور", color: "#D6D6D8", job: "اوبراتور" },
  { id: "p_drivers", report: "h1", title: "السائقين", band: "السائقين", color: "#A5A28C", job: "سائق" },
  { id: "p_workers", report: "h1", title: "العمال", band: "العمال", color: "#8DB1E6", job: "عامل" },
  { id: "p_buffet", report: "h1", title: "البوفيه + النظافة", band: "البوفيه + النظافة", color: "#BDB2DC", job: "عامل" },
  { id: "p_daily", report: "h1", title: "عمال اليومية (الإنتاج)", band: "عمال اليومية", color: "#4468C4", job: "عامل", daily: true, pad: 3 },
  { id: "p_guards", report: "h1", title: "الغفر", band: "الغفر", color: "#CFE0C5", job: "غفير" },
  { id: "k_mgmt", report: "h2", title: "الاداره", band: "الاداره", color: "#CBD2B6", job: "محاسب", yellow: true },
  { id: "k_reps", report: "h2", title: "المناديب", band: "المناديب", color: "#F3D3B5", job: "مندوب", yellow: true },
  { id: "k_workers", report: "h2", title: "عمال المصنع", band: "عمال المصنع", color: "#6B7347", text: "#FFFFFF", job: "عامل" },
  { id: "k_daily", report: "h2", title: "عمال اليومية (التعبئة)", band: "عمال اليومية", color: "#DDB3BC", job: "عامل", daily: true, pad: 2 },
];
export const LEAVE_BLUE = "#4468C4";
export const PAPER_YELLOW = "#FFFF00";

export type HrStatus = "present" | "absent" | "leave" | "off" | ""; // "" = مش معروف (مش في البصمة) - unknown (not on the device)
export const HR_STATUS: Record<HrStatus, string> = { present: "حضور", absent: "غياب", leave: "اجازه", off: "راحه", "": "" };
export const statusText = (r: { status: HrStatus; half?: true; quarter?: true }) => (r.half ? "نص يوم" : r.quarter ? "ربع يوم" : HR_STATUS[r.status]);
export interface HrAuto {
  status: HrStatus;
  in: string | null; // HH:mm
  out: string | null;
  half?: true; // ⏰ نص يوم (من صفحة الحضور) - a half day (from the attendance page)
  quarter?: true; // 🕐 ربع يوم - a quarter day
}
export interface HrMark extends HrAuto {
  reason: string;
  by: string;
  at: string;
  was: HrAuto; // الأصل من البصمة وقت التعديل - the fingerprint's original when it was corrected
}
export interface HrPerson {
  id: number;
  section: string;
  name: string;
  title: string;
  emp: string | null; // موظف ERPNext المربوط - the linked ERPNext employee
  code: string | null; // كود البصمة - the device code
  onDevice: boolean;
  auto: HrAuto;
  mark: HrMark | null;
  rate: number | null; // آخر سعر ساعة - the last hour rate
}
// ⏱️ من Salary Adjustment في ERPNext (lib/hr-adjust.ts) - from ERPNext's Salary Adjustment
export interface HrOvertime {
  person: number; // 0 = مش في الشيت - not on the sheet
  name: string;
  hours: number;
  rate: number;
  tasks: string;
}
export type HrPlace = "production" | "packing" | "saw";
export const HR_PLACES: Record<HrPlace, { title: string; short: string }> = {
  production: { title: "مصنع الانتاج", short: "الانتاج" },
  packing: { title: "مصنع التعبئة", short: "التعبئه" },
  saw: { title: "المنشار", short: "المنشار" },
};
export interface HrDaily {
  person: number | null; // لو الاسم في الشيت - when the name is in the roster
  name: string;
  place: HrPlace;
  amount: number | null; // null = على المصنع (مش بيتجمع) - on the factory (not summed)
  work: string;
  status: "يوم" | "نص يوم";
  notes: string;
}
export interface HrDeviceUser {
  emp: string;
  name: string;
  code: string | null;
  in: string | null; // بصم اليوم ده - punched that day
}
export interface HrDayPayload {
  day: string;
  today: string;
  canEdit: boolean;
  people: HrPerson[];
  overtime: HrOvertime[];
  daily: HrDaily[];
  rev: number;
  savedBy: string | null;
  // للي بيكتب بس - for editors only
  unlisted: HrDeviceUser[];
  ignored: HrDeviceUser[];
  dailyNames: string[];
}

// ===== الورق - the papers =====
export const clock = (t: string | null) => (t ? `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3, 5)}` : "");
export const round2 = (n: number) => Math.round(n * 100) / 100;
export interface HrRow {
  key: string;
  no: number;
  name: string;
  title: string;
  status: HrStatus;
  in: string;
  out: string;
  half?: true;
  quarter?: true;
  hours: number;
  mark: HrMark | null; // ✎ تصحيح لبصمة موجودة - a correction of a real fingerprint value
}
export interface HrAttendance {
  sections: { def: HrSection; rows: HrRow[] }[];
}
export interface HrDailyRow {
  no: number;
  name: string;
  amount: string;
  place: string;
  work: string;
  status: string;
  notes: string;
}
export interface HrModel {
  h1: HrAttendance;
  h2: HrAttendance;
  h3: { tables: { id: HrPlace; rows: HrDailyRow[]; total: number }[]; total: number };
  h4: { rows: { no: number; name: string; title: string; hours: number; rate: number; total: number; tasks: string }[]; pie: { name: string; v: number }[] };
}
export const effective = (p: HrPerson): HrAuto => p.mark ?? p.auto;
const corrected = (p: HrPerson) => (p.mark && p.onDevice && (p.mark.was.in !== p.mark.in || p.mark.was.out !== p.mark.out || p.mark.was.status !== p.mark.status) && p.mark.status !== "leave" ? p.mark : null);
const pad = <T,>(rows: T[], n: number, blank: (no: number) => T) => [...rows, ...Array.from({ length: Math.max(0, n - rows.length) }, (_, i) => blank(rows.length + i + 1))];

export function hrModel(d: Pick<HrDayPayload, "people" | "overtime" | "daily">): HrModel {
  const byId = new Map(d.people.map((p) => [p.id, p]));
  const hours = new Map<number, number>();
  for (const o of d.overtime) hours.set(o.person, (hours.get(o.person) ?? 0) + o.hours);
  const rowOf = (p: HrPerson, no: number): HrRow => {
    const a = effective(p);
    return { key: String(p.id), no, name: p.name, title: p.title, status: a.status, ...(a.half ? { half: true as const } : {}), ...(a.quarter ? { quarter: true as const } : {}), in: clock(a.in), out: clock(a.out), hours: round2(hours.get(p.id) ?? 0), mark: corrected(p) };
  };
  const blank = (no: number): HrRow => ({ key: `blank-${no}`, no, name: "", title: "", status: "", in: "", out: "", hours: 0, mark: null });
  const attendance = (report: "h1" | "h2"): HrAttendance => ({
    sections: HR_SECTIONS.filter((s) => s.report === report).map((def) => {
      const mine = d.people.filter((p) => p.section === def.id);
      if (!def.daily) return { def, rows: mine.map((p, i) => rowOf(p, i + 1)) };
      // عمال اليومية: المكتوبين النهارده، وبعدهم اللي بصم من غير ما يتكتب. اللي ليه قسم تاني بيفضل في قسمه بس
      // Daily workers: those typed for the day, then those who punched but were not typed. Anyone in another section stays there only
      const place: HrPlace = report === "h1" ? "production" : "packing";
      const rows: HrRow[] = [];
      const shown = new Set<number>();
      d.daily.forEach((x, i) => {
        const p = x.person === null ? undefined : byId.get(x.person);
        if (p) shown.add(p.id);
        if (x.place !== place || (p && !HR_SECTIONS.find((s) => s.id === p.section)?.daily)) return;
        rows.push(p ? { ...rowOf(p, rows.length + 1), key: `d${i}`, status: "present" } : { ...blank(rows.length + 1), key: `d${i}`, name: x.name, title: def.job, status: "present" });
      });
      for (const p of mine) if (!shown.has(p.id) && effective(p).status === "present") rows.push(rowOf(p, rows.length + 1));
      return { def, rows: pad(rows, def.pad ?? 0, blank) };
    }),
  });
  const tables = (["production", "packing", "saw"] as const).map((id) => {
    const list = d.daily.filter((x) => x.place === id);
    const rows = list.map((x, i): HrDailyRow => {
      const factory = x.amount === null;
      return {
        no: i + 1, name: (x.person !== null && byId.get(x.person)?.name) || x.name, place: HR_PLACES[id].short, work: x.work, status: factory ? "المصنع" : x.status,
        amount: factory ? "المصنع" : String(round2(x.amount!)),
        notes: x.notes || (factory ? "المصنع" : ""),
      };
    });
    return { id, rows: pad(rows, id === "packing" ? 3 : 4, (no) => ({ no, name: "", amount: "", place: "", work: "", status: "", notes: "" })), total: round2(list.reduce((s, x) => s + (x.amount ?? 0), 0)) };
  });
  const over = d.overtime.map((o, i) => {
    const p = byId.get(o.person);
    return { no: i + 1, name: p?.name ?? o.name, title: p?.title ?? "", hours: o.hours, rate: o.rate, total: round2(o.hours * o.rate), tasks: o.tasks };
  });
  return {
    h1: attendance("h1"),
    h2: attendance("h2"),
    h3: { tables, total: round2(tables.reduce((s, t) => s + t.total, 0)) },
    h4: { rows: over, pie: over.filter((r) => r.total > 0).map((r) => ({ name: r.name, v: r.total })) },
  };
}
