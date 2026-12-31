import { NextRequest } from "next/server";
import { controlManager, json } from "@/lib/control-gate";
import { DailyError, dailyPayload, deleteDaily, saveDaily, switchDaily } from "@/lib/daily-reports";
import type { DailyInput } from "@/lib/daily-reports-types";
import { itAgentSecret } from "@/lib/it-store";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof DailyError) return json({ error: e.message }, e.status);
  console.error("[daily-reports] failed:", e instanceof Error ? e.message : e);
  return json({ error: "حصل خطأ — جرب تاني" }, 502);
};
// 🔒 الأدمن بس - admins only
export async function GET(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.reports");
  if (!viewer) return error;
  try {
    return json(await dailyPayload());
  } catch (e) {
    return failed(e);
  }
}
// { action: "save", row } | { action: "on" | "delete" | "send", id, on? }
export async function POST(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.reports");
  if (!viewer) return error;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; id?: unknown; on?: unknown; row?: Partial<DailyInput> };
  const id = Number(body.id);
  try {
    if (body.action === "send") {
      const res = await fetch(new URL("/api/daily-reports/run", request.nextUrl.origin), { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "x-it-secret": itAgentSecret() }, body: JSON.stringify({ id, manual: true, by: viewer.name }) });
      return json(await res.json().catch(() => ({ error: "حصل خطأ — جرب تاني" })), res.status === 401 || res.status === 503 ? 502 : res.status);
    }
    let what: string;
    if (body.action === "save" && body.row) what = `${body.row.id === undefined ? "➕" : "✏️"} ${await saveDaily(body.row, viewer.name)}`;
    else if (body.action === "on") what = `${body.on === true ? "✅ تشغيل" : "⏸️ وقف"} ${await switchDaily(id, body.on === true)}`;
    else if (body.action === "delete") what = `🗑️ ${await deleteDaily(id)}`;
    else return json({ error: "طلب غلط" }, 400);
    await logOperation({ actor: viewer.name, actorKind: "user", source: "dashboard", method: "POST", path: "/api/control/daily-reports", ip: clientIp(request), action: "daily_report", status: "ok", http: 200, summary: what, request: body });
    return json({ ok: true });
  } catch (e) {
    return failed(e);
  }
}
