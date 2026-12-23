import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { repById } from "@/lib/rep-auth";
import { RepError } from "@/lib/rep-sales";
import { repLedger } from "@/lib/rep-ledger";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 📒 كشف خزنة مندوب (قراية بس): GET ?rep=karim&range=today|yesterday|week|month|settle - a rep's cash ledger (read only)
export async function GET(request: NextRequest) {
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const rep = repById(request.nextUrl.searchParams.get("rep") ?? "");
  if (!rep) return NextResponse.json({ error: "المندوب مش موجود" }, { status: 404, headers: NO_STORE });
  try {
    return NextResponse.json(await withErpTimeout(20_000, () => repLedger(rep, request.nextUrl.searchParams.get("range"))), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[treasury] ledger failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}
