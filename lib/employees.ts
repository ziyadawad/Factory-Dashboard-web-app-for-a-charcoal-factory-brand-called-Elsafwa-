// 👤 الموظفين: ERPNext Employee هو المصدر الوحيد (صفحة الحضور + ورق الـ HR). القراية لايف، والكتابة بخانات محددة، والمسح لللي ساب الشغل ومفيش عليه سجلات بس
// Employees: the ERPNext Employee is the single source (the attendance page + the HR papers). Live reads, allow-listed
// writes, and a delete only for one who left and has no records
import { dashboardConfig } from "@/config/dashboard.config";
import { attendanceDetails } from "./attendance-details";
import { cairoToday, isDay } from "./cairo-day";
import { loadTodayAttendance, normalizeArabic, splitBySection } from "./data-source";
import { sectionValues, setEmployeeSection } from "./employee-section";
import { hiddenEmployees, hideEmployees, requiredLists, saveRequired, sectionKey, showEmployee } from "./employee-extras";
import { erpCreateEmployee, erpDelete, ErpError, erpFileContent, erpGet, erpPost, ErpUnavailableError, erpUpdateEmployee, erpUploadEmployeeFile } from "./erp";
import { DEFAULT_DOCS, DOC_TYPES, docName, docTitle, fileNameOf, MAX_FILE, missingDocs, readFileName, readNationalId, requiredDocs, removedText, uniqueDocs, type EmployeeFile, type EmployeeForm, type EmployeeProfile, type RosterPayload } from "./employees-types";
import { toEnglishDigits } from "./format";
import { HR_SECTIONS } from "./hr-daily-types";
import { renameInSheet, reopenInSheet, sheetSections, syncSheet } from "./hr-daily";
import { isSection, markedSection, sectionFromPage, sectionLabel } from "./hr-sections";

export class EmployeeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
export interface Rights {
  edit: boolean; // إضافة / تعديل / نقل / إيقاف - create / edit / move / deactivate
  files: boolean; // الملفات القانونية + التليفون والرقم القومي - legal files + phone and national ID
  salary: boolean;
}
const RATE = dashboardConfig.salaries.dailyRateField;
interface Emp {
  name: string;
  employee_name: string | null;
  status: string;
  designation: string | null;
  branch: string | null;
  attendance_device_id: string | null;
  bio: string | null;
  image: string | null;
  gender: string | null;
  relieving_date: string | null;
  date_of_joining: string | null;
  date_of_birth: string | null;
  cell_number: string | null;
  passport_number: string | null;
  ctc: number | null;
  [key: string]: unknown;
}
const list = async <T,>(doctype: string, fields: string[], filters: unknown[] = [], extra: Record<string, string | number> = {}) =>
  (await erpGet<{ data: T[] }>(`/api/resource/${doctype}`, { fields: JSON.stringify(fields), filters: JSON.stringify(filters), limit_page_length: 0, ...extra })).data;
const clean = (v: unknown, max = 140) => toEnglishDigits(String(v ?? "")).replace(/\s+/g, " ").trim().slice(0, max);
const nameOf = (e: Pick<Emp, "name" | "employee_name">) => clean(e.employee_name) || e.name;
// نسخة الصورة: بتتغير لما الصورة تتغير (من غير ما نطلع اللينك) - the photo's version: changes with the photo (without exposing its URL)
const photoVersion = (image: string | null) => {
  if (!image || !/^\/(private\/)?files\//.test(image)) return null;
  let h = 5381;
  for (let i = 0; i < image.length; i++) h = ((h * 33) ^ image.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
async function employee(id: unknown): Promise<Emp> {
  const name = clean(id);
  if (!/^[\w\u0600-\u06FF .\-/]{2,140}$/.test(name)) throw new EmployeeError("الموظف غلط");
  try {
    return (await erpGet<{ data: Emp }>(`/api/resource/Employee/${encodeURIComponent(name)}`)).data;
  } catch (e) {
    if (e instanceof ErpError && /HTTP 404/.test(e.message)) throw new EmployeeError("الموظف ده مش موجود", 404);
    throw e;
  }
}

// ===== القايمة - the roster =====
interface FileRow { name: string; attached_to_name: string; attached_to_field: string | null; file_name: string; file_url: string; is_private: number; file_size: number | null; creation: string }
const FILE_FIELDS = ["name", "attached_to_name", "attached_to_field", "file_name", "file_url", "is_private", "file_size", "creation"];
const legalFiles = async (emp?: string) =>
  (await list<FileRow>("File", FILE_FIELDS, [["attached_to_doctype", "=", "Employee"], ["is_private", "=", 1], ...(emp ? [["attached_to_name", "=", emp]] : [])])).filter((f) => f.attached_to_field !== "image" && f.file_url?.startsWith("/private/files/"));

export async function roster(rights: Rights): Promise<RosterPayload> {
  const [employees, today, sheet, files, titles, hidden, required] = await Promise.all([
    list<Emp>("Employee", ["name", "employee_name", "status", "designation", "branch", "attendance_device_id", "bio", "image", "gender"]),
    loadTodayAttendance(),
    sheetSections(),
    rights.files ? legalFiles() : null,
    rights.edit ? list<{ name: string }>("Designation", ["name"]).catch(() => []) : [],
    hiddenEmployees(),
    rights.files ? requiredLists() : null,
  ]);
  const page = new Map<string, string>();
  for (const [key, people] of Object.entries(splitBySection(today))) for (const p of people) page.set(p.id, key);
  const first = new Map<string, string>();
  for (const c of today.checkins) {
    const t = String(c.time).slice(11, 16);
    if (!first.has(c.employee) || t < first.get(c.employee)!) first.set(c.employee, t);
  }
  const docs = new Map<string, ReturnType<typeof readFileName>[]>();
  for (const f of files ?? []) docs.set(f.attached_to_name, [...(docs.get(f.attached_to_name) ?? []), readFileName(f.file_name)]);
  const excluded = new Set<string>(dashboardConfig.attendance.excludedEmployees);
  const people = employees.filter((e) => !excluded.has(e.name) && (e.status === "Active" || !hidden.has(e.name))).map((e) => {
    const marked = markedSection(e.bio);
    const active = e.status === "Active";
    const section = marked ?? sheet.get(e.name) ?? (active ? sectionFromPage(page.get(e.name), e.branch) : null);
    const own = required?.get(e.name);
    const needs = required && active ? requiredDocs(own, section ? required.get(sectionKey(section)) : undefined, e.gender) : null;
    return {
      id: e.name, name: nameOf(e), title: clean(e.designation), active, pinned: !!marked, inSheet: sheet.has(e.name),
      section,
      code: clean(e.attendance_device_id) || null, photo: photoVersion(e.image), today: first.get(e.name) ?? null,
      ...(needs ? { required: needs, ownDocs: !!own, missing: missingDocs(needs, docs.get(e.name) ?? []) } : {}),
    };
  });
  people.sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const sectionDocs = required && Object.fromEntries(HR_SECTIONS.map((s) => [s.id, required.get(sectionKey(s.id)) ?? DEFAULT_DOCS]));
  return { canEdit: rights.edit, canFiles: rights.files, people, titles: titles.map((t) => t.name).sort((a, b) => a.localeCompare(b, "ar")), ...(sectionDocs ? { sectionDocs } : {}) };
}

// ===== الملف - the profile =====
// نفس أولوية صفحة المرتبات: هيكل المرتب، وبعدين ctc، وبعدين اليومية - the salaries page's priority: the structure, then ctc, then the daily rate
async function salaryOf(e: Emp): Promise<NonNullable<EmployeeProfile["salary"]>> {
  const [a] = await list<{ salary_structure: string; base: number | null; custom_allowance: number | null }>("Salary Structure Assignment", ["salary_structure", "base", "custom_allowance"], [["employee", "=", e.name], ["docstatus", "=", 1], ["from_date", "<=", cairoToday()]], { order_by: "from_date desc", limit_page_length: 1 });
  const structure = (a?.base ?? 0) + (a?.custom_allowance ?? 0);
  const rate = Number(e[RATE] ?? 0) || 0;
  const daily = !!a && (dashboardConfig.salaries.dailyStructures as readonly string[]).includes(a.salary_structure);
  if (!daily && structure > 0) return { kind: "monthly", amount: structure, fromStructure: true };
  if (!daily && Number(e.ctc) > 0) return { kind: "monthly", amount: Number(e.ctc), fromStructure: false };
  return rate > 0 || daily ? { kind: "daily", amount: rate, fromStructure: false } : { kind: "none", amount: 0, fromStructure: false };
}
export async function profile(id: unknown, rights: Rights): Promise<EmployeeProfile> {
  const e = await employee(id);
  const today = cairoToday();
  const active = e.status === "Active";
  const [punches, sheet, rows, salary, required] = await Promise.all([
    list<{ time: string }>("Employee Checkin", ["time"], [["employee", "=", e.name], ["time", ">=", `${today} 00:00:00`], ["time", "<=", `${today} 23:59:59`]]),
    sheetSections(),
    active ? loadTodayAttendance() : null,
    rights.salary ? salaryOf(e) : null,
    rights.files ? requiredLists() : null,
  ]);
  const key = rows && Object.entries(splitBySection(rows)).find(([, people]) => people.some((p) => p.id === e.name))?.[0];
  const m = key ? (await attendanceDetails(key as Parameters<typeof attendanceDetails>[0]).catch(() => null)) : null;
  const mine = m?.people.find((p) => p.id === e.name);
  const marked = markedSection(e.bio);
  const section = marked ?? sheet.get(e.name) ?? sectionFromPage(key || undefined, e.branch);
  return {
    id: e.name, name: nameOf(e), title: clean(e.designation), active, pinned: !!marked, section,
    required: required && requiredDocs(required.get(e.name), section ? required.get(sectionKey(section)) : undefined, e.gender),
    leftOn: active ? null : e.relieving_date, code: clean(e.attendance_device_id) || null, joined: e.date_of_joining, photo: photoVersion(e.image),
    punches: punches.map((p) => String(p.time).slice(11, 16)).sort(),
    month: m && mine ? { month: m.month, present: mine.presentDays, absent: mine.absentDays, leave: mine.leaveDays, absentDates: mine.absentDates } : null,
    salary,
    private: rights.files ? { phone: clean(e.cell_number) || null, nationalId: clean(e.passport_number) || null, birth: e.date_of_birth, gender: e.gender } : null,
    canEdit: rights.edit, canFiles: rights.files,
  };
}
export async function photo(id: unknown): Promise<{ bytes: ArrayBuffer; type: string }> {
  const e = await employee(id);
  if (!photoVersion(e.image)) throw new EmployeeError("مفيش صورة", 404);
  const file = await erpFileContent(e.image!);
  const kind = sniff(file.bytes);
  if (!kind || kind.ext === "pdf") throw new EmployeeError("مفيش صورة", 404);
  return { bytes: file.bytes, type: kind.type };
}

// ===== الكتابة - writing =====
const FIELD_NAMES: Record<string, string> = {
  first_name: "الاسم", designation: "الوظيفة", bio: "القسم", branch: "المصنع", date_of_joining: "تاريخ التعيين", ctc: "المرتب", [RATE]: "اليومية", cell_number: "التليفون", passport_number: "الرقم القومي",
  date_of_birth: "تاريخ الميلاد", gender: "النوع", attendance_device_id: "كود البصمة",
};
// الفورم ← خانات ERPNext (بعد الفحص). now = الموظف قبل التعديل - the form → ERPNext fields (checked). now = the employee before an edit
function valuesOf(form: Partial<EmployeeForm>, now: Emp | null, rights: Rights): Record<string, unknown> {
  const name = clean(form.name, 100);
  if (name.split(" ").length < 2 || name.length < 5) throw new EmployeeError("اكتب الاسم كامل (اسمين على الأقل)");
  if (!isSection(form.section)) throw new EmployeeError("اختار القسم");
  if (!isDay(form.joined)) throw new EmployeeError("تاريخ التعيين غلط");
  const code = clean(form.code, 12).replace(/^0+(?=\d)/, "");
  if (code && !/^\d{1,9}$/.test(code)) throw new EmployeeError("كود البصمة أرقام بس");
  const title = clean(form.title);
  if (!title) throw new EmployeeError("اختار الوظيفة");
  const values: Record<string, unknown> = { first_name: name, middle_name: "", last_name: "", designation: title, date_of_joining: form.joined, attendance_device_id: code || null };
  if (!now || markedSection(now.bio) !== form.section) Object.assign(values, sectionValues(form.section, now ?? {}));
  if (!now || rights.files) {
    const nid = clean(form.nationalId).replace(/\s/g, "");
    const same = !!now && nid === clean(now.passport_number);
    const read = nid && !same ? readNationalId(nid) : null;
    if (nid && !same && !read) throw new EmployeeError("الرقم القومي غلط — لازم 14 رقم صح");
    const birth = read?.birth ?? form.birth;
    const gender = read?.gender ?? form.gender;
    if (!isDay(birth) || birth > cairoToday()) throw new EmployeeError("اكتب الرقم القومي أو تاريخ الميلاد");
    if (gender !== "Male" && gender !== "Female") throw new EmployeeError("اختار النوع (ذكر / أنثى)");
    if (birth >= form.joined) throw new EmployeeError("تاريخ التعيين قبل تاريخ الميلاد");
    const phone = clean(form.phone, 20).replace(/[\s-]/g, "");
    if (phone && !/^(\+?20|0)1\d{9}$/.test(phone) && phone !== clean(now?.cell_number)) throw new EmployeeError("رقم الموبايل غلط (01xxxxxxxxx)");
    Object.assign(values, { passport_number: nid, date_of_birth: birth, gender, cell_number: phone });
  }
  if (!now || rights.salary) {
    const raw = clean(form.amount, 12);
    const amount = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000 || (form.pay !== "monthly" && form.pay !== "daily")) throw new EmployeeError("المرتب غلط");
    Object.assign(values, { ctc: form.pay === "monthly" ? amount : 0, [RATE]: form.pay === "daily" ? amount : 0 });
  }
  return values;
}
const same = (a: unknown, b: unknown) => (typeof a === "number" ? a === (Number(b) || 0) : clean(a, 5000) === clean(b, 5000));
// كود البصمة لموظف واحد بس (حتى اللي ساب الشغل) - a device code belongs to one employee only (even one who left)
async function checkFree(values: Record<string, unknown>, except: string | null, fresh: boolean) {
  const all = await list<Emp>("Employee", ["name", "employee_name", "status", "attendance_device_id", "passport_number"]);
  const others = all.filter((e) => e.name !== except);
  // متسجل على حد ساب الشغل ومستخبي؟ بيرجع لقايمة «سابوا الشغل» عشان يتفتح - held by someone who left and is hidden? back to the list, so
  // the profile can be opened
  const reveal = async (e: Emp) => void (e.status !== "Active" && (await showEmployee(e.name)));
  const code = clean(values.attendance_device_id);
  const byCode = code && others.find((e) => clean(e.attendance_device_id).replace(/^0+(?=\d)/, "") === code);
  if (byCode) await reveal(byCode);
  if (byCode) throw new EmployeeError(`كود البصمة ${code} مستخدم مع ${nameOf(byCode)}${byCode.status === "Active" ? "" : " (ساب الشغل — امسح الكود من ملفه الأول)"}`, 409);
  const nid = clean(values.passport_number);
  const byNid = nid && others.find((e) => clean(e.passport_number) === nid);
  if (byNid) await reveal(byNid);
  if (byNid) throw new EmployeeError(`الرقم القومي ده متسجل لـ ${nameOf(byNid)}`, 409);
  const name = normalizeArabic(String(values.first_name));
  const byName = fresh && others.find((e) => normalizeArabic(nameOf(e)) === name);
  if (byName) await reveal(byName);
  if (byName) throw new EmployeeError(`${nameOf(byName)} متسجل قبل كده${byName.status === "Active" ? "" : " (موقوف — رجّعه من ملفه)"} — لو حد تاني زوّد اسم`, 409);
}
async function checkTitle(title: unknown, now: Emp | null) {
  if (now && clean(now.designation) === title) return;
  const [found] = await list<{ name: string }>("Designation", ["name"], [["name", "=", title]]);
  if (!found) throw new EmployeeError("الوظيفة دي مش في ERPNext — اختار من القايمة");
}
// السجل في الشيت بيتظبط بعد ERPNext؛ لو قاعدة البيانات واقفة بيتظبط لوحده أول ما الورق يتفتح
// The papers' row follows ERPNext; if the database is down it is fixed by itself the next time the papers open
const settle = (work: () => Promise<unknown>) => work().catch((e) => console.error("[employees] sheet sync:", e instanceof Error ? e.message : e));

export interface Written { id: string; summary: string; before?: unknown; after?: unknown; data?: object }
export async function writeEmployee(body: Record<string, unknown>, rights: Rights, by: string): Promise<Written> {
  const form = (body.form && typeof body.form === "object" ? body.form : {}) as Partial<EmployeeForm>;
  switch (body.action) {
    case "create": {
      const values = valuesOf(form, null, { ...rights, files: true, salary: true });
      await checkTitle(values.designation, null);
      await checkFree(values, null, true);
      const made = await erpCreateEmployee({ ...values, status: "Active" });
      await settle(() => syncSheet(by));
      return { id: made.name, summary: `➕ موظف جديد: ${values.first_name} — ${values.designation} — ${sectionLabel(String(form.section))}${values.attendance_device_id ? ` — كود ${values.attendance_device_id}` : ""}` };
    }
    case "edit": {
      const now = await employee(body.id);
      const all = valuesOf(form, now, rights);
      const oldName = nameOf(now);
      if (same(all.first_name, oldName)) for (const f of ["first_name", "middle_name", "last_name"]) delete all[f]; // الاسم زي ما هو - the name is unchanged
      const values = Object.fromEntries(Object.entries(all).filter(([f, v]) => f === "middle_name" || f === "last_name" || !same(v, now[f])));
      if (!Object.keys(values).length) throw new EmployeeError("مفيش حاجة اتغيرت");
      if ("designation" in values) await checkTitle(values.designation, now);
      await checkFree({ first_name: all.first_name ?? oldName, attendance_device_id: values.attendance_device_id, passport_number: values.passport_number }, now.name, false);
      await erpUpdateEmployee(now.name, values);
      await settle(async () => {
        await renameInSheet(now.name, { name: oldName, title: clean(now.designation) }, { name: clean(values.first_name ?? oldName), title: clean(values.designation ?? now.designation) });
        await syncSheet(by);
      });
      return { id: now.name, summary: `✏️ ${oldName}: ${Object.keys(values).filter((f) => FIELD_NAMES[f]).map((f) => FIELD_NAMES[f]).join("، ")}` };
    }
    case "move": {
      if (!isSection(body.section)) throw new EmployeeError("اختار القسم");
      const now = await employee(body.id);
      if (now.status !== "Active") throw new EmployeeError("الموظف ده موقوف");
      const from = markedSection(now.bio) ?? (await sheetSections()).get(now.name) ?? null;
      await setEmployeeSection(now.name, body.section);
      await settle(() => syncSheet(by));
      return { id: now.name, summary: `🔀 ${nameOf(now)}: ${from ? sectionLabel(from) : "من غير قسم"} ← ${sectionLabel(body.section)}`, before: { section: from }, after: { section: body.section } };
    }
    case "leave": {
      const now = await employee(body.id);
      if (now.status !== "Active") throw new EmployeeError("الموظف ده موقوف قبل كده", 409);
      if (!isDay(body.day) || body.day > cairoToday()) throw new EmployeeError("آخر يوم شغل غلط");
      if (now.date_of_joining && body.day < now.date_of_joining) throw new EmployeeError("آخر يوم شغل قبل تاريخ التعيين");
      await erpUpdateEmployee(now.name, { status: "Left", relieving_date: body.day });
      await settle(() => syncSheet(by));
      return { id: now.name, summary: `⛔ إيقاف ${nameOf(now)} — آخر يوم ${body.day}`, before: { status: now.status }, after: { status: "Left", day: body.day } };
    }
    case "back": {
      const now = await employee(body.id);
      if (now.status === "Active") throw new EmployeeError("الموظف ده شغال", 409);
      await erpUpdateEmployee(now.name, { status: "Active", relieving_date: null });
      await settle(async () => (await reopenInSheet(now.name), await syncSheet(by)));
      await showEmployee(now.name);
      return { id: now.name, summary: `✅ رجوع ${nameOf(now)} للشغل`, before: { status: now.status }, after: { status: "Active" } };
    }
    // ⚙️ الملفات المطلوبة من موظف أو من قسم. docs = null: يرجع للعادي - the papers a person or a section needs; docs = null: back to the usual
    case "docs": {
      if (!rights.files) throw new EmployeeError("🔒 الملفات القانونية مش مسموحة", 403);
      const forSection = isSection(body.section) ? body.section : null;
      const now = forSection ? null : await employee(body.id);
      if (body.docs !== null && (!Array.isArray(body.docs) || body.docs.length > 25)) throw new EmployeeError("القايمة غلط");
      const docs = body.docs === null ? null : uniqueDocs(body.docs as unknown[]);
      const key = forSection ? sectionKey(forSection) : now!.name;
      const was = (await requiredLists()).get(key) ?? null;
      await saveRequired(key, docs, by);
      const who = forSection ? `قسم ${sectionLabel(forSection)}` : nameOf(now!);
      return { id: now?.name ?? "", summary: `⚙️ الملفات المطلوبة — ${who}: ${docs ? docs.map(docName).join("، ") || "ولا ملف" : forSection ? "القايمة العادية" : "زي القسم"}`, before: { docs: was }, after: { docs } };
    }
    case "remove":
      return removeLeft(body.ids, by);
    // ↩️ رجوع اللي اتخبى لقايمة «سابوا الشغل» - bring a hidden one back to the "left" list
    case "show": {
      const now = await employee(body.id);
      if (!(await showEmployee(now.name)).length) throw new EmployeeError("الموظف ده مش مستخبي", 409);
      return { id: now.name, summary: `↩️ ${nameOf(now)} رجع لقايمة «سابوا الشغل»` };
    }
    default:
      throw new EmployeeError("الطلب مش معروف");
  }
}

// ===== 🗑️ مسح اللي سابوا الشغل - removing those who left =====
// مفيش عليه ولا سجل = بيتمسح من ERPNext. عليه سجلات (حتى الملغية) أو ملفات، أو ERPNext رفض = بيفضل Left هناك وبيستخبى من الداشبورد بس
// No record at all = deleted from ERPNext. Has records (even cancelled) or files, or ERPNext refuses = stays Left there, hidden here only
const RECORDS: [doctype: string, field: string, extra?: unknown[]][] = [
  ...["Attendance", "Employee Checkin", "Salary Slip", "Salary Structure Assignment", "Additional Salary", "Expense Claim", "Leave Application", "Attendance Request", "Shift Assignment", "Timesheet", "Sales Person", "Driver"].map((d): [string, string] => [d, "employee"]),
  ["Payment Entry", "party", ["party_type", "=", "Employee"]],
  ["GL Entry", "party", ["party_type", "=", "Employee"]],
  ["File", "attached_to_name", ["attached_to_doctype", "=", "Employee"]],
];
async function withRecords(ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < RECORDS.length; i += 5)
    await Promise.all(
      RECORDS.slice(i, i + 5).map(async ([doctype, field, extra]) => {
        // POST: القايمة ممكن تبقى أطول من اللينك - POST: the ids may be longer than a URL allows
        const { message } = await erpPost<{ message: Record<string, string>[] }>("/api/method/frappe.client.get_list", { doctype, fields: [field], filters: [[field, "in", ids], ...(extra ? [extra] : [])], group_by: field, limit_page_length: 0 });
        for (const row of message ?? []) found.add(row[field]);
      })
    );
  return found;
}
const REMOVE_MS = 25_000; // الباقي في طلب تاني - the rest goes in another request
async function removeLeft(raw: unknown, by: string): Promise<Written> {
  const ids = Array.from(new Set((Array.isArray(raw) ? raw : []).map((x) => clean(x)).filter(Boolean)));
  if (!ids.length || ids.length > 1000) throw new EmployeeError("اختار الموظفين");
  const started = Date.now();
  const all = new Map((await list<Emp>("Employee", ["name", "employee_name", "status"])).map((e) => [e.name, e]));
  const people = ids.map((id) => all.get(id)).filter((e): e is Emp => !!e); // اتمسح قبل كده = خلاص - already gone = done
  const working = people.find((e) => e.status !== "Left");
  if (working) throw new EmployeeError(`${nameOf(working)} لسه شغال — المسح لللي سابوا الشغل بس`, 409);
  const recorded = people.length ? await withRecords(people.map((e) => e.name)) : new Set<string>();
  const hidden = people.filter((e) => recorded.has(e.name));
  if (hidden.length) await hideEmployees(hidden.map((e) => e.name), by);
  const clear = people.filter((e) => !recorded.has(e.name));
  const deleted: Emp[] = [];
  const failed: Emp[] = [];
  const rest: string[] = [];
  let reason = "";
  for (const [i, e] of Array.from(clear.entries())) {
    if (Date.now() - started > REMOVE_MS) {
      rest.push(...clear.slice(i).map((x) => x.name));
      break;
    }
    if (i) await new Promise((r) => setTimeout(r, 400)); // واحد واحد - one by one
    try {
      await erpDelete("Employee", e.name);
      await saveRequired(e.name, null, by);
      deleted.push(e);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      console.error("[employees] delete refused:", e.name, text);
      // 417 / 409 = عليه حاجة مربوطة (ERPNext LinkExistsError) - something is linked to it
      if (!(error instanceof ErpUnavailableError) && /HTTP (409|417)/.test(text)) {
        await hideEmployees([e.name], by);
        hidden.push(e);
      } else {
        failed.push(e);
        reason = /HTTP 403/.test(text) ? "ERPNext مش سامح لليوزر يمسح" : "ERPNext ما ردش";
      }
    }
  }
  const counts = { deleted: deleted.length, hidden: hidden.length, failed: failed.length, reason, rest };
  const names = (list: Emp[]) => list.map(nameOf);
  return { id: people.length === 1 ? people[0].name : "", summary: `🗑️ ${people.length === 1 ? `${nameOf(people[0])}: ` : ""}${removedText(counts)}`, before: { deleted: names(deleted), hidden: names(hidden), failed: names(failed) }, data: counts };
}

// ===== 📁 الملفات - the files =====
// النوع من محتوى الملف نفسه مش من اسمه - the kind comes from the bytes, not the name
export function sniff(bytes: ArrayBuffer): { ext: string; type: string } | null {
  const b = Array.from(new Uint8Array(bytes.slice(0, 12)));
  const text = String.fromCharCode(...b);
  if (text.startsWith("%PDF")) return { ext: "pdf", type: "application/pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (text.startsWith("\x89PNG")) return { ext: "png", type: "image/png" };
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return { ext: "webp", type: "image/webp" };
  return null;
}
async function readUpload(file: unknown): Promise<{ bytes: ArrayBuffer; ext: string; type: string }> {
  if (!(file instanceof Blob) || !file.size) throw new EmployeeError("اختار الملف");
  if (file.size > MAX_FILE) throw new EmployeeError("الملف أكبر من 4 ميجا — صغّره أو صوّره بالموبايل", 413);
  const bytes = await file.arrayBuffer();
  const kind = sniff(bytes);
  if (!kind) throw new EmployeeError("النوع ده مش مدعوم — PDF أو صورة (JPG / PNG)", 415);
  return { bytes, ...kind };
}
const key = () => Math.random().toString(36).slice(2, 8);
export async function files(emp: unknown): Promise<EmployeeFile[]> {
  const e = await employee(emp);
  return (await legalFiles(e.name))
    .map((f) => ({ id: f.name, ...readFileName(f.file_name), at: String(f.creation).slice(0, 10), image: /\.(jpe?g|png|webp)$/i.test(f.file_url), size: Number(f.file_size) || 0 }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
export async function addFile(form: FormData): Promise<Written> {
  const e = await employee(form.get("id"));
  const type = DOC_TYPES.find((d) => d.id === form.get("type"))?.id;
  if (!type) throw new EmployeeError("اختار نوع الملف");
  const expires = clean(form.get("expires"), 10) || null;
  if (expires && !isDay(expires)) throw new EmployeeError("تاريخ الانتهاء غلط");
  const note = clean(form.get("note"), 60);
  if (type === "other" && !note) throw new EmployeeError("اكتب ده ملف إيه في الملاحظة");
  const f = await readUpload(form.get("file"));
  try {
    await erpUploadEmployeeFile(e.name, { name: fileNameOf(type, expires, note, key(), f.ext), type: f.type, bytes: f.bytes });
  } catch (error) {
    // ERPNext بيفتح الـ PDF بنفسه - ERPNext opens the PDF itself
    if (f.ext === "pdf" && /pdf|decrypt/i.test(error instanceof Error ? error.message.replace(/\/api\/\S+/, "") : "")) throw new EmployeeError("ملف الـ PDF تالف أو مقفول بباسورد — ارفع نسخة تانية أو صورة", 422);
    throw error;
  }
  return { id: e.name, summary: `📁 ${nameOf(e)}: رفع ${docTitle(type)}${expires ? ` (تنتهي ${expires})` : ""}` };
}
export async function setPhoto(form: FormData): Promise<Written> {
  const e = await employee(form.get("id"));
  const f = await readUpload(form.get("file"));
  if (f.ext === "pdf") throw new EmployeeError("اختار صورة");
  const up = await erpUploadEmployeeFile(e.name, { name: `photo-${key()}.${f.ext}`, type: f.type, bytes: f.bytes }, "image");
  await erpUpdateEmployee(e.name, { image: up.file_url });
  return { id: e.name, summary: `🖼️ ${nameOf(e)}: صورة جديدة` };
}
export async function fileContent(id: unknown): Promise<{ bytes: ArrayBuffer; type: string; name: string }> {
  const name = clean(id);
  if (!/^[\w-]{5,140}$/.test(name)) throw new EmployeeError("الملف غلط");
  const [f] = await list<FileRow>("File", FILE_FIELDS, [["name", "=", name], ["attached_to_doctype", "=", "Employee"], ["is_private", "=", 1]]);
  if (!f) throw new EmployeeError("الملف مش موجود", 404);
  const file = await erpFileContent(f.file_url);
  return { bytes: file.bytes, type: sniff(file.bytes)?.type ?? "application/octet-stream", name: f.file_name };
}
