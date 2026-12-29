import { actorName, viewerOf } from "@/lib/viewer";
import { ALL_ONLY_BODY_ACTIONS, can } from "@/lib/access";
import { shareScopeOf } from "@/lib/share";
import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { customerExists, customerRows, invalidateCustomers } from "@/lib/customers";
import { routeCustomerIds } from "@/lib/customer-drafts";
import { createCustomer, syncCustomers, type CustomerResult } from "@/lib/customer-sync";
import { isGovernorate, isMisfit } from "@/lib/customer-insights";
import { basketTabsOf, MISSING_AR, MISSING_TABS, missingTabs } from "@/lib/customer-basket";
import { dashboardConfig } from "@/config/dashboard.config";
import type { DraftFields, SheetItem } from "@/lib/customer-store";
import { MOVE_DIST, MOVE_FACTORY, type SheetConflict, type SheetMissing, type SyncSummary } from "@/lib/customer-types";
import { customerTransactions, erpDelete, erpMergeCustomer, erpPost, ErpError, ErpWriteBlocked } from "@/lib/erp";
import { aliasText } from "@/lib/rep-alias";
import { fieldsText, logAction, PROBLEM_AR, repLabelAr } from "@/lib/review-log";
import { logged } from "@/lib/ops-log";
import { noteChange } from "@/lib/customer-changes";
import { recordEdit, removeFromRoute, routeRepOf } from "@/lib/customer-moves";
import { saveLocation } from "@/lib/rep-location";
import { RepError } from "@/lib/rep-sales";
import { viewAsNow } from "@/lib/view-as-server";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
// عملاء في الطلب الواحد (الباقي بيكمل لوحده من المتصفح بـ "push") - customers per request (the browser continues with "push")
const SYNC_LIMIT = 12;

// سلة العملاء و"تمت المراجعة" لكل خط (Postgres بتاعنا، مش ERPNext) - محمي بكوكي الدخول
// The customers basket and the "reviewed" flag (our Postgres, not ERPNext) - behind the login cookie
// GET  /api/customers/basket                       → { enabled, basket, reviewed }
// POST /api/customers/basket { action: "add", ids, route, reason?, by }   للسلة - to the basket
//                            { action: "reason", ids, reason }  سبب بعدين ("" = شيله) - a reason later ("" removes it)
//                            { action: "restore" | "review" | "unreview", ids, by? }
//                            { action: "disable", id }  اقفل العميل في ERPNext (Customer.disabled = 1)
//                            { action: "erpDelete", id, by }  🗑️ حذف نهائي من ERPNext (+ الـ Contact / Address اللي عليه بس)
//                              عليه فواتير / دفعات = { cannotDelete, invoices, payments } (والصفحة بتعرض «اقفله بدل كده»)
//                            { action: "dupOk", groupKey, on, by }  👥 «✓ محلات مختلفة» (أو رجّعها)
//                            { action: "dupRow", ids, decision: "distinct" | "review" | "main" | "", group, by }  👥 قرار لصف
//                            { action: "merge", keep, drop, by }  👥 دمج: الخانات الناقصة + الفواتير بتروح لـ keep، وdrop بيتشال من ERPNext
//                            { action: "keep" | "toDelete" | "unstate", ids, by }  🗑️ السلة: «↩ استرجاع» للخط / «❌ للحذف» / شيل العلامة
//                            { action: "push", ids? | route? }  🔁 جرّب تاني / كمّل: اكتب اللي لسه مستني في ERPNext - retry / continue
// كل حركة بتتكتب في ERPNext على طول (lib/customer-sync.ts) والرد فيه sync = النتيجة - every action is written at once; sync = the result
const MAX_IDS = 500;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// شيتات المناديب للمتصفح: "مختلف عن الشيت" و"مش لاقيهم في السيستم" - the reps' sheets for the browser
function sheetView(items: SheetItem[]): { conflicts: SheetConflict[]; missing: SheetMissing[] } {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    conflicts: items
      .filter((i) => i.kind === "conflict" && i.customerId && i.field)
      .map((i) => ({
        key: i.key, route: i.route, customerId: i.customerId!, field: i.field as SheetConflict["field"],
        sheetValue: i.sheetValue, erpValue: i.erpValue, hint: str(i.data.hint), status: (i.status === "taken" || i.status === "kept" ? i.status : "") as SheetConflict["status"],
      })),
    missing: items
      .filter((i) => i.kind === "missing")
      .map((i) => ({
        key: i.key, route: i.route, name: aliasText(str(i.data.name)), mobiles: Array.isArray(i.data.mobiles) ? (i.data.mobiles as string[]) : [],
        area: str(i.data.area), address: str(i.data.address), governorate: str(i.data.governorate), rep: aliasText(str(i.data.rep)),
        first: str(i.data.first), last: str(i.data.last), reason: i.data.reason === "ambiguous" ? "ambiguous" : "notFound",
        candidates: Array.isArray(i.data.candidates) ? (i.data.candidates as { id: string; name: string }[]).map((c) => ({ ...c, name: aliasText(c.name) })) : [],
        status: i.status === "new" || i.status === "dismissed" ? i.status : "",
      })),
  };
}

const PROBLEMS = new Set(["sheet", "address", "mobile", "area", "inactive", "conflict"]);

export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ enabled: false, basket: [], reviewed: [], acks: [] }, { headers: NO_STORE });
  try {
    // 🛠️ عميل خط ناقصه موبايل / منطقة / عنوان = بيتمسك في المراجعة (لحد «↩ استرجاع»، حتى لو البيانات اتملت)
    // A route customer missing mobile / area / address is held in review (until «↩ استرجاع», even once completed)
    try {
      const { states } = await store.list();
      const marked = new Map(states.map((x) => [x.id, x]));
      const { rows } = await customerRows();
      const add: { id: string; tabs: string[] }[] = [];
      const back: { id: string; tabs: string[] }[] = [];
      for (const r of rows) {
        if (r.isDistributor || isMisfit(r) || !r.repId) continue;
        const missing = basketTabsOf(r, undefined, dashboardConfig.customers.status.stoppedDays, true).filter((t) => MISSING_TABS.includes(t));
        const m = marked.get(r.id);
        // اتعمله «↩ استرجاع» وهو لسه ناقص = بيرجع للمراجعة - restored while still incomplete = back to review
        if (missing.length && m?.state === "keep") back.push({ id: r.id, tabs: missing });
        if (missing.length === 0 || m?.state === "keep" || m?.state === "delete") continue;
        if (m?.state === "hold" && missing.every((t) => m.tabs?.includes(t))) continue;
        add.push({ id: r.id, tabs: missing });
      }
      const readOnly = viewAsNow(); // 👁️
      if (add.length && !readOnly) await store.holdMissing(add);
      if (back.length && !readOnly) {
        await store.unkeep(back);
        await store.log(back.map((b) => ({ route: rows.find((r) => r.id === b.id)?.repId ?? "", customerId: b.id, action: "↩ رجع للمراجعة", detail: `اتعمله استرجاع وهو لسه ناقصه: ${b.tabs.map((t) => MISSING_AR[t] ?? t).join(" و")}`, by: "الداشبورد" }))).catch(() => {});
      }
    } catch (error) {
      console.error("[customers] review hold failed:", error instanceof Error ? error.message : error);
    }
    return NextResponse.json(
      { enabled: true, ...(await store.list()), drafts: await store.drafts(), sheet: sheetView(await store.sheetItems()), repRemoved: await store.repRemoved().catch(() => []) },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[customers] basket read failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
  }
}

async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const action = clean(body.action, 20);
  // اسم المستخدم الداخل (الدخول القديم "legacy" بيفضل بالاسم اللي اتكتب) - the signed-in username (legacy keeps the typed name)
  const signed = actorName(request);
  const by = signed !== "legacy" && signed !== "dev" ? signed : clean(body.by, 60);
  // 🗑️ الحذف النهائي والدمج: لأصحاب الصلاحيات الكاملة بس - a permanent delete and a merge: full-access users only
  const viewer = viewerOf(request);
  if (ALL_ONLY_BODY_ACTIONS["/api/customers/basket"].includes(action) && (shareScopeOf(request) || !viewer || !can(viewer, "customer_delete"))) {
    return NextResponse.json({ error: "الحذف والدمج لأصحاب الصلاحيات الكاملة بس" }, { status: 403, headers: NO_STORE });
  }

  // اقفل في ERPNext: بعد تأكيد في الشاشة، Customer.disabled = 1 بيوزر المبيعات (محتاج Write على Customer)
  // Lock in ERPNext: after an on-screen confirm, Customer.disabled = 1 as the sales user (needs Write on Customer)
  // عدد المستندات المربوطة بكل عميل (قراية بس): { ids } → { linked: { id: { doctype: n } } } - linked documents (read-only)
  if (action === "linked") {
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => clean(x, 200)).filter(Boolean).slice(0, 60) : [];
    const linked: Record<string, Record<string, number>> = {};
    for (const id of ids) linked[id] = await customerTransactions(id).catch(() => ({}));
    return NextResponse.json({ linked }, { headers: NO_STORE });
  }
  // 🗑️ حذف نهائي (بعد تأكيد في الشاشة): ERPNext بيرفض يمسح عميل عليه مستندات، فبنعد الفواتير والدفعات الأول
  // A permanent delete (after an on-screen confirm): ERPNext refuses a customer with linked documents, so invoices and
  // payments are counted first
  if (action === "erpDelete") {
    // 🔒 مقفول: الداشبورد مش بيمسح / يدمج / يقفل عملاء (ERPNext بيعدّل مستنداتهم) - locked: no delete / merge / disable
    if (!dashboardConfig.customers.allowDestructive)
      return NextResponse.json({ error: "🔒 مقفول — الداشبورد مش بيمسح ولا بيدمج ولا بيقفل عملاء. اعملها من ERPNext بنفسك" }, { status: 403, headers: NO_STORE });
    const id = clean(body.id, 200);
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    const count = async (doctype: string, filters: unknown[]) =>
      Number((await erpPost<{ message: { n: number }[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields: ["count(name) as n"], limit_page_length: 0 })).message?.[0]?.n ?? 0);
    const linked = async (doctype: string) =>
      (
        await erpPost<{ message: { name: string }[] }>("/api/method/frappe.client.get_list", {
          doctype,
          fields: ["name"],
          filters: [["Dynamic Link", "link_doctype", "=", "Customer"], ["Dynamic Link", "link_name", "=", id]],
          limit_page_length: 0,
        })
      ).message ?? [];
    try {
      const [invoices, payments] = await Promise.all([
        count("Sales Invoice", [["customer", "=", id]]),
        count("Payment Entry", [["party_type", "=", "Customer"], ["party", "=", id]]),
      ]);
      if (invoices + payments > 0) return NextResponse.json({ cannotDelete: true, invoices, payments }, { status: 409, headers: NO_STORE });
      // الـ Contact / Address اللي مربوطين بيه هو بس (اللي مربوط بحد تاني بيفضل) - those linked to him only (others stay)
      const own: { doctype: string; name: string }[] = [];
      for (const doctype of ["Contact", "Address"]) {
        for (const d of await linked(doctype)) {
          const doc = (await erpPost<{ message: { links?: { link_doctype: string; link_name: string }[] } }>("/api/method/frappe.client.get", { doctype, name: d.name })).message;
          if ((doc.links ?? []).every((l) => l.link_doctype === "Customer" && l.link_name === id)) own.push({ doctype, name: d.name });
        }
      }
      await erpDelete("Customer", id);
      const leftover: string[] = [];
      for (const d of own) {
        // ERPNext ممكن يكون مسحهم مع العميل - ERPNext may already have deleted them with the customer
        await erpDelete(d.doctype, d.name).catch((e) => {
          if (!/HTTP 404|DoesNotExist|not found/i.test(e instanceof Error ? e.message : String(e))) leftover.push(`${d.doctype} ${d.name}`);
        });
      }
      invalidateCustomers();
      const logStore = customerStore();
      if (logStore) {
        await logStore.setBasketState([id], null, by).catch(() => {});
        const extra = own.length ? `+ ${own.map((d) => d.doctype).join("، ")}` : "";
        await logAction(logStore, [id], "🗑️ اتمسح من ERPNext", `${extra}${leftover.length ? ` · فاضل: ${leftover.join("، ")}` : ""}`, by);
      }
      return NextResponse.json({ ok: true, deleted: own.length, leftover }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[customers] delete failed:", message);
      if (/LinkExistsError|is linked with|Cannot delete or cancel/i.test(message))
        return NextResponse.json({ cannotDelete: true, invoices: 0, payments: 0, detail: message.replace(/^ERPNext [^:]+: /, "").slice(0, 200) }, { status: 409, headers: NO_STORE });
      const noPermission = /HTTP 403|PermissionError|not permitted|No permission/i.test(message);
      return NextResponse.json(
        { error: noPermission ? "يوزر الداشبورد في ERPNext ملوش صلاحية Delete على Customer (وAddress / Contact)" : "ERPNext رفض — جرّب تاني", noPermission },
        { status: noPermission ? 403 : 502, headers: NO_STORE }
      );
    }
  }

  // 👥 «✓ محلات مختلفة» - repeated names confirmed as different shops
  if (action === "dupOk") {
    const groupKey = clean(body.groupKey, 2000);
    const okStore = customerStore();
    if (!groupKey || !okStore) return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
    await okStore.dupOk(groupKey, by, body.on !== false);
    await okStore.log([{ route: "", customerId: "", action: body.on !== false ? "👥 محلات مختلفة" : "↩ أسماء متكررة", detail: groupKey.split("|").join("، "), by }]).catch(() => {});
    return NextResponse.json({ ok: true, enabled: true, ...(await okStore.list()), drafts: await okStore.drafts(), sheet: sheetView(await okStore.sheetItems()) }, { headers: NO_STORE });
  }
  // 👥 قرار لصف في الأسماء المتكررة: محل مختلف / محتاج مراجعة / ⭐ الأساسي / "" = رجّعه - a per-row decision ("" = undo)
  if (action === "dupRow") {
    const rowStore = customerStore();
    const decision = clean(body.decision, 20);
    const ids = Array.isArray(body.ids) ? body.ids.map((x) => clean(x, 200)).filter(Boolean).slice(0, MAX_IDS) : [];
    const group = Array.isArray(body.group) ? body.group.map((x) => clean(x, 200)).filter(Boolean).slice(0, MAX_IDS) : [];
    if (!rowStore || ids.length === 0 || !["distinct", "review", "main", ""].includes(decision)) return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
    await rowStore.setDupRow(ids, decision, by, group);
    const LABEL: Record<string, string> = { distinct: "👥 محل مختلف", review: "👥 محتاج مراجعة", main: "👥 ⭐ الأساسي", "": "↩ رجّعه (أسماء متكررة)" };
    await logAction(rowStore, ids, LABEL[decision], "", by);
    return NextResponse.json({ ok: true, enabled: true, ...(await rowStore.list()), drafts: await rowStore.drafts(), sheet: sheetView(await rowStore.sheetItems()) }, { headers: NO_STORE });
  }
  // 👥 دمج (بعد تأكيد في الشاشة): الخانات الناقصة من drop لـ keep، وبعدين ERPNext "Rename + Merge" بينقل الفواتير والدفعات
  // والعناوين لـ keep ويشيل drop - A merge (after a confirm): drop's missing fields go to keep, then ERPNext rename-with-merge
  // moves invoices, payments and addresses to keep and removes drop
  if (action === "merge") {
    // 🔒 مقفول: الداشبورد مش بيمسح / يدمج / يقفل عملاء (ERPNext بيعدّل مستنداتهم) - locked: no delete / merge / disable
    if (!dashboardConfig.customers.allowDestructive)
      return NextResponse.json({ error: "🔒 مقفول — الداشبورد مش بيمسح ولا بيدمج ولا بيقفل عملاء. اعملها من ERPNext بنفسك" }, { status: 403, headers: NO_STORE });
    const keep = clean(body.keep, 200);
    const drop = clean(body.drop, 200);
    const mStore = customerStore();
    if (!mStore || !keep || !drop || keep === drop) return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
    const { rows } = await customerRows();
    const k = rows.find((r) => r.id === keep);
    const d = rows.find((r) => r.id === drop);
    if (!k || !d) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    try {
      const fields: DraftFields = {};
      if (!k.mobile && d.mobile) fields.mobile = d.mobile;
      if (!k.areaKey && d.area) fields.area = d.area;
      if (!k.addr?.line1 && !k.address && d.addr?.line1) fields.address = d.addr.line1;
      if (!k.addr?.state && d.addr?.state) fields.governorate = d.addr.state;
      if (Object.keys(fields).length) {
        await mStore.setDraft(keep, fields, by);
        await syncCustomers({ ids: [keep], newKeys: [], by, limit: 1 });
      }
      // 🔒 ممنوع لو drop عليه حركات (erpMergeCustomer بيتأكد الأول) - refused when drop has transactions (checked first)
      await erpMergeCustomer(drop, keep);
      await mStore.mergedInto(drop, keep);
      invalidateCustomers();
      await logAction(mStore, [keep], "👥 دمج", `«${d.name}» (${d.area ?? "—"}) اتدمج في «${k.name}»${Object.keys(fields).length ? ` · خد منه: ${fieldsText(fields)}` : ""}`, by);
      return NextResponse.json({ ok: true, enabled: true, ...(await mStore.list()), drafts: await mStore.drafts(), sheet: sheetView(await mStore.sheetItems()) }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[customers] merge failed:", message);
      if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: message }, { status: 409, headers: NO_STORE });
      const noPermission = /HTTP 403|PermissionError|not permitted|No permission/i.test(message);
      return NextResponse.json(
        { error: noPermission ? "يوزر الداشبورد في ERPNext ملوش صلاحية الدمج (Rename + Delete على Customer)" : `ERPNext رفض الدمج: ${message.replace(/^ERPNext [^:]+: /, "").slice(0, 200)}` },
        { status: noPermission ? 403 : 502, headers: NO_STORE }
      );
    }
  }

  if (action === "disable") {
    // 🔒 مقفول: الداشبورد مش بيمسح / يدمج / يقفل عملاء (ERPNext بيعدّل مستنداتهم) - locked: no delete / merge / disable
    if (!dashboardConfig.customers.allowDestructive)
      return NextResponse.json({ error: "🔒 مقفول — الداشبورد مش بيمسح ولا بيدمج ولا بيقفل عملاء. اعملها من ERPNext بنفسك" }, { status: 403, headers: NO_STORE });
    const id = clean(body.id, 200);
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    try {
      await erpPost("/api/method/frappe.client.set_value", { doctype: "Customer", name: id, fieldname: "disabled", value: 1 });
      console.log(`[customers] disabled in ERPNext: ${id}${by ? ` (by ${by})` : ""}`);
      // العميل المقفول مش بيتحمّل تاني (بيختفي من كل حتة) - a disabled customer is not loaded any more (gone everywhere)
      invalidateCustomers();
      const logStore = customerStore();
      if (logStore) await logAction(logStore, [id], "🗑️ اتحذف (اتقفل في ERPNext)", "", by);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[customers] disable failed:", message);
      const noPermission = /HTTP 403|PermissionError|not permitted|No permission/i.test(message);
      return NextResponse.json(
        { error: noPermission ? "يوزر الداشبورد في ERPNext ملوش صلاحية Write على Customer" : "ERPNext رفض — جرّب تاني" },
        { status: error instanceof ErpError && noPermission ? 403 : 502, headers: NO_STORE }
      );
    }
  }

  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط — فعّل Neon Postgres من Vercel → Storage" }, { status: 503, headers: NO_STORE });
  const full = async () => ({ ok: true, enabled: true, ...(await store.list()), drafts: await store.drafts(), sheet: sheetView(await store.sheetItems()), repRemoved: await store.repRemoved().catch(() => []) });
  // ===== الكتابة في ERPNext على طول - the immediate ERPNext write =====
  // اللي فشل بيفضل مسودة ومعاه السبب (والصفحة بتوريه بزرار «🔁 جرّب تاني») - what failed stays a draft with its reason
  const writeNow = async (ids: string[] | null, newKeys: string[] = [], onResult?: (r: CustomerResult) => void): Promise<SyncSummary> => {
    try {
      return (await syncCustomers({ ids, newKeys, by, limit: SYNC_LIMIT, onResult })).summary;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[customers] ERPNext write failed:", message);
      return { written: 0, matched: 0, failed: ids?.length ?? 1, pending: 0, basket: 0, errors: [message.slice(0, 200)] };
    }
  };
  const done = async (sync: SyncSummary | null, extra: Record<string, unknown> = {}) => NextResponse.json({ ...(await full()), ...(sync ? { sync } : {}), ...extra }, { headers: NO_STORE });

  // ===== شيتات المناديب - the reps' sheets =====
  // { action: "sheetConflict", keys, choice: "sheet" | "erp" | "", by }  خد الشيت (بيتكتب في ERPNext) / سيب السيستم / رجّعها
  // سيب السيستم بعد ما الشيت اتكتب = قيمة ERPNext القديمة بترجع - keeping the system after the sheet was written = the old value goes back
  if (action === "sheetConflict") {
    const choice = clean(body.choice, 10);
    if (choice !== "sheet" && choice !== "erp" && choice !== "") return NextResponse.json({ error: "bad choice" }, { status: 400, headers: NO_STORE });
    const keys = new Set((Array.isArray(body.keys) ? body.keys : [body.key]).map((k) => clean(k, 300)).filter(Boolean).slice(0, MAX_IDS));
    const items = (await store.sheetItems()).filter((i) => keys.has(i.key) && i.kind === "conflict" && i.customerId && i.field);
    if (items.length === 0) return NextResponse.json({ error: "unknown item" }, { status: 404, headers: NO_STORE });
    try {
      const drafts = new Map((await store.drafts()).map((d) => [d.id, d]));
      for (const item of items) {
        const field = item.field as keyof DraftFields;
        if (choice === "sheet") {
          if (!(await customerExists(item.customerId!))) continue;
          await store.setDraft(item.customerId!, { [field]: item.sheetValue } as DraftFields, by);
          await store.setSheetStatus(item.key, "taken", by);
        } else {
          // رجوع من "خد الشيت": لسه مستني = يتشال من المسودة، اتكتب خلاص + سيب السيستم = القيمة القديمة ترجع ERPNext
          // Undoing "take the sheet": still pending = drop the draft field; already written + keep = the old value goes back
          if (item.status === "taken") {
            const pending = !!drafts.get(item.customerId!)?.fields[field];
            if (pending) await store.setDraft(item.customerId!, { [field]: "" } as DraftFields, by);
            else if (choice === "erp" && item.erpValue && !(field === "area" && isGovernorate(item.erpValue))) await store.setDraft(item.customerId!, { [field]: item.erpValue } as DraftFields, by);
          }
          await store.setSheetStatus(item.key, choice === "erp" ? "kept" : "", by);
        }
      }
      const FIELD: Record<string, string> = { mobile: "الموبايل", area: "المنطقة", address: "العنوان", governorate: "المحافظة" };
      for (const item of items)
        await logAction(
          store,
          [item.customerId!],
          choice === "sheet" ? "📄 خد الشيت" : choice === "erp" ? "🖥️ سيب السيستم" : "↩ رجّعه (مختلف عن الشيت)",
          `${FIELD[item.field ?? ""] ?? item.field}: ${choice === "sheet" ? item.sheetValue : item.erpValue || "—"}`,
          by,
          item.route
        );
      return done(await writeNow(Array.from(new Set(items.map((i) => i.customerId!)))));
    } catch (error) {
      console.error("[customers] sheet conflict failed:", error instanceof Error ? error.message : error);
      return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
    }
  }
  // { action: "sheetMissing", key, status: "" | "new" | "dismissed", by }  "عميل جديد" (بيتعمل في ERPNext على طول) أو رجّعه - a new customer (created at once) or back
  if (action === "sheetMissing") {
    const key = clean(body.key, 300);
    const item = (await store.sheetItems()).find((i) => i.key === key && i.kind === "missing");
    if (!item) return NextResponse.json({ error: "unknown item" }, { status: 404, headers: NO_STORE });
    // status: "" رجّعه، new = عميل جديد، dismissed = سيبه (isNew القديمة لسه شغالة) - back / new / skip (the old isNew still works)
    const status = body.status === "new" || body.status === "dismissed" || body.status === "" ? body.status : body.isNew ? "new" : "";
    await store.setSheetStatus(key, status, by);
    await store.log([{ route: item.route, customerId: "", action: status === "new" ? "➕ عميل جديد" : status === "dismissed" ? "✓ سيبه (مش لاقيينه)" : "↩ رجّعه (مش لاقيينه)", detail: String(item.data.name ?? ""), by }]).catch(() => {});
    return done(status === "new" ? await writeNow([], [key]) : null);
  }

  // ===== تعديلات مستنية الرفع - pending edits =====
  // { action: "draft", id, fields: { mobile?, area?, address?, segment? }, by }  (حقل "" = اتشال - "" removes a field)
  if (action === "draft") {
    const id = clean(body.id, 200);
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    const raw = (body.fields ?? {}) as Record<string, unknown>;
    const fields: DraftFields = {};
    if (typeof raw.name === "string") {
      const name = raw.name.replace(/\s+/g, " ").trim().slice(0, 140);
      if (!name) return NextResponse.json({ error: "الاسم مينفعش يبقى فاضي" }, { status: 400, headers: NO_STORE });
      fields.name = name;
    }
    if (typeof raw.mobile === "string") {
      const m = raw.mobile.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
      if (m && !/^01\d{9}$/.test(m)) return NextResponse.json({ error: "رقم الموبايل لازم 11 رقم ويبدأ بـ 01" }, { status: 400, headers: NO_STORE });
      fields.mobile = m;
    }
    if (typeof raw.area === "string") fields.area = clean(raw.area, 80);
    // المنطقة عمرها ما بتبقى محافظة - the area is never a governorate
    if (fields.area && isGovernorate(fields.area)) return NextResponse.json({ error: `"${fields.area}" محافظة مش منطقة — اكتبها في خانة المحافظة، واكتب المنطقة نفسها (الحي / القرية)` }, { status: 400, headers: NO_STORE });
    if (typeof raw.address === "string") fields.address = clean(raw.address, 140);
    if (typeof raw.governorate === "string") fields.governorate = clean(raw.governorate, 60);
    if (raw.segment === "جملة" || raw.segment === "قطاعي" || raw.segment === "") fields.segment = (raw.segment || "") as DraftFields["segment"];
    await store.setDraft(id, fields, by);
    await logAction(store, [id], "✏️ تعديل", fieldsText(fields), by);
    const before = (await customerRows()).rows.find((r) => r.id === id);
    let res: CustomerResult | undefined;
    const sync = await writeNow([id], [], (r) => (res = r));
    const summary = await recordEdit({ id, name: fields.name ?? before?.name ?? id, repId: routeRepOf(before), by, byKind: "user", res });
    return done(sync, summary ? { edit: { summary } } : {});
  }
  // 📍 { action: "location", id, gps } من GPS الموبايل بس، بنفس فحص تطبيق المناديب - from the phone's GPS only, the rep app's own check
  if (action === "location") {
    const id = clean(body.id, 200);
    const row = (await customerRows()).rows.find((r) => r.id === id);
    if (!row) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    try {
      const { from, to, gps, near } = await saveLocation(id, row.name, body.gps, by);
      await noteChange({ customerId: id, name: row.name, kind: "location", repId: routeRepOf(row), by, byKind: "user", changes: [{ field: "اللوكيشن", from, to }] });
      return NextResponse.json({ ok: true, gps, near, edit: { summary: `📍 👤 ${row.name} — اللوكيشن: من ${from || "—"} لـ ${to}` } }, { headers: NO_STORE });
    } catch (error) {
      if (!(error instanceof RepError)) console.error("[customers] location failed:", error instanceof Error ? error.message : error);
      return NextResponse.json({ error: error instanceof RepError ? error.message : "ERPNext رفض — جرّب تاني" }, { status: error instanceof RepError ? error.status : 502, headers: NO_STORE });
    }
  }
  // ➕ عميل جديد: { action: "create", fields: { name, mobile?, area?, governorate?, address?, segment?, rep }, by }
  // A new customer, written to ERPNext at once (Customer + Contact + Address + pin)
  if (action === "create") {
    const raw = (body.fields ?? {}) as Record<string, unknown>;
    const name = typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim().slice(0, 140) : "";
    if (!name) return NextResponse.json({ error: "اكتب اسم العميل" }, { status: 400, headers: NO_STORE });
    const mobile = typeof raw.mobile === "string" ? raw.mobile.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "") : "";
    if (mobile && !/^01\d{9}$/.test(mobile)) return NextResponse.json({ error: "رقم الموبايل لازم 11 رقم ويبدأ بـ 01" }, { status: 400, headers: NO_STORE });
    const area = clean(raw.area, 80);
    if (area && isGovernorate(area)) return NextResponse.json({ error: `"${area}" محافظة مش منطقة — اكتبها في خانة المحافظة` }, { status: 400, headers: NO_STORE });
    const rep = clean(raw.rep, 60);
    if (rep && rep !== MOVE_FACTORY && rep !== MOVE_DIST && !dashboardConfig.sales.reps.some((r) => r.id === rep))
      return NextResponse.json({ error: "unknown route" }, { status: 400, headers: NO_STORE });
    const res = await createCustomer(
      {
        name,
        mobile,
        area,
        governorate: clean(raw.governorate, 60),
        address: clean(raw.address, 140),
        segment: raw.segment === "جملة" || raw.segment === "قطاعي" ? raw.segment : undefined,
        rep,
      },
      by
    );
    if (!res.id) return NextResponse.json({ error: res.errors.join(" · ") || "متعملش" }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ...(await full()), created: res }, { headers: NO_STORE });
  }
  // 🔀 نقل لخط تاني (نهائي: Sales Team في ERPNext + التثبيت عندنا): { action: "move", ids, to: repId | "__factory__" | "__dist__" | "" (= رجّعه), by }
  // Move to another route (final: the ERPNext Sales Team + our pin); to "" = drop a move that is still pending
  if (action === "move") {
    const to = clean(body.to, 60);
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => clean(x, 200)).filter(Boolean))).slice(0, MAX_IDS) : [];
    const valid = to === "" || to === MOVE_FACTORY || to === MOVE_DIST || dashboardConfig.sales.reps.some((r) => r.id === to);
    if (!valid) return NextResponse.json({ error: "unknown route" }, { status: 400, headers: NO_STORE });
    if (ids.length === 0) return NextResponse.json({ error: "no customers" }, { status: 400, headers: NO_STORE });
    for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
    // 🚫 شيل من خط مندوب ← عملاء المصنع: نفس قاعدة تطبيق المناديب (سبب إجباري، والمديونية بموافقة الأدمن)
    // Off a rep's route → the factory customers: the rep app's own rule (a reason, and an admin's approval for a debt)
    if (to === MOVE_FACTORY) {
      const rowOf = new Map((await customerRows()).rows.map((r) => [r.id, r]));
      const onRoute = ids.filter((id) => routeRepOf(rowOf.get(id)));
      if (onRoute.length) {
        if (ids.length > SYNC_LIMIT) return NextResponse.json({ error: `لحد ${SYNC_LIMIT} عميل في المرة` }, { status: 400, headers: NO_STORE });
        const out = { moved: 0, pending: [] as string[], errors: [] as string[], lines: [] as string[] };
        for (const id of onRoute) {
          const name = rowOf.get(id)!.name;
          try {
            const r = await removeFromRoute(id, body, { by, byKind: "user", admin: !!viewer?.admin });
            out.lines.push(r.summary);
            if (r.status === "pending") out.pending.push(name);
            else out.moved += 1;
            if (r.warning) out.errors.push(`${name}: ${r.warning}`);
          } catch (error) {
            // السبب ناقص = الطلب كله مرفوض - no reason = the whole request is refused
            if (error instanceof RepError && error.status === 422) return NextResponse.json({ error: error.message }, { status: 422, headers: NO_STORE });
            if (!(error instanceof RepError)) console.error("[customers] move to factory failed:", error instanceof Error ? error.message : error);
            out.errors.push(`${name}: ${error instanceof RepError ? error.message : "حصلت مشكلة — جرّب تاني"}`);
          }
        }
        const others = ids.filter((id) => !onRoute.includes(id));
        for (const id of others) await store.setDraft(id, { rep: to }, by);
        const rest = others.length ? await writeNow(others) : null;
        const sync = { written: out.moved + (rest?.written ?? 0), matched: rest?.matched ?? 0, failed: out.errors.length + (rest?.failed ?? 0), pending: rest?.pending ?? 0, basket: rest?.basket ?? 0, errors: [...out.errors, ...(rest?.errors ?? [])] };
        return done(sync, { removal: { moved: out.moved, pending: out.pending }, ...(out.lines.length ? { edit: { summary: out.lines.join(" · ") } } : {}) });
      }
    }
    // السجل على الخط القديم والجديد - logged on both the old and the new route
    if (to && to !== MOVE_FACTORY && to !== MOVE_DIST) await logAction(store, ids, "🔀 نقل", `لـ ${repLabelAr(to)}`, by, to);
    await logAction(store, ids, to ? "🔀 نقل" : "↶ رجوع النقل", to ? `لـ ${repLabelAr(to)}` : "رجع لخطه", by);
    for (const id of ids) await store.setDraft(id, { rep: to }, by);
    return done(to ? await writeNow(ids) : null);
  }
  // نفس التعديل (المنطقة / النوع) لكذا عميل: { action: "draftMany", ids, fields: { area?, segment? }, by }
  // The same edit (area / type) for many customers
  if (action === "draftMany") {
    const raw = (body.fields ?? {}) as Record<string, unknown>;
    const fields: DraftFields = {};
    if (typeof raw.area === "string" && raw.area.trim()) fields.area = clean(raw.area, 80);
    if (fields.area && isGovernorate(fields.area)) return NextResponse.json({ error: `"${fields.area}" محافظة مش منطقة` }, { status: 400, headers: NO_STORE });
    if (raw.segment === "جملة" || raw.segment === "قطاعي") fields.segment = raw.segment;
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => clean(x, 200)).filter(Boolean))).slice(0, MAX_IDS) : [];
    if (ids.length === 0 || Object.keys(fields).length === 0) return NextResponse.json({ error: "nothing to save" }, { status: 400, headers: NO_STORE });
    for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
    for (const id of ids) await store.setDraft(id, fields, by);
    await logAction(store, ids, "✏️ تعديل جماعي", fieldsText(fields), by);
    return done(await writeNow(ids));
  }
  // 🔁 جرّب تاني / كمّل: اللي لسه مستني (العملاء دول، أو الخط ده، أو كله) - retry / continue what is still pending
  if (action === "push") {
    const route = clean(body.route, 60);
    const given = Array.isArray(body.ids) ? body.ids.map((x) => clean(x, 200)).filter(Boolean).slice(0, MAX_IDS) : [];
    const ids = given.length ? given : route ? Array.from(await routeCustomerIds(route, await store.drafts())) : null;
    // + "عميل جديد" اللي لسه متعملش (للخط ده) - + the "new customers" not created yet (for this route)
    const items = await store.sheetItems();
    const links = await store.sheetLinks();
    const newKeys = given.length ? [] : items.filter((i) => i.kind === "missing" && i.status === "new" && !links.has(i.key) && (!route || i.route === route)).slice(0, 4).map((i) => i.key);
    return done(await writeNow(ids, newKeys));
  }

  const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => clean(x, 200)).filter(Boolean))).slice(0, MAX_IDS) : [];
  if (ids.length === 0) return NextResponse.json({ error: "no customers" }, { status: 400, headers: NO_STORE });
  try {
    if (action === "add") {
      // السبب اختياري (بيتضاف بعدين من السلة) - the reason is optional (added later from the basket)
      const reason = clean(body.reason, 200);
      const route = clean(body.route, 60);
      for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
      await store.add(ids, route, reason, by);
      await logAction(store, ids, "📦 سلة", reason, by, route || undefined);
    } else if (action === "reason") {
      for (const id of ids) await store.setReason(id, clean(body.reason, 200));
      await logAction(store, ids, "📦 سبب السلة", clean(body.reason, 200) || "اتشال", by);
    } else if (action === "restore") {
      await logAction(store, ids, "↩ رجّعه من السلة", "", by);
      await store.restore(ids);
      // تعديلاته اللي كانت مستنية (في السلة مش بتتكتب) بتتكتب دلوقتي - his pending edits (never written in the basket) go now
      return done(await writeNow(ids));
    }
    // ===== 🗑️ السلة (بتتحسب من الداتا) - the basket (computed from the data) =====
    else if (action === "keep") {
      // «↩ استرجاع» بس للي كامل فعلا؛ اللي لسه ناقصه حاجة بيرجع لتابها - only really complete customers are restored
      const { rows } = await customerRows();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const stillMissing = ids.map((id) => ({ id, name: byId.get(id)?.name ?? id, tabs: byId.get(id) ? missingTabs(byId.get(id)!) : [] })).filter((x) => x.tabs.length);
      const ok = ids.filter((id) => !stillMissing.some((x) => x.id === id));
      if (ok.length) {
        await store.setBasketState(ok, "keep", by);
        await logAction(store, ok, "↩ استرجاع للخط", "", by);
      }
      if (stillMissing.length) {
        await store.unkeep(stillMissing.map((x) => ({ id: x.id, tabs: x.tabs })));
        await store.holdMissing(stillMissing.map((x) => ({ id: x.id, tabs: x.tabs })));
        await logAction(store, stillMissing.map((x) => x.id), "↩ استرجاع اترفض", "لسه ناقصه بيانات", by);
      }
      return NextResponse.json({ ...(await full()), stillMissing: stillMissing.map((x) => ({ ...x, text: x.tabs.map((t) => MISSING_AR[t] ?? t).join(" و") })) }, { headers: NO_STORE });
    } else if (action === "toDelete") {
      await store.setBasketState(ids, "delete", by);
      await logAction(store, ids, "❌ للحذف", "", by);
    } else if (action === "unstate") {
      await store.setBasketState(ids, null, by);
      await logAction(store, ids, "↩ رجّعه (السلة)", "", by);
      // تعديلاته اللي كانت مستنية وهو في "هيتحذفوا" بتتكتب دلوقتي - his edits held while "to delete" are written now
      return done(await writeNow(ids));
    }
    // 🗑️ محذوف من المندوب: «↩ رجّعه للمندوب» / «🗑️ للحذف» (لتاب "هيتحذفوا") - removed by the rep: back to the rep / to delete
    else if (action === "repRestore") {
      await store.repUnremove(ids);
      await logAction(store, ids, "↩ رجع للمندوب", "", by);
    } else if (action === "repDelete") {
      await store.setBasketState(ids, "delete", by);
      await store.repUnremove(ids);
      await logAction(store, ids, "❌ للحذف", "شاله المندوب", by);
    }
    else if (action === "review") await store.review(ids, by);
    else if (action === "unreview") await store.unreview(ids);
    // ✓ تمام لمشكلة واحدة / شيله - ✓ تمام for one problem / remove it
    else if (action === "ack") {
      const problem = clean(body.problem, 20);
      if (!PROBLEMS.has(problem)) return NextResponse.json({ error: "unknown problem" }, { status: 400, headers: NO_STORE });
      // «أكتر من مندوب» لعميل متثبت (فاتورة جديدة من مندوب تاني) = يفضل على خطه، والتثبيت بيبدأ من النهارده
      // "several reps" for a pinned customer (a new invoice from another rep) = he stays on his route, the pin restarts today
      if (problem === "conflict") {
        const pins = await store.pins();
        const { rows } = await customerRows();
        for (const r of rows.filter((x) => ids.includes(x.id) && x.newRepAfterPin && pins.get(x.id) === x.repId)) await store.pin(r.id, r.repId!, by);
      }
      await store.ack(ids, problem, by);
      await logAction(store, ids, "✓ تمام", PROBLEM_AR[problem] ?? problem, by);
      // ✓ تمام على "اتملا من الشيت" = تأكيد بيانات الشيت ← تتكتب في ERPNext - confirming the sheet data = written to ERPNext
      if (problem === "sheet") return done(await writeNow(ids));
      return done({ written: 0, matched: ids.length, failed: 0, pending: 0, basket: 0, errors: [] });
    } else if (action === "unack") {
      await store.unack(ids, clean(body.problem, 20));
      await logAction(store, ids, "↩ رجّعه للمراجعة", clean(body.problem, 20) ? PROBLEM_AR[clean(body.problem, 20)] ?? "" : "كل ✓ تمام بتاعته", by);
    } else if (action === "undraft") {
      await store.undraft(ids, by);
      await logAction(store, ids, "↶ شيل التعديلات", "", by);
    }
    else return NextResponse.json({ error: "unknown action" }, { status: 400, headers: NO_STORE });
    return NextResponse.json(await full(), { headers: NO_STORE });
  } catch (error) {
    console.error("[customers] basket write failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
