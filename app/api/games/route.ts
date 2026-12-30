import { NextRequest } from "next/server";
import { json } from "@/lib/control-gate";
import { gamesGet, gamesPost } from "@/lib/games/api";
import { shareScopeOf } from "@/lib/share";
import { viewAsRefused, viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const me = (request: NextRequest) => {
  const viewer = viewerOf(request);
  return shareScopeOf(request) || !viewer || viewer.legacy ? null : viewer.name;
};
// 🎮 الألعاب (للي مفتوحاله بس) - the games (only whoever they were opened for)
export async function GET(request: NextRequest) {
  const id = me(request);
  if (!id) return json({ error: "login required" }, 401);
  const out = await gamesGet(id, request.nextUrl.searchParams);
  return json(out.body, out.status);
}
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const id = me(request);
  if (!id) return json({ error: "login required" }, 401);
  const out = await gamesPost(id, (await request.json().catch(() => null)) as Record<string, unknown> | null);
  return json(out.body, out.status);
}
