import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { agentAuthError, waErrorResponse } from "@/lib/wa-http";
import { outboxMedia } from "@/lib/wa-send";
import { openMedia } from "@/lib/wa-store";

export const dynamic = "force-dynamic";

// 📎 ملف رسالة مستنية في الطابور، لكمبيوتر الـ IT بس (x-it-secret): ?id=<رقم الرسالة> - a queued message's file, the IT PC only
export async function GET(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  try {
    const media = await outboxMedia(Number(request.nextUrl.searchParams.get("id")));
    const file = media ? await openMedia(media) : null;
    if (!file) return NextResponse.json({ error: "no file for this id" }, { status: 404, headers: NO_STORE });
    return new NextResponse(file.stream, { headers: { ...NO_STORE, "Content-Type": file.mime, ...(file.size ? { "Content-Length": String(file.size) } : {}), "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return waErrorResponse(error, "outbox file");
  }
}
