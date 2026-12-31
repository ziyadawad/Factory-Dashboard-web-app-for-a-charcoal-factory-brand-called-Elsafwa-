// 🔏 توقيع /report-paper: السيرفر بس اللي يقدر يفتحها، ولمدة 3 دقايق - /report-paper's signature: only the server can open it, for 3 minutes
import { createHmac, timingSafeEqual } from "node:crypto";
import { itAgentSecret } from "./it-store";

export interface PaperAsk { report: string; day: string; employee: string }
const TTL_MS = 3 * 60_000;
const sign = (a: PaperAsk, exp: string) => createHmac("sha256", `report-paper:${itAgentSecret()}`).update(JSON.stringify([a.report, a.day, a.employee, exp])).digest("base64url");
export function paperUrl(origin: string, a: PaperAsk, path = "/report-paper"): string {
  const exp = String(Date.now() + TTL_MS);
  return `${origin}${path}?${new URLSearchParams({ ...a, exp, sig: sign(a, exp) })}`;
}
export function paperAllowed(a: PaperAsk, exp: string, sig: string): boolean {
  if (!itAgentSecret() || !/^\d{13}$/.test(exp) || Number(exp) < Date.now() || Number(exp) > Date.now() + TTL_MS) return false;
  const [x, y] = [Buffer.from(sig), Buffer.from(sign(a, exp))];
  return x.length === y.length && timingSafeEqual(x, y);
}
