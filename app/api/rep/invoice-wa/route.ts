import { NextRequest } from "next/server";
import { waitUntil } from "@vercel/functions";
import { imagesAgentState } from "@/lib/daily-reports";
import { FactoryWaError, kick, sendAgain, waStates } from "@/lib/factory-wa";
import { logged } from "@/lib/ops-log";
import { isFactory, repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NAME = /^[A-Za-z0-9-]{3,60}$/;
// 📲 حالة فاتورة المصنع على الواتساب: ?name= - a factory invoice's WhatsApp state
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (!isFactory(rep)) return repJson({ error: "للمصنع بس" }, 403);
  const name = request.nextUrl.searchParams.get("name") ?? "";
  if (!NAME.test(name)) return repJson({ error: "رقم الفاتورة غلط" }, 400);
  try {
    const [states, agent] = await Promise.all([waStates([name]), imagesAgentState()]);
    return repJson({ wa: states.get(name) ?? null, agent });
  } catch (e) {
    return repErrorResponse(e, "whatsapp state");
  }
}

// { name } = 🔁 ابعت تاني - send again
async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (!isFactory(rep)) return repJson({ error: "للمصنع بس" }, 403);
  const body = (await request.json().catch(() => ({}))) as { name?: unknown };
  const name = typeof body.name === "string" ? body.name : "";
  if (!NAME.test(name)) return repJson({ error: "رقم الفاتورة غلط" }, 400);
  try {
    await sendAgain(name);
    waitUntil(kick(request.nextUrl.origin).catch((e) => console.error("[factory-wa] kick failed:", e instanceof Error ? e.message : e)));
    return repJson({ ok: true });
  } catch (e) {
    if (e instanceof FactoryWaError) return repJson({ error: e.message }, e.status);
    return repErrorResponse(e, "whatsapp resend");
  }
}
// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
