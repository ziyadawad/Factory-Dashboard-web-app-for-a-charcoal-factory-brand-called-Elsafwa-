import { NextRequest } from "next/server";
import { repAuth, isFactory } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { createCustomer, customerBalance, editCustomer, RepError, restoreCustomer, routeCustomers } from "@/lib/rep-sales";
import { recordEdit, removeFromRoute, undoRemoval } from "@/lib/customer-moves";
import { RepNewCustomer } from "@/lib/rep-types";
import { logged } from "@/lib/ops-log";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🏭 المصنع بيضيف ويعدّل عملاءه (اللوكيشن اختياري)، بس مفيش «شيل من الخط» (ملوش خط) - the factory adds and edits its own customers (the
// location is optional), but has no route to remove one from
const FACTORY_NO_REMOVE = () => repJson({ error: "المصنع ملوش خط يشيل منه — النقل من الإدارة" }, 403);

// رصيد عميل: ?id= - a customer's balance
export async function GET(request: NextRequest) {
  await syncWrites();
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return repJson({ error: "id is required" }, 400);
  try {
    return repJson({ balance: await customerBalance(id) });
  } catch (e) {
    return repErrorResponse(e, "balance");
  }
}

// عميل جديد: { name, phone, area, address, type, gps } - a new customer
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Partial<RepNewCustomer>;
    const saved = await createCustomer(body, rep);
    return repJson(isFactory(rep) ? { ...saved, edit: { summary: `➕ عميل مصنع جديد: 👤 ${saved.customer.name}${saved.customer.area ? ` — ${saved.customer.area}` : ""}` } } : saved);
  } catch (e) {
    return repErrorResponse(e, "new customer");
  }
}

// ✏️ تعديل: { id, name?, phone?, area?, governorate?, address? } بيتكتب في ERPNext. ↶ تراجع عن الشيل / سحب الطلب: { id, restore: true }
// Edit: written to ERPNext. Undo a removal / withdraw a request: { id, restore: true }
async function patchHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return repJson({ error: "id is required" }, 400);
    if (body.restore === true) {
      if (isFactory(rep)) return FACTORY_NO_REMOVE();
      const undone = await undoRemoval(id, rep.id, `المندوب ${rep.name}`);
      if (undone) return repJson({ customer: (await routeCustomers(rep)).list.find((c) => c.id === id) ?? null, edit: { summary: undone.summary } });
      const customer = await restoreCustomer(rep, id);
      if (!customer) throw new RepError("مينفعش يترجع دلوقتي — كلم الإدارة", 409);
      return repJson({ customer });
    }
    const { res, by, ...saved } = await editCustomer(rep, id, body);
    const summary = await recordEdit({ id, name: saved.customer.name, repId: isFactory(rep) ? null : rep.id, by, byKind: "rep", res });
    return repJson({ ...saved, ...(summary ? { edit: { summary } } : {}) });
  } catch (e) {
    return repErrorResponse(e, "edit customer");
  }
}

// 🚫 شيله من خطي: { id, reason, note? } ← عملاء المصنع على طول؛ عليه مديونية = طلب بيستنى الأدمن (status "pending")
// Off my route: moves to the factory customers at once; with an open debt = a request waiting for the admin (status "pending")
async function deleteHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return FACTORY_NO_REMOVE();
  try {
    const body = (await request.json()) as { id?: unknown; reason?: unknown; note?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return repJson({ error: "id is required" }, 400);
    if (!(await routeCustomers(rep)).ids.has(id)) throw new RepError("العميل ده مش على خطك", 403);
    const r = await removeFromRoute(id, body, { by: `المندوب ${rep.name}`, byKind: "rep", admin: false }, rep.id);
    return repJson({ ok: true, status: r.status, debt: r.debt, edit: { summary: r.summary } });
  } catch (e) {
    return repErrorResponse(e, "remove customer");
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const PATCH = logged(patchHandler);
export const DELETE = logged(deleteHandler);
