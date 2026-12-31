import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { DIAG_MAX, saveDiag } from "@/lib/wa-diag";
import { agentAuthError, waErrorResponse } from "@/lib/wa-http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🔎 كمبيوتر الـ IT بس (x-it-secret): بيرفع تشخيص برنامج الواتساب. القراية من /api/control/wa-diag للأدمن بس
// The IT PC only (x-it-secret): uploads the WhatsApp program's diagnosis. Reading is at /api/control/wa-diag, admins only
export async function POST(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  try {
    const body = await request.text();
    if (!body.trim()) return NextResponse.json({ error: "empty" }, { status: 400, headers: NO_STORE });
    if (body.length > DIAG_MAX) return NextResponse.json({ error: "too large" }, { status: 413, headers: NO_STORE });
    return NextResponse.json({ ok: true, id: await saveDiag(body) }, { headers: NO_STORE });
  } catch (error) {
    return waErrorResponse(error, "diag");
  }
}
