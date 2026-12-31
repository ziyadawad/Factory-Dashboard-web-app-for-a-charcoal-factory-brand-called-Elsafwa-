import {
  Charity,
  CharityFund,
  CharityOperation,
  ConfigKiln,
  ConfigPackagedProduct,
  ConfigPackagingItem,
  ConfigSack,
  ConfigVariant,
  ConfigWoodSubType,
  ConfigWoodType,
  ConfigErpStockItem,
  ConfigAttendanceSection,
  KilnStatus,
  Attendance,
  AttendanceGroup,
  AttendancePerson,
  DashboardData,
  PersonStatus,
  SectionStatus,
  RetailStock,
} from "./types";
import { tagManual } from "./attendance-manual";
import { partOf, personOf, type ManualMark } from "./attendance-marks";
import { dashboardConfig } from "@/config/dashboard.config";
import { stockMinimums } from "@/config/stock-min";
import { ErpError, erpBalanceOn, erpGet, erpPost, erpToday } from "./erp";
import { correctionsOf } from "./treasury-corrections";
import { toEnglishDigits } from "./format";
import { distributorsSection, salesRepsSection } from "./sales";
import { walletsSection } from "./wallets";
import { itemShortName } from "./item-identity";
import { packetsOf, retailItemName, retailKind, shortUnit } from "./retail-names";
import { CharityRaw, charityDuplicates, loadCharityRaw, unfundedCharity } from "./charity-auto";
import { markedSection, PAGE_SECTION } from "./hr-sections";

// كل رقم بييجي من الكونفج، إلا اللي source بتاعه "erp" في dashboardConfig.erp
// Every number comes from the config, except those set to source "erp" in dashboardConfig.erp
// الحد الأدنى من config/stock-min.ts (لو مش مكتوب = 0) - a minimum from config/stock-min.ts (missing = 0)
type MinimumTree = Record<string, number | { total?: number; variants?: Record<string, number>; subTypes?: Record<string, number> }>;
function minimumOf(tree: MinimumTree, name: string, part?: { variant?: string; subType?: string }): number {
  const entry = tree[name];
  if (typeof entry === "number") return part ? 0 : entry;
  if (!entry) return 0;
  const value = part?.variant !== undefined ? entry.variants?.[part.variant] : part?.subType !== undefined ? entry.subTypes?.[part.subType] : entry.total;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// ===== الحضور - attendance (ERPNext only, sections by device code) =====

export type AttendanceSectionKey = keyof typeof dashboardConfig.attendance.sections;

// بيانات النهارده الخام من ERPNext - today's raw ERPNext rows
export type TodayAttendanceRows = {
  employees: {
    name: string;
    employee_name: string | null;
    attendance_device_id: string | null;
    department: string | null;
    designation: string | null;
    branch: string | null;
    ctc?: number | null; // Cost to Company - لقاعدة عمال اليومية التلقائية - for the automatic daily rule
    date_of_joining?: string | null;
    bio?: string | null; // Profile → Bio / Cover Letter - أول قاعدة للقسم - the first section rule
  }[];
  attendance: { employee: string; employee_name: string | null; status: string; manual?: ManualMark }[];
  checkins: { employee: string; time: string; log_type: string | null }[];
};

const PRESENT_STATUSES = ["Present", "Half Day", "Work From Home"];

// قراية بس: الموظفين Active وحضور النهارده (Submitted) والبصمات من أول اليوم لآخره بتوقيت مصر
// Read-only: Active employees, today's submitted Attendance and today's check-ins (Africa/Cairo day)
export async function loadTodayAttendance(day?: string): Promise<TodayAttendanceRows> {
  const today = day ?? erpToday();
  const [employees, attendance, checkins] = await Promise.all([
    erpGet<{ data: TodayAttendanceRows["employees"] }>("/api/resource/Employee", {
      filters: JSON.stringify([["status", "=", "Active"]]),
      fields: JSON.stringify(["name", "employee_name", "attendance_device_id", "department", "designation", "branch", "ctc", "bio", "date_of_joining"]),
      limit_page_length: 0,
    }),
    erpGet<{ data: (TodayAttendanceRows["attendance"][number] & { name: string; amended_from: string | null })[] }>("/api/resource/Attendance", {
      filters: JSON.stringify([["attendance_date", "=", today], ["docstatus", "=", 1]]),
      fields: JSON.stringify(["name", "amended_from", "employee", "employee_name", "status"]),
      limit_page_length: 0,
    }),
    erpGet<{ data: TodayAttendanceRows["checkins"] }>("/api/resource/Employee Checkin", {
      filters: JSON.stringify([["time", ">=", `${today} 00:00:00`], ["time", "<=", `${today} 23:59:59`]]),
      fields: JSON.stringify(["employee", "time", "log_type"]),
      limit_page_length: 0,
    }),
  ]);
  // قاعدة البيانات واقفة: يوم فات بيقول «مش بيرد»، والنهارده بيكمّل بالبصمة - database down: a past day fails, today goes on with the fingerprint
  const marked = await tagManual(attendance.data, today, today, () => today).catch((e) => {
    if (day) throw e;
    console.error("[attendance] manual marks failed:", e instanceof Error ? e.message : e);
    return attendance.data;
  });
  const people = day ? employees.data.filter((e) => !e.date_of_joining || e.date_of_joining <= day) : employees.data;
  return { employees: people, attendance: marked, checkins: checkins.data };
}

// الكود نص في ERPNext: trim وبعدين رقم (null لو فاضي أو مش رقم) - the code is text: trim, then a number
export function deviceCode(raw: string | number | null | undefined): number | null {
  const text = toEnglishDigits(String(raw ?? "")).trim();
  return /^\d+$/.test(text) ? Number(text) : null;
}

function sectionHasCode(section: ConfigAttendanceSection, code: number) {
  return section.codes.some((entry) => (Array.isArray(entry) ? code >= entry[0] && code <= entry[1] : code === entry));
}

// أول اسمين - first two words of the name
function shortName(fullName: string) {
  return toEnglishDigits(fullName).replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
}

// حالة كل موظف عنده تسجيل النهارده: البصمة أصدق من Absent
// Status of everyone recorded today (a check-in beats Absent); missing = absent
export function employeeStatuses(rows: TodayAttendanceRows): Map<string, PersonStatus> {
  const statuses = new Map<string, PersonStatus>();
  for (const record of rows.attendance) {
    const status: PersonStatus = PRESENT_STATUSES.includes(record.status)
      ? "present"
      : record.status === "On Leave"
        ? "leave"
        : "absent";
    const previous = statuses.get(record.employee);
    if (previous === "present" || (previous === "leave" && status === "absent")) continue;
    statuses.set(record.employee, status);
  }
  for (const checkin of rows.checkins) statuses.set(checkin.employee, "present");
  // ✏️ المتعدّل يدوي بيكسب البصمة - a manual change beats the fingerprint
  for (const record of rows.attendance) if (record.manual) statuses.set(record.employee, personOf(record.manual.to));
  return statuses;
}

// القسم جه منين - where the section came from
export type SectionSource = "bio" | "code" | "branch" | "daily" | "config";
type SectionPerson = AttendancePerson & { id: string; source: SectionSource };

// توحيد الأسامي العربي: أ/إ/آ = ا، ة = ه، ى = ي، والمسافات - normalize Arabic names before matching
export function normalizeArabic(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

// القسم من فرع الموظف (attendance.branchSections) - section from the employee's branch
export function branchSection(branch: string | null | undefined): AttendanceSectionKey | undefined {
  const name = normalizeArabic(branch);
  if (!name) return undefined;
  const sections = dashboardConfig.attendance.sections;
  for (const [configBranch, key] of Object.entries(dashboardConfig.attendance.branchSections)) {
    if (normalizeArabic(configBranch) === name && key in sections) return key as AttendanceSectionKey;
  }
  return undefined;
}

// نص البايو من غير HTML وموحد - the bio as plain normalized text
export function bioText(bio: string | null | undefined): string {
  const plain = String(bio ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ً-ْـ]/g, ""); // تشكيل وتطويل - tashkeel and tatweel
  return normalizeArabic(toEnglishDigits(plain));
}

// القسم من البايو (attendance.bioSections + اسم القسم): الأطول يكسب - section from the bio; the longest match wins
// سطر «قسم الحضور: …» (من صفحة الموظفين) بيكسب أي كلمة - the "قسم الحضور: …" line (from the employees page) beats any word
export function bioSection(bio: string | null | undefined): AttendanceSectionKey | undefined {
  const marked = markedSection(bio);
  if (marked) return PAGE_SECTION[marked];
  const text = bioText(bio);
  if (!text) return undefined;
  const { sections, bioSections } = dashboardConfig.attendance;
  let best: { key: AttendanceSectionKey; length: number } | undefined;
  for (const key of Object.keys(sections) as AttendanceSectionKey[]) {
    const words = [sections[key].label, ...(bioSections[key] ?? [])].map((w) => normalizeArabic(w)).filter(Boolean);
    for (const word of words) {
      if (text.includes(word) && (!best || word.length > best.length)) best = { key, length: word.length };
    }
  }
  return best?.key;
}

// "خارج البصمة" من البايو (مالوش طريقة في الكونفج = default_present) - outside the biometric from the bio
const bioOutside = new Set<string>();

// اسم العرض من الكونفج (null = اسم ERPNext) - the config display name (null = the ERPNext name)
export function displayNameOf(id: string): string | null {
  return dashboardConfig.attendance.displayNames[id] ?? null;
}

// اسم الكارت: اسم العرض كامل، وإلا أول اسمين من اسم ERPNext - card name: the full display name, else two words
function cardName(id: string, erpName: string | null | undefined) {
  return displayNameOf(id) ?? shortName(erpName || id);
}

// خارج البصمة: الطريقة لموظف (null = على البصمة) - the outside-the-biometric mode of an employee
export function outsideMode(id: string): "fixed" | "default_present" | null {
  return dashboardConfig.attendance.outsideBiometric[id] ?? (bioOutside.has(id) ? "default_present" : null);
}

// حالة واحد خارج البصمة يوم ما: fixed = حاضر دايما، default_present = حاضر إلا لو اتسجل Absent (أو إجازة)
// An outside-the-biometric status for a day: fixed = always present; default_present = present unless marked
export function outsideStatus(mode: "fixed" | "default_present", mark: PersonStatus | undefined): PersonStatus {
  if (mode === "fixed") return "present";
  return mark === "absent" ? "absent" : mark === "leave" ? "leave" : "present";
}

// حالة الـ Attendance المتسجلة بس (من غير البصمات) - the submitted Attendance status only (no check-ins)
function markedStatuses(rows: TodayAttendanceRows): Map<string, PersonStatus> {
  return employeeStatuses({ ...rows, checkins: [] });
}

// موظف من غير اسم أو مش في قايمة الـ Active: بيتشال من كل الكروت واللوحات ويتكتب في الكونسول مرة واحدة
// An employee without a name, or not in the Active list: skipped everywhere, logged once to the console
const warned = new Set<string>();
function warnSkipped(id: string, why: "noName" | "notActive") {
  if (warned.has(`${why}|${id}`)) return;
  warned.add(`${why}|${id}`);
  console.warn(
    why === "noName"
      ? `[attendance] ${id}: موظف من غير اسم — راجعه في ERPNext`
      : `[attendance] ${id}: عليه حضور النهارده بس مش موظف Active في ERPNext — راجعه في ERPNext`,
  );
}
const hasName = (name: string | null | undefined) => !!String(name ?? "").replace(/s+/g, "").trim();

// كل موظف في قسمه بالكود، والحاضر اللي مالوش قسم بيروح اليومية
// Each employee into its section by code; anyone present without a section goes to daily
export function splitBySection(rows: TodayAttendanceRows): Record<AttendanceSectionKey, SectionPerson[]> {
  const sections = dashboardConfig.attendance.sections;
  const keys = Object.keys(sections) as AttendanceSectionKey[];
  const result = Object.fromEntries(keys.map((key) => [key, [] as SectionPerson[]])) as Record<
    AttendanceSectionKey,
    SectionPerson[]
  >;
  const statuses = employeeStatuses(rows);
  const marks = markedStatuses(rows);
  const manual = new Map(rows.attendance.flatMap((r) => (r.manual ? [[r.employee, r.manual] as const] : [])));
  // المستبعدين مش بيظهروا في أي حتة - excluded employees never show anywhere
  const placed = new Set<string>(dashboardConfig.attendance.excludedEmployees);
  // من غير اسم: مش بيظهر خالص - no name: never shown
  for (const employee of rows.employees) {
    if (placed.has(employee.name) || hasName(employee.employee_name)) continue;
    placed.add(employee.name);
    warnSkipped(employee.name, "noName");
  }
  // خارج البصمة الأول (ومش بيدخلوا أي قسم تاني) - outside the biometric first (never in another section)
  for (const employee of rows.employees) {
    const configMode = dashboardConfig.attendance.outsideBiometric[employee.name];
    const fromBio = !configMode && bioSection(employee.bio) === "outside";
    if (fromBio) bioOutside.add(employee.name);
    else bioOutside.delete(employee.name);
    const mode = outsideMode(employee.name);
    if (!mode || placed.has(employee.name)) continue;
    placed.add(employee.name);
    const byHand = manual.get(employee.name);
    const status = byHand ? personOf(byHand.to) : outsideStatus(mode, marks.get(employee.name));
    result.outside.push({ id: employee.name, name: cardName(employee.name, employee.employee_name), status, source: fromBio ? "bio" : "config" });
  }
  for (const employee of rows.employees) {
    if (placed.has(employee.name)) continue;
    // 0) البايو الأول (Profile → Bio): لو فيه اسم قسم بيروح له، حاضر أو غايب - the bio first, present or absent
    const byBio = bioSection(employee.bio);
    if (byBio && byBio !== "outside") {
      placed.add(employee.name);
      const bioStatus = statuses.get(employee.name) ?? "absent";
      result[byBio].push({ id: employee.name, name: cardName(employee.name, employee.employee_name), status: bioStatus, source: "bio" });
      continue;
    }
    const code = deviceCode(employee.attendance_device_id);
    const status = statuses.get(employee.name) ?? "absent";
    // 1) كود البصمة  2) الفرع (اللي مالوش كود: بس لو حاضر)  3) الحاضر اللي مالوش قسم → اليومية
    // 1) device code 2) branch (no code: only when present) 3) present without a section -> daily
    const byCode = code === null ? undefined : keys.find((k) => sectionHasCode(sections[k], code));
    const branchKey = branchSection(employee.branch);
    const known = status === "present" || manual.has(employee.name); // اتعلّم غايب يدوي: بيفضل في قسمه - marked absent by hand: stays in the section
    const byBranch = code !== null || known ? branchKey : undefined;
    const key = byCode ?? byBranch;
    // 3+4) مالوش قسم (لا بالكود ولا بالفرع): بيروح اليومية بس لو ليه كود بصمة (حاضر، أو ctc <= dailyRateMaxCtc).
    //      الـ ctc لوحده عمره ما يكفي، واللي مالوش كود يروح اليومية بالبايو بس ("يومية")
    // 3+4) no section by code or branch: daily ONLY with a device ID (present, or ctc <= dailyRateMaxCtc);
    //      ctc alone is never enough, and without a device ID only a bio saying "يومية" puts him there
    const hasDeviceId = String(employee.attendance_device_id ?? "").trim() !== "";
    const autoDaily = !byCode && !branchKey && (Number(employee.ctc) || 0) <= dashboardConfig.salaries.dailyRateMaxCtc;
    const target = key ?? (hasDeviceId && (known || autoDaily) ? "daily" : undefined);
    if (!target) continue;
    placed.add(employee.name);
    const source: SectionSource = byCode ? "code" : key ? "branch" : "daily";
    result[target].push({ id: employee.name, name: cardName(employee.name, employee.employee_name), status, source });
  }
  for (const key of keys)
    for (const p of result[key]) {
      const m = manual.get(p.id);
      if (m) Object.assign(p, { manual: m, ...partOf(m.to) });
    }
  // حاضر النهارده بس مش في قايمة الـ Active: مالوش كود بصمة ولا بايو نعرفهم، فمش بيظهر (بيتكتب في الكونسول بس)
  // Present today but not in the Active list: no known device ID or bio, so never shown (console only)
  const active = new Set(rows.employees.map((e) => e.name));
  const attendanceNames = new Map(rows.attendance.map((record) => [record.employee, record.employee_name]));
  for (const [id, status] of Array.from(statuses)) {
    if (status !== "present" || placed.has(id) || active.has(id)) continue;
    warnSkipped(id, hasName(attendanceNames.get(id)) ? "notActive" : "noName");
  }
  return result;
}

const STATUS_ORDER: Record<PersonStatus, number> = { present: 0, leave: 1, absent: 2 };

function toGroup(label: string, people: SectionPerson[]): AttendanceGroup {
  const sorted = [...people].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  return {
    label,
    total: people.length,
    present: people.filter((p) => p.status === "present").length,
    leave: people.filter((p) => p.status === "leave").length,
    people: sorted.map(({ id, name, status, half, quarter, manual }) => ({ id, name, status, ...(half ? { half } : {}), ...(quarter ? { quarter } : {}), ...(manual ? { manual } : {}) })),
  };
}

function sumGroups(groups: { total: number; present: number; leave: number }[]) {
  return {
    total: groups.reduce((sum, g) => sum + g.total, 0),
    present: groups.reduce((sum, g) => sum + g.present, 0),
    leave: groups.reduce((sum, g) => sum + g.leave, 0),
  };
}

// كل كروت الحضور (null = ERPNext عمره ما رد: الكروت فاضية) - every attendance card (null = ERPNext never answered)
function buildAttendance(rows: TodayAttendanceRows | null): Attendance {
  const { sections, factoryLabel } = dashboardConfig.attendance;
  const split = rows ? splitBySection(rows) : null;
  const group = (key: AttendanceSectionKey) => toGroup(sections[key].label, split?.[key] ?? []);
  const groups = { production: group("production"), workshop: group("workshop"), operators: group("operators") };
  const productionFactory = { label: factoryLabel, groups, ...sumGroups(Object.values(groups)) };
  const packing = group("packing");
  const daily = group("daily");
  const { total, present } = sumGroups([productionFactory, packing, daily]);
  return {
    management: group("management"),
    workers: { productionFactory, packing, daily, total, present },
    drivers: group("drivers"),
    reps: group("reps"),
    guards: group("guards"),
    outside: group("outside"),
  };
}

// كروت الحضور ليوم معيّن - the attendance cards of a given day
export const attendanceOn = async (day: string): Promise<Attendance> => buildAttendance(await loadTodayAttendance(day));

type CharityRow = CharityRaw;

// txn_type في Charity Transaction ← نوع العملية - txn_type -> operation type
const CHARITY_TYPES: Record<string, CharityOperation["type"]> = { صرف: "out", إيداع: "in", "رصيد افتتاحي": "opening" };

// مبلغ متقرب لقرشين - amount rounded to 2 decimals
const money = (value: number) => Math.round(value * 100) / 100;

// كل عمليات الصدقات (كل الصناديق في طلب واحد)، الأحدث الأول، ومعاها مستند الخزنة (لو اتسجلت لوحدها)
// Every charity operation in one request, newest first, with its treasury voucher (if recorded automatically)
async function loadCharityRows(): Promise<CharityRow[]> {
  return loadCharityRaw("desc");
}

// الصناديق من العمليات: الرصيد من الأول، والصرف بتوقيت القاهرة (اليوم = today، الشهر = أول 7 حروف)
// Funds from the operations: all-time balance; spending by Cairo date (month = first 7 chars of today)
function charityFrom(rows: CharityRow[], funds: string[], today: string): Omit<Charity, "offline" | "unfunded" | "unclear"> {
  const month = today.slice(0, 7);
  // المتسجلة مرتين: اليدوية مش بتتحسب (التلقائية بس) - recorded twice: the manual copy is not counted
  const dups = charityDuplicates(rows);
  const recentCount = dashboardConfig.sizes.page3.recentOpsCount;
  const byFund = new Map<string, CharityFund>(
    funds.map((name) => [name, { name, balance: 0, monthOut: 0, opening: null, lastOut: null, recent: [] }])
  );
  let todayOut = 0;
  for (const row of rows) {
    if (dups.skip.has(String(row.name))) continue;
    const fund = byFund.get((row.fund ?? "").trim());
    const type = CHARITY_TYPES[(row.txn_type ?? "").trim()];
    if (!fund || !type) {
      console.error(`[erp] charity: ${row.name} skipped (fund ${JSON.stringify(row.fund)}, txn_type ${JSON.stringify(row.txn_type)})`);
      continue;
    }
    const operation: CharityOperation = {
      id: String(row.name),
      date: String(row.txn_date ?? "").slice(0, 10),
      type,
      amount: row.amount ?? 0,
      beneficiary: (row.beneficiary ?? "").trim(),
      details: (row.details ?? "").trim(),
    };
    // الصفوف جاية الأحدث الأول، فأول صرف = آخر صرف - rows come newest first, so the first spending is the latest
    // آخر العمليات = صرف وإيداع بس (الرصيد الافتتاحي مش بيظهر فيها)، عددها من الكونفج
    // Last operations: صرف / إيداع only; how many comes from the config
    if (type !== "opening" && fund.recent.length < recentCount) fund.recent.push(operation);
    // الرصيد الافتتاحي بيزود الرصيد بس (مش صرف ولا إيداع) - the opening balance only adds to the balance
    if (type === "opening") {
      fund.balance += operation.amount;
      fund.opening = fund.opening
        ? { amount: fund.opening.amount + operation.amount, date: fund.opening.date }
        : { amount: operation.amount, date: operation.date };
      continue;
    }
    if (type === "in") {
      fund.balance += operation.amount;
      continue;
    }
    fund.balance -= operation.amount;
    fund.lastOut ??= operation;
    if (operation.date.startsWith(month)) fund.monthOut += operation.amount;
    if (operation.date === today) todayOut += operation.amount;
  }
  const list = Array.from(byFund.values()).map((fund) => ({
    ...fund,
    balance: money(fund.balance),
    monthOut: money(fund.monthOut),
    opening: fund.opening && { ...fund.opening, amount: money(fund.opening.amount) },
  }));
  return {
    funds: list,
    totalBalance: money(list.reduce((sum, fund) => sum + fund.balance, 0)),
    todayOut: money(todayOut),
    monthOut: money(list.reduce((sum, fund) => sum + fund.monthOut, 0)),
    duplicates: dups.pairs.length,
  };
}

// آخر عمليات نجحت للصدقات - last good charity rows (the balances never reset, so any day's rows are valid)
let lastGoodCharityRows: CharityRow[] | null = null;

// الصدقات من ERPNext، ولو فشل آخر عمليات نجحت (بيتحسب صرف اليوم/الشهر من جديد) مع offline، ولو مفيش null
// Charity from ERPNext; on failure the last good rows (today / month recomputed) marked offline, else null
async function charitySection(results: ErpStatus[]): Promise<Charity | null> {
  const { funds } = dashboardConfig.erp.charity;
  const today = erpToday();
  // "صدقة من غير صندوق" (كاش 5 دقايق، والفشل مش بيوقع الصفحة) - cached 5 min; a failure never breaks the page
  const unfundedPromise = unfundedCharity().catch(() => null);
  try {
    const rows = await loadCharityRows();
    lastGoodCharityRows = rows;
    results.push({ fromErp: true, failed: false });
    const unfunded = await unfundedPromise;
    // من غير صندوق (none) / مش واضحة (صندوقين أو "خارجية" من غير رقم) - no box / unclear
    return {
      ...charityFrom(rows, funds, today),
      offline: false,
      unfunded: unfunded ? unfunded.filter((u) => u.reason === "none").length : null,
      unclear: unfunded ? unfunded.filter((u) => u.reason !== "none").length : null,
    };
  } catch (error) {
    console.error(
      `[erp] charity failed, showing ${lastGoodCharityRows ? "last good value" : '"غير متصل"'}:`,
      error instanceof Error ? error.message : error
    );
    results.push({ fromErp: true, failed: true, error: errorText(error) });
    return lastGoodCharityRows && { ...charityFrom(lastGoodCharityRows, funds, today), offline: true, unfunded: null, unclear: null };
  }
}

// حالة الـ Workstation في ERPNext ← حالة الفرن (أي حاجة تانية = متوقفة)
// ERPNext Workstation status -> kiln status (anything else = stopped)
const KILN_STATUSES: Record<string, KilnStatus> = {
  Production: "working",
  Maintenance: "maintenance",
  Problem: "maintenance",
};

// رقم الفرن من اسمه (أرقام عربي أو إنجليزي) - the kiln number from its name (Arabic-Indic or Latin digits)
function kilnNumber(name: string): number {
  const digits = name.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).match(/\d+/);
  return digits ? Number(digits[0]) : Number.MAX_SAFE_INTEGER;
}

// الأفران: كل Workstation اسمه بيبدأ بـ "فرن"، مترتبين بالرقم - every Workstation named "فرن…", sorted by number
export async function loadKilns(): Promise<ConfigKiln[]> {
  const { data } = await erpGet<{ data: { name: string; status: string | null }[] }>("/api/resource/Workstation", {
    filters: JSON.stringify([["name", "like", "فرن%"]]),
    fields: JSON.stringify(["name", "status"]),
    limit_page_length: 0,
  });
  return data
    .filter((row) => row.name.trim().startsWith("فرن"))
    .sort((a, b) => kilnNumber(a.name) - kilnNumber(b.name) || a.name.localeCompare(b.name, "ar"))
    .map((row) => ({ name: row.name.trim(), status: KILN_STATUSES[row.status ?? ""] ?? "stopped" }));
}

// آخر نتيجة نجحت لكل قسم (حضور، أفران) - last good result per section (attendance, kilns)
const lastGoodSection = new Map<string, unknown>();

// قسم كامل من ERPNext، ولو فشل آخر نتيجة نجحت، ولو مفيش null (يعني يدوي)
// A whole section from ERPNext; on failure the last good result, else null (= manual)
async function erpSection<T>(
  key: string,
  enabled: boolean,
  load: () => Promise<T>,
  results: ErpStatus[]
): Promise<{ value: T | null; status: SectionStatus }> {
  if (!enabled) return { value: null, status: "ok" };
  try {
    const value = await load();
    lastGoodSection.set(key, value);
    results.push({ fromErp: true, failed: false });
    return { value, status: "ok" };
  } catch (error) {
    const fallback = lastGoodSection.get(key) as T | undefined;
    console.error(
      `[erp] ${key} failed, showing ${fallback !== undefined ? "last good value" : '"غير متصل"'}:`,
      errorText(error)
    );
    results.push({ fromErp: true, failed: true, error: errorText(error) });
    return fallback !== undefined ? { value: fallback, status: "stale" } : { value: null, status: "missing" };
  }
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// آخر قيمة نجحت من ERPNext (في ذاكرة السيرفر) - last successful ERPNext value per number (server memory)
const lastGood = new Map<string, number>();

// fromErp = الرقم المفروض من ERPNext، failed = الطلب فشل - used to decide the "غير متصل" badge
// stale = فشل وفيه آخر قيمة نجحت، error = رسالة الغلط - stale = failed but a last good value exists
type ErpStatus = { fromErp: boolean; failed: boolean; stale?: boolean; error?: string };
type ErpResult = ErpStatus & { value: number };

// رقم واحد: من ERPNext لو source = "erp"، ولو فشل آخر قيمة نجحت، ولو مفيش رقم الكونفج
// One number: from ERPNext when source is "erp"; on failure the last good value, else the config value
async function erpNumber<F extends { source: "erp" }>(
  key: string,
  field: F | { source: "manual" },
  manual: number,
  load: (field: F) => Promise<unknown>
): Promise<ErpResult> {
  if (field.source !== "erp") return { value: manual, fromErp: false, failed: false };
  try {
    const value = await load(field as F);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`expected a number, got ${JSON.stringify(value)}`);
    }
    lastGood.set(key, value);
    return { value, fromErp: true, failed: false };
  } catch (error) {
    const fallback = lastGood.get(key);
    console.error(
      `[erp] ${key} failed, showing ${fallback !== undefined ? "last good" : "config"} value:`,
      error instanceof Error ? error.message : error
    );
    return { value: fallback ?? manual, fromErp: true, failed: true, stale: fallback !== undefined, error: errorText(error) };
  }
}

// رصيد الحساب النهارده - account balance as of today
const balanceOn = (account: string) =>
  erpBalanceOn(account, erpToday());

type GlTotals = { data: { debit: number | null; credit: number | null }[] };

// وارد (debit) ومنصرف (credit) الحساب النهارده من GL Entry - طلب واحد للاتنين في كل تحديث
// Today's debit / credit of an account from GL Entry - one request per account per refresh
function todayTotals() {
  const requests = new Map<string, Promise<{ debit: number; credit: number }>>();
  return (account: string) => {
    let request = requests.get(account);
    if (!request) {
      request = erpGet<GlTotals>("/api/resource/GL Entry", {
        filters: JSON.stringify([
          ["account", "=", account],
          ["posting_date", "=", erpToday()],
          ["is_cancelled", "=", 0],
        ]),
        fields: JSON.stringify(["sum(debit) as debit", "sum(credit) as credit"]),
      }).then(async ({ data }) => {
        let debit = data[0]?.debit ?? 0;
        let credit = data[0]?.credit ?? 0;
        // ↩️ أزواج التصحيح (حركة غلط + تحويلها لخزنة المندوب) مش بتتحسب في وارد / منصرف اليوم
        // correction pairs (a wrong entry + its transfer to the rep's box) don't count in today's in / out
        const fixes = await correctionsOf(account).catch(() => new Map());
        if (fixes.size) {
          const { data: rows } = await erpGet<{ data: { debit: number; credit: number }[] }>("/api/resource/GL Entry", {
            filters: JSON.stringify([["account", "=", account], ["posting_date", "=", erpToday()], ["is_cancelled", "=", 0], ["voucher_no", "in", Array.from(fixes.keys())]]),
            fields: JSON.stringify(["debit", "credit"]),
            limit_page_length: "0",
          });
          for (const r of rows) {
            debit -= Number(r.debit) || 0;
            credit -= Number(r.credit) || 0;
          }
        }
        return { debit, credit };
      });
      requests.set(account, request);
    }
    return request;
  };
}

type StockMapping = Extract<ConfigErpStockItem, { source: "erp" }>;
export type BalanceRow = { item_code: string; warehouse: string; balance_qty: number; stock_uom: string };
type LedgerRow = {
  item_code: string;
  warehouse: string;
  posting_datetime: string;
  creation: string;
  qty_after_transaction: number;
  stock_uom: string;
};

// كل الأصناف المربوطة في erp.stock - every item code mapped in erp.stock
function mappedItemCodes(): string[] {
  const { packaged, sacks, wood, packaging } = dashboardConfig.erp.stock;
  const maps = [...Object.values(packaged), ...Object.values(sacks), wood, packaging];
  const codes = maps.flatMap((map) =>
    Object.values(map).flatMap((field) => (field.source === "erp" ? field.itemCodes : []))
  );
  return Array.from(new Set(codes));
}

// وحدة ERPNext متقصرة عشان تيجي في الكارت - ERPNext unit, shortened to fit the card
const SHORT_UNITS: Record<string, string> = { "كيلو جرام": "كجم" };

// آخر وحدة نجحت لكل رقم - last good unit per number
const lastUnit = new Map<string, string>();

// رصيد كل صنف في كل مخزن النهارده من Stock Ledger Entry، بنفس طريقة تقرير Stock Balance:
// الرصيد = qty_after_transaction بتاع آخر حركة لحد النهارده. مش SUM(actual_qty) لأن التسوية المخزنية
// (Stock Reconciliation) بتسجل actual_qty = 0 وبتحط الرصيد الجديد في qty_after_transaction
// Balance per item and warehouse as of today, the way the Stock Balance report computes it: the
// qty_after_transaction of the last ledger entry up to today. Not SUM(actual_qty), because Stock
// Reconciliation entries store actual_qty = 0 and put the new balance in qty_after_transaction.
// filter = الأصناف المربوطة (الافتراضي) أو مخازن معينة (القطاعي) - mapped items (default) or given warehouses (retail)
export async function loadStockBalances(filter: unknown[] = ["item_code", "in", mappedItemCodes()]): Promise<BalanceRow[]> {
  const today = erpToday();
  const base = [
    filter,
    ["is_cancelled", "=", 0],
    ["posting_date", "<=", today],
  ];
  // POST عشان قايمة الأصناف والأوقات أطول من إن الـ URL يشيلها - POST: the lists are too long for a URL
  const getList = <T,>(body: Record<string, unknown>) =>
    erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", {
      doctype: "Stock Ledger Entry",
      limit_page_length: 0,
      ...body,
    }).then(({ message }) => message);

  // 1) وقت آخر حركة لكل صنف في كل مخزن - time of the last entry per item and warehouse
  const latest = await getList<{ item_code: string; warehouse: string; at: string }>({
    filters: base,
    fields: ["item_code", "warehouse", "max(posting_datetime) as at"],
    group_by: "item_code, warehouse",
  });
  if (latest.length === 0) return [];
  // 2) الحركات دي نفسها عشان الرصيد بعدها - those entries themselves, for the balance after them
  const rows = await getList<LedgerRow>({
    filters: [...base, ["posting_datetime", "in", Array.from(new Set(latest.map((row) => row.at)))]],
    fields: ["item_code", "warehouse", "posting_datetime", "creation", "qty_after_transaction", "stock_uom"],
  });
  // لو حركتين في نفس الوقت، الأحدث تسجيلًا هي الأخيرة - two entries at the same time: the later created wins
  const last = new Map<string, LedgerRow>();
  for (const { item_code, warehouse, at } of latest) {
    for (const row of rows) {
      if (row.item_code !== item_code || row.warehouse !== warehouse || row.posting_datetime !== at) continue;
      const key = `${item_code}\u0000${warehouse}`;
      const current = last.get(key);
      if (!current || row.creation > current.creation) last.set(key, row);
    }
  }
  if (last.size !== latest.length) throw new ErpError("Stock Ledger Entry: missing the last entry of some item");
  return Array.from(last.values(), (row) => ({
    item_code: row.item_code,
    warehouse: row.warehouse,
    balance_qty: row.qty_after_transaction,
    stock_uom: row.stock_uom,
  }));
}

// مخزن القطاعي: كل الأصناف اللي في stock.retailWarehouses (مش بس المربوطة)، ولو فشل آخر رصيد نجح
// The retail warehouse: every item in stock.retailWarehouses (not only mapped ones); on failure the last good one
let lastRetail: RetailStock | null = null;
async function retailSection(results: ErpStatus[]): Promise<RetailStock | null> {
  const warehouses = [dashboardConfig.sales.factory.retail.warehouse]; // 🏪 المخزن الجديد بس (القديم فاضي من الشاشات زي ما هو) - the new warehouse only (the old one stays off the screens)
  try {
    const rows = await loadStockBalances(["warehouse", "in", warehouses]);
    const byItem = new Map<string, { qty: number; uom: string }>();
    for (const row of rows) {
      const item = byItem.get(row.item_code) ?? { qty: 0, uom: row.stock_uom };
      item.qty += row.balance_qty;
      byItem.set(row.item_code, item);
    }
    const items = Array.from(byItem, ([itemCode, { qty, uom }]) => ({
      itemCode,
      name: retailItemName(itemCode),
      qty: Math.round(qty * 10) / 10,
      unit: shortUnit(SHORT_UNITS[uom] ?? uom),
      kind: retailKind(itemCode, uom),
    }))
      .filter((item) => item.qty !== 0)
      .sort((a, b) => b.qty - a.qty);
    // المعبأ بالباكت والشكاير لوحدها، والباقي (أكياس...) في السطور بس - packets and sacks apart; others only in the rows
    const sum = (list: typeof items, value: (item: (typeof items)[number]) => number) =>
      Math.round(list.reduce((total, item) => total + value(item), 0) * 10) / 10;
    lastRetail = {
      packets: sum(items.filter((i) => i.kind === "packaged"), (i) => packetsOf(i.itemCode, i.qty)),
      sacks: sum(items.filter((i) => i.kind === "sacks"), (i) => i.qty),
      items,
    };
    results.push({ fromErp: true, failed: false });
  } catch (error) {
    console.error("[erp] retail warehouse failed:", error instanceof Error ? error.message : error);
    results.push({ fromErp: true, failed: true, stale: lastRetail !== null, error: errorText(error) });
  }
  return lastRetail;
}

// أرصدة المخازن: طلب واحد لكل الأصناف المربوطة في كل تحديث، وكل رقم بيجمع الصفوف بتاعته
// Stock: one balance load for every mapped item per refresh, then each number sums its own rows
function stockLoader(results: ErpStatus[]) {
  let request: Promise<BalanceRow[]> | undefined;
  const balances = () => (request ??= loadStockBalances());
  const rowsFor = (rows: BalanceRow[], mapping: StockMapping, excluded: string[]) =>
    rows.filter(
      (row) =>
        mapping.itemCodes.includes(row.item_code) &&
        (mapping.warehouses.length === 0 || mapping.warehouses.includes(row.warehouse)) &&
        !excluded.includes(row.warehouse)
    );

  return {
    // الكمية متقربة: decimals = 0 للمعبأ والشكاير ومواد التعبئة، 1 للخشب
    // Quantity, rounded: decimals = 0 for packaged / sacks / packaging, 1 for wood
    // excluded = مخازن مش بتتحسب (عربيات المعبأ) - warehouses left out (vehicles, for packaged)
    async quantity(key: string, field: ConfigErpStockItem | undefined, manual: number, decimals = 0, excluded: string[] = []) {
      const result = await erpNumber(key, field ?? { source: "manual" }, manual, async (mapping: StockMapping) => {
        const total = rowsFor(await balances(), mapping, excluded).reduce((sum, row) => sum + row.balance_qty, 0);
        const factor = 10 ** decimals;
        return Math.round(total * factor) / factor;
      });
      results.push(result);
      return result.value;
    },
    // الوحدة من ERPNext (stock_uom)، ولو فشل آخر وحدة نجحت أو وحدة الكونفج - ERPNext unit, else last good, else config
    async unit(key: string, field: ConfigErpStockItem | undefined, manual: string) {
      if (field?.source !== "erp") return manual;
      try {
        const uom = (await balances()).find((row) => field.itemCodes.includes(row.item_code))?.stock_uom;
        if (uom) lastUnit.set(key, SHORT_UNITS[uom] ?? uom);
      } catch {
        // الغلط بيتسجل مع الكمية - the error is logged with the quantity
      }
      return lastUnit.get(key) ?? manual;
    },
  };
}

function packagedVariantTitle(product: string, variant: string): string | undefined {
  const field = dashboardConfig.erp.stock.packaged[product]?.[variant];
  return field?.source === "erp" ? itemShortName(field.itemCodes[0]) : undefined;
}

export async function getDashboardData(): Promise<DashboardData> {
  const config = dashboardConfig.data;
  const erp = dashboardConfig.erp;
  const rawMaterials = config.stock.rawMaterials;
  const totals = todayTotals();
  const results: ErpStatus[] = [];
  const stock = stockLoader(results);
  const firstWood = Object.values(erp.stock.wood).find((field) => field.source === "erp");
  const distributorsPageEnabled = dashboardConfig.pages.list.some((page) => page.id === "distributors" && page.enabled !== false);

  // كل الطلبات مع بعض في نفس الوقت - every request runs in parallel
  let treasuryStatus: SectionStatus = "ok";
  const [treasury, packaged, sacks, wood, packaging, today, erpKilns, charity, sales, distributors, wallets, retail] = await Promise.all([
    Promise.all([
      erpNumber("treasury.balance", erp.treasury.balance, config.treasury.balance,
        ({ account }) => balanceOn(account)),
      erpNumber("treasury.incomingToday", erp.treasury.incomingToday, config.treasury.incomingToday,
        async ({ account }) => (await totals(account)).debit),
      erpNumber("treasury.outgoingToday", erp.treasury.outgoingToday, config.treasury.outgoingToday,
        async ({ account }) => (await totals(account)).credit),
    ]).then((numbers) => {
      results.push(...numbers);
      const failed = numbers.filter((n) => n.failed);
      if (failed.some((n) => !n.stale)) treasuryStatus = "missing";
      else if (failed.length > 0) treasuryStatus = "stale";
      return numbers.map((n) => n.value);
    }),
    Promise.all(
      config.stock.packaged.map(async (product: ConfigPackagedProduct, index: number) => ({
        id: ["quarter", "half", "kilo", "2kg", "3kg"][index] ?? `product-${index + 1}`,
        name: product.name,
        title: product.title,
        unit: product.unit,
        image: product.image,
        minimumThreshold: minimumOf(stockMinimums.packaged, product.name),
        variants: await Promise.all(
          product.variants.map(async (variant: ConfigVariant) => ({
            label: variant.label,
            // الاسم من كود الصنف نفسه (باكت صغير ← صغير)، مش من "عادي / كامل" - the name comes from the item's code, not the key
            title: product.title && product.variants.length > 1 ? packagedVariantTitle(product.name, variant.label) : undefined,
            minimumThreshold: minimumOf(stockMinimums.packaged, product.name, { variant: variant.label }),
            quantity: await stock.quantity(`packaged.${product.name}.${variant.label}`,
              erp.stock.packaged[product.name]?.[variant.label], variant.quantity, 0,
              // الرئيسي = من غير العربيات ومن غير القطاعي - MAIN = without vehicles and retail
              [...erp.stock.excludedWarehouses, ...erp.stock.retailWarehouses]),
          }))
        ),
      }))
    ),
    Promise.all(
      config.stock.sacks.map(async (sack: ConfigSack, index: number) => ({
        id: ["orange", "mango", "casuarina"][index] ?? `sack-${index + 1}`,
        name: sack.name,
        unit: sack.unit,
        minimumThreshold: minimumOf(stockMinimums.sacks, sack.name),
        variants: await Promise.all(
          sack.variants.map(async (variant: ConfigVariant) => ({
            label: variant.label,
            minimumThreshold: minimumOf(stockMinimums.sacks, sack.name, { variant: variant.label }),
            // الرئيسي = من غير القطاعي ومن غير العربيات - MAIN = without retail and vehicle warehouses
            // القطاعي بيظهر في كارت مخزن القطاعي بس - retail shows only on the retail warehouse card
            quantity: await stock.quantity(`sacks.${sack.name}.${variant.label}`,
              erp.stock.sacks[sack.name]?.[variant.label], variant.quantity, 0,
              [...erp.stock.excludedWarehouses, ...erp.stock.retailWarehouses]),
          }))
        ),
        icon: ["🍊", "🥭", "🌲"][index],
      }))
    ),
    (async () => ({
      unit: await stock.unit("wood", firstWood, rawMaterials.wood.unit),
      types: await Promise.all(
        rawMaterials.wood.types.map(async (type: ConfigWoodType, index: number) => ({
          id: `wood-${index + 1}`,
          name: type.name,
          ...(type.subTypes
            ? {
                minimumThreshold: minimumOf(stockMinimums.wood, type.name),
                subTypes: await Promise.all(
                  type.subTypes.map(async (sub: ConfigWoodSubType) => ({
                    name: sub.name,
                    quantity: await stock.quantity(`wood.${sub.name}`, erp.stock.wood[sub.name], sub.quantity, 1, erp.stock.retailWarehouses),
                    minimumThreshold: minimumOf(stockMinimums.wood, type.name, { subType: sub.name }),
                  }))
                ),
              }
            : {
                quantity: await stock.quantity(`wood.${type.name}`, erp.stock.wood[type.name], type.quantity ?? 0, 1, erp.stock.retailWarehouses),
                minimumThreshold: minimumOf(stockMinimums.wood, type.name),
              }),
        }))
      ),
    }))(),
    Promise.all(
      rawMaterials.packaging.map(async (item: ConfigPackagingItem, index: number) => ({
        id: `packaging-${index + 1}`,
        title: item.title,
        name: item.name,
        unit: await stock.unit(`packaging.${item.name}`, erp.stock.packaging[item.name], item.unit),
        quantity: await stock.quantity(`packaging.${item.name}`, erp.stock.packaging[item.name], item.quantity, 0, erp.stock.retailWarehouses),
        minimumThreshold: minimumOf(stockMinimums.packaging, item.name),
        icon: item.icon,
      }))
    ),
    // طلب حضور واحد لكل الكروت - one attendance request for every card
    erpSection("attendance", true, loadTodayAttendance, results),
    erpSection("kilns", erp.kilns.source === "erp", loadKilns, results),
    charitySection(results),
    // المبيعات: كاش 60 ثانية (sales.cacheSeconds) - sales: cached for sales.cacheSeconds
    salesRepsSection(results),
    // الموزعين: مفيش طلب لـ ERPNext لو الصفحة متوقفة - distributors: no ERPNext request while the page is disabled
    distributorsPageEnabled ? distributorsSection(results) : null,
    // الخزن والمحافظ: كاش 10 ثواني (wallets.cacheSeconds) - wallets: cached for wallets.cacheSeconds
    walletsSection(results),
    retailSection(results),
  ]);
  const [balance, incomingToday, outgoingToday] = treasury;

  // "غير متصل" بس لو كل أرقام ERPNext فشلت - offline only when every ERPNext number failed
  const erpNumbers = results.filter((n) => n.fromErp);
  const erpOffline = erpNumbers.length > 0 && erpNumbers.every((n) => n.failed);

  // الأفران من ERPNext، ولو مفيش من الكونفج، والأعداد من القايمة - kilns from ERPNext (else config); counts from the list
  const kilns = erpKilns.value ?? config.kilns;
  const workingCount = kilns.filter((k: ConfigKiln) => k.status === "working").length;
  const maintenanceCount = kilns.filter((k: ConfigKiln) => k.status === "maintenance").length;
  const stoppedCount = kilns.filter((k: ConfigKiln) => k.status === "stopped").length;

  return {
    attendance: buildAttendance(today.value),
    stock: { packaged, sacks, retail, rawMaterials: { wood, packaging } },
    kilns: {
      working: workingCount,
      maintenance: maintenanceCount,
      stopped: stoppedCount,
      total: kilns.length,
      kilns: kilns.map((kiln: ConfigKiln, index: number) => ({
        id: `kiln-${index + 1}`,
        name: kiln.name,
        status: kiln.status,
      })),
    },
    treasury: {
      balance,
      incomingToday,
      outgoingToday,
    },
    charity,
    sales,
    distributors,
    wallets,
    updatedAt: new Date().toISOString(),
    erpOffline,
    sections: { attendance: today.status, treasury: treasuryStatus, kilns: erpKilns.status },
    erpErrors: Array.from(new Set(results.flatMap((r) => (r.error ? [r.error] : [])))),
  };
}
