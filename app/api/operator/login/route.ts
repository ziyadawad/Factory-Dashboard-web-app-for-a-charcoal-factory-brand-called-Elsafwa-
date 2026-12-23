import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { clearOperatorCookie, operatorPin, pinMatches, setOperatorCookie } from "@/lib/operator-auth";
import { clientIp, LOCKED_MESSAGE, startAttempt } from "@/lib/login-limit";
import { SECRET_MISSING } from "@/lib/session";
import { sessionSecret } from "@/lib/session-token";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// دخول شاشة الأوبريتر بالرقم السري (بيتشيك هنا على السيرفر بس) - operator login with the PIN (checked here only)
async function postHandler(request: NextRequest) {
  if (!operatorPin()) return NextResponse.json({ error: "OPERATOR_PIN مش متظبط على السيرفر" }, { status: 503, headers: NO_STORE });
  if (!sessionSecret()) return NextResponse.json({ error: SECRET_MISSING }, { status: 503, headers: NO_STORE });
  let pin = "";
  try {
    pin = String(((await request.json()) as { pin?: unknown }).pin ?? "");
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const attempt = await startAttempt("operator", clientIp(request));
  if (attempt.locked) return NextResponse.json({ error: LOCKED_MESSAGE }, { status: 429, headers: NO_STORE });
  if (!/^\d{4}$/.test(pin) || !pinMatches(pin)) return NextResponse.json({ error: "الرقم غلط — جرب تاني" }, { status: 401, headers: NO_STORE });
  await attempt.succeeded();
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  setOperatorCookie(response);
  return response;
}

// خروج - log out
async function deleteHandler() {
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  clearOperatorCookie(response);
  return response;
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const DELETE = logged(deleteHandler);
