import { NextRequest } from "next/server";
import { clientIp, LOCKED_MESSAGE, startAttempt } from "@/lib/login-limit";
import { SECRET_MISSING } from "@/lib/session";
import { sessionSecret } from "@/lib/session-token";
import { clearRepCookie, pinMatches, repById, repPinKeys, repPins, repsConfigured, setRepCookie } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { logged } from "@/lib/ops-log";
import { controlSnapshot } from "@/lib/control-store";

export const dynamic = "force-dynamic";

// دخول المندوب: { rep, pin } (الرقم بيتشيك هنا على السيرفر بس) - rep login (the PIN is checked here only)
async function postHandler(request: NextRequest) {
  if (!repsConfigured()) return repJson({ error: "REP_PINS مش متظبط على السيرفر" }, 503);
  if (!sessionSecret()) return repJson({ error: SECRET_MISSING }, 503);
  let id = "";
  let pin = "";
  try {
    const body = (await request.json()) as { rep?: unknown; pin?: unknown };
    id = String(body.rep ?? "");
    pin = String(body.pin ?? "");
  } catch {
    return repJson({ error: "bad request" }, 400);
  }
  const rep = repById(id);
  const attempt = await startAttempt("rep", clientIp(request), rep?.id ?? "unknown");
  if (attempt.locked) return repJson({ error: LOCKED_MESSAGE }, 429);
  if (rep && !repPins()[id]) console.warn(`[rep] ${id}: no usable PIN in REP_PINS (accepted keys: ${repPinKeys(rep).map((k) => k.key).join(" / ")})`);
  // One message for an unknown rep, a rep without a PIN and a wrong PIN
  if (!rep || !/^\d{4}$/.test(pin) || !pinMatches(id, pin)) return repJson({ error: "الرقم غلط — جرب تاني" }, 401);
  await attempt.succeeded();
  if ((await controlSnapshot()).users[`rep:${rep.id}`]?.off) return repJson({ error: "الحساب ده متوقف — كلم الإدارة" }, 403);
  const response = repJson({ ok: true });
  setRepCookie(response, rep);
  return response;
}

// خروج - log out
async function deleteHandler() {
  const response = repJson({ ok: true });
  clearRepCookie(response);
  return response;
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const DELETE = logged(deleteHandler);
