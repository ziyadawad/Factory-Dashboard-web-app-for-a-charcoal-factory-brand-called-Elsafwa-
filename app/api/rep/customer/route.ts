import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { createCustomer, customerBalance, editCustomer, removeCustomer, restoreCustomer } from "@/lib/rep-sales";
import { RepNewCustomer } from "@/lib/rep-types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// رصيد عميل: ?id= - a customer's balance
export async function GET(request: NextRequest) {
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
export async function POST(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Partial<RepNewCustomer>;
    return repJson(await createCustomer(body, rep));
  } catch (e) {
    return repErrorResponse(e, "new customer");
  }
}

// ✏️ تعديل: { id, name?, phone?, area?, address? } بيتكتب في ERPNext. ↶ تراجع عن الشيل: { id, restore: true }
// Edit: written to ERPNext. Undo a removal: { id, restore: true }
export async function PATCH(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return repJson({ error: "id is required" }, 400);
    if (body.restore === true) return repJson({ customer: await restoreCustomer(rep, id) });
    return repJson(await editCustomer(rep, id, body));
  } catch (e) {
    return repErrorResponse(e, "edit customer");
  }
}

// 🗑️ شيله من قايمتي: { id, reason? } — عندنا بس (ERPNext مش بيتغير)، وبيظهر في مراجعة الخط "🗑️ محذوف من المندوب"
// Remove from my list: ours only (ERPNext untouched); shown in the route review "🗑️ محذوف من المندوب"
export async function DELETE(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    const body = (await request.json()) as { id?: unknown; reason?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return repJson({ error: "id is required" }, 400);
    await removeCustomer(rep, id, body.reason);
    return repJson({ ok: true });
  } catch (e) {
    return repErrorResponse(e, "remove customer");
  }
}
