// Signed session cookies: HMAC-SHA256 keyed by SESSION_SECRET (Vercel only). The repo is public and the PINs are short,
// so a cookie built from the PIN alone could be computed by anyone; the server secret is what makes it unforgeable.
// The PIN / password is part of the signed text, so changing it logs every device out.
// No Node imports on purpose: the Edge middleware uses sessionSecret / dashboardTokenText too
export const DASHBOARD_COOKIE = "dashboard-session";

// null = not configured: in production no session is valid and logins answer 503 (never an unsigned fallback)
export function sessionSecret(): string | null {
  const secret = (process.env.SESSION_SECRET ?? "").trim();
  if (secret.length >= 32) return secret;
  return process.env.NODE_ENV === "production" ? null : "local-development-only-not-a-secret";
}

export const dashboardTokenText = (password: string) => `dashboard:v2:${password}`;

// Constant-time compare that also works on the Edge
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The Edge version of signSession (Web Crypto is async), same output
export async function signSessionEdge(text: string): Promise<string | null> {
  const secret = sessionSecret();
  if (!secret) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ⚙️ الـ middleware بيسأل /api/control/snapshot بتوقيع بالوقت (5 دقايق) - the middleware asks /api/control/snapshot with a timed signature (5 min)
export const CONTROL_HEADER = "x-control"; // الفرق بتاع المستخدم، بيتحط من الـ middleware بس - the user's differences, set by the middleware only
export const CONTROL_KEY_HEADER = "x-control-key";
export const controlKeyText = (ts: string) => `control-snapshot:v1:${ts}`;
