import { NextRequest, NextResponse } from "next/server";
import { withErpTimeout } from "@/lib/erp";
import { controlSettings } from "@/lib/control-store";
import { nightlyRun } from "@/lib/ready-reports-store";
import { syncWrites } from "@/lib/last-write";
import { purgeDiag } from "@/lib/wa-diag";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ⏰ Vercel Cron (vercel.json): بيولّد التقارير الجاهزة لوحده كل يوم. قراية بس من ERPNext، ومبيرجعش أي أرقام. لو CRON_SECRET
// متظبط في Vercel بيبقى إجباري؛ من غيره الطلب المتكرر مبيعملش حاجة (اتعمل من أقل من 20 دقيقة = بيتساب)
// Generates the ready reports every day. Only reads ERPNext and returns no numbers. CRON_SECRET, when set in Vercel, is
// required; without it a repeated call does nothing (made less than 20 minutes ago = skipped)
export async function GET(request: NextRequest) {
  await syncWrites();
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await purgeDiag().catch(() => undefined); // 🔎 تشخيص الواتساب اللي عدى عليه يوم - the WhatsApp diagnosis older than a day
  // 🛠️ مقفول من إعدادات «إدارة المصنع» - turned off in the control page's settings
  const settings = await controlSettings();
  if (!settings.readyReports || !settings.readyReportsAuto) return NextResponse.json({ ok: true, off: true }, { headers: { "Cache-Control": "no-store" } });
  const done = await withErpTimeout(25_000, nightlyRun).catch(() => null);
  if (!done) return NextResponse.json({ ok: false }, { status: 503 });
  return NextResponse.json({ ok: !done.failed.length, made: done.made.length, skipped: done.skipped.length, failed: done.failed.length }, { status: done.failed.length ? 502 : 200, headers: { "Cache-Control": "no-store" } });
}
