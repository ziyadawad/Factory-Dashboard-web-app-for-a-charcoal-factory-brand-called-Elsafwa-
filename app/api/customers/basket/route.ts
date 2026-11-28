import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { customerExists } from "@/lib/customers";
import { pushDrafts, routeCustomerIds, settleDrafts } from "@/lib/customer-drafts";
import { dashboardConfig } from "@/config/dashboard.config";
import type { DraftFields } from "@/lib/customer-store";
import { erpPostAs, ErpError, salesErpAuth } from "@/lib/erp";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// سلة العملاء و"تمت المراجعة" لكل خط (Postgres بتاعنا، مش ERPNext) - محمي بكوكي الدخول
// The customers basket and the "reviewed" flag (our Postgres, not ERPNext) - behind the login cookie
// GET  /api/customers/basket                       → { enabled, basket, reviewed }
// POST /api/customers/basket { action: "add", ids, route, reason, by }   للسلة - to the basket
//                            { action: "restore" | "review" | "unreview", ids, by? }
//                            { action: "disable", id }  اقفل العميل في ERPNext (Customer.disabled = 1) بيوزر المبيعات
const MAX_IDS = 500;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const store = customerStore();
  if (!store) return NextResponse.json({ enabled: false, basket: [], reviewed: [] }, { headers: NO_STORE });
  try {
    return NextResponse.json(
      { enabled: true, ...(await store.list()), drafts: await store.drafts(), directWrite: dashboardConfig.customers.directWrite },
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
  const full = async () => ({ ok: true, enabled: true, ...(await store.list()), drafts: await store.drafts(), directWrite: dashboardConfig.customers.directWrite });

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
    if (raw.segment === "جملة" || raw.segment === "قطاعي" || raw.segment === "") fields.segment = (raw.segment || "") as DraftFields["segment"];
    await store.setDraft(id, fields, by);
    return NextResponse.json(await full(), { headers: NO_STORE });
  }
  // بعد الرفع على ERPNext: مراجعة كل التعديلات (اللي اتطابق بيتشال) - after the ERPNext import: re-check every draft
  // { action: "verify", route? } (route = تعديلات الخط ده بس - that route's edits only)
  if (action === "verify") {
    const route = clean(body.route, 60);
    const ids = route ? await routeCustomerIds(route) : null;
    const drafts = (await store.drafts()).filter((d) => !ids || ids.has(d.id));
    const result = await settleDrafts(drafts, (id, f, m) => store.settleDraft(id, f, m));
    return NextResponse.json({ ...(await full()), result }, { headers: NO_STORE });
  }
  // الرفع المباشر (customers.directWrite بس)، وبعده مراجعة - the direct write (customers.directWrite only), then a re-check
  if (action === "push") {
    if (!dashboardConfig.customers.directWrite) return NextResponse.json({ error: "الرفع المباشر مقفول (customers.directWrite)" }, { status: 403, headers: NO_STORE });
    try {
      // route = الخط ده بس - that route only
      const route = clean(body.route, 60);
      const ids = route ? await routeCustomerIds(route) : null;
      const mine = async () => (await store.drafts()).filter((d) => !ids || ids.has(d.id));
      const pushed = await pushDrafts(await mine());
      const result = await settleDrafts(await mine(), (id, f, m) => store.settleDraft(id, f, m));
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
      const reason = clean(body.reason, 200);
      const route = clean(body.route, 60);
      if (!reason) return NextResponse.json({ error: "reason required" }, { status: 400, headers: NO_STORE });
      for (const id of ids) if (!(await customerExists(id))) return NextResponse.json({ error: `unknown customer: ${id}` }, { status: 404, headers: NO_STORE });
      await store.add(ids, route, reason, by);
    } else if (action === "restore") await store.restore(ids);
    else if (action === "review") await store.review(ids, by);
    else if (action === "unreview") await store.unreview(ids);
    else if (action === "undraft") await store.undraft(ids);
    else return NextResponse.json({ error: "unknown action" }, { status: 400, headers: NO_STORE });
    return NextResponse.json(await full(), { headers: NO_STORE });
  } catch (error) {
    console.error("[customers] basket write failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "database failed" }, { status: 502, headers: NO_STORE });
  }
}
