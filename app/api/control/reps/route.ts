import { NextRequest } from "next/server";
import { runAsActor } from "@/lib/actor-context";
import { controlAdmin, json } from "@/lib/control-gate";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { addRep, assignAreas, dropRep, moveCustomers, newRepOptions, repAreas } from "@/lib/rep-admin";
import { RepError } from "@/lib/rep-sales";
import { viewAsRefused } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof RepError) return json({ error: e.message }, e.status);
  console.error("[rep-admin] failed:", e instanceof Error ? e.message : e);
  return json({ error: "ERPNext أو قاعدة البيانات مش بيردوا — جرب تاني" }, 502);
};
// GET = اختيارات «مندوب جديد» والمستنيين، ?areas=1 = مناطق كل مندوب بعملائها ومديونيتها - the new-rep choices and who is waiting; ?areas=1 = every rep's areas
export async function GET(request: NextRequest) {
  const { error } = controlAdmin(request);
  if (error) return error;
  await syncWrites();
  try {
    return json(await withErpTimeout<unknown>(20_000, () => (request.nextUrl.searchParams.get("areas") === "1" ? repAreas() : newRepOptions())));
  } catch (e) {
    return failed(e);
  }
}
// POST { action: add | drop | assign { from, to, keys } | move { from, to, ids (5) } }
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const { viewer, error } = controlAdmin(request);
  if (!viewer) return error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "طلب غلط" }, 400);
  const by = viewer.name;
  const log = (action: "rep_admin" | "area_move", summary: string) => logOperation({ actor: by, actorKind: "user", source: "dashboard", method: "POST", path: "/api/control/reps", ip: clientIp(request), http: 200, status: "ok", action, summary });
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  try {
    return await runAsActor({ user: by, kind: "user" }, () =>
      withErpTimeout(20_000, async () => {
        if (body.action === "add") {
          const out = await addRep(body, by);
          await log("rep_admin", `➕ مندوب جديد: ${out.rep.name} — خط ${out.rep.line} — ${out.rep.van}`);
          return json({ ok: true, ...out });
        }
        if (body.action === "drop") {
          const rep = await dropRep(s(body.id), by);
          await log("rep_admin", `🗑️ اتلغى المندوب الجديد قبل ما يشتغل: ${rep.name}`);
          return json({ ok: true });
        }
        if (body.action === "assign") {
          const out = await assignAreas(s(body.from), s(body.to), Array.isArray(body.keys) ? body.keys.map(s) : [], by);
          await log("area_move", out.summary);
          return json({ ok: true, ...out });
        }
        if (body.action === "move") return json({ ok: true, ...(await moveCustomers(s(body.from), s(body.to), body.ids, by)) });
        return json({ error: "طلب غلط" }, 400);
      })
    );
  } catch (e) {
    return failed(e);
  }
}
