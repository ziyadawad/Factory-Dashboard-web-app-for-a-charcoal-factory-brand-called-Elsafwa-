// ملفات الرفع لـ ERPNext (Data Import) من التعديلات اللي مستنية: Territory → Customer → Address. من غير imports بـ @/
// عشان تتجرب لوحدها. العناوين بالظبط زي ما ERPNext بيكتبها في قالب الاستيراد (Label، والجدول الفرعي "Label (Links)")
// The ERPNext Data Import files from the pending edits: Territory → Customer → Address. No "@/" imports so it can be
// tested alone. Headers exactly as ERPNext's import template writes them (the label; a child table "Label (Links)")
import { normalizeArabic } from "./arabic";

export type DraftFields = { mobile?: string; area?: string; address?: string; segment?: "جملة" | "قطاعي"; governorate?: string; rep?: string };
export type ImportDraft = { id: string; fields: DraftFields };
export type ImportRow = {
  id: string;
  name: string;
  area: string | null;
  address: string | null;
  mobile: string | null;
  territory: string | null;
  group: string | null;
  addr: { id: string; line1: string; city: string; state: string; phone: string } | null;
};
// عميل جديد من الشيت ("عميل جديد" في "مش لاقيهم في السيستم") - a new customer from the sheet
export type NewCustomer = { name: string; mobile: string; area: string; address: string; governorate: string };
export type ImportFile = { name: string; content: string; rows: number };

// عناوين الأعمدة من الـ DocType meta (Customer / Address / Territory / Dynamic Link) - headers from the DocType meta
export const H = {
  id: "ID",
  territoryName: "Territory Name",
  parentTerritory: "Parent Territory",
  isGroup: "Is Group",
  territory: "Territory",
  customerGroup: "Customer Group",
  addressTitle: "Address Title",
  addressType: "Address Type",
  line1: "Address Line 1",
  city: "City/Town",
  state: "State/Province",
  customerName: "Customer Name",
  customerType: "Customer Type",
  country: "Country",
  phone: "Phone",
  linkDoctype: "Link Document Type (Links)",
  linkName: "Link Name (Links)",
  salesPerson: "Sales Person (Sales Team)",
  contribution: "Contribution (%) (Sales Team)",
};
// نقل لعملاء المصنع / موزع (زي MOVE_* في customer-types) - moved to the factory / a distributor (as MOVE_* in customer-types)
const MOVE_FACTORY = "__factory__";
const MOVE_DIST = "__dist__";

// CSV بـ UTF-8 BOM (عشان العربي يتقري صح)، والعلامتين بس للخانة اللي محتاجاهم (فاصلة / علامة / سطر جديد / مسافة على الطرف).
// ERPNext بيقرا الـ BOM كحرف، فلو أول خانة متقفلة بعلامتين بيشوف "Territory Name" بالعلامتين ومش بيطابقها.
// CSV with a UTF-8 BOM (Arabic reads right), quoting only the cells that need it (comma / quote / newline / edge space).
// ERPNext keeps the BOM as a character, so a quoted first header became the literal `"Territory Name"` and never matched.
export function csv(header: string[], rows: string[][]): string {
  const cell = (v: string) => {
    const s = String(v ?? "");
    return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function buildImportFiles(opts: {
  drafts: ImportDraft[];
  rows: Map<string, ImportRow>;
  territories: string[]; // الموجودة في ERPNext - existing in ERPNext
  country: string;
  groupFor: Partial<Record<"جملة" | "قطاعي", string>>; // جملة / قطاعي ← Customer Group
  today: string;
  newCustomers?: NewCustomer[];
  newGroup?: string; // Customer Group للعملاء الجداد - the new customers' group
  salesPersonOf?: (rep: string) => string; // Sales Person في ERPNext لكل مندوب ("" = مفيش) - each rep's ERPNext Sales Person
  repLabel?: (rep: string) => string; // "خط 3 (اسلام عوض)" للـ README - for the README
  distributorGroup?: string; // Customer Group للموزعين - the distributors' group
}): { files: ImportFile[]; skipped: string[] } {
  const { drafts, rows, territories, country, groupFor, today, newCustomers = [], newGroup = "", salesPersonOf = () => "", repLabel = (r: string) => r, distributorGroup = "" } = opts;
  const skipped: string[] = [];
  const known = new Map(territories.map((t) => [normalizeArabic(t), t]));
  const newTerritories = new Map<string, string>();
  // المنطقة المكتوبة ← اسم Territory (الموجود، أو جديد يتضاف في Territory.csv) - the typed area → a Territory name
  const territoryOf = (area: string) => {
    const key = normalizeArabic(area);
    const hit = known.get(key) ?? newTerritories.get(key);
    if (hit) return hit;
    newTerritories.set(key, area.trim());
    return area.trim();
  };

  type CustUpd = { id: string; territory?: string; group?: string };
  type AddrUpd = { id: string; line1?: string; city?: string; state?: string; phone?: string };
  type AddrNew = { title: string; line1: string; city: string; state: string; phone: string; customer: string };
  const custUpd: CustUpd[] = [];
  // 🔀 النقل لمندوب تاني: Sales Team (ملف لوحده) - moving to another rep: the Sales Team (a file of its own)
  const team: { id: string; person: string }[] = [];
  const moveNotes: string[] = [];
  const addrUpd: AddrUpd[] = [];
  const addrNew: AddrNew[] = [];

  for (const d of drafts) {
    const r = rows.get(d.id);
    if (!r) {
      skipped.push(`${d.id}: العميل مش موجود (اتقفل أو اتمسح في ERPNext)`);
      continue;
    }
    const f = d.fields;
    const cu: CustUpd = { id: r.id };
    if (f.area?.trim()) cu.territory = territoryOf(f.area);
    if (f.segment) {
      const g = groupFor[f.segment];
      if (g) cu.group = g;
      else skipped.push(`${r.name}: مفيش Customer Group مربوطة بـ "${f.segment}" في customers.segmentRule.groups`);
    }
    if (f.rep) {
      if (f.rep === MOVE_DIST) {
        if (distributorGroup) cu.group = distributorGroup;
        moveNotes.push(`${r.name} ← موزع${distributorGroup ? ` (Customer Group = ${distributorGroup} في 3-Customer-update.csv — لازم المجموعة تكون موجودة في ERPNext قبل الرفع)` : ""}`);
      } else if (f.rep === MOVE_FACTORY) {
        moveNotes.push(`${r.name} ← عملاء المصنع: امسح صفوف Sales Team بتاعته في ERPNext بالإيد (لو فيه)`);
      } else if (salesPersonOf(f.rep)) team.push({ id: r.id, person: salesPersonOf(f.rep) });
      else moveNotes.push(`${r.name} ← ${repLabel(f.rep)}: المندوب ملوش Sales Person في الكونفج (sales.reps[].salesPerson)، فبيتثبت في الداشبورد بس`);
    }
    if (cu.territory || cu.group) custUpd.push(cu);

    // الموبايل والعنوان والمنطقة على الـ Address (Customer.mobile_no للقراية بس، جاي من الـ Contact)
    // Mobile, address and area go on the Address (Customer.mobile_no is read-only, fetched from the Contact)
    // المحافظة = Address → State/Province - the governorate
    const wantsAddr = !!(f.address?.trim() || f.area?.trim() || f.mobile?.trim() || f.governorate?.trim());
    if (!wantsAddr) continue;
    if (r.addr) {
      const au: AddrUpd = { id: r.addr.id };
      if (f.address?.trim()) au.line1 = f.address.trim();
      if (f.area?.trim()) au.city = territoryOf(f.area); // نفس كتابة المنطقة في ERPNext - the same spelling as the territory
      if (f.governorate?.trim()) au.state = f.governorate.trim();
      if (f.mobile?.trim()) au.phone = f.mobile.trim();
      addrUpd.push(au);
    } else {
      // عنوان جديد: Address Line 1 و City/Town إجباريين في ERPNext - a new address: line 1 and city are required in ERPNext
      const city = (f.area?.trim() && territoryOf(f.area)) || r.area || "غير محدد";
      const line1 = f.address?.trim() || (r.address ? r.address.split(" — ")[0] : "") || city;
      addrNew.push({ title: r.name, line1, city, state: f.governorate?.trim() || "", phone: f.mobile?.trim() || r.mobile || "", customer: r.id });
    }
  }
  // عملاء جداد (من "مش لاقيهم في السيستم"): Customer جديد + عنوانه مربوط باسمه - new customers: a Customer + an address linked by name
  const custNew: { name: string; territory: string }[] = [];
  for (const c of newCustomers) {
    const name = c.name.trim();
    if (!name) continue;
    const territory = c.area.trim() ? territoryOf(c.area) : "";
    custNew.push({ name, territory });
    const city = territory || c.governorate.trim() || "غير محدد";
    addrNew.push({ title: name, line1: c.address.trim() || city, city, state: c.governorate.trim(), phone: c.mobile, customer: name });
  }

  const files: ImportFile[] = [];
  if (newTerritories.size > 0) {
    const list = Array.from(newTerritories.values());
    files.push({ name: "1-Territory.csv", rows: list.length, content: csv([H.territoryName, H.parentTerritory, H.isGroup], list.map((t) => [t, "All Territories", "0"])) });
  }
  if (custNew.length > 0) {
    const header = [H.customerName, H.customerType, H.customerGroup, H.territory];
    const body = custNew.map((c) => [c.name, "Company", newGroup, c.territory]);
    files.push({ name: "2-Customer-new.csv", rows: body.length, content: csv(header, body) });
  }
  if (custUpd.length > 0) {
    // الأعمدة اللي فيها تغيير بس، والخانات اللي متغيرتش بقيمتها الحالية (فالتحديث مش بيمسح حاجة)
    // Only the columns with a change; unchanged cells carry the current value (so the update never blanks anything)
    const hasT = custUpd.some((c) => c.territory);
    const hasG = custUpd.some((c) => c.group);
    const header = [H.id, ...(hasT ? [H.territory] : []), ...(hasG ? [H.customerGroup] : [])];
    const body = custUpd.map((c) => {
      const r = rows.get(c.id)!;
      return [c.id, ...(hasT ? [c.territory ?? r.territory ?? ""] : []), ...(hasG ? [c.group ?? r.group ?? ""] : [])];
    });
    files.push({ name: "3-Customer-update.csv", rows: body.length, content: csv(header, body) });
  }
  if (team.length > 0) {
    const body = team.map((t) => [t.id, t.person, "100"]);
    files.push({ name: "3b-Customer-sales-team.csv", rows: body.length, content: csv([H.id, H.salesPerson, H.contribution], body) });
  }
  if (addrUpd.length > 0) {
    const cur = new Map(Array.from(rows.values()).filter((r) => r.addr).map((r) => [r.addr!.id, r.addr!]));
    const hasL = addrUpd.some((a) => a.line1);
    const hasC = addrUpd.some((a) => a.city);
    const hasS = addrUpd.some((a) => a.state);
    const hasP = addrUpd.some((a) => a.phone);
    const header = [H.id, ...(hasL ? [H.line1] : []), ...(hasC ? [H.city] : []), ...(hasS ? [H.state] : []), ...(hasP ? [H.phone] : [])];
    const body = addrUpd.map((a) => {
      const c = cur.get(a.id)!;
      return [a.id, ...(hasL ? [a.line1 ?? c.line1] : []), ...(hasC ? [a.city ?? c.city] : []), ...(hasS ? [a.state ?? c.state] : []), ...(hasP ? [a.phone ?? c.phone] : [])];
    });
    files.push({ name: "4-Address-update.csv", rows: body.length, content: csv(header, body) });
  }
  if (addrNew.length > 0) {
    const header = [H.addressTitle, H.addressType, H.line1, H.city, H.state, H.country, H.phone, H.linkDoctype, H.linkName];
    const body = addrNew.map((a) => [a.title, "Billing", a.line1, a.city, a.state, country, a.phone, "Customer", a.customer]);
    files.push({ name: "5-Address-new.csv", rows: body.length, content: csv(header, body) });
  }

  const step = (f: ImportFile, n: number, type: string, doctype: string) =>
    `${n}) ${f.name}  (${f.rows} صف)\n   ERPNext → Data Import → New → Document Type: ${doctype} → Import Type: ${type}\n   ارفع الملف → Start Import، واستنى لحد ما يخلص من غير أخطاء قبل الملف اللي بعده.\n`;
  const order: [string, string, string][] = [
    ["1-Territory.csv", "Insert New Records", "Territory"],
    ["2-Customer-new.csv", "Insert New Records", "Customer"],
    ["3-Customer-update.csv", "Update Existing Records", "Customer"],
    ["3b-Customer-sales-team.csv", "Update Existing Records", "Customer"],
    ["4-Address-update.csv", "Update Existing Records", "Address"],
    ["5-Address-new.csv", "Insert New Records", "Address"],
  ];
  let n = 0;
  const steps = order
    .map(([name, type, doctype]) => {
      const f = files.find((x) => x.name === name);
      return f ? step(f, ++n, type, doctype) : "";
    })
    .join("\n");
  const readme =
    `ملفات رفع تعديلات العملاء لـ ERPNext — ${today}\n` +
    `=============================================\n\n` +
    `ارفعهم بالترتيب ده بالظبط (Territory الأول عشان العملاء يقدروا يتربطوا بالمناطق الجديدة):\n\n` +
    (steps || "مفيش تعديلات.\n") +
    `\nملاحظات:\n` +
    `- الموبايل بيترفع على العنوان (Address → Phone)، لأن Customer → Mobile No في ERPNext للقراية بس وجاي من الـ Contact.\n` +
    `- المنطقة بتتحط في Customer → Territory وكمان في Address → City/Town، والمحافظة في Address → State/Province.\n` +
    (custNew.length
      ? `- 2-Customer-new.csv: عملاء جداد من شيتات المناديب. ID العميل لازم يطلع زي اسمه بالظبط (Selling Settings → Customer Naming By = Customer Name)\n` +
        `  عشان عناوينهم في 5-Address-new.csv تتربط بيه. لو الاسم موجود قبل كده ERPNext هيزوّد " - 1" والعنوان مش هيتربط: اتأكد قبل الرفع.\n`
      : "") +
    (drafts.some((d) => d.fields.rep)
      ? `- 🔀 المندوب: الداشبورد بيحسب مندوب العميل من فواتيره، فالنقل بيتثبت في الداشبورد لما تدوس «✓ رفعته على ERPNext».\n`
      : "") +
    (team.length
      ? `- 3b-Customer-sales-team.csv: Sales Team = المندوب الجديد (100%). Update Existing Records بيبدّل جدول Sales Team كله\n` +
        `  بالصف ده. لو ERPNext اشتكى إن المجموع مش 100%، امسح الصف القديم من العميل بالإيد وارفع تاني.\n`
      : "") +
    (moveNotes.length ? `- النقل:\n${moveNotes.map((x) => `  • ${x}`).join("\n")}\n` : "") +
    `- جملة / قطاعي = Customer Group (${Object.entries(groupFor).map(([k, v]) => `${k} ← ${v}`).join("، ")}).\n` +
    `- في ملفات التحديث، الخانات اللي متغيرتش متكتوبة بقيمتها الحالية، فمفيش حاجة بتتمسح.\n` +
    `- بعد الرفع: ارجع للداشبورد واضغط «✓ اتعمل الرفع» عشان التعديلات اللي اترفعت تتشال.\n` +
    (skipped.length ? `\nاتعدّى عليهم (مش في الملفات):\n${skipped.map((x) => `- ${x}`).join("\n")}\n` : "");
  files.push({ name: "README-ar.txt", rows: 0, content: "﻿" + readme.replace(/\n/g, "\r\n") });
  return { files, skipped };
}
