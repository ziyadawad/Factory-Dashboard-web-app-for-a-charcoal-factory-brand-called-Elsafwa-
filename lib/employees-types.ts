// 👤 ملفات الموظفين: شكل الداتا + قواعد الرقم القومي وأسماء الملفات القانونية. من غير أي import من السيرفر
// Employee profiles: the data's shape + the national-ID rules and the legal files' names. No server imports
import type { EmployeeDay } from "./types";
export const EMPLOYEES_API = "/api/employees";
export const EMPLOYEE_FILES_API = "/api/employees/files";
export const EMPLOYEE_PHOTO_API = "/api/employees/photo";

export interface RosterPerson {
  id: string;
  name: string;
  title: string;
  section: string | null; // قسم الورق - the papers' section
  pinned: boolean; // متسجل على الموظف في ERPNext - recorded on the ERPNext employee
  inSheet: boolean;
  code: string | null;
  active: boolean;
  photo: string | null; // نسخة الصورة - the photo's version
  today: string | null; // أول بصمة - the first punch
  required?: string[]; // الملفات المطلوبة منه (admin + enas) - the papers this person needs
  ownDocs?: boolean; // قايمته لوحده مش بتاعة القسم - their own list, not the section's
  missing?: string[]; // المطلوب اللي لسه ما اترفعش - required and not uploaded yet
}
export interface RosterPayload {
  canEdit: boolean;
  canDelete?: boolean; // 🗑️ المسح النهائي: الأدمن بس - the final delete: admins only
  canFiles: boolean;
  people: RosterPerson[];
  titles: string[];
  sectionDocs?: Record<string, string[]>; // المطلوب من كل قسم - the papers each section needs
}
export interface EmployeeProfile {
  id: string;
  name: string;
  title: string;
  section: string | null;
  pinned: boolean;
  active: boolean;
  leftOn: string | null;
  code: string | null;
  joined: string | null;
  photo: string | null;
  punches: string[]; // HH:mm النهارده - today's
  month: { month: string; present: number; absent: number; leave: number; absentDates: string[]; days: EmployeeDay[] } | null;
  // null = مش مسموح يشوفها - null = not allowed to see
  salary: { kind: "monthly" | "daily" | "none"; amount: number; fromStructure: boolean; base: number; extra: number; from: string | null } | null; // base + extra = الأساسي + البدل من هيكل المرتب - from the salary structure
  canPay: boolean; // 💰 تعديل المرتب: الأدمن بس - editing the salary: admins only
  required: string[] | null; // null = مش مسموح - null = not allowed
  private: { phone: string | null; nationalId: string | null; birth: string | null; gender: string | null } | null;
  canEdit: boolean;
  canFiles: boolean;
}
export interface EmployeeForm {
  name: string;
  title: string;
  section: string;
  joined: string;
  pay: "monthly" | "daily";
  amount: string;
  phone: string;
  nationalId: string;
  birth: string;
  gender: "Male" | "Female" | "";
  code: string;
}

// 🗑️ اللي سابوا الشغل: اللي هيتمسح لكل واحد، والمستندات المحاسبية اللي بتمنعه، وصلاحيات الـ API الناقصة (needs)
// Those who left: what would be deleted, the accounting documents that keep them, and the API permissions missing (needs)
export interface LinkedDoc { doctype: string; name: string; status: string; url: string | null; account: string; amount: number; cash: string } // cash = حساب الخزنة/الكاش/البنك/1350 اللي المستند لمسه - the cash / bank / 1350 account it touched
export interface LeftPerson { id: string; name: string; attendance: number; checkins: number; other: number; files: number; linked: LinkedDoc[]; needs: string[]; keep: KeepWhy | null; run: { others: number; active: number } | null; held: boolean }
// ليه بيفضل: cash = فلوس من خزنة/كاش/بنك/1350 · run = اسمه في مسيّر مرتبات مع ناس تانية (ERPNext بيرفض مسحه) · other = مستند تاني ماسكه
// Why they stay: cash = money through cash / bank / 1350 · run = named in a payroll run shared with others (ERPNext refuses the delete) · other = another document
export type KeepWhy = "cash" | "run" | "other"
export interface LeftReport { people: LeftPerson[] }
export interface Wiped { deleted: string[]; ids: string[]; linked: string[]; shared: string[]; held: string[]; blocked: string[]; failed: { name: string; reason: string }[]; rest: string[] }
export const wipedText = (r: Pick<Wiped, "deleted" | "linked" | "shared" | "held" | "blocked" | "failed">) =>
  [`اتمسح ${r.deleted.length}`, r.linked.length && `اتساب ${r.linked.length} (خزنة/كاش/مدينين)`, r.shared.length && `مسيّر مرتبات مشترك ${r.shared.length}`, r.held.length && `سايبهم بإيدك ${r.held.length}`, r.blocked.length && `ناقص صلاحية ${r.blocked.length}`, r.failed.length && `ما اتمسحش ${r.failed.length} (${r.failed[0].reason})`].filter(Boolean).join(" · ");

// ===== الرقم القومي - the national ID =====
// 14 رقم: القرن + YYMMDD + المحافظة + المسلسل (الرقم 13: فردي = ذكر) - century + YYMMDD + governorate + serial (digit 13: odd = male)
export function readNationalId(raw: string): { birth: string; gender: "Male" | "Female" } | null {
  if (!/^[23]\d{13}$/.test(raw)) return null;
  const birth = `${raw[0] === "2" ? "19" : "20"}${raw.slice(1, 3)}-${raw.slice(3, 5)}-${raw.slice(5, 7)}`;
  const at = new Date(`${birth}T00:00:00Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== birth || at.getTime() > Date.now()) return null;
  return { birth, gender: Number(raw[12]) % 2 ? "Male" : "Female" };
}

// ===== 📁 الملفات القانونية - the legal files =====
export type DocType = "birth" | "army" | "id" | "criminal" | "contract" | "degree" | "other";
export const DOC_TYPES: { id: DocType; title: string; required: boolean }[] = [
  { id: "id", title: "بطاقة", required: true },
  { id: "birth", title: "شهادة ميلاد", required: true },
  { id: "army", title: "شهادة الجيش", required: true }, // للرجالة بس - men only
  { id: "criminal", title: "فيش", required: true },
  { id: "contract", title: "عقد", required: true },
  { id: "degree", title: "مؤهل", required: true },
  { id: "other", title: "ملف تاني", required: false },
];
export const docTitle = (id: DocType) => DOC_TYPES.find((d) => d.id === id)!.title;
export interface EmployeeFile {
  id: string;
  type: DocType;
  note: string;
  expires: string | null;
  at: string;
  image: boolean;
  size: number;
}
export const MAX_FILE = 4_000_000; // حد Vercel للطلب 4.5MB - Vercel's request limit is 4.5 MB
// النوع والانتهاء والملاحظة في اسم الملف نفسه في ERPNext: «بطاقة ~ 2027-01-31 ~ ملاحظة ~ k3x9.pdf»
// The type, expiry and note live in the ERPNext file name itself
const clean = (s: string) => s.replace(/[\\/:*?"<>|~#%&\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
export const fileNameOf = (type: DocType, expires: string | null, note: string, key: string, ext: string) => `${docTitle(type)} ~ ${expires ?? "بدون انتهاء"} ~ ${clean(note).slice(0, 60) || "-"} ~ ${key}.${ext}`;
export function readFileName(name: string): { type: DocType; expires: string | null; note: string } {
  const [title, expires, note] = name.split("~").map((p) => p.trim());
  const type = DOC_TYPES.find((d) => d.title === title)?.id;
  if (!type || note === undefined) return { type: "other", expires: null, note: name }; // مرفوع من ERPNext - uploaded in ERPNext
  return { type, expires: /^\d{4}-\d{2}-\d{2}$/.test(expires) ? expires : null, note: note === "-" ? "" : note };
}
// ⚙️ الملفات المطلوبة: نوع من فوق، أو اسم مكتوب بإيد (بيترفع «ملف تاني» والملاحظة = الاسم) - required papers: a type above, or a typed
// name (uploaded as "other" with the name as its note)
export const DEFAULT_DOCS: string[] = DOC_TYPES.filter((d) => d.required).map((d) => d.id);
const fold = (s: string) => clean(s).replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
export const docName = (key: string) => DOC_TYPES.find((d) => d.id === key)?.title ?? key;
export function docKey(raw: unknown): string | null {
  const text = clean(String(raw ?? "")).slice(0, 40).trim();
  if (!text || text === "other") return null;
  return DOC_TYPES.find((d) => d.id !== "other" && (d.id === text || fold(d.title) === fold(text)))?.id ?? text;
}
export const uniqueDocs = (raw: unknown[]): string[] => raw.map(docKey).filter((k, i, all): k is string => !!k && all.findIndex((x) => !!x && fold(x) === fold(k)) === i);
// قايمة الموظف نفسه، أو قسمه، أو العادي (الجيش للرجالة بس في القوايم العامة) - the person's own list, else the section's, else the usual
// one (army service: men only in the shared lists)
export const requiredDocs = (own: string[] | undefined, section: string[] | undefined, gender: string | null | undefined): string[] =>
  own ?? (section ?? DEFAULT_DOCS).filter((d) => !(d === "army" && gender === "Female"));
export const missingDocs = (required: string[], have: Pick<EmployeeFile, "type" | "note">[]): string[] =>
  required.filter((key) => !have.some((f) => f.type === key || (f.type === "other" && fold(f.note) === fold(docName(key)))));
