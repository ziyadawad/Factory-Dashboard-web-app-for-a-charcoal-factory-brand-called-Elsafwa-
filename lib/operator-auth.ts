// دخول شاشة الأوبريتر: رقم سري 4 أرقام في OPERATOR_PIN بيتشيك على السيرفر بس، وكوكي httpOnly 30 يوم
// الكوكي فيه HMAC للرقم (مش الرقم نفسه)، فلو الرقم اتغير في Vercel كل الأجهزة بتخرج لوحدها
// الكوكي متوقع بـ SESSION_SECRET (lib/session.ts)، والغلط محدود في lib/login-limit.ts
// Operator login: a 4-digit OPERATOR_PIN checked on the server only, httpOnly cookie for 30 days. The cookie holds an
// HMAC signed with SESSION_SECRET (lib/session.ts), so changing the PIN in Vercel logs every device out. Wrong PINs:
// lib/login-limit.ts
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { dashboardConfig } from "@/config/dashboard.config";
import { NO_STORE } from "./api-auth";
import { sessionMatches, signSession } from "./session";

export const OPERATOR_COOKIE = "operator-session";

export function operatorPin(): string {
  return (process.env.OPERATOR_PIN ?? "").trim();
}

// النص المتوقّع بـ SESSION_SECRET - the text signed with SESSION_SECRET
const tokenText = (pin: string) => `operator:v2:${pin}`;

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function pinMatches(given: string): boolean {
  const pin = operatorPin();
  return !!pin && same(given.trim(), pin);
}

// الكوكي سليم؟ (بيتقري من الـ cookie value) - is this cookie value a valid session?
export function operatorSessionValid(value: string | undefined): boolean {
  const pin = operatorPin();
  return !!pin && sessionMatches(value, tokenText(pin));
}

export function setOperatorCookie(response: NextResponse) {
  response.cookies.set(OPERATOR_COOKIE, signSession(tokenText(operatorPin())) ?? "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: dashboardConfig.operator.sessionDays * 86_400,
    path: "/",
  });
}

export function clearOperatorCookie(response: NextResponse) {
  response.cookies.set(OPERATOR_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });
}

// null = مسموح، غير كده الرد اللي يترجع - null = allowed, otherwise the response to return
export function operatorAuthError(request: NextRequest): NextResponse | null {
  if (!operatorPin()) return NextResponse.json({ error: "OPERATOR_PIN is not set on the server" }, { status: 503, headers: NO_STORE });
  if (!operatorSessionValid(request.cookies.get(OPERATOR_COOKIE)?.value)) {
    return NextResponse.json({ error: "login required" }, { status: 401, headers: NO_STORE });
  }
  return null;
}
