// Server side of the signed session cookies (see session-token.ts)
import { createHmac } from "node:crypto";
import { dashboardTokenText, sameText, sessionSecret } from "./session-token";

export function signSession(text: string): string | null {
  const secret = sessionSecret();
  return secret ? createHmac("sha256", secret).update(text).digest("hex") : null;
}

export function sessionMatches(value: string | undefined, text: string): boolean {
  const expected = signSession(text);
  return !!expected && !!value && sameText(value, expected);
}

export const dashboardToken = (password: string) => signSession(dashboardTokenText(password));
export const dashboardSessionValid = (value: string | undefined, password: string) => sessionMatches(value, dashboardTokenText(password));

export const SECRET_MISSING = "SESSION_SECRET مش متظبط على السيرفر";
