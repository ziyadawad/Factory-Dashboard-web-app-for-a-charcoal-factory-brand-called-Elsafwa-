import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { customerExists } from "@/lib/customers";
import { pushDrafts, routeCustomerIds, settleDrafts } from "@/lib/customer-drafts";
import { dashboardConfig } from "@/config/dashboard.config";
import type { DraftFields, SheetItem } from "@/lib/customer-store";
import { MOVE_DIST, MOVE_FACTORY, type SheetConflict, type SheetMissing } from "@/lib/customer-types";
import { erpPostAs, ErpError, salesErpAuth } from "@/lib/erp";
import { aliasText } from "@/lib/rep-alias";
import { fieldsText, logAction, PROBLEM_AR, repLabelAr } from "@/lib/review-log";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// سلة العملاء و"تمت المراجعة" لكل خط (Postgres بتاعنا، مش ERPNext) - محمي بكوكي الدخول
// The customers basket and the "reviewed" flag (our Postgres, not ERPNext) - behind the login cookie
// GET  /api/customers/basket                       → { enabled, basket, reviewed }
// POST /api/customers/basket { action: "add", ids, route, reason?, by }   للسلة - to the basket
//                            { action: "reason", ids, reason }  سبب بعدين ("" = شيله) - a reason later ("" removes it)
//                            { action: "restore" | "review" | "unreview", ids, by? }
//                            { action: "disable", id }  اقفل العميل في ERPNext (Customer.disabled = 1) بيوزر المبيعات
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
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ enabled: false, basket: [], reviewed: [], acks: [] }, { headers: NO_STORE });
  try {
    return NextResponse.json(
      { enabled: true, ...(await store.list()), drafts: await store.drafts(), directWrite: dashboardConfig.customers.directWrite, sheet: sheetView(await store.sheetItems()) },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("[customers] basket read failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const action = clean(body.action, 20);
  const by = clean(body.by, 60);

  // اقفل في ERPNext: بعد تأكيد في الشاشة، Customer.disabled = 1 بيوزر المبيعات (محتاج Write على Customer)
  // Lock in ERPNext: after an on-screen confirm, Customer.disabled = 1 as the sales user (needs Write on Customer)
  if (action === "disable") {
    const id = clean(body.id, 200);
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    try {
      await erpPostAs(salesErpAuth(), "/api/method/frappe.client.set_value", { doctype: "Customer", name: id, fieldname: "disabled", value: 1 });
      console.log(`[customers] disabled in ERPNext: ${id}${by ? ` (by ${by})` : ""}`);
      const logStore = customerStore();
      if (logStore) await logAction(logStore, [id], "🔒 اتقفل في ERPNext", "", by);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[customers] disable failed:", message);
      const noPermission = /HTTP 403|PermissionError|not permitted|No permission/i.test(message);
      const notSet = /SALES_API_KEY/.test(message);
      return NextResponse.json(
        {
          error: notSet
            ? "SALES_API_KEY / SALES_API_SECRET مش متظبطين"
            : noPermission
              ? "يوزر المبيعات في ERPNext ملوش صلاحية Write على Customer"
              : "ERPNext رفض — جرّب تاني",
        },
        { status: error instanceof ErpError && noPermission ? 403 : 502, headers: NO_STORE }
      );
    }
  }

  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط — فعّل Neon Postgres من Vercel → Storage" }, { status: 503, headers: NO_STORE });
  const full = async () => ({
    ok: true, enabled: true, ...(await store.list()), drafts: await store.drafts(), directWrite: dashboardConfig.customers.directWrite,
    sheet: sheetView(await store.sheetItems()),
  });

  // ===== شيتات المناديب - the reps' sheets =====
  // { action: "sheetConflict", keys, choice: "sheet" | "erp" | "", by }  خد الشيت (مسودة) / سيب السيستم / رجّعها
  if (action === "sheetConflict") {
    const choice = clean(body.choice, 10);
    if (choice !== "sheet" && choice !== "erp" && choice !== "") return NextResponse.json({ error: "bad choice" }, { status: 400, headers: NO_STORE });
    const keys = new Set((Array.isArray(body.keys) ? body.keys : [body.key]).map((k) => clean(k, 300)).filter(Boolean).slice(0, MAX_IDS));
    const items = (await store.sheetItems()).filter((i) => keys.has(i.key) && i.kind === "conflict" && i.customerId && i.field);
    if (items.length === 0) return NextResponse.json({ error: "unknown item" }, { status: 404, headers: NO_STORE });
    try {
      for (const item of items) {
        const field = item.field as keyof DraftFields;
        if (choice === "sheet") {
          if (!(await customerExists(item.customerId!))) continue;
          await store.setDraft(item.customerId!, { [field]: item.sheetValue } as DraftFields, by);
          await store.setSheetStatus(item.key, "taken", by);
        } else {
          // رجوع من "خد الشيت" = شيل الحقل ده من المسودة - undoing "take the sheet" removes that draft field
          if (item.status === "taken") await store.setDraft(item.customerId!, { [field]: "" } as DraftFields, by);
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
      return NextResponse.json(await full(), { headers: NO_STORE });
    } catch (error) {
      console.error("[customers] sheet conflict failed:", error instanceof Error ? error.message : error);
      return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
    }
  }
  // { action: "sheetMissing", key, status: "" | "new" | "dismissed", by }  "عميل جديد" (في ملف الرفع) أو رجّعه - a new customer (in the upload file) or back
  if (action === "sheetMissing") {
    const key = clean(body.key, 300);
    const item = (await store.sheetItems()).find((i) => i.key === key && i.kind === "missing");
    if (!item) return NextResponse.json({ error: "unknown item" }, { status: 404, headers: NO_STORE });
    // status: "" رجّعه، new = عميل جديد، dismissed = سيبه (isNew القديمة لسه شغالة) - back / new / skip (the old isNew still works)
    const status = body.status === "new" || body.status === "dismissed" || body.status === "" ? body.status : body.isNew ? "new" : "";
    await store.setSheetStatus(key, status, by);
    await store.log([{ route: item.route, customerId: "", action: status === "new" ? "➕ عميل جديد" : status === "dismissed" ? "✓ سيبه (مش لاقيينه)" : "↩ رجّعه (مش لاقيينه)", detail: String(item.data.name ?? ""), by }]).catch(() => {});
    return NextResponse.json(await full(), { headers: NO_STORE });
  }

  // ===== تعديلات مستنية الرفع - pending edits =====
  // { action: "draft", id, fields: { mobile?, area?, address?, segment? }, by }  (حقل "" = اتشال - "" removes a field)
  if (action === "draft") {
    const id = clean(body.id, 200);
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    const raw = (body.fields ?? {}) as Record<string, unknown>;
    const fields: DraftFields = {};
    if (typeof raw.mobile === "string") {
      const m = raw.mobile.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
      if (m && !/^01\d{9}$/.test(m)) return NextResponse.json({ error: "رقم الموبايل لازم 11 رقم ويبدأ بـ 01" }, { status: 400, headers: NO_STORE });
      fields.mobile = m;
    }
    if (typeof raw.area === "string") fields.area = clean(raw.area, 80);
    if (typeof raw.address === "string") fields.address = clean(raw.address, 140);
    if (typeof raw.governorate === "string") fields.governorate = clean(raw.governorate, 60);
    if (raw.segment === "جملة" || raw.segment === "قطاعي" || raw.segment === "") fields.segment = (raw.segment || "") as DraftFields["segment"];
    await store.setDraft(id, fields, by);
    await logAction(store, [id], "✏️ تعديل", fieldsText(fields), by);
    return NextResponse.json(await full(), { headers: NO_STORE });
  }
  // 🔀 نقل لخط تاني (مسودة rep لحد الرفع): { action: "move", ids, to: repId | "__factory__" | "__dist__" | "" (= رجّعه), by }
  // Move to another route (a rep draft until the upload); to "" = undo
  if (action === "move") {
    const to = clean(body.to, 60);
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => clean(x, 200)).filter(Boolean))).slice(0, MAX_IDS) : [];
    const valid = to === "" || to === MOVE_FACTORY || to === MOVE_DIST || dashboardConfig.sales.reps.some((r) => r.id === to);
    if (!valid) return NextResponse.json({ error: "unknown route" }, { status: 400, headers: NO_STORE });
    if (ids.length === 0) return NextResponse.json({ error: "no customers" }, { status: 400, headers: NO_STORE });
    for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
    // السجل على الخط القديم والجديد - logged on both the old and the new route
    if (to && to !== MOVE_FACTORY && to !== MOVE_DIST) await logAction(store, ids, "🔀 نقل", `لـ ${repLabelAr(to)}`, by, to);
    await logAction(store, ids, to ? "🔀 نقل" : "↶ رجوع النقل", to ? `لـ ${repLabelAr(to)}` : "رجع لخطه", by);
    for (const id of ids) await store.setDraft(id, { rep: to }, by);
    return NextResponse.json(await full(), { headers: NO_STORE });
  }
  // نفس التعديل (المنطقة / النوع) لكذا عميل: { action: "draftMany", ids, fields: { area?, segment? }, by }
  // The same edit (area / type) for many customers
  if (action === "draftMany") {
    const raw = (body.fields ?? {}) as Record<string, unknown>;
    const fields: DraftFields = {};
    if (typeof raw.area === "string" && raw.area.trim()) fields.area = clean(raw.area, 80);
    if (raw.segment === "جملة" || raw.segment === "قطاعي") fields.segment = raw.segment;
    const ids = Array.isArray(body.ids) ? Array.from(new Set(body.ids.map((x) => clean(x, 200)).filter(Boolean))).slice(0, MAX_IDS) : [];
    if (ids.length === 0 || Object.keys(fields).length === 0) return NextResponse.json({ error: "nothing to save" }, { status: 400, headers: NO_STORE });
    for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
    for (const id of ids) await store.setDraft(id, fields, by);
    await logAction(store, ids, "✏️ تعديل جماعي", fieldsText(fields), by);
    return NextResponse.json(await full(), { headers: NO_STORE });
  }
  // بعد الرفع على ERPNext: مراجعة كل التعديلات (اللي اتطابق بيتشال) - after the ERPNext import: re-check every draft
  // { action: "verify", route? } (route = تعديلات الخط ده بس - that route's edits only)
  if (action === "verify") {
    const route = clean(body.route, 60);
    const all = await store.drafts();
    const ids = route ? await routeCustomerIds(route, all) : null;
    const drafts = all.filter((d) => !ids || ids.has(d.id));
    const result = await settleDrafts(drafts, (id, f, m) => store.settleDraft(id, f, m), (id, rep) => store.pin(id, rep, by));
    await store.log([{ route, customerId: "", action: "⬆️ اترفع على ERPNext", detail: `${result.cleared} اتطابق · ${result.remaining} لسه مختلف`, by }]).catch(() => {});
    return NextResponse.json({ ...(await full()), result }, { headers: NO_STORE });
  }
  // الرفع المباشر (customers.directWrite بس)، وبعده مراجعة - the direct write (customers.directWrite only), then a re-check
  if (action === "push") {
    if (!dashboardConfig.customers.directWrite) return NextResponse.json({ error: "الرفع المباشر مقفول (customers.directWrite)" }, { status: 403, headers: NO_STORE });
    try {
      // route = الخط ده بس - that route only
      const route = clean(body.route, 60);
      const ids = route ? await routeCustomerIds(route, await store.drafts()) : null;
      const mine = async () => (await store.drafts()).filter((d) => !ids || ids.has(d.id));
      const pushed = await pushDrafts(await mine());
      const result = await settleDrafts(await mine(), (id, f, m) => store.settleDraft(id, f, m), (id, rep) => store.pin(id, rep, by));
      return NextResponse.json({ ...(await full()), result, pushed }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const noPermission = /HTTP 403|PermissionError|not permitted|No permission/i.test(message);
      return NextResponse.json(
        { error: noPermission ? "يوزر المبيعات ملوش صلاحية Write على Customer / Address / Territory" : "ERPNext رفض — جرّب تاني" },
        { status: noPermission ? 403 : 502, headers: NO_STORE }
      );
    }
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
    }
    else if (action === "review") await store.review(ids, by);
    else if (action === "unreview") await store.unreview(ids);
    // ✓ تمام لمشكلة واحدة / شيله - ✓ تمام for one problem / remove it
    else if (action === "ack") {
      const problem = clean(body.problem, 20);
      if (!PROBLEMS.has(problem)) return NextResponse.json({ error: "unknown problem" }, { status: 400, headers: NO_STORE });
      await store.ack(ids, problem, by);
      await logAction(store, ids, "✓ تمام", PROBLEM_AR[problem] ?? problem, by);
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
