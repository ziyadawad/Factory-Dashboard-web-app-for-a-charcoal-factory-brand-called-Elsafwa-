import { NextRequest, NextResponse } from "next/server";
import { normalizeUser, withControl, type Viewer } from "@/lib/access";
import { json } from "@/lib/control-gate";
import { controlSnapshot } from "@/lib/control-store";
import { knownUser, userNames } from "@/lib/control-users";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { signSession } from "@/lib/session";
import { shareScopeOf } from "@/lib/share";
import { mayHoldPreview, VIEW_AS_API, VIEW_AS_COOKIE, VIEW_AS_PAGE, viewAsText, viewAsValue, type ViewAs } from "@/lib/view-as";
import { realViewer, viewAsOf } from "@/lib/view-as-server";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const COOKIE = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
const clock = (ms: number) => new Date(ms).toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
const nameOf = (id: string) => userNames()[id] ?? id;

// أدمن دلوقتي؟ من المخزن نفسه - an admin right now? from the store itself
const adminNow = async (real: Viewer | null) => mayHoldPreview(real) && !!withControl(real, (await controlSnapshot()).users[real.name])?.admin;
const write = (request: NextRequest, by: string, action: string, summary: string, after: Record<string, string>) =>
  logOperation({ actor: by, actorKind: "user", source: "dashboard", method: "POST", path: VIEW_AS_API, ip: clientIp(request), http: 200, status: "ok", action, summary, after });
// 🧾 نهاية المعاينة (لو التاب اتقفل: وقت انتهائها لوحدها) - the preview's end (a closed tab: when it ran out)
async function logEnd(request: NextRequest, va: ViewAs) {
  if (!va.valid) return;
  const end = Math.min(Date.now(), va.end);
  const minutes = Math.max(1, Math.round((end - va.start) / 60_000));
  await write(request, va.by, "view_as_end", `بعين ${nameOf(va.target)} — من ${clock(va.start)} لـ ${clock(end)} (${minutes} دقيقة)`, { "المستخدم": nameOf(va.target), "البداية": clock(va.start), "النهاية": clock(end) });
}

// POST { action: "start", id } | { action: "stop" } — دخول الأدمن الحقيقي بس - the admin's real login only
export async function POST(request: NextRequest) {
  const real = realViewer(request.cookies);
  if (shareScopeOf(request) || !real) return json({ error: "login required" }, 401);
  const body = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown } | null;
  const now = viewAsOf(request.cookies);
  if (body?.action === "stop") {
    if (now) await logEnd(request, now);
    const response = json({ ok: true });
    response.cookies.set(VIEW_AS_COOKIE, "", { ...COOKIE, maxAge: 0 });
    return response;
  }
  if (!(await adminNow(real))) return json({ error: "🔒 المعاينة للأدمن بس" }, 403);
  if (body?.action !== "start") return json({ error: "طلب غلط" }, 400);
  const raw = typeof body.id === "string" ? body.id : "";
  const id = raw.startsWith("rep:") ? raw : normalizeUser(raw);
  if (!knownUser(id)) return json({ error: "المستخدم ده مش موجود" }, 404);
  if (id === real.name) return json({ error: "ده حسابك انت" }, 400);
  if ((await controlSnapshot()).users[id]?.off) return json({ error: "الحساب ده متوقف — مش بيشوف حاجة. شغّله الأول" }, 409);
  const start = Date.now();
  const mac = signSession(viewAsText(real.name, id, start));
  if (!mac) return json({ error: "SESSION_SECRET مش متظبط على السيرفر" }, 503);
  if (now) await logEnd(request, now);
  await write(request, real.name, "view_as_start", `بعين ${nameOf(id)} — بدأت ${clock(start)} (مشاهدة فقط)`, { "المستخدم": nameOf(id), "البداية": clock(start) });
  const response = json({ ok: true, url: VIEW_AS_PAGE });
  // الكوكي بيعيش أكتر من المعاينة: كده نهايتها بتتسجل حتى لو التاب اتقفل - outlives the preview, so its end is logged even if the tab was closed
  response.cookies.set(VIEW_AS_COOKIE, viewAsValue(id, start, mac), { ...COOKIE, maxAge: 30 * 86_400 });
  return response;
}

// GET ?back=/… : المعاينة خلصت لوحدها — تتسجل، والكوكي يتمسح، ونرجع (من الـ middleware بس) - ran out: log it, drop the cookie, go back
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("back") ?? "/";
  const back = /^\/(?![/\\])[^\\\s]*$/.test(raw) ? raw : "/";
  const response = new NextResponse(null, { status: 307, headers: { Location: back, "Cache-Control": "private, no-store" } });
  const now = viewAsOf(request.cookies);
  if (now && !now.ended && (await adminNow(realViewer(request.cookies)))) return response;
  if (now) await logEnd(request, now);
  response.cookies.set(VIEW_AS_COOKIE, "", { ...COOKIE, maxAge: 0 });
  return response;
}
