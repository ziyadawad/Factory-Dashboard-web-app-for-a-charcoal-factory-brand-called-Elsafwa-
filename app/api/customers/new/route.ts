import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { logOperation } from "@/lib/ops-log";
import { decideNewCustomer, markOnCustomer, newCustomerRows, pendingNewCustomers } from "@/lib/new-customers";
import { can } from "@/lib/access";
import { STATUS_TEXT, type NewCustomerStatus } from "@/lib/new-customers-types";
import { shareScopeOf } from "@/lib/share";
import { actorName, viewerOf } from "@/lib/viewer";
import { clientIp } from "@/lib/wa-send";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
// 🔒 newCustomers.users بس، من الدخول الرئيسي (مش لينكات) - only those users, signed in to the main dashboard (no links)
function gate(request: NextRequest): { error: NextResponse } | { admin: boolean } {
  if (shareScopeOf(request)) return { error: json({ error: "🔒 مش مسموح" }, 403) };
  const auth = dashboardAuthError(request);
  if (auth) return { error: auth };
  const viewer = viewerOf(request);
  return viewer && can(viewer, "new_customers") ? { admin: viewer.admin } : { error: json({ error: "🔒 مش مسموح" }, 403) };
}

// ?count=1 = عدد المستنيين (الجرس)، غير كده = القايمة بأول فاتورة لكل عميل - the pending count (the bell), else the list with first invoices
export async function GET(request: NextRequest) {
  await syncWrites();
  const g = gate(request);
  if ("error" in g) return g.error;
  try {
    if (request.nextUrl.searchParams.get("count")) return json({ pending: await pendingNewCustomers() });
    return json({ ...(await newCustomerRows()), canDecide: g.admin });
  } catch (e) {
    console.error("[new-customers] list failed:", e instanceof Error ? e.message : e);
    return json({ error: "قاعدة البيانات مش بترد دلوقتي — جرب تاني" }, 503);
  }
}

// { id, from, action: "approve" | "reject", reason } — الأدمن بس (ziyad) - the admin only
export async function POST(request: NextRequest) {
  const g = gate(request);
  if ("error" in g) return g.error;
  if (!g.admin) return json({ error: "🔒 التأكيد للأدمن بس" }, 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  const to = body.action === "approve" ? "approved" : body.action === "reject" ? "rejected" : null;
  const from = String(body.from ?? "") as NewCustomerStatus;
  const reason = typeof body.reason === "string" ? body.reason.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!Number.isInteger(id) || !to || !(from in STATUS_TEXT) || from === to) return json({ error: "الطلب ناقص" }, 400);
  if (to === "rejected" && !reason) return json({ error: "اكتب سبب الرفض" }, 400);
  const by = actorName(request);
  try {
    const done = await decideNewCustomer(id, from, to, by, reason);
    if (!done) return json({ error: "الحالة اتغيرت — حدّث الصفحة" }, 409);
    let warning: string | null = null;
    await markOnCustomer(done.customerId, to).catch((e) => {
      console.error("[new-customers] mark failed:", e instanceof Error ? e.message : e);
      warning = "القرار اتسجل، بس سطر الحالة على العميل في ERPNext ما اتكتبش";
    });
    await logOperation({
      actor: by, actorKind: "user", source: "dashboard", method: "POST", path: "/api/customers/new", ip: clientIp(request), status: "ok", http: 200, action: "new_customer_decision",
      summary: `${STATUS_TEXT[to]}: ${done.name} (المندوب ${done.repName})${reason ? ` — السبب: ${reason}` : ""}${from === "pending" ? "" : ` — كان: ${STATUS_TEXT[from]}`}`,
      request: { id, customer: done.customerId, name: done.name, rep: done.repName, action: body.action, from, reason },
    });
    return json({ ok: true, warning });
  } catch (e) {
    console.error("[new-customers] decide failed:", e instanceof Error ? e.message : e);
    return json({ error: "حصلت مشكلة — جرب تاني" }, 502);
  }
}
