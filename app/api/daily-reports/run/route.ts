import { NextRequest } from "next/server";
import { cairoToday } from "@/lib/cairo-day";
import { json } from "@/lib/control-gate";
import { DailyError } from "@/lib/daily-reports";
import { dailyDef } from "@/lib/daily-reports-types";
import { makePdf, runDaily } from "@/lib/daily-run";
import { withErpTimeout } from "@/lib/erp";
import { logOperation } from "@/lib/ops-log";
import { agentAuthError } from "@/lib/wa-http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🗓️ بيعمل تقرير واحد ويحطه في طابور الواتساب (من السيرفر نفسه بـ x-it-secret). { check: "<تقرير>" } = فحص بس: بيعمل الـ PDF ويرجّع حجمه من غير ما يبعت
// Makes one report and queues it for WhatsApp (called by the server itself with x-it-secret). { check: "<report>" } = a test: makes the PDF, returns its
// size only, sends nothing
export async function POST(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; manual?: unknown; by?: unknown; check?: unknown };
  const origin = request.nextUrl.origin;
  const started = Date.now();
  if (body.check !== undefined) {
    const def = dailyDef(body.check);
    if (!def || def.staff) return json({ error: "unknown report" }, 400);
    try {
      const { pdf, pages } = await withErpTimeout(40_000, () => makePdf(origin, def.id, cairoToday(), ""));
      return json({ ok: true, bytes: pdf.length, pages, ms: Date.now() - started });
    } catch (e) {
      console.error("[daily-reports] check failed:", e);
      return json({ error: e instanceof Error ? e.message.slice(0, 600) : "failed", ms: Date.now() - started }, 502);
    }
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: "bad id" }, 400);
  const manual = body.manual === true;
  const entry = { actor: manual && typeof body.by === "string" ? body.by : "auto", actorKind: manual ? ("user" as const) : ("device" as const), source: "dashboard" as const, action: "daily_report", method: "POST", path: "/api/daily-reports/run" };
  try {
    const done = await withErpTimeout(40_000, () => runDaily(id, manual, origin));
    await logOperation({ ...entry, status: "ok", http: 200, summary: `📤 «${done.file}» ← ${done.group}` });
    return json({ ok: true });
  } catch (e) {
    const status = e instanceof DailyError ? e.status : 502;
    const error = e instanceof DailyError ? e.message : "حصل خطأ — جرب تاني";
    if (status !== 409) {
      console.error("[daily-reports] run failed:", e instanceof Error ? e.message : e);
      await logOperation({ ...entry, status: "failed", http: status, summary: `📤 ⚠ ${error}` });
    }
    return json({ error }, status);
  }
}
