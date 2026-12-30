// 🗑️ مسح اللي سابوا الشغل نهائي من ERPNext (الأدمن بس): نسخة احتياطية الأول، وبعدين حضوره وبصماته وإجازاته وورديّاته وملفاته،
// وبعدين الموظف نفسه. أي مستند محاسبي أو نوع تاني عليه (قسيمة مرتب، مصروف، دفعة، قيد، سلفة…) = بيفضل زي ما هو كله ومش بيتلمس منه حاجة
// Deleting those who left from ERPNext for good (admins only): a backup first, then the attendance, check-ins, leave / shift
// documents and files, then the employee. Any other document on them (salary slip, expense, payment, journal, advance…) = they stay whole and nothing of theirs is touched
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { backupsOf, saveBackup, saveRequired } from "./employee-extras";
import { EmployeeError, type Written } from "./employees";
import { wipedText, type LeftPerson, type LeftReport, type Wiped } from "./employees-types";
import { erpDeleteHrRecord, erpDelete, erpDocUrl, erpFileContent, erpGet, erpGetRaw, erpPost } from "./erp";

type Doc = Record<string, unknown> & { name: string };
// بالترتيب ده: البصمات الأول (مربوطة بالحضور) - in this order: the check-ins first (they link to the attendance)
const HR_DOCS = ["Additional Salary", "Salary Structure Assignment", "Employee Checkin", "Attendance", "Attendance Request", "Leave Application", "Compensatory Leave Request", "Leave Allocation", "Shift Request", "Shift Assignment"] as const;
const OWN = new Set<string>([...HR_DOCS, "Leave Ledger Entry"]); // دفتر الإجازات بيتمسح مع مستنده - the leave ledger goes with its document
const BULK = new Set<string>(["Attendance", "Employee Checkin"]); // من غير جداول جواها - no child tables
const PAY_DOCS = ["Salary Slip", "Expense Claim"];
const BUDGET_MS = 32_000; // الباقي في طلب تاني - the rest goes in another request
const PAUSE_MS = 120; // واحد واحد - one by one

const list = async (doctype: string, filters: unknown[], fields: string[]): Promise<Doc[]> =>
  (await erpPost<{ message: Doc[] | null }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0 })).message ?? [];
const text = (v: unknown) => String(v ?? "").trim();
const STATUS = ["مسودة", "معتمد", "ملغي"];

// 🔍 كل اللي سابوا الشغل (أو ids بس): اللي هيتمسح لكل واحد، والمستندات اللي بتمنع مسحه - everyone who left (or only ids): what
// would be deleted for each, and the documents that keep them
export async function leftReport(only?: string[]): Promise<LeftReport> {
  const people = await list("Employee", [["status", "=", "Left"], ...(only ? [["name", "in", only]] : [])], ["name", "employee_name"]);
  const ids = people.map((p) => p.name);
  const out = new Map<string, LeftPerson>(people.map((p) => [p.name, { id: p.name, name: text(p.employee_name) || p.name, attendance: 0, checkins: 0, other: 0, files: 0, linked: [], needs: [] }]));
  if (!ids.length) return { people: [] };
  const seen = new Set<string>();
  const link = (emp: unknown, doctype: string, name: string, status: unknown) => {
    const p = out.get(text(emp));
    const key = `${text(emp)}|${doctype}|${name}`;
    if (!p || seen.has(key)) return;
    seen.add(key);
    let url: string | null = null;
    try {
      url = erpDocUrl(doctype, name);
    } catch {}
    p.linked.push({ doctype, name, status: STATUS[Number(status)] ?? "", url });
  };
  const samples = new Map<string, Doc[]>(); // مستند معتمد وواحد عادي لكل نوع، لفحص الصلاحية - per type, for the permission check
  const mine = new Map<string, Set<string>>();
  const jobs: (() => Promise<unknown>)[] = [
    ...HR_DOCS.map((d) => async () => {
      const rows = await list(d, [["employee", "in", ids]], ["name", "employee", ...(d === "Employee Checkin" ? [] : ["docstatus"])]);
      samples.set(d, rows);
      for (const r of rows) {
        const p = out.get(text(r.employee));
        if (p) mine.set(p.id, (mine.get(p.id) ?? new Set()).add(d));
        if (p) p[d === "Attendance" ? "attendance" : d === "Employee Checkin" ? "checkins" : "other"]++;
      }
    }),
    ...PAY_DOCS.map((d) => async () => {
      for (const r of await list(d, [["employee", "in", ids]], ["name", "employee", "docstatus"])) link(r.employee, d, r.name, r.docstatus);
    }),
    async () => {
      for (const r of await list("File", [["attached_to_doctype", "=", "Employee"], ["attached_to_name", "in", ids]], ["name", "attached_to_name"])) {
        const p = out.get(text(r.attached_to_name));
        if (p) p.files++;
      }
    },
    async () => {
      for (const r of await list("Payment Entry", [["party_type", "=", "Employee"], ["party", "in", ids]], ["name", "party", "docstatus"])) link(r.party, "Payment Entry", r.name, r.docstatus);
    },
    async () => {
      const A = "`tabJournal Entry Account`";
      for (const r of await list("Journal Entry", [["Journal Entry Account", "party_type", "=", "Employee"], ["Journal Entry Account", "party", "in", ids]], ["name", "docstatus", `${A}.party as party`])) link(r.party, "Journal Entry", r.name, r.docstatus);
    },
    // 📒 أي مستند نزل على حسابه (سلف، سداد سلف…) - anything posted on their account (loans, repayments…)
    async () => {
      for (const r of await list("GL Entry", [["party_type", "=", "Employee"], ["party", "in", ids]], ["name", "party", "voucher_type", "voucher_no", "is_cancelled"])) link(r.party, text(r.voucher_type), text(r.voucher_no), Number(r.is_cancelled) ? 2 : 1);
    },
  ];
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map((j) => j()));
  // 🔒 اللي شكله فاضي بيتراجع من ERPNext نفسه: كل اللينكات عليه من أي نوع - those who look clear are checked with ERPNext's own link lists (every type)
  const clear = Array.from(out.values()).filter((p) => !p.linked.length);
  for (let i = 0; i < clear.length; i += 4)
    await Promise.all(
      clear.slice(i, i + 4).map(async (p) => {
        const [all, submitted] = await Promise.all([
          erpGet<{ message: Record<string, Doc[]> | null }>("/api/method/frappe.desk.form.linked_with.get", { doctype: "Employee", docname: p.id }),
          erpPost<{ message: { docs?: { doctype: string; name: string; docstatus: number }[] } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype: "Employee", name: p.id }),
        ]);
        for (const [d, docs] of Object.entries(all.message ?? {})) if (!OWN.has(d)) for (const x of docs) link(p.id, d, x.name, x.docstatus);
        const docs = submitted.message?.docs;
        for (const x of Array.isArray(docs) ? docs : []) if (!OWN.has(x.doctype)) link(p.id, x.doctype, x.name, x.docstatus);
      })
    );
  const lacks = new Map(await Promise.all(Array.from(samples).map(async ([d, rows]): Promise<[string, string[]]> => [d, await missing(d, rows)])));
  for (const p of Array.from(out.values())) p.needs = Array.from(mine.get(p.id) ?? []).flatMap((d) => lacks.get(d) ?? []);
  return { people: Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name, "ar")) };
}

const AR: Record<string, string> = { cancel: "Cancel (إلغاء)", delete: "Delete (مسح)" };
async function missing(doctype: string, docs: Doc[]): Promise<string[]> {
  const out: string[] = [];
  if (!docs.length) return out;
  const submitted = docs.find((d) => Number(d.docstatus) === 1);
  for (const [type, doc] of [["cancel", submitted], ["delete", docs[0]]] as const) {
    if (!doc) continue;
    const { message } = await erpPost<{ message: { has_permission?: boolean } }>("/api/method/frappe.client.has_permission", { doctype, docname: doc.name, perm_type: type });
    if (!message?.has_permission) out.push(`${doctype}: ${AR[type]}`);
  }
  return out;
}
// 🔑 الصلاحيات بتتراجع قبل أول مسح: ناقص واحدة = مفيش حاجة بتتلمس - permissions are checked before the first delete: one missing = nothing is touched
async function permitted(doctype: string, docs: Doc[]): Promise<void> {
  const lacks = await missing(doctype, docs);
  if (lacks.length) throw new EmployeeError(`🔑 يوزر الـ API ناقصه صلاحية ${lacks.join("، ")} — مفيش حاجة اتمسحت`, 409);
}

// موظف واحد. false = الوقت خلص وفيه باقي (الطلب الجاي بيكمّل) - one employee. false = out of time, more to do (the next request goes on)
async function wipeOne(p: LeftPerson, by: string, deadline: number): Promise<boolean> {
  const employee = await erpGetRaw<Doc>("Employee", p.id);
  if (employee.status !== "Left") throw new EmployeeError(`${p.name} لسه شغال — المسح لللي سابوا الشغل بس`, 409);
  const [files, ...groups] = await Promise.all([
    list("File", [["attached_to_doctype", "=", "Employee"], ["attached_to_name", "=", p.id]], ["*"]),
    ...HR_DOCS.map(async (d) => (BULK.has(d) ? list(d, [["employee", "=", p.id]], ["*"]) : Promise.all((await list(d, [["employee", "=", p.id]], ["name"])).map((x) => erpGetRaw<Doc>(d, x.name))))),
  ]);
  await permitted("Employee", [employee]);
  await permitted("File", files);
  for (const [i, d] of Array.from(HR_DOCS.entries())) await permitted(d, groups[i]);
  // 💾 النسخة الأول: من غيرها مفيش مسح - the backup first: no backup, no delete
  const withContent = await Promise.all(files.map(async (f) => ({ ...f, content_base64: text(f.file_url).startsWith("http") ? null : Buffer.from((await erpFileContent(text(f.file_url))).bytes).toString("base64") })));
  const data = { employee, records: Object.fromEntries(HR_DOCS.map((d, i) => [d, groups[i]]).filter(([, docs]) => docs.length)), files: withContent };
  await saveBackup(p.id, p.name, data, by);
  if (!process.env.VERCEL) {
    const dir = path.join(process.cwd(), "reports", "backups"); // محلي بس ومش بيترفع (gitignore) - local only, git-ignored
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `employee-${p.id.replace(/[\\/:*?"<>|\s]+/g, "_")}-${Date.now()}.json`), JSON.stringify({ id: p.id, name: p.name, at: new Date().toISOString(), by, ...data }, null, 1), "utf8");
  }
  for (const [i, d] of Array.from(HR_DOCS.entries()))
    for (const doc of groups[i]) {
      if (Date.now() > deadline) return false;
      await erpDeleteHrRecord(p.id, d, doc.name);
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
  for (const f of files) await erpDeleteHrRecord(p.id, "File", f.name);
  await erpDelete("Employee", p.id);
  await saveRequired(p.id, null, by).catch(() => undefined);
  return true;
}

export async function wipeLeft(raw: unknown, by: string): Promise<Written> {
  const ids = Array.from(new Set((Array.isArray(raw) ? raw : []).map(text).filter(Boolean)));
  if (!ids.length || ids.length > 1000) throw new EmployeeError("اختار الموظفين");
  const deadline = Date.now() + BUDGET_MS;
  const { people } = await leftReport(ids); // اتمسح قبل كده = مش في القايمة - already gone = not in the list
  const linked = people.filter((p) => p.linked.length);
  const blocked = people.filter((p) => !p.linked.length && p.needs.length);
  const clear = people.filter((p) => !p.linked.length && !p.needs.length);
  const out: Wiped = { deleted: [], ids: [], linked: linked.map((p) => p.name), blocked: blocked.map((p) => p.name), failed: [], rest: [] };
  for (const [i, p] of Array.from(clear.entries())) {
    if (Date.now() > deadline) {
      out.rest.push(...clear.slice(i).map((x) => x.id));
      break;
    }
    try {
      if (await wipeOne(p, by, deadline)) {
        out.deleted.push(p.name);
        out.ids.push(p.id);
      } else out.rest.push(p.id);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.error("[employees] wipe failed:", p.id, reason);
      out.failed.push({ name: p.name, reason });
    }
  }
  const docs = clear.filter((p) => out.ids.includes(p.id)).map((p) => `${p.name}: ${p.attendance} حضور · ${p.checkins} بصمة · ${p.other} HR · ${p.files} ملف`);
  return {
    id: ids.length === 1 ? ids[0] : "",
    summary: `🗑️ مسح نهائي من ERPNext — ${people.length === 1 ? `${people[0].name}: ` : ""}${wipedText(out)}${out.rest.length ? ` · لسه ${out.rest.length}` : ""}`,
    before: { deleted: docs, linked: out.linked, blocked: out.blocked, failed: out.failed },
    data: { ...out },
  };
}

export const downloadBackups = async (ids: string[]) => ({ at: new Date().toISOString(), employees: await backupsOf(ids) });
