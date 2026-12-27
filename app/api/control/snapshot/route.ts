import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { controlSnapshotOrNull } from "@/lib/control-store";
import { sessionMatches } from "@/lib/session";
import { CONTROL_KEY_HEADER, controlKeyText } from "@/lib/session-token";

export const dynamic = "force-dynamic";

// ⚙️ للـ middleware بس (Edge مش بيقرا المخزن): فروق صلاحيات المستخدمين، بتوقيع بالوقت (5 دقايق)
// For the middleware only (the Edge can't read the store): the users' permission differences, with a timed signature (5 min)
export async function GET(request: NextRequest) {
  const [ts, mac] = (request.headers.get(CONTROL_KEY_HEADER) ?? "").split(".");
  if (!ts || Math.abs(Date.now() - Number(ts)) > 5 * 60_000 || !sessionMatches(mac, controlKeyText(ts))) return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  const snap = await controlSnapshotOrNull();
  if (!snap) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  return NextResponse.json({ users: snap.users }, { headers: NO_STORE });
}
