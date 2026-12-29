import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { controlAdmin, controlViewer, json } from "@/lib/control-gate";
import { applyPrice, moveCard, planPrice, PriceError, pricesPayload } from "@/lib/control-prices";
import type { PricePreview } from "@/lib/control-types";
import { ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { runAsActor } from "@/lib/actor-context";
import { syncWrites } from "@/lib/last-write";
import { FACTORY } from "@/lib/rep-auth";
import { forgetRepOptions } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof PriceError) return json({ error: e.message }, e.status);
  if (e instanceof ErpWriteBlocked) return json({ error: e.message }, 403);
  console.error("[control-prices] failed:", e instanceof Error ? e.message : e);
  return json({ error: "ERPNext أو قاعدة البيانات مش بترد — جرب تاني بعد شوية" }, 502);
};

// 💲 GET = الأسعار وتاريخها (الأدمن + المشاهدين) - prices and their history (the admin + the viewers)
export async function GET(request: NextRequest) {
  await syncWrites();
  const { viewer, error } = controlViewer(request, "control.prices");
  if (!viewer) return error;
  try {
    return json(await withErpTimeout(20_000, pricesPayload));
  } catch (e) {
    return failed(e);
  }
}

// POST { action: "category", key, category | null } أو { action: "preview" | "save", target, from, prices[], confirm? } — الأدمن بس - the admin only
export async function POST(request: NextRequest) {
  const { viewer, error } = controlAdmin(request);
  if (!viewer) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // 🗂️ نقل صنف لقسم تاني (ترتيب الصفحة بس، مش بيلمس ERPNext) - moving an item to another category (the page's order only; ERPNext is untouched)
  if (body?.action === "category") {
    try {
      const m = await withErpTimeout(20_000, () => moveCard(body.key, body.category ?? null, viewer.name));
      await logOperation({ actor: viewer.name, actorKind: "user", source: "dashboard", action: "price_category", method: "POST", path: "/api/control/prices", ip: clientIp(request), status: "ok", http: 200, request: { key: body.key, category: body.category ?? null }, before: { القسم: m.before }, after: { القسم: m.after }, summary: `🗂️ ${m.title}: ${m.before} ← ${m.after}` });
      return json({ ok: true });
    } catch (e) {
      return failed(e);
    }
  }
  if (body?.action !== "preview" && body?.action !== "save") return json({ error: "طلب غلط" }, 400);
  try {
    const plan = await withErpTimeout(20_000, () => planPrice(body.target, body.from, body.prices));
    const preview: PricePreview = { title: plan.title, from: plan.from, rows: plan.rows, erp: plan.erp, warnings: plan.warnings, problem: plan.problem };
    if (body.action === "preview") return json({ preview });
    if (body.confirm !== true) return json({ error: "لازم تأكيد" }, 400);
    const changed = plan.rows.filter((r) => r.before !== r.after);
    const entry = {
      actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, action: "price_change", method: "POST", path: "/api/control/prices", ip: clientIp(request),
      summary: `${plan.title} — يبدأ من ${plan.from}`, request: { target: body.target, from: plan.from },
      before: Object.fromEntries(changed.map((r) => [r.label, r.before])), after: Object.fromEntries(changed.map((r) => [r.label, r.after])),
    };
    try {
      const { docs } = await runAsActor({ user: viewer.name, kind: "user" }, () => withErpTimeout(20_000, () => applyPrice(plan, viewer.name)));
      await logOperation({ ...entry, status: "ok", http: 200, docs: docs.map((name) => ({ doctype: "Item Price", name })) });
    } catch (e) {
      await logOperation({ ...entry, status: "failed", http: e instanceof PriceError ? e.status : 502, summary: `${entry.summary} ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}` });
      throw e;
    }
    revalidatePath("/prices");
    if (String(body.target).startsWith("retail:")) forgetRepOptions(FACTORY); // 🏪 سعر القطاعي على أبلكيشن المصنع على طول - the factory app gets the retail price at once
    return json({ ok: true, preview });
  } catch (e) {
    return failed(e);
  }
}
