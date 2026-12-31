import { NextRequest } from "next/server";
import { AdminError } from "@/lib/audit-admin";
import { controlManager, json } from "@/lib/control-gate";
import { withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { planChange, planStock, StockError } from "@/lib/stock-admin";
import type { StockChange, StockInput } from "@/lib/stock-admin-types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 👁️ قبل ← بعد (قراية بس). مسار لوحده عشان المعاينة متحدّثش الداشبورد كله - before → after (read only); its own path, so a
// preview doesn't refresh the whole dashboard
export async function POST(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.stock");
  if (!viewer) return error;
  const body = (await request.json().catch(() => null)) as { input?: StockInput; change?: StockChange } | null;
  if (!body?.input === !body?.change) return json({ error: "طلب غلط" }, 400);
  try {
    const plan = await withErpTimeout<{ preview: unknown }>(20_000, () => (body!.input ? planStock(body!.input) : planChange(body!.change!)));
    return json({ preview: plan.preview });
  } catch (e) {
    if (e instanceof StockError || e instanceof AdminError) return json({ error: e.message }, e.status);
    console.error("[control-stock] preview failed:", e instanceof Error ? e.message : e);
    return json({ error: arabicErpError(e) }, 502);
  }
}
