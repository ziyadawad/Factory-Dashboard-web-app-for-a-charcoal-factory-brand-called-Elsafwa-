import { NextRequest } from "next/server";
import { json } from "@/lib/control-gate";
import { clientIp } from "@/lib/login-limit";
import { ProfileError, readProfile, saveProfile } from "@/lib/my-profile";
import { shareScopeOf } from "@/lib/share";
import { viewAsRefused, viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const failed = (e: unknown) => {
  if (e instanceof ProfileError) return json({ error: e.message }, e.status);
  console.error("[profile] failed:", e instanceof Error ? e.message : e);
  return json({ error: "محصلش حفظ — قاعدة البيانات مش بترد، جرب تاني" }, 503);
};
const me = (request: NextRequest) => {
  const viewer = viewerOf(request);
  return shareScopeOf(request) || !viewer || viewer.legacy ? null : viewer;
};

// 👤 بروفايلي (المستخدم الداخل نفسه بس) - my profile (the signed-in user's own only)
export async function GET(request: NextRequest) {
  const viewer = me(request);
  if (!viewer) return json({ error: "login required" }, 401);
  return readProfile(viewer.name).then((p) => json(p), failed);
}
// { name?, phone?, photo?: data URL | null }
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const viewer = me(request);
  if (!viewer) return json({ error: "login required" }, 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return saveProfile(viewer.name, body, { actor: viewer.name, actorKind: "user", source: "dashboard", path: "/api/profile", ip: clientIp(request) }).then((p) => json(p), failed);
}
