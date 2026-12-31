import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { agentAuthError, waErrorResponse } from "@/lib/wa-http";
import { waitUntil } from "@vercel/functions";
import { dueDaily, markDocsAgent, markImagesAgent, markPollAgent } from "@/lib/daily-reports";
import { wakeFactoryWa } from "@/lib/factory-wa";
import { itAgentSecret } from "@/lib/it-store";
import { claimOutbox, reportOutbox } from "@/lib/wa-send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
// 🐘 من غير fetchCache = "force-no-store": قراية Neon بتتكيّش (lib/neon-db) — force-dynamic بيفضل - so Neon reads can be cached; still force-dynamic

// ⏰ السؤال ده هو منبه التقارير اليومية: تقرير جه معاده بيتعمل في طلب لوحده - this poll is the daily reports' alarm clock: a due report is made in its own request
async function wakeDaily(origin: string) {
  await markDocsAgent();
  const id = await dueDaily();
  if (id) await fetch(new URL("/api/daily-reports/run", origin), { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "x-it-secret": itAgentSecret() }, body: JSON.stringify({ id }) });
}

// كمبيوتر الـ IT بس (x-it-secret): بيسأل كل 5 ثواني على الرسايل اللي مستنية (docs/whatsapp-agent.md)
// The IT PC only (x-it-secret): polls every 5 s for pending messages (docs/whatsapp-agent.md)
export async function GET(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  try {
    const limit = Number(request.nextUrl.searchParams.get("limit") ?? 10) || 10;
    const docs = request.nextUrl.searchParams.get("docs") === "1";
    if (docs) waitUntil(wakeDaily(request.nextUrl.origin).catch((e) => console.error("[daily-reports] wake failed:", e instanceof Error ? e.message : e)));
    const images = request.nextUrl.searchParams.get("images") === "1";
    waitUntil(
      Promise.all([markPollAgent(), images ? markImagesAgent() : undefined, wakeFactoryWa(request.nextUrl.origin)]).catch((e) => console.error("[factory-wa] wake failed:", e instanceof Error ? e.message : e))
    );
    return NextResponse.json({ items: await claimOutbox(limit, docs, images) }, { headers: NO_STORE });
  } catch (error) {
    return waErrorResponse(error, "outbox");
  }
}

// بعد الإرسال: { id, status: "sent" | "failed", error?, messageId? } (أو list منهم) - after sending: one item or a list
export async function PATCH(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  try {
    const result = await reportOutbox(await request.json());
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    return waErrorResponse(error, "outbox report");
  }
}
