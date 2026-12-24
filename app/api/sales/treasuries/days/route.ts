import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { dashboardConfig } from "@/config/dashboard.config";
import { isFactory, repById } from "@/lib/rep-auth";
import { RepError } from "@/lib/rep-sales";
import { repCashDaysCached } from "@/lib/cash-days";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📅 أيام النقدية (قراية بس): GET ?rep=karim → كل الأيام + المفتوح؛ GET من غير rep → لكل مندوب: عدد الأيام المفتوحة ومجموعها
// Cash days (read only): ?rep= → every day + the open ones; no rep → per rep: the open days' count and total
export async function GET(request: NextRequest) {
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const id = request.nextUrl.searchParams.get("rep");
  try {
    if (id) {
      const rep = repById(id);
      if (!rep || isFactory(rep)) return NextResponse.json({ error: "المندوب مش موجود" }, { status: 404, headers: NO_STORE });
      return NextResponse.json(await withErpTimeout(40_000, () => repCashDaysCached(rep)), { headers: NO_STORE });
    }
    const reps = dashboardConfig.sales.reps.map((r) => repById(r.id)).filter((r): r is NonNullable<typeof r> => !!r && !isFactory(r));
    const all = await withErpTimeout(50_000, () => Promise.all(reps.map((r) => repCashDaysCached(r).catch(() => null))));
    const out: Record<string, { count: number; total: number; glBalance: number; open: { date: string; remaining: number }[] }> = {};
    all.forEach((d, i) => {
      if (d) out[reps[i].id] = { count: d.open.length, total: d.openTotal, glBalance: d.glBalance, open: d.open.map((o) => ({ date: o.date, remaining: o.remaining })) };
    });
    return NextResponse.json({ reps: out }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[treasury] days failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}
