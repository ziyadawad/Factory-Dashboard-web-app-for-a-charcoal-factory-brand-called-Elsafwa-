import { NextRequest } from "next/server";
import { logged } from "@/lib/ops-log";
import { isFactory, repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { noteChange } from "@/lib/customer-changes";
import { nearCustomers, updateLocation } from "@/lib/rep-location";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// ?lat=&lng=&id= : العملاء المتسجلين قريب جداً من النقطة (تحذير بس) - customers registered very close to the point (a warning only)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const p = request.nextUrl.searchParams;
  const [lat, lng] = [p.get("lat"), p.get("lng")].map((v) => (v ? Number(v) : NaN));
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return repJson({ error: "bad request" }, 400);
  try {
    return repJson({ near: await nearCustomers({ lat, lng }, p.get("id") ?? undefined) });
  } catch (e) {
    return repErrorResponse(e, "near customers");
  }
}

// 📍 حدّث لوكيشن عميل على خطه: { id, gps } - update a route customer's location
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (isFactory(rep)) return repJson({ error: "المصنع مبيعدلش بيانات العملاء من هنا" }, 403);
  try {
    const body = (await request.json()) as { id?: unknown; gps?: unknown };
    if (typeof body.id !== "string" || !body.id) return repJson({ error: "id is required" }, 400);
    const { from, to, ...saved } = await updateLocation(rep, body.id, body.gps);
    const by = `المندوب ${rep.name}`;
    await noteChange({ customerId: body.id, name: saved.name, kind: "location", repId: rep.id, by, byKind: "rep", changes: [{ field: "اللوكيشن", from, to }] });
    return repJson({ ...saved, edit: { summary: `📍 👤 ${saved.name} — اللوكيشن: من ${from || "—"} لـ ${to}` } });
  } catch (e) {
    return repErrorResponse(e, "customer location");
  }
}
export const POST = logged(postHandler);
