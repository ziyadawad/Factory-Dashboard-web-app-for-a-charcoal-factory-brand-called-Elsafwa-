import { NextRequest } from "next/server";
import { gamesGet, gamesPost } from "@/lib/games/api";
import { repAuth } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { viewAsRefused } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const out = await gamesGet(`rep:${rep.id}`, request.nextUrl.searchParams);
  return repJson(out.body, out.status);
}
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const out = await gamesPost(`rep:${rep.id}`, (await request.json().catch(() => null)) as Record<string, unknown> | null);
  return repJson(out.body, out.status);
}
