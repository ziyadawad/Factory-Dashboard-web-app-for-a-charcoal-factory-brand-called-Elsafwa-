import { NextRequest } from "next/server";
import { clientIp } from "@/lib/login-limit";
import { ProfileError, readProfile, saveProfile } from "@/lib/my-profile";
import { isFactory, REP_COOKIE, repAuth, repOpenedBy } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { viewAsRefused } from "@/lib/viewer";
import type { RepConfig } from "@/lib/rep-auth";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const failed = (e: unknown) => {
  if (e instanceof ProfileError) return repJson({ error: e.message }, e.status);
  console.error("[rep] my-profile failed:", e instanceof Error ? e.message : e);
  return repJson({ error: "محصلش حفظ — قاعدة البيانات مش بترد، جرب تاني" }, 503);
};
// المندوب بيجيب صوره من مساره هو - the rep loads the photo from the rep app's own route
const read = async (rep: RepConfig) => {
  const p = await readProfile(`rep:${rep.id}`);
  return repJson({ ...p, photo: p.uploaded ? p.photo!.replace(/^.*&v=/, "/api/rep/photo?r=2&v=") : p.photo });
};

// 👤 بروفايلي في أبلكيشن البيع (الداخل نفسه بس) - my profile in the sales app (the signed-in one's own only)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  return read(rep).catch(failed);
}
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  // 🔑 مفتوح من الداشبورد من غير رقم: البروفايل بتاع صاحبه، مش بتاع اللي فتحه - opened from the dashboard with no PIN: the profile is its owner's
  // 🏭 المصنع دايما مفتوح باسم واحد من بتوعه، فبيغيّر صورته عادي - the factory is always opened in the name of one of its users, so it edits its own
  const by = repOpenedBy(request.cookies.get(REP_COOKIE)?.value);
  if (by && !isFactory(rep)) return repJson({ error: "🔒 البروفايل بيتغير من دخول صاحبه بس (والصورة من المستخدمين والصلاحيات)" }, 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    await saveProfile(`rep:${rep.id}`, body, { by, actor: rep.name, actorKind: "rep", source: "rep", path: "/api/rep/my-profile", ip: clientIp(request) });
    return await read(rep);
  } catch (e) {
    return failed(e);
  }
}
