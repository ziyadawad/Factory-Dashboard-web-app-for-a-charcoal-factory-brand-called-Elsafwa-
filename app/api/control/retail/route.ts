import { NextRequest } from "next/server";
import { can, seesControl } from "@/lib/access";
import { runAsActor } from "@/lib/actor-context";
import { json } from "@/lib/control-gate";
import { ErpError, ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { FACTORY } from "@/lib/rep-auth";
import { forgetRepOptions, RepError } from "@/lib/rep-sales";
import { setSackWeight, sackWeights } from "@/lib/sack-weights";
import { fillInput, retailMoves, retailPayload } from "@/lib/retail-fill";
import { shareScopeOf } from "@/lib/share";
import { saveStock, StockError } from "@/lib/stock-admin";
import { viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof StockError || e instanceof RepError) return json({ error: e.message }, e.status);
  if (e instanceof ErpWriteBlocked) return json({ error: e.message }, 403);
  console.error("[control-retail] failed:", e instanceof Error ? e.message : e);
  return json({ error: e instanceof ErpError ? arabicErpError(e) : "حصل خطأ — جرب تاني" }, 502);
};

// 🏪 GET = رصيد القطاعي والرئيسي | ?moves=1&from=&to= = السجل (صاحب «تعبئة القطاعي» + اللي بيشوف إدارة المصنع)
// The retail and main stock | the history (the admins + the control page's viewers)
export async function GET(request: NextRequest) {
  await syncWrites();
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return json({ error: "login required" }, 401);
  if (!can(viewer, "retail_fill") && !seesControl(viewer)) return json({ error: "🔒 مش مسموح" }, 403);
  const p = request.nextUrl.searchParams;
  try {
    return json(await withErpTimeout<unknown>(20_000, () => (p.get("weights") ? sackWeights() : p.get("moves") ? retailMoves(p.get("from"), p.get("to")) : retailPayload())));
  } catch (e) {
    return failed(e);
  }
}

// POST { confirm: true, input } — الأدمن بس (زياد ومعاذ) - the admins only
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return json({ error: "login required" }, 401);
  if (!can(viewer, "retail_fill")) return json({ error: "🔒 تعبئة القطاعي مش من صلاحياتك" }, 403);
  const body = (await request.json().catch(() => null)) as { confirm?: unknown; input?: unknown; weight?: unknown } | null;
  if (body?.confirm !== true) return json({ error: "لازم تأكيد" }, 400);
  const base = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/control/retail", ip: clientIp(request), action: "retail_fill", request: body.input };
  // ⚖️ { confirm, weight: { code, kg } } = وزن الشيكارة - a sack's weight
  if (body.weight !== undefined) {
    const op = { ...base, action: "sack_weight", request: body.weight };
    try {
      const w = await runAsActor({ user: viewer.name, kind: "user" }, () => withErpTimeout(25_000, () => setSackWeight(body.weight)));
      forgetRepOptions(FACTORY);
      await logOperation({ ...op, status: "ok", http: 200, docs: [{ doctype: "Item", name: w.code }], before: { "وزن الشيكارة (كيلو)": w.before }, after: { "وزن الشيكارة (كيلو)": w.after }, summary: `⚖️ وزن الشيكارة — ${w.code}: ${w.before ?? "—"} ← ${w.after} كيلو` });
      return json({ ok: true, ...w });
    } catch (e) {
      const response = failed(e);
      await logOperation({ ...op, status: "failed", http: response.status, summary: `⚖️ وزن الشيكارة ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}` });
      return response;
    }
  }
  try {
    const { plan, result, kind } = await runAsActor({ user: viewer.name, kind: "user" }, () =>
      withErpTimeout(25_000, async () => {
        const input = await fillInput(body.input);
        return { ...(await saveStock(input)), kind: input.kind };
      })
    );
    forgetRepOptions(FACTORY); // رصيد أبلكيشن المصنع يتجدد على طول - the factory app's stock refreshes at once
    const side = (k: "before" | "after") => Object.fromEntries(plan.preview.lines.map((l) => [`${l.code} — ${l.warehouse.replace(/ - AC$/, "")}`, l[k]]));
    await logOperation({
      ...base, status: "ok", http: 200, docs: [{ doctype: result.doctype, name: result.name }], before: side("before"), after: side("after"),
      summary: `${kind === "reco" ? "📋 رصيد افتتاحي للقطاعي" : "🔁 تعبئة القطاعي"} — ${plan.preview.facts.map((f) => f.value).join(" · ")}`,
    });
    return json({ ok: true, result, preview: plan.preview });
  } catch (e) {
    const response = failed(e);
    await logOperation({ ...base, status: "failed", http: response.status, summary: `🔁 تعبئة القطاعي ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}` });
    return response;
  }
}
