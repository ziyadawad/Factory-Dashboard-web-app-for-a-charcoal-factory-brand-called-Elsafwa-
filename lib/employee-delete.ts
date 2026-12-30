// 🗑️ مسح اللي سابوا الشغل نهائي من ERPNext (الأدمن بس): نسخة احتياطية الأول، وبعدين حضوره وبصماته وإجازاته وورديّاته وملفاته،
// وبعدين الموظف نفسه. بيفضل زي ما هو كله: (1) أي مستند نزل على 1110 / كاش / بنك / محفظة / 1350، (2) اسمه في مسيّر مرتبات مع ناس تانية:
// ERPNext بيرفض مسحه، وإلغاء المسيّر بيلغي مرتبات اللي شغالين، (3) مستند تاني مش معروف
// Deleting those who left from ERPNext for good (admins only): a backup first, then the attendance, check-ins, leave / shift
// documents and files, then the employee. They stay whole when: (1) any document posted to 1110 / cash / bank / a
// wallet / 1350, (2) they are named in a payroll run with others: ERPNext refuses the delete, and cancelling the run would cancel working people's pay, (3) any unknown document
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { backupsOf, heldEmployees, holdEmployee, saveBackup, saveRequired } from "./employee-extras";
import { EmployeeError, type Written } from "./employees";
import { wipedText, type LeftPerson, type LeftReport, type Wiped } from "./employees-types";
import { erpDeleteHrRecord, erpDelete, erpDocUrl, erpFileContent, erpGet, erpGetRaw, erpPost } from "./erp";
import { holdingAccounts, mainTreasuryAccount } from "./wallet-holding";

type Doc = Record<string, unknown> & { name: string };
// بالترتيب ده: البصمات الأول (مربوطة بالحضور) - in this order: the check-ins first (they link to the attendance)
const HR_DOCS = ["Salary Slip", "Additional Salary", "Salary Structure Assignment", "Employee Checkin", "Attendance", "Attendance Request", "Leave Application", "Compensatory Leave Request", "Leave Allocation", "Shift Request", "Shift Assignment"] as const;
const OWN = new Set<string>([...HR_DOCS, "Leave Ledger Entry", "Payment Ledger Entry"]); // (وقيود الدفع: المستند نفسه بيبان من دفتر الأستاذ - payment ledger rows: their document shows from the GL) دفتر الإجازات بيتمسح مع مستنده - the leave ledger goes with its document
const BULK = new Set<string>(["Attendance", "Employee Checkin"]); // من غير جداول جواها - no child tables
const BUDGET_MS = 32_000; // الباقي في طلب تاني - the rest goes in another request
const PAUSE_MS = 120; // واحد واحد - one by one

const list = async (doctype: string, filters: unknown[], fields: string[]): Promise<Doc[]> =>
  (await erpPost<{ message: Doc[] | null }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0 })).message ?? [];
const text = (v: unknown) => String(v ?? "").trim();
// 💰 الخزنة وكل حسابات الكاش والبنك والمحافظ، و1350 واللي تحته - the treasury, every cash / bank / wallet account, and 1350 with what's under it
async function moneyAccounts(): Promise<string[]> {
  const all = await list("Account", [], ["name", "account_type", "account_number", "parent_account"]);
  const debtors = new Set(all.filter((a) => text(a.account_number) === "1350" || /^1350\b/.test(a.name)).map((a) => a.name));
  for (let n = -1; n !== debtors.size; ) {
    n = debtors.size;
    for (const a of all) if (debtors.has(text(a.parent_account))) debtors.add(a.name);
  }
  if (!debtors.size || !all.some((a) => a.name === mainTreasuryAccount())) throw new EmployeeError("حساب 1110 أو 1350 مش باين في ERPNext — مفيش مسح", 502);
  return Array.from(new Set([mainTreasuryAccount(), ...holdingAccounts(), ...Array.from(debtors), ...all.filter((a) => a.account_type === "Cash" || a.account_type === "Bank").map((a) => a.name)]));
}
const STATUS = ["مسودة", "معتمد", "ملغي"];

// 🔍 كل اللي سابوا الشغل (أو ids بس): اللي هيتمسح لكل واحد، والمستندات اللي بتمنع مسحه - everyone who left (or only ids): what
// would be deleted for each, and the documents that keep them
export async function leftReport(only?: string[]): Promise<LeftReport> {
  const people = await list("Employee", [["status", "=", "Left"], ...(only ? [["name", "in", only]] : [])], ["name", "employee_name"]);
  const ids = people.map((p) => p.name);
  const out = new Map<string, LeftPerson>(people.map((p) => [p.name, { id: p.name, name: text(p.employee_name) || p.name, attendance: 0, checkins: 0, other: 0, files: 0, linked: [], needs: [], keep: null, run: null, held: false }]));
  if (!ids.length) return { people: [] };
  const journalOf = new Map<string, string>(); // قسيمة ← قيدها - a slip → its journal
  const runsOf = new Map<string, Set<string>>(); // موظف ← مسيّراته - an employee → their payroll runs
  const seen = new Map<string, LeftPerson["linked"][number]>();
  // account = الحساب (والمقابل)، amount = المبلغ. سطرين لنفس المستند والحساب بيتجمعوا - the account (and its counterpart) and the amount; lines of one document and account add up
  const link = (emp: unknown, doctype: string, name: string, status: unknown, account = "", amount = 0) => {
    const p = out.get(text(emp));
    const key = `${text(emp)}|${doctype}|${name}|${account}`;
    if (!p) return;
    const old = seen.get(key);
    if (old) return void (old.amount = Math.round((old.amount + amount) * 100) / 100);
    let url: string | null = null;
    try {
      url = erpDocUrl(doctype, name);
    } catch {}
    const row = { doctype, name, status: STATUS[Number(status)] ?? "", url, account, amount, cash: "" };
    seen.set(key, row);
    p.linked.push(row);
  };
  const samples = new Map<string, Doc[]>(); // مستند معتمد وواحد عادي لكل نوع، لفحص الصلاحية - per type, for the permission check
  const mine = new Map<string, Set<string>>();
  const inGl = new Set<string>(); // مستندات ليها قيد - documents with ledger entries
  const vouchers: { emp: unknown; doctype: string; name: string; status: unknown; amount: number }[] = [];
  const jobs: (() => Promise<unknown>)[] = [
    // 🧾 القسايم: المترحّلة (ليها قيد معتمد، أو مسيّر المرتبات بتاعها اترحّل) = فلوس، والباقي سجل HR - salary slips: a posted one (its own submitted
    // journal, or its payroll run's) is money; the rest are HR records
    async () => {
      const slips = await list("Salary Slip", [["employee", "in", ids]], ["name", "employee", "docstatus", "journal_entry", "payroll_entry", "net_pay"]);
      if (!slips.length) return;
      const J = "`tabJournal Entry Account`";
      const refs = Array.from(new Set(slips.flatMap((x) => [x.name, text(x.payroll_entry)]).filter(Boolean)));
      const own = Array.from(new Set(slips.map((x) => text(x.journal_entry)).filter(Boolean)));
      const fields = ["name", `${J}.reference_name as ref`, `${J}.account as account`, `${J}.credit as credit`];
      const [byRef, byName] = await Promise.all([
        list("Journal Entry", [["docstatus", "=", 1], ["Journal Entry Account", "reference_name", "in", refs]], fields),
        own.length ? list("Journal Entry", [["docstatus", "=", 1], ["name", "in", own]], fields) : [],
      ]);
      const paidFrom = new Map<string, string>();
      for (const r of [...byRef, ...byName]) if (Number(r.credit) > 0) paidFrom.set(r.name, text(r.account));
      const live = new Set([...byRef, ...byName].map((r) => r.name));
      const run = new Map(byRef.map((r) => [text(r.ref), r.name]));
      const free: Doc[] = [];
      for (const x of slips) {
        const journal = live.has(text(x.journal_entry)) ? text(x.journal_entry) : run.get(x.name) ?? run.get(text(x.payroll_entry));
        const p = out.get(text(x.employee));
        if (journal) journalOf.set(x.name, journal);
        if (x.payroll_entry) runsOf.set(text(x.employee), (runsOf.get(text(x.employee)) ?? new Set()).add(text(x.payroll_entry)));
        if (Number(x.docstatus) !== 2 && journal) link(x.employee, "Salary Slip", x.name, x.docstatus, `${paidFrom.get(journal) ?? ""} · قيد ${journal}`, Number(x.net_pay) || 0);
        else if (p) {
          p.other++;
          free.push(x);
          mine.set(p.id, (mine.get(p.id) ?? new Set()).add("Salary Slip"));
        }
      }
      samples.set("Salary Slip", free);
    },
    ...HR_DOCS.filter((d) => d !== "Salary Slip").map((d) => async () => {
      const rows = await list(d, [["employee", "in", ids]], ["name", "employee", ...(d === "Employee Checkin" ? [] : ["docstatus"])]);
      samples.set(d, rows);
      for (const r of rows) {
        const p = out.get(text(r.employee));
        if (p) mine.set(p.id, (mine.get(p.id) ?? new Set()).add(d));
        if (p) p[d === "Attendance" ? "attendance" : d === "Employee Checkin" ? "checkins" : "other"]++;
      }
    }),
    async () => {
      for (const r of await list("Expense Claim", [["employee", "in", ids]], ["name", "employee", "docstatus", "grand_total"])) vouchers.push({ emp: r.employee, doctype: "Expense Claim", name: r.name, status: r.docstatus, amount: Number(r.grand_total) || 0 });
    },
    async () => {
      for (const r of await list("File", [["attached_to_doctype", "=", "Employee"], ["attached_to_name", "in", ids]], ["name", "attached_to_name"])) {
        const p = out.get(text(r.attached_to_name));
        if (p) p.files++;
      }
    },
    async () => {
      for (const r of await list("Payment Entry", [["party_type", "=", "Employee"], ["party", "in", ids]], ["name", "party", "docstatus", "paid_amount"])) vouchers.push({ emp: r.party, doctype: "Payment Entry", name: r.name, status: r.docstatus, amount: Number(r.paid_amount) || 0 });
    },
    async () => {
      const A = "`tabJournal Entry Account`";
      for (const r of await list("Journal Entry", [["Journal Entry Account", "party_type", "=", "Employee"], ["Journal Entry Account", "party", "in", ids]], ["name", "docstatus", `${A}.party as party`, `${A}.debit as debit`, `${A}.credit as credit`])) vouchers.push({ emp: r.party, doctype: "Journal Entry", name: r.name, status: r.docstatus, amount: Number(r.debit) || Number(r.credit) || 0 });
    },
    // 📒 أي مستند نزل على حسابه (سلف، سداد سلف…) - anything posted on their account (loans, repayments…)
    async () => {
      for (const r of await list("GL Entry", [["party_type", "=", "Employee"], ["party", "in", ids]], ["name", "party", "voucher_type", "voucher_no", "is_cancelled", "account", "against", "debit", "credit"])) {
        inGl.add(`${text(r.party)}|${text(r.voucher_type)}|${text(r.voucher_no)}`);
        const other = text(r.against);
        if (Number(r.is_cancelled)) dead.push(r);
        else link(r.party, text(r.voucher_type), text(r.voucher_no), 1, `${text(r.account)}${other && !out.has(other) ? ` ↔ ${Array.from(new Set(other.split(","))).join("، ")}` : ""}`, Number(r.debit) || Number(r.credit) || 0);
      }
    },
  ];
  const dead: Doc[] = [];
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map((j) => j()));
  for (const v of vouchers) if (!inGl.has(`${text(v.emp)}|${v.doctype}|${v.name}`)) link(v.emp, v.doctype, v.name, v.status, "من غير قيد", v.amount);
  // قيود ملغية (سلفة اتلغت): الرصيد صفر، بس سطورها لسه في دفتر الأستاذ وERPNext بيرفض مسح صاحبها - cancelled entries (a cancelled loan): they net to
  // zero, but the rows stay in the ledger and ERPNext refuses to delete their party
  for (const r of dead) if (Number(r.debit) > 0) link(r.party, text(r.voucher_type), text(r.voucher_no), 2, `${text(r.account)} ↔ ${text(r.against)}`, Number(r.debit));
  // 🔒 اللي شكله فاضي بيتراجع من ERPNext نفسه: كل اللينكات عليه من أي نوع - those who look clear are checked with ERPNext's own link lists (every type)
  const clear = Array.from(out.values()).filter((p) => !p.linked.length);
  for (let i = 0; i < clear.length; i += 4)
    await Promise.all(
      clear.slice(i, i + 4).map(async (p) => {
        const [all, submitted] = await Promise.all([
          erpGet<{ message: Record<string, Doc[]> | null }>("/api/method/frappe.desk.form.linked_with.get", { doctype: "Employee", docname: p.id }),
          erpPost<{ message: { docs?: { doctype: string; name: string; docstatus: number }[] } | null }>("/api/method/frappe.desk.form.linked_with.get_submitted_linked_docs", { doctype: "Employee", name: p.id }),
        ]);
        for (const [d, docs] of Object.entries(all.message ?? {})) if (!OWN.has(d)) for (const x of docs) link(p.id, d, x.name, x.docstatus, "من غير قيد");
        const docs = submitted.message?.docs;
        for (const x of Array.isArray(docs) ? docs : []) if (!OWN.has(x.doctype)) link(p.id, x.doctype, x.name, x.docstatus, "من غير قيد");
      })
    );
  // 💰 أنهي مستند لمس الخزنة / كاش / بنك / 1350: من سطور قيده نفسها - which documents touched cash / bank / 1350: from their own ledger rows
  const rows = Array.from(out.values()).flatMap((p) => p.linked);
  const voucher = (d: LeftPerson["linked"][number]) => (d.doctype === "Salary Slip" ? journalOf.get(d.name) ?? d.name : d.name);
  const nos = Array.from(new Set(rows.map(voucher)));
  const accounts = await moneyAccounts();
  const touched = new Map<string, string>();
  for (let i = 0; i < nos.length; i += 500) for (const r of await list("GL Entry", [["voucher_no", "in", nos.slice(i, i + 500)], ["account", "in", accounts]], ["name", "voucher_no", "account"])) touched.set(text(r.voucher_no), text(r.account));
  for (const d of rows) d.cash = touched.get(voucher(d)) ?? "";
  // 👥 مين تاني في نفس المسيّرات - who else is in the same payroll runs
  const runs = Array.from(new Set(Array.from(runsOf.values()).flatMap((s) => Array.from(s))));
  const [slips, active, held] = await Promise.all([
    runs.length ? list("Salary Slip", [["payroll_entry", "in", runs]], ["name", "employee", "payroll_entry"]) : [],
    list("Employee", [["status", "=", "Active"]], ["name"]),
    heldEmployees(),
  ]);
  const working = new Set(active.map((e) => e.name));
  for (const p of Array.from(out.values())) {
    p.held = held.has(p.id);
    const own = runsOf.get(p.id);
    if (own) {
      const others = new Set(slips.filter((x) => own.has(text(x.payroll_entry)) && x.employee !== p.id).map((x) => text(x.employee)));
      p.run = { others: others.size, active: Array.from(others).filter((e) => working.has(e)).length };
    }
    // أي مسيّر بيمنع المسح في ERPNext، حتى لو قسايمه مش مترحّلة - any payroll run stops the delete in ERPNext, even with unposted slips
    p.keep = p.linked.some((d) => d.cash) ? "cash" : own || p.linked.some((d) => d.doctype === "Payroll Entry") ? "run" : p.linked.length ? "other" : null;
  }
  const lacks = new Map(await Promise.all(Array.from(samples).map(async ([d, rows]): Promise<[string, string[]]> => [d, await missing(d, rows)])));
  for (const p of Array.from(out.values())) p.needs = [...p.needs, ...Array.from(mine.get(p.id) ?? []).flatMap((d) => lacks.get(d) ?? [])];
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
  const names = (list: LeftPerson[]) => list.map((p) => p.name);
  const free = people.filter((p) => !p.keep && !p.held);
  const blocked = free.filter((p) => p.needs.length);
  const clear = free.filter((p) => !p.needs.length);
  const out: Wiped = { deleted: [], ids: [], linked: names(people.filter((p) => p.keep === "cash")), shared: names(people.filter((p) => p.keep && p.keep !== "cash")), held: names(people.filter((p) => !p.keep && p.held)), blocked: names(blocked), failed: [], rest: [] };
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
    before: { deleted: docs, linked: out.linked, shared: out.shared, held: out.held, blocked: out.blocked, failed: out.failed },
    data: { ...out },
  };
}

export const downloadBackups = async (ids: string[]) => ({ at: new Date().toISOString(), employees: await backupsOf(ids) });

// ✋ «سيبه» أو رجوع فيها - keep them, or undo it
export async function holdLeft(id: unknown, on: unknown, by: string): Promise<Written> {
  const employee = await erpGetRaw<Doc>("Employee", text(id));
  if (employee.status !== "Left") throw new EmployeeError("الموظف ده لسه شغال", 409);
  await holdEmployee(employee.name, on === true, by);
  const name = text(employee.employee_name) || employee.name;
  return { id: employee.name, summary: on === true ? `✋ ${name}: اتساب، مش هيتمسح` : `↩️ ${name}: رجع لقايمة المسح`, data: { held: on === true } };
}
