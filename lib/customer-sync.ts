// الكتابة في ERPNext على طول من المراجعة (من غير ملفات رفع): بيوزر الداشبورد (FACTORY_API_*، Sales User)
// - المنطقة ← Customer.territory (Territory جديدة لو مش موجودة، ومحافظة عمرها ما بتبقى منطقة) + مدينة العنوان
// - الموبايل ← الـ Contact الأساسي (Customer.mobile_no جاي منه) - العنوان / المحافظة ← العنوان الأساسي (جديد لو مفيش)
// - النوع ← Customer Group - المندوب ← Sales Team (Sales Person بتاعه 100%) + التثبيت عندنا (نهائي)
// كل عميل بيتقري من ERPNext الأول (فالإعادة آمنة واللي متطابق مش بيتكتب)، وكل تغيير بيتسجل في 📜 السجل (قديم ← جديد).
// السلة: عمرها ما بتتكتب في ERPNext. بيانات الشيت: بس بعد «✓ تمام» (تأكيد الشيت)
// Direct ERPNext writes from the review (no import files), as the dashboard user. Each customer is read fresh first (so a
// retry is safe and matching values are not written); every change is logged (old → new). "❌ هيتحذفوا" is never written;
// sheet values only after their ✓ تمام (sheet confirmation)
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "./arabic";
import { customerStore, type DraftEntry, type DraftFields, type SheetItem } from "./customer-store";
import { customerRows, invalidateCustomers, patchCustomer, type CustomerPatch } from "./customers";
import { isGovernorate, isMisfit } from "./customer-insights";
import { MOVE_DIST, MOVE_FACTORY, type CustomerRow, type SyncSummary } from "./customer-types";
import { erpInsert, erpPost, erpRenameCustomer } from "./erp";
import { erpErrorAr } from "./erp-errors";
import { aliasRepId } from "./rep-alias";

const cfg = dashboardConfig.customers;
type Store = NonNullable<ReturnType<typeof customerStore>>;
type Field = keyof DraftFields;
export type Change = { field: string; from: string; to: string; key?: string };
export type CustomerResult = {
  id: string;
  name: string;
  route: string;
  status: "written" | "matched" | "failed" | "basket" | "waiting";
  changes: Change[];
  notes: string[]; // حاجات اتعدّت (مفيش Sales Person...) - things skipped (no Sales Person...)
  errors: string[];
  renamedTo?: string; // الكود الجديد بعد تغيير الاسم - the new ID after a rename
};
export type SyncRun = { results: CustomerResult[]; created: CustomerResult[]; summary: SyncSummary };

const FIELD_AR: Record<string, string> = {
  name: "الاسم", mobile: "الموبايل", area: "المنطقة", address: "العنوان", governorate: "المحافظة", segment: "النوع", rep: "المندوب", city: "مدينة العنوان", customer: "العميل",
};
const digits = (v: unknown) => String(v ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^ERPNext \/api\/[^:]+: /, "").slice(0, 220);
// اللي بيتحفظ ويتعرض: بالعربي الواضح - what is stored and shown: plain Arabic
const errAr = (e: unknown) => erpErrorAr(e).slice(0, 260);
export const repLabel = (rep: string) =>
  rep === MOVE_FACTORY ? "عملاء المصنع" : rep === MOVE_DIST ? "موزع" : cfg.routes.find((r) => r.repId === rep)?.name ?? rep;
const valueAr = (field: string, v: string) => (field === "rep" ? (v ? repLabel(v) : "—") : v || "—");

async function call<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
  return (await erpPost<{ message: T }>(`/api/method/${method}`, body)).message;
}
const list = <T>(doctype: string, body: Record<string, unknown>) => call<T[]>("frappe.client.get_list", { doctype, limit_page_length: 0, ...body });
// set_value آمن يتعاد (نفس القيمة) - set_value is safe to retry (same value)
const setValue = (doctype: string, name: string, fieldname: Record<string, unknown>) => call("frappe.client.set_value", { doctype, name, fieldname });

// جملة / قطاعي ← Customer Group (عكس segmentRule.groups) - wholesale / retail → Customer Group
export function groupFor(): Partial<Record<"جملة" | "قطاعي", string>> {
  const out: Partial<Record<"جملة" | "قطاعي", string>> = {};
  for (const [group, seg] of Object.entries(cfg.segmentRule.groups)) if (!out[seg]) out[seg] = group;
  return out;
}

// مجموعة العميل لجملة / قطاعي (leaf بس): مجموعة بنفس الاسم لو موجودة، وإلا المتربوطة بيه في segmentRule.groups
// The customer group for wholesale / retail (leaves only): a group with that exact name if one exists, else the one mapped
// to it in segmentRule.groups (كبار العملاء = جملة، تجزئة = قطاعي)
export function segmentGroup(seg: "جملة" | "قطاعي", leaves: Set<string>): string | null {
  const mapped = Object.entries(cfg.segmentRule.groups).filter(([, s]) => s === seg).map(([g]) => g);
  return [seg, ...mapped].find((g) => leaves.has(g)) ?? null;
}

// ===== اللي بيتحتاج من ERPNext مرة واحدة - what is needed from ERPNext once =====
type Ctx = {
  territories: Map<string, string>; // بعد التوحيد ← الاسم - normalized → name
  creating: Map<string, Promise<string>>; // Territory بتتعمل دلوقتي (عشان متتعملش مرتين) - being created
  salesPersons: Map<string, string>; // id المندوب ← Sales Person - rep id → Sales Person
  groups: Set<string>;
  // عميل ERPNext ← "خط|موبايل" لكل صف شيت مربوط بيه - ERPNext customer → "route|mobile" of every sheet row linked to him
  linkedRoutes: Map<string, Set<string>>;
  groupNodes: Set<string>; // مجموعات رئيسية (is_group) - ERPNext مش بيحفظ عميل فيها - group nodes: ERPNext refuses to save a customer in one
  country: string;
};
async function loadCtx(): Promise<Ctx> {
  const [territories, persons, groups] = await Promise.all([
    list<{ name: string }>("Territory", { fields: ["name"] }),
    list<{ name: string; enabled: number; is_group: number }>("Sales Person", { fields: ["name", "enabled", "is_group"] }),
    list<{ name: string; is_group: number }>("Customer Group", { fields: ["name", "is_group"] }),
  ]);
  // Sales Person: من الكونفج (sales.reps[].salesPerson)، أو اللي اسمه زي المندوب، أو اسمه القديم (rep-alias)
  // From the config, or the one named like the rep, or his old name (rep-alias)
  const sp = new Map<string, string>();
  const live = persons.filter((p) => p.enabled && !p.is_group);
  for (const r of dashboardConfig.sales.reps) {
    const byConfig = r.salesPerson?.trim();
    const byName = live.find((p) => normalizeArabic(p.name) === normalizeArabic(r.name) || normalizeArabic(p.name) === normalizeArabic(r.employee ?? ""));
    const byAlias = live.find((p) => aliasRepId(p.name) === r.id);
    const name = byConfig || byName?.name || byAlias?.name;
    if (name) sp.set(r.id, name);
  }
  return {
    territories: new Map(territories.map((t) => [normalizeArabic(t.name), t.name])),
    creating: new Map(),
    linkedRoutes: new Map(),
    salesPersons: sp,
    groups: new Set(groups.filter((g) => !g.is_group).map((g) => g.name)),
    groupNodes: new Set(groups.filter((g) => g.is_group).map((g) => g.name)),
    country: dashboardConfig.sales.repApp.country,
  };
}
export async function salesPersonsOf(): Promise<Map<string, string>> {
  return (await loadCtx()).salesPersons;
}

// المنطقة ← اسم Territory (الموجود بنفس الكتابة، أو جديد) - an area → a Territory name (existing spelling, or a new one)
async function ensureTerritory(ctx: Ctx, area: string, changes: Change[]): Promise<string> {
  const key = normalizeArabic(area);
  const hit = ctx.territories.get(key);
  if (hit) return hit;
  let p = ctx.creating.get(key);
  if (!p) {
    const name = area.trim();
    p = erpInsert<{ name: string }>("Territory", { territory_name: name, parent_territory: "All Territories", is_group: 0 })
      .then((doc) => {
        changes.push({ field: "Territory", from: "", to: `${doc.name} (جديدة)` });
        return doc.name;
      })
      .catch(async (error) => {
        // اتعملت من محاولة قبل كده - created by an earlier attempt
        const again = await list<{ name: string }>("Territory", { filters: [["name", "=", name]], fields: ["name"] }).catch(() => []);
        if (again[0]) return again[0].name;
        throw error;
      });
    ctx.creating.set(key, p);
    p.then((n) => ctx.territories.set(key, n)).catch(() => ctx.creating.delete(key));
  }
  return p;
}

// المنطقة ← Territory (leaf تحت All Territories): الموجودة بنفس الكتابة بعد التوحيد، أو بتتعمل جديدة. المحافظة مش منطقة = ""
// An area → a Territory (a leaf under All Territories): the existing one (normalized), or a new one. A governorate = ""
export async function ensureAreaTerritory(area: string): Promise<{ name: string; created: boolean }> {
  const a = area.replace(/\s+/g, " ").trim();
  if (!a || isGovernorate(a)) return { name: "", created: false };
  const all = await list<{ name: string }>("Territory", { fields: ["name"], filters: [["is_group", "=", 0]] });
  const ctx = { territories: new Map(all.map((t) => [normalizeArabic(t.name), t.name])), creating: new Map() } as unknown as Ctx;
  const changes: Change[] = [];
  const name = await ensureTerritory(ctx, a, changes);
  return { name, created: changes.length > 0 };
}

// القيم بعد التنضيف: المحافظة اللي اتكتبت في المنطقة بتروح للمحافظة - cleaned values: a governorate typed as the area goes to the governorate
function cleanFields(f: DraftFields): { fields: DraftFields; notes: string[] } {
  const out: DraftFields = {};
  const notes: string[] = [];
  for (const [k, v] of Object.entries(f) as [Field, string][]) if (typeof v === "string" && v.trim()) (out as Record<string, string>)[k] = v.trim();
  if (out.area && isGovernorate(out.area)) {
    notes.push(`"${out.area}" محافظة مش منطقة`);
    if (!out.governorate) out.governorate = out.area;
    delete out.area;
  }
  if (out.mobile) out.mobile = digits(out.mobile);
  return { fields: out, notes };
}

type CustomerDoc = {
  name: string;
  customer_name: string;
  customer_details?: string | null;
  territory: string | null;
  customer_group: string | null;
  mobile_no: string | null;
  customer_primary_contact: string | null;
  customer_primary_address: string | null;
  sales_team?: { sales_person: string; allocated_percentage: number }[];
};
type AddressDoc = { name: string; address_line1: string | null; city: string | null; state: string | null; phone: string | null };
type PhoneRow = { name?: string; phone: string; is_primary_mobile_no?: number; is_primary_phone?: number };

// ===== عميل واحد: كل الحقول المتقررة - one customer: every decided field =====
// done = الحقول اللي اتكتبت أو كانت متطابقة (بتتشال من المسودة)، والباقي بيفضل مستني - written / matching fields leave the draft
// segment = جملة / قطاعي بتاع الداشبورد (لو مجموعته الحالية رئيسية) - the dashboard segment (if his current group is a group node)
async function applyOne(ctx: Ctx, id: string, raw: DraftFields, segment?: "جملة" | "قطاعي"): Promise<{ changes: Change[]; notes: string[]; errors: string[]; done: Field[]; patch: CustomerPatch; pin?: string; renamedTo?: string }> {
  const { fields, notes } = cleanFields(raw);
  const changes: Change[] = [];
  const errors: string[] = [];
  const failed = new Set<Field>();
  const fail = (keys: Field[], e: unknown) => {
    keys.forEach((k) => failed.add(k));
    errors.push(`${keys.map((k) => FIELD_AR[k] ?? k).join(" / ")}: ${errAr(e)}`);
  };
  const patch: CustomerPatch = {};
  const chg = (key: Field, field: string, from: string, to: string) => changes.push({ field, from, to, key });
  const cust = await call<CustomerDoc>("frappe.client.get", { doctype: "Customer", name: id });
  const cu: Record<string, unknown> = {};
  const custKeys = new Set<Field>(); // الحقول اللي محتاجة حفظ العميل - the fields that need the customer save

  // ----- المنطقة ← Territory - the area → the Territory -----
  let territory = "";
  if (fields.area) {
    try {
      territory = await ensureTerritory(ctx, fields.area, changes);
      if ((cust.territory ?? "") !== territory) {
        cu.territory = territory;
        custKeys.add("area");
        chg("area", "area", cust.territory ?? "", territory);
      }
    } catch (e) {
      fail(["area"], e);
    }
  }
  // ----- الاسم ← customer_name (والكود بيتغير بعد الحفظ بـ rename_doc من غير دمج) - the name → customer_name (the ID is renamed after the save) -----
  if (fields.name && fields.name !== (cust.customer_name ?? "")) {
    cu.customer_name = fields.name;
    custKeys.add("name");
    chg("name", "name", cust.customer_name ?? "", fields.name);
  }
  // ----- النوع (جملة / قطاعي) ← سطر "تصنيف:" في Customer Details - the type → a "تصنيف:" line in the Customer Details -----
  // 🔒 مش Customer Group: لما بيتغير ERPNext بينسخه على كل فواتير العميل (حتى الملغية). التفاصيل في العميل بس
  // 🔒 Not the Customer Group: ERPNext copies a new group onto all of the customer's invoices. The details live on the customer only
  if (fields.segment === "جملة" || fields.segment === "قطاعي") {
    const details = String(cust.customer_details ?? "");
    const next = /تصنيف:\s*(جملة|قطاعي)/.test(details) ? details.replace(/تصنيف:\s*(جملة|قطاعي)/, `تصنيف: ${fields.segment}`) : `${details ? `${details.trimEnd()}\n` : ""}تصنيف: ${fields.segment}`;
    if (next !== details) {
      cu.customer_details = next;
      custKeys.add("segment");
      chg("segment", "segment", segment ?? "", fields.segment);
      patch.segment = fields.segment;
    }
  }
  // ----- المندوب ← Sales Team + التثبيت - the rep → the Sales Team + the pin -----
  let pin: string | undefined;
  if (fields.rep) {
    const rep = fields.rep;
    const team = cust.sales_team ?? [];
    pin = rep;
    if (rep === MOVE_FACTORY) {
      if (team.length) {
        cu.sales_team = [];
        custKeys.add("rep");
        chg("rep", "Sales Team", team.map((t) => t.sales_person).join("، "), "—");
      }
    } else if (rep === MOVE_DIST) {
      // موزع = في الداشبورد بس (مجموعة العميل مقفولة) - a distributor = dashboard only (the customer group is locked)
      notes.push("اتثبت موزع في الداشبورد بس (مجموعة العميل بتتغير من ERPNext)");
    } else {
      const sp = ctx.salesPersons.get(rep);
      if (!sp) notes.push(`${repLabel(rep)} ملوش Sales Person في ERPNext — اتثبت في الداشبورد بس`);
      else if (!(team.length === 1 && team[0].sales_person === sp && Number(team[0].allocated_percentage) === 100)) {
        cu.sales_team = [{ sales_person: sp, allocated_percentage: 100 }];
        custKeys.add("rep");
        chg("rep", "Sales Team", team.map((t) => t.sales_person).join("، "), sp);
      }
    }
  }
  // ----- الموبايل ← الـ Contact الأساسي - the mobile → the primary Contact -----
  if (fields.mobile && !/^01\d{9}$/.test(fields.mobile)) fail(["mobile"], `"${fields.mobile}" مش رقم موبايل (11 رقم ويبدأ بـ 01)`);
  else if (fields.mobile) {
    const mobile = fields.mobile;
    try {
      let contact = cust.customer_primary_contact || "";
      if (!contact) {
        const linked = await list<{ name: string }>("Contact", {
          filters: [["Dynamic Link", "link_doctype", "=", "Customer"], ["Dynamic Link", "link_name", "=", id]],
          fields: ["name"],
          order_by: "`tabContact`.is_primary_contact desc, `tabContact`.modified desc",
        });
        contact = linked[0]?.name ?? "";
      }
      if (contact) {
        const doc = await call<{ phone_nos?: PhoneRow[]; mobile_no?: string }>("frappe.client.get", { doctype: "Contact", name: contact });
        const rows = doc.phone_nos ?? [];
        const primary = rows.find((r) => r.is_primary_mobile_no);
        if (digits(primary?.phone) !== mobile) {
          // الرقم القديم بيفضل رقم تاني (مفيش حاجة بتتمسح) - the old number stays as a secondary one (nothing is deleted)
          const same = rows.find((r) => digits(r.phone) === mobile);
          const next: PhoneRow[] = rows.map((r) => ({ ...r, is_primary_mobile_no: r === same ? 1 : 0 }));
          if (!same) next.unshift({ phone: mobile, is_primary_mobile_no: 1, is_primary_phone: 0 });
          await setValue("Contact", contact, { phone_nos: next });
        }
      } else {
        const doc = await erpInsert<{ name: string }>("Contact", {
          first_name: cust.customer_name || id,
          is_primary_contact: 1,
          phone_nos: [{ phone: mobile, is_primary_mobile_no: 1 }],
          links: [{ link_doctype: "Customer", link_name: id }],
        });
        contact = doc.name;
      }
      if (cust.customer_primary_contact !== contact) cu.customer_primary_contact = contact;
      if (digits(cust.mobile_no) !== mobile) {
        cu.mobile_no = mobile;
        chg("mobile", "mobile", cust.mobile_no ?? "", mobile);
      }
      if (cu.customer_primary_contact || cu.mobile_no) custKeys.add("mobile");
      patch.mobile = mobile;
    } catch (e) {
      fail(["mobile"], e);
    }
  }
  // ----- العنوان / المحافظة / مدينة العنوان ← العنوان الأساسي - address / governorate / city → the primary address -----
  const addrKeys = (["address", "governorate", "area"] as Field[]).filter((k) => fields[k] && !failed.has(k));
  if (addrKeys.length) {
    try {
      const filters: unknown[] = cust.customer_primary_address
        ? [["name", "=", cust.customer_primary_address]]
        : [["Dynamic Link", "link_doctype", "=", "Customer"], ["Dynamic Link", "link_name", "=", id], ["disabled", "=", 0]];
      const found = await list<AddressDoc>("Address", {
        filters,
        fields: ["name", "address_line1", "city", "state", "phone"],
        order_by: "`tabAddress`.is_primary_address desc, `tabAddress`.modified desc",
      });
      const a = found[0];
      if (a) {
        const upd: Record<string, string> = {};
        if (fields.address && str(a.address_line1) !== fields.address) {
          upd.address_line1 = fields.address;
          changes.push({ field: "address", from: str(a.address_line1), to: fields.address });
        }
        if (territory && str(a.city) !== territory) {
          upd.city = territory;
          changes.push({ field: "city", from: str(a.city), to: territory });
        }
        if (fields.governorate && str(a.state) !== fields.governorate) {
          upd.state = fields.governorate;
          changes.push({ field: "governorate", from: str(a.state), to: fields.governorate });
        }
        if (Object.keys(upd).length) await setValue("Address", a.name, upd);
        if (!cust.customer_primary_address) cu.customer_primary_address = a.name;
        patch.addr = { id: a.name, line1: upd.address_line1 ?? str(a.address_line1), city: upd.city ?? str(a.city), state: upd.state ?? str(a.state), phone: str(a.phone) };
      } else if (fields.address || fields.governorate) {
        // عنوان جديد مربوط بالعميل (Address Line 1 و City/Town إجباريين) - a new address linked to the customer
        const keep = cust.territory && !isGovernorate(cust.territory) && !/^All Territories$/i.test(cust.territory) ? cust.territory : "";
        const city = territory || keep || "غير محدد";
        const line1 = fields.address || city;
        const doc = await erpInsert<{ name: string }>("Address", {
          address_title: cust.customer_name || id,
          address_type: "Billing",
          address_line1: line1,
          city,
          state: fields.governorate ?? "",
          country: ctx.country,
          phone: fields.mobile || cust.mobile_no || "",
          is_primary_address: 1,
          links: [{ link_doctype: "Customer", link_name: id }],
        });
        cu.customer_primary_address = doc.name;
        changes.push({ field: "address", from: "", to: `${line1} — ${city}${fields.governorate ? ` — ${fields.governorate}` : ""} (عنوان جديد)` });
        patch.addr = { id: doc.name, line1, city, state: fields.governorate ?? "", phone: fields.mobile || cust.mobile_no || "" };
      }
      if (cu.customer_primary_address) addrKeys.forEach((k) => custKeys.add(k));
    } catch (e) {
      fail(addrKeys, e);
    }
  }
  // ----- حفظ العميل مرة واحدة - one customer save -----
  let saveFailed = false;
  if (Object.keys(cu).length) {
    // 🔒 كان هنا "تصليح" المجموعة الرئيسية (عملاء مصنع التعبئة ← تجزئة / كبار العملاء) — اتشال: ERPNext كان بينسخ المجموعة
    // على كل فواتير العميل. عميل في مجموعة رئيسية: حفظه بيفشل برسالة ERPNext وبيفضل مستني (العنوان / الـ Contact بيتكتبوا عادي)
    // 🔒 The group-node "fix" used to live here; removed: ERPNext copied the group onto all of the customer's invoices. A customer in
    // a group node now fails to save with ERPNext's message and stays pending (his Address / Contact are still written)
    void segment;
    try {
      await setValue("Customer", id, cu);
      if (typeof cu.territory === "string") patch.territory = cu.territory;
      if (typeof cu.customer_group === "string") patch.group = cu.customer_group;
    } catch (e) {
      saveFailed = true;
      fail(Array.from(custKeys), e);
    }
  }
  // ✏️ الكود بيبقى الاسم الجديد (rename_doc من غير دمج). لو في عميل بالكود ده: الكود بيفضل زي ما هو والاسم اتغير
  // The ID becomes the new name (rename_doc, no merge). If another customer has that ID: the ID stays, the name did change
  let renamedTo: string | undefined;
  if (!saveFailed && typeof cu.customer_name === "string" && cu.customer_name !== id) {
    const want = cu.customer_name;
    try {
      const taken = await list<{ name: string }>("Customer", { filters: [["name", "=", want]], fields: ["name"] });
      if (taken.length) notes.push(`الاسم اتغير، والكود فضل "${id}" (في عميل تاني كوده "${want}")`);
      else {
        renamedTo = await erpRenameCustomer(id, want);
        changes.push({ field: "customer", from: id, to: renamedTo });
      }
    } catch (e) {
      fail(["name"], e);
    }
  }
  const done = (Object.keys(raw) as Field[]).filter((k) => !failed.has(k));
  // التغييرات اللي على العميل نفسه بتتشال من السجل لو حفظه فشل (العنوان / الـ Contact اتكتبوا فعلا فبيفضلوا)
  // Changes on the customer itself leave the log if its save failed (the address / contact were really written, so they stay)
  if (typeof cu.customer_name === "string" && !saveFailed) patch.name = cu.customer_name;
  return { changes: changes.filter((c) => !c.key || !saveFailed), notes, errors, done, patch, pin: pin && !failed.has("rep") ? pin : undefined, renamedTo };
}

// ===== اللي اتقرر من المسودة - what was decided in a draft =====
// تعديلك / خد الشيت / النقل = متقرر. قيمة جت من الشيت لوحدها = بس بعد «✓ تمام» (تأكيد الشيت) للعميل ده
// Your edit / take-the-sheet / a move = decided. A value that came from the sheet by itself = only after its ✓ تمام
export function decidedFields(d: DraftEntry, sheetOk: boolean): DraftFields {
  return Object.fromEntries(Object.entries(d.fields).filter(([k, v]) => typeof v === "string" && v.trim() && (sheetOk || !d.sheet?.includes(k)))) as DraftFields;
}

// الخط اللي العميل بيتحسب عليه (للسجل والملخص) - the route a customer is filed under (log and summary)
function routeOf(r: CustomerRow | undefined, d?: DraftEntry): string {
  const rep = d?.fields.rep;
  if (rep && rep !== MOVE_FACTORY && rep !== MOVE_DIST) return rep;
  return r?.repId ?? r?.reps[0] ?? "";
}

async function pool<T>(items: T[], n: number, fn: (item: T, index: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i], i);
      }
    })
  );
}

// محاولة تانية للأخطاء اللي بتروح لوحدها (مفيش رد / 5xx / 429) - a second try for transient errors
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (error) {
      const transient = /no answer|request failed|timeout|timed out|ECONNRESET|fetch failed|HTTP 5\d\d|HTTP 429|not JSON/i.test(errText(error));
      if (!transient || i >= tries) throw error;
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

// ===== الكتابة - the write =====
// ids = العملاء دول بس (null = كل المسودات)، newKeys = "عميل جديد" دول بس (null = كلهم، [] = ولا واحد)
// limit = أقصى عدد عملاء في المرة (الباقي بيفضل مستني - للـ API)، dry = من غير كتابة
// ids = only these customers (null = every draft); newKeys = only these "new customer" items (null = all, [] = none);
// limit = max customers per call (the rest stay pending - for the API)
export async function syncCustomers(opts: {
  ids?: string[] | null;
  newKeys?: string[] | null;
  by: string;
  limit?: number;
  concurrency?: number;
  onResult?: (r: CustomerResult) => void;
}): Promise<SyncRun> {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const by = opts.by || "الداشبورد";
  const [{ states, acks }, drafts, items, links] = await Promise.all([store.list(), store.drafts(), store.sheetItems(), store.sheetLinks()]);
  const { rows } = await customerRows();
  const byId = new Map(rows.map((r) => [r.id, r]));
  // السلة بتتحسب من الداتا والتعديل جواها بيتكتب على طول؛ "❌ هيتحذفوا" بس هي اللي مش بتتكتب
  // The basket is computed and edits inside it are written at once; only "to delete" customers are never written
  const inBasket = new Set(states.filter((x) => x.state === "delete").map((x) => x.id));
  const sheetOk = new Set(acks.filter((a) => a.problem === "sheet").map((a) => a.id));
  const want = opts.ids ? new Set(opts.ids) : null;
  const results: CustomerResult[] = [];
  const todo: { d: DraftEntry; fields: DraftFields }[] = [];
  for (const d of drafts) {
    if (want && !want.has(d.id)) continue;
    const r = byId.get(d.id);
    const base = { id: d.id, name: r?.name ?? d.id, route: routeOf(r, d), changes: [], notes: [], errors: [] };
    if (inBasket.has(d.id)) {
      results.push({ ...base, status: "basket" });
      continue;
    }
    const fields = decidedFields(d, sheetOk.has(d.id));
    if (Object.keys(fields).length === 0) results.push({ ...base, status: "waiting" });
    else todo.push({ d, fields });
  }
  const newItems = items.filter((i) => i.kind === "missing" && i.status === "new" && !links.has(i.key) && (opts.newKeys === undefined || opts.newKeys === null || opts.newKeys.includes(i.key)));
  const limit = opts.limit ?? Infinity;
  const now = todo.slice(0, limit);
  const later = todo.slice(limit);
  for (const t of later) results.push({ id: t.d.id, name: byId.get(t.d.id)?.name ?? t.d.id, route: routeOf(byId.get(t.d.id), t.d), status: "waiting", changes: [], notes: ["لسه — في الدفعة الجاية"], errors: [] });
  const ctx = now.length || newItems.length ? await loadCtx() : null;
  if (ctx) {
    const itemOf = new Map(items.map((i) => [i.key, i]));
    for (const [key, cid] of Array.from(links.entries())) {
      const it = itemOf.get(key);
      if (it) ctx.linkedRoutes.set(cid, new Set([...Array.from(ctx.linkedRoutes.get(cid) ?? []), ...routeMobiles(it)]));
    }
  }

  const finish = async (res: CustomerResult, out: Awaited<ReturnType<typeof applyOne>> | null, error?: unknown) => {
    if (error) res.errors.push(errAr(error));
    if (out) {
      res.changes.push(...out.changes);
      res.notes.push(...out.notes);
      res.errors.push(...out.errors);
      patchCustomer(res.id, out.patch);
      if (out.pin) {
        const pins = await store.pins();
        if (pins.get(res.id) !== out.pin) await store.pin(res.id, out.pin, by);
      }
      // الكود اتغير: كل حاجة عندنا بتنتقل للكود الجديد والتحميل الجاي من الأول - the ID changed: our records move, the next load is fresh
      if (out.renamedTo && out.renamedTo !== res.id) {
        await store.renamed(res.id, out.renamedTo);
        res.renamedTo = out.renamedTo;
        invalidateCustomers();
      }
    }
    res.status = res.errors.length ? "failed" : res.changes.length ? "written" : "matched";
    const log = [];
    if (res.changes.length)
      log.push({ route: res.route, customerId: res.id, action: "🖥️ اتسجل في ERPNext", detail: res.changes.map((c) => `${FIELD_AR[c.field] ?? c.field}: من ${valueAr(c.field, c.from)} لـ ${valueAr(c.field, c.to)}`).join(" · "), by });
    if (res.notes.length) log.push({ route: res.route, customerId: res.id, action: "ℹ️ ملاحظة", detail: res.notes.join(" · "), by });
    if (res.errors.length) log.push({ route: res.route, customerId: res.id, action: "⚠ متسجلش في ERPNext", detail: res.errors.join(" · "), by });
    if (log.length) await store.log(log).catch(() => {});
    opts.onResult?.(res);
  };

  await pool(now, opts.concurrency ?? 4, async ({ d, fields }) => {
    const r = byId.get(d.id);
    const res: CustomerResult = { id: d.id, name: r?.name ?? d.id, route: routeOf(r, d), status: "failed", changes: [], notes: [], errors: [] };
    let out: Awaited<ReturnType<typeof applyOne>> | null = null;
    try {
      out = await withRetry(() => applyOne(ctx!, d.id, fields, r?.segment));
      await store.finishDraft(d.id, out.done, out.errors.join(" · "));
    } catch (error) {
      await store.finishDraft(d.id, [], errAr(error)).catch(() => {});
      await finish(res, null, error);
      results.push(res);
      return;
    }
    await finish(res, out);
    results.push(res);
  });

  // ===== "➕ عميل جديد" ← Customer جديد في ERPNext + الموبايل والعنوان والمندوب - a new ERPNext customer =====
  // نفس الاسم = ورا بعض (عشان التاني يلاقي الأول ومايتعملش مرتين) - the same name runs in sequence (the second finds the first)
  const created: CustomerResult[] = [];
  const byName = new Map<string, SheetItem[]>();
  for (const i of newItems) {
    const k = normalizeArabic(str(i.data.name));
    byName.set(k, [...(byName.get(k) ?? []), i]);
  }
  await pool(Array.from(byName.values()), opts.concurrency ?? 4, async (group) => {
    for (const item of group) {
      const res = await createNew(ctx!, store, item, by);
      if (res.status !== "failed") invalidateCustomers();
      created.push(res);
      opts.onResult?.(res);
    }
  });

  const all = [...results, ...created];
  const summary: SyncSummary = {
    written: all.filter((r) => r.status === "written").length,
    matched: all.filter((r) => r.status === "matched").length,
    failed: all.filter((r) => r.status === "failed").length,
    pending: results.filter((r) => r.status === "waiting" && r.notes.length).length,
    basket: results.filter((r) => r.status === "basket").length,
    errors: all.filter((r) => r.status === "failed").slice(0, 5).map((r) => `${r.name}: ${r.errors[0] ?? ""}`),
  };
  return { results, created, summary };
}

// ===== «➕ عميل جديد» من الداشبورد (خط أو موزعين): Customer جديد + الموبايل والعنوان والمنطقة والنوع والخط =====
// «➕ New customer» from the dashboard (a route or the distributors): a new Customer + mobile, address, area, type and route.
// نفس الاسم ونفس المنطقة أو نفس الموبايل = موجود قبل كده (مش بنعمل نسخة) - same name with the same area or mobile = already exists
export async function createCustomer(input: DraftFields & { name: string }, by: string): Promise<CustomerResult> {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const name = input.name.trim();
  const res: CustomerResult = { id: "", name, route: input.rep ?? "", status: "failed", changes: [], notes: [], errors: [] };
  const { rows } = await customerRows();
  const key = normalizeArabic(name);
  const mobile = digits(input.mobile);
  const areaKey = normalizeArabic(input.area ?? "");
  const twin = rows.find((r) => normalizeArabic(r.name) === key && ((areaKey && r.areaKey === areaKey) || (mobile && digits(r.mobile) === mobile)));
  if (twin) {
    res.errors.push(`موجود قبل كده: "${twin.name}"${twin.area ? ` — ${twin.area}` : ""} (نفس الاسم و${areaKey && twin.areaKey === areaKey ? "نفس المنطقة" : "نفس الموبايل"})`);
    return res;
  }
  try {
    const ctx = await loadCtx();
    const { fields } = cleanFields(input);
    const territory = fields.area ? await ensureTerritory(ctx, fields.area, res.changes) : "";
    // المجموعة وقت الإنشاء بس (لسه مفيش فواتير يتنسخ عليها) - the group at creation only (no invoices to copy onto yet)
    const group = segmentGroup((fields.segment as "جملة" | "قطاعي") || "قطاعي", ctx.groups);
    const doc = await erpInsert<{ name: string }>("Customer", {
      customer_name: name,
      customer_type: "Company",
      ...(group ? { customer_group: group } : {}),
      ...(territory ? { territory } : {}),
    });
    res.id = doc.name;
    res.changes.push({ field: "customer", from: "", to: doc.name });
    if (doc.name !== name) res.notes.push(`ERPNext عمل الكود "${doc.name}" (في عميل تاني بنفس الاسم في منطقة تانية)`);
    const rest: DraftFields = { ...input };
    delete rest.name;
    const out = await withRetry(() => applyOne(ctx, doc.name, rest, (fields.segment as "جملة" | "قطاعي") || "قطاعي"));
    res.changes.push(...out.changes);
    res.notes.push(...out.notes);
    res.errors.push(...out.errors);
    if (input.rep) await store.pin(doc.name, input.rep, by);
    // اللي فشل بيفضل مسودة بالغلط بتاعه (بيظهر في "⚠ متسجلش في السيستم") - what failed stays a draft with its error
    const left = Object.fromEntries(Object.entries(rest).filter(([k, v]) => v && k !== "rep" && !out.done.includes(k as Field))) as DraftFields;
    if (Object.keys(left).length) {
      await store.setDraft(doc.name, left, by);
      await store.finishDraft(doc.name, [], out.errors.join(" · "));
    }
    res.status = res.errors.length ? "failed" : "written";
  } catch (error) {
    res.errors.push(errAr(error));
  }
  invalidateCustomers();
  const entries = [];
  if (res.id) entries.push({ route: res.route, customerId: res.id, action: "➕ عميل جديد", detail: res.changes.map((c) => `${FIELD_AR[c.field] ?? c.field}: ${valueAr(c.field, c.to)}`).join(" · "), by });
  if (res.errors.length) entries.push({ route: res.route, customerId: res.id, action: "⚠ متسجلش في ERPNext", detail: `${name}: ${res.errors.join(" · ")}`, by });
  if (entries.length) await store.log(entries).catch(() => {});
  return res;
}

// عميل جديد: نفس الاسم من صف شيت تاني لنفس الخط = هو؛ اسم موجود في ERPNext من قبل كده = محتاج «هو ده» (مش بنعمل نسخة)
// A new customer: one with the same name created today (by the upload file) = him; an older same name = needs «هو ده» (no duplicate)
const routeMobiles = (i: SheetItem) => (Array.isArray(i.data.mobiles) ? (i.data.mobiles as string[]) : []).map(digits).filter(Boolean).map((m) => `${i.route}|${m}`);
async function createNew(ctx: Ctx, store: Store, item: SheetItem, by: string): Promise<CustomerResult> {
  const name = str(item.data.name);
  const res: CustomerResult = { id: "", name, route: item.route, status: "failed", changes: [], notes: [], errors: [] };
  const log = async () => {
    const entries = [];
    if (res.changes.length)
      entries.push({ route: res.route, customerId: res.id, action: "➕ اتعمل في ERPNext", detail: res.changes.map((c) => `${FIELD_AR[c.field] ?? c.field}: ${valueAr(c.field, c.to)}`).join(" · "), by });
    if (res.errors.length) entries.push({ route: res.route, customerId: res.id, action: "⚠ متسجلش في ERPNext", detail: `${name}: ${res.errors.join(" · ")}`, by });
    if (entries.length) await store.log(entries).catch(() => {});
  };
  if (!name) {
    res.errors.push("من غير اسم");
    await log();
    return res;
  }
  try {
    const area0 = str(item.data.area) && !isGovernorate(str(item.data.area)) ? str(item.data.area) : "";
    const suffix = area0 || str(item.data.governorate) || (item.route ? repLabel(item.route) : "");
    const same = await list<{ name: string; creation: string; customer_name: string; territory: string | null }>("Customer", {
      filters: [["customer_name", "in", [name, `${name} - ${suffix}`]]],
      fields: ["name", "creation", "customer_name", "territory"],
    });
    let id = "";
    // العميل = الاسم + المنطقة: نفس الاسم ونفس المنطقة (أو "<الاسم> - <المنطقة>") = هو، أو نفس الرقم من صف تاني لنفس الخط.
    // نفس الاسم في منطقة تانية = محل تاني، بيتعمل باسم "<الاسم> - <المنطقة>"
    // A customer = name + area: the same name and area (or "<name> - <area>") = him, or the same number from another row of
    // this route. The same name in another area = another shop, created as "<name> - <area>"
    const mine = routeMobiles(item);
    const ours =
      same.find((c) => c.customer_name === `${name} - ${suffix}` || (c.customer_name === name && !!area0 && sameArea(c.territory ?? "", area0))) ??
      same.find((c) => mine.some((k) => ctx.linkedRoutes.get(c.name)?.has(k)));
    const fresh = ours ? [ours] : [];
    const finalName = same.some((c) => c.customer_name === name) ? `${name} - ${suffix}` : name;
    const raw: DraftFields = {
      mobile: (Array.isArray(item.data.mobiles) ? (item.data.mobiles as string[]) : []).map(digits).find((m) => /^01\d{9}$/.test(m)) ?? "",
      area: str(item.data.area),
      address: str(item.data.address),
      governorate: str(item.data.governorate),
      // الخط من المنطقة (customers.areaRoutes)، وإلا مندوب الشيت - the route from the area, else the sheet rep
      rep: routeForArea(area0, str(item.data.governorate)) || (dashboardConfig.sales.reps.some((r) => r.id === item.route) ? item.route : ""),
    };
    if (fresh[0]) {
      id = fresh[0].name;
      res.notes.push("نفس العميل (نفس الاسم والمنطقة) — اتربط بيه");
    } else {
      const { fields } = cleanFields(raw);
      const territory = fields.area ? await ensureTerritory(ctx, fields.area, res.changes) : "";
      const group = groupFor()["قطاعي"];
      const doc = await erpInsert<{ name: string }>("Customer", {
        customer_name: finalName,
        customer_type: "Company",
        ...(group && ctx.groups.has(group) ? { customer_group: group } : {}),
        ...(territory ? { territory } : {}),
      });
      id = doc.name;
      res.changes.push({ field: "customer", from: "", to: id });
    }
    res.id = id;
    await store.linkSheetCustomer(item.key, id, by);
    ctx.linkedRoutes.set(id, new Set([...Array.from(ctx.linkedRoutes.get(id) ?? []), ...mine]));
    const out = await withRetry(() => applyOne(ctx, id, raw, "قطاعي"));
    res.changes.push(...out.changes);
    res.notes.push(...out.notes);
    res.errors.push(...out.errors);
    if (out.pin) await store.pin(id, out.pin, by);
    // اللي فشل بيفضل مسودة على العميل الجديد (بيتعاد مع «🔁 جرّب تاني») - what failed stays a draft on the new customer (retried)
    const left = Object.fromEntries(Object.entries(raw).filter(([k, v]) => v && !out.done.includes(k as Field))) as DraftFields;
    if (Object.keys(left).length) {
      await store.setDraft(id, left, by);
      await store.finishDraft(id, [], out.errors.join(" · "));
    }
    res.status = res.errors.length ? "failed" : "written";
  } catch (error) {
    res.errors.push(errAr(error));
  }
  await log();
  return res;
}

// ===== المراجعة (قراية بس): كل القرارات المحفوظة لكل خط، وهل ERPNext مطابق - the audit (read-only) =====
export type RouteAudit = {
  route: string;
  customers: number;
  basket: number;
  drafts: { customers: number; own: number; sheetConfirmed: number; sheetWaiting: number; moves: number; fields: Record<string, number> };
  conflicts: { taken: number; kept: number; open: number };
  missing: { decidedNew: number; created: number; open: number; dismissed: number };
  acks: number;
  pins: number;
  decided: { fields: number; matching: number; pending: number; inBasket: number };
};
export async function auditDecisions(): Promise<{ routes: RouteAudit[]; salesPersons: Map<string, string> }> {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const [{ states, acks }, drafts, items, links, pins] = await Promise.all([store.list(), store.drafts(), store.sheetItems(), store.sheetLinks(), store.pins()]);
  const basket = states.filter((x) => x.state === "delete");
  const { rows } = await customerRows();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const inBasket = new Set(basket.map((b) => b.id));
  const sheetOk = new Set(acks.filter((a) => a.problem === "sheet").map((a) => a.id));
  const groups = groupFor();
  const ids = [...cfg.routes.map((r) => r.repId), ""];
  const blank = (route: string): RouteAudit => ({
    route, customers: 0, basket: 0, drafts: { customers: 0, own: 0, sheetConfirmed: 0, sheetWaiting: 0, moves: 0, fields: {} },
    conflicts: { taken: 0, kept: 0, open: 0 }, missing: { decidedNew: 0, created: 0, open: 0, dismissed: 0 }, acks: 0, pins: 0,
    decided: { fields: 0, matching: 0, pending: 0, inBasket: 0 },
  });
  const out = new Map(ids.map((id) => [id, blank(id)]));
  const at = (route: string) => out.get(ids.includes(route) ? route : "")!;
  const draftOf = new Map(drafts.map((d) => [d.id, d]));
  for (const r of rows) if (!r.isDistributor && r.repId && !isMisfit(r)) at(r.repId).customers += 1;
  for (const b of basket) at(byId.get(b.id)?.repId ?? "").basket += 1;
  for (const a of acks) at(routeOf(byId.get(a.id), draftOf.get(a.id))).acks += 1;
  for (const [id] of Array.from(pins.entries())) at(routeOf(byId.get(id))).pins += 1;
  const matches = (r: CustomerRow | undefined, k: string, v: string) => {
    if (!r) return false;
    if (k === "mobile") return digits(r.mobile) === digits(v);
    if (k === "area") return !!r.territory && normalizeArabic(r.territory) === normalizeArabic(v);
    if (k === "address") return normalizeArabic(r.addr?.line1 ?? "") === normalizeArabic(v);
    if (k === "governorate") return normalizeArabic(r.addr?.state ?? "") === normalizeArabic(v);
    if (k === "segment") return r.group === groups[v as "جملة" | "قطاعي"];
    if (k === "rep") return pins.get(r.id) === v || r.repId === v;
    return false;
  };
  for (const d of drafts) {
    const r = byId.get(d.id);
    const a = at(routeOf(r, d));
    a.drafts.customers += 1;
    const decided = decidedFields(d, sheetOk.has(d.id));
    for (const [k, v] of Object.entries(d.fields) as [string, string][]) {
      a.drafts.fields[k] = (a.drafts.fields[k] ?? 0) + 1;
      if (k === "rep" && !d.sheet?.includes(k)) a.drafts.moves += 1;
      else if (!d.sheet?.includes(k)) a.drafts.own += 1;
      else if (sheetOk.has(d.id)) a.drafts.sheetConfirmed += 1;
      else a.drafts.sheetWaiting += 1;
      if (!(k in decided)) continue;
      a.decided.fields += 1;
      if (inBasket.has(d.id)) a.decided.inBasket += 1;
      else if (matches(r, k, v)) a.decided.matching += 1;
      else a.decided.pending += 1;
    }
  }
  for (const i of items) {
    const a = at(i.route);
    if (i.kind === "conflict") {
      if (i.status === "taken") a.conflicts.taken += 1;
      else if (i.status === "kept") a.conflicts.kept += 1;
      else a.conflicts.open += 1;
    } else if (i.kind === "missing") {
      if (i.status === "new" && links.has(i.key)) a.missing.created += 1;
      else if (i.status === "new") a.missing.decidedNew += 1;
      else if (i.status === "dismissed") a.missing.dismissed += 1;
      else a.missing.open += 1;
    }
  }
  return { routes: Array.from(out.values()), salesPersons: await salesPersonsOf() };
}

// ===== المنطقة ← الخط (customers.areaRoutes، وإلا governorateRoutes) - area → route =====
const AREA_ROUTES = new Map(Object.entries(cfg.areaRoutes).map(([k, v]) => [normalizeArabic(k), v]));
const GOV_ROUTES = new Map(Object.entries(cfg.governorateRoutes).map(([k, v]) => [normalizeArabic(k).replace(/^ال/, ""), v]));
const REP_IDS = new Set(dashboardConfig.sales.reps.map((r) => r.id));
export function routeForArea(area: string, governorate: string): string {
  const a = area && !isGovernorate(area) ? AREA_ROUTES.get(normalizeArabic(area)) : undefined;
  if (a) return a;
  const g = GOV_ROUTES.get(normalizeArabic(governorate || (isGovernorate(area) ? area : "")).replace(/^ال/, ""));
  return g ?? "";
}

// ===== 📥 استيراد كل الشيتات: اللي مش مربوط يتعمل، والمربوط ياخد الخانات الناقصة بس =====
// Importing every sheet customer: unlinked ones are created; linked ones get only the fields ERPNext is missing
export type ImportAllResult = { route: string; name: string; id: string; kind: "created" | "updated" | "same" | "skipped" | "failed"; detail: string };
const sameArea = (a: string, b: string) => {
  const x = normalizeArabic(a);
  const y = normalizeArabic(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};
export async function importAllFromSheets(opts: { by: string; onResult?: (r: ImportAllResult) => void; dry?: boolean }): Promise<ImportAllResult[]> {
  const store = customerStore();
  if (!store) throw new Error("DATABASE_URL مش متظبط");
  const by = opts.by;
  const [records, links, items, pins] = await Promise.all([store.sheetRecords(), store.sheetLinks(), store.sheetItems(), store.pins()]);
  const { rows } = await customerRows();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const itemByKey = new Map(items.map((i) => [i.key, i]));
  const ctx = await loadCtx();
  const out: ImportAllResult[] = [];
  const push = (r: ImportAllResult) => {
    out.push(r);
    opts.onResult?.(r);
  };
  const validMobile = (ms: string[]) => ms.map(digits).find((m) => /^01\d{9}$/.test(m)) ?? "";
  const cleanArea = (a: string) => (a && !isGovernorate(a) ? a.trim() : "");

  // ----- المربوطين: الخانات الناقصة بس (عمرها ما بتكتب فوق قيمة موجودة) - linked: missing fields only -----
  const linkedRecs = new Map<string, typeof records>();
  const unlinked: typeof records = [];
  for (const rec of records) {
    const id = (rec.customerId && byId.has(rec.customerId) ? rec.customerId : null) ?? links.get(`missing:${rec.key}`) ?? null;
    if (id && byId.has(id)) linkedRecs.set(id, [...(linkedRecs.get(id) ?? []), rec]);
    else unlinked.push(rec);
  }
  await pool(Array.from(linkedRecs.entries()), 4, async ([id, recs]) => {
    const r = byId.get(id)!;
    const latest = recs.slice().sort((a, b) => b.last.localeCompare(a.last));
    const pick = (f: (x: (typeof records)[number]) => string) => latest.map(f).find((v) => v.trim())?.trim() ?? "";
    const dismissed = (k: string) => itemByKey.get(`fill:${id}:${k}`)?.status === "dismissed";
    const fields: DraftFields = {};
    const mobile = validMobile(latest.flatMap((x) => x.mobiles));
    if (!r.mobile && mobile && !dismissed("mobile")) fields.mobile = mobile;
    const area = pick((x) => cleanArea(x.area));
    if (!r.areaKey && area && !dismissed("area")) fields.area = area;
    const address = pick((x) => x.address);
    if (!r.addr?.line1 && !r.address && address && !dismissed("address")) fields.address = address;
    const gov = pick((x) => x.governorate);
    if (!r.addr?.state && gov && !dismissed("governorate")) fields.governorate = gov;
    // من غير مندوب (ولا تثبيت بالإيد): الخط من المنطقة - no rep (and no manual pin): the route from the area
    if (!r.repId && !r.isDistributor && !pins.has(id) && !cfg.repOverrides[id]) {
      const route = routeForArea(r.area ?? area, r.addr?.state || gov) || (REP_IDS.has(recs[0].route) ? recs[0].route : "");
      if (route) fields.rep = route;
    }
    const route = fields.rep ?? r.repId ?? recs[0].route;
    if (Object.keys(fields).length === 0) return push({ route, name: r.name, id, kind: "same", detail: "" });
    if (opts.dry) return push({ route, name: r.name, id, kind: "updated", detail: Object.keys(fields).join("، ") });
    try {
      const res = await withRetry(() => applyOne(ctx, id, fields, r.segment));
      patchCustomer(id, res.patch);
      if (res.pin) await store.pin(id, res.pin, by);
      const detail = res.changes.map((c) => `${FIELD_AR[c.field] ?? c.field}: ${valueAr(c.field, c.to)}`).join(" · ");
      if (res.changes.length) await store.log([{ route, customerId: id, action: "📥 من الشيت (ناقص)", detail, by }]).catch(() => {});
      push({ route, name: r.name, id, kind: res.errors.length ? "failed" : "updated", detail: res.errors.join(" · ") || detail });
    } catch (e) {
      push({ route, name: r.name, id, kind: "failed", detail: errText(e) });
    }
  });

  // ----- اللي مش مربوط: عميل جديد (نفس الاسم + نفس المنطقة = نفس المحل) - unlinked: a new customer -----
  const groups = new Map<string, typeof records>();
  for (const rec of unlinked) groups.set(normalizeArabic(rec.name), [...(groups.get(normalizeArabic(rec.name)) ?? []), rec]);
  await pool(Array.from(groups.values()), 3, async (group) => {
    for (const rec of group) {
      const status = itemByKey.get(`missing:${rec.key}`)?.status;
      const name = rec.name.trim();
      const area = cleanArea(rec.area);
      const gov = rec.governorate.trim();
      const route = routeForArea(area, gov) || (REP_IDS.has(rec.route) ? rec.route : "");
      if (status === "dismissed") {
        push({ route, name, id: "", kind: "skipped", detail: "اخترت «✓ سيبه» (مش محتاجه)" });
        continue;
      }
      try {
        const suffix = area || gov || (route ? repLabel(route) : "") || validMobile(rec.mobiles).slice(-4);
        const same = await list<{ name: string; customer_name: string; territory: string | null }>("Customer", {
          filters: [["customer_name", "in", [name, `${name} - ${suffix}`]]],
          fields: ["name", "customer_name", "territory"],
        });
        const hit = same.find((c) => c.customer_name === `${name} - ${suffix}` || (c.customer_name === name && area && sameArea(c.territory ?? "", area)));
        let id = hit?.name ?? "";
        let created = false;
        if (!id) {
          const finalName = same.some((c) => c.customer_name === name) ? `${name} - ${suffix}` : name;
          if (opts.dry) {
            push({ route, name: finalName, id: "", kind: "created", detail: [area, gov, route].filter(Boolean).join(" · ") });
            continue;
          }
          const territory = area ? await ensureTerritory(ctx, area, []) : "";
          const group = groupFor()["قطاعي"];
          const doc = await erpInsert<{ name: string }>("Customer", {
            customer_name: finalName,
            customer_type: "Company",
            ...(group && ctx.groups.has(group) ? { customer_group: group } : {}),
            ...(territory ? { territory } : {}),
          });
          id = doc.name;
          created = true;
        }
        if (opts.dry) {
          push({ route, name, id, kind: "same", detail: "موجود (نفس الاسم والمنطقة)" });
          continue;
        }
        await store.linkSheetCustomer(`missing:${rec.key}`, id, by);
        const raw: DraftFields = { mobile: validMobile(rec.mobiles), area, address: rec.address.trim(), governorate: gov, rep: route };
        const fields = Object.fromEntries(Object.entries(raw).filter(([, v]) => v)) as DraftFields;
        // اللي اتلاقى موجود: الخانات الناقصة بس - an existing one: missing fields only
        if (!created) {
          const r = byId.get(id);
          if (r?.mobile) delete fields.mobile;
          if (r?.areaKey) delete fields.area;
          if (r?.addr?.line1 || r?.address) delete fields.address;
          if (r?.addr?.state) delete fields.governorate;
          if (r?.repId || pins.has(id)) delete fields.rep;
        }
        const res = Object.keys(fields).length ? await withRetry(() => applyOne(ctx, id, fields, "قطاعي")) : null;
        if (res?.pin) await store.pin(id, res.pin, by);
        const detail = [created ? `اتعمل: ${id}` : `اتربط بـ ${id}`, ...(res?.changes ?? []).map((c) => `${FIELD_AR[c.field] ?? c.field}: ${valueAr(c.field, c.to)}`)].join(" · ");
        await store.log([{ route, customerId: id, action: created ? "➕ اتعمل من الشيت" : "🔗 اتربط من الشيت", detail, by }]).catch(() => {});
        push({ route, name: id, id, kind: res?.errors.length ? "failed" : created ? "created" : "updated", detail: res?.errors.join(" · ") || detail });
      } catch (e) {
        push({ route, name, id: "", kind: "failed", detail: errText(e) });
      }
    }
  });
  invalidateCustomers();
  return out;
}
