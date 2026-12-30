import { NextRequest } from "next/server";
import { photoResponse } from "@/lib/control-photo";
import { controlSnapshot } from "@/lib/control-store";
import { isAdminUser, knownUser } from "@/lib/control-users";
import { repJson } from "@/lib/rep-http";
import { repAuth } from "@/lib/rep-auth";

export const dynamic = "force-dynamic";

// 🖼️ صورة المندوب نفسه، أو ?u= صورة أدمن (اللي بيبعتله الرسايل) - the rep's own photo, or ?u= an admin's (who sends the messages)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const u = request.nextUrl.searchParams.get("u");
  if (!u || u === `rep:${rep.id}`) return photoResponse(`rep:${rep.id}`);
  // 🏆 زمايله في الترتيب - his colleagues on the ranking
  if (/^rep:/.test(u)) return knownUser(u) ? photoResponse(u) : repJson({ error: "not found" }, 404);
  const admin = isAdminUser(u) || (await controlSnapshot()).users[u]?.role === "admin";
  return admin ? photoResponse(u) : repJson({ error: "not found" }, 404);
}
