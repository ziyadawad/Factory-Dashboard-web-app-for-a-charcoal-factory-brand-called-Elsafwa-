import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { viewerAuthError } from "@/lib/share";
import { withErpTimeout } from "@/lib/erp";
import { repById } from "@/lib/rep-auth";
import { RepError } from "@/lib/rep-sales";
import { repLedger } from "@/lib/rep-ledger";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
};

// 📒 كشف خزنة مندوب (قراية بس): GET ?rep=karim&range=today|yesterday|week|month|settle - a rep's cash ledger (read only)
export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const rep = repById(request.nextUrl.searchParams.get("rep") ?? "");
  if (!rep) return NextResponse.json({ error: "المندوب مش موجود" }, { status: 404, headers: NO_STORE });
  try {
    // ?day=YYYY-MM-DD أو ?month=YYYY-MM (💰 المعاملات النقدية) - a given day or month
    const q = request.nextUrl.searchParams;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get("day") ?? "") ? q.get("day")! : null;
    const month = /^\d{4}-\d{2}$/.test(q.get("month") ?? "") ? q.get("month")! : null;
    // ?from=&to= (📅 من / لحد في الكشف) - a date range (the statement's picker)
    const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get("from") ?? "") ? q.get("from")! : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(q.get("to") ?? "") ? q.get("to")! : null;
    const custom = from && to ? (from <= to ? { from, to } : { from: to, to: from }) : day ? { from: day, to: day } : month ? { from: `${month}-01`, to: monthEnd(month) } : null;
    return NextResponse.json(await withErpTimeout(20_000, () => repLedger(rep, q.get("range"), custom)), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof RepError) return NextResponse.json({ error: e.message }, { status: e.status, headers: NO_STORE });
    console.error("[treasury] ledger failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "ERPNext مش بيرد — جرب تاني بعد شوية" }, { status: 502, headers: NO_STORE });
  }
}
