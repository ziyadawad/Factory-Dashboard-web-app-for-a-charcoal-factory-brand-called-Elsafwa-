import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { auditShareWrite } from "@/lib/share-audit";
import { erpDocUrl } from "@/lib/erp";
import { listAddons, markAddonsSeen } from "@/lib/invoice-addons";
import { listEdits, markEditsSeen } from "@/lib/invoice-edit-store";
import { logged } from "@/lib/ops-log";
import { markExpensesSeen, recentExpenses } from "@/lib/rep-expenses";

export const dynamic = "force-dynamic";

// ✏️ التعديلات: الإضافات على فواتير المناديب (فواتير جديدة مربوطة بالأصلية). قراية + «تم الاطلاع» في Neon بس (ERPNext مش بيتلمس)
// Add-ons to the reps' invoices (new invoices linked to the original). Read + «تم الاطلاع» in Neon only (ERPNext untouched)
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  try {
    const [list, edits, expenses] = await Promise.all([listAddons(), listEdits().catch(() => null), recentExpenses().catch(() => null)]);
    if (list === null) return NextResponse.json({ available: false, unseen: 0, addons: [], edits: [], expenses: [] }, { headers: NO_STORE });
    // ✏️ تعديلات الفواتير (خصم / مرتجع / طريقة دفع / آجل) - invoice edits; still-posting ones aren't counted as news
    const editRows = (edits ?? []).filter((e) => e.status !== "posting" || Date.now() - Date.parse(e.at) > 5 * 60_000);
    let url: (name: string) => string | null = () => null;
    try {
      erpDocUrl("Sales Invoice", "x");
      url = (name) => erpDocUrl("Sales Invoice", name);
    } catch {}
    return NextResponse.json(
      {
        available: true,
        unseen: list.filter((a) => !a.seenAt).length + editRows.filter((e) => !e.seenAt).length + (expenses ?? []).filter((e) => !e.seenAt).length,
        addons: list.map((a) => ({ ...a, addonUrl: url(a.addon), originalUrl: url(a.original) })),
        edits: editRows.map((e) => ({ ...e, invoiceUrl: /^COL-/.test(e.invoice) ? null : url(e.invoice) })),
        // 💸 صرف المناديب (كل صرف بيظهر هنا لحد «تم الاطلاع») - the reps' expenses (each shows until seen)
        expenses: expenses ?? [],
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    console.error("[addons] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "قاعدة البيانات مش بترد دلوقتي" }, { status: 503, headers: NO_STORE });
  }
}

// POST { ids: number[] } أو { all: true } = تم الاطلاع - marks seen
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  try {
    const body = (await request.json().catch(() => ({}))) as { ids?: unknown; editIds?: unknown; expenseIds?: unknown; all?: unknown };
    const pick = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300) : []);
    const ids = pick(body.ids);
    const editIds = pick(body.editIds);
    const expenseIds = pick(body.expenseIds);
    if (body.all !== true && ids.length === 0 && editIds.length === 0 && expenseIds.length === 0) return NextResponse.json({ error: "طلب غلط" }, { status: 400, headers: NO_STORE });
    const by = actorName(request);
    const all = body.all === true;
    const marked = (all || ids.length ? await markAddonsSeen(all ? null : ids, by) : 0) + (all || editIds.length ? await markEditsSeen(all ? null : editIds, by) : 0) + (all || expenseIds.length ? await markExpensesSeen(all ? null : expenseIds, by) : 0);
    return NextResponse.json({ ok: true, marked }, { headers: NO_STORE });
  } catch (e) {
    console.error("[addons] seen failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "حصلت مشكلة — جرب تاني" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
