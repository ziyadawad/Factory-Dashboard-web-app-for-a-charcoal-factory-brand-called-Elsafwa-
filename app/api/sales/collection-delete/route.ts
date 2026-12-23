import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { AdminError } from "@/lib/audit-admin";
import { deleteCollection, deletePreview } from "@/lib/collection-delete";
import { logOperation } from "@/lib/ops-log";
import { clientIp } from "@/lib/login-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🗑️ حذف تحصيل: للأدمن بس (الـ middleware كمان بيرفض). { action: "preview", collection } | { action: "delete", collection, confirm: "تأكيد" }
// Deleting a collection: admin only (the middleware refuses too)
export async function POST(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer?.admin) return NextResponse.json({ error: "الحذف للأدمن بس" }, { status: viewer ? 403 : 401, headers: NO_STORE });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.collection);
  const base = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/sales/collection-delete", ip: clientIp(request) };
  try {
    if (!Number.isInteger(id) || id <= 0) throw new AdminError("التحصيل مش موجود", 404);
    if (body.action === "preview") {
      const { steps: _s, ...preview } = await withErpTimeout(40_000, () => deletePreview(id));
      void _s;
      return NextResponse.json({ preview }, { headers: NO_STORE });
    }
    if (body.action !== "delete") throw new AdminError("طلب غلط");
    try {
      const done = await withErpTimeout(55_000, () => deleteCollection(id, body.confirm, viewer.name));
      const p = done.preview;
      await logOperation({
        ...base,
        action: "collection_delete",
        status: "ok",
        http: 200,
        summary: `🗑️ حذف التحصيل ${p.receiptNo} (${p.customer}، ${p.amount.toLocaleString("en-US")} ج.م، ${p.rep}) — اتلغى: ${done.cancelled.join("، ")}`,
        amount: p.amount,
        invoice: p.receiptNo,
        docs: p.docs.map((d) => ({ doctype: d.doctype, name: d.name })),
        before: { amount: p.amount },
        after: { amount: 0 },
        request: { collection: id },
      });
      return NextResponse.json({ ok: true, ...done }, { headers: NO_STORE });
    } catch (error) {
      await logOperation({ ...base, action: "collection_delete", status: "failed", http: error instanceof AdminError ? error.status : 500, summary: `🗑️ حذف التحصيل #${id} فشل: ${error instanceof Error ? error.message.slice(0, 300) : ""}`, request: { collection: id } });
      throw error;
    }
  } catch (error) {
    if (error instanceof AdminError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    if (error instanceof ErpWriteBlocked) return NextResponse.json({ error: error.message }, { status: 403, headers: NO_STORE });
    console.error("[collection-delete] failed:", error);
    return NextResponse.json({ error: `ERPNext: ${error instanceof Error ? error.message.slice(0, 200) : "خطأ"}` }, { status: 502, headers: NO_STORE });
  }
}
