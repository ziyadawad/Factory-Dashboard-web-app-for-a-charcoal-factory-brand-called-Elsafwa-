import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerExists, notesEnabled, saveNote } from "@/lib/customers";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// ملاحظات العميل (نص + تاجات) في Neon عندنا، مش في ERPNext - a customer's notes (text + tags) in our Neon, not ERPNext
// POST /api/customers/notes  { id, text, tags: string[] }
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  if (!notesEnabled()) return NextResponse.json({ error: "قاعدة البيانات مش متظبطة" }, { status: 503, headers: NO_STORE });
  let body: { id?: unknown; text?: unknown; tags?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const id = typeof body.id === "string" ? body.id : "";
  const text = typeof body.text === "string" ? body.text : "";
  const tags = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === "string") : [];
  try {
    if (!id || !(await customerExists(id))) return NextResponse.json({ error: "unknown customer" }, { status: 404, headers: NO_STORE });
    const note = await saveNote(id, text, tags);
    return NextResponse.json({ note }, { headers: NO_STORE });
  } catch (error) {
    console.error("[customers] note save failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "save failed" }, { status: 502, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
