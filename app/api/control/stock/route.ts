import { NextRequest } from "next/server";
import { runAsActor } from "@/lib/actor-context";
import { AdminError } from "@/lib/audit-admin";
import { controlManager, controlViewer, json } from "@/lib/control-gate";
import { ErpError, ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { applyChange, createWarehouse, recipeOf, saveStock, StockError, stockDoc, stockMoves, stockPayload } from "@/lib/stock-admin";
import type { StockChange, StockInput, StockPreview } from "@/lib/stock-admin-types";
import { syncWrites } from "@/lib/last-write";
import { FACTORY, warehousesOf } from "@/lib/rep-auth";
import { forgetRepOptions } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof StockError || e instanceof AdminError) return json({ error: e.message }, e.status);
  if (e instanceof ErpWriteBlocked) return json({ error: e.message }, 403);
  console.error("[control-stock] failed:", e instanceof Error ? e.message : e);
  return json({ error: e instanceof ErpError ? arabicErpError(e) : "حصل خطأ — جرب تاني" }, 502);
};

// 📦 GET = الأرصدة | ?view=moves&from=&to= = سجل الحركات | ?recipe=<صنف> | ?doctype=&name= (الأدمن + المشاهدين) - balances, movements, a
// packing recipe, one document (the admin + the viewers)
export async function GET(request: NextRequest) {
  await syncWrites();
  const { viewer, error } = controlViewer(request, "control.stock");
  if (!viewer) return error;
  const p = request.nextUrl.searchParams;
  try {
    return json(await withErpTimeout<unknown>(20_000, async () => (p.get("view") === "moves" ? stockMoves(p.get("from"), p.get("to")) : p.get("recipe") ? { recipe: await recipeOf(p.get("recipe")!) } : p.get("name") ? { doc: await stockDoc(p.get("doctype"), p.get("name")) } : stockPayload())));
  } catch (e) {
    return failed(e);
  }
}

// POST { confirm: true, newWarehouse } | { confirm: true, input } | { confirm: "تأكيد", change } — الأدمن بس - the admin only
export async function POST(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.stock");
  if (!viewer) return error;
  const body = (await request.json().catch(() => null)) as { confirm?: unknown; input?: StockInput; change?: StockChange; newWarehouse?: unknown } | null;
  const input = body?.input;
  const change = body?.change;
  // 🏬 مخزن جديد - a new warehouse
  if (typeof body?.newWarehouse === "string") {
    if (body.confirm !== true) return json({ error: "لازم تأكيد" }, 400);
    const entry = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/control/stock", ip: clientIp(request), action: "stock_warehouse", request: { newWarehouse: body.newWarehouse } };
    try {
      const made = await runAsActor({ user: viewer.name, kind: "user" }, () => withErpTimeout(25_000, () => createWarehouse(body.newWarehouse)));
      await logOperation({ ...entry, status: "ok", http: 200, docs: [{ doctype: "Warehouse", name: made.name }], summary: `🏬 مخزن جديد: ${made.name}` });
      return json({ ok: true, result: { doctype: "Warehouse", ...made } });
    } catch (e) {
      const response = failed(e);
      await logOperation({ ...entry, status: "failed", http: response.status, summary: `🏬 مخزن جديد ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}` });
      return response;
    }
  }
  if (!input === !change) return json({ error: "طلب غلط" }, 400);
  if (input ? body?.confirm !== true : String(body?.confirm ?? "").trim() !== "تأكيد") return json({ error: "لازم تأكيد" }, 400);
  const base = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/control/stock", ip: clientIp(request), action: input ? `stock_${input.kind}` : `stock_${change!.action}`, request: input ?? change };
  const reason = String((input ?? change)!.reason ?? "").slice(0, 200);
  try {
    const { plan, result } = await runAsActor({ user: viewer.name, kind: "user" }, () => withErpTimeout<{ plan: { preview: StockPreview; name?: string; doctype: string }; result: { doctype: string; name: string; url: string; note?: string } }>(25_000, () => (input ? saveStock(input) : applyChange(change!))));
    if (plan.preview.lines.some((l) => warehousesOf(FACTORY).includes(l.warehouse))) forgetRepOptions(FACTORY); // رصيد أبلكيشن المصنع يتجدد على طول - the factory app's stock refreshes at once
    const side = (k: "before" | "after") => Object.fromEntries(plan.preview.lines.map((l) => [`${l.code} — ${l.warehouse.replace(/ - AC$/, "")}`, l[k]]));
    const docs = [{ doctype: result.doctype, name: result.name }, ...(plan.name && plan.name !== result.name ? [{ doctype: plan.doctype, name: plan.name }] : [])];
    await logOperation({
      ...base, status: "ok", http: 200, docs, before: side("before"), after: side("after"),
      summary: `${plan.preview.title} — ${input?.kind === "item" ? plan.preview.facts.map((f) => f.value).slice(0, 3).join(" · ") : plan.preview.lines.map((l) => `${l.code} ${l.after - l.before > 0 ? "+" : ""}${Math.round((l.after - l.before) * 1000) / 1000}`).join("، ")}${reason ? ` — ${reason}` : ""}${plan.preview.manualBy ? ` — ⚠️ كان يدوي بواسطة ${plan.preview.manualBy}` : ""}${result.note ? ` ${result.note}` : ""}`,
    });
    return json({ ok: true, result, preview: plan.preview });
  } catch (e) {
    const response = failed(e);
    await logOperation({ ...base, status: "failed", http: response.status, summary: `${reason} ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}`, docs: change ? [{ doctype: String(change.doctype), name: String(change.name) }] : [] });
    return response;
  }
}
