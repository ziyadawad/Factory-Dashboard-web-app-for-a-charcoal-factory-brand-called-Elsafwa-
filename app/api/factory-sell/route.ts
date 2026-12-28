import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { can, seesFactorySell } from "@/lib/access";
import { controlSnapshot } from "@/lib/control-store";
import { erpToday } from "@/lib/erp";
import { logged } from "@/lib/ops-log";
import { FACTORY, setFactorySession } from "@/lib/rep-auth";
import { repDayInvoices } from "@/lib/rep-sales";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🧾 كارت «البيع»: GET = سطر النهارده (عدد فواتير المصنع وقيمتها)، POST = يفتح تطبيق البيع باسم المصنع من غير رقم (صلاحية
// factory_sell): السيرفر بيحط كوكي httpOnly موقّع، والرقم السري عمره ما بيتبعت. كل فتحة بتتسجل
// The sell tile: GET = today's line (the factory's invoices and their value); POST = opens the sales app as the factory with no
// PIN (the factory_sell permission): the server sets a signed httpOnly cookie and the PIN is never sent. Every opening is logged
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const KEEP_MS = 45_000;
let kept: { day: string; at: number; value: { invoices: number; total: number } } | null = null;

function viewerOr(request: NextRequest) {
  if (shareScopeOf(request)) return { viewer: null, error: json({ error: "🔒 مش مسموح" }, 403) };
  const error = dashboardAuthError(request);
  const viewer = error ? null : viewerOf(request);
  return { viewer, error: error ?? (viewer ? null : json({ error: "login required" }, 401)) };
}

export async function GET(request: NextRequest) {
  const { viewer, error } = viewerOr(request);
  if (!viewer) return error!;
  if (!seesFactorySell(viewer)) return json({ error: "🔒 مش من صلاحياتك" }, 403);
  const day = erpToday();
  if (!kept || kept.day !== day || Date.now() - kept.at > KEEP_MS) {
    try {
      const live = (await repDayInvoices(FACTORY, day)).filter((i) => !i.cancelled);
      kept = { day, at: Date.now(), value: { invoices: live.length, total: Math.round(live.reduce((s, i) => s + i.total, 0) * 100) / 100 } };
    } catch (e) {
      console.error("[factory-sell] today failed:", e instanceof Error ? e.message : e);
      return json({ error: "ERPNext مش بيرد دلوقتي" }, 503);
    }
  }
  return json(kept.value);
}

async function postHandler(request: NextRequest) {
  const { viewer, error } = viewerOr(request);
  if (!viewer) return error!;
  if (!can(viewer, "factory_sell")) return json({ error: "🔒 «بيع المصنع» مش من صلاحياتك" }, 403);
  if ((await controlSnapshot()).users[`rep:${FACTORY.id}`]?.off) return json({ error: "حساب المصنع متوقف — شغّله من المستخدمين والصلاحيات" }, 403);
  const response = json({ ok: true });
  return setFactorySession(response, viewer.name) ? response : json({ error: "المصنع ملوش رقم سري على السيرفر لسه (REP_PINS)" }, 503);
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
