import { NextRequest } from "next/server";
import { MessageError, messagesFor, readMessages, replyMessage, sendMessage } from "@/lib/control-messages";
import { controlSettings, controlSnapshot, markSeen } from "@/lib/control-store";
import { userNames } from "@/lib/control-users";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { REP_COOKIE, repAuth, repOpenedBy } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { viewAsNow } from "@/lib/view-as-server";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const openedBy = (request: NextRequest) => repOpenedBy(request.cookies.get(REP_COOKIE)?.value);
const failed = (e: unknown) => {
  if (e instanceof MessageError) return repJson({ error: e.message }, e.status);
  console.error("[rep] messages failed:", e instanceof Error ? e.message : e);
  return repJson({ error: "الرسايل مش متاحة دلوقتي" }, 503);
};

// 💬 رسايل المندوب من الإدارة - the rep's messages from the management
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  if (!viewAsNow() && !openedBy(request)) await markSeen(`rep:${rep.id}`); // 👁️ المعاينة متغيرش «آخر ظهور» - a preview never changes "last seen"
  try {
    const [settings, snap] = await Promise.all([controlSettings(), controlSnapshot()]);
    const photo = snap.users[`rep:${rep.id}`]?.photo ?? null;
    const display = snap.users[`rep:${rep.id}`]?.name ?? null;
    const extra = { display,  on: settings.repMessages, popup: settings.popup, everySeconds: settings.bellSeconds, photo };
    return repJson(settings.repMessages ? { ...(await messagesFor(`rep:${rep.id}`, false)), ...extra } : { me: `rep:${rep.id}`, names: {}, messages: [], ...extra });
  } catch (e) {
    return failed(e);
  }
}
// POST { action: "reply", thread, body } | { action: "read", ids[] }
export async function POST(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "read") {
      // 🔑 اللي فاتحها من الداشبورد مش هو اللي بعتوله - whoever opened it from the dashboard isn't the one it was sent to
      if (!openedBy(request)) await readMessages(`rep:${rep.id}`, body.ids);
      return repJson({ ok: true });
    }
    if (body?.action === "send") {
      const { to } = await sendMessage(`rep:${rep.id}`, false, body);
      const names = userNames();
      await logOperation({ by: openedBy(request), actor: rep.name, actorKind: "rep", source: "rep", action: "message_reply", status: "ok", http: 200, method: "POST", path: "/api/rep/messages", ip: clientIp(request), summary: `لـ ${to.map((t) => names[t] ?? t).join("، ")}: ${String(body.body).trim().slice(0, 200)}` });
      return repJson({ ok: true });
    }
    if (body?.action !== "reply") return repJson({ error: "طلب غلط" }, 400);
    await replyMessage(`rep:${rep.id}`, body.thread, null, body.body);
    await logOperation({ by: openedBy(request), actor: rep.name, actorKind: "rep", source: "rep", action: "message_reply", status: "ok", http: 200, method: "POST", path: "/api/rep/messages", ip: clientIp(request), summary: `للإدارة: ${String(body.body).trim().slice(0, 200)}` });
    return repJson({ ok: true });
  } catch (e) {
    return failed(e);
  }
}
