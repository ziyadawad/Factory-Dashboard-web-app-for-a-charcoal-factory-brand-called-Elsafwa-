import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { auditShareWrite, shareSource } from "@/lib/share-audit";
import { erpDocUrl } from "@/lib/erp";
import { listAddons, markAddonsSeen } from "@/lib/invoice-addons";

export const dynamic = "force-dynamic";

// ✏️ التعديلات: الإضافات على فواتير المناديب (فواتير جديدة مربوطة بالأصلية). قراية + «تم الاطلاع» في Neon بس (ERPNext مش بيتلمس)
// Add-ons to the reps' invoices (new invoices linked to the original). Read + «تم الاطلاع» in Neon only (ERPNext untouched)
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const list = await listAddons();
    if (list === null) return NextResponse.json({ available: false, unseen: 0, addons: [] }, { headers: NO_STORE });
    let url: (name: string) => string | null = () => null;
    try {
      erpDocUrl("Sales Invoice", "x");
      url = (name) => erpDocUrl("Sales Invoice", name);
    } catch {}
    return NextResponse.json(
      {
        available: true,
        unseen: list.filter((a) => !a.seenAt).length,
        addons: list.map((a) => ({ ...a, addonUrl: url(a.addon), originalUrl: url(a.original) })),
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    console.error("[addons] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { ids: number[] } أو { all: true } = تم الاطلاع - marks seen
export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json().catch(() => ({}))) as { ids?: unknown; all?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300) : [];
    if (body.all !== true && ids.length === 0) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    const by = shareSource(request) ?? "الداشبورد";
    const marked = await markAddonsSeen(body.all === true ? null : ids, by);
    return NextResponse.json({ ok: true, marked }, { headers: NO_STORE });
  } catch (e) {
    console.error("[addons] seen failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}
