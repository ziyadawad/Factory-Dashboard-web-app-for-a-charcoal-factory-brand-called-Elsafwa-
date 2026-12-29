import { NextRequest } from "next/server";
import { can } from "@/lib/access";
import { json } from "@/lib/control-gate";
import { withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { fillInput } from "@/lib/retail-fill";
import { shareScopeOf } from "@/lib/share";
import { planStock, StockError } from "@/lib/stock-admin";
import { viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 👁️ تعبئة القطاعي: قبل ← بعد (قراية بس) - filling the retail warehouse: before → after (read only)
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return json({ error: "login required" }, 401);
  if (!can(viewer, "retail_fill")) return json({ error: "🔒 تعبئة القطاعي مش من صلاحياتك" }, 403);
  const body = (await request.json().catch(() => null)) as { input?: unknown } | null;
  try {
    const { preview } = await withErpTimeout(20_000, async () => planStock(await fillInput(body?.input)));
    return json({ preview });
  } catch (e) {
    if (e instanceof StockError) return json({ error: e.message }, e.status);
    console.error("[control-retail] preview failed:", e instanceof Error ? e.message : e);
    return json({ error: arabicErpError(e) }, 502);
  }
}
