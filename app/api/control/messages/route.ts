import { NextRequest } from "next/server";
import { manages } from "@/lib/access";
import { json } from "@/lib/control-gate";
import { MessageError, messagesFor, readMessages, replyMessage, sendMessage } from "@/lib/control-messages";
import { markSeen } from "@/lib/control-store";
import { userNames } from "@/lib/control-users";
import { clientIp } from "@/lib/login-limit";
import { logOperation, type OpInput } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { viewAsNow } from "@/lib/view-as-server";
import { viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const failed = (e: unknown) => {
  if (e instanceof MessageError) return json({ error: e.message }, e.status);
  console.error("[messages] failed:", e instanceof Error ? e.message : e);
  return json({ error: "قاعدة البيانات مش بترد — جرب تاني" }, 503);
};
function me(request: NextRequest) {
  const viewer = viewerOf(request);
  return shareScopeOf(request) || !viewer || (viewer.legacy && !viewer.admin) ? null : viewer;
}

// 💬 GET = رسايل المستخدم الداخل (وده كمان اللي بيقول إنه أونلاين) - the signed-in user's messages (this also marks them online)
export async function GET(request: NextRequest) {
  const viewer = me(request);
  if (!viewer) return json({ error: "login required" }, 401);
  if (!viewAsNow()) await markSeen(viewer.name); // 👁️ المعاينة متغيرش «آخر ظهور» - a preview never changes "last seen"
  try {
    return json(await messagesFor(viewer.name, manages(viewer, "control.messages")));
  } catch (e) {
    return failed(e);
  }
}

// POST { action: "send", to[] | group, body, link? } (الجروبات للأدمن واللي بيتحكم في الرسايل - groups: the admins and whoever controls messages) | { action: "reply", thread, to?, body } | { action: "read", ids[] }
export async function POST(request: NextRequest) {
  const viewer = me(request);
  if (!viewer) return json({ error: "login required" }, 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "طلب غلط" }, 400);
  const names = userNames();
  const log = (action: string, summary: string, extra: Partial<OpInput> = {}) =>
    logOperation({ actor: viewer.name, actorKind: "user", source: "dashboard", action, status: "ok", http: 200, method: "POST", path: "/api/control/messages", ip: clientIp(request), summary, ...extra });
  try {
    if (body.action === "read") {
      await readMessages(viewer.name, body.ids);
      return json({ ok: true });
    }
    if (body.action === "reply") {
      const { to } = await replyMessage(viewer.name, body.thread, body.to, body.body);
      await log("message_reply", `لـ ${names[to] ?? to}: ${String(body.body).trim().slice(0, 200)}`);
      return json({ ok: true });
    }
    if (body.action === "send") {
      const { to } = await sendMessage(viewer.name, manages(viewer, "control.messages"), body);
      await log("message_send", `لـ ${to.map((t) => names[t] ?? t).join("، ")}: ${String(body.body).trim().slice(0, 200)}`);
      return json({ ok: true });
    }
    return json({ error: "طلب غلط" }, 400);
  } catch (e) {
    return failed(e);
  }
}
