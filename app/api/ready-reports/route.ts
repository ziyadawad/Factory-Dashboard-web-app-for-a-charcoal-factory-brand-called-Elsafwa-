import { controlSettings } from "@/lib/control-store";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { manages, canReadyDept } from "@/lib/access";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { withErpTimeout } from "@/lib/erp";
import { logOperation } from "@/lib/ops-log";
import { archived, generate, isStale, hiddenParts, listDays, overridesOf, removeOverride, savedSnapshot, saveSnapshot, setHidden, setOverride } from "@/lib/ready-reports-store";
import { READY_DEPTS, type ReadyDeptId } from "@/lib/ready-departments";
import { cellLabel, EDITABLE, REPORTS, snapshotValue, reportModel, type Cell, type ReadyPayload, type ReadySnapshot } from "@/lib/ready-reports-types";
import { shareScopeOf } from "@/lib/share";
import { actorName, viewerOf } from "@/lib/viewer";
import { clientIp } from "@/lib/wa-send";
import { viewAsNow } from "@/lib/view-as-server";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE });
// 🔒 صلاحية القسم (الافتراضي readyReports.users + اختيارات الأدمن)، من الدخول الرئيسي - the department's permission (readyReports.users by
// default + the admin's choices), signed in to the main dashboard
async function gate(request: NextRequest, dept: ReadyDeptId = "sales"): Promise<{ error: NextResponse } | { admin: boolean }> {
  if (shareScopeOf(request)) return { error: bad("🔒 مش مسموح", 403) };
  const auth = dashboardAuthError(request);
  if (auth) return { error: auth };
  if (!(await controlSettings()).readyReports) return { error: bad("📑 التقارير الجاهزة مقفولة من الإعدادات", 403) };
  const viewer = viewerOf(request);
  return viewer && canReadyDept(viewer, dept) ? { admin: manages(viewer, "control.reports") } : { error: bad("🔒 مش مسموح", 403) };
}
const failed = (e: unknown) => {
  console.error("[ready-reports] failed:", e instanceof Error ? e.message : e);
  return bad("ERPNext مش بيرد دلوقتي — جرب تاني بعد شوية", 502);
};

// قيمة خانة بالـ id: من اللقطة، أو من الإجماليات المحسوبة - a cell's value by id: from the snapshot, or a computed total
function currentValue(s: ReadySnapshot, id: string): number | string | null {
  const raw = snapshotValue(s, id);
  if (raw !== null) return raw;
  let found: Cell | null = null;
  const walk = (v: unknown) => {
    if (found || !v || typeof v !== "object") return;
    if ((v as Cell).id === id) found = v as Cell;
    else Object.values(v).forEach(walk);
  };
  walk(reportModel(s, []));
  const cell = found as Cell | null;
  return cell ? cell.text ?? cell.v : null;
}

// ?dept= القسم (من غيره = المبيعات) - the department (sales by default)
// GET = الأرشيف | ?day= اللقطة (لو مش محفوظة بتتحسب) | &live=1 حساب جديد من ERPNext من غير حفظ (للمقارنة)
// GET = the archive | ?day= the snapshot (computed when missing) | &live=1 a fresh computation, not saved (to compare)
export async function GET(request: NextRequest) {
  await syncWrites();
  const p = request.nextUrl.searchParams;
  const dept = READY_DEPTS.find((d) => d.id === (p.get("dept") ?? "sales"))?.id;
  if (!dept) return bad("القسم غلط");
  const g = await gate(request, dept);
  if ("error" in g) return g.error;
  // 👥 الـ HR ليه مساره (/api/ready-reports/hr) - HR has its own route
  if (dept !== "sales") return bad(dept === "hr" ? "تقارير الـ HR من /api/ready-reports/hr" : "📑 تقارير القسم ده لسه هتتضاف", 404);
  const day = p.get("day");
  try {
    if (!day) return NextResponse.json({ ...(await listDays()), canEdit: g.admin }, { headers: NO_STORE });
    if (!isDay(day) || day > cairoToday() || day < "2026-01-01") return bad("اليوم غلط");
    const live = p.get("live") === "1";
    const [have, overrides, hidden] = await Promise.all([live ? null : savedSnapshot(day), overridesOf(day), hiddenParts()]);
    let snapshot = have;
    const stale = !!have && !viewAsNow() && (await isStale(have).catch(() => false));
    if (!snapshot || stale) {
      const fresh = withErpTimeout(50_000, () => generate(day, live ? actorName(request) : "auto"));
      // ERPNext مردش: المحفوظة أحسن من مفيش - ERPNext didn't answer: the saved one beats nothing
      snapshot = await (have ? fresh.catch(() => have) : fresh);
      if (!live && archived(day) && !viewAsNow() && snapshot !== have) await saveSnapshot(snapshot);
    }
    // 👁️ المخفي مبيتبعتش لغير الأدمن أصلا - hidden reports are never sent to anyone but the admin
    if (!g.admin) {
      const off = new Set(hidden);
      snapshot = { ...snapshot, checks: snapshot.checks.filter((c) => !off.has(c.report)) };
      for (const r of REPORTS) if (off.has(r.id)) delete snapshot[r.id];
    }
    const payload: ReadyPayload = { snapshot, overrides, hidden, saved: archived(day), canEdit: g.admin };
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}

// POST (الأدمن بس) { action: "generate" | "override" | "clear" | "hide", … } - admin only
export async function POST(request: NextRequest) {
  const g = await gate(request);
  if ("error" in g) return g.error;
  if (!g.admin) return bad("🔒 التعديل للأدمن بس", 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const by = actorName(request);
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/ready-reports", ip: clientIp(request), status: "ok" as const, http: 200 };
  try {
    if (body.action === "hide") {
      const known = new Set<string>(REPORTS.flatMap((r) => [r.id, ...r.sections.map((s) => s.id)]));
      const hidden = Array.isArray(body.hidden) ? Array.from(new Set(body.hidden.map(String))).filter((x) => known.has(x)) : null;
      if (!hidden) return bad("الطلب ناقص");
      await setHidden(hidden, by);
      await logOperation({ ...base, action: "ready_report", summary: `👁️ التقارير الجاهزة: مستخبي ${hidden.length ? hidden.join("، ") : "ولا حاجة"}`, request: { hidden } });
      return NextResponse.json({ ok: true, hidden }, { headers: NO_STORE });
    }
    const day = String(body.day ?? "");
    if (!isDay(day) || day > cairoToday()) return bad("اليوم غلط");
    if (body.action === "generate") {
      if (!archived(day)) return bad("اليوم ده قبل بداية الأرشيف — بيتحسب لايف من غير حفظ");
      await saveSnapshot(await withErpTimeout(50_000, () => generate(day, by)));
      await logOperation({ ...base, action: "ready_report", summary: `🔄 توليد تقارير ${day}`, request: { day } });
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    if (body.action !== "override" && body.action !== "clear") return bad("الطلب مش معروف");
    const cell = String(body.cell ?? "");
    if (!EDITABLE.test(cell)) return bad("الخانة غلط");
    const snapshot = (await savedSnapshot(day)) ?? (await withErpTimeout(50_000, () => generate(day, by)));
    const label = cellLabel(snapshot, cell);
    if (body.action === "clear") {
      await removeOverride(day, cell);
      await logOperation({ ...base, action: "ready_report_edit", summary: `↩️ رجوع للرقم الأصلي — ${label} (${day})`, request: { day, cell } });
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    const reason = String(body.reason ?? "").trim().slice(0, 300);
    if (reason.length < 3) return bad("اكتب سبب التعديل");
    const original = currentValue(snapshot, cell);
    const isText = cell.endsWith(".lastDate");
    if (original === null && !/^r4\.rows\.[a-z0-9]+\.last(Date|Amount)$/.test(cell)) return bad("الخانة مش موجودة في تقرير اليوم ده", 404);
    const value = isText ? String(body.value ?? "").trim().slice(0, 20) : Number(body.value);
    if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > 1e9 || String(body.value ?? "").trim() === "")) return bad("الرقم غلط");
    await setOverride(day, { cell, value, original, reason, by });
    await logOperation({
      ...base, action: "ready_report_edit", summary: `✏️ ${label} (${day}): ${original ?? "—"} ← ${value} — ${reason}`,
      before: typeof original === "number" ? { القيمة: original } : null, after: typeof value === "number" ? { القيمة: value } : null, request: { day, cell, value, original, reason },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    return failed(e);
  }
}
